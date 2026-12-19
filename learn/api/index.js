const crypto = require('crypto');
const { sql, init } = require('./_db');

module.exports = async (req, res) => {
  const send = (c, o) => {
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

    const tok = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const u = tok ? (await sql(`SELECT u.id,u.name,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=$1`, [tok]))[0] : null;
    if (!u) return send(401, { error: 'login' });

    if (p[0] === 'me') return send(200, { user: u });

    if (p[0] === 'courses' && m === 'GET') {
      const rows = await sql(
        `SELECT c.id,c.title,c.description,c.emoji,c.color,
          (SELECT count(*) FROM lessons l JOIN modules mo ON mo.id=l.module_id WHERE mo.course_id=c.id)::int AS total,
          (SELECT count(*) FROM progress pr JOIN lessons l ON l.id=pr.lesson_id JOIN modules mo ON mo.id=l.module_id WHERE mo.course_id=c.id AND pr.user_id=$1)::int AS done
         FROM courses c ORDER BY c.position,c.id`, [u.id]);
      return send(200, { courses: rows });
    }

    if (p[0] === 'course' && m === 'GET') {
      const id = num(p[1]);
      const c = id && (await sql(`SELECT id,title,description,emoji,color FROM courses WHERE id=$1`, [id]))[0];
      if (!c) return send(404, { error: 'Course not found' });
      const rows = await sql(
        `SELECT mo.id AS mid,mo.title AS mtitle,l.id,l.title,(pr.user_id IS NOT NULL) AS done,
          (SELECT count(*) FROM comments cm WHERE cm.lesson_id=l.id AND NOT cm.deleted)::int AS comments
         FROM modules mo LEFT JOIN lessons l ON l.module_id=mo.id
         LEFT JOIN progress pr ON pr.lesson_id=l.id AND pr.user_id=$2
         WHERE mo.course_id=$1 ORDER BY mo.position,mo.id,l.position,l.id`, [id, u.id]);
      const modules = [];
      for (const r of rows) {
        let mo = modules.find((x) => x.id === r.mid);
        if (!mo) modules.push((mo = { id: r.mid, title: r.mtitle, lessons: [] }));
        if (r.id) mo.lessons.push({ id: r.id, title: r.title, done: r.done, comments: r.comments });
      }
      return send(200, { course: c, modules });
    }

    if (p[0] === 'lesson') {
      const id = num(p[1]);
      const l = id && (await sql(
        `SELECT l.id,l.title,l.body,l.video_url,l.prompt,l.require_comment,mo.title AS module_title,c.id AS course_id,c.title AS course_title
         FROM lessons l JOIN modules mo ON mo.id=l.module_id JOIN courses c ON c.id=mo.course_id WHERE l.id=$1`, [id]))[0];
      if (!l) return send(404, { error: 'Lesson not found' });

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
        await sql(`INSERT INTO comments(lesson_id,user_id,parent_id,body) VALUES($1,$2,$3,$4)`, [id, u.id, parent, body]);
        return send(200, { ok: true });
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

      if (m === 'GET' && !p[2]) {
        const comments = await sql(
          `SELECT cm.id,cm.parent_id,cm.body,cm.created_at,us.id AS uid,us.name,us.role
           FROM comments cm JOIN users us ON us.id=cm.user_id
           WHERE cm.lesson_id=$1 AND NOT cm.deleted ORDER BY cm.created_at,cm.id`, [id]);
        const order = await sql(
          `SELECT l.id FROM lessons l JOIN modules mo ON mo.id=l.module_id WHERE mo.course_id=$1 ORDER BY mo.position,mo.id,l.position,l.id`, [l.course_id]);
        const ids = order.map((r) => r.id);
        const i = ids.indexOf(id);
        const done = (await sql(`SELECT 1 FROM progress WHERE user_id=$1 AND lesson_id=$2`, [u.id, id])).length > 0;
        return send(200, {
          lesson: l, done, prev: ids[i - 1] || null, next: ids[i + 1] || null, comments,
          hasCommented: comments.some((c) => c.uid === u.id), me: u,
        });
      }
    }

    if (p[0] === 'comment' && m === 'DELETE') {
      const id = num(p[1]);
      const c = id && (await sql(`SELECT user_id FROM comments WHERE id=$1`, [id]))[0];
      if (!c) return send(404, { error: 'Not found' });
      if (c.user_id !== u.id && u.role !== 'teacher') return send(403, { error: 'Not allowed' });
      await sql(`UPDATE comments SET deleted=true WHERE id=$1 OR parent_id=$1`, [id]);
      return send(200, { ok: true });
    }

    return send(404, { error: 'Not found' });
  } catch (e) {
    if (e && e.code === 'no_db') return send(503, { error: 'no_db' });
    console.error(e);
    return send(500, { error: 'Something went wrong. Please try again.' });
  }
};
