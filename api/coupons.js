import supabase from './db-client.js';
import { cors, readBody, fail, requireAdmin } from '../server/auth.js';

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  try {
    if (req.method === 'GET' && req.query.code) {
      const code = String(req.query.code).trim().toUpperCase();
      const { data, error } = await supabase.from('coupons').select('code, description, type, value, min_order, max_discount, active, expires_at').eq('code', code).maybeSingle();
      if (error) throw error;
      if (!data || !data.active) return res.status(404).json({ error: 'Coupon not found' });
      return res.status(200).json(data);
    }
    const admin = await requireAdmin(req);
    if (admin.error) return res.status(admin.status).json({ error: admin.error });

    if (req.method === 'GET') {
      const { data, error } = await supabase.from('coupons').select('*').order('id', { ascending: false });
      if (error) throw error;
      return res.status(200).json(data || []);
    }
    const body = readBody(req);
    if (req.method === 'POST') {
      const code = String(body.code || '').trim().toUpperCase();
      if (!code) return res.status(400).json({ error: 'Coupon code is required' });
      if (!['percent', 'flat', 'shipping'].includes(body.type)) return res.status(400).json({ error: 'Choose a coupon type' });
      const row = {
        code,
        description: body.description || '',
        type: body.type,
        value: Number(body.value || 0),
        min_order: Number(body.min_order || 0),
        max_discount: body.max_discount ? Number(body.max_discount) : null,
        active: body.active !== false,
        expires_at: body.expires_at || null,
        usage_limit: body.usage_limit ? Number(body.usage_limit) : null,
        used_count: 0,
      };
      const { data, error } = await supabase.from('coupons').insert(row).select().single();
      if (error) throw error;
      return res.status(201).json(data);
    }
    if (req.method === 'PUT') {
      if (!body.id) return res.status(400).json({ error: 'Missing coupon id' });
      const patch = {};
      ['description', 'type', 'active', 'expires_at'].forEach((key) => {
        if (body[key] !== undefined) patch[key] = body[key];
      });
      if (body.code) patch.code = String(body.code).toUpperCase();
      ['value', 'min_order', 'max_discount', 'usage_limit', 'used_count'].forEach((key) => {
        if (body[key] !== undefined) patch[key] = body[key] === '' || body[key] === null ? null : Number(body[key]);
      });
      const { data, error } = await supabase.from('coupons').update(patch).eq('id', body.id).select().single();
      if (error) throw error;
      return res.status(200).json(data);
    }
    if (req.method === 'DELETE') {
      const id = body.id || req.query.id;
      const { error } = await supabase.from('coupons').delete().eq('id', id);
      if (error) throw error;
      return res.status(200).json({ ok: true });
    }
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return fail(res, err);
  }
}
