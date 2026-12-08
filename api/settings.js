import supabase from './db-client.js';
import { cors, readBody, fail, requireAdmin } from '../server/auth.js';

const EDITABLE = [
  'announcement', 'contact_email', 'contact_phone', 'whatsapp', 'instagram',
  'studio_address', 'city', 'state', 'pincode', 'gstin', 'free_shipping_above',
  'shipping_charge', 'cod_fee', 'cod_enabled', 'gst_percent', 'return_days',
  'hero_eyebrow', 'hero_title', 'hero_subtitle', 'handmade_title', 'handmade_text',
  'gift_title', 'gift_text', 'about_text', 'store_name', 'tagline',
];

const CHANNEL_FIELDS = ['whatsapp_number', 'whatsapp_enabled', 'whatsapp_template', 'upi_id', 'upi_name', 'upi_qr_url'];

const DEFAULT_TEMPLATE = `Hello BOWW & MEOWW!
I would like to place an order.
{{name_line}}
Order reference: {{reference}}

Products:
{{products}}

Subtotal: {{subtotal}}
Shipping: {{shipping}}
Estimated Total: {{total}}

Please confirm availability and delivery details.`;

async function readChannel() {
  const fallback = {
    id: 1,
    whatsapp_number: '919829011024',
    whatsapp_enabled: true,
    whatsapp_template: DEFAULT_TEMPLATE,
    upi_id: 'bowwandmeoww@oksbi',
    upi_name: 'BOWW & MEOWW',
    upi_qr_url: '',
  };
  try {
    const { data, error } = await supabase.from('channel_settings').select('*').eq('id', 1).maybeSingle();
    if (error || !data) return fallback;
    return { ...fallback, ...data };
  } catch {
    return fallback;
  }
}

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  try {
    if (req.method === 'GET') {
      const { data, error } = await supabase.from('store_settings').select('*').eq('id', 1).maybeSingle();
      if (error) throw error;
      const channel = await readChannel();
      return res.status(200).json({ ...(data || {}), ...channel });
    }
    if (req.method === 'PUT') {
      const admin = await requireAdmin(req);
      if (admin.error) return res.status(admin.status).json({ error: admin.error });
      const body = readBody(req);
      const patch = {};
      EDITABLE.forEach((key) => {
        if (body[key] !== undefined) patch[key] = body[key];
      });
      let data = {};
      if (Object.keys(patch).length) {
        const updated = await supabase.from('store_settings').update(patch).eq('id', 1).select().single();
        if (updated.error) throw updated.error;
        data = updated.data;
      } else {
        const current = await supabase.from('store_settings').select('*').eq('id', 1).maybeSingle();
        if (current.error) throw current.error;
        data = current.data || {};
      }
      const channelPatch = {};
      CHANNEL_FIELDS.forEach((key) => {
        if (body[key] !== undefined) channelPatch[key] = body[key];
      });
      let channel = await readChannel();
      if (Object.keys(channelPatch).length) {
        const existing = await supabase.from('channel_settings').select('id').eq('id', 1).maybeSingle();
        if (existing.data) {
          const updated = await supabase.from('channel_settings').update(channelPatch).eq('id', 1).select().single();
          if (updated.error) throw updated.error;
          channel = updated.data;
        } else {
          const inserted = await supabase.from('channel_settings').insert({ id: 1, ...channel, ...channelPatch }).select().single();
          if (inserted.error) throw inserted.error;
          channel = inserted.data;
        }
        if (channelPatch.whatsapp_number) {
          const digits = String(channelPatch.whatsapp_number).replace(/\D/g, '');
          const display = digits.length > 10 ? `+${digits}` : channelPatch.whatsapp_number;
          await supabase.from('store_settings').update({ whatsapp: display }).eq('id', 1);
        }
      }
      return res.status(200).json({ ...data, ...channel });
    }
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return fail(res, err);
  }
}
