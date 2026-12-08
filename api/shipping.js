import supabase from './db-client.js';
import { cors, readBody, fail, requireAdmin } from '../server/auth.js';
import { getSettings } from '../server/pricing.js';

const MISSING = 'Shiprocket is not connected. Set SHIPROCKET_EMAIL and SHIPROCKET_PASSWORD as server environment variables. This deployment does not include those credentials, so courier labels cannot be booked automatically. Save a tracking number manually instead.';

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  try {
    const email = process.env.SHIPROCKET_EMAIL;
    const password = process.env.SHIPROCKET_PASSWORD;
    const configured = Boolean(email && password);
    if (req.method === 'GET') {
      return res.status(200).json({ configured, message: configured ? 'Shiprocket credentials are present.' : MISSING });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const admin = await requireAdmin(req);
    if (admin.error) return res.status(admin.status).json({ error: admin.error });
    if (!configured) return res.status(200).json({ configured: false, booked: false, message: MISSING });

    const body = readBody(req);
    const { data: order, error } = await supabase.from('orders').select('*').eq('id', body.order_id).single();
    if (error) throw error;
    const settings = await getSettings();
    const login = await fetch('https://apiv2.shiprocket.in/v1/external/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const loginBody = await login.json();
    if (!login.ok || !loginBody.token) {
      return res.status(400).json({ configured: true, booked: false, error: loginBody.message || 'Shiprocket login failed' });
    }
    const address = order.address || {};
    const shipment = await fetch('https://apiv2.shiprocket.in/v1/external/orders/create/adhoc', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${loginBody.token}` },
      body: JSON.stringify({
        order_id: order.order_number,
        order_date: new Date(order.created_at).toISOString().slice(0, 16).replace('T', ' '),
        pickup_location: process.env.SHIPROCKET_PICKUP || 'Primary',
        billing_customer_name: order.full_name,
        billing_last_name: '',
        billing_address: address.line1 || '',
        billing_address_2: address.line2 || '',
        billing_city: order.city,
        billing_pincode: order.pincode,
        billing_state: order.state,
        billing_country: 'India',
        billing_email: order.email,
        billing_phone: order.phone,
        shipping_is_billing: true,
        order_items: (order.items || []).map((item) => ({
          name: item.name,
          sku: item.sku,
          units: item.quantity,
          selling_price: item.unit_price,
        })),
        payment_method: order.payment_method === 'cod' ? 'COD' : 'Prepaid',
        sub_total: order.total,
        length: 15,
        breadth: 12,
        height: 4,
        weight: 0.2,
      }),
    });
    const shipmentBody = await shipment.json();
    if (!shipment.ok) {
      return res.status(400).json({ configured: true, booked: false, error: shipmentBody.message || 'Shiprocket could not create the shipment', details: shipmentBody });
    }
    const tracking = shipmentBody.awb_code || shipmentBody.shipment_id || '';
    await supabase.from('orders').update({
      courier: 'Shiprocket',
      tracking_number: tracking ? String(tracking) : order.tracking_number,
      shiprocket_order_id: shipmentBody.order_id ? String(shipmentBody.order_id) : null,
      status: order.status === 'placed' || order.status === 'confirmed' ? 'packed' : order.status,
    }).eq('id', order.id);
    return res.status(200).json({ configured: true, booked: true, shipment: shipmentBody, studio: settings.studio_address });
  } catch (err) {
    return fail(res, err);
  }
}
