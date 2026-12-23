/**
 * Самбараас группт зар илгээх (зөвхөн үндсэн админ).
 *
 * Зурагт картыг хөтөч дээр зурж, бэлэн зургийг илгээдэг тул Worker зураг боловсруулахгүй.
 * Бичвэрийн тэмдэглэгээ: **тод**, мөрийн эхэнд "> " бол ишлэл.
 */
import * as db from "./db.js";

export const TEXT_MAX = 4096; // Telegram-ийн бичвэрийн хязгаар
export const CAPTION_MAX = 1024; // зурагтай мессежийн бичвэрийн хязгаар
const PHOTO_MAX = 9_000_000;
const BUTTONS_MAX = 4;
const STYLES = ["success", "primary", "danger"];
const QUOTE_OPEN = 4; // үүнээс олон мөртэй ишлэлийг хураана

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function blocks(body) {
  const out = [];
  for (const line of String(body).split("\n")) {
    const quote = /^>\s?/.test(line);
    const text = quote ? line.replace(/^>\s?/, "") : line;
    const last = out.at(-1);
    if (last && last.quote === quote) last.lines.push(text);
    else out.push({ quote, lines: [text] });
  }
  return out;
}

/** Telegram-ийн HTML */
export function toHtml(title, body) {
  const bold = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
  const main = blocks(body)
    .map((b) => {
      const t = b.lines.map(bold).join("\n");
      if (!b.quote || !t.trim()) return t;
      return `<blockquote${b.lines.length > QUOTE_OPEN ? " expandable" : ""}>${t}</blockquote>`;
    })
    .join("\n");
  return [title ? `<b>${esc(title)}</b>` : "", body ? main : ""].filter(Boolean).join("\n\n");
}

/** Тэмдэглэгээгүй энгийн текст (урт тоолох, санд хадгалахад) */
export function toPlain(title, body) {
  const main = blocks(body).map((b) => b.lines.join("\n")).join("\n").replace(/\*\*(.+?)\*\*/g, "$1");
  return [title, main].filter(Boolean).join("\n\n");
}

const noEmoji = (s) => s.replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\uFE0F\u200D]/gu, "").replace(/[ \t]{2,}/g, " ").trim();

