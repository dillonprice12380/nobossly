"""Draw the 1200x630 share image for a blog post: public/img/blog/<slug>.png

    python3 scripts/og_image.py <slug>
"""
import asyncio, html, re, sys
from playwright.async_api import async_playwright

slug = sys.argv[1]
raw = open(f'content/blog/{slug}.md').read()
meta = dict(re.findall(r'^(\w+):\s*(.*)$', raw.split('---')[1], re.M))
title, cat = html.escape(meta['title']), html.escape(meta.get('category', 'Notes'))
PAGE = f'''<html><body style="margin:0"><div id="c" style="width:1200px;height:630px;position:relative;overflow:hidden;font-family:Arial,Helvetica,sans-serif;
background:radial-gradient(120% 140% at 0% 0%,#22407a 0%,#14284b 48%,#0d1c38 100%);color:#fff">
<svg width="1200" height="630" style="position:absolute;inset:0">
 <defs><radialGradient id="g" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#f2b33d" stop-opacity=".35"/><stop offset="1" stop-color="#f2b33d" stop-opacity="0"/></radialGradient></defs>
 <circle cx="960" cy="330" r="300" fill="url(#g)"/>
 <g fill="none" stroke="rgba(255,255,255,.14)" stroke-dasharray="3 8"><circle cx="960" cy="330" r="250"/><circle cx="960" cy="330" r="190"/><circle cx="960" cy="330" r="130"/></g>
 <circle cx="1210" cy="330" r="12" fill="#8fd6ba"/><circle cx="815" cy="195" r="9" fill="#f2b33d"/><circle cx="1050" cy="452" r="8" fill="#c4b0e6"/>
 <rect x="0" y="622" width="1200" height="8" fill="#f2b33d"/>
</svg>
<div style="position:absolute;left:72px;top:64px;display:flex;align-items:center;gap:14px;font-weight:700;font-size:30px">
 <span style="width:46px;height:46px;border-radius:10px;background:#fff;color:#14284b;display:grid;place-items:center">N</span>NoBossly</div>
<div style="position:absolute;left:72px;top:170px;width:620px">
 <div style="color:#f2b33d;font-weight:700;font-size:26px">{cat}</div>
 <div style="font-size:60px;line-height:1.08;font-weight:700;letter-spacing:-1.5px;margin-top:16px">{title}</div>
</div>
<div style="position:absolute;left:800px;top:205px;width:320px;background:#fff;color:#14284b;border-radius:18px;padding:24px 26px;transform:rotate(-4deg);box-shadow:0 30px 50px -20px rgba(0,0,0,.6)">
 <div style="font-size:18px;color:#6b7684;font-weight:700">Your project</div>
 <div style="font-size:46px;font-weight:700;margin-top:4px">$4,280</div>
 <div style="font-size:16px;color:#6b7684">a month, read from the source</div>
 <div style="height:10px;background:#e8edf2;border-radius:6px;margin-top:16px"><div style="width:72%;height:100%;background:#0b6b4f;border-radius:6px"></div></div>
 <div style="display:flex;gap:8px;margin-top:16px;flex-wrap:wrap;font-size:15px;font-weight:700">
  <span style="background:#dcf0e7;color:#0b6b4f;padding:6px 11px;border-radius:999px">Verified</span>
  <span style="background:#efe8f8;color:#6b3fa0;padding:6px 11px;border-radius:999px">Attested</span>
  <span style="background:#e3ebf8;color:#2f5da8;padding:6px 11px;border-radius:999px">Imported</span></div>
</div>
<div style="position:absolute;left:72px;bottom:56px;font-size:22px;color:#c9d3e3">nobossly.com/blog</div>
</div></body></html>'''
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page(viewport={'width': 1200, 'height': 630})
        await pg.set_content(PAGE); await pg.locator('#c').screenshot(path=f'public/img/blog/{slug}.png'); await b.close()
asyncio.run(main())
