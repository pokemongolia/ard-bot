/**
 * Facebook хуудасны чат (Messenger).
 *
 * Хуудас руу бичсэн хүнд Telegram-тай ижил мэдээллийн сангаас хариулна.
 * - Туршилтын горим (анхдагч): зөвхөн /facebook командаар авсан кодыг хуудасны чатад бичсэн хүнд хариулна.
 *   Бусдын мессежийг хадгалахгүй, зөвхөн ирсэн тоог нь тоолно. Үндсэн админ /facebook on гэвэл бүгдэд хариулна.
 * - Мэдэхгүй бол админд Telegram-аар мэдэгдэнэ. Админ хуудаснаасаа өөрөө бичвэл бот тэр хүнд 6 цаг дуугарахгүй.
 * - AI-г аль болох хэмнэнэ: мэндчилгээ, ханш, мерчант, зурагтай заавар AI-гүй.
 *
 * Cloudflare Secrets: FB_PAGE_TOKEN, FB_APP_SECRET, FB_VERIFY_TOKEN (дурын үг, Facebook дээр ижлийг бичнэ).
 */
import * as db from "./db.js";
import { matchGuide, takeGuide, guidePlain } from "./guides.js";
import { resolve as findMerchants, cardButtons, cardPlain, listText, merchantBlock } from "./merchants.js";

const GRAPH = "https://graph.facebook.com/v25.0";
const MARK = "ard-bot"; // ботын өөрийн илгээсэн мессежийг админыхаас ялгах тэмдэг
const INBOX = "https://business.facebook.com/latest/inbox";
const MAX_TEXT = 1900; // Messenger: 2000
const MAX_TEMPLATE = 640; // товчтой мессежийн бичвэр
const MAX_QUESTION = 600;
const HUMAN_MS = 6 * 3600_000; // админ өөрөө бичсэний дараа
const ASKED_MS = 3600_000; // «Админтай холбох» дарсны дараа
const ALERT_MS = 10 * 60_000; // нэг хүний тухай админд мэдэгдэх хамгийн бага зай
const MEMORY_MS = 30 * 60_000;
const AI_PER_DAY = 20; // нэг хүнд өдөрт AI-аар хариулах тоо (үнэгүй эрхийг нэг хүн дуусгахгүй)

const HELLO = "Сайн байна уу 👋 Би автомат туслах бот. Асуултаа бичээрэй.";
const CHOICES = [
  ["ArdPay гэж юу вэ?", "ASK"],
  ["Ардкойны ханш", "ASK"],
  ["Админтай холбох", "ADMIN"],
];
const GREET = /^(сайн( байна)?( уу+)?|сайн уу|сайн байцгаана уу|мэнд( хүргэе)?|юу байна|hi|hello|hey|sain( ?bai?na)?( ?uu+)?|sn bnu+|snu+|эхлэх|get started)$/iu;
const THANKS = /^((маш )?(их )?баярлалаа|гялайлаа|bayrlalaa|bayarlalaa|thanks?( you)?|thank you)$/iu;
const SMALL = /^(за+|ок|окей|ok(ay)?|za+|тийм|үгүй|ойлголоо|oilgoloo|аан|аа)$/iu;
const WAKE = /^(бот|bot)$/iu;

const cut = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);
const val = (env, k) => String(env[k] || "").trim();
export const configured = (env) => ["FB_PAGE_TOKEN", "FB_APP_SECRET", "FB_VERIFY_TOKEN"].every((k) => val(env, k));
/** Утас, данс, регистрийн дугаарыг хадгалахгүй, AI руу ч явуулахгүй */
export const mask = (s) => s.replace(/\d(?:[ -]?\d){7,}/g, "[дугаар]");

