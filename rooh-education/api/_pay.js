// Razorpay: orders, signature checks and course access.
const crypto = require('crypto');
const { sql } = require('./_db');

const keys = () => ({ id: (process.env.RAZORPAY_KEY_ID || '').trim(), secret: (process.env.RAZORPAY_KEY_SECRET || '').trim() });
const configured = () => { const k = keys(); return !!(k.id && k.secret); };
// Test purchases must not unlock anything once live keys are in use.
const isLive = () => keys().id.startsWith('rzp_live_');

async function rzp(method, path, body) {
  const k = keys();
  const r = await fetch('https://api.razorpay.com/v1/' + path, {
    method,
    headers: { authorization: 'Basic ' + Buffer.from(k.id + ':' + k.secret).toString('base64'), 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(12000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error('razorpay ' + r.status + ' ' + ((j.error && j.error.description) || '')), { code: 'razorpay', status: r.status });
  return j;
}

const KIND = { course: { table: 'courses', col: 'course_id', p: 'c' }, ebook: { table: 'ebooks', col: 'ebook_id', p: 'e' } };
const owns = async (uid, id, kind = 'course') => (await sql(`SELECT 1 FROM purchases WHERE user_id=$1 AND ${KIND[kind].col}=$2 AND status='paid' AND live=$3 LIMIT 1`, [uid, id, isLive()])).length > 0;

function validSignature(order, payment, sig) {
  const want = crypto.createHmac('sha256', keys().secret).update(order + '|' + payment).digest('hex');
  const a = Buffer.from(want), b = Buffer.from(String(sig || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Ask Razorpay what happened to an order; mark it paid only for captured money of the right amount.
async function settle(row) {
  const list = (await rzp('GET', `orders/${row.order_id}/payments`)).items || [];
  let pay = list.find((x) => x.status === 'captured');
  if (!pay) {
    const auth = list.find((x) => x.status === 'authorized');
    if (auth) pay = await rzp('POST', `payments/${auth.id}/capture`, { amount: row.amount, currency: 'INR' });
  }
  if (!pay || pay.status !== 'captured' || Number(pay.amount) < row.amount) return false;
  await sql(`UPDATE purchases SET status='paid',payment_id=$2,paid_at=COALESCE(paid_at,now()) WHERE order_id=$1`, [row.order_id, pay.id]);
  return true;
}

// Finish any payment the browser never reported back (tab closed, network drop).
async function recover(uid, cid, kind = 'course') {
  const rows = await sql(`SELECT order_id,amount FROM purchases WHERE user_id=$1 AND ${KIND[kind].col}=$2 AND status='created' AND live=$3 ORDER BY id DESC LIMIT 5`, [uid, cid, isLive()]);
  for (const r of rows) if (await settle(r)) return { paid: true, rows };
  return { paid: false, rows };
}

async function buy(u, cid, kind = 'course') {
  const k = KIND[kind];
  const c = (await sql(`SELECT id,title,price${kind === 'ebook' ? ',pages' : ''} FROM ${k.table} WHERE id=$1`, [cid]))[0];
  if (!c || c.pages === 0) return [404, { error: kind === 'ebook' ? 'Ebook not found' : 'Course not found' }];
  if (!c.price || (await owns(u.id, cid, kind))) return [200, { paid: true }];
  if (!configured()) return [503, { error: 'Payments are not set up yet.' }];
  const rec = await recover(u.id, cid, kind);
  if (rec.paid) return [200, { paid: true }];
  const amount = c.price * 100;
  let order = (rec.rows.find((r) => r.amount === amount) || {}).order_id;
  if (!order) {
    order = (await rzp('POST', 'orders', { amount, currency: 'INR', payment_capture: 1, receipt: `${k.p}${cid}-u${u.id}-${Date.now()}`.slice(0, 40), notes: { course: c.title, user_id: String(u.id) } })).id;
    await sql(`INSERT INTO purchases(user_id,${k.col},buyer_name,buyer_phone,course_title,amount,order_id,live) SELECT $1,$2,name,phone,$3,$4,$5,$6 FROM users WHERE id=$1`, [u.id, cid, c.title, amount, order, isLive()]);
  }
  const phone = (await sql(`SELECT phone FROM users WHERE id=$1`, [u.id]))[0].phone;
  return [200, { key: keys().id, order_id: order, amount, title: c.title, name: u.name, phone: /^\d{10}$/.test(phone) ? '+91' + phone : '' }];
}

async function verify(u, b) {
  const order = String(b.order_id || ''), payment = String(b.payment_id || '');
  const row = (await sql(`SELECT order_id,amount,status FROM purchases WHERE order_id=$1 AND user_id=$2`, [order, u.id]))[0];
  if (!row || !configured() || !validSignature(order, payment, b.signature)) return [400, { error: 'We could not confirm this payment.' }];
  if (row.status === 'paid' || (await settle(row))) return [200, { paid: true }];
  return [202, { paid: false }];
}

async function status() {
  if (!configured()) return { configured: false };
  try { await rzp('GET', 'payments?count=1'); return { configured: true, live: isLive(), ok: true }; }
  catch (e) { return { configured: true, live: isLive(), ok: false, code: e.status || 0 }; }
}

// Unfinished orders with Razorpay's own reason for each failed try (read only).
async function attempts() {
  if (!configured()) return [];
  const rows = await sql(`SELECT order_id,buyer_name,buyer_phone,course_title,amount,created_at FROM purchases WHERE status='created' AND live=$1 ORDER BY id DESC LIMIT 10`, [isLive()]);
  return Promise.all(rows.map(async (r) => {
    try {
      const l = (await rzp('GET', `orders/${r.order_id}/payments`)).items || [];
      return { ...r, tries: l.map((x) => ({ status: x.status, method: x.method, reason: x.error_description, code: x.error_reason, source: x.error_source, step: x.error_step, at: x.created_at })) };
    } catch (e) { return { ...r, tries: null }; }
  }));
}

module.exports = { attempts, owns, recover, buy, verify, status, isLive, configured };
