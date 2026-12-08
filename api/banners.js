import supabase from './db-client.js';
import { cors, readBody, fail, requireAdmin } from '../server/auth.js';

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  try {
    if (req.method === 'GET') {
      let query = supabase.from('banners').select('*').order('sort_order', { ascending: true });
      if (req.query.placement) query = query.eq('placement', req.query.placement);
      if (req.query.all !== '1') query = query.eq('active', true);
      if (req.query.all === '1') {
        const admin = await requireAdmin(req);
        if (admin.error) query = supabase.from('banners').select('*').eq('active', true).order('sort_order');
      }
      const { data, error } = await query;
      if (error) throw error;
      return res.status(200).json(data || []);
    }
    const admin = await requireAdmin(req);
    if (admin.error) return res.status(admin.status).json({ error: admin.error });
    const body = readBody(req);
    if (req.method === 'POST') {
      const { data, error } = await supabase.from('banners').insert({
        title: body.title || '',
        subtitle: body.subtitle || '',
        image_url: body.image_url || '',
        cta_label: body.cta_label || '',
        cta_link: body.cta_link || '/shop',
        placement: body.placement || 'hero',
        active: body.active !== false,
        sort_order: Number(body.sort_order || 0),
      }).select().single();
      if (error) throw error;
      return res.status(201).json(data);
    }
    if (req.method === 'PUT') {
      if (!body.id) return res.status(400).json({ error: 'Missing banner' });
      const patch = {};
      ['title', 'subtitle', 'image_url', 'cta_label', 'cta_link', 'placement', 'active', 'sort_order'].forEach((key) => {
        if (body[key] !== undefined) patch[key] = body[key];
      });
      const { data, error } = await supabase.from('banners').update(patch).eq('id', body.id).select().single();
      if (error) throw error;
      return res.status(200).json(data);
    }
    if (req.method === 'DELETE') {
      const { error } = await supabase.from('banners').delete().eq('id', body.id);
      if (error) throw error;
      return res.status(200).json({ ok: true });
    }
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return fail(res, err);
  }
}
