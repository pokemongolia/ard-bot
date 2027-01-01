/**
 * Группт нэгдсэн шинэ гишүүнийг угтах мессеж.
 *
 * - Группт үргэлж зөвхөн сүүлийн нэг мэндчилгээ үлдэнэ (шинийг тавиад өмнөхүүдийг устгана).
 * - Дараалан орсон хүмүүсийг нэг мессежээр угтана, дуугүй илгээнэ.
 * - Зургийг самбарын хөтөч дээр зурж хадгалдаг. Нэг удаа илгээсний дараа Telegram-ийн file_id-г дахин ашиглана.
 */
import * as db from "./db.js";
import { UserError } from "./posts.js";
import { WELCOME_JPG } from "./welcome-image.js";

export const DEFAULTS = {
  on: true,
  photo: true,
  imageQuestion: "Түмэн Ард хөтөлбөр гэж юу вэ",
  intro: "Би бол **Ард туслах** 🤖 Ингэж асуугаарай:",
  examples: ["Ардкойны ханш хэд вэ", "ArdPay-ээр хаанаас гутал авах вэ", "Хадгаламжийн хүү хэд вэ"],
};
const MERGE_MS = 60_000; // энэ хугацаанд орсон хүмүүсийн нэрийг нэгтгэнэ
const SAME_JOIN_MS = 60_000; // нэг хүний нэгдсэн тухай хоёр мэдэгдлийг нэг гэж үзэх хугацаа
const MAX_PER_MIN = 6; // олон хүн зэрэг ороход группийг мессежээр дүүргэхгүй
const NAMES_MAX = 5;
const IMG_MAX = 600_000;

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const cleanQ = (s) => String(s || "").replace(/^[\s?？•-]+/, "").replace(/\s+/g, " ").trim();

export async function loadWelcome(env) {
  await db.ensureSchema(env);
  let saved = {};
  try {
    saved = JSON.parse((await db.getMeta(env, "welcome")) || "{}");
  } catch {
    /* гэмтсэн бол анхны тохиргоо */
  }
  return { ...DEFAULTS, ...saved };
}

function clean(b) {
  const intro = String(b.intro || "").replace(/\r\n?/g, "\n").trim();
  const examples = (Array.isArray(b.examples) ? b.examples : []).map(cleanQ).filter(Boolean);
  if (intro.length > 400) throw new UserError("Тайлбар 400 тэмдэгтээс хэтрэхгүй.");
  if (examples.length > 5) throw new UserError("Жишээ асуулт 5 хүртэл байна.");
  if (examples.some((x) => x.length > 80)) throw new UserError("Жишээ асуулт бүр 80 тэмдэгтээс хэтрэхгүй.");
  if (!intro && !examples.length) throw new UserError("Тайлбар эсвэл жишээ асуултаа оруулна уу.");
  const image = b.image ? String(b.image) : "";
  if (image && (image.length > IMG_MAX || !/^\/9j\/[A-Za-z0-9+/=]+$/.test(image))) throw new UserError("Зургийг бэлдэж чадсангүй. Хуудсаа шинэчлээд дахин оролдоно уу.");
  return { cfg: { on: Boolean(b.on), photo: Boolean(b.photo), imageQuestion: cleanQ(b.imageQuestion).slice(0, 60) || DEFAULTS.imageQuestion, intro, examples }, image };
}

/** quote=false бол ишлэлгүй хувилбар (Telegram форматыг хүлээж авахгүй үед) */
export function welcomeHtml(cfg, people, quote = true) {
  const names = people.slice(0, NAMES_MAX).map((p) => `<a href="tg://user?id=${Number(p.id)}">${esc(p.name)}</a>`);
  const more = people.length > NAMES_MAX ? ` болон бусад ${people.length - NAMES_MAX} хүн` : "";
  const ex = cfg.examples.map((q) => `<code>? ${esc(q)}</code>`).join("\n");
  return [
    `<b>👋 Сайн уу, ${names.join(", ")}${more}!</b>`,
    cfg.intro ? esc(cfg.intro).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>") : "",
    ex && (quote ? `<blockquote>${ex}</blockquote>` : ex),
  ].filter(Boolean).join("\n");
}

const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

async function sendUpload(env, fields, b64) {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, String(v));
  f.append("photo", new Blob([bytes(b64)], { type: "image/jpeg" }), "welcome.jpg");
  const r = await fetch(`https://api.telegram.org/bot${String(env.BOT_TOKEN || "").trim()}/sendPhoto`, { method: "POST", body: f });
  return r.json().catch(() => ({ ok: false, description: `HTTP ${r.status}` }));
}

/** image: хадгалаагүй туршилтын зураг. Байхгүй бол хадгалсан эсвэл анхны зураг. */
async function deliver(env, tg, chatId, cfg, people, image = "") {
  const base = { chat_id: chatId, parse_mode: "HTML", disable_notification: true };
  const attempt = async (quote) => {
    const html = welcomeHtml(cfg, people, quote);
    if (cfg.photo) {
      const cached = image ? null : await db.getMeta(env, "welcome_file");
      let r = cached ? await tg(env, "sendPhoto", { ...base, photo: cached, caption: html }) : null;
      if (!r?.ok && !/parse entities|can't be nested/i.test(r?.description || "")) {
        r = await sendUpload(env, { ...base, caption: html }, image || (await db.getMeta(env, "welcome_img")) || WELCOME_JPG);
        const id = r?.ok && r.result?.photo?.at(-1)?.file_id;
        if (id && !image) await db.setMeta(env, "welcome_file", id);
      }
      // Группт зураг илгээх эрхгүй бол бичвэрээр угтана
      if (r?.ok || !/photo|media|rights/i.test(r?.description || "")) return r;
    }
    return tg(env, "sendMessage", { ...base, text: html, link_preview_options: { is_disabled: true } });
  };
  const r = await attempt(true);
  return !r?.ok && /parse entities|nested/i.test(r?.description || "") ? attempt(false) : r;
}

