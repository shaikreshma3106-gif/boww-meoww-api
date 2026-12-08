import supabase from './db-client.js';
import { cors, readBody, fail, requireUser } from '../server/auth.js';
import { asArray, num } from '../server/pricing.js';

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  try {
    const auth = await requireUser(req);
    if (auth.error) return res.status(auth.status).json({ error: auth.error });
    if (req.method === 'GET') {
      const { data, error } = await supabase.from('cart_items').select('*').eq('user_id', auth.user.id);
      if (error) throw error;
      const ids = [...new Set((data || []).map((row) => row.product_id))];
      let products = [];
      if (ids.length) {
        const found = await supabase.from('products').select('*').in('id', ids);
        if (found.error) throw found.error;
        products = found.data || [];
      }
      const items = (data || []).map((row) => {
        const product = products.find((item) => item.id === row.product_id);
        if (!product) return null;
        const colours = asArray(product.colours);
        const colour = colours.find((item) => item.name === row.colour);
        const images = asArray(product.images);
        return {
          product_id: product.id,
          name: product.name,
          slug: product.slug,
          sku: product.sku,
          image: images[0] || '',
          colour: row.colour,
          colour_hex: colour?.hex || '#E8B7B4',
          price: num(product.sale_price),
          mrp: num(product.price),
          quantity: row.quantity,
          stock: num(colour?.stock),
          gst_percent: num(product.gst_percent || 5),
          hsn: product.hsn || '9615',
        };
      }).filter(Boolean);
      return res.status(200).json(items);
    }
    if (req.method === 'PUT') {
      const { items } = readBody(req);
      const { error: deleteError } = await supabase.from('cart_items').delete().eq('user_id', auth.user.id);
      if (deleteError) throw deleteError;
      const rows = (items || []).filter((item) => item.product_id && item.quantity > 0).map((item) => ({
        user_id: auth.user.id,
        product_id: item.product_id,
        colour: item.colour || '',
        quantity: Math.min(20, Math.max(1, Math.floor(Number(item.quantity)))),
      }));
      if (rows.length) {
        const { error } = await supabase.from('cart_items').insert(rows);
        if (error) throw error;
      }
      return res.status(200).json({ ok: true });
    }
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return fail(res, err);
  }
}
