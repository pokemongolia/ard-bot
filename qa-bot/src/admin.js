/**
 * Удирдлагын вэб хуудас: нэвтрэлт + JSON API.
 *
 * Нэвтрэх: админ ботод /admin гэж бичихэд 24 цагийн, нэг удаагийн холбоос ирнэ.
 * Холбоосоор ороход 30 хоногийн session cookie тавигдана.
 */
import * as db from "./db.js";
import { PAGE, LOGIN_PAGE } from "./admin-page.js";
import { FONTS } from "./fonts.js";
import { postsApi, UserError } from "./posts.js";
import { welcomeApi } from "./welcome.js";
import { guidesApi, matchGuide, takeGuide, guidePlain } from "./guides.js";
import { merchantsApi, resolve, cardPlain, listText, merchantBlock } from "./merchants.js";

const LINK_TTL = 24 * 3600;
const SESSION_TTL = 30 * 24 * 3600;
const COOKIE = "ard_admin";
const EXPIRING_DAYS = 10; // нүүрэнд хэдэн хоногийн дотор дуусах мэдээллийг харуулах

// ---------------- Токен ----------------
const enc = new TextEncoder();
let keyCache = { token: null, key: null };

async function hmacKey(env) {
  const token = String(env.BOT_TOKEN || "").trim();
  if (!token) throw new Error("BOT_TOKEN тохируулаагүй");
  if (keyCache.token === token) return keyCache.key;
  const raw = await crypto.subtle.digest("SHA-256", enc.encode("ard-admin:" + token));
  const key = await crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
  keyCache = { token, key };
  return key;
}

function b64url(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64url(s) {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function sign(env, payload) {
  const body = b64url(enc.encode(JSON.stringify(payload)));
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(env), enc.encode(body)));
  return `${body}.${b64url(sig)}`;
}

async function verify(env, token, kind) {
  try {
    const [body, sig] = String(token || "").split(".");
    if (!body || !sig) return null;
    const ok = await crypto.subtle.verify("HMAC", await hmacKey(env), fromB64url(sig), enc.encode(body));
    if (!ok) return null;
    const p = JSON.parse(new TextDecoder().decode(fromB64url(body)));
    if (p.k !== kind || !p.e || p.e < Date.now() / 1000) return null;
    const owners = ownerIds(env);
    p.owner = owners.includes(String(p.u));
    if (!p.owner && !(await db.listAdmins(env, true)).some((a) => a.id === String(p.u))) return null;
    const epoch = (await db.getMeta(env, "admin_epoch")) || "0";
    if (String(p.v || "0") !== epoch) return null;
    return p;
  } catch {
    return null;
  }
}

export async function makeAdminLink(env, uid, origin) {
  await db.ensureSchema(env);
  const epoch = (await db.getMeta(env, "admin_epoch")) || "0";
  const nonce = b64url(crypto.getRandomValues(new Uint8Array(9)));
  const t = await sign(env, { u: uid, k: "link", e: Math.floor(Date.now() / 1000) + LINK_TTL, n: nonce, v: epoch });
  return `${origin}/admin?t=${t}`;
}

function ownerIds(env) {
  return String(env.ADMIN_IDS || "").split(",").map((s) => s.trim()).filter(Boolean);
}

function getCookie(request, name) {
  const m = (request.headers.get("cookie") || "").match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return m ? m[1] : null;
}

// ---------------- Хариу ----------------
const json = (o, status = 200) =>
  new Response(JSON.stringify(o), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
const html = (body, extra = {}) =>
  new Response(body, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-frame-options": "DENY",
      "referrer-policy": "no-referrer",
      ...extra,
    },
  });

