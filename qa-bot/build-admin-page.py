"""src/admin.html-ийг src/admin-page.js болгон хөрвүүлнэ.
admin.html-ийг засварласны дараа: python3 build-admin-page.py"""
import json, pathlib
here = pathlib.Path(__file__).parent
page = (here / "src/admin.html").read_text(encoding="utf-8")
login = """<!doctype html><html lang="mn"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Ард бот · Нэвтрэх</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f5f6f8;color:#16181d;font:15px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
@media (prefers-color-scheme:dark){body{background:#0f1115;color:#e8eaee}.box{background:#171a21!important;border-color:#2a2f3a!important}}
.box{max-width:420px;margin:16px;padding:28px;background:#fff;border:1px solid #e4e7ec;border-radius:14px}h1{font-size:20px;margin:0 0 8px}ol{padding-left:20px}code{background:rgba(127,127,127,.15);padding:1px 6px;border-radius:5px}.msg{margin:12px 0;padding:10px 12px;border-radius:10px;background:rgba(180,35,24,.1)}</style></head>
<body><div class="box"><h1>🔐 Ард бот · Удирдлага</h1>__MSG__<p>Нэвтрэхийн тулд:</p><ol><li>Telegram дээр ботод хувийн чатаар <code>/admin</code> гэж бичнэ.</li><li>Ирсэн холбоосыг дарна.</li></ol><p style="color:#667085;font-size:13px">Зөвхөн админ эрхтэй хүн нэвтрэх боломжтой.</p></div></body></html>"""
out = (
    "// Автоматаар үүсгэсэн файл – засах бол src/admin.html-ийг засаад build-admin-page.py-г ажиллуулна.\n"
    f"export const PAGE = {json.dumps(page, ensure_ascii=False)};\n\n"
    f"const LOGIN = {json.dumps(login, ensure_ascii=False)};\n"
    "const esc = (s) => String(s).replace(/[&<>\"]/g, (c) => ({ \"&\": \"&amp;\", \"<\": \"&lt;\", \">\": \"&gt;\", '\"': \"&quot;\" })[c]);\n"
    "export const LOGIN_PAGE = (msg = \"\") => LOGIN.replace(\"__MSG__\", msg ? `<div class=\"msg\">${esc(msg)}</div>` : \"\");\n"
)
(here / "src/admin-page.js").write_text(out, encoding="utf-8")
print("admin-page.js:", len(out), "bytes")
