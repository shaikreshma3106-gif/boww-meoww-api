import supabase from './db-client.js';
import { cors, readBody, fail, requireUser, requireAdmin } from '../server/auth.js';

async function refreshRating(productId) {
  const { data } = await supabase.from('reviews').select('rating').eq('product_id', productId).eq('approved', true);
  const rows = data || [];
  const count = rows.length;
  const avg = count ? rows.reduce((sum, row) => sum + Number(row.rating), 0) / count : 0;
  await supabase.from('products').update({
    rating: Math.round(avg * 10) / 10,
    review_count: count,
  }).eq('id', productId);
}

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  try {
    if (req.method === 'GET') {
      let query = supabase.from('reviews').select('*').order('created_at', { ascending: false });
      if (req.query.product_id) query = query.eq('product_id', Number(req.query.product_id));
      if (req.query.featured === '1') query = query.eq('featured', true);
      const admin = req.query.all === '1' ? await requireAdmin(req) : null;
      if (!admin || admin.error) query = query.eq('approved', true);
      if (req.query.limit) query = query.limit(Math.min(50, Number(req.query.limit)));
      const { data, error } = await query;
      if (error) throw error;
      return res.status(200).json(data || []);
    }

    if (req.method === 'POST') {
      const auth = await requireUser(req);
      if (auth.error) return res.status(auth.status).json({ error: auth.error });
      const body = readBody(req);
      const rating = Number(body.rating);
      const text = String(body.body || '').trim();
      if (!body.product_id) return res.status(400).json({ error: 'Missing product' });
      if (rating < 1 || rating > 5) return res.status(400).json({ error: 'Choose a rating from 1 to 5' });
      if (text.length < 8) return res.status(400).json({ error: 'Please write a little more about the piece' });
      const product = await supabase.from('products').select('id, name').eq('id', body.product_id).maybeSingle();
      if (!product.data) return res.status(404).json({ error: 'Product not found' });
      const existing = await supabase.from('reviews').select('id').eq('product_id', body.product_id).eq('user_id', auth.user.id).maybeSingle();
      if (existing.data) return res.status(400).json({ error: 'You have already reviewed this piece' });
      const row = {
        product_id: product.data.id,
        product_name: product.data.name,
        user_id: auth.user.id,
        user_name: auth.profile?.full_name || auth.user.email?.split('@')[0] || 'Guest',
        city: body.city || auth.profile?.city || '',
        rating,
        title: String(body.title || '').trim(),
        body: text,
        approved: false,
        featured: false,
      };
      const { data, error } = await supabase.from('reviews').insert(row).select().single();
      if (error) throw error;
      return res.status(201).json(data);
    }

    const admin = await requireAdmin(req);
    if (admin.error) return res.status(admin.status).json({ error: admin.error });
    const body = readBody(req);

    if (req.method === 'PUT') {
      if (!body.id) return res.status(400).json({ error: 'Missing review id' });
      const patch = {};
      if (body.approved !== undefined) patch.approved = !!body.approved;
      if (body.featured !== undefined) patch.featured = !!body.featured;
      const { data, error } = await supabase.from('reviews').update(patch).eq('id', body.id).select().single();
      if (error) throw error;
      await refreshRating(data.product_id);
      return res.status(200).json(data);
    }

    if (req.method === 'DELETE') {
      const id = body.id || req.query.id;
      const existing = await supabase.from('reviews').select('product_id').eq('id', id).maybeSingle();
      const { error } = await supabase.from('reviews').delete().eq('id', id);
      if (error) throw error;
      if (existing.data) await refreshRating(existing.data.product_id);
      return res.status(200).json({ ok: true });
    }
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return fail(res, err);
  }
}
