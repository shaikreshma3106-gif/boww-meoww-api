import supabase from './db-client.js';
import { cors, readBody, fail, requireAdmin, slugify } from '../server/auth.js';

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  try {
    if (req.method === 'GET') {
      const { data, error } = await supabase.from('categories').select('*').order('sort_order', { ascending: true });
      if (error) throw error;
      return res.status(200).json(data || []);
    }
    const admin = await requireAdmin(req);
    if (admin.error) return res.status(admin.status).json({ error: admin.error });
    const body = readBody(req);

    if (req.method === 'POST') {
      const name = String(body.name || '').trim();
      if (!name) return res.status(400).json({ error: 'Category name is required' });
      const row = {
        name,
        slug: slugify(body.slug || name),
        description: body.description || '',
        image_url: body.image_url || '',
        sort_order: Number(body.sort_order || 0),
      };
      const { data, error } = await supabase.from('categories').insert(row).select().single();
      if (error) throw error;
      return res.status(201).json(data);
    }

    if (req.method === 'PUT') {
      if (!body.id) return res.status(400).json({ error: 'Missing category id' });
      const patch = {};
      if (body.name !== undefined) patch.name = String(body.name).trim();
      if (body.slug !== undefined || body.name !== undefined) patch.slug = slugify(body.slug || body.name);
      if (body.description !== undefined) patch.description = body.description;
      if (body.image_url !== undefined) patch.image_url = body.image_url;
      if (body.sort_order !== undefined) patch.sort_order = Number(body.sort_order);
      const { data, error } = await supabase.from('categories').update(patch).eq('id', body.id).select().single();
      if (error) throw error;
      if (patch.slug || patch.name) {
        await supabase.from('products').update({
          category_slug: data.slug,
          category_name: data.name,
        }).eq('category_id', data.id);
      }
      return res.status(200).json(data);
    }

    if (req.method === 'DELETE') {
      const id = body.id || req.query.id;
      const { count } = await supabase.from('products').select('id', { count: 'exact', head: true }).eq('category_id', id);
      if (count) return res.status(400).json({ error: 'Move products out of this category before deleting it' });
      const { error } = await supabase.from('categories').delete().eq('id', id);
      if (error) throw error;
      return res.status(200).json({ ok: true });
    }
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return fail(res, err);
  }
}
