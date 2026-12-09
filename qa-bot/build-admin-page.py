"""src/admin.html-ийг src/admin-page.js болгон хөрвүүлнэ.
admin.html-ийг засварласны дараа: python3 build-admin-page.py"""
import json, pathlib
here = pathlib.Path(__file__).parent
page = (here / "src/admin.html").read_text(encoding="utf-8")
login = """<!doctype html><html lang="mn"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><meta name="theme-color" content="#10162F"><title>Ард туслах · Нэвтрэх</title>
<style>
@font-face{font-family:"Geologica";src:url(/admin/fonts/geologica-cyr.woff2) format("woff2");font-weight:100 900;unicode-range:U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116}
@font-face{font-family:"Geologica";src:url(/admin/fonts/geologica-cyrext.woff2) format("woff2");font-weight:100 900;unicode-range:U+0460-052F}
@font-face{font-family:"Golos";src:url(/admin/fonts/golos-cyr.woff2) format("woff2");font-weight:400 900;unicode-range:U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116}
@font-face{font-family:"Golos";src:url(/admin/fonts/golos-cyrext.woff2) format("woff2");font-weight:400 900;unicode-range:U+0460-052F}
@font-face{font-family:"Golos";src:url(/admin/fonts/golos-lat.woff2) format("woff2");font-weight:400 900;unicode-range:U+0000-00FF,U+2000-206F}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#10162F;color:#C9CFE6;font:15.5px/1.6 "Golos",system-ui,sans-serif}
.box{max-width:400px;margin:20px;padding:4px}
h1{font-family:"Geologica","Golos",sans-serif;font-variation-settings:"SHRP" 100;color:#fff;font-size:34px;line-height:1.05;margin:0 0 6px;letter-spacing:-.015em}
.sub{margin:0 0 28px}
ol{margin:0;padding:0;list-style:none;display:grid;gap:14px}
ol li{display:grid;grid-template-columns:34px 1fr;align-items:start}
ol li b{font-family:"Geologica",sans-serif;color:#9DB0FF;font-size:20px;line-height:1.2}
code{background:rgba(157,176,255,.16);color:#fff;padding:2px 7px;border-radius:6px}
.msg{margin:0 0 24px;padding:12px 14px;border-radius:12px;background:rgba(229,154,26,.14);color:#F5C66E}
.foot{margin-top:28px;font-size:13px;color:#7F88A8}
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
