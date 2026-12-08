import supabase from './db-client.js';
import { cors, fail, requireAdmin } from '../server/auth.js';
import { num } from '../server/pricing.js';

function dayKey(value) {
  return new Date(value).toISOString().slice(0, 10);
}

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const admin = await requireAdmin(req);
    if (admin.error) return res.status(admin.status).json({ error: admin.error });
    const [ordersRes, productsRes, profilesRes, messagesRes, reviewsRes] = await Promise.all([
      supabase.from('orders').select('*').order('created_at', { ascending: false }).limit(500),
      supabase.from('products').select('id, name, stock, colours, sale_price, active'),
      supabase.from('profiles').select('*').order('created_at', { ascending: false }),
      supabase.from('contact_messages').select('*').order('created_at', { ascending: false }).limit(20),
      supabase.from('reviews').select('id, approved').eq('approved', false),
    ]);
    if (ordersRes.error) throw ordersRes.error;
    const orders = ordersRes.data || [];
    const products = productsRes.data || [];
    const recognised = (order) => !['cancelled', 'payment_pending'].includes(order.status) && ['paid', 'cod'].includes(order.payment_status);
    const revenueOrders = orders.filter(recognised);
    const revenue = revenueOrders.reduce((sum, order) => sum + num(order.total), 0);
    const today = new Date().toISOString().slice(0, 10);
    const todayOrders = orders.filter((order) => dayKey(order.created_at) === today);
    const statusCounts = {};
    orders.forEach((order) => { statusCounts[order.status] = (statusCounts[order.status] || 0) + 1; });
    const methods = {};
    revenueOrders.forEach((order) => { methods[order.payment_method] = (methods[order.payment_method] || 0) + num(order.total); });
    const productSales = {};
    revenueOrders.forEach((order) => {
      (order.items || []).forEach((item) => {
        const key = item.name;
        if (!productSales[key]) productSales[key] = { name: key, qty: 0, revenue: 0 };
        productSales[key].qty += num(item.quantity);
        productSales[key].revenue += num(item.line_total);
      });
    });
    const topProducts = Object.values(productSales).sort((a, b) => b.revenue - a.revenue).slice(0, 6);
    const days = [];
    for (let i = 13; i >= 0; i -= 1) {
      const date = new Date();
      date.setDate(date.getDate() - i);
      const key = date.toISOString().slice(0, 10);
      const dayRevenue = revenueOrders.filter((order) => dayKey(order.created_at) === key).reduce((sum, order) => sum + num(order.total), 0);
      const dayCount = orders.filter((order) => dayKey(order.created_at) === key).length;
      days.push({ date: key, revenue: dayRevenue, orders: dayCount });
    }
    const lowStock = products.filter((product) => num(product.stock) <= 8 && product.active !== false);
    const customers = (profilesRes.data || []).filter((profile) => profile.role !== 'admin').map((profile) => {
      const theirs = orders.filter((order) => order.user_id === profile.user_id || order.email === profile.email);
      return {
        ...profile,
        orders: theirs.length,
        spent: theirs.filter(recognised).reduce((sum, order) => sum + num(order.total), 0),
      };
    });
    return res.status(200).json({
      revenue,
      orders: orders.length,
      recognised_orders: revenueOrders.length,
      average_order: revenueOrders.length ? Math.round(revenue / revenueOrders.length) : 0,
      today_orders: todayOrders.length,
      today_revenue: todayOrders.filter(recognised).reduce((sum, order) => sum + num(order.total), 0),
      status_counts: statusCounts,
      methods,
      top_products: topProducts,
      days,
      low_stock: lowStock,
      recent_orders: orders.slice(0, 8),
      customers,
      customer_count: customers.length,
      messages: messagesRes.data || [],
      pending_reviews: (reviewsRes.data || []).length,
      product_count: products.length,
    });
  } catch (err) {
    return fail(res, err);
  }
}
