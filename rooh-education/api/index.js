const crypto = require('crypto');
const { sql, init, als } = require('./_db');
const pay = require('./_pay');
const ebook = require('./_ebook');
const hash = (s) => crypto.createHash('sha256').update('rooh:' + s).digest('hex');
const tries = new Map();
const TBL = { course: 'courses', module: 'modules', lesson: 'lessons' };

async function outline(cid, uid) {
  const rows = await sql(
    `SELECT mo.id AS mid,mo.title AS mtitle,l.id,l.title,(pr.user_id IS NOT NULL) AS done,
      (SELECT count(*) FROM comments cm WHERE cm.lesson_id=l.id AND NOT cm.deleted)::int AS comments
     FROM modules mo LEFT JOIN lessons l ON l.module_id=mo.id
     LEFT JOIN progress pr ON pr.lesson_id=l.id AND pr.user_id=$2
     WHERE mo.course_id=$1 ORDER BY mo.position,mo.id,l.position,l.id`, [cid, uid]);
  const modules = [];
  for (const r of rows) {
    let mo = modules.find((x) => x.id === r.mid);
    if (!mo) modules.push((mo = { id: r.mid, title: r.mtitle, lessons: [] }));
    if (r.id) mo.lessons.push({ id: r.id, title: r.title, done: r.done, comments: r.comments });
  }
  return modules;
}

const IMG = /^(\/api\/image\/\d+|https?:\/\/\S+)$/i;
const h = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Remove an uploaded image once nothing refers to it any more.
async function dropImage(url) {
  const m = url && url.match(/^\/api\/image\/(\d+)$/);
  if (m) await sql(`DELETE FROM images WHERE id=$1 AND NOT EXISTS (SELECT 1 FROM lessons WHERE image_url=$2) AND NOT EXISTS (SELECT 1 FROM courses WHERE image_url=$2) AND NOT EXISTS (SELECT 1 FROM ebooks WHERE image_url=$2)`, [Number(m[1]), url]);
}

const sess = new Map();
async function authUser(tok) {
  const c = sess.get(tok);
  if (c && c.t > Date.now()) return c.u;
  const u = (await sql(`SELECT u.id,u.name,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=$1`, [tok]))[0] || null;
  if (u) sess.set(tok, { u, t: Date.now() + 300000 });
  return u;
}

module.exports = (req, res) => als.run({ ms: 0, n: 0 }, () => handler(req, res));