// ---------------- Өгөгдөл ----------------
let ready = false;
async function schema(env) {
  if (ready) return;
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS fb_users (
      psid TEXT PRIMARY KEY, tester INTEGER NOT NULL DEFAULT 0, hello INTEGER NOT NULL DEFAULT 0,
      quiet_until INTEGER NOT NULL DEFAULT 0, alerted INTEGER NOT NULL DEFAULT 0,
      ai_day TEXT NOT NULL DEFAULT '', ai_n INTEGER NOT NULL DEFAULT 0, seen INTEGER NOT NULL DEFAULT 0)`),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS fb_seen (mid TEXT PRIMARY KEY, ts INTEGER NOT NULL)"),
  ]);
  ready = true;
}
const getUser = (env, id) => env.DB.prepare("SELECT * FROM fb_users WHERE psid = ?").bind(id).first();
async function setUser(env, id, patch) {
  const k = Object.keys(patch);
  await env.DB.prepare(`INSERT INTO fb_users (psid, ${k.join(", ")}) VALUES (?${", ?".repeat(k.length)}) ON CONFLICT(psid) DO UPDATE SET ${k.map((x) => `${x} = excluded.${x}`).join(", ")}`)
    .bind(id, ...k.map((x) => patch[x]))
    .run();
}
/** Facebook нэг мессежийг давтан илгээж болдог */
async function firstTime(env, mid) {
  if (!mid) return true;
  const r = await env.DB.prepare("INSERT OR IGNORE INTO fb_seen (mid, ts) VALUES (?, ?)").bind(mid, Date.now()).run();
  return r.meta.changes > 0;
}
export async function prune(env) {
  await schema(env);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM fb_seen WHERE ts < ?").bind(Date.now() - 2 * 86400_000),
    env.DB.prepare("DELETE FROM fb_users WHERE tester = 0 AND seen < ?").bind(Date.now() - 90 * 86400_000),
  ]);
}

// ---------------- Гарын үсэг ----------------
const hmacKey = (secret, use) => crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [use]);
async function signed(env, request, body) {
  const hex = (request.headers.get("X-Hub-Signature-256") || "").match(/^sha256=([0-9a-f]{64})$/i)?.[1];
  if (!hex || !val(env, "FB_APP_SECRET")) return false;
  return crypto.subtle.verify("HMAC", await hmacKey(val(env, "FB_APP_SECRET"), "verify"), Uint8Array.from(hex.match(/../g), (x) => parseInt(x, 16)), body);
}
async function imageKey(env, name) {
  const s = await crypto.subtle.sign("HMAC", await hmacKey(val(env, "FB_APP_SECRET"), "sign"), new TextEncoder().encode("img:" + name));
  return [...new Uint8Array(s)].slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join("");
}

// ---------------- Хаягууд ----------------
/** /facebook (webhook) ба /facebook/img/... (Facebook зургийг эндээс татна) */
export async function handleFacebook(request, env, ctx, deps) {
  const url = new URL(request.url);
  // Хаягаа баталгаажуулахад бусад түлхүүр хараахан байхгүй байж болно
  if (request.method === "GET" && url.pathname === "/facebook") {
    const p = url.searchParams;
    const ok = val(env, "FB_VERIFY_TOKEN") && p.get("hub.mode") === "subscribe" && p.get("hub.verify_token") === val(env, "FB_VERIFY_TOKEN");
    return ok ? new Response(p.get("hub.challenge") || "", { headers: { "content-type": "text/plain" } }) : new Response("forbidden", { status: 403 });
  }
  if (!configured(env) || !db.hasDb(env)) return new Response("not configured", { status: 404 });
  if (url.pathname.startsWith("/facebook/img/")) return image(url, env);
  if (request.method !== "POST") return new Response("method not allowed", { status: 405 });
  const body = await request.arrayBuffer();
  if (!(await signed(env, request, body))) return new Response("forbidden", { status: 403 });
  let data = null;
  try {
    data = JSON.parse(new TextDecoder().decode(body));
  } catch {
    /* доор шалгана */
  }
  if (data?.object === "page") {
    const events = (data.entry || []).flatMap((e) => e.messaging || []);
    ctx.waitUntil(
      (async () => {
        await deps.ensureReady(env);
        await schema(env);
        for (const ev of events) {
          await handleEvent(ev, env, { ...deps, origin: url.origin }).catch((e) => {
            console.error("facebook:", e?.stack || e);
            deps.note(`Facebook АЛДАА: ${cut(String(e?.message || e), 200)}`);
          });
        }
      })().catch((e) => console.error("facebook:", e?.stack || e)),
    );
  }
  return new Response("EVENT_RECEIVED");
}

async function image(url, env) {
  const m = url.pathname.match(/^\/facebook\/img\/((m|g)-(\d+)(?:-(\d+))?)-([0-9a-f]{24})\.jpg$/);
  if (!m || m[5] !== (await imageKey(env, m[1]))) return new Response("not found", { status: 404 });
  const jpg = m[2] === "m" ? await db.getMerchantPhoto(env, +m[3]) : (await db.guidePhotos(env, +m[3], true)).find((p) => p.n === +m[4])?.jpg;
  if (!jpg) return new Response("not found", { status: 404 });
  const bytes = Uint8Array.fromBase64 ? Uint8Array.fromBase64(jpg) : Uint8Array.from(atob(jpg), (c) => c.charCodeAt(0));
  return new Response(bytes, { headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=3600" } });
}
const imageUrl = async (env, origin, name) => `${origin}/facebook/img/${name}-${await imageKey(env, name)}.jpg`;

// ---------------- Facebook руу илгээх ----------------
let lastAlert = 0;
async function graph(env, path, body, deps) {
  const r = await fetch(`${GRAPH}/${path}`, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${val(env, "FB_PAGE_TOKEN")}`, ...(body ? { "content-type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const d = await r.json().catch(() => ({}));
  if (r.ok && !d.error) return { ok: true, ...d };
  const error = cut(d.error?.message || `HTTP ${r.status}`, 300);
  console.error("facebook", path.split("?")[0], error);
  deps?.note(`Facebook алдаа: ${error}`);
  if (deps && body?.message && Date.now() - lastAlert > 30 * 60_000) {
    lastAlert = Date.now();
    await tell(env, deps, `⚠️ Facebook чатад илгээж чадсангүй:\n${error}`);
  }
  return { ok: false, error };
}
const post = (env, deps, psid, message) =>
  graph(env, "me/messages", { recipient: { id: psid }, messaging_type: "RESPONSE", message: { ...message, metadata: MARK } }, deps);
const typing = (env, psid) => graph(env, "me/messages", { recipient: { id: psid }, sender_action: "typing_on" });
const say = (env, deps, psid, text, choices = false) =>
  post(env, deps, psid, {
    text: cut(text, MAX_TEXT),
    ...(choices ? { quick_replies: CHOICES.map(([title, payload]) => ({ content_type: "text", title, payload })) } : {}),
  });
const picture = (env, deps, psid, url) => post(env, deps, psid, { attachment: { type: "image", payload: { url } } });

async function tell(env, deps, text) {
  const admin = deps.adminIds(env)[0];
  if (admin) await deps.tg(env, "sendMessage", { chat_id: admin, text, link_preview_options: { is_disabled: true } }).catch(() => {});
}

/** Мерчантын товч: дээд тал нь 3, нэр нь 20 тэмдэгт */
export function buttonsOf(m) {
  const rank = (b) => (/google\.[^/]+\/maps|maps\.|goo\.gl/.test(b.url) ? 0 : /facebook|fb\./.test(b.url) ? 1 : 2);
  return cardButtons(m)
    .flat()
    .filter((b) => /^https?:/.test(b.url || ""))
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, 3)
    .map((b) => ({ type: "web_url", url: b.url, title: cut(b.text.replace("Google Maps-аас хайх", "Газрын зураг"), 20) }));
}

async function sendMerchant(env, deps, psid, m, reply = "") {
  const url = m.has_photo ? await imageUrl(env, deps.origin, `m-${m.id}`) : m.photo_url;
  if (url) await picture(env, deps, psid, url);
  const text = reply ? `${m.name}\n\n${reply}` : cardPlain({ ...m, facebook: "", instagram: "", website: "" });
  const buttons = buttonsOf(m);
  if (!buttons.length) return say(env, deps, psid, text);
  if (text.length > MAX_TEMPLATE) await say(env, deps, psid, text);
  const r = await post(env, deps, psid, { attachment: { type: "template", payload: { template_type: "button", text: text.length > MAX_TEMPLATE ? m.name : text, buttons } } });
  return r.ok || text.length > MAX_TEMPLATE ? r : say(env, deps, psid, text);
}

async function sendGuide(env, deps, psid, g, reply = "") {
  await say(env, deps, psid, reply || guidePlain(g));
  for (const [i, s] of g.steps.entries()) if (s.photo) await picture(env, deps, psid, await imageUrl(env, deps.origin, `g-${g.id}-${i}`));
}

// ---------------- Мессеж ----------------
const isOpen = async (env) => (await db.getMeta(env, "fb_open")) === "1";

async function handleEvent(ev, env, deps) {
  const msg = ev.message;
  // Хуудаснаас явсан мессеж: ботынх биш бол админ өөрөө бичсэн гэсэн үг
  if (msg?.is_echo) {
    if (msg.metadata === MARK || !ev.recipient?.id) return;
    if ((await isOpen(env)) || (await getUser(env, ev.recipient.id))?.tester) await setUser(env, ev.recipient.id, { quiet_until: Date.now() + HUMAN_MS, seen: Date.now() });
    return;
  }
  const psid = ev.sender?.id;
  if (!psid || (!msg && !ev.postback)) return; // уншсан, хүргэсэн гэх мэт мэдэгдэл
  if (!(await firstTime(env, msg?.mid || ev.postback?.mid))) return;

  const text = String(msg?.text || ev.postback?.title || "").trim();
  let user = await getUser(env, psid);
  const code = text.match(/^\d{6}$/)?.[0];
  if (code && !user?.tester) {
    const want = JSON.parse((await db.getMeta(env, "fb_code")) || "null");
    if (want && want.until > Date.now() && want.code === code) {
      await db.setMeta(env, "fb_code", "null");
      await setUser(env, psid, { tester: 1, hello: 1, quiet_until: 0, seen: Date.now() });
      await tell(env, deps, "✅ Facebook чат холбогдлоо. Бот одоо танд хуудасны чатад хариулна.");
      return say(env, deps, psid, `✅ Холбогдлоо.\n\n${HELLO}`, true);
    }
  }
  if (!user?.tester && !(await isOpen(env))) {
    await env.DB.prepare("INSERT INTO meta (k, v) VALUES ('fb_others', '1') ON CONFLICT(k) DO UPDATE SET v = CAST(CAST(v AS INTEGER) + 1 AS TEXT)").run();
    return deps.note("Facebook: туршилтын горим, өөр хүний мессежийг алгаслаа");
  }

  const now = Date.now();
  const first = !user?.hello;
  await setUser(env, psid, { hello: 1, seen: now });
  user = { quiet_until: 0, alerted: 0, ai_day: "", ai_n: 0, ...user, psid };
  deps.note("Facebook: мессеж ирлээ");

  const plain = text.replace(/^[?？]+\s*/, "").trim();
  const bare = plain.replace(/[^\p{L}\p{N}\s]+/gu, "").replace(/\s+/g, " ").trim();
  if (WAKE.test(bare)) {
    await setUser(env, psid, { quiet_until: 0 });
    return say(env, deps, psid, HELLO, true);
  }
  if (user.quiet_until > now) return;
  if ((msg?.quick_reply?.payload || ev.postback?.payload) === "ADMIN" || /^админ(тай)?( холбо\S*)?$/iu.test(bare)) {
    await setUser(env, psid, { quiet_until: now + ASKED_MS });
    await alertAdmin(env, deps, user, "🙋 Facebook чатад нэг хүн админтай ярихыг хүслээ.", true);
    return say(env, deps, psid, "Админд дамжууллаа, удахгүй хариулна 🙏 Асуух зүйлээ эндээ бичээд үлдээгээрэй.\n\nБоттой үргэлжлүүлэх бол «бот» гэж бичээрэй.");
  }
  if (!plain) {
    const sticker = msg?.sticker_id || msg?.attachments?.every((a) => a.type === "sticker" || a.payload?.sticker_id);
    if (sticker && !first) return;
    return say(env, deps, psid, sticker || !msg?.attachments ? HELLO : "Би зөвхөн бичсэн асуултыг ойлгодог. Асуултаа бичээрэй, эсвэл «Админтай холбох» дарна уу.", true);
  }
  if (GREET.test(bare)) return say(env, deps, psid, HELLO, true);
  if (THANKS.test(bare)) return say(env, deps, psid, "Зүгээр ээ 🙂");
  if (!bare || SMALL.test(bare)) return first ? say(env, deps, psid, HELLO, true) : undefined;
  if (first) await say(env, deps, psid, "Сайн байна уу 👋 Би автомат туслах бот.");
  return answer(env, deps, user, cut(mask(plain), MAX_QUESTION));
}

async function alertAdmin(env, deps, user, text, always = false) {
  if (!always && Date.now() - user.alerted < ALERT_MS) return;
  await setUser(env, user.psid, { alerted: Date.now() });
  await tell(env, deps, `${text}\n\nХариулах: ${INBOX}`);
}

async function answer(env, deps, user, question) {
  const { psid } = user;
  const who = `Facebook ${psid.slice(-4)}`;
  const log = (status, a = null) => db.logQuestion(env, { q: cut(question, 300), who, chat: "facebook", status, a: a && cut(a, 900) }).catch((e) => console.warn("log:", e));
  const done = async (a, q = question) => {
    await log("answered", a);
    await db.addTurn(env, { chat: "facebook", uid: psid, q, a: cut(a, 900) }).catch((e) => console.warn("convo:", e));
  };
  const toAdmin = async (reply, reason) => {
    await log("unanswered");
    await alertAdmin(env, deps, user, `💬 Facebook чат: ${reason}\n«${cut(question, 300)}»`);
    return say(env, deps, psid, reply);
  };
  await typing(env, psid);

  const history = await db.recentTurns(env, "facebook", psid, Date.now() - MEMORY_MS, 4).catch(() => []);
  const price = deps.isPriceQuestion(question, history) ? await deps.fetchArdPrice() : null;
  if (price && question.length < 40 && !/\d/.test(question)) {
    const a = deps.priceReply(price);
    await done(a);
    return say(env, deps, psid, a);
  }
  const direct = price ? null : await matchGuide(env, question, deps.sounds).catch(() => null);
  if (direct) {
    await done(guidePlain(direct));
    return sendGuide(env, deps, psid, direct);
  }
  const mr = price ? { hits: [], direct: false } : await findMerchants(env, question, history).catch(() => ({ hits: [], direct: false }));
  const one = mr.hits.length === 1 ? mr.hits[0] : null;
  if (mr.direct) {
    const a = one ? cardPlain(one) : listText(mr.hits);
    await done(a, one ? `${question} (${one.name})` : question);
    return one ? sendMerchant(env, deps, psid, one) : say(env, deps, psid, a);
  }

  const day = db.todayUB();
  const used = user.ai_day === day ? user.ai_n : 0;
  if (used >= AI_PER_DAY) return toAdmin("Өнөөдрийн асуултын хязгаар дүүрлээ. Админд дамжууллаа 🙏", "нэг хүн өдрийн хязгаараа дуусгалаа");
  await setUser(env, psid, { ai_day: day, ai_n: used + 1 });
  let reply;
  try {
    const kb = await deps.loadKb(env);
    const context = (price ? deps.livePriceBlock(price) + "\n\n" : "") + (mr.hits.length ? merchantBlock(mr.hits) + "\n\n" : "") + deps.selectContext(kb, question, history);
    reply = await deps.askGemini(env, context, question, "Хэрэглэгч", history);
  } catch (e) {
    console.error("facebook gemini:", e);
    deps.note(`Facebook, Gemini алдаа: ${cut(String(e?.message || e), 200)}`);
    if (price || one) {
      const a = price ? deps.priceReply(price) : cardPlain(one);
      await done(a);
      return price ? say(env, deps, psid, a) : sendMerchant(env, deps, psid, one);
    }
    return toAdmin("Уучлаарай, яг одоо хариулж чадсангүй. Админд дамжууллаа 🙏", "AI хариулж чадсангүй");
  }
  const taken = await takeGuide(env, reply, deps.sounds);
  if (/^\s*\[NOINFO\]/i.test(taken.reply)) return toAdmin("Энэ талаар надад мэдээлэл алга байна. Админд дамжууллаа, удахгүй хариулна 🙏", "мэдээлэл олдсонгүй");
  await done(taken.reply);
  if (one) return sendMerchant(env, deps, psid, one, taken.reply);
  if (taken.guide) return sendGuide(env, deps, psid, taken.guide, taken.reply);
  return say(env, deps, psid, taken.reply);
}

// ---------------- Telegram дахь /facebook команд (зөвхөн үндсэн админ) ----------------
export async function command(env, arg, origin, deps) {
  const missing = ["FB_PAGE_TOKEN", "FB_APP_SECRET", "FB_VERIFY_TOKEN"].filter((k) => !val(env, k));
  if (missing.length) return `Facebook чат холбогдоогүй байна.\n\nCloudflare-ийн Variables and Secrets хэсэгт дутуу байгаа:\n${missing.map((k) => "• " + k).join("\n")}\n\nCallback URL:\n${origin}/facebook`;
  await schema(env);
  if (arg === "on" || arg === "off") {
    await db.setMeta(env, "fb_open", arg === "on" ? "1" : "0");
    return arg === "on" ? "🟢 Бот одоо хуудас руу бичсэн бүх хүнд хариулна. Буцаах бол: /facebook off" : "🧪 Туршилтын горим. Бот зөвхөн холбогдсон хүнд хариулна.";
  }
  const page = await graph(env, "me?fields=id,name");
  if (!page.ok) return `❌ Facebook түлхүүр ажиллахгүй байна:\n${page.error}\n\nFB_PAGE_TOKEN-ийг шинээр үүсгээд солино уу.`;
  const sub = await graph(env, "me/subscribed_apps", { subscribed_fields: ["messages", "messaging_postbacks", "message_echoes"] });
  const open = await isOpen(env);
  const testers = (await env.DB.prepare("SELECT COUNT(*) AS n FROM fb_users WHERE tester = 1").first()).n;
  const others = Number((await db.getMeta(env, "fb_others")) || 0);
  const code = String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
  await db.setMeta(env, "fb_code", JSON.stringify({ code, until: Date.now() + 30 * 60_000 }));
  return [
    `✅ Хуудас: ${page.name}`,
    sub.ok ? "✅ Мессеж хүлээж авахаар холбогдлоо" : `❌ Мессеж авахаар холбож чадсангүй: ${sub.error}`,
    open ? "🟢 Бүх хүнд хариулж байна (зогсоох: /facebook off)" : `🧪 Туршилтын горим. Холбогдсон хүн: ${testers}`,
    ...(open ? [] : [`Туршилтын үед бичсэн өөр хүний мессеж: ${others}`]),
    "",
    `Өөрийгөө холбох бол хуудасныхаа чатад энэ кодыг бичнэ үү (30 минут хүчинтэй):\n${code}`,
  ].join("\n");
}
