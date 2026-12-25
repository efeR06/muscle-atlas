// Draws the app icons from the body itself. needs `npx vite preview --port 5200`
import { createRequire } from 'node:module'; const pw = createRequire('/')('playwright');
const b = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), p = await (await b.newContext({ viewport: { width: 512, height: 700 }, reducedMotion: 'reduce' })).newPage();
await p.goto('http://localhost:5200/#pec-mid'); await p.waitForFunction(() => window.atlas && !window.atlas.tween, null, { timeout: 40000 }); await p.waitForTimeout(500);
await p.addStyleTag({ content: 'body>*:not(canvas){display:none!important} body{background:radial-gradient(circle at 50% 256px,#30343c,#101216 75%)!important}' });
const png = await p.evaluate(() => { const { S, controls } = window.atlas; S.camera.clearViewOffset(); S.renderer.setPixelRatio(2); controls.target.set(0, 1.36, 0.03); S.camera.position.set(0.32, 1.42, 2.75); S.camera.lookAt(0, 1.28, 0.03); S.renderer.setSize(512, 700, false); S.camera.aspect = 512 / 700; S.camera.setViewOffset(512, 700, 0, 94, 512, 700); S.camera.updateProjectionMatrix(); S.follow(controls.target); S.renderer.render(S.scene, S.camera); return document.getElementById('stage').toDataURL(); });
await p.setContent(`<body style="margin:0;background:#101216"><div id=i style="width:512px;height:512px;overflow:hidden;background:radial-gradient(circle,#343841,#101216 78%)"><img src="${png}" style="width:512px;height:700px;display:block"></div>`); await p.waitForTimeout(300);
for (const s of [512, 192, 180]) { await p.evaluate((s) => { document.getElementById('i').style.zoom = s / 512; }, s); await p.screenshot({ path: `public/icon-${s}.png`, clip: { x: 0, y: 0, width: s, height: s } }); }
await b.close();
