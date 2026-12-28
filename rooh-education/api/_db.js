const { AsyncLocalStorage } = require('async_hooks');
const als = new AsyncLocalStorage();
let raw;
if (process.env.USE_PGLITE) {
  const { PGlite } = require('@electric-sql/pglite');
  const db = new PGlite();
  raw = async (t, p = []) => (await db.query(t, p)).rows;
} else {
  const { neon } = require('@neondatabase/serverless');
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  const n = url ? neon(url) : null;
  raw = async (t, p = []) => {
    if (!n) throw Object.assign(new Error('no_db'), { code: 'no_db' });
    return n.query(t, p);
  };
}

const sql = async (t, p) => {
  const st = als.getStore(), s = Date.now();
  try { return await raw(t, p); } finally { if (st) { st.ms += Date.now() - s; st.n++; } }
};

const DDL = [
  `CREATE TABLE IF NOT EXISTS meta(k text PRIMARY KEY, v text)`,
  `CREATE TABLE IF NOT EXISTS users(id serial PRIMARY KEY, name text NOT NULL, phone text UNIQUE NOT NULL, role text NOT NULL DEFAULT 'student', created_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS sessions(token text PRIMARY KEY, user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS courses(id serial PRIMARY KEY, title text NOT NULL, description text NOT NULL DEFAULT '', emoji text NOT NULL DEFAULT '📖', color text NOT NULL DEFAULT '#1f6f50', position int NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS modules(id serial PRIMARY KEY, course_id int NOT NULL REFERENCES courses(id) ON DELETE CASCADE, title text NOT NULL, position int NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS lessons(id serial PRIMARY KEY, module_id int NOT NULL REFERENCES modules(id) ON DELETE CASCADE, title text NOT NULL, body text NOT NULL DEFAULT '', video_url text, prompt text, require_comment boolean NOT NULL DEFAULT false, position int NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS progress(user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE, lesson_id int NOT NULL REFERENCES lessons(id) ON DELETE CASCADE, done_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(user_id, lesson_id))`,
  `CREATE TABLE IF NOT EXISTS comments(id serial PRIMARY KEY, lesson_id int NOT NULL REFERENCES lessons(id) ON DELETE CASCADE, user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE, parent_id int REFERENCES comments(id) ON DELETE CASCADE, body text NOT NULL, deleted boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS comments_lesson ON comments(lesson_id)`,
  `CREATE TABLE IF NOT EXISTS images(id serial PRIMARY KEY, mime text NOT NULL, data text NOT NULL, created_at timestamptz NOT NULL DEFAULT now())`,
  `ALTER TABLE lessons ADD COLUMN IF NOT EXISTS image_url text`,
  `ALTER TABLE courses ADD COLUMN IF NOT EXISTS image_url text`,
  `ALTER TABLE courses ADD COLUMN IF NOT EXISTS price int NOT NULL DEFAULT 0`,
  // Payment records outlive the learner and course they refer to.
  `CREATE TABLE IF NOT EXISTS purchases(id serial PRIMARY KEY, user_id int REFERENCES users(id) ON DELETE SET NULL, course_id int REFERENCES courses(id) ON DELETE SET NULL, buyer_name text NOT NULL, buyer_phone text NOT NULL, course_title text NOT NULL, amount int NOT NULL, order_id text UNIQUE NOT NULL, payment_id text, status text NOT NULL DEFAULT 'created', live boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(), paid_at timestamptz)`,
  `CREATE INDEX IF NOT EXISTS purchases_user ON purchases(user_id, course_id)`,
  `CREATE TABLE IF NOT EXISTS ebooks(id serial PRIMARY KEY, title text NOT NULL, description text NOT NULL DEFAULT '', image_url text, price int NOT NULL, pages int NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS ebook_pages(ebook_id int NOT NULL REFERENCES ebooks(id) ON DELETE CASCADE, n int NOT NULL, data text NOT NULL, PRIMARY KEY(ebook_id, n))`,
  `CREATE TABLE IF NOT EXISTS ebook_devices(ebook_id int NOT NULL REFERENCES ebooks(id) ON DELETE CASCADE, user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE, device text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(ebook_id, user_id, device))`,
  `ALTER TABLE purchases ADD COLUMN IF NOT EXISTS ebook_id int REFERENCES ebooks(id) ON DELETE SET NULL`,
];
const DB_VER = '6';

let ready;
function init() {
  if (!ready) {
    ready = (async () => {
      try {
        const q = await sql(`SELECT k,v FROM meta WHERE k IN ('seeded','schema')`);
        const m = Object.fromEntries(q.map((r) => [r.k, r.v]));
        if (m.seeded === '2' && m.schema === DB_VER) return;
      } catch (e) { if (e && e.code === 'no_db') throw e; }
      for (const s of DDL) await sql(s);
      const r = await sql(`INSERT INTO meta(k,v) VALUES('seeded','2') ON CONFLICT (k) DO UPDATE SET v='2' WHERE meta.v<>'2' RETURNING k`);
      if (r.length) {
        try { await sql(`TRUNCATE courses, users RESTART IDENTITY CASCADE`); await require('./_seed')(sql); }
        catch (e) { await sql(`UPDATE meta SET v='0' WHERE k='seeded'`); throw e; }
      }
      await sql(`INSERT INTO meta(k,v) VALUES('schema',$1) ON CONFLICT (k) DO UPDATE SET v=$1`, [DB_VER]);
    })().catch((e) => { ready = null; throw e; });
  }
  return ready;
}

module.exports = { sql, init, als };
