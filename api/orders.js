const crypto = require('crypto');
// Prices live here so a visitor cannot change them. Keep in step with the website.
const P = { p1:['The Regent',2880], p2:['The Aurelia',2450], p3:['The Meridian',3200], p4:['The Sovereign',4600], p5:['The Heritage',1980], p6:['The Solstice',2150] };
const STATUS = ['new','confirmed','shipped','delivered','cancelled'];
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

async function db(...cmd) {
  const r = await fetch(URL_, { method:'POST', headers:{ Authorization:'Bearer '+TOKEN }, body:JSON.stringify(cmd) });
  const j = await r.json();
  if (!r.ok || j.error) throw new Error(j.error || 'Database error');
  return j.result;
}
const hash = s => crypto.createHash('sha256').update(String(s)).digest();
const isAdmin = req => !!process.env.ADMIN_PASSWORD &&
  crypto.timingSafeEqual(hash(req.headers['x-admin-password'] || ''), hash(process.env.ADMIN_PASSWORD));
const clean = (v, n=200) => String(v || '').trim().slice(0, n);
async function limit(req, name, max) {
  const key = name+':'+String(req.headers['x-forwarded-for'] || '').split(',')[0];
  const n = await db('INCR', key);
  if (n === 1) await db('EXPIRE', key, 600);
  return n <= max;
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const send = (code, data) => res.status(code).json(data);
  try {
    if (!URL_ || !TOKEN) return send(500, { error:'Database is not connected' });
    const b = req.body || {};
    if (req.method === 'POST') {
      if (b.action === 'track') {
        if (!await limit(req, 'track', 20)) return send(429, { error:'Too many attempts. Wait 10 minutes.' });
        const raw = await db('HGET', 'lw:orders', clean(b.id, 20).toUpperCase());
        const o = raw && JSON.parse(raw);
        const tail = v => String(v || '').replace(/\D/g, '').slice(-8);
        if (!o || tail(b.phone).length < 8 || tail(o.phone) !== tail(b.phone)) return send(404, { error:'No order found with these details.' });
        const { id, date, status, items, subtotal, tracking } = o;
        return send(200, { id, date, status, items, subtotal, tracking });
      }
      if (!await limit(req, 'order', 5)) return send(429, { error:'Too many orders. Please try again later.' });
      const c = {};
      for (const k of ['name','phone','email','address','city','postal','country','notes']) c[k] = clean(b[k], k==='address'||k==='notes' ? 400 : 100);
      if (!c.name || !c.address || !c.city || !c.postal || !/^[0-9+ \-]{8,18}$/.test(c.phone)) return send(400, { error:'Please check your details.' });
      const items = (Array.isArray(b.items) ? b.items : []).slice(0, 20)
        .filter(i => i && Object.hasOwn(P, i.id))
        .map(i => ({ id:i.id, name:P[i.id][0], price:P[i.id][1], qty:Math.min(10, Math.max(1, parseInt(i.q, 10) || 1)) }));
      if (!items.length) return send(400, { error:'Your bag is empty.' });
      const id = 'LW-' + crypto.randomBytes(4).toString('hex').toUpperCase();
      const order = { id, date:new Date().toISOString(), status:'new', payment:'Cash on Delivery', ...c, items,
        subtotal: items.reduce((s, i) => s + i.price * i.qty, 0) };
      await db('HSET', 'lw:orders', id, JSON.stringify(order));
      return send(201, { id });
    }
    if (!isAdmin(req)) {
      const ok = await limit(req, 'login', 10);
      return send(ok ? 401 : 429, { error: ok ? 'Wrong password' : 'Too many attempts. Wait 10 minutes.' });
    }
    if (req.method === 'GET') {
      const all = (await db('HVALS', 'lw:orders')).map(x => JSON.parse(x));
      return send(200, all.sort((a, b) => b.date.localeCompare(a.date)));
    }
    if (req.method === 'PATCH') {
      const raw = await db('HGET', 'lw:orders', clean(b.id, 20));
      if (!raw || (b.status !== undefined && !STATUS.includes(b.status))) return send(400, { error:'Order not found or bad status' });
      const order = JSON.parse(raw);
      if (b.status !== undefined) order.status = b.status;
      if (b.adminNote !== undefined) order.adminNote = clean(b.adminNote, 500);
      if (b.tracking !== undefined) order.tracking = clean(b.tracking, 80);
      await db('HSET', 'lw:orders', order.id, JSON.stringify(order));
      return send(200, order);
    }
    if (req.method === 'DELETE') {
      await db('HDEL', 'lw:orders', clean(b.id, 20));
      return send(200, {});
    }
    return send(405, { error:'Method not allowed' });
  } catch (e) {
    console.error(e);
    return send(500, { error:'Something went wrong. Please try again.' });
  }
};
