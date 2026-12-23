"""src/admin.html-ийг src/admin-page.js болгон хөрвүүлнэ.
admin.html-ийг засварласны дараа: python3 build-admin-page.py"""
import json, pathlib
here = pathlib.Path(__file__).parent
page = (here / "src/admin.html").read_text(encoding="utf-8")
login = """<!doctype html><html lang="mn"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><meta name="theme-color" content="#0a100d"><title>Ард туслах · Нэвтрэх</title>
<style>
@font-face { font-family: "Golos Text"; font-weight: 400 900; font-display: swap; src: url(/admin/fonts/cyrext.woff2?v=2) format("woff2"); unicode-range: U+0460-052F, U+1C80-1C8A, U+20B4; } @font-face { font-family: "Golos Text"; font-weight: 400 900; font-display: swap; src: url(/admin/fonts/cyr.woff2?v=2) format("woff2"); unicode-range: U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116; } @font-face { font-family: "Golos Text"; font-weight: 400 900; font-display: swap; src: url(/admin/fonts/latin.woff2?v=2) format("woff2"); unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215; } @font-face { font-family: "Tugrik"; font-weight: 400 900; font-display: swap; src: url(/admin/fonts/tugrik.woff2?v=2) format("woff2"); unicode-range: U+20AE; }
body{margin:0;min-height:100vh;display:grid;place-items:center;background:oklch(16% .008 160);color:oklch(70% .01 160);font:14.5px/1.55 "Golos Text","Tugrik","Segoe UI",system-ui,sans-serif}
.box{max-width:400px;margin:20px;padding:26px;background:oklch(20% .009 160);border:1px solid oklch(100% 0 0/.09);border-radius:16px}
h1{font-weight:600;color:oklch(96% .004 160);font-size:23px;line-height:1.2;margin:0 0 4px;letter-spacing:-.02em}
.sub{margin:0 0 22px}
ol{margin:0;padding:0;list-style:none;display:grid;gap:14px;color:oklch(96% .004 160)}
ol li{display:grid;grid-template-columns:28px 1fr;gap:12px;align-items:start}
ol li b{display:grid;place-items:center;width:28px;height:28px;border-radius:9px;background:oklch(27% .06 152);color:oklch(88% .08 152);font-weight:600;font-size:13.5px}
code{font-family:inherit;font-weight:500;background:oklch(27% .06 152);color:oklch(88% .08 152);padding:2px 8px;border-radius:7px}
.msg{margin:0 0 20px;padding:11px 14px;border-radius:12px;background:oklch(26% .05 70);color:oklch(86% .096 70)}
.foot{margin:22px 0 0;font-size:13px}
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