// ---------------- Үндсэн ----------------
export async function handleAdmin(request, env, deps) {
  const url = new URL(request.url);

  // Фонт (нэвтрэхээс өмнө ч хэрэгтэй, нууц зүйлгүй)
  const font = url.pathname.match(/^\/admin\/fonts\/([a-z]+)\.woff2$/);
  if (font) {
    if (!Object.hasOwn(FONTS, font[1])) return new Response("Not found", { status: 404 });
    return new Response(Uint8Array.from(atob(FONTS[font[1]]), (c) => c.charCodeAt(0)), {
      headers: { "content-type": "font/woff2", "cache-control": "public, max-age=31536000, immutable" },
    });
  }

  if (!db.hasDb(env)) return html(LOGIN_PAGE("⚠️ D1 өгөгдлийн сан холбогдоогүй байна."));

  // Нэг удаагийн холбоосоор нэвтрэх
  if (url.pathname === "/admin" && url.searchParams.get("t")) {
    const p = await verify(env, url.searchParams.get("t"), "link");
    if (!p) return html(LOGIN_PAGE("⛔ Холбоос хүчингүй эсвэл хугацаа нь дууссан байна. Ботод /admin гэж бичээд шинэ холбоос аваарай."));
    const usedKey = `used_link_${p.n}`;
    if (await db.getMeta(env, usedKey)) {
      return html(LOGIN_PAGE("⛔ Энэ холбоосыг аль хэдийн ашигласан байна. Ботод /admin гэж бичээд шинэ холбоос аваарай."));
    }
    await db.setMeta(env, usedKey, db.nowUB());
    const session = await sign(env, { u: p.u, k: "session", e: Math.floor(Date.now() / 1000) + SESSION_TTL, v: p.v });
    return new Response(null, {
      status: 303,
      headers: {
        location: "/admin",
        "set-cookie": `${COOKIE}=${session}; Path=/admin; Max-Age=${SESSION_TTL}; HttpOnly; Secure; SameSite=Lax`,
        "cache-control": "no-store",
      },
    });
  }

  const session = await verify(env, getCookie(request, COOKIE), "session");

  if (url.pathname === "/admin/logout") {
    return new Response(null, {
      status: 303,
      headers: { location: "/admin", "set-cookie": `${COOKIE}=; Path=/admin; Max-Age=0; HttpOnly; Secure; SameSite=Lax` },
    });
  }

  if (!url.pathname.startsWith("/admin/api/")) {
    if (!session) return html(LOGIN_PAGE());
    return html(PAGE);
  }

  if (!session) return json({ error: "Нэвтрээгүй байна. Ботод /admin гэж бичиж шинэ холбоос аваарай." }, 401);
  // CSRF хамгаалалт: өөрчлөлт хийх хүсэлтэд тусгай header шаардана
  if (request.method !== "GET" && request.headers.get("x-ard-admin") !== "1") return json({ error: "forbidden" }, 403);

  try {
    return await api(request, env, deps, url, session);
  } catch (e) {
    if (e instanceof UserError) return json({ error: e.message }, 400);
    console.error("admin api:", e?.stack || e);
    return json({ error: String(e?.message || e).slice(0, 500) }, 500);
  }
}

