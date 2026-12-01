// Tile several PNG images into one labelled grid. Usage: node sheet.mjs <out.png> <columns> <image1> <image2> ...
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
const require = createRequire(process.env.TB_PLAYWRIGHT_DIR || import.meta.url);
const { chromium } = require('playwright-core');
const [out, cols, ...files] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: process.env.TB_CHROME || undefined, headless: true });
const cells = files.map(f => `<figure><img src="data:image/png;base64,${readFileSync(f).toString('base64')}"><figcaption>${path.basename(f, '.png')}</figcaption></figure>`).join('');
const p = await b.newPage({ viewport: { width: 400, height: 300 } });
await p.setContent(`<body style="margin:0;background:#111;color:#ddd;font:12px sans-serif"><div id="g" style="display:inline-grid;grid-template-columns:repeat(${cols},auto);gap:4px;padding:4px">${cells}</div>
<style>figure{margin:0}img{display:block}figcaption{padding:2px 0}</style></body>`);
const g = await p.$('#g'); await g.screenshot({ path: out }); await b.close();
