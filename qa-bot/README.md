# Асуулт-хариултын бот (Cloudflare Worker)

Группт асуултын өмнө `?` тавих эсвэл ботыг `@tag` хийж асуухад `knowledge.md` (репоны үндсэн хавтаст) дахь мэдээллээс Gemini ашиглан монголоор хариулна.

## Ашиглах
- **Админ** ботод хувийн чатаар текст, зураг, PDF, Excel (.xlsx), Word (.docx), CSV илгээвэл Gemini уншаад сэдэв тус бүрээр нь тусдаа мэдээлэл болгон `knowledge.md`-д нэмнэ.
- `!`-ээр эхэлсэн текстийг AI-гүйгээр яг байгаагаар нь хадгална.
- `/list` – мэдээллийн жагсаалт, `/del 3` – 3 дугаарыг устгах, `/help` – тусламж.
- `knowledge.md`-г GitHub дээрээс шууд засаж болно (мэдээлэл бүрийг `---` мөрөөр тусгаарлана).

## Cloudflare тохиргоо
Workers → Import a repository → `ard-bot`:
- **Root directory:** `qa-bot`
- **Build watch paths → Include:** `qa-bot/*`

Settings → Variables and Secrets (бүгдийг **Secret** төрлөөр):

| Нэр | Утга |
|---|---|
| `BOT_TOKEN` | Telegram ботын токен |
| `WEBHOOK_SECRET` | (заавал биш) байхгүй бол BOT_TOKEN-оос автоматаар үүснэ |
| `GEMINI_API_KEY` | aistudio.google.com-ын түлхүүр |
| `GITHUB_TOKEN` | `ard-bot` репод **Contents: Read and write** эрхтэй fine-grained токен |
| `ADMIN_IDS` | админы Telegram ID (ботод `/start` гэж бичихэд харагдана), олон бол таслалаар |

Дараа нь хөтчөөр `https://<worker-хаяг>/setup` нээнэ. Тохиргооны байдлыг харуулж, webhook-ийг тохируулна.

Группт ботыг **админ** болгох эсвэл BotFather → `/setprivacy` → Disable хийнэ (эс бөгөөс бот tag-ийг харахгүй).
