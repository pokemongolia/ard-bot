/**
 * Хошин хариулт: ботоор тоглосон ("хуц") эсвэл доромжилсон мессежид AI-гүйгээр бэлэн хариулт өгнө.
 *
 * - Мессежийн БҮХ үг тоглоомын үг байж л таарна. Нэг ч өөр үг орвол жинхэнэ асуулт гэж үзээд ердийн замаар хариулна.
 * - Группт сүүлийн 1 хоногт хэлээгүй хариултыг сонгоно, бүгдийг хэлсэн бол хамгийн эртнийхийг.
 * - Нэг хүн FUN_WINDOW_MS дотор FUN_MAX удаа хариулт авсан бол цааш нь зөвхөн эможи дарна.
 * - Бүртгэлийг convo хүснэгтэд "fun:<чат>" нэрээр хадгална. Ингэснээр AI-ийн ярианы санах ойд орохгүй.
 */

import * as db from "./db.js";

const FUN_MAX = 3;
const FUN_WINDOW_MS = 30 * 60_000;
const DAY_MS = 86400_000;

// Аль ч тоглоомын үгтэй хамт байж болох туслах үгс. Дангаараа тоглоом гэж тооцогдохгүй.
const FILLER = new Set(
  ("чи та чамд бот ботоо боть робот аа ээ оо өө юу юм юмаа юмуу уу үү вэ бэ бол л ч даа дээ доо шүү шд шдэ шдээ гэж гэсэн " +
    "нэг дахиад дахин бас одоо за хө хөө байна бна бн байгаа ямар их маш минь надад нэгийг " +
    "chi ta bot botoo robot yu yum uu we ve be bol l ch daa dee shuu shd neg dahiad dahin bas odoo za hoo bna bn ymar yamar ih mash nadad").split(" "),
);

// words: эдгээрийн ядаж нэг нь байх ёстой. also: зөвхөн энэ сэдэвт зөвшөөрөх нэмэлт үгс. need: бүтэн текстийн нэмэлт нөхцөл.
const TOPICS = [
  {
    name: "доромжлол",
    emoji: "🙏",
    words: /^(тэнэг\p{L}{0,3}|мангар\p{L}{0,3}|мулгуу\p{L}{0,2}|новш\p{L}{0,3}|гөлөг\p{L}{0,3}|пизда\p{L}{0,3}|пизд\p{L}{0,3}|муусайн|teneg\p{L}{0,3}|mangar\p{L}{0,3}|mulguu|novsh\p{L}{0,3}|gulug|pizda\p{L}{0,3})$/u,
    also: /^(муу|амаа|тат|хамхи|muu|amaa|tat)$/u,
    lines: [
      "Уурыг тань хүргэсэн бол уучлаарай 🙏 Юун дээр туслахаа хэлбэл хичээе.",
      "За, шүүмжлэлийг хүлээж авлаа 🙂 Асуух зүйл байвал бэлэн байна.",
      "Би суралцаж л байна 📚 Асуултаа арай өөрөөр бичвэл дахиад оролдоод үзье.",
      "Өдөр тань сайхан өнгөрөөсэй 🌤 Ард аппын талаар асуувал хариулна шүү.",
    ],
  },
  {
    name: "хонины аав",
    words: /^(хонь|хонины|хонины?х|хонинд|honi|honinii|honini)$/u,
    also: /^(хуц|хуцны?|чинь|аав|аавыг|нь|билүү|биз|мөн|эр|huts|huc|chin|chini|aav|biluu|biz|mun|er)$/u,
    need: /(^| )(хуц\p{L}*|аав\p{L}*|huts|huc|aav)( |$)/u,
    lines: [
      "Тийм ээ, хонины аав 🐏 Би бол зүгээр л бот, хонь ч үгүй, хашаа ч үгүй.",
      "Мал аж ахуйн мэдлэг сайн байна 🐑 Харин би Ард аппын тал дээр арай дээр.",
      "Зөв шүү 🐏 Миний хувьд маа гэхээс цаашгүй.",
    ],
  },
  {
    name: "хуцах",
    words: /^(хуц|хуцаа|хуцаач|хуцаад|хуцах|хуцна|хуцаж|хуцаарай|хуцчих|хуцдаг|хав|гав|huts|huc|hutsaa|hutsaach|hutsaad|hutschih|hav|gav)$/u,
    also: /^(нохой|орхи|өг|өгөөч|nohoi|ug|ugooch)$/u,
    lines: [
      "Хав хав! 🐶 За хуцчихлаа. Одоо Ард аппын талаар юм асуух уу?",
      "Өнөөдрийн хуцах эрх дууслаа 😅 Маргааш 16:00-д шинэчлэгдэнэ.",
      "Хоолой сөөчихлөө 🙈 Асуулт байвал шивнээд хэлье.",
      "Нохой маань амарч байна 🐕 Би оронд нь асуултад хариулъя.",
      "Хуцдаг бот чимээгүй, хариулдаг бот ажилтай 😎",
      "Гав... уучлаарай, буруу товч дарчихлаа 🤖",
    ],
  },
  {
    name: "мяулах",
    words: /^(мяу|мяуу|миау|мяав|мяула|мяулаач|myau|miau|meow)$/u,
    lines: ["Мяу 🐱 Загас өгвөл бүр сайн хариулна.", "Би муур биш ээ, гэхдээ мяу 😺", "Мяу гэдэг чинь «асуултаа бичээрэй» гэсэн үг 🐾"],
  },
  {
    name: "дуулах",
    words: /^(дуул|дуулаач|дуулаарай|дуулаад|бүжиглэ|бүжиглээч|duul|duulaach|bujigle|bujigleech)$/u,
    also: /^(дуу|өг|өгөөч|duu|ug|ugooch)$/u,
    lines: [
      "Ла-ла-ла 🎤 Хөршүүд гомдоллохоос өмнө зогслоо.",
      "Би дуулахаар групп хоосорчихдог юм 😅 Асуултад хариулсан нь дээр байх.",
      "Хөл байхгүй ч сэтгэлээрээ бүжиглэж байна 🕺",
    ],
  },
  {
    name: "онигоо",
    words: /^(онигоо|хошигнол|наргиа|onigoo|hoshignol)$/u,
    also: /^(ярь|яриад|яриач|хэл|хэлээч|хэлээд|өг|өгөөч|мэдэх|мэддэг|yari|yariach|hel|heleech|ug|ugooch|medeh)$/u,
    lines: [
      "Нэг бот группт ороод «асуулт байна уу?» гэжээ. Бүгд «хуц» гэжээ 😄",
      "Манай ажил сайхан: цалин байхгүй, гэхдээ хоцордоггүй 🤖",
      "Хамгийн богино онигоо: «Нэг минут, одоохон» ⏳",
    ],
  },
  {
    name: "хайр",
    words: /^(хайртай|хайртайшүү|гэрлэ|гэрлэе|гэрлэх|hairtai|gerley|gerleh)$/u,
    also: /^(би|надтай|чамтай|хоёулаа|bi|nadtai|chamtai)$/u,
    lines: [
      "Би ч бас та нарт хайртай ❤️ Гэхдээ зүрхний оронд сервертэй.",
      "Сэтгэл хөдөллөө 🥰 Миний цэнэг 100% боллоо.",
      "Баярлалаа 🤗 Харин бид найзууд хэвээрээ байя.",
    ],
  },
];

