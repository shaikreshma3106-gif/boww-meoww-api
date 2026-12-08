import supabase from './db-client.js';
import { cors, readBody, fail, requireAdmin } from '../server/auth.js';

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  try {
    if (req.method === 'POST') {
      const email = String(readBody(req).email || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Enter a valid email address' });
      const existing = await supabase.from('newsletter').select('id').eq('email', email).maybeSingle();
      if (existing.data) return res.status(200).json({ ok: true, already: true });
      const { data, error } = await supabase.from('newsletter').insert({ email }).select().single();
      if (error) throw error;
      return res.status(201).json(data);
    }
    if (req.method === 'GET') {
      const admin = await requireAdmin(req);
      if (admin.error) return res.status(admin.status).json({ error: admin.error });
      const { data, error } = await supabase.from('newsletter').select('*').order('created_at', { ascending: false });
      if (error) throw error;
      return res.status(200).json(data || []);
    }
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return fail(res, err);
  }
}
