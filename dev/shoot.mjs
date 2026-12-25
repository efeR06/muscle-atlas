// node dev/shoot.mjs out.png "<js run in the page>" ; needs `npx vite --port 5199`
import { createRequire } from 'node:module'; const require = createRequire('/'); let pw; try { pw = require('playwright'); } catch { pw = (await import('playwright')).default; }
const [out, js] = process.argv.slice(2);
const b = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1700, height: 1300 } }); p.on('console', (m) => { if (m.type() === 'error' || m.text().startsWith('#')) console.log(m.text().slice(0, 1500)); }); p.on('pageerror', (e) => console.log('ERR', e.message));
await p.goto('http://localhost:5199/dev/sheet.html'); await p.waitForFunction('window.ready', null, { timeout: 45000 });
const url = await p.evaluate(async (s) => { const r = await new Function('return (async()=>{' + s + '})()')(); if (r) console.log('#' + (typeof r === 'string' ? r : JSON.stringify(r))); return document.getElementById('c').toDataURL('image/png'); }, js);
(await import('node:fs')).writeFileSync(out, Buffer.from(url.split(',')[1], 'base64')); await b.close();
