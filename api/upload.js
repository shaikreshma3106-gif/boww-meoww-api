import supabase from './db-client.js';
import { cors, readBody, fail, requireAdmin } from '../server/auth.js';

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const admin = await requireAdmin(req);
    if (admin.error) return res.status(admin.status).json({ error: admin.error });
    const { fileName, fileBase64, contentType } = readBody(req);
    if (!fileBase64) return res.status(400).json({ error: 'No file received' });
    const safe = String(fileName || 'image.jpg').toLowerCase().replace(/[^a-z0-9.]+/g, '-').slice(-40);
    const path = `products/${Date.now()}-${safe}`;
    const buffer = Buffer.from(fileBase64, 'base64');
    if (buffer.length > 4_500_000) return res.status(400).json({ error: 'Image is too large. Please use a photo under 4 MB.' });
    const { error } = await supabase.storage.from('product-images').upload(path, buffer, {
      contentType: contentType || 'image/jpeg',
      upsert: true,
    });
    if (error) throw error;
    const { data } = supabase.storage.from('product-images').getPublicUrl(path);
    return res.status(200).json({ url: data.publicUrl });
  } catch (err) {
    return fail(res, err);
  }
}
