import supabase from './db-client.js';
import { cors, readBody, fail, requireAdmin, slugify } from '../server/auth.js';
import { asArray, num } from '../server/pricing.js';

function normaliseColours(colours) {
  return asArray(colours).map((colour) => ({
    name: String(colour.name || '').trim(),
    hex: colour.hex || '#E8B7B4',
    stock: Math.max(0, Math.floor(num(colour.stock))),
  })).filter((colour) => colour.name);
}

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  try {
    if (req.method === 'GET') {
      const { slug, id, category, q, sort, min, max, featured, bestseller, is_new, is_gift, handmade, limit, ids } = req.query;
      let query = supabase.from('products').select('*');
      let showAll = false;
      if (req.query.all === '1') {
        const admin = await requireAdmin(req);
        showAll = !admin.error;
      }
      if (!showAll && !slug && !id) query = query.eq('active', true);
      if (slug) query = query.eq('slug', slug);
      if (id) query = query.eq('id', Number(id));
      if (ids) {
        const list = String(ids).split(',').map(Number).filter(Boolean);
        if (list.length) query = query.in('id', list);
      }
      if (category) query = query.eq('category_slug', category);
      if (featured === '1') query = query.eq('featured', true);
      if (bestseller === '1') query = query.eq('bestseller', true);
      if (is_new === '1') query = query.eq('is_new', true);
      if (is_gift === '1') query = query.eq('is_gift', true);
      if (handmade === '1') query = query.eq('handmade', true);
      if (min) query = query.gte('sale_price', Number(min));
      if (max) query = query.lte('sale_price', Number(max));
      if (q) {
        const safe = String(q).replace(/[%_,]/g, '').slice(0, 60);
        if (safe) query = query.or(`name.ilike.%${safe}%,description.ilike.%${safe}%,sku.ilike.%${safe}%`);
      }
      const sortMap = {
        price_asc: ['sale_price', true],
        price_desc: ['sale_price', false],
        popularity: ['rating', false],
        newest: ['created_at', false],
        name: ['name', true],
      };
      const chosen = sortMap[sort] || ['created_at', false];
      query = query.order(chosen[0], { ascending: chosen[1] });
      if (limit) query = query.limit(Math.min(100, Number(limit) || 24));
      if (slug || id) {
        const { data, error } = await query.maybeSingle();
        if (error) throw error;
        if (!data) return res.status(404).json({ error: 'Product not found' });
        return res.status(200).json(data);
      }
      const { data, error } = await query;
      if (error) throw error;
      return res.status(200).json(data || []);
    }

    const admin = await requireAdmin(req);
    if (admin.error) return res.status(admin.status).json({ error: admin.error });
    const body = readBody(req);

    if (req.method === 'POST' || req.method === 'PUT') {
      let category = null;
      if (body.category_id) {
        const found = await supabase.from('categories').select('*').eq('id', body.category_id).maybeSingle();
        if (found.error) throw found.error;
        category = found.data;
      } else if (body.category_slug) {
        const found = await supabase.from('categories').select('*').eq('slug', body.category_slug).maybeSingle();
        category = found.data;
      }
      const colours = body.colours !== undefined ? normaliseColours(body.colours) : undefined;
      const patch = {};
      if (body.name !== undefined) patch.name = String(body.name).trim();
      if (body.slug !== undefined || body.name !== undefined) patch.slug = slugify(body.slug || body.name);
      if (body.sku !== undefined) patch.sku = String(body.sku).trim();
      if (body.description !== undefined) patch.description = body.description;
      if (body.details !== undefined) patch.details = body.details;
      if (body.price !== undefined) patch.price = Math.round(num(body.price));
      if (body.sale_price !== undefined) patch.sale_price = Math.round(num(body.sale_price));
      if (body.featured !== undefined) patch.featured = !!body.featured;
      if (body.bestseller !== undefined) patch.bestseller = !!body.bestseller;
      if (body.is_new !== undefined) patch.is_new = !!body.is_new;
      if (body.is_gift !== undefined) patch.is_gift = !!body.is_gift;
      if (body.handmade !== undefined) patch.handmade = !!body.handmade;
      if (body.active !== undefined) patch.active = !!body.active;
      if (body.images !== undefined) patch.images = asArray(body.images).map(String).filter(Boolean);
      if (body.gst_percent !== undefined) patch.gst_percent = num(body.gst_percent);
      if (body.hsn !== undefined) patch.hsn = body.hsn || '9615';
      if (colours) {
        patch.colours = colours;
        patch.stock = colours.reduce((sum, colour) => sum + colour.stock, 0);
      }
      if (category) {
        patch.category_id = category.id;
        patch.category_slug = category.slug;
        patch.category_name = category.name;
      }
      if (patch.sale_price !== undefined && patch.price !== undefined && patch.sale_price > patch.price) {
        return res.status(400).json({ error: 'Discount price cannot be higher than MRP' });
      }
      if (req.method === 'POST') {
        if (!patch.name || !patch.sku) return res.status(400).json({ error: 'Name and SKU are required' });
        if (!patch.slug) patch.slug = slugify(patch.name);
        patch.rating = 0;
        patch.review_count = 0;
        patch.active = patch.active !== false;
        const { data, error } = await supabase.from('products').insert(patch).select().single();
        if (error) throw error;
        return res.status(201).json(data);
      }
      const id = body.id || req.query.id;
      if (!id) return res.status(400).json({ error: 'Missing product id' });
      const { data, error } = await supabase.from('products').update(patch).eq('id', id).select().single();
      if (error) throw error;
      return res.status(200).json(data);
    }

    if (req.method === 'DELETE') {
      const id = readBody(req).id || req.query.id;
      if (!id) return res.status(400).json({ error: 'Missing product id' });
      const { error } = await supabase.from('products').delete().eq('id', id);
      if (error) throw error;
      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return fail(res, err);
  }
}
