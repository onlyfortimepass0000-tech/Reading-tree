// Ebooks: stored as page images, stamped with the reader's details, locked to two devices.
const jpeg = require('jpeg-js');
const { sql } = require('./_db');
const pay = require('./_pay');

const MAX_DEVICES = 2, MAX_PAGES = 100;

// 5x7 column font.
const F = {};
('0:3E5149453E 1:00427F4000 2:4261514946 3:2141454B31 4:1814127F10 5:2745454539 6:3C4A494930 7:0171090503 8:3649494936 9:064949291E ' +
 'A:7E1111117E B:7F49494936 C:3E41414122 D:7F4141221C E:7F49494941 F:7F09090901 G:3E4149497A H:7F0808087F I:00417F4100 J:2040413F01 ' +
 'K:7F08142241 L:7F40404040 M:7F020C027F N:7F0408107F O:3E4141413E P:7F09090906 Q:3E4151215E R:7F09192946 S:4649494931 T:01017F0101 ' +
 'U:3F4040403F V:1F2040201F W:3F4038403F X:6314081463 Y:0708700807 Z:6151494543').split(' ')
  .forEach((g) => { F[g[0]] = [0, 1, 2, 3, 4].map((i) => parseInt(g.substr(2 + i * 2, 2), 16)); });

// Burn the text into the page itself, repeated in staggered rows.
function stamp(buf, text) {
  const img = jpeg.decode(buf, { useTArray: true });
  const { width: w, height: h, data: d } = img;
  const s = Math.max(2, Math.round(w / 420)), tw = text.length * 6 * s, A = 0.24;
  const dot = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const i = (y * w + x) * 4;
    for (let c = 0; c < 3; c++) d[i + c] = d[i + c] * (1 - A) + (d[i + c] > 128 ? 40 : 230) * A;
  };
  const draw = (ox, oy) => {
    for (let n = 0; n < text.length; n++) {
      const g = F[text[n]];
      if (!g) continue;
      for (let cx = 0; cx < 5; cx++) for (let cy = 0; cy < 7; cy++) {
        if (!(g[cx] >> cy & 1)) continue;
        for (let dx = 0; dx < s; dx++) for (let dy = 0; dy < s; dy++) dot(ox + (n * 6 + cx) * s + dx, oy + cy * s + dy);
      }
    }
  };
  const gapY = Math.round(h / 8), step = tw + 30 * s;
  for (let row = 0, y = Math.round(gapY / 2); y < h; row++, y += gapY)
    for (let x = -((row * step) / 3 % step) | 0; x < w; x += step) draw(x, y);
  return jpeg.encode(img, 78).data;
}

const LIST = `SELECT e.id,e.title,e.description,e.image_url,e.price,e.pages,
  EXISTS(SELECT 1 FROM purchases pu WHERE pu.ebook_id=e.id AND pu.user_id=$1 AND pu.status='paid' AND pu.live=$2) AS owned FROM ebooks e`;

const device = (req) => String(req.headers['x-device'] || '').replace(/[^a-z0-9]/gi, '').slice(0, 64);
const bound = async (eid, uid, dev) => (await sql(`SELECT 1 FROM ebook_devices WHERE ebook_id=$1 AND user_id=$2 AND device=$3`, [eid, uid, dev])).length > 0;

async function learner(req, res, send, u, p, m) {
  const staff = u.role !== 'student';
  const open = (e) => ({ ...e, owned: e.owned || staff });
  if (p[0] === 'ebooks' && m === 'GET') {
    const rows = await sql(LIST + (staff ? '' : ' WHERE e.pages>0') + ' ORDER BY e.id DESC', [u.id, pay.isLive()]);
    return send(200, { ebooks: rows.map(open) });
  }
  const id = /^\d+$/.test(p[1] || '') ? Number(p[1]) : 0;
  const e = id && (await sql(LIST + ' WHERE e.id=$3', [u.id, pay.isLive(), id]))[0];
  if (!e || (!e.pages && !staff)) return send(404, { error: 'Ebook not found' });
  if (!p[2] && m === 'GET') return send(200, { ebook: open(e) });
  if (!staff && e.price > 0 && !e.owned) return send(402, { error: 'locked', ebook_id: id });
  const dev = device(req);
  if (!staff && !dev) return send(403, { error: 'device' });

  if (p[2] === 'open' && m === 'POST') {
    if (!staff && !(await bound(id, u.id, dev))) {
      await sql(`INSERT INTO ebook_devices(ebook_id,user_id,device) SELECT $1,$2,$3 WHERE (SELECT count(*) FROM ebook_devices WHERE ebook_id=$1 AND user_id=$2)<${MAX_DEVICES} ON CONFLICT DO NOTHING`, [id, u.id, dev]);
      if (!(await bound(id, u.id, dev))) return send(403, { error: 'device' });
    }
    return send(200, { ebook: open(e) });
  }

  if (p[2] === 'page' && m === 'GET') {
    if (!staff && !(await bound(id, u.id, dev))) return send(403, { error: 'device' });
    const n = /^\d+$/.test(p[3] || '') ? Number(p[3]) : 0;
    const row = n && (await sql(`SELECT data FROM ebook_pages WHERE ebook_id=$1 AND n=$2`, [id, n]))[0];
    if (!row) return send(404, { error: 'Page not found' });
    const phone = (await sql(`SELECT phone FROM users WHERE id=$1`, [u.id]))[0].phone;
    const text = `${u.name.toUpperCase().replace(/[^A-Z0-9 ]/g, '').trim().slice(0, 24)} ${phone}`.trim();
    res.statusCode = 200;
    res.setHeader('content-type', 'image/jpeg');
    res.setHeader('cache-control', 'private, no-store');
    const page = Buffer.from(row.data, 'base64');
    return res.end(staff ? page : stamp(page, text));
  }
  return send(404, { error: 'Not found' });
}

