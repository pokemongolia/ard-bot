/**
 * Зурагтай заавар: "Урьсан хүнээ хаанаас харах вэ?" гэх мэт асуултад алхам бүрийн зургийг цомгоор илгээнэ.
 *
 * - Асуулт нь заавар дээр бичсэн асуулттай бараг ижил бол AI-гүйгээр шууд илгээнэ.
 * - Бусад үед заавруудын текст мэдээллийн сантай хамт AI-д очно. AI заавар ашигласан бол хариултынхаа
 *   төгсгөлд [ЗААВАР:дугаар] гэж тэмдэглэдэг, түүгээр нь зургийг хавсаргана.
 * - Нэг зааврыг группт 10 минут дотор давтан илгээхгүй, өмнөх зурган дээр нь холбоос өгнө.
 */
import * as db from "./db.js";
import { UserError } from "./posts.js";

const CAPTION = 1024;
const REPEAT_MS = 10 * 60_000;
const MAX_STEPS = 10; // Telegram-ийн цомгийн хязгаар
const PHOTO_MAX_B64 = 700_000;
const TAG = /\s*\[?\s*ЗААВАР\s*:\s*(\d+)\s*\]?/giu;
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);

// ---------------- Асуулттай тааруулах ----------------
// Утга ялгадаггүй үгс (кирилл, латин)
const COMMON = new Set(
  ("юу юун юм вэ бэ уу үү нь ба бол гэж гэдэг хэд хэдэн хэзээ яаж хаана хаанаас хаашаа ямар энэ тэр байна байгаа байдаг бна бгаа бн болох болдог вэ надад над би миний чи та та нар яах харах харна үзэх мэдэх орох ордог хийх хийдэг заавар зураг зурагтай хэрхэн ард аппаар аппад аппын апп app ard " +
    "yu yum ve we be uu vv yaj yaaj haana haanaas haashaa ymar yamar ene ter bna baina baigaa baidag bga boloh boldog nadad bi minii harah harna uzeh medeh oroh hiih zaavar zurag herhen").split(" "),
);

/** Үгсийг кирилл, латин хоёуланд нь адил болох богино дуудлагын хэлбэрт оруулна */
function keysOf(text, sounds) {
  const out = [];
  for (const w of String(text).toLowerCase().replace(/ё/g, "е").split(/[^a-z0-9а-яөү]+/)) {
    if (w.length < 2 || COMMON.has(w)) continue;
    out.push(sounds(w).map((x) => (x.replace(/(?!^)i/g, "") || x).slice(0, 4))); // "урьсан" = "ursan" = "urisan"
  }
  return out;
}

/** Хоёр асуултын төстэй байдал, 0..1 (Dice) */
function likeness(a, b) {
  if (!a.length || !b.length) return 0;
  const used = new Set();
  let hit = 0;
  for (const x of a) {
    const i = b.findIndex((y, k) => !used.has(k) && y.some((v) => x.includes(v)));
    if (i >= 0) {
      used.add(i);
      hit++;
    }
  }
  return (2 * hit) / (a.length + b.length);
}

let memo = { version: null, list: [] };
export async function activeGuides(env, sounds) {
  const { version } = await db.activeEntries(env);
  if (memo.version === version) return memo.list;
  const rows = (await db.listGuides(env)).filter((g) => g.active);
  memo = { version, list: rows.map((g) => ({ ...g, keys: [g.title, ...g.ask.split("\n")].filter(Boolean).map((t) => keysOf(t, sounds)) })) };
  return memo.list;
}

/** Асуулт нь зааврын асуулттай бараг ижил бол тэр зааврыг буцаана */
export async function matchGuide(env, question, sounds) {
  if (!db.hasDb(env) || question.length > 120) return null;
  const q = keysOf(question, sounds);
  if (!q.length) return null;
  let best = null;
  for (const g of await activeGuides(env, sounds)) {
    for (const k of g.keys) {
      const s = likeness(q, k);
      if (s > 0.85 && (!best || s > best.s)) best = { g, s };
    }
  }
  return best?.g || null;
}

export const guidePlain = (g) => `${g.title}\n${g.steps.map((s, i) => `${i + 1}. ${s.h ? s.h + ": " : ""}${s.s}`).join("\n")}`;