async function handler(req, res) {
  const t0 = Date.now();
  const send = (c, o) => {
    const st = als.getStore();
    if (st) res.setHeader('server-timing', `app;dur=${Date.now() - t0}, db;dur=${st.ms};desc="${st.n} queries"`);
    res.statusCode = c;
    res.setHeader('content-type', 'application/json');
    res.setHeader('cache-control', 'no-store');
    res.end(JSON.stringify(o));
  };
  try {
    await init();
    const uo = new URL(req.url, 'http://x');
    const raw = uo.searchParams.get('path');
    const p = (raw !== null ? raw : uo.pathname.replace(/^\/api\/?/, '')).split('/').filter(Boolean);
    const m = req.method;
    const b = req.body && typeof req.body === 'object' ? req.body : {};
    const num = (v) => (/^\d+$/.test(v || '') ? parseInt(v, 10) : null);

    if (p[0] === 'login' && m === 'POST') {
      const name = String(b.name || '').replace(/\s+/g, ' ').trim().slice(0, 40);
      const phone = String(b.phone || '').replace(/\D/g, '').slice(-10);
      if (name.length < 2) return send(400, { error: 'Please enter your name.' });
      if (phone.length !== 10) return send(400, { error: 'Please enter a 10-digit phone number.' });
      let u = (await sql(`SELECT id,name,role FROM users WHERE phone=$1`, [phone]))[0];
      if (!u) u = (await sql(`INSERT INTO users(name,phone) VALUES($1,$2) RETURNING id,name,role`, [name, phone]))[0];
      const token = crypto.randomBytes(24).toString('hex');
      await sql(`INSERT INTO sessions(token,user_id) VALUES($1,$2)`, [token, u.id]);
      return send(200, { token, user: u });
    }

    if (p[0] === 'owner' && p[1] === 'login' && m === 'POST') {
      const ip = String(req.headers['x-forwarded-for'] || 'x').split(',')[0].trim();
      const now = Date.now();
      const rec = tries.get(ip) || { n: 0, t: now };
      if (now - rec.t > 600000) { rec.n = 0; rec.t = now; }
      if (rec.n >= 8) return send(429, { error: 'Too many attempts. Please try again in a few minutes.' });
      const row = (await sql(`SELECT v FROM meta WHERE k='owner_pin'`))[0];
      const want = row ? row.v : hash(process.env.OWNER_PIN || '1234');
      if (hash(String(b.pin || '')) !== want) { rec.n++; tries.set(ip, rec); return send(401, { error: 'Wrong PIN.' }); }
      const ou = (await sql(`INSERT INTO users(name,phone,role) VALUES('Rooh Education','owner','owner') ON CONFLICT (phone) DO UPDATE SET role='owner' RETURNING id,name,role`))[0];
      const token = crypto.randomBytes(24).toString('hex');
      await sql(`INSERT INTO sessions(token,user_id) VALUES($1,$2)`, [token, ou.id]);
      return send(200, { token, user: ou });
    }

    // Public: just enough about a course to show on a shared link before sign-in.
    if ((p[0] === 'share' || p[0] === 'preview') && m === 'GET') {
      const cid = num(p[1]);
      const c = cid && (await sql(`SELECT c.id,c.title,c.description,c.emoji,c.image_url,c.price,(SELECT count(*) FROM lessons l JOIN modules mo ON mo.id=l.module_id WHERE mo.course_id=c.id)::int AS lessons FROM courses c WHERE c.id=$1`, [cid]))[0];
      if (p[0] === 'preview') return c ? send(200, { course: c }) : send(404, { error: 'Course not found' });
      const to = c ? `/#/c/${c.id}` : '/';
      const base = 'https://' + String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
      const title = c ? c.title : 'Rooh Education';
      const desc = (c && c.description) || 'Reading and literature courses.';
      const pic = c && c.image_url ? (c.image_url[0] === '/' ? base + c.image_url : c.image_url) : '';
      res.statusCode = c ? 200 : 404;
      res.setHeader('content-type', 'text/html; charset=utf-8');
      res.setHeader('cache-control', 'no-store');
      return res.end(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${h(title)} · Rooh Education</title><meta name="description" content="${h(desc)}"><meta property="og:type" content="website"><meta property="og:site_name" content="Rooh Education"><meta property="og:title" content="${h(title)}"><meta property="og:description" content="${h(desc)}">${c ? `<meta property="og:url" content="${h(base)}/course/${c.id}">` : ''}${pic ? `<meta property="og:image" content="${h(pic)}"><meta name="twitter:card" content="summary_large_image">` : ''}<script>location.replace('${to}')</script></head><body style="background:#f7f5f0;font-family:Georgia,serif;text-align:center;padding:20vh 20px"><a href="${to}" style="color:#1d2147">Open ${h(title)}</a></body></html>`);
    }

    if (p[0] === 'image' && m === 'GET') {
      const iid = num(p[1]);
      const im = iid && (await sql(`SELECT mime,data FROM images WHERE id=$1`, [iid]))[0];
      if (!im) { res.statusCode = 404; return res.end('Not found'); }
      res.statusCode = 200;
      res.setHeader('content-type', im.mime);
      res.setHeader('cache-control', 'public, max-age=31536000, immutable');
      return res.end(Buffer.from(im.data, 'base64'));
    }

    const tok = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const u = tok ? await authUser(tok) : null;
    if (!u) return send(401, { error: 'login' });

    if (p[0] === 'me') return send(200, { user: u });

    if (p[0] === 'owner') {
      if (u.role !== 'owner') return send(403, { error: 'Owner only.' });
      const t = p[1];
      const str = (v, n) => String(v ?? '').trim().slice(0, n);
      const pos = async (tbl, col, pid) => (await sql(`SELECT COALESCE(MAX(position),-1)+1 AS n FROM ${tbl}` + (col ? ` WHERE ${col}=$1` : ''), col ? [pid] : []))[0].n;

      if (t === 'ebooks' || t === 'ebook') return await ebook.owner(send, p, m, b, dropImage);

      if (t === 'overview' && m === 'GET') {
        const counts = (await sql(`SELECT (SELECT count(*) FROM users WHERE role='student' AND phone NOT LIKE 'seed-%')::int AS students,(SELECT count(*) FROM courses)::int AS courses,(SELECT count(*) FROM lessons)::int AS lessons,(SELECT count(*) FROM comments WHERE NOT deleted)::int AS comments,(SELECT count(*) FROM progress)::int AS completions`))[0];
        const students = await sql(`SELECT us.id,us.name,us.phone,us.created_at,(SELECT count(*) FROM progress pr WHERE pr.user_id=us.id)::int AS done,(SELECT count(*) FROM comments cm WHERE cm.user_id=us.id AND NOT cm.deleted)::int AS comments FROM users us WHERE us.role='student' AND us.phone NOT LIKE 'seed-%' ORDER BY us.created_at DESC LIMIT 500`);
        const comments = await sql(`SELECT cm.id,cm.body,cm.created_at,us.name,us.role,l.id AS lesson_id,l.title AS lesson_title FROM comments cm JOIN users us ON us.id=cm.user_id JOIN lessons l ON l.id=cm.lesson_id WHERE NOT cm.deleted ORDER BY cm.created_at DESC,cm.id DESC LIMIT 100`);
        const payments = await sql(`SELECT id,buyer_name,buyer_phone,course_title,amount,payment_id,live,paid_at FROM purchases WHERE status='paid' ORDER BY paid_at DESC LIMIT 200`);
        return send(200, { counts, students, comments, payments });
      }
      if (t === 'attempts' && m === 'GET') return send(200, { attempts: await pay.attempts() });
      if (t === 'razorpay' && m === 'GET') {
        return send(200, await pay.status());
      }
      if (t === 'image' && m === 'POST') {
        const mm = String(b.data || '').match(/^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/);
        if (!mm) return send(400, { error: 'Please choose a JPG, PNG or WebP image.' });
        if (mm[2].length > 3300000) return send(400, { error: 'That image is too large. Please choose a smaller one.' });
        const r = await sql(`INSERT INTO images(mime,data) VALUES($1,$2) RETURNING id`, [mm[1], mm[2]]);
        return send(200, { url: '/api/image/' + r[0].id });
      }
      if (t === 'course' && m === 'POST') {
        const title = str(b.title, 80);
        if (!title) return send(400, { error: 'Course title is required.' });
        const description = str(b.description, 300), emoji = str(b.emoji, 24) || '📖';
        const color = /^#[0-9a-fA-F]{6}$/.test(b.color || '') ? b.color : '#4338ca';
        const img = str(b.image_url, 300) || null;
        if (img && !IMG.test(img)) return send(400, { error: 'Invalid image.' });
        const price = b.price === undefined ? null : Number(b.price || 0);
        if (price !== null && (!Number.isInteger(price) || price < 0 || price > 500000)) return send(400, { error: 'Price must be a whole number of rupees, up to 5,00,000.' });
        if (b.id) {
          const cid = num(String(b.id));
          const prev = (await sql(`SELECT image_url FROM courses WHERE id=$1`, [cid]))[0];
          if (!prev) return send(404, { error: 'Course not found' });
          const next = b.image_url === undefined ? prev.image_url : img;
          await sql(`UPDATE courses SET title=$2,description=$3,emoji=$4,color=$5,image_url=$6,price=COALESCE($7::int,price) WHERE id=$1`, [cid, title, description, emoji, color, next, price]);
          if (prev.image_url !== next) await dropImage(prev.image_url);
          return send(200, { id: b.id });
        }
        const r = await sql(`INSERT INTO courses(title,description,emoji,color,image_url,price,position) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`, [title, description, emoji, color, img, price || 0, await pos('courses')]);
        return send(200, { id: r[0].id });
      }
      if (t === 'module' && m === 'POST') {
        const title = str(b.title, 80);
        if (!title) return send(400, { error: 'Module name is required.' });
        if (b.id) { await sql(`UPDATE modules SET title=$2 WHERE id=$1`, [num(String(b.id)), title]); return send(200, { id: b.id }); }
        const cid = num(String(b.course_id));
        if (!cid) return send(400, { error: 'Missing course.' });
        const r = await sql(`INSERT INTO modules(course_id,title,position) VALUES($1,$2,$3) RETURNING id`, [cid, title, await pos('modules', 'course_id', cid)]);
        return send(200, { id: r[0].id });
      }
      if (t === 'lesson' && m === 'POST') {
        const title = str(b.title, 120);
        if (!title) return send(400, { error: 'Lesson title is required.' });
        const body = String(b.body ?? '').slice(0, 20000), prompt = str(b.prompt, 500), rc = !!b.require_comment;
        let video = str(b.video_url, 300);
        if (video && !/^https?:\/\//i.test(video)) return send(400, { error: 'Video link must start with http:// or https://' });
        video = video || null;
        const img = str(b.image_url, 300) || null;
        if (img && !IMG.test(img)) return send(400, { error: 'Invalid image.' });
        if (b.id) {
          const lid = num(String(b.id));
          const prev = (await sql(`SELECT image_url FROM lessons WHERE id=$1`, [lid]))[0];
          await sql(`UPDATE lessons SET title=$2,body=$3,video_url=$4,prompt=$5,require_comment=$6,image_url=$7 WHERE id=$1`, [lid, title, body, video, prompt || null, rc, img]);
          if (prev && prev.image_url !== img) await dropImage(prev.image_url);
          return send(200, { id: b.id });
        }
        const mid = num(String(b.module_id));
        if (!mid) return send(400, { error: 'Missing module.' });
        const r = await sql(`INSERT INTO lessons(module_id,title,body,video_url,image_url,prompt,require_comment,position) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`, [mid, title, body, video, img, prompt || null, rc, await pos('lessons', 'module_id', mid)]);
        return send(200, { id: r[0].id });
      }
      if (t === 'move' && m === 'POST') {
        const tbl = TBL[b.type], id = num(String(b.id)), dir = b.dir < 0 ? -1 : 1;
        if (!tbl || !id) return send(400, { error: 'Bad request.' });
        const col = { courses: null, modules: 'course_id', lessons: 'module_id' }[tbl];
        const row = (await sql(`SELECT ${col || '0'} AS par FROM ${tbl} WHERE id=$1`, [id]))[0];
        if (!row) return send(404, { error: 'Not found' });
        const ids = (await sql(`SELECT id FROM ${tbl}` + (col ? ` WHERE ${col}=$1` : '') + ` ORDER BY position,id`, col ? [row.par] : [])).map((r) => r.id);
        const i = ids.indexOf(id), j = i + dir;
        if (j < 0 || j >= ids.length) return send(200, { ok: true });
        [ids[i], ids[j]] = [ids[j], ids[i]];
        await sql(`UPDATE ${tbl} SET position=v.p FROM (SELECT unnest($1::int[]) AS id, generate_subscripts($1::int[],1) AS p) v WHERE ${tbl}.id=v.id`, [ids]);
        return send(200, { ok: true });
      }
      if ((TBL[t] || t === 'student') && m === 'DELETE') {
        const id = num(p[2]);
        if (!id) return send(400, { error: 'Bad request.' });
        if (t === 'student') await sql(`DELETE FROM users WHERE id=$1 AND role='student'`, [id]);
        else await sql(`DELETE FROM ${TBL[t]} WHERE id=$1`, [id]);
        return send(200, { ok: true });
      }
      if (t === 'pin' && m === 'POST') {
        const pin = String(b.pin || '');
        if (!/^\d{4,8}$/.test(pin)) return send(400, { error: 'PIN must be 4 to 8 digits.' });
        await sql(`INSERT INTO meta(k,v) VALUES('owner_pin',$1) ON CONFLICT (k) DO UPDATE SET v=$1`, [hash(pin)]);
        return send(200, { ok: true });
      }
      return send(404, { error: 'Not found' });
    }

    if (p[0] === 'purchases' && m === 'GET') {
      const rows = await sql(
        `SELECT pu.id,pu.course_id,pu.ebook_id,COALESCE(c.title,e.title,pu.course_title) AS title,c.emoji,COALESCE(c.image_url,e.image_url) AS image_url,pu.amount,pu.payment_id,pu.paid_at
         FROM purchases pu LEFT JOIN courses c ON c.id=pu.course_id LEFT JOIN ebooks e ON e.id=pu.ebook_id
         WHERE pu.user_id=$1 AND pu.status='paid' AND pu.live=$2 ORDER BY pu.paid_at DESC`, [u.id, pay.isLive()]);
      return send(200, { purchases: rows });
    }

    if (p[0] === 'ebooks' || p[0] === 'ebook') return await ebook.learner(req, res, send, u, p, m);

    if (p[0] === 'courses' && m === 'GET') {
      const rows = await sql(
        `SELECT c.id,c.title,c.description,c.emoji,c.color,c.image_url,c.price,EXISTS(SELECT 1 FROM purchases pu WHERE pu.course_id=c.id AND pu.user_id=$1 AND pu.status='paid' AND pu.live=$2) AS owned,
          (SELECT count(*) FROM lessons l JOIN modules mo ON mo.id=l.module_id WHERE mo.course_id=c.id)::int AS total,
          (SELECT count(*) FROM progress pr JOIN lessons l ON l.id=pr.lesson_id JOIN modules mo ON mo.id=l.module_id WHERE mo.course_id=c.id AND pr.user_id=$1)::int AS done
         FROM courses c ORDER BY c.position,c.id`, [u.id, pay.isLive()]);
      return send(200, { courses: rows.map((c) => ({ ...c, owned: c.owned || u.role !== 'student' })) });
    }

    if (p[0] === 'course' && m === 'GET') {
      const id = num(p[1]);
      if (!id) return send(404, { error: 'Course not found' });
      const [cr, modules, owned] = await Promise.all([sql(`SELECT id,title,description,emoji,color,image_url,price FROM courses WHERE id=$1`, [id]), outline(id, u.id), pay.owns(u.id, id)]);
      if (!cr[0]) return send(404, { error: 'Course not found' });
      const open = owned || u.role !== 'student', total = modules.reduce((a, mo) => a + mo.lessons.length, 0);
      return send(200, { course: { ...cr[0], owned: open, total }, modules: cr[0].price > 0 && !open ? [] : modules });
    }

    if (p[0] === 'lesson' && m === 'GET' && !p[2]) {
      const id = num(p[1]);
      const r = id && (await sql(
        `WITH L AS (SELECT l.id,l.title,l.body,l.video_url,l.image_url,l.prompt,l.require_comment,mo.title AS module_title,c.id AS course_id,c.title AS course_title,c.price
           FROM lessons l JOIN modules mo ON mo.id=l.module_id JOIN courses c ON c.id=mo.course_id WHERE l.id=$1)
         SELECT (SELECT row_to_json(L) FROM L) AS lesson,
          EXISTS(SELECT 1 FROM purchases pu WHERE pu.course_id=(SELECT course_id FROM L) AND pu.user_id=$2 AND pu.status='paid' AND pu.live=$3) AS owned,
          (SELECT COALESCE(json_agg(row_to_json(q) ORDER BY q.created_at,q.id),'[]'::json) FROM
            (SELECT cm.id,cm.parent_id,cm.body,cm.created_at,us.id AS uid,us.name,us.role FROM comments cm JOIN users us ON us.id=cm.user_id WHERE cm.lesson_id=$1 AND NOT cm.deleted) q) AS comments,
          EXISTS(SELECT 1 FROM progress WHERE user_id=$2 AND lesson_id=$1) AS done,
          (SELECT COALESCE(json_agg(json_build_object('mid',mo.id,'mtitle',mo.title,'lid',l2.id,'ltitle',l2.title,'done',(pr.user_id IS NOT NULL),
             'comments',(SELECT count(*) FROM comments x WHERE x.lesson_id=l2.id AND NOT x.deleted)) ORDER BY mo.position,mo.id,l2.position,l2.id),'[]'::json)
           FROM modules mo LEFT JOIN lessons l2 ON l2.module_id=mo.id LEFT JOIN progress pr ON pr.lesson_id=l2.id AND pr.user_id=$2
           WHERE mo.course_id=(SELECT course_id FROM L)) AS orows`, [id, u.id, pay.isLive()]))[0];
      if (!r || !r.lesson) return send(404, { error: 'Lesson not found' });
      const outl = [];
      for (const x of r.orows) {
        let mo = outl.find((y) => y.id === x.mid);
        if (!mo) outl.push((mo = { id: x.mid, title: x.mtitle, lessons: [] }));
        if (x.lid) mo.lessons.push({ id: x.lid, title: x.ltitle, done: x.done, comments: Number(x.comments) });
      }
      const ids = outl.flatMap((mo) => mo.lessons.map((x) => x.id));
      const i = ids.indexOf(id);
      // Paid course: nothing inside opens without a purchase.
      if (r.lesson.price > 0 && !r.owned && u.role === 'student') return send(402, { error: 'locked', course_id: r.lesson.course_id });
      return send(200, {
        lesson: r.lesson, done: !!r.done, prev: ids[i - 1] || null, next: ids[i + 1] || null,
        comments: r.comments, outline: outl, hasCommented: r.comments.some((c) => c.uid === u.id), me: u,
      });
    }

    if (p[0] === 'lesson') {
      const id = num(p[1]);
      const l = id && (await sql(
        `SELECT l.id,l.title,l.body,l.video_url,l.require_comment,c.id AS course_id,c.price
         FROM lessons l JOIN modules mo ON mo.id=l.module_id JOIN courses c ON c.id=mo.course_id WHERE l.id=$1`, [id]))[0];
      if (!l) return send(404, { error: 'Lesson not found' });

      if (l.price > 0 && u.role === 'student' && !(await pay.owns(u.id, l.course_id))) return send(402, { error: 'locked', course_id: l.course_id });

      if (p[2] === 'comments' && m === 'POST') {
        const body = String(b.body || '').trim();
        if (!body) return send(400, { error: 'Please write something first.' });
        if (body.length > 1000) return send(400, { error: 'Please keep it under 1000 characters.' });
        let parent = null;
        if (b.parent_id) {
          const pc = (await sql(`SELECT id,parent_id FROM comments WHERE id=$1 AND lesson_id=$2 AND NOT deleted`, [num(String(b.parent_id)), id]))[0];
          if (!pc) return send(400, { error: 'That comment is gone.' });
          parent = pc.parent_id || pc.id;
        }
        const ins = (await sql(`INSERT INTO comments(lesson_id,user_id,parent_id,body) VALUES($1,$2,$3,$4) RETURNING id,created_at`, [id, u.id, parent, body]))[0];
        return send(200, { ok: true, comment: { id: ins.id, parent_id: parent, body, created_at: ins.created_at, uid: u.id, name: u.name, role: u.role } });
      }

      if (p[2] === 'complete' && m === 'POST') {
        if (b.done === false) {
          await sql(`DELETE FROM progress WHERE user_id=$1 AND lesson_id=$2`, [u.id, id]);
          return send(200, { ok: true });
        }
        if (l.require_comment) {
          const has = (await sql(`SELECT 1 FROM comments WHERE lesson_id=$1 AND user_id=$2 AND NOT deleted LIMIT 1`, [id, u.id])).length;
          if (!has) return send(400, { error: 'comment_required' });
        }
        await sql(`INSERT INTO progress(user_id,lesson_id) VALUES($1,$2) ON CONFLICT DO NOTHING`, [u.id, id]);
        return send(200, { ok: true });
      }
    }

    if (p[0] === 'buy' && m === 'POST') {
      if (p[1] === 'verify') return send(...(await pay.verify(u, b)));
      if (p[1] === 'ebook') {
        const eid = num(p[2]);
        if (!eid) return send(404, { error: 'Ebook not found' });
        if (p[3] === 'check') return send(200, { paid: (await pay.owns(u.id, eid, 'ebook')) || (pay.configured() && (await pay.recover(u.id, eid, 'ebook')).paid) });
        return send(...(await pay.buy(u, eid, 'ebook')));
      }
      const cid = num(p[1]);
      if (!cid) return send(404, { error: 'Course not found' });
      if (p[2] === 'check') return send(200, { paid: (await pay.owns(u.id, cid)) || (pay.configured() && (await pay.recover(u.id, cid)).paid) });
      return send(...(await pay.buy(u, cid)));
    }

    if (p[0] === 'comment' && m === 'DELETE') {
      const id = num(p[1]);
      const c = id && (await sql(`SELECT user_id FROM comments WHERE id=$1`, [id]))[0];
      if (!c) return send(404, { error: 'Not found' });
      if (c.user_id !== u.id && !['teacher', 'owner'].includes(u.role)) return send(403, { error: 'Not allowed' });
      await sql(`UPDATE comments SET deleted=true WHERE id=$1 OR parent_id=$1`, [id]);
      return send(200, { ok: true });
    }

    return send(404, { error: 'Not found' });
  } catch (e) {
    if (e && e.code === 'no_db') return send(503, { error: 'no_db' });
    console.error(e);
    if (e && e.code === 'razorpay') return send(502, { error: 'Razorpay is not responding. Please try again in a minute.' });
    return send(500, { error: 'Something went wrong. Please try again.' });
  }
};