async function api(request, env, deps, url, session) {
  const path = url.pathname.slice("/admin/api".length);
  const method = request.method;
  const idMatch = path.match(/^\/entries\/(\d+)$/);
  const qMatch = path.match(/^\/questions\/(\d+)$/);

  if (path === "/me" && method === "GET") {
    const counts = await db.countEntries(env);
    const un = await db.unansweredGroups(env);
    const review = await db.listQuestions(env, "answered", 1000);
    return json({ admin: session.u, owner: session.owner, entries: counts, unanswered: un.length, review: review.length, sources: db.SOURCES, today: db.todayUB() });
  }

  // Нүүр: анхаарах зүйлс + өнөөдрийн асуултууд
  if (path === "/overview" && method === "GET") {
    const un = await db.unansweredGroups(env);
    const review = await db.listQuestions(env, "answered", 1000);
    return json({
      today: db.todayUB(),
      expiring: await db.expiringEntries(env, EXPIRING_DAYS),
      expiringDays: EXPIRING_DAYS,
      unanswered: { n: un.length, top: un.slice(0, 5) },
      review: { n: review.length, last: review.slice(0, 3).map((q) => ({ id: q.id, q: q.q, a: q.a, at: q.at })) },
      totals: await db.homeTotals(env),
      days: await db.questionStats(env, 60), // 30 хоногийг өмнөх 30-тай харьцуулахад 60 хэрэгтэй
    });
  }

  // Ботын бодит байдал (Telegram, суваг, нөөц хуулбар, токен). Удаан байж болох тул тусад нь дуудна.
  if (path === "/health" && method === "GET") {
    const [checks, price, last] = await Promise.all([
      deps.healthChecks(env, url.origin),
      deps.fetchArdPrice().catch(() => null),
      db.lastActivity(env),
    ]);
    return json({ ...checks, last, price: price ? deps.priceParts(price) : null, now: db.nowUB() });
  }

  if (path === "/entries/bulk" && method === "POST") {
    const b = await request.json();
    if (!["activate", "deactivate", "expire", "delete"].includes(b.action)) return json({ error: "Буруу үйлдэл" }, 400);
    if (b.action === "expire" && b.expires && !db.normDate(b.expires)) return json({ error: "Огноо буруу байна." }, 400);
    const n = await db.bulkEntries(env, b.ids, b.action, b.expires);
    return n ? json({ ok: true, n }) : json({ error: "Мэдээлэл сонгоогүй байна." }, 400);
  }

  if (path === "/entries" && method === "GET") {
    return json({ entries: await db.allEntries(env), today: db.todayUB() });
  }

  if (path === "/entries" && method === "POST") {
    const b = await request.json();
    const items = (b.items || [])
      .map((x) => ({ text: String(x.text || "").trim(), expires: db.normDate(x.expires) }))
      .filter((x) => x.text);
    if (!items.length) return json({ error: "Хадгалах мэдээлэл алга." }, 400);
    const source = db.SOURCES[b.source] ? b.source : "manual";
    const res = await db.insertEntries(env, items, { source, url: b.url || null, replaceUrl: Boolean(b.replaceUrl && b.url) });
    const deactivated = await db.deactivateEntries(env, b.deactivate);
    return json({ ok: true, ...res, deactivated });
  }

  // Шинэ мэдээллийг сантай тулгаж давхардсан/зөрчилтэйг олно
  if (path === "/check" && method === "POST") {
    const b = await request.json();
    const items = (b.items || []).map((x) => ({ text: String(x.text || "").trim() })).filter((x) => x.text);
    const results = await deps.checkConflicts(env, items, { excludeUrl: b.url || null });
    return json({ checked: Boolean(results), results: results || items.map(() => ({ status: "new", ids: [], olds: [] })) });
  }

  // Асуулт/хариулттай холбоотой байж болох мэдээллүүд (буруу хариултын эх сурвалжийг олоход)
  if (path === "/related" && method === "GET") {
    const text = [url.searchParams.get("q") || "", url.searchParams.get("a") || ""].join("\n").slice(0, 2000);
    const c = await db.activeEntries(env);
    const rows = deps.similarEntries(c.rows || [], text, { k: 4, key: "v" + c.version, minShared: 1, minScore: 2 });
    return json({ entries: rows.map((r) => ({ id: r.id, text: r.text, created_at: r.created_at, expires_at: r.expires_at })) });
  }

  if (idMatch && method === "PUT") {
    const b = await request.json();
    const row = await db.updateEntry(env, +idMatch[1], {
      text: b.text,
      expires_at: b.expires_at,
      active: b.active,
      url: b.url,
    });
    return row ? json({ ok: true, entry: row }) : json({ error: "Олдсонгүй" }, 404);
  }

  if (idMatch && method === "DELETE") {
    const row = await db.deleteEntry(env, +idMatch[1]);
    return row ? json({ ok: true }) : json({ error: "Олдсонгүй" }, 404);
  }

  if (path === "/extract" && method === "POST") {
    return json(await extract(request, env, deps));
  }

  if (path === "/questions" && method === "GET") {
    const status = ["unanswered", "resolved", "ignored", "answered", "ok", "corrected"].includes(url.searchParams.get("status"))
      ? url.searchParams.get("status")
      : "unanswered";
    return json({ questions: await db.listQuestions(env, status, 500) });
  }

  if (qMatch && method === "POST") {
    const b = await request.json();
    const id = +qMatch[1];
    if (b.action === "answer") {
      const answer = String(b.answer || "").trim();
      if (!answer) return json({ error: "Хариултаа бичнэ үү." }, 400);
      const q = await db.setQuestionStatus(env, id, "resolved");
      if (!q) return json({ error: "Олдсонгүй" }, 404);
      await db.setQuestionsStatus(env, b.ids, "unanswered", "resolved");
      const res = await db.insertEntries(env, [{ text: `Асуулт: ${q.q.replace(/^[?？]+\s*/, "")}\nХариулт: ${answer}`, expires: b.expires }], {
        source: "answer",
      });
      return json({ ok: true, ...res });
    }
    if (b.action === "correct") {
      // Бот буруу хариулсан: зөв хариултыг санд нэмж, буруу эх мэдээллийг идэвхгүй болгоно
      const answer = String(b.answer || "").trim();
      if (!answer) return json({ error: "Зөв хариултаа бичнэ үү." }, 400);
      const q = await db.setQuestionStatus(env, id, "corrected");
      if (!q) return json({ error: "Олдсонгүй" }, 404);
      const res = await db.insertEntries(env, [{ text: `Асуулт: ${q.q.replace(/^[?？]+\s*/, "")}\nХариулт: ${answer}`, expires: b.expires }], {
        source: "answer",
      });
      const deactivated = await db.deactivateEntries(env, b.deactivate);
      return json({ ok: true, ...res, deactivated });
    }
    if (b.action === "ok") {
      const q = await db.setQuestionStatus(env, id, "ok");
      return q ? json({ ok: true }) : json({ error: "Олдсонгүй" }, 404);
    }
    if (b.action === "ignore") {
      const q = await db.setQuestionStatus(env, id, "ignored");
      if (q) await db.setQuestionsStatus(env, b.ids, "unanswered", "ignored");
      return q ? json({ ok: true }) : json({ error: "Олдсонгүй" }, 404);
    }
    return json({ error: "Буруу үйлдэл" }, 400);
  }

  if (path === "/questions/review-all" && method === "POST") {
    return json({ ok: true, n: await db.markAllAnsweredOk(env) });
  }

  if (path === "/stats" && method === "GET") {
    const counts = await db.countEntries(env);
    const rows = await db.allEntries(env);
    const bySource = {};
    for (const r of rows) bySource[r.source] = (bySource[r.source] || 0) + 1;
    const today = db.todayUB();
    const expired = rows.filter((r) => r.active && r.expires_at && r.expires_at < today).length;
    const inactive = rows.filter((r) => !r.active).length;
    const range = [7, 14, 30].includes(+url.searchParams.get("days")) ? +url.searchParams.get("days") : 14;
    return json({ counts, bySource, expired, inactive, range, days: await db.questionStats(env, range), top: await db.topQuestions(env, range, 10) });
  }

  if (path === "/ask" && method === "POST") {
    const b = await request.json();
    const q = String(b.q || "").trim().slice(0, 600);
    if (!q) return json({ error: "Асуултаа бичнэ үү." }, 400);
    const kb = await deps.loadKb(env);
    if (!kb.entries.length) return json({ answer: "Мэдээллийн сан хоосон байна.", used: 0, total: 0 });
    const direct = deps.isPriceQuestion(q) ? null : await matchGuide(env, q, deps.sounds);
    if (direct) return json({ answer: guidePlain(direct), guide: direct.title, noinfo: false, used: 1, total: kb.entries.length });
    const mr = deps.isPriceQuestion(q) ? { hits: [], direct: false } : await resolve(env, q);
    const card = mr.hits.length === 1 ? { id: mr.hits[0].id, name: mr.hits[0].name } : null;
    if (mr.direct) return json({ answer: card ? cardPlain(mr.hits[0]) : listText(mr.hits), card, noinfo: false, used: mr.hits.length, total: kb.entries.length });
    const price = deps.isPriceQuestion(q) ? await deps.fetchArdPrice() : null;
    const ctx = (price ? deps.livePriceBlock(price) + "\n\n" : "") + (mr.hits.length ? merchantBlock(mr.hits) + "\n\n" : "") + deps.selectContext(kb, q);
    const used = (ctx.match(/\n---\n/g) || []).length;
    let answer = await deps.askGemini(env, ctx, q, "Админ (туршилт)");
    const tagged = await takeGuide(env, answer, deps.sounds);
    answer = tagged.reply;
    const noinfo = /^\s*\[NOINFO\]/i.test(answer);
    answer = answer.replace(/^\s*\[NOINFO\]\s*/i, "");
    return json({ answer, card, guide: noinfo || card ? undefined : tagged.guide?.title, noinfo, used, total: kb.entries.length });
  }

  if (path === "/guides" || path.startsWith("/guides/")) {
    const r = await guidesApi(request, env, deps, session, path);
    return r instanceof Response ? r : json(r);
  }
  if (path === "/merchants" || path.startsWith("/merchants/")) {
    const r = await merchantsApi(request, env, deps, session, path);
    return r instanceof Response ? r : json(r);
  }

  // Угтах мессеж, группт зар илгээх (зөвхөн үндсэн админ)
  if (path === "/welcome" || path === "/welcome/test") return json(await welcomeApi(request, env, deps, session, path));
  if (path === "/posts" || path.startsWith("/posts/")) return json(await postsApi(request, env, deps, session, path));

  if (path === "/report" && method === "POST") {
    const sent = await deps.sendDailyReport(env, false, String(session.u));
    return json({ ok: true, sent });
  }

  // ---------- Админууд ----------
  const adminMatch = path.match(/^\/admins\/(\d+)$/);
  if (path === "/admins" && method === "GET") {
    const owners = await Promise.all(ownerIds(env).map(async (id) => ({ id, name: await tgName(deps, env, id) })));
    return json({ owners, admins: await db.listAdmins(env, true), me: String(session.u), canManage: session.owner });
  }

  if (path === "/admins" && method === "POST") {
    if (!session.owner) return json({ error: "Зөвхөн үндсэн админ шинэ админ нэмж чадна." }, 403);
    const b = await request.json();
    const id = String(b.id || "").replace(/\s+/g, "");
    if (!/^\d{5,15}$/.test(id)) return json({ error: "Telegram ID зөвхөн тооноос бүрдэнэ (жишээ нь 123456789)." }, 400);
    if (ownerIds(env).includes(id)) return json({ error: "Энэ хүн аль хэдийн үндсэн админ байна." }, 400);
    const list = await db.listAdmins(env, true);
    if (list.some((a) => a.id === id)) return json({ error: "Энэ хүн аль хэдийн админ байна." }, 400);
    const tgNameFound = await tgName(deps, env, id);
    const name = String(b.name || "").trim().slice(0, 60) || tgNameFound || "";
    const admin = { id, name, added_at: db.nowUB(), added_by: String(session.u) };
    await db.saveAdmins(env, [...list, admin]);
    const sent = await deps.tg(env, "sendMessage", {
      chat_id: id,
      text:
        "👑 Таныг «Ард туслах» ботын админаар нэмлээ.\n\n" +
        "• Энэ чатад текст, зураг, PDF, Excel, Word эсвэл холбоос илгээвэл бот уншаад мэдээллийн санд нэмнэ.\n" +
        "• /admin гэж бичвэл удирдлагын самбарын холбоос ирнэ.\n" +
        "• /help – бүх команд\n\n" +
        "⚠️ Энэ чатад бичсэн бүхэн санд хадгалагдана. Асуулт туршихдаа группт эсвэл самбарын \"Турших\" хэсэгт асуугаарай.",
    }).catch(() => ({ ok: false }));
    return json({ ok: true, admin, notified: Boolean(sent?.ok) });
  }

  if (adminMatch && method === "DELETE") {
    if (!session.owner) return json({ error: "Зөвхөн үндсэн админ админ хасаж чадна." }, 403);
    const id = adminMatch[1];
    const list = await db.listAdmins(env, true);
    if (!list.some((a) => a.id === id)) return json({ error: "Олдсонгүй" }, 404);
    await db.saveAdmins(env, list.filter((a) => a.id !== id));
    return json({ ok: true });
  }

  if (path === "/logout-all" && method === "POST") {
    if (!session.owner) return json({ error: "Зөвхөн үндсэн админ бүх төхөөрөмжөөс гаргаж чадна." }, 403);
    const v = Number((await db.getMeta(env, "admin_epoch")) || "0") + 1;
    await db.setMeta(env, "admin_epoch", v);
    return json({ ok: true });
  }

  return json({ error: "Олдсонгүй" }, 404);
}

