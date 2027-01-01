/**
 * Мэдээллийн сан – Cloudflare D1 (SQLite).
 *
 * entries   – ботын хариулахдаа ашиглах мэдээлэл
 * questions – ирсэн асуултууд (статистик, хариулж чадаагүй асуултын жагсаалт)
 * meta      – тохиргоо, хувилбарын тоолуур гэх мэт
 * welcomes  – группт тавьсан угтах мессеж (өмнөхийг нь устгахад)
 * joins     – саяхан угтсан гишүүд (нэг хүнийг хоёр удаа угтахгүйн тулд)
 * guides    – зурагтай заавар (зураг нь guide_photos-д)
 * merchants – ArdPay-ийн хамтрагч дэлгүүрүүд (зураг нь merchant_photos-д)
 * merchant_inbox, merchant_drafts – бот руу дамжуулсан, админ шийдээгүй байгаа мерчантууд
 * posts     – самбараас группт илгээсэн зарууд
 * convo     – хүн бүрийн сүүлийн асуулт/хариулт (ярианы санах ой, 1 хоног хадгална)
 */

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    text TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'manual',
    url TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    expires_at TEXT,
    active INTEGER NOT NULL DEFAULT 1
  )`,
  `CREATE TABLE IF NOT EXISTS questions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    q TEXT NOT NULL,
    who TEXT,
    chat TEXT,
    at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'answered'
  )`,
  `CREATE INDEX IF NOT EXISTS questions_status_at ON questions(status, at)`,
  `CREATE INDEX IF NOT EXISTS questions_at ON questions(at)`,
  `CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`,
  `CREATE TABLE IF NOT EXISTS convo (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chat TEXT NOT NULL,
    uid TEXT NOT NULL,
    q TEXT NOT NULL,
    a TEXT NOT NULL,
    ts INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS convo_user ON convo(chat, uid, ts)`,
  `CREATE TABLE IF NOT EXISTS welcomes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chat TEXT NOT NULL,
    message_id INTEGER NOT NULL,
    names TEXT NOT NULL DEFAULT '[]',
    ts INTEGER NOT NULL,
    gone INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS joins (
    chat TEXT NOT NULL,
    uid TEXT NOT NULL,
    ts INTEGER NOT NULL,
    PRIMARY KEY (chat, uid)
  )`,
  `CREATE TABLE IF NOT EXISTS merchants (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT '',
    about TEXT NOT NULL DEFAULT '',
    address TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    hours TEXT NOT NULL DEFAULT '',
    facebook TEXT NOT NULL DEFAULT '',
    instagram TEXT NOT NULL DEFAULT '',
    website TEXT NOT NULL DEFAULT '',
    aliases TEXT NOT NULL DEFAULT '',
    ardpay INTEGER NOT NULL DEFAULT 1,
    photo_url TEXT NOT NULL DEFAULT '',
    has_photo INTEGER NOT NULL DEFAULT 0,
    file_id TEXT,
    source TEXT NOT NULL DEFAULT 'manual',
    ext_id TEXT,
    edited INTEGER NOT NULL DEFAULT 0,
    alias_done INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS merchant_photos (id INTEGER PRIMARY KEY, jpg TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS merchant_inbox (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chat INTEGER NOT NULL,
    mid INTEGER NOT NULL,
    data TEXT NOT NULL,
    at INTEGER NOT NULL,
    claimed INTEGER NOT NULL DEFAULT 0,
    batch INTEGER
  )`,
  `CREATE TABLE IF NOT EXISTS merchant_drafts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chat INTEGER NOT NULL,
    batch INTEGER NOT NULL,
    data TEXT NOT NULL,
    jpg TEXT,
    file_id TEXT,
    mid INTEGER,
    at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS guides (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    ask TEXT NOT NULL DEFAULT '',
    steps TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS guide_photos (guide INTEGER NOT NULL, n INTEGER NOT NULL, jpg TEXT NOT NULL, file_id TEXT, PRIMARY KEY (guide, n))`,
  `CREATE TABLE IF NOT EXISTS posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nonce TEXT NOT NULL UNIQUE,
    chat_id TEXT NOT NULL,
    chat_title TEXT,
    username TEXT,
    message_id INTEGER,
    title TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL DEFAULT '',
    buttons TEXT NOT NULL DEFAULT '[]',
    has_photo INTEGER NOT NULL DEFAULT 0,
    pinned INTEGER NOT NULL DEFAULT 0,
    entry_id INTEGER,
    by_id TEXT,
    at TEXT NOT NULL,
    edited_at TEXT,
    status TEXT NOT NULL DEFAULT 'sending'
  )`,
];

export const SOURCES = {
  manual: "Гараар",
  channel: "Суваг",
  site: "Сайт",
  file: "Файл",
  answer: "Асуултын хариулт",
  post: "Илгээсэн зар",
  import: "Хуучин сан",
};

let schemaReady = false;

export function hasDb(env) {
  return Boolean(env.DB);
}

export async function ensureSchema(env) {
  if (schemaReady) return;
  await env.DB.batch(SCHEMA.map((s) => env.DB.prepare(s)));
  // Хуучин санд ботын хариултын багана байхгүй бол нэмнэ (байвал алдаа өгөхийг үл тооно)
  for (const col of ["questions ADD COLUMN a TEXT", "merchants ADD COLUMN map TEXT NOT NULL DEFAULT ''"]) {
    try {
      await env.DB.prepare("ALTER TABLE " + col).run();
    } catch {
      /* багана аль хэдийн байна */
    }
  }
  schemaReady = true;
}

export function nowUB() {
  return new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 16).replace("T", " ");
}

export function todayUB() {
  return nowUB().slice(0, 10);
}

// ---------------- meta ----------------
export async function getMeta(env, k) {
  const r = await env.DB.prepare("SELECT v FROM meta WHERE k = ?").bind(k).first();
  return r ? r.v : null;
}

export async function setMeta(env, k, v) {
  await env.DB.prepare("INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(k, String(v)).run();
}

async function bumpVersion(env) {
  await env.DB.prepare(
    "INSERT INTO meta (k, v) VALUES ('version', '1') ON CONFLICT(k) DO UPDATE SET v = CAST(CAST(v AS INTEGER) + 1 AS TEXT)",
  ).run();
  cache = { version: null, at: 0, rows: null };
}

// ---------------- Зурагтай заавар ----------------
export async function listGuides(env) {
  await ensureSchema(env);
  const [g, p] = await env.DB.batch([
    env.DB.prepare("SELECT id, title, ask, steps, active, updated_at FROM guides ORDER BY id"),
    env.DB.prepare("SELECT guide, n FROM guide_photos"),
  ]);
  const has = new Set(p.results.map((x) => `${x.guide}:${x.n}`));
  return g.results.map((x) => ({ ...x, steps: JSON.parse(x.steps).map((s, i) => ({ ...s, photo: has.has(`${x.id}:${i}`) })) }));
}
/** Telegram-д нэг илгээсэн зургийн байтыг дахин уншихгүй (file_id хангалттай). full=true бол бүгдийг. */
export async function guidePhotos(env, id, full = false) {
  return (await env.DB.prepare(`SELECT n, file_id, ${full ? "jpg" : "CASE WHEN file_id IS NULL THEN jpg END AS jpg"} FROM guide_photos WHERE guide = ? ORDER BY n`).bind(id).all()).results;
}
export async function setGuideFiles(env, id, list) {
  await env.DB.batch(list.map((p) => env.DB.prepare("UPDATE guide_photos SET file_id = ? WHERE guide = ? AND n = ?").bind(p.id, id, p.n)));
}
/** steps: [{h, s, jpg?, keep?}] – keep: өмнөх хувилбарын хэддүгээр зургийг хэвээр үлдээх */
export async function saveGuide(env, id, g) {
  await ensureSchema(env);
  const steps = JSON.stringify(g.steps.map(({ h, s }) => ({ h, s })));
  const old = id ? await guidePhotos(env, id, true) : [];
  if (id) await env.DB.prepare("UPDATE guides SET title = ?, ask = ?, steps = ?, updated_at = ? WHERE id = ?").bind(g.title, g.ask, steps, nowUB(), id).run();
  else id = (await env.DB.prepare("INSERT INTO guides (title, ask, steps, updated_at) VALUES (?, ?, ?, ?) RETURNING id").bind(g.title, g.ask, steps, nowUB()).first()).id;
  const rows = g.steps.map((s, n) => {
    const k = s.jpg ? { jpg: s.jpg, file_id: null } : old.find((o) => o.n === s.keep);
    return k && env.DB.prepare("INSERT INTO guide_photos (guide, n, jpg, file_id) VALUES (?, ?, ?, ?)").bind(id, n, k.jpg, k.file_id);
  });
  await env.DB.batch([env.DB.prepare("DELETE FROM guide_photos WHERE guide = ?").bind(id), ...rows.filter(Boolean)]);
  await bumpVersion(env);
  return id;
}
export async function setGuideActive(env, id, on) {
  await env.DB.prepare("UPDATE guides SET active = ? WHERE id = ?").bind(on ? 1 : 0, id).run();
  await bumpVersion(env);
}
export async function deleteGuide(env, id) {
  await env.DB.batch([env.DB.prepare("DELETE FROM guides WHERE id = ?").bind(id), env.DB.prepare("DELETE FROM guide_photos WHERE guide = ?").bind(id)]);
  await bumpVersion(env);
}

// ---------------- Мерчант ----------------
const M_COLS = ["name", "category", "about", "address", "phone", "hours", "facebook", "instagram", "website", "map", "aliases", "ardpay", "photo_url", "has_photo", "file_id", "source", "ext_id", "edited", "alias_done", "active"];
const M_SELECT = "SELECT id, " + M_COLS.join(", ") + ", updated_at FROM merchants";

/** Мерчант өөрчлөгдсөнийг ботын кэшид мэдэгдэнэ */
export const touch = (env) => bumpVersion(env);

export async function listMerchants(env, activeOnly = false) {
  await ensureSchema(env);
  return (await env.DB.prepare(`${M_SELECT} ${activeOnly ? "WHERE active = 1 " : ""}ORDER BY name COLLATE NOCASE`).all()).results;
}

export async function getMerchant(env, id) {
  await ensureSchema(env);
  return env.DB.prepare(`${M_SELECT} WHERE id = ?`).bind(id).first();
}

export async function merchantCategories(env) {
  await ensureSchema(env);
  return (await env.DB.prepare("SELECT category, COUNT(*) AS n FROM merchants WHERE category <> '' GROUP BY category ORDER BY n DESC").all()).results.map((r) => r.category);
}

export async function insertMerchant(env, m, bump = true) {
  await ensureSchema(env);
  const keys = M_COLS.filter((k) => m[k] !== undefined);
  const now = nowUB();
  const r = await env.DB.prepare(`INSERT INTO merchants (${keys.join(", ")}, created_at, updated_at) VALUES (${keys.map(() => "?").join(", ")}, ?, ?) RETURNING id`).bind(...keys.map((k) => m[k]), now, now).first();
  if (bump) await bumpVersion(env);
  return r.id;
}

export async function updateMerchant(env, id, patch, bump = true) {
  const keys = M_COLS.filter((k) => patch[k] !== undefined);
  if (!keys.length) return;
  await env.DB.prepare(`UPDATE merchants SET ${keys.map((k) => k + " = ?").join(", ")}, updated_at = ? WHERE id = ?`).bind(...keys.map((k) => patch[k]), nowUB(), id).run();
  if (bump) await bumpVersion(env);
}

export async function deleteMerchant(env, id) {
  await env.DB.batch([env.DB.prepare("DELETE FROM merchants WHERE id = ?").bind(id), env.DB.prepare("DELETE FROM merchant_photos WHERE id = ?").bind(id)]);
  await bumpVersion(env);
}

export async function getMerchantPhoto(env, id) {
  return (await env.DB.prepare("SELECT jpg FROM merchant_photos WHERE id = ?").bind(id).first())?.jpg || null;
}

/** jpg=null бол зургийг арилгана. Шинэ зургийг дараагийн илгээлтэд Telegram руу дахин хуулна. */
export async function setMerchantPhoto(env, id, jpg) {
  await env.DB.batch([
    jpg ? env.DB.prepare("INSERT INTO merchant_photos (id, jpg) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET jpg = excluded.jpg").bind(id, jpg) : env.DB.prepare("DELETE FROM merchant_photos WHERE id = ?").bind(id),
    env.DB.prepare(`UPDATE merchants SET has_photo = ?, file_id = NULL, edited = 1${jpg ? "" : ", photo_url = ''"}, updated_at = ? WHERE id = ?`).bind(jpg ? 1 : 0, nowUB(), id),
  ]);
  await bumpVersion(env);
}

export async function setMerchantFile(env, id, fileId) {
  await env.DB.prepare("UPDATE merchants SET file_id = ? WHERE id = ?").bind(fileId, id).run();
}

const NO_ALIAS = "alias_done = 0 AND aliases = '' AND name GLOB '*[A-Za-z]*'";
export async function merchantsWithoutAlias(env, limit) {
  await ensureSchema(env);
  return (await env.DB.prepare(`SELECT id, name FROM merchants WHERE ${NO_ALIAS} ORDER BY id LIMIT ?`).bind(limit).all()).results;
}
export async function countWithoutAlias(env) {
  return (await env.DB.prepare(`SELECT COUNT(*) AS n FROM merchants WHERE ${NO_ALIAS}`).first()).n;
}
export async function saveAliases(env, list) {
  await env.DB.batch(list.map((x) => env.DB.prepare("UPDATE merchants SET aliases = ?, alias_done = 1 WHERE id = ?").bind(x.aliases, x.id)));
  await bumpVersion(env);
}

/** Сайтаас татсан мерчантуудыг нэмнэ, шинэчилнэ. Админ гараар зассан мэдээллийг дарж бичихгүй. */
export async function upsertSite(env, items, norm) {
  const all = await listMerchants(env);
  const byExt = new Map(all.filter((m) => m.ext_id).map((m) => [String(m.ext_id), m]));
  const byName = new Map(all.map((m) => [norm(m.name), m]));
  const stmts = [];
  let added = 0;
  let updated = 0;
  const now = nowUB();
  for (const it of items) {
    const old = byExt.get(it.ext_id) || byName.get(norm(it.name));
    if (!old) {
      const row = { ...it, source: "ardcredit" };
      const keys = M_COLS.filter((k) => row[k] !== undefined);
      stmts.push(env.DB.prepare(`INSERT INTO merchants (${keys.join(", ")}, created_at, updated_at) VALUES (${keys.map(() => "?").join(", ")}, ?, ?)`).bind(...keys.map((k) => row[k]), now, now));
      byName.set(norm(it.name), { ...row, dup: true });
      added++;
      continue;
    }
    if (old.dup) continue; // сайтад хоёр удаа бичигдсэн
    // Гараар зассан бол зөвхөн хоосон талбарыг нөхнө
    const patch = {};
    for (const k of ["name", "category", "about", "address", "phone", "facebook", "instagram", "website", "photo_url", "ext_id"]) {
      if (it[k] && it[k] !== old[k] && (!old.edited || !old[k])) patch[k] = it[k];
    }
    if (old.edited && old.has_photo) delete patch.photo_url;
    if (patch.photo_url) patch.file_id = null;
    const keys = Object.keys(patch);
    if (!keys.length) continue;
    stmts.push(env.DB.prepare(`UPDATE merchants SET ${keys.map((k) => k + " = ?").join(", ")}, updated_at = ? WHERE id = ?`).bind(...keys.map((k) => patch[k]), now, old.id));
    updated++;
  }
  for (let i = 0; i < stmts.length; i += 40) await env.DB.batch(stmts.slice(i, i + 40));
  if (stmts.length) await bumpVersion(env);
  return { added, updated };
}

// ---------------- Бот руу дамжуулсан мерчант ----------------
const DRAFT_KEEP_MS = 7 * 86400e3;
const marks = (a) => a.map(() => "?").join(", ");

export async function inboxAdd(env, chat, mid, data) {
  await ensureSchema(env);
  return (await env.DB.prepare("INSERT INTO merchant_inbox (chat, mid, data, at) VALUES (?, ?, ?, ?) RETURNING id").bind(chat, mid, data, Date.now()).first()).id;
}
export async function inboxLast(env, chat) {
  return (await env.DB.prepare("SELECT MAX(id) AS id FROM merchant_inbox WHERE chat = ? AND batch IS NULL").bind(chat).first())?.id;
}
/** Уншаагүй мессежүүд, чатын дарааллаар. Уншиж эхлээд тасарсныг (claimed хуучин) дахин авна. */
export async function inboxPending(env, chat, stuckBefore) {
  await ensureSchema(env);
  return (await env.DB.prepare("SELECT id, data FROM merchant_inbox WHERE chat = ? AND batch IS NULL AND claimed < ? ORDER BY mid LIMIT 100").bind(chat, stuckBefore).all()).results;
}
export async function inboxClaim(env, ids, now, stuckBefore) {
  const r = await env.DB.prepare(`UPDATE merchant_inbox SET claimed = ? WHERE id IN (${marks(ids)}) AND claimed < ? RETURNING id`).bind(now, ...ids, stuckBefore).all();
  return r.results.length === ids.length;
}
export async function inboxRelease(env, ids) {
  await env.DB.prepare(`UPDATE merchant_inbox SET claimed = 0 WHERE id IN (${marks(ids)})`).bind(...ids).run();
}
export async function inboxFinish(env, used, other, batch) {
  const old = Date.now() - DRAFT_KEEP_MS;
  await env.DB.batch([
    ...(used.length ? [env.DB.prepare(`DELETE FROM merchant_inbox WHERE id IN (${marks(used)})`).bind(...used)] : []),
    ...(other.length ? [env.DB.prepare(`UPDATE merchant_inbox SET batch = ? WHERE id IN (${marks(other)})`).bind(batch, ...other)] : []),
    env.DB.prepare("DELETE FROM merchant_inbox WHERE at < ?").bind(old),
    env.DB.prepare("DELETE FROM merchant_drafts WHERE at < ?").bind(old),
  ]);
}
/** Мерчантад хамаагүй байсан мессежүүд. peek биш бол авсныг нь жагсаалтаас хасна. */
export async function inboxOther(env, chat, batch, limit, peek = false) {
  await ensureSchema(env);
  const pick = "SELECT id FROM merchant_inbox WHERE chat = ? AND batch = ? ORDER BY mid LIMIT ?";
  const { results } = await env.DB.prepare(peek ? pick : `DELETE FROM merchant_inbox WHERE id IN (${pick}) RETURNING mid, data`).bind(chat, batch, limit).all();
  return peek ? results : results.sort((a, b) => a.mid - b.mid);
}
export async function draftAdd(env, d) {
  return (await env.DB.prepare("INSERT INTO merchant_drafts (chat, batch, data, jpg, file_id, at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id").bind(d.chat, d.batch, d.data, d.jpg, d.file_id, Date.now()).first()).id;
}
export async function draftMessage(env, id, mid) {
  await env.DB.prepare("UPDATE merchant_drafts SET mid = ? WHERE id = ?").bind(mid, id).run();
}
/** Ноорогуудыг авч устгана (товчийг хоёр дарахад хоёр хадгалахгүй) */
export async function draftsTake(env, chat, by, value) {
  await ensureSchema(env);
  const { results } = await env.DB.prepare(`DELETE FROM merchant_drafts WHERE chat = ? AND ${by === "batch" ? "batch" : "id"} = ? RETURNING id, data, jpg, file_id, mid`).bind(chat, value).all();
  return results.sort((a, b) => a.id - b.id);
}

// ---------------- Угтах мессеж ----------------
export async function recentWelcomes(env, chat, sinceMs) {
  await ensureSchema(env);
  return (await env.DB.prepare("SELECT id, names, ts FROM welcomes WHERE chat = ? AND ts >= ? ORDER BY id").bind(chat, sinceMs).all()).results;
}

/** Шинэ мэндчилгээг бүртгэж, түүнээс өмнөх устгаагүй мэндчилгээнүүдийг буцаана. */
export async function addWelcome(env, w) {
  await ensureSchema(env);
  const { id } = await env.DB.prepare("INSERT INTO welcomes (chat, message_id, names, ts) VALUES (?, ?, ?, ?) RETURNING id").bind(w.chat, w.message_id, JSON.stringify(w.names), w.ts).first();
  const { results } = await env.DB.prepare("UPDATE welcomes SET gone = 1 WHERE chat = ? AND id < ? AND gone = 0 RETURNING message_id").bind(w.chat, id).all();
  await env.DB.prepare("DELETE FROM welcomes WHERE gone = 1 AND ts < ?").bind(w.ts - 86_400_000).run();
  return results;
}

/** Нэг хүн нэгдсэнийг Telegram хоёр янзаар мэдэгдэж болно. Эхнийх нь true, windowMs дотор давтагдвал false. */
export async function claimJoin(env, chat, uid, ts, windowMs) {
  await ensureSchema(env);
  const r = await env.DB.prepare(
    "INSERT INTO joins (chat, uid, ts) VALUES (?, ?, ?) ON CONFLICT(chat, uid) DO UPDATE SET ts = excluded.ts WHERE joins.ts < ? RETURNING uid",
  ).bind(String(chat), String(uid), ts, ts - windowMs).first();
  return Boolean(r);
}

export async function pruneJoins(env) {
  await ensureSchema(env);
  await env.DB.prepare("DELETE FROM joins WHERE ts < ?").bind(Date.now() - 86_400_000).run();
}

// ---------------- Зар (posts) ----------------
/** Бот байгаа группийн ID-ууд: тэмдэглэсэн + асуулт ирсэн групп (группийн ID сөрөг тоо байдаг) */
export async function knownGroups(env) {
  await ensureSchema(env);
  const saved = JSON.parse((await getMeta(env, "groups")) || "[]").map((g) => g.id);
  const { results } = await env.DB.prepare("SELECT DISTINCT chat FROM questions WHERE chat LIKE '-%'").all();
  return [...new Set([...saved, ...results.map((r) => String(Math.trunc(Number(r.chat))))])].filter((id) => /^-\d+$/.test(id));
}

export async function saveGroup(env, g) {
  await ensureSchema(env);
  const list = JSON.parse((await getMeta(env, "groups")) || "[]");
  const old = list.find((x) => x.id === g.id);
  if (old && old.title === g.title) return;
  await setMeta(env, "groups", JSON.stringify([...list.filter((x) => x.id !== g.id), g].slice(-30)));
}

/** Нэг зарыг хоёр удаа илгээхээс сэргийлж nonce давхардвал null буцаана. */
export async function addPost(env, p) {
  await ensureSchema(env);
  return env.DB.prepare(
    "INSERT INTO posts (nonce, chat_id, chat_title, username, title, body, buttons, has_photo, by_id, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(nonce) DO NOTHING RETURNING id",
  )
    .bind(p.nonce, p.chat_id, p.chat_title, p.username, p.title, p.body, JSON.stringify(p.buttons), p.has_photo, p.by_id, nowUB())
    .first();
}

const POST_COLS = ["chat_id", "message_id", "title", "body", "buttons", "pinned", "entry_id", "edited_at", "status"];
export async function updatePost(env, id, patch) {
  const keys = Object.keys(patch).filter((k) => POST_COLS.includes(k));
  await env.DB.prepare(`UPDATE posts SET ${keys.map((k) => k + " = ?").join(", ")} WHERE id = ?`).bind(...keys.map((k) => patch[k]), id).run();
}

export async function removePost(env, id) {
  await env.DB.prepare("DELETE FROM posts WHERE id = ?").bind(id).run();
}

export async function getPost(env, id) {
  await ensureSchema(env);
  return env.DB.prepare("SELECT * FROM posts WHERE id = ?").bind(id).first();
}

export async function listPosts(env, limit = 30) {
  await ensureSchema(env);
  return (await env.DB.prepare("SELECT * FROM posts ORDER BY id DESC LIMIT ?").bind(limit).all()).results;
}

// ---------------- entries ----------------
let cache = { version: null, at: 0, rows: null };
const CACHE_FRESH_MS = 10_000;

/** Хариултад ашиглах идэвхтэй, хугацаа нь дуусаагүй мэдээллүүд (кэштэй). */
export async function activeEntries(env) {
  await ensureSchema(env);
  if (cache.rows && Date.now() - cache.at < CACHE_FRESH_MS) return cache;
  const version = (await getMeta(env, "version")) || "0";
  if (cache.rows && cache.version === version) {
    cache.at = Date.now();
    return cache;
  }
  const today = todayUB();
  const { results } = await env.DB.prepare(
    "SELECT id, text, url, created_at, expires_at FROM entries WHERE active = 1 AND (expires_at IS NULL OR expires_at = '' OR expires_at >= ?) ORDER BY id",
  )
    .bind(today)
    .all();
  cache = { version, at: Date.now(), rows: results };
  return cache;
}

export async function allEntries(env) {
  await ensureSchema(env);
  const { results } = await env.DB.prepare(
    "SELECT id, text, source, url, created_at, updated_at, expires_at, active FROM entries ORDER BY id DESC",
  ).all();
  return results;
}

export async function countEntries(env) {
  await ensureSchema(env);
  const r = await env.DB.prepare(
    "SELECT COUNT(*) AS n, SUM(CASE WHEN active = 1 AND (expires_at IS NULL OR expires_at = '' OR expires_at >= ?) THEN 1 ELSE 0 END) AS live FROM entries",
  )
    .bind(todayUB())
    .first();
  return { total: r?.n || 0, live: r?.live || 0 };
}

export async function getEntry(env, id) {
  await ensureSchema(env);
  return env.DB.prepare("SELECT * FROM entries WHERE id = ?").bind(id).first();
}

/** items: [{text, expires}] – оруулсан мөрүүдийн id-г буцаана. */
export async function insertEntries(env, items, { source = "manual", url = null, replaceUrl = false } = {}) {
  await ensureSchema(env);
  const now = nowUB();
  const stmts = [];
  if (replaceUrl && url) stmts.push(env.DB.prepare("DELETE FROM entries WHERE url = ?").bind(url));
  for (const it of items) {
    stmts.push(
      env.DB.prepare(
        "INSERT INTO entries (text, source, url, created_at, updated_at, expires_at, active) VALUES (?, ?, ?, ?, ?, ?, 1) RETURNING id",
      ).bind(cleanText(it.text), source, url, now, now, normDate(it.expires)),
    );
  }
  const res = await env.DB.batch(stmts);
  const removed = replaceUrl && url ? res[0].meta?.changes || 0 : 0;
  const ids = res.slice(replaceUrl && url ? 1 : 0).map((r) => r.results?.[0]?.id);
  await bumpVersion(env);
  return { ids, removed };
}

export async function updateEntry(env, id, { text, expires_at, active, url }) {
  await ensureSchema(env);
  const cur = await getEntry(env, id);
  if (!cur) return null;
  await env.DB.prepare("UPDATE entries SET text = ?, expires_at = ?, active = ?, url = ?, updated_at = ? WHERE id = ?")
    .bind(
      text !== undefined ? cleanText(text) : cur.text,
      expires_at !== undefined ? normDate(expires_at) : cur.expires_at,
      active !== undefined ? (active ? 1 : 0) : cur.active,
      url !== undefined ? url || null : cur.url,
      nowUB(),
      id,
    )
    .run();
  await bumpVersion(env);
  return getEntry(env, id);
}

/** Ботын хариултыг хянаж дууссан гэж тэмдэглэнэ (answered → ok). */
export async function markAllAnsweredOk(env) {
  await ensureSchema(env);
  const r = await env.DB.prepare("UPDATE questions SET status = 'ok' WHERE status = 'answered'").run();
  return r.meta?.changes || 0;
}

/** Хэд хэдэн мэдээллийг идэвхгүй болгоно (устгахгүй, самбараас буцааж идэвхжүүлж болно). */
export async function deactivateEntries(env, ids) {
  await ensureSchema(env);
  const list = [...new Set((ids || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 50);
  if (!list.length) return 0;
  const now = nowUB();
  const res = await env.DB.batch(list.map((id) => env.DB.prepare("UPDATE entries SET active = 0, updated_at = ? WHERE id = ? AND active = 1").bind(now, id)));
  const n = res.reduce((s, r) => s + (r.meta?.changes || 0), 0);
  if (n) await bumpVersion(env);
  return n;
}

/** Олон мэдээллийг нэг дор: activate | deactivate | expire (огноо тавих/арилгах) | delete. Өөрчлөгдсөн тоог буцаана. */
export async function bulkEntries(env, ids, action, expires = null) {
  await ensureSchema(env);
  const list = intIds(ids, 1000);
  if (!list.length) return 0;
  const now = nowUB();
  const stmts = [];
  // D1: нэг query-д 100 хүртэл параметр
  for (let i = 0; i < list.length; i += 90) {
    const part = list.slice(i, i + 90);
    const marks = part.map(() => "?").join(",");
    if (action === "delete") stmts.push(env.DB.prepare(`DELETE FROM entries WHERE id IN (${marks})`).bind(...part));
    else if (action === "expire") stmts.push(env.DB.prepare(`UPDATE entries SET expires_at = ?, updated_at = ? WHERE id IN (${marks})`).bind(normDate(expires), now, ...part));
    else if (action === "activate" || action === "deactivate")
      stmts.push(env.DB.prepare(`UPDATE entries SET active = ?, updated_at = ? WHERE id IN (${marks})`).bind(action === "activate" ? 1 : 0, now, ...part));
    else throw new Error("Буруу үйлдэл");
  }
  const res = await env.DB.batch(stmts);
  const n = res.reduce((s, r) => s + (r.meta?.changes || 0), 0);
  if (n) await bumpVersion(env);
  return n;
}

/** Идэвхтэй бөгөөд өнөөдрөөс days хоногийн дотор хугацаа нь дуусах мэдээллүүд (ойрынх нь эхэнд). */
export async function expiringEntries(env, days = 10) {
  await ensureSchema(env);
  const until = new Date(Date.now() + 8 * 3600_000 + days * 86400_000).toISOString().slice(0, 10);
  const { results } = await env.DB.prepare(
    "SELECT id, text, source, url, created_at, updated_at, expires_at, active FROM entries WHERE active = 1 AND expires_at >= ? AND expires_at <= ? ORDER BY expires_at, id",
  )
    .bind(todayUB(), until)
    .all();
  return results;
}

/** Ботын сүүлийн үйл ажиллагаа: сүүлд хэзээ хариулсан, сувгаас сүүлд хэзээ мэдээлэл орсон. */
export async function lastActivity(env) {
  await ensureSchema(env);
  const a = await env.DB.prepare("SELECT MAX(at) AS t FROM questions WHERE status IN ('answered', 'ok', 'corrected')").first();
  const c = await env.DB.prepare("SELECT MAX(created_at) AS t FROM entries WHERE source = 'channel'").first();
  return { answer: a?.t || null, channel: c?.t || null, backup: await getMeta(env, "last_backup") };
}

export async function deleteEntry(env, id) {
  await ensureSchema(env);
  const cur = await getEntry(env, id);
  if (!cur) return null;
  await env.DB.prepare("DELETE FROM entries WHERE id = ?").bind(id).run();
  await bumpVersion(env);
  return cur;
}

export async function hasUrl(env, url) {
  await ensureSchema(env);
  return Boolean(await env.DB.prepare("SELECT 1 AS x FROM entries WHERE url = ? LIMIT 1").bind(url).first());
}

// ---------------- questions ----------------
export async function logQuestion(env, { q, who, chat, status, a = null }) {
  await ensureSchema(env);
  await env.DB.prepare("INSERT INTO questions (q, who, chat, at, status, a) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(String(q).slice(0, 500), who || null, chat ? String(chat) : null, nowUB(), status, a ? String(a).slice(0, 800) : null)
    .run();
}

export async function listQuestions(env, status = "unanswered", limit = 300) {
  await ensureSchema(env);
  const { results } = await env.DB.prepare("SELECT id, q, a, who, at, status FROM questions WHERE status = ? ORDER BY id DESC LIMIT ?")
    .bind(status, limit)
    .all();
  return results;
}

/**
 * Асуултын төлөвийг өөрчилнө. Ижил төлөвтэй ижил асуултуудыг (жижиг үсгээр) хамт шийдвэрлэнэ.
 * unanswered → resolved | ignored;  answered → ok (зөв) | corrected (засварласан)
 */
export async function setQuestionStatus(env, id, status) {
  await ensureSchema(env);
  const q = await env.DB.prepare("SELECT * FROM questions WHERE id = ?").bind(id).first();
  if (!q) return null;
  await env.DB.prepare("UPDATE questions SET status = ? WHERE status = ? AND lower(q) = lower(?)").bind(status, q.status, q.q).run();
  await env.DB.prepare("UPDATE questions SET status = ? WHERE id = ?").bind(status, id).run();
  return q;
}

/** Нүүрний нийт дүн. Асуултыг 90 хоног хадгалдаг тул тоо нь тэр хугацааных. */
export async function homeTotals(env) {
  await ensureSchema(env);
  const q = await env.DB.prepare(
    "SELECT SUM(CASE WHEN status IN ('answered', 'ok', 'corrected') THEN 1 ELSE 0 END) AS answered, COUNT(DISTINCT who) AS people, MIN(at) AS since FROM questions",
  ).first();
  const c = await env.DB.prepare("SELECT COUNT(*) AS n FROM entries WHERE source = 'channel'").first();
  return { answered: q?.answered || 0, people: q?.people || 0, since: q?.since || null, channel: c?.n || 0 };
}

/** Самбарт нэг бүлэг болж харагдсан (утга нь ижил) асуултуудыг хамт шийдвэрлэнэ. */
export async function setQuestionsStatus(env, ids, from, status) {
  const list = intIds(ids, 90);
  if (!list.length) return;
  await env.DB.prepare(`UPDATE questions SET status = ? WHERE status = ? AND id IN (${list.map(() => "?").join(",")})`)
    .bind(status, from, ...list)
    .run();
}

/** Асуултыг харьцуулах хэлбэр: том/жижиг үсэг, тэмдэгт, эхний "?"-г үл тооно. */
export function normQuestion(q) {
  return String(q || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/** Хариулаагүй асуултууд, ижлийг нь нэгтгэсэн (хамгийн олон асуусан нь эхэнд). */
export async function unansweredGroups(env) {
  const groups = new Map();
  for (const q of await listQuestions(env, "unanswered", 1000)) {
    const k = normQuestion(q.q) || q.q;
    const g = groups.get(k);
    if (g) g.n++;
    else groups.set(k, { id: q.id, q: q.q, at: q.at, n: 1 });
  }
  return [...groups.values()].sort((a, b) => b.n - a.n || b.id - a.id);
}

/** Сүүлийн days хоногт хамгийн олон асуусан асуултууд. un – бот хариулж чадаагүй тоо. */
export async function topQuestions(env, days = 14, limit = 10) {
  await ensureSchema(env);
  const { results } = await env.DB.prepare(
    "SELECT q, COUNT(*) AS n, SUM(CASE WHEN status = 'unanswered' THEN 1 ELSE 0 END) AS un FROM questions WHERE at >= ? GROUP BY q ORDER BY n DESC LIMIT 500",
  )
    .bind(sinceDay(days))
    .all();
  const groups = new Map();
  for (const r of results) {
    const k = normQuestion(r.q);
    if (!k) continue;
    const g = groups.get(k);
    if (g) {
      g.n += r.n;
      g.un += r.un;
    } else groups.set(k, { q: r.q, n: r.n, un: r.un });
  }
  return [...groups.values()].sort((a, b) => b.n - a.n).slice(0, limit);
}

export async function questionStats(env, days = 14) {
  await ensureSchema(env);
  const since = sinceDay(days);
  const { results } = await env.DB.prepare(
    "SELECT substr(at, 1, 10) AS day, SUM(CASE WHEN status IN ('answered', 'ok', 'corrected') THEN 1 ELSE 0 END) AS answered, SUM(CASE WHEN status IN ('answered', 'ok', 'corrected') THEN 0 ELSE 1 END) AS unanswered FROM questions WHERE at >= ? GROUP BY day ORDER BY day",
  )
    .bind(since)
    .all();
  return results;
}

/** Өмнөх тайлангаас хойшхи өгөгдөл (id-гаар тооцно). */
export async function reportData(env) {
  await ensureSchema(env);
  const qid = Number((await getMeta(env, "report_qid")) || 0);
  const eid = Number((await getMeta(env, "report_eid")) || 0);
  const un = await env.DB.prepare(
    "SELECT MAX(q) AS q, COUNT(*) AS n FROM questions WHERE status = 'unanswered' AND id > ? GROUP BY lower(q) ORDER BY n DESC, MAX(id) DESC LIMIT 40",
  )
    .bind(qid)
    .all();
  const tot = await env.DB.prepare(
    "SELECT COUNT(*) AS n, SUM(CASE WHEN status = 'unanswered' THEN 1 ELSE 0 END) AS un, MAX(id) AS maxq FROM questions WHERE id > ?",
  )
    .bind(qid)
    .first();
  const ch = await env.DB.prepare("SELECT COUNT(*) AS n, COUNT(DISTINCT url) AS posts FROM entries WHERE source = 'channel' AND id > ?")
    .bind(eid)
    .first();
  const maxE = await env.DB.prepare("SELECT MAX(id) AS m FROM entries").first();
  return {
    unanswered: un.results,
    total: tot?.n || 0,
    unansweredTotal: tot?.un || 0,
    channelEntries: ch?.n || 0,
    channelPosts: ch?.posts || 0,
    marks: { qid: Math.max(qid, tot?.maxq || 0), eid: Math.max(eid, maxE?.m || 0) },
  };
}

export async function markReported(env, marks) {
  await setMeta(env, "report_qid", marks.qid);
  await setMeta(env, "report_eid", marks.eid);
  await setMeta(env, "last_report", nowUB());
}

/** Хугацаа нь дууссан асуултын бүртгэлийг цэвэрлэнэ (90 хоногоос хуучин). */
export async function pruneQuestions(env) {
  const before = new Date(Date.now() + 8 * 3600_000 - 90 * 86400_000).toISOString().slice(0, 10);
  await env.DB.prepare("DELETE FROM questions WHERE at < ?").bind(before).run();
}

// ---------------- нэмэлт админууд ----------------
// Үндсэн админ нь Cloudflare-ийн ADMIN_IDS-д бичигдсэн хүмүүс. Удирдлагын самбараас нэмсэн
// бусад админуудыг энд (meta.admins) хадгална: [{ id, name, added_at, added_by }]
let adminCache = { at: 0, list: null };
export async function listAdmins(env, fresh = false) {
  if (!fresh && adminCache.list && Date.now() - adminCache.at < 15_000) return adminCache.list;
  await ensureSchema(env);
  let list = [];
  try {
    list = JSON.parse((await getMeta(env, "admins")) || "[]");
    if (!Array.isArray(list)) list = [];
  } catch {
    list = [];
  }
  adminCache = { at: Date.now(), list };
  return list;
}

export async function saveAdmins(env, list) {
  await setMeta(env, "admins", JSON.stringify(list));
  adminCache = { at: Date.now(), list };
}

// ---------------- ярианы санах ой ----------------
/** Тухайн хүний тухайн чат дахь sinceMs-ээс хойшхи сүүлийн limit асуулт/хариулт (хуучнаас шинэ рүү). */
export async function recentTurns(env, chat, uid, sinceMs, limit = 4) {
  await ensureSchema(env);
  const { results } = await env.DB.prepare(
    "SELECT q, a, ts FROM convo WHERE chat = ? AND uid = ? AND ts >= ? ORDER BY ts DESC, id DESC LIMIT ?",
  )
    .bind(String(chat), String(uid), sinceMs, limit)
    .all();
  return (results || []).reverse();
}

/** Чат дахь бүх хүний sinceMs-ээс хойшхи сүүлийн мөрүүд (шинээс хуучин руу). */
export async function recentInChat(env, chat, sinceMs, limit = 100) {
  await ensureSchema(env);
  const { results } = await env.DB.prepare("SELECT uid, a, ts FROM convo WHERE chat = ? AND ts >= ? ORDER BY ts DESC, id DESC LIMIT ?")
    .bind(String(chat), sinceMs, limit)
    .all();
  return results || [];
}

export async function addTurn(env, { chat, uid, q, a }) {
  await ensureSchema(env);
  await env.DB.prepare("INSERT INTO convo (chat, uid, q, a, ts) VALUES (?, ?, ?, ?, ?)")
    .bind(String(chat), String(uid), String(q).slice(0, 300), String(a).slice(0, 500), Date.now())
    .run();
}

export async function pruneConvo(env) {
  await ensureSchema(env);
  await env.DB.prepare("DELETE FROM convo WHERE ts < ?").bind(Date.now() - 86400_000).run();
}

// ---------------- туслах ----------------
function intIds(ids, max) {
  return [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, max);
}

function sinceDay(days) {
  return new Date(Date.now() + 8 * 3600_000 - (days - 1) * 86400_000).toISOString().slice(0, 10);
}

export function cleanText(t) {
  return String(t ?? "")
    .replace(/\r\n/g, "\n")
    .replace(/^[ \t]*-{3,}[ \t]*$/gm, "—")
    .trim();
}

/** "2026-12-31", "2026.12.31", "2026/12/31" → "2026-12-31". Бусад нь null. */
export function normDate(d) {
  const m = String(d ?? "").match(/(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
  if (!m) return null;
  const s = `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  return Number.isNaN(Date.parse(s)) ? null : s;
}

/** Хуучин knowledge.md-ийн нэг мэдээллийг задлах: "📅 огноо\nтекст\n🔗 холбоос" */
export function parseLegacyEntry(e) {
  const lines = e.split("\n");
  let created = null;
  let url = null;
  if (/^📅\s*\d{4}-\d{2}-\d{2}/.test(lines[0])) created = lines.shift().replace(/^📅\s*/, "").trim();
  if (lines.length && /^🔗\s*https?:\/\//.test(lines.at(-1))) url = lines.pop().replace(/^🔗\s*/, "").trim();
  const source = url ? (/^https:\/\/t\.me\//.test(url) ? "channel" : "site") : "import";
  return { text: lines.join("\n").trim(), created: created || todayUB(), url, source };
}

/** Хуучин санг (GitHub) D1 руу нэг удаа шилжүүлнэ. */
export async function migrateLegacy(env, legacyEntries, legacyUnanswered = []) {
  await ensureSchema(env);
  if (await getMeta(env, "migrated")) return { skipped: true };
  const existing = await env.DB.prepare("SELECT COUNT(*) AS n FROM entries").first();
  const stmts = [];
  if (!existing?.n) {
    for (const raw of legacyEntries) {
      const e = parseLegacyEntry(raw);
      if (!e.text) continue;
      const ts = `${e.created} 00:00`;
      stmts.push(
        env.DB.prepare("INSERT INTO entries (text, source, url, created_at, updated_at, active) VALUES (?, ?, ?, ?, ?, 1)").bind(
          cleanText(e.text),
          e.source,
          e.url,
          ts,
          ts,
        ),
      );
    }
    for (const u of legacyUnanswered) {
      stmts.push(env.DB.prepare("INSERT INTO questions (q, who, at, status) VALUES (?, ?, ?, 'unanswered')").bind(u.q, u.who || null, u.at || nowUB()));
    }
  }
  stmts.push(env.DB.prepare("INSERT INTO meta (k, v) VALUES ('migrated', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(nowUB()));
  // D1 batch-ийн хэмжээг хязгаарлаж хэсэгчлэн илгээнэ
  for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));
  await bumpVersion(env);
  return { imported: existing?.n ? 0 : stmts.length - 1 };
}

/** Нөөцлөхөд: бүх мэдээллийг knowledge.md хэлбэрээр. */
export async function exportMarkdown(env, header) {
  const rows = (await allEntries(env)).reverse();
  const parts = rows.map((r) => {
    const lines = [`📅 ${r.created_at.slice(0, 10)} · #${r.id}${r.expires_at ? ` · ⏳ ${r.expires_at}` : ""}${r.active ? "" : " · (идэвхгүй)"}`, r.text];
    if (r.url) lines.push(`🔗 ${r.url}`);
    return "\n---\n" + lines.join("\n");
  });
  return header.trim() + "\n" + parts.join("") + "\n";
}
