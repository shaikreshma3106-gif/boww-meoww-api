import supabase from './db-client.js';
import { cors, readBody, fail, requireAdmin } from '../server/auth.js';

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  try {
    if (req.method === 'POST') {
      const body = readBody(req);
      const name = String(body.name || '').trim();
      const email = String(body.email || '').trim().toLowerCase();
      const message = String(body.message || '').trim();
      if (name.length < 2) return res.status(400).json({ error: 'Please enter your name' });
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Enter a valid email' });
      if (message.length < 10) return res.status(400).json({ error: 'Please write a short message' });
      const { data, error } = await supabase.from('contact_messages').insert({
        name,
        email,
        phone: String(body.phone || '').trim(),
        subject: String(body.subject || 'Hello').trim(),
        message,
      }).select().single();
      if (error) throw error;
      return res.status(201).json(data);
    }
    if (req.method === 'GET') {
      const admin = await requireAdmin(req);
      if (admin.error) return res.status(admin.status).json({ error: admin.error });
      const { data, error } = await supabase.from('contact_messages').select('*').order('created_at', { ascending: false });
      if (error) throw error;
      return res.status(200).json(data || []);
    }
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return fail(res, err);
  }
}