async function tgName(deps, env, id) {
  if (!deps.tg) return "";
  const r = await deps.tg(env, "getChat", { chat_id: id }).catch(() => null);
  if (!r?.ok) return "";
  const c = r.result || {};
  return [c.first_name, c.last_name].filter(Boolean).join(" ") + (c.username ? ` (@${c.username})` : "");
}

// ---------------- AI-аар мэдээлэл гаргах (урьдчилан харах) ----------------
async function extract(request, env, deps) {
  const type = request.headers.get("content-type") || "";
  let text = "";
  let url = "";
  let file = null;
  let doc = null;
  let source = "manual";
  let useAi = true;

  if (type.includes("multipart/form-data")) {
    const form = await request.formData();
    text = String(form.get("text") || "").trim();
    const f = form.get("file");
    if (f && typeof f === "object" && f.size) {
      if (f.size > deps.MAX_FILE_BYTES) throw new Error(`Файл хэт том байна (${deps.MAX_FILE_BYTES / 1e6}MB хүртэл).`);
      source = "file";
      const name = f.name || "file";
      const ext = (name.match(/\.([a-z0-9]+)$/i)?.[1] || "").toLowerCase();
      const mime = f.type || "";
      const buf = await f.arrayBuffer();
      if (/^image\//.test(mime) || mime === "application/pdf" || ext === "pdf" || ["jpg", "jpeg", "png", "webp"].includes(ext)) {
        const m = ext === "pdf" ? "application/pdf" : mime || `image/${ext === "jpg" ? "jpeg" : ext}`;
        file = await deps.uploadToGemini(env, buf, m);
      } else if (ext === "xlsx") {
        doc = { name, text: await deps.xlsxToText(buf) };
      } else if (ext === "docx") {
        doc = { name, text: await deps.docxToText(buf) };
      } else if (["csv", "txt", "tsv", "md"].includes(ext) || /^text\//.test(mime)) {
        doc = { name, text: new TextDecoder().decode(buf).replace(/^﻿/, "") };
      } else {
        throw new Error("Энэ төрлийн файлыг уншиж чадахгүй. Зураг, PDF, Excel (.xlsx), Word (.docx), CSV, TXT илгээнэ үү.");
      }
      if (doc && doc.text.length > deps.MAX_DOC_CHARS) doc.text = doc.text.slice(0, deps.MAX_DOC_CHARS);
      if (doc && !doc.text.trim()) throw new Error("Файл хоосон байна.");
    }
  } else {
    const b = await request.json();
    text = String(b.text || "").trim();
    url = String(b.url || "").trim();
    useAi = b.ai !== false;
  }

  if (url) {
    if (!/^https?:\/\//i.test(url)) throw new Error("Холбоос https:// -ээр эхлэх ёстой.");
    source = "site";
    const page = await deps.fetchPage(env, url);
    if (page.file) file = page.file;
    else doc = { name: page.title || url, text: page.text };
  }

  if (!file && !doc && !text) throw new Error("Текст, файл эсвэл холбоос оруулна уу.");
  if (!file && !doc && !useAi) return { items: [{ text, expires: null }], source, url: url || null };

  const items = await deps.extractEntries(env, text, file, doc);
  return { items, source, url: url || null };
}
