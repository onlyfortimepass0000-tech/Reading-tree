// Reading Tree data, shared across devices. Off until a database and STOCK_PIN are set.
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
      await sql(`CREATE TABLE IF NOT EXISTS rt_data(id int PRIMARY KEY, v int NOT NULL, data text NOT NULL)`);
      // Earlier copies are kept, so a bad save can be undone.
      await sql(`CREATE TABLE IF NOT EXISTS rt_history(v int NOT NULL, data text NOT NULL, at timestamptz NOT NULL DEFAULT now())`);
      await sql(`CREATE TABLE IF NOT EXISTS rt_tries(at timestamptz NOT NULL DEFAULT now())`);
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
    const pin = String(process.env.STOCK_PIN || '').trim();
    sql = sql || connect();
    if (!sql || !pin) return send(200, { off: true, database: !!sql, pin: !!pin });
    await init();

    const bad = (await sql(`SELECT count(*)::int AS c FROM rt_tries WHERE at > now() - interval '10 minutes'`))[0].c;
    if (bad >= 10) return send(429, { error: 'Too many wrong PINs. Try again in 10 minutes.' });
    const hash = (s) => crypto.createHash('sha256').update(s).digest();
    if (!crypto.timingSafeEqual(hash(String(req.headers['x-pin'] || '')), hash(pin))) {
      if (req.headers['x-pin']) await sql(`INSERT INTO rt_tries DEFAULT VALUES`);
      return send(401, { error: 'Wrong PIN.' });
    }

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
