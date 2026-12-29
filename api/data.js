// Reading Tree data, shared across devices. Off until a database is connected.
const crypto = require('crypto');

let sql = null, ready = null;
function connect() {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (process.env.USE_PGLITE) {
    if (!global.__pg) { const { PGlite } = require('@electric-sql/pglite'); global.__pg = new PGlite(); }
    return async (t, p = []) => (await global.__pg.query(t, p)).rows;
  }
  if (!url) return null;
  const { neon } = require('@neondatabase/serverless');
  const n = neon(url);
  return (t, p = []) => n.query(t, p);
}

async function init() {
  if (!ready) {
    ready = (async () => {
      // The first phone number to sign in becomes the only one that can.
      await sql(`CREATE TABLE IF NOT EXISTS rt_owner(id int PRIMARY KEY, h text NOT NULL)`);
      await sql(`CREATE TABLE IF NOT EXISTS rt_wrong(ip text NOT NULL, at timestamptz NOT NULL DEFAULT now())`);
      await sql(`CREATE TABLE IF NOT EXISTS rt_data(id int PRIMARY KEY, v int NOT NULL, data text NOT NULL)`);
      // Earlier copies are kept, so a bad save can be undone.
      await sql(`CREATE TABLE IF NOT EXISTS rt_history(v int NOT NULL, data text NOT NULL, at timestamptz NOT NULL DEFAULT now())`);
    })().catch((e) => { ready = null; throw e; });
  }
  return ready;
}

module.exports = async (req, res) => {
  const send = (code, body) => {
    res.statusCode = code;
    res.setHeader('content-type', 'application/json');
    res.setHeader('cache-control', 'no-store');
    res.end(JSON.stringify(body));
  };
  try {
    sql = sql || connect();
    if (!sql) return send(200, { off: true });
    await init();

    const phone = String(req.headers['x-phone'] || '').replace(/\D/g, '').slice(-10);
    const owner = async () => (await sql(`SELECT h FROM rt_owner WHERE id=1`))[0];
    let saved = await owner();
    if (phone.length !== 10) return send(401, { setup: !saved });
    const ip = String(req.headers['x-real-ip'] || '');
    const wrong = (await sql(`SELECT count(*)::int AS c FROM rt_wrong WHERE ip=$1 AND at > now() - interval '10 minutes'`, [ip]))[0].c;
    if (wrong >= 8) return send(429, { error: 'Too many tries. Please wait 10 minutes.' });
    const hash = (salt) => salt + ':' + crypto.scryptSync(phone, salt, 32).toString('hex');
    if (!saved) {
      // Only the sign-in form may set the number.
      if (req.method !== 'POST') return send(401, { setup: true });
      await sql(`INSERT INTO rt_owner(id,h) VALUES(1,$1) ON CONFLICT (id) DO NOTHING`, [hash(crypto.randomBytes(16).toString('hex'))]);
      saved = await owner();
    }
    if (hash(saved.h.split(':')[0]) !== saved.h) {
      await sql(`INSERT INTO rt_wrong(ip) VALUES($1)`, [ip]);
      return send(401, { error: 'This number does not open Reading Tree.' });
    }
    if (req.method === 'POST') return send(200, { ok: true });

    const current = async () => (await sql(`SELECT v,data FROM rt_data WHERE id=1`))[0];
    if (req.method === 'GET') {
      const r = await current();
      return send(200, { v: r ? r.v : 0, data: r ? JSON.parse(r.data) : null });
    }
    if (req.method === 'PUT') {
      const b = req.body && typeof req.body === 'object' ? req.body : {};
      const v = Number(b.v), d = b.data;
      if (!Number.isInteger(v) || v < 0 || !d || !['f', 's', 'l'].every((k) => Array.isArray(d[k]))) return send(400, { error: 'Bad data.' });
      const data = JSON.stringify(d);
      if (data.length > 2000000) return send(400, { error: 'Too much data.' });
      // Saves only on top of the copy the device last saw.
      const done = v === 0
        ? await sql(`INSERT INTO rt_data(id,v,data) VALUES(1,1,$1) ON CONFLICT (id) DO NOTHING RETURNING v`, [data])
        : await sql(`UPDATE rt_data SET v=v+1,data=$2 WHERE id=1 AND v=$1 RETURNING v`, [v, data]);
      if (!done.length) return send(409, { error: 'Changed on another device.' });
      await sql(`INSERT INTO rt_history(v,data) VALUES($1,$2)`, [done[0].v, data]);
      await sql(`DELETE FROM rt_history WHERE v <= $1`, [done[0].v - 200]);
      return send(200, { v: done[0].v });
    }
    return send(405, { error: 'Not allowed.' });
  } catch (e) {
    console.error(e);
    return send(500, { error: 'Could not reach the database.' });
  }
};
