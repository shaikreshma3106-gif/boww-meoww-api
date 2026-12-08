import supabase from './db-client.js';
import { cors, readBody, fail, requireUser } from '../server/auth.js';

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  try {
    const auth = await requireUser(req);
    if (auth.error) return res.status(auth.status).json({ error: auth.error });
    if (req.method === 'GET') {
      const { data, error } = await supabase.from('wishlists').select('product_id').eq('user_id', auth.user.id);
      if (error) throw error;
      return res.status(200).json((data || []).map((row) => row.product_id));
    }
    if (req.method === 'PUT') {
      const ids = [...new Set((readBody(req).product_ids || []).map(Number).filter(Boolean))];
      const { error: deleteError } = await supabase.from('wishlists').delete().eq('user_id', auth.user.id);
      if (deleteError) throw deleteError;
      if (ids.length) {
        const { error } = await supabase.from('wishlists').insert(ids.map((product_id) => ({ user_id: auth.user.id, product_id })));
        if (error) throw error;
      }
      return res.status(200).json({ ok: true });
    }
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return fail(res, err);
  }
}