/** Тоглоом, доромжлол мөн бол сэдвийг нь, үгүй бол null. */
export function funTopic(text) {
  const clean = String(text).toLowerCase().replace(/ё/g, "е").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  if (!clean || clean.length > 60) return null;
  // "хуууц" гэх мэт сунгасан бичлэгийг ч таньна
  const words = clean.split(" ").map((w) => w.replace(/(.)\1{2,}/gu, "$1"));
  const joined = words.join(" ");
  return (
    TOPICS.find(
      (t) =>
        words.some((w) => t.words.test(w)) &&
        words.every((w) => t.words.test(w) || t.also?.test(w) || FILLER.has(w)) &&
        (!t.need || t.need.test(joined)),
    ) || null
  );
}

/** recent: [{ uid, a, ts }] шинээс хуучин руу. Хариултын мөр, эсвэл зөвхөн эможи дарах бол null. */
export function pickLine(topic, recent, uid, now = Date.now()) {
  if (recent.filter((r) => r.uid === uid && r.ts >= now - FUN_WINDOW_MS).length >= FUN_MAX) return null;
  const age = (line) => {
    const i = recent.findIndex((r) => r.a === line);
    return i < 0 ? Infinity : i;
  };
  return topic.lines.reduce((best, line) => (age(line) > age(best) ? line : best));
}

/** Тоглоом байвал хариулаад товч тэмдэглэл буцаана, үгүй бол null. */
export async function playFun(env, tg, send, msg, text) {
  const topic = funTopic(text);
  if (!topic) return null;
  const chat = `fun:${msg.chat.id}`;
  const uid = String(msg.sender_chat?.id ?? msg.from.id);
  const recent = await db.recentInChat(env, chat, Date.now() - DAY_MS).catch((e) => (console.warn("fun:", e), []));
  const line = pickLine(topic, recent, uid);
  if (!line) {
    await tg(env, "setMessageReaction", {
      chat_id: msg.chat.id,
      message_id: msg.message_id,
      reaction: [{ type: "emoji", emoji: topic.emoji || "😁" }],
    });
    return `${topic.name} (эможи)`;
  }
  await db.addTurn(env, { chat, uid, q: text, a: line }).catch((e) => console.warn("fun:", e));
  await send(env, msg, line);
  return topic.name;
}
