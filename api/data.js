// Reading Tree data, shared across devices. Off until a database is connected.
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
      // Devices that have joined. Nobody types anything: a device joins by opening the link.
      await sql(`CREATE TABLE IF NOT EXISTS rt_devices(id text PRIMARY KEY, at timestamptz NOT NULL DEFAULT now())`);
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

    // Room for a few devices, open for a few days after the first one. Later visitors get no records.
    const id = String(req.headers['x-device'] || '');
    if (!/^[0-9a-f]{48}$/.test(id)) return send(401, {});
    const known = async () => (await sql(`SELECT 1 AS x FROM rt_devices WHERE id=$1`, [id])).length > 0;
    if (!(await known())) {
      const d = (await sql(`SELECT count(*)::int AS c, COALESCE(bool_or(at < now() - interval '3 days'), false) AS old FROM rt_devices`))[0];
      if (d.c >= 3 || d.old) return send(401, {});
      if (req.method !== 'POST') return send(401, { open: true });
      await sql(`INSERT INTO rt_devices(id) SELECT $1::text WHERE (SELECT count(*) FROM rt_devices) < 3 ON CONFLICT DO NOTHING`, [id]);
      if (!(await known())) return send(401, {});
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
