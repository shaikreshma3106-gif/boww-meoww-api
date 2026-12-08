import supabase from '../api/db-client.js';

export function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

export function asArray(raw) {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

export function httpError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

export async function getSettings() {
  const { data, error } = await supabase.from('store_settings').select('*').eq('id', 1).maybeSingle();
  if (error) throw error;
  return data || {
    free_shipping_above: 999,
    shipping_charge: 79,
    cod_fee: 0,
    cod_enabled: true,
    gst_percent: 5,
    return_days: 7,
    store_name: 'BOWW & MEOWW',
  };
}

export async function buildQuote({ items, couponCode, paymentMethod }) {
  if (!Array.isArray(items) || items.length === 0) throw httpError('Your bag is empty');
  const ids = [...new Set(items.map((i) => Number(i.product_id)).filter(Boolean))];
  const { data: products, error } = await supabase.from('products').select('*').in('id', ids);
  if (error) throw error;
  const settings = await getSettings();
  const lines = [];

  for (const item of items) {
    const product = (products || []).find((row) => row.id === Number(item.product_id));
    if (!product || product.active === false) throw httpError('A piece in your bag is no longer available');
    const colours = asArray(product.colours);
    const colour = colours.find((c) => c.name === item.colour);
    if (!colour) throw httpError(`Choose an available colour for ${product.name}`);
    const quantity = Math.floor(Number(item.quantity));
    if (!quantity || quantity < 1) throw httpError('Invalid quantity');
    if (quantity > num(colour.stock)) {
      throw httpError(`Only ${colour.stock} left of ${product.name} in ${colour.name}`);
    }
    const unit = num(product.sale_price);
    const images = asArray(product.images);
    lines.push({
      product_id: product.id,
      name: product.name,
      slug: product.slug,
      sku: product.sku,
      image: images[0] || '',
      colour: colour.name,
      colour_hex: colour.hex || '#E8B7B4',
      quantity,
      unit_price: unit,
      mrp: num(product.price),
      line_total: unit * quantity,
      gst_percent: num(product.gst_percent || settings.gst_percent || 5),
      hsn: product.hsn || '9615',
    });
  }

  const subtotal = lines.reduce((sum, line) => sum + line.line_total, 0);
  let discount = 0;
  let freeShip = false;
  let coupon = null;
  const code = String(couponCode || '').trim().toUpperCase();

  if (code) {
    const { data: row, error: couponError } = await supabase.from('coupons').select('*').eq('code', code).maybeSingle();
    if (couponError) throw couponError;
    if (!row || !row.active) throw httpError('This coupon is not valid');
    if (row.expires_at && new Date(row.expires_at) < new Date()) throw httpError('This coupon has expired');
    if (row.usage_limit && num(row.used_count) >= num(row.usage_limit)) throw httpError('This coupon has reached its limit');
    if (subtotal < num(row.min_order)) throw httpError(`Add \u20b9${num(row.min_order) - subtotal} more to use ${row.code}`);
    if (row.type === 'percent') {
      discount = Math.round((subtotal * num(row.value)) / 100);
      if (row.max_discount) discount = Math.min(discount, num(row.max_discount));
    } else if (row.type === 'flat') {
      discount = Math.min(num(row.value), subtotal);
    } else if (row.type === 'shipping') {
      freeShip = true;
    }
    coupon = { code: row.code, type: row.type, description: row.description, value: num(row.value) };
  }

  const afterDiscount = Math.max(0, subtotal - discount);
  const threshold = num(settings.free_shipping_above ?? 999);
  const shipCharge = num(settings.shipping_charge ?? 79);
  const shipping = freeShip || afterDiscount === 0 || afterDiscount >= threshold ? 0 : shipCharge;
  let codFee = 0;
  if (paymentMethod === 'cod') {
    if (settings.cod_enabled === false) throw httpError('Cash on Delivery is currently unavailable');
    codFee = num(settings.cod_fee || 0);
  }
  const gst = Math.round(lines.reduce((sum, line) => {
    const share = subtotal ? line.line_total / subtotal : 0;
    const discountedLine = line.line_total - discount * share;
    const rate = line.gst_percent / 100;
    return sum + (discountedLine - discountedLine / (1 + rate));
  }, 0) * 100) / 100;
  const total = afterDiscount + shipping + codFee;

  return {
    lines,
    subtotal,
    discount,
    shipping,
    cod_fee: codFee,
    gst,
    taxable: Math.round((afterDiscount - gst) * 100) / 100,
    total,
    coupon,
    free_shipping_above: threshold,
    shipping_charge: shipCharge,
    amount_to_free_shipping: Math.max(0, threshold - afterDiscount),
    settings,
  };
}

export async function adjustStock(lines, direction) {
  for (const line of lines) {
    const { data: product, error } = await supabase.from('products').select('id, colours').eq('id', line.product_id).maybeSingle();
    if (error || !product) continue;
    const colours = asArray(product.colours).map((colour) => {
      if (colour.name !== line.colour) return colour;
      return { ...colour, stock: Math.max(0, num(colour.stock) - direction * num(line.quantity)) };
    });
    const stock = colours.reduce((sum, colour) => sum + num(colour.stock), 0);
    await supabase.from('products').update({ colours, stock }).eq('id', product.id);
  }
}

export async function bumpCoupon(code, delta) {
  if (!code) return;
  const { data } = await supabase.from('coupons').select('id, used_count').eq('code', code).maybeSingle();
  if (!data) return;
  await supabase.from('coupons').update({ used_count: Math.max(0, num(data.used_count) + delta) }).eq('id', data.id);
}
