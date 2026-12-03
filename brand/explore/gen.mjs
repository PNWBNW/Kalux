import { createRequire } from 'module'; const { chromium } = createRequire(import.meta.url)('playwright');
import fs from 'fs';
const G='#173F35', S='#B94C38', C='#18DCCB', CR='#F5EFE0', N='#101B25';
const mark = (o={}) => {
  const g=o.green??G, s=o.salmon??S, c=o.cyan??C;
  return `
  <g>
    <!-- river: upper current and the bend -->
    <path fill="${g}" d="M30 128 C78 62 150 38 214 54 C256 65 296 60 352 22 C330 74 286 100 232 96 C170 91 108 92 30 128 Z"/>
    <path fill="${g}" d="M58 148 C104 108 160 100 196 112 C214 118 224 132 216 150 C198 128 142 124 58 148 Z"/>
    <!-- salmon: tail, body, fins, all one colour -->
    <g transform="translate(0,7)">
    <path fill="${s}" d="M222 140 C246 110 302 99 364 108 C340 142 284 168 224 153 L201 171 L210 148 L194 128 Z"/>
    <path fill="${s}" d="M256 117 C262 102 274 94 288 92 C285 100 288 105 297 107 Z"/>
    <path fill="${s}" d="M266 157 L262 173 L286 155 Z"/>
    <path fill="none" stroke="${c}" stroke-width="${o.sw??5}" stroke-linecap="round" d="M236 136 C258 115 300 106 345 109.5"/>
    ${o.eye?`<circle cx="341" cy="116" r="2.4" fill="${o.bg??CR}"/>`:''}
    </g>
  </g>`;
};
const lockup = (o={}) => `
<svg viewBox="0 0 400 300" xmlns="http://www.w3.org/2000/svg">
  <rect width="400" height="300" fill="${o.bg??CR}"/>
  <g transform="translate(8,-12)">${mark(o)}</g>
  <text x="200" y="232" text-anchor="middle" font-family="Inter Display, Inter" font-weight="800" font-size="74" letter-spacing="3" fill="${o.word??G}">KALUX</text>
  <text x="200" y="268" text-anchor="middle" font-family="Inter" font-weight="600" font-size="13.5" letter-spacing="4.2" fill="${o.tag??S}">WORK <tspan fill="${o.dot??o.tag??S}">•</tspan> TRADE <tspan fill="${o.dot??o.tag??S}">•</tspan> CONNECT</text>
  ${o.rule?`<rect x="150" y="282" width="100" height="3" rx="1.5" fill="${C}"/>`:''}
</svg>`;
const icon = (bg, o={}) => `
<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg">
  <rect width="200" height="200" rx="44" fill="${bg}"/>
  <g transform="translate(-12,42) scale(.57)">${mark({...o,bg})}</g>
</svg>`;
const opts = {
  A:{eye:true},
  B:{eye:true, dot:C},
  C:{eye:true, bg:N, green:'#2F6B5B', word:CR, tag:'#E08A74', dot:C, salmon:'#C9573F'},
};
fs.writeFileSync('kalux-A.svg', lockup(opts.A));
fs.writeFileSync('kalux-B.svg', lockup(opts.B));
fs.writeFileSync('kalux-C-dark.svg', lockup(opts.C));
const html = `<body style="margin:0;background:#EDE6D4;font-family:Inter;color:${N}">
<div style="padding:28px 32px 8px;font-weight:700;letter-spacing:3px;font-size:15px">KALUX · SALMON WITH A CYAN BACK STRIPE</div>
<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:20px;padding:16px 32px">
${Object.entries({'A · Stripe only':opts.A,'B · Stripe + cyan dots':opts.B,'C · Dark':opts.C}).map(([k,o])=>`<div><div style="border-radius:14px;overflow:hidden;box-shadow:0 1px 4px #0002">${lockup(o)}</div><div style="padding:10px 2px;font-size:14px;font-weight:600">${k}</div></div>`).join('')}
</div>
<div style="padding:8px 32px 4px;font-weight:700;letter-spacing:3px;font-size:13px">APP ICON</div>
<div style="display:flex;gap:20px;padding:12px 32px 32px">
${[[CR,{eye:true}],[G,{eye:true,green:'#2F7A66',salmon:'#D0603F'}],[N,{eye:true,green:'#2F6B5B',salmon:'#C9573F'}],[C,{eye:true,cyan:CR}]].map(([bg,o])=>`<div style="width:150px">${icon(bg,o)}</div>`).join('')}
</div></body>`;
const b = await chromium.launch(); const p = await b.newPage({viewport:{width:1280,height:720},deviceScaleFactor:2});
await p.setContent(html); await p.screenshot({path:'kalux-logo-options.png',fullPage:true}); await b.close();
