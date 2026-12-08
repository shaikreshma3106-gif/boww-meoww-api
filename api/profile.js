import supabase from './db-client.js';
import { cors, readBody, fail, requireUser } from '../server/auth.js';
import { cleanPhone, validPhone } from '../server/india.js';

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  try {
    const auth = await requireUser(req);
    if (auth.error) return res.status(auth.status).json({ error: auth.error });
    if (req.method === 'GET') {
      if (auth.profile) return res.status(200).json(auth.profile);
      const row = {
        user_id: auth.user.id,
        email: auth.user.email,
        full_name: auth.user.user_metadata?.full_name || auth.user.email?.split('@')[0] || 'Guest',
        phone: '',
        role: 'customer',
      };
      const { data, error } = await supabase.from('profiles').insert(row).select().single();
      if (error) throw error;
      return res.status(200).json(data);
    }
    if (req.method === 'PUT') {
      const body = readBody(req);
      const patch = {};
      if (body.full_name !== undefined) {
        if (String(body.full_name).trim().length < 2) return res.status(400).json({ error: 'Please enter your name' });
        patch.full_name = String(body.full_name).trim();
      }
      if (body.phone !== undefined && String(body.phone).trim()) {
        const phone = cleanPhone(body.phone);
        if (!validPhone(phone)) return res.status(400).json({ error: 'Enter a valid 10-digit Indian mobile number' });
        patch.phone = phone;
      }
      if (!auth.profile) return res.status(400).json({ error: 'Profile not ready' });
      const { data, error } = await supabase.from('profiles').update(patch).eq('user_id', auth.user.id).select().single();
      if (error) throw error;
      return res.status(200).json(data);
    }
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return fail(res, err);
  }
}