const isIn = (m) => ["member", "administrator", "creator"].includes(m?.status) || (m?.status === "restricted" && Boolean(m.is_member));

/**
 * Том группт Telegram «нэгдлээ» гэсэн мессеж үүсгэхгүй байж болох тул chat_member мэдэгдлээс ч таньна.
 * Нэгдсэн бол welcome()-д өгөх хэлбэрт оруулна, бусад өөрчлөлт (гарсан, эрх солигдсон) бол null.
 */
export function joinOf(u) {
  if (!["group", "supergroup"].includes(u?.chat?.type)) return null;
  const user = u.new_chat_member?.user;
  return user && !isIn(u.old_chat_member) && isIn(u.new_chat_member) ? { chat: u.chat, new_chat_members: [user] } : null;
}

export async function welcome(msg, env, tg) {
  if (!db.hasDb(env) || msg.chat.type === "private") return "алгаслаа";
  const all = msg.new_chat_members.filter((u) => !u.is_bot).map((u) => ({ id: u.id, name: (u.first_name || u.username || "найз").slice(0, 40) }));
  if (!all.length) return "алгаслаа: бот нэгдсэн";
  const cfg = await loadWelcome(env);
  if (!cfg.on) return "унтраалттай";

  const chat = String(msg.chat.id);
  const now = Date.now();
  const recent = await db.recentWelcomes(env, chat, now - MERGE_MS);
  if (recent.length >= MAX_PER_MIN) return "алгаслаа: олон хүн зэрэг нэгдэж байна";
  const joined = [];
  for (const p of all) if (await db.claimJoin(env, chat, p.id, now, SAME_JOIN_MS)) joined.push(p);
  if (!joined.length) return "алгаслаа: саяхан угтсан";
  const last = recent.at(-1);
  const seen = new Set(joined.map((p) => p.id));
  const people = [...joined, ...(last ? JSON.parse(last.names) : []).filter((p) => !seen.has(p.id))];

  const r = await deliver(env, tg, msg.chat.id, cfg, people);
  if (!r?.ok) return `алдаа: ${r?.description || "?"}`;
  // Өөрийг нь бүртгээд, түүнээс өмнөх бүхнийг устгана. Зэрэг ирсэн хоёр мэндчилгээнээс ч зөвхөн сүүлийнх нь үлдэнэ.
  const old = await db.addWelcome(env, { chat, message_id: r.result.message_id, names: people, ts: now });
  await Promise.all(old.map((o) => tg(env, "deleteMessage", { chat_id: msg.chat.id, message_id: o.message_id }).catch(() => null)));
  return `${people.length} хүнийг угтлаа`;
}

/** /status-д: угтах мессеж асаалттай эсэх, групп бүрд бот админ эсэх. Хуудас нээлттэй тул группийн нэр гаргахгүй. */
export async function welcomeStatus(env, tg, botId) {
  const cfg = await loadWelcome(env);
  const lines = [cfg.on ? "✅ Угтах мессеж асаалттай" : "❌ Угтах мессеж унтраалттай (самбар → Угтах мессеж)"];
  const ids = (await db.knownGroups(env)).slice(0, 8);
  const rows = await Promise.all(
    ids.map(async (id) => {
      const [m, n] = await Promise.all([tg(env, "getChatMember", { chat_id: id, user_id: botId }), tg(env, "getChatMemberCount", { chat_id: id })]);
      if (!m.ok || ["left", "kicked"].includes(m.result.status)) return null;
      const admin = ["administrator", "creator"].includes(m.result.status);
      return `${n.ok ? n.result : "?"} гишүүнтэй, ${admin ? "бот админ ✅" : "бот админ биш ⚠️ (том группт шинэ гишүүнийг харахгүй байж болно)"}`;
    }),
  );
  rows.filter(Boolean).forEach((r, i) => lines.push(`   Групп ${i + 1}: ${r}`));
  return lines;
}

// ---------------- Самбарын API ----------------
export async function welcomeApi(request, env, deps, session, path) {
  if (!session.owner) throw new UserError("Угтах мессежийг зөвхөн үндсэн админ тохируулна.");
  if (path === "/welcome" && request.method === "GET") return { ...(await loadWelcome(env)), defaults: DEFAULTS };
  if (request.method !== "POST") throw new UserError("Олдсонгүй");
  const { cfg, image } = clean(await request.json());

  if (path === "/welcome/test") {
    const c = await deps.tg(env, "getChat", { chat_id: session.u }).catch(() => null);
    const r = await deliver(env, deps.tg, String(session.u), cfg, [{ id: session.u, name: c?.result?.first_name || "Болд" }], image);
    if (!r?.ok) throw new UserError(/blocked|initiate|chat not found/i.test(r?.description || "") ? "Эхлээд ботын хувийн чатад /start гэж бичнэ үү." : "Telegram: " + (r?.description || "тодорхойгүй алдаа"));
    return { ok: true };
  }
  if (path === "/welcome") {
    await db.ensureSchema(env);
    if (cfg.photo && image) {
      await db.setMeta(env, "welcome_img", image);
      await db.setMeta(env, "welcome_file", ""); // шинэ зургийг дараагийн удаа дахин илгээнэ
    }
    await db.setMeta(env, "welcome", JSON.stringify(cfg));
    return { ok: true };
  }
  throw new UserError("Олдсонгүй");
}