/** Ботын мэдээллийн санд орох хэлбэр */
function kbText(p) {
  const title = noEmoji(p.title).replace(/:/g, " -");
  const body = toPlain("", p.body);
  const links = p.buttons.filter((b) => !/^https:\/\/t\.me\//i.test(b.url)).map((b) => `${noEmoji(b.text)}: ${b.url}`);
  return [(title ? title + ": " : "") + body, ...links].join("\n").trim();
}

function clean(b, hasPhoto) {
  const title = String(b.title || "").replace(/\s+/g, " ").trim();
  const body = String(b.body || "").replace(/\r\n?/g, "\n").trim();
  if (!title && !body) throw new UserError("Гарчиг эсвэл бичвэрээ оруулна уу.");
  const n = toPlain(title, body).length;
  const max = hasPhoto ? CAPTION_MAX : TEXT_MAX;
  if (n > max) throw new UserError(`Бичвэр ${n} тэмдэгт байна. ${hasPhoto ? "Зурагтай" : "Зураггүй"} зар ${max} тэмдэгтээс хэтрэхгүй.`);
  const buttons = (Array.isArray(b.buttons) ? b.buttons : [])
    .map((x) => ({ text: String(x?.text || "").trim().slice(0, 60), url: String(x?.url || "").trim(), style: STYLES.includes(x?.style) ? x.style : "" }))
    .filter((x) => x.text || x.url)
    .slice(0, BUTTONS_MAX);
  for (const x of buttons) {
    if (!x.text) throw new UserError("Товчны нэрийг бичнэ үү.");
    if (!/^https?:\/\//i.test(x.url)) x.url = "https://" + x.url;
    let host = "";
    try {
      host = new URL(x.url).hostname;
    } catch {
      /* доор алдаа өгнө */
    }
    if (!host.includes(".")) throw new UserError(`«${x.text}» товчны холбоос буруу байна.`);
  }
  return { title, body, buttons };
}

export class UserError extends Error {}

const keyboard = (buttons) => ({
  inline_keyboard: buttons.map((b) => [{ text: b.text, url: b.url, ...(b.style ? { style: b.style } : {}) }]),
});

async function tgForm(env, method, fields, photo) {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) if (v !== undefined) f.append(k, typeof v === "object" ? JSON.stringify(v) : String(v));
  f.append("photo", photo, "zar.jpg");
  const r = await fetch(`https://api.telegram.org/bot${String(env.BOT_TOKEN || "").trim()}/${method}`, { method: "POST", body: f });
  return r.json().catch(() => ({ ok: false, description: `HTTP ${r.status}` }));
}

/** Telegram-ийн алдааг ойлгомжтой болгоно */
function explain(d) {
  const s = String(d?.description || "");
  if (/kicked|not a member|chat not found/i.test(s)) return "Бот энэ группт байхгүй байна.";
  if (/not enough rights to send|have no rights to send|CHAT_WRITE_FORBIDDEN/i.test(s)) return "Ботод энэ группт бичих эрх алга.";
  if (/not enough rights.*photo|send photos/i.test(s)) return "Ботод энэ группт зураг илгээх эрх алга.";
  if (/bot was blocked|initiate conversation/i.test(s)) return "Эхлээд ботын хувийн чатад /start гэж бичнэ үү.";
  if (/can't be deleted/i.test(s)) return "Telegram энэ мессежийг устгахыг зөвшөөрсөнгүй (48 цаг өнгөрсөн байж магадгүй). Группээс гараар устгана уу.";
  if (/can't be edited/i.test(s)) return "Telegram энэ мессежийг засахыг зөвшөөрсөнгүй.";
  return "Telegram: " + (s || "тодорхойгүй алдаа");
}

async function deliver(env, deps, chatId, p, photo, silent) {
  const html = toHtml(p.title, p.body);
  const base = { chat_id: chatId, parse_mode: "HTML", disable_notification: silent || undefined, reply_markup: p.buttons.length ? keyboard(p.buttons) : undefined };
  const go = (chat) =>
    photo
      ? tgForm(env, "sendPhoto", { ...base, chat_id: chat, caption: html }, photo)
      : deps.tg(env, "sendMessage", { ...base, chat_id: chat, text: html, link_preview_options: { is_disabled: true } });
  let r = await go(chatId);
  const moved = r?.parameters?.migrate_to_chat_id; // групп супергрупп болсон бол
  if (!r?.ok && moved) {
    chatId = String(moved);
    r = await go(chatId);
  }
  return { r, chatId };
}

// ---------------- Групп ----------------
const seen = new Map();

/** Бот байгаа группийг тэмдэглэнэ (зар илгээх жагсаалтад гарна) */
export async function rememberGroup(env, chat) {
  if (!db.hasDb(env) || !["group", "supergroup"].includes(chat?.type)) return;
  const id = String(chat.id);
  const title = String(chat.title || "");
  if (seen.get(id) === title) return;
  seen.set(id, title);
  await db.saveGroup(env, { id, title });
}

async function targets(env, deps) {
  const me = await deps.getMe(env);
  const ids = (await db.knownGroups(env)).slice(0, 12);
  const list = await Promise.all(
    ids.map(async (id) => {
      const [c, m] = await Promise.all([
        deps.tg(env, "getChat", { chat_id: id }).catch(() => null),
        deps.tg(env, "getChatMember", { chat_id: id, user_id: me.id }).catch(() => null),
      ]);
      const st = m?.result?.status;
      if (!c?.ok || !m?.ok || st === "left" || st === "kicked" || c.result?.type === "private") return null;
      return { id, title: c.result.title || id, username: c.result.username || "", canPin: st === "creator" || Boolean(m.result.can_pin_messages) };
    }),
  );
  return { bot: me.username, targets: list.filter(Boolean) };
}

const linkOf = (p) =>
  !p.message_id ? null : p.username ? `https://t.me/${p.username}/${p.message_id}` : /^-100/.test(p.chat_id) ? `https://t.me/c/${p.chat_id.slice(4)}/${p.message_id}` : null;

const view = (p) => ({ ...p, buttons: JSON.parse(p.buttons || "[]"), has_photo: Boolean(p.has_photo), pinned: Boolean(p.pinned), link: linkOf(p), nonce: undefined });

// ---------------- API ----------------
export async function postsApi(request, env, deps, session, path) {
  if (!session.owner) throw new UserError("Группт зар илгээх эрх зөвхөн үндсэн админд бий.");
  const method = request.method;
  const id = +(path.match(/^\/posts\/(\d+)$/)?.[1] || 0);

  if (path === "/posts" && method === "GET") return { posts: (await db.listPosts(env)).map(view) };
  if (path === "/posts/targets" && method === "GET") return targets(env, deps);

  if (path === "/posts" && method === "POST") {
    const form = await request.formData();
    const b = JSON.parse(String(form.get("data") || "{}"));
    const f = form.get("photo");
    const photo = f && typeof f === "object" && f.size ? f : null;
    if (photo && photo.size > PHOTO_MAX) throw new UserError("Зураг хэт том байна.");
    if (photo && !/^image\/(jpeg|png|webp)$/.test(photo.type)) throw new UserError("Зураг JPG, PNG эсвэл WEBP байх ёстой.");
    const p = clean(b, Boolean(photo));

    if (b.test) {
      const { r } = await deliver(env, deps, String(session.u), p, photo, false);
      if (!r?.ok) throw new UserError(explain(r));
      return { ok: true, test: true };
    }

    const known = await db.knownGroups(env);
    const chat = String(b.chat || "");
    if (!known.includes(chat)) throw new UserError("Группээ сонгоно уу.");
    const nonce = String(b.nonce || "").slice(0, 40);
    if (!nonce) throw new UserError("Хуудсаа шинэчлээд дахин оролдоно уу.");
    const row = await db.addPost(env, { ...p, chat_id: chat, chat_title: String(b.chatTitle || "").slice(0, 120), username: String(b.username || "").slice(0, 60), has_photo: photo ? 1 : 0, by_id: String(session.u), nonce });
    if (!row) throw new UserError("Энэ зарыг аль хэдийн илгээсэн байна.");

    let sent;
    try {
      sent = await deliver(env, deps, chat, p, photo, Boolean(b.silent));
    } catch (e) {
      // Хариу ирээгүй тул хүрсэн эсэх нь тодорхойгүй: дахин илгээхээс өмнө группээ шалгана
      await db.updatePost(env, row.id, { status: "unknown" });
      throw new UserError("Telegram-аас хариу ирсэнгүй. Дахин илгээхээсээ өмнө группээ шалгана уу.");
    }
    if (!sent.r?.ok) {
      await db.removePost(env, row.id);
      throw new UserError(explain(sent.r));
    }
    const patch = { status: "sent", message_id: sent.r.result?.message_id || null, chat_id: sent.chatId };
    const warnings = [];
    if (b.pin) {
      const pin = await deps.tg(env, "pinChatMessage", { chat_id: sent.chatId, message_id: patch.message_id, disable_notification: true }).catch(() => null);
      if (pin?.ok) patch.pinned = 1;
      else warnings.push("Дээд талд тогтоож чадсангүй: ботод мессеж тогтоох эрх алга.");
    }
    if (b.kb) {
      const res = await db.insertEntries(env, [{ text: kbText(p), expires: b.expires }], { source: "post" }).catch(() => null);
      if (res?.ids?.[0]) patch.entry_id = res.ids[0];
      else warnings.push("Мэдээллийн санд нэмж чадсангүй.");
    }
    await db.updatePost(env, row.id, patch);
    return { ok: true, id: row.id, warnings };
  }

  if (id) {
    const post = await db.getPost(env, id);
    if (!post || post.status !== "sent") throw new UserError("Зар олдсонгүй.");
    const ref = { chat_id: post.chat_id, message_id: post.message_id };

    if (method === "PUT") {
      const p = clean(await request.json(), Boolean(post.has_photo));
      const html = toHtml(p.title, p.body);
      const extra = { parse_mode: "HTML", reply_markup: keyboard(p.buttons) };
      const r = post.has_photo
        ? await deps.tg(env, "editMessageCaption", { ...ref, caption: html, ...extra })
        : await deps.tg(env, "editMessageText", { ...ref, text: html, link_preview_options: { is_disabled: true }, ...extra });
      if (!r?.ok && !/not modified/i.test(r?.description || "")) throw new UserError(explain(r));
      await db.updatePost(env, id, { title: p.title, body: p.body, buttons: JSON.stringify(p.buttons), edited_at: db.nowUB() });
      if (post.entry_id) await db.updateEntry(env, post.entry_id, { text: kbText(p) });
      return { ok: true };
    }

    if (method === "DELETE") {
      const r = await deps.tg(env, "deleteMessage", ref);
      if (!r?.ok && !/message to delete not found/i.test(r?.description || "")) throw new UserError(explain(r));
      await db.updatePost(env, id, { status: "deleted" });
      if (post.entry_id) await db.updateEntry(env, post.entry_id, { active: false });
      return { ok: true };
    }
  }
  throw new UserError("Олдсонгүй");
}