/** Мэдээллийн сангийн мөр болгож AI-д өгнө */
export async function guideLines(env, sounds) {
  return (await activeGuides(env, sounds)).map((g) => `#з · 📅 ${String(g.updated_at).slice(0, 10)}\nЗУРАГТАЙ ЗААВАР [ЗААВАР:${g.id}] ${guidePlain(g)}\nИйм асуултад: ${g.ask.replace(/\n/g, "; ")}`);
}

export const GUIDE_RULE = `
11. Хариулт чинь "ЗУРАГТАЙ ЗААВАР" гэсэн мэдээлэлд үндэслэсэн бол алхмуудыг товч дугаарлан бичээд, хариултынхаа хамгийн төгсгөлд тэр зааврын тэмдгийг яг хэвээр нь нэм (жишээ нь [ЗААВАР:5]). Зөвхөн нэгийг, хамгийн тохирохыг нь. Өөр мэдээллээр хариулсан бол тэмдэг бүү бич.`;

/** AI-ийн хариунаас [ЗААВАР:N] тэмдгийг салгана */
export async function takeGuide(env, reply, sounds) {
  const ids = [...reply.matchAll(TAG)].map((m) => +m[1]);
  if (!ids.length) return { reply, guide: null };
  const text = reply.replace(TAG, "").trim();
  const guide = (await activeGuides(env, sounds)).find((g) => g.id === ids[0]) || null;
  return { reply: text || (guide ? guidePlain(guide) : reply), guide };
}

// ---------------- Илгээх ----------------
function captionOf(g, reply = "") {
  const head = `<b>${esc(g.title)}</b>`;
  const plain = reply.trim() && reply.length <= CAPTION - g.title.length - 10;
  if (plain) return `${head}\n\n${esc(reply.trim())}`;
  let out = head + "\n";
  let n = g.title.length + 2;
  for (const [i, s] of g.steps.entries()) {
    const len = `${i + 1}. ${s.h}: ${s.s}\n`.length;
    if (n + len > CAPTION - 4) break;
    out += `\n${i + 1}. ${s.h ? `<b>${esc(s.h)}</b>: ` : ""}${esc(s.s)}`;
    n += len;
  }
  return out;
}

const bytes = (b64) => (Uint8Array.fromBase64 ? Uint8Array.fromBase64(b64) : Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));

export async function sendGuide(env, tg, msg, g, reply = "") {
  const chat = msg.chat.id;
  const caption = captionOf(g, reply);
  const re = msg.message_id ? { reply_parameters: { message_id: msg.message_id, allow_sending_without_reply: true } } : {};
  const group = msg.chat.type && msg.chat.type !== "private";
  const key = `guide:${chat}:${g.id}`;
  const asText = (rows) => tg(env, "sendMessage", { chat_id: chat, text: caption, parse_mode: "HTML", link_preview_options: { is_disabled: true }, ...re, ...(rows ? { reply_markup: { inline_keyboard: rows } } : {}) });
  if (group) {
    const last = JSON.parse((await db.getMeta(env, key).catch(() => null)) || "null");
    if (last && Date.now() - last.at < REPEAT_MS) {
      const link = String(chat).startsWith("-100") ? `https://t.me/c/${String(chat).slice(4)}/${last.mid}` : null;
      return asText(link ? [[{ text: "🖼 Зурагтай нь дээр байгаа", url: link }]] : null);
    }
  }
  const upload = async (photos) => {
    const f = new FormData();
    f.append("chat_id", String(chat));
    if (re.reply_parameters) f.append("reply_parameters", JSON.stringify(re.reply_parameters));
    const ref = (p) => {
      if (p.file_id) return p.file_id;
      f.append(`p${p.n}`, new Blob([bytes(p.jpg)], { type: "image/jpeg" }), `zaavar-${p.n}.jpg`);
      return `attach://p${p.n}`;
    };
    const one = photos.length === 1;
    if (one) {
      f.append("photo", ref(photos[0]));
      f.append("caption", caption);
      f.append("parse_mode", "HTML");
    } else f.append("media", JSON.stringify(photos.map((p, i) => ({ type: "photo", media: ref(p), ...(i ? {} : { caption, parse_mode: "HTML" }) }))));
    const r = await fetch(`https://api.telegram.org/bot${String(env.BOT_TOKEN || "").trim()}/${one ? "sendPhoto" : "sendMediaGroup"}`, { method: "POST", body: f });
    const d = await r.json().catch(() => ({ ok: false, description: `HTTP ${r.status}` }));
    if (!d.ok) console.error("guide send:", d.description);
    return d;
  };
  let photos = await db.guidePhotos(env, g.id);
  if (!photos.length) return asText();
  let r = await upload(photos);
  if (!r.ok && photos.some((p) => p.file_id) && /file|photo|media/i.test(r.description || "") && !/rights/i.test(r.description || "")) {
    photos = (await db.guidePhotos(env, g.id, true)).map((p) => ({ ...p, file_id: null }));
    r = await upload(photos);
  }
  if (!r.ok) return asText(); // зураг илгээх эрхгүй групп
  const sent = Array.isArray(r.result) ? r.result : [r.result];
  const fresh = photos.map((p, i) => ({ n: p.n, had: p.file_id, id: sent[i]?.photo?.at(-1)?.file_id })).filter((p) => p.id && !p.had);
  if (fresh.length) await db.setGuideFiles(env, g.id, fresh).catch((e) => console.warn("guide files:", e));
  if (group) await db.setMeta(env, key, JSON.stringify({ at: Date.now(), mid: sent[0]?.message_id })).catch(() => {});
  return r;
}