async function owner(send, p, m, b, dropImage) {
  const num = (v) => (/^\d+$/.test(String(v ?? '')) ? Number(v) : 0);
  if (p[1] === 'ebooks' && m === 'GET') {
    const ebooks = await sql(`SELECT id,title,description,image_url,price,pages FROM ebooks ORDER BY id DESC`);
    const readers = await sql(`SELECT d.ebook_id,d.user_id,us.name,us.phone,count(*)::int AS devices FROM ebook_devices d JOIN users us ON us.id=d.user_id GROUP BY d.ebook_id,d.user_id,us.name,us.phone ORDER BY us.name`);
    return send(200, { ebooks, readers });
  }
  if (m === 'DELETE') {
    const old = (await sql(`DELETE FROM ebooks WHERE id=$1 RETURNING image_url`, [num(p[2])]))[0];
    if (old) await dropImage(old.image_url);
    return send(200, { ok: true });
  }
  if (m !== 'POST') return send(404, { error: 'Not found' });
  if (p[2] === 'reset') {
    await sql(`DELETE FROM ebook_devices WHERE ebook_id=$1 AND user_id=$2`, [num(b.ebook_id), num(b.user_id)]);
    return send(200, { ok: true });
  }
  if (p[2] === 'page') {
    const id = num(b.id), n = num(b.n);
    const mm = String(b.data || '').match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/);
    if (!id || n < 1 || n > MAX_PAGES || !mm || mm[1].length > 2000000) return send(400, { error: 'That page could not be uploaded.' });
    // Hidden from learners while the new file is going up.
    if (n === 1) await sql(`UPDATE ebooks SET pages=0 WHERE id=$1`, [id]);
    await sql(`INSERT INTO ebook_pages(ebook_id,n,data) VALUES($1,$2,$3) ON CONFLICT (ebook_id,n) DO UPDATE SET data=$3`, [id, n, mm[1]]);
    return send(200, { ok: true });
  }
  if (p[2] === 'publish') {
    const id = num(b.id), pages = num(b.pages);
    const have = (await sql(`SELECT count(*)::int AS c FROM ebook_pages WHERE ebook_id=$1 AND n<=$2`, [id, pages]))[0].c;
    if (!pages || have !== pages) return send(400, { error: 'Upload did not finish. Please choose the PDF again.' });
    await sql(`DELETE FROM ebook_pages WHERE ebook_id=$1 AND n>$2`, [id, pages]);
    await sql(`UPDATE ebooks SET pages=$2 WHERE id=$1`, [id, pages]);
    return send(200, { ok: true });
  }
  const title = String(b.title || '').trim().slice(0, 80);
  const description = String(b.description || '').trim().slice(0, 300);
  const price = Number(b.price || 0);
  const img = String(b.image_url || '').trim().slice(0, 300) || null;
  if (!title) return send(400, { error: 'Ebook title is required.' });
  if (!Number.isInteger(price) || price < 1 || price > 500000) return send(400, { error: 'Price must be a whole number of rupees, at least 1.' });
  if (img && !/^(\/api\/image\/\d+|https?:\/\/\S+)$/i.test(img)) return send(400, { error: 'Invalid image.' });
  if (b.id) {
    const prev = (await sql(`SELECT image_url FROM ebooks WHERE id=$1`, [num(b.id)]))[0];
    if (!prev) return send(404, { error: 'Ebook not found' });
    await sql(`UPDATE ebooks SET title=$2,description=$3,price=$4,image_url=$5 WHERE id=$1`, [num(b.id), title, description, price, img]);
    if (prev.image_url !== img) await dropImage(prev.image_url);
    return send(200, { id: num(b.id) });
  }
  const r = await sql(`INSERT INTO ebooks(title,description,price,image_url) VALUES($1,$2,$3,$4) RETURNING id`, [title, description, price, img]);
  return send(200, { id: r[0].id });
}

module.exports = { learner, owner };
