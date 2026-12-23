"""src/admin.html-ийг src/admin-page.js болгон хөрвүүлнэ.
admin.html-ийг засварласны дараа: python3 build-admin-page.py"""
import json, pathlib
here = pathlib.Path(__file__).parent
page = (here / "src/admin.html").read_text(encoding="utf-8")
login = """<!doctype html><html lang="mn"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><meta name="theme-color" content="#0E0F0C"><title>Ард туслах · Нэвтрэх</title>
<style>
@font-face { font-family: "Geologica"; font-weight: 100 900; font-display: swap; src: url(/admin/fonts/cyrext.woff2) format("woff2"); unicode-range: U+0460-052F, U+1C80-1C8A, U+20B4; } @font-face { font-family: "Geologica"; font-weight: 100 900; font-display: swap; src: url(/admin/fonts/cyr.woff2) format("woff2"); unicode-range: U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116; } @font-face { font-family: "Geologica"; font-weight: 100 900; font-display: swap; src: url(/admin/fonts/tugrik.woff2) format("woff2"); unicode-range: U+20AE; } @font-face { font-family: "Geologica"; font-weight: 100 900; font-display: swap; src: url(/admin/fonts/latin.woff2) format("woff2"); unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215; }
body{margin:0;min-height:100vh;display:grid;place-items:center;background:radial-gradient(60% 50% at 50% -8%,rgba(163,230,126,.2),transparent 75%) no-repeat #0E0F0C;color:#C8D4C0;font:15px/1.6 "Geologica", "Segoe UI", system-ui, -apple-system, Roboto, Arial, sans-serif}
.box{max-width:400px;margin:20px;padding:30px 28px;background:#181A15;border-radius:22px;box-shadow:0 0 0 1px rgba(163,230,126,.6),0 0 26px rgba(163,230,126,.2)}
h1{font-weight:700;color:#EDF5E8;font-size:30px;line-height:1.1;margin:0 0 6px;letter-spacing:-.02em}
.sub{margin:0 0 26px}
ol{margin:0;padding:0;list-style:none;display:grid;gap:14px}
ol li{display:grid;grid-template-columns:32px 1fr;align-items:start}
ol li b{color:#A3E67E;font-size:19px;line-height:1.25}
code{font-family:inherit;font-weight:600;background:#2A2E25;color:#A3E67E;padding:2px 9px;border-radius:999px}
.msg{margin:0 0 22px;padding:12px 14px;border-radius:14px;background:#2E2817;color:#E6C97E}
.foot{margin:26px 0 0;font-size:13px;color:#93A18A}
</style></head>
<body><div class="box"><h1>Ард туслах</h1><p class="sub">Удирдлагын самбар</p>__MSG__<ol><li><b>1</b><span>Telegram дээр ботод хувийн чатаар <code>/admin</code> гэж бичнэ.</span></li><li><b>2</b><span>Бот илгээсэн холбоосыг дарна. Холбоос 24 цагийн дотор нэг удаа ажиллана.</span></li></ol><p class="foot">Зөвхөн админ эрхтэй хүн нэвтрэх боломжтой.</p></div></body></html>"""
out = (
    "// Автоматаар үүсгэсэн файл – засах бол src/admin.html-ийг засаад build-admin-page.py-г ажиллуулна.\n"
    f"export const PAGE = {json.dumps(page, ensure_ascii=False)};\n\n"
    f"const LOGIN = {json.dumps(login, ensure_ascii=False)};\n"
    "const esc = (s) => String(s).replace(/[&<>\"]/g, (c) => ({ \"&\": \"&amp;\", \"<\": \"&lt;\", \">\": \"&gt;\", '\"': \"&quot;\" })[c]);\n"
    "export const LOGIN_PAGE = (msg = \"\") => LOGIN.replace(\"__MSG__\", msg ? `<div class=\"msg\">${esc(msg)}</div>` : \"\");\n"
)
(here / "src/admin-page.js").write_text(out, encoding="utf-8")
print("admin-page.js:", len(out), "bytes")
