import supabase from './db-client.js';
import { cors, readBody, fail, requireAdmin } from '../server/auth.js';

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  try {
    if (req.method === 'GET') {
      let query = supabase.from('faqs').select('*').order('sort_order', { ascending: true });
      if (req.query.all !== '1') query = query.eq('active', true);
      const { data, error } = await query;
      if (error) throw error;
      return res.status(200).json(data || []);
    }
    const admin = await requireAdmin(req);
    if (admin.error) return res.status(admin.status).json({ error: admin.error });
    const body = readBody(req);
    if (req.method === 'POST') {
      if (!body.question || !body.answer) return res.status(400).json({ error: 'Question and answer are required' });
      const { data, error } = await supabase.from('faqs').insert({
        question: body.question,
        answer: body.answer,
        sort_order: Number(body.sort_order || 0),
        active: body.active !== false,
      }).select().single();
      if (error) throw error;
      return res.status(201).json(data);
    }
    if (req.method === 'PUT') {
      const { data, error } = await supabase.from('faqs').update({
        question: body.question,
        answer: body.answer,
        sort_order: Number(body.sort_order || 0),
        active: body.active !== false,
      }).eq('id', body.id).select().single();
      if (error) throw error;
      return res.status(200).json(data);
    }
    if (req.method === 'DELETE') {
      const { error } = await supabase.from('faqs').delete().eq('id', body.id);
      if (error) throw error;
      return res.status(200).json({ ok: true });
    }
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return fail(res, err);
  }
}
