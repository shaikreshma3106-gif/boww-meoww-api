import supabase from '../api/db-client.js';

export function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

export function readBody(req) {
  if (!req.body) return {};
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch { return {}; }
  }
  return req.body;
}

export function fail(res, err) {
  console.error('API error:', err);
  const status = err.status && Number(err.status) >= 400 ? err.status : 500;
  res.status(status).json({ error: err.message || 'Something went wrong' });
}

export async function getUser(req) {
  const header = req.headers.authorization || req.headers.Authorization || '';
  const token = String(header).replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data?.user) return null;
  return data.user;
}

export async function getProfile(userId) {
  const { data } = await supabase.from('profiles').select('*').eq('user_id', userId).maybeSingle();
  return data;
}

export async function requireUser(req) {
  const user = await getUser(req);
  if (!user) return { error: 'Please sign in to continue', status: 401, user: null, profile: null };
  const profile = await getProfile(user.id);
  return { error: null, status: 200, user, profile };
}

export async function requireAdmin(req) {
  const result = await requireUser(req);
  if (result.error) return result;
  if (!result.profile || result.profile.role !== 'admin') {
    return { error: 'Admin access required', status: 403, user: result.user, profile: result.profile };
  }
  return result;
}

export function slugify(value) {
  return String(value || '')
    .toLowerCase()
    .trim()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 80);
}

export function orderNumber() {
  const n = Date.now().toString().slice(-7);
  const r = Math.floor(Math.random() * 90 + 10);
  return `BM${n}${r}`;
}
