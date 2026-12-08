import supabase from './db-client.js';
import { cors, readBody, fail, requireUser, requireAdmin, orderNumber } from '../server/auth.js';
import { buildQuote, adjustStock, bumpCoupon } from '../server/pricing.js';
import { INDIAN_STATES, cleanPhone, validPhone, validPin } from '../server/india.js';

function publicOrder(order) {
  return {
    order_number: order.order_number,
    status: order.status,
    payment_status: order.payment_status,
    payment_method: order.payment_method,
    tracking_number: order.tracking_number,
    courier: order.courier,
    created_at: order.created_at,
    subtotal: order.subtotal,
    discount: order.discount,
    shipping: order.shipping,
    cod_fee: order.cod_fee,
    gst: order.gst,
    total: order.total,
    city: order.city,
    state: order.state,
    items: (order.items || []).map((item) => ({
      name: item.name,
      image: item.image,
      quantity: item.quantity,
      colour: item.colour,
      line_total: item.line_total,
    })),
  };
}

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  try {
    if (req.method === 'GET') {
      const { id, order_number, email, phone, mine } = req.query;
      if (mine === '1') {
        const auth = await requireUser(req);
        if (auth.error) return res.status(auth.status).json({ error: auth.error });
        const { data, error } = await supabase
          .from('orders')
          .select('*')
          .or(`user_id.eq.${auth.user.id},email.eq."${auth.user.email}"`)
          .order('created_at', { ascending: false });
        if (error) throw error;
        return res.status(200).json(data || []);
      }
      if (id) {
        const auth = await requireUser(req);
        if (auth.error) return res.status(auth.status).json({ error: auth.error });
        const { data, error } = await supabase.from('orders').select('*').eq('id', id).maybeSingle();
        if (error) throw error;
        if (!data) return res.status(404).json({ error: 'Order not found' });
        const isOwner = data.user_id === auth.user.id || data.email === auth.user.email;
        const isAdmin = auth.profile?.role === 'admin';
        if (!isOwner && !isAdmin) return res.status(403).json({ error: 'You cannot view this order' });
        return res.status(200).json(data);
      }
      if (order_number) {
        const { data, error } = await supabase.from('orders').select('*').eq('order_number', String(order_number).toUpperCase()).maybeSingle();
        if (error) throw error;
        if (!data) return res.status(404).json({ error: 'We could not find that order' });
        const emailOk = email && String(email).trim().toLowerCase() === String(data.email).toLowerCase();
        const phoneOk = phone && cleanPhone(phone) === cleanPhone(data.phone);
        if (!emailOk && !phoneOk) return res.status(403).json({ error: 'Email or mobile does not match this order' });
        return res.status(200).json(publicOrder(data));
      }
      const admin = await requireAdmin(req);
      if (admin.error) return res.status(admin.status).json({ error: admin.error });
      let query = supabase.from('orders').select('*').order('created_at', { ascending: false }).limit(300);
      if (req.query.status) query = query.eq('status', req.query.status);
      if (req.query.channel) query = query.eq('payment_method', req.query.channel);
      const { data, error } = await query;
      if (error) throw error;
      return res.status(200).json(data || []);
    }

    if (req.method === 'POST') {
      const body = readBody(req);
      const auth = await requireUser(req);
      const user = auth.error ? null : auth.user;
      const fullName = String(body.full_name || '').trim();
      const email = String(body.email || '').trim().toLowerCase();
      const phone = cleanPhone(body.phone);
      const line1 = String(body.line1 || '').trim();
      const city = String(body.city || '').trim();
      const state = String(body.state || '').trim();
      const pincode = String(body.pincode || '').trim();
      const method = body.payment_method;
      if (body.intent === 'whatsapp_inquiry' || body.intent === 'whatsapp_manual') {
        if (body.intent === 'whatsapp_manual') {
          const admin = await requireAdmin(req);
          if (admin.error) return res.status(admin.status).json({ error: admin.error });
        }
        const quote = await buildQuote({ items: body.items, couponCode: body.coupon_code });
        const confirmed = body.intent === 'whatsapp_manual' && body.confirmed === true && !auth.error;
        const paid = body.intent === 'whatsapp_manual' && body.paid === true;
        const number = String(body.reference || orderNumber()).toUpperCase();
        const row = {
          order_number: number,
          user_id: user?.id || null,
          email: String(body.email || '').trim().toLowerCase() || null,
          full_name: String(body.full_name || '').trim() || 'WhatsApp guest',
          phone: cleanPhone(body.phone || ''),
          address: {},
          city: '',
          state: '',
          pincode: '',
          items: quote.lines,
          subtotal: quote.subtotal,
          discount: quote.discount,
          shipping: quote.shipping,
          cod_fee: 0,
          gst: quote.gst,
          total: quote.total,
          coupon_code: quote.coupon?.code || null,
          payment_method: 'whatsapp',
          payment_status: paid ? 'paid' : 'unconfirmed',
          status: confirmed ? 'confirmed' : 'inquiry',
          stock_decremented: false,
          tracking_number: '',
          courier: '',
          notes: String(body.notes || 'WhatsApp inquiry. Not a confirmed order until the studio approves it.').trim(),
        };
        const { data, error } = await supabase.from('orders').insert(row).select().single();
        if (error) throw error;
        if (confirmed) {
          await adjustStock(quote.lines, 1);
          await supabase.from('orders').update({ stock_decremented: true }).eq('id', data.id);
        }
        return res.status(201).json({ ...data, payment_collected: false, confirmed });
      }
      if (fullName.length < 2) return res.status(400).json({ error: 'Please enter the recipient name' });
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Enter a valid email address' });
      if (!validPhone(phone)) return res.status(400).json({ error: 'Enter a valid 10-digit Indian mobile number' });
      if (line1.length < 5) return res.status(400).json({ error: 'Enter a full delivery address' });
      if (city.length < 2) return res.status(400).json({ error: 'Enter a city' });
      if (!INDIAN_STATES.includes(state)) return res.status(400).json({ error: 'Choose an Indian state' });
      if (!validPin(pincode)) return res.status(400).json({ error: 'Enter a valid 6-digit PIN code' });
      if (!['cod', 'upi', 'card', 'netbanking', 'upi_qr'].includes(method)) return res.status(400).json({ error: 'Choose a payment method' });
      if (method === 'upi_qr' && String(body.upi_reference || '').trim().length < 6) {
        return res.status(400).json({ error: 'Enter the UPI transaction reference after you pay' });
      }

      const quote = await buildQuote({
        items: body.items,
        couponCode: body.coupon_code,
        paymentMethod: method === 'cod' ? 'cod' : undefined,
      });
      const isCod = method === 'cod';
      const number = orderNumber();
      const address = {
        full_name: fullName,
        phone,
        line1,
        line2: String(body.line2 || '').trim(),
        city,
        state,
        pincode,
      };
      const row = {
        order_number: number,
        user_id: user?.id || null,
        email,
        full_name: fullName,
        phone,
        address,
        city,
        state,
        pincode,
        items: quote.lines,
        subtotal: quote.subtotal,
        discount: quote.discount,
        shipping: quote.shipping,
        cod_fee: isCod ? quote.cod_fee : 0,
        gst: quote.gst,
        total: isCod ? quote.total : quote.subtotal - quote.discount + quote.shipping,
        coupon_code: quote.coupon?.code || null,
        payment_method: method,
        payment_status: isCod ? 'cod' : method === 'upi_qr' ? 'awaiting_verification' : 'awaiting_payment',
        status: isCod ? 'placed' : 'payment_pending',
        razorpay_payment_id: method === 'upi_qr' ? String(body.upi_reference || '').trim() : null,
        stock_decremented: false,
        tracking_number: '',
        courier: '',
        notes: String(body.notes || '').trim(),
      };
      const { data, error } = await supabase.from('orders').insert(row).select().single();
      if (error) throw error;
      if (isCod) {
        await adjustStock(quote.lines, 1);
        await bumpCoupon(quote.coupon?.code, 1);
        await supabase.from('orders').update({ stock_decremented: true }).eq('id', data.id);
      }
      if (body.save_address && user) {
        await supabase.from('addresses').insert({
          user_id: user.id,
          full_name: fullName,
          phone,
          line1,
          line2: address.line2,
          city,
          state,
          pincode,
          label: 'Home',
          is_default: false,
        });
      }
      return res.status(201).json({ ...data, stock_decremented: isCod, payment_collected: false });
    }

    if (req.method === 'PUT') {
      const body = readBody(req);
      const auth = await requireUser(req);
      if (auth.error) return res.status(auth.status).json({ error: auth.error });
      const { data: order, error } = await supabase.from('orders').select('*').eq('id', body.id).maybeSingle();
      if (error) throw error;
      if (!order) return res.status(404).json({ error: 'Order not found' });
      const isAdmin = auth.profile?.role === 'admin';
      const isOwner = order.user_id === auth.user.id || order.email === auth.user.email;

      if (body.action === 'verify_payment') {
        if (!isAdmin) return res.status(403).json({ error: 'Admin access required' });
        if (order.payment_status === 'paid' && order.status !== 'inquiry') return res.status(200).json(order);
        if (!order.stock_decremented) await adjustStock(order.items || [], 1);
        if (order.coupon_code && !order.stock_decremented) await bumpCoupon(order.coupon_code, 1);
        const { data, error: updateError } = await supabase.from('orders').update({
          payment_status: 'paid',
          status: order.status === 'inquiry' || order.status === 'payment_pending' ? 'confirmed' : order.status,
          stock_decremented: true,
        }).eq('id', order.id).select().single();
        if (updateError) throw updateError;
        return res.status(200).json(data);
      }

      if (body.action === 'cancel') {
        if (!isAdmin && !isOwner) return res.status(403).json({ error: 'You cannot cancel this order' });
        if (['shipped', 'out_for_delivery', 'delivered', 'cancelled'].includes(order.status)) {
          return res.status(400).json({ error: 'This order can no longer be cancelled' });
        }
        if (order.stock_decremented) await adjustStock(order.items || [], -1);
        if (order.coupon_code && order.stock_decremented) await bumpCoupon(order.coupon_code, -1);
        const { data, error: updateError } = await supabase.from('orders').update({
          status: 'cancelled',
          stock_decremented: false,
          payment_status: order.payment_status === 'paid' ? 'refund_pending' : order.payment_status,
        }).eq('id', order.id).select().single();
        if (updateError) throw updateError;
        return res.status(200).json(data);
      }

      if (!isAdmin) return res.status(403).json({ error: 'Admin access required' });
      const patch = {};
      if (body.status) patch.status = body.status;
      if (body.tracking_number !== undefined) patch.tracking_number = body.tracking_number;
      if (body.courier !== undefined) patch.courier = body.courier;
      if (body.notes !== undefined) patch.notes = body.notes;
      if (body.payment_status) patch.payment_status = body.payment_status;
      const { data, error: updateError } = await supabase.from('orders').update(patch).eq('id', order.id).select().single();
      if (updateError) throw updateError;
      return res.status(200).json(data);
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return fail(res, err);
  }
}