// ---------------- Самбарын API ----------------
function clean(b) {
  const title = cut(String(b.title || "").replace(/\s+/g, " ").trim(), 120);
  if (!title) throw new UserError("Зааврын нэрийг бичнэ үү.");
  const ask = (Array.isArray(b.ask) ? b.ask : String(b.ask || "").split("\n")).map((x) => cut(String(x).replace(/\s+/g, " ").trim(), 120)).filter(Boolean).slice(0, 15).join("\n");
  const steps = (Array.isArray(b.steps) ? b.steps : []).slice(0, MAX_STEPS).map((s) => ({
    h: cut(String(s.h || "").replace(/\s+/g, " ").trim(), 60),
    s: cut(String(s.s || "").replace(/\s+/g, " ").trim(), 250),
    jpg: s.jpg ? String(s.jpg) : null,
    keep: Number.isInteger(s.keep) ? s.keep : null,
  }));
  if (!steps.length) throw new UserError("Дор хаяж нэг алхам оруулна уу.");
  for (const s of steps) {
    if (!s.h && !s.s) throw new UserError("Алхам бүрд юу хийхийг бичнэ үү.");
    if (s.jpg && (s.jpg.length > PHOTO_MAX_B64 || !/^\/9j\/[A-Za-z0-9+/=]+$/.test(s.jpg))) throw new UserError("Зургийг бэлдэж чадсангүй.");
  }
  return { title, ask, steps };
}

export async function guidesApi(request, env, deps, session, path) {
  const method = request.method;
  if (path === "/guides" && method === "GET") return { guides: await db.listGuides(env) };
  if (path === "/guides" && method === "POST") {
    const g = clean(await request.json());
    const same = (await db.listGuides(env)).find((x) => x.title.toLowerCase() === g.title.toLowerCase());
    const id = await db.saveGuide(env, same?.id || null, g);
    return { ok: true, id, updated: Boolean(same) };
  }
  const m = path.match(/^\/guides\/(\d+)(?:\/photo\/(\d+))?$/);
  const g = m && (await db.listGuides(env)).find((x) => x.id === +m[1]);
  if (!g) throw new UserError("Заавар олдсонгүй.");
  if (m[2] && method === "GET") {
    const p = (await db.guidePhotos(env, g.id, true)).find((x) => x.n === +m[2]);
    return new Response(p ? bytes(p.jpg) : null, { status: p ? 200 : 404, headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=600" } });
  }
  if (method === "PUT") {
    const b = await request.json();
    if (b.active !== undefined && b.title === undefined) await db.setGuideActive(env, g.id, b.active);
    else await db.saveGuide(env, g.id, clean(b));
    return { ok: true };
  }
  if (method === "DELETE") {
    await db.deleteGuide(env, g.id);
    return { ok: true };
  }
  if (method === "POST") {
    const r = await sendGuide(env, deps.tg, { chat: { id: session.u } }, g);
    if (!r?.ok) throw new UserError(/blocked|initiate|chat not found/i.test(r?.description || "") ? "Эхлээд ботын хувийн чатад /start гэж бичнэ үү." : "Telegram: " + (r?.description || "алдаа"));
    return { ok: true };
  }
  throw new UserError("Олдсонгүй");
}
