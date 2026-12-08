import { cors, readBody, fail } from '../server/auth.js';
import { buildQuote } from '../server/pricing.js';

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const body = readBody(req);
    const quote = await buildQuote({
      items: body.items || [],
      couponCode: body.coupon_code,
      paymentMethod: body.payment_method,
    });
    const { settings, ...publicQuote } = quote;
    return res.status(200).json({
      ...publicQuote,
      cod_enabled: settings.cod_enabled !== false,
      return_days: settings.return_days || 7,
    });
  } catch (err) {
    return fail(res, err);
  }
}
