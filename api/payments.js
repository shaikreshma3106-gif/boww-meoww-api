import crypto from 'crypto';
import supabase from './db-client.js';
import { cors, readBody, fail, requireUser } from '../server/auth.js';
import { adjustStock, bumpCoupon } from '../server/pricing.js';

const MISSING = 'Online payments need Razorpay server credentials (RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET). They are not set on this deployment, so UPI, cards and net banking cannot be charged. Cash on Delivery still places a real order. No payment has been marked successful.';

function keys() {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  return { keyId, keySecret, configured: Boolean(keyId && keySecret) };
}

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  try {
    const { keyId, keySecret, configured } = keys();
    if (req.method === 'GET') {
      return res.status(200).json({
        configured,
        key_id: configured ? keyId : null,
        message: configured ? 'Razorpay is configured.' : MISSING,
      });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const body = readBody(req);

    if (body.action === 'verify') {
      const auth = await requireUser(req);
      if (!configured) return res.status(400).json({ error: MISSING, configured: false, paid: false });
      const { razorpay_order_id, razorpay_payment_id, razorpay_signature, order_id } = body;
      if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature || !order_id) {
        return res.status(400).json({ error: 'Incomplete payment response', paid: false });
      }
      const expected = crypto.createHmac('sha256', keySecret).update(`${razorpay_order_id}|${razorpay_payment_id}`).digest('hex');
      if (expected !== razorpay_signature) {
        return res.status(400).json({ error: 'Payment signature could not be verified. The order has not been marked paid.', paid: false });
      }
      const { data: order, error } = await supabase.from('orders').select('*').eq('id', order_id).single();
      if (error) throw error;
      if (auth.error && order.email) {
        /* guest checkout may not have a session; signature is the proof */
      }
      if (order.payment_status === 'paid') return res.status(200).json({ paid: true, order });
      if (!order.stock_decremented) {
        await adjustStock(order.items || [], 1);
        await bumpCoupon(order.coupon_code, 1);
      }
      const { data: updated, error: updateError } = await supabase.from('orders').update({
        payment_status: 'paid',
        status: 'placed',
        stock_decremented: true,
        razorpay_order_id,
        razorpay_payment_id,
      }).eq('id', order.id).select().single();
      if (updateError) throw updateError;
      return res.status(200).json({ paid: true, order: updated });
    }

    if (!configured) {
      return res.status(200).json({ configured: false, paid: false, message: MISSING });
    }
    const amount = Math.round(Number(body.amount) * 100);
    if (!amount || amount < 100) return res.status(400).json({ error: 'Amount is too small for Razorpay' });
    const authHeader = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
    const response = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: { Authorization: `Basic ${authHeader}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        amount,
        currency: 'INR',
        receipt: String(body.receipt || '').slice(0, 40),
        notes: { order_id: String(body.order_id || '') },
      }),
    });
    const payload = await response.json();
    if (!response.ok) {
      return res.status(400).json({ configured: true, paid: false, error: payload.error?.description || 'Razorpay could not create an order' });
    }
    if (body.order_id) {
      await supabase.from('orders').update({ razorpay_order_id: payload.id }).eq('id', body.order_id);
    }
    return res.status(200).json({ configured: true, paid: false, key_id: keyId, razorpay_order: payload });
  } catch (err) {
    return fail(res, err);
  }
}
