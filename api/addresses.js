import supabase from './db-client.js';
import { cors, readBody, fail, requireUser } from '../server/auth.js';
import { INDIAN_STATES, cleanPhone, validPhone, validPin } from '../server/india.js';

function validate(body) {
  const full_name = String(body.full_name || '').trim();
  const phone = cleanPhone(body.phone);
  const line1 = String(body.line1 || '').trim();
  const city = String(body.city || '').trim();
  const state = String(body.state || '').trim();
  const pincode = String(body.pincode || '').trim();
  if (full_name.length < 2) return 'Please enter a name';
  if (!validPhone(phone)) return 'Enter a valid 10-digit Indian mobile number';
  if (line1.length < 5) return 'Enter a full address';
  if (city.length < 2) return 'Enter a city';
  if (!INDIAN_STATES.includes(state)) return 'Choose an Indian state';
  if (!validPin(pincode)) return 'Enter a valid 6-digit PIN code';
  return null;
}

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  try {
    const auth = await requireUser(req);
    if (auth.error) return res.status(auth.status).json({ error: auth.error });
    if (req.method === 'GET') {
      const { data, error } = await supabase.from('addresses').select('*').eq('user_id', auth.user.id).order('is_default', { ascending: false });
      if (error) throw error;
      return res.status(200).json(data || []);
    }
    const body = readBody(req);
    if (req.method === 'POST') {
      const message = validate(body);
      if (message) return res.status(400).json({ error: message });
      if (body.is_default) await supabase.from('addresses').update({ is_default: false }).eq('user_id', auth.user.id);
      const { data, error } = await supabase.from('addresses').insert({
        user_id: auth.user.id,
        full_name: String(body.full_name).trim(),
        phone: cleanPhone(body.phone),
        line1: String(body.line1).trim(),
        line2: String(body.line2 || '').trim(),
        city: String(body.city).trim(),
        state: body.state,
        pincode: String(body.pincode).trim(),
        label: body.label || 'Home',
        is_default: !!body.is_default,
      }).select().single();
      if (error) throw error;
      return res.status(201).json(data);
    }
    if (req.method === 'PUT') {
      if (!body.id) return res.status(400).json({ error: 'Missing address' });
      const owned = await supabase.from('addresses').select('id').eq('id', body.id).eq('user_id', auth.user.id).maybeSingle();
      if (!owned.data) return res.status(404).json({ error: 'Address not found' });
      const message = validate(body);
      if (message) return res.status(400).json({ error: message });
      if (body.is_default) await supabase.from('addresses').update({ is_default: false }).eq('user_id', auth.user.id);
      const { data, error } = await supabase.from('addresses').update({
        full_name: String(body.full_name).trim(),
        phone: cleanPhone(body.phone),
        line1: String(body.line1).trim(),
        line2: String(body.line2 || '').trim(),
        city: String(body.city).trim(),
        state: body.state,
        pincode: String(body.pincode).trim(),
        label: body.label || 'Home',
        is_default: !!body.is_default,
      }).eq('id', body.id).select().single();
      if (error) throw error;
      return res.status(200).json(data);
    }
    if (req.method === 'DELETE') {
      const id = body.id || req.query.id;
      const { error } = await supabase.from('addresses').delete().eq('id', id).eq('user_id', auth.user.id);
      if (error) throw error;
      return res.status(200).json({ ok: true });
    }
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return fail(res, err);
  }
}
