import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { loadBody, STAND, ID } from './body.js';
import { makeStage } from './stage.js';
import { MOTIONS, REP, REP_TIME, repAt, tension } from './motions.js';
import { buildProps } from './props.js';
import { MUSCLES, MUSCLE_BY_ID, REGIONS } from './data/muscles.js';
import { EXERCISES, EXERCISE_BY_ID } from './data/exercises.js';
import { rankFor, musclesFor } from './data/ranking.js';

const $ = (id) => document.getElementById(id), esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, wide = matchMedia('(min-width: 860px), (orientation: landscape) and (max-height: 520px)');
const own = (o, k) => (k && Object.hasOwn(o, k) ? o[k] : null), cameFrom = {}; // cameFrom: which muscle's list each exercise was opened from
const state = { view: 'home', muscle: null, exercise: null, from: null, xray: false, playing: !calm, time: 0, speed: 1, snap: 'mid', depth: 0 };
const heatColor = (h) => (h > 0.72 ? 'var(--red)' : h > 0.42 ? 'var(--orange)' : 'var(--amber)');

// ------------------------------------------------------------ panel text
const meter = (v, c = heatColor(v)) => `<span class="meter"><i style="width:${Math.round(v * 100)}%;--c:${c}"></i></span>`;
const strengths = (p) => { const s = []; if (p.stretch >= 0.75) s.push('big stretch under load'); if (p.stability >= 0.85) s.push('very stable'); if (p.overload >= 0.85) s.push('easy to add weight'); return s.slice(0, 2).join(', '); };
const credits = `<details><summary>About the ranking and the body</summary>
  <p>Each score is out of 100, for muscle growth: half is how hard the exercise loads the muscle, a quarter is tension while the muscle is stretched, and an eighth each is stability and how easily you can keep adding weight. A muscle that only holds still counts for less than one that shortens and lengthens.</p>
  <p>The numbers are informed estimates based on training research, not lab measurements of you. Use them to choose between exercises, not as medical advice.</p>
  <p>Body: <a href="https://github.com/Z-Anatomy/Models-of-human-anatomy" target="_blank" rel="noopener">Z-Anatomy</a>, derived from BodyParts3D, © The Database Center for Life Science, prepared by Svitylo. Simplified, rigged and recoloured here. Licensed <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener">CC BY-SA 4.0</a>.</p></details>`;

function muscleHTML(m) {
  const list = rankFor(m.id);
  return `<h2>${esc(m.name)}</h2><p class="sub">${esc(m.latin)}${m.deep ? '. Deep muscle, shown through the ones above it' : ''}</p>
  <ol class="rank">${list.map(({ exercise: e, score, parts }, i) => `<li><button data-ex="${e.id}"><span class="n">${i + 1}</span><b>${esc(e.name)}</b><span class="s">${Math.round(score)}</span><small>${esc([e.equipment, strengths(parts)].filter(Boolean).join(', '))}</small>${meter(score / 100)}</button></li>`).join('')}</ol>${credits}`;
}
function exerciseHTML(e, m) {
  const list = rankFor(m.id), at = list.findIndex((r) => r.exercise.id === e.id), r = list[at], load = musclesFor(e.id), idle = MUSCLES.filter((x) => !(e.activation[x.id] > 0));
  const row = (x) => `<li><button data-mu="${x.muscleId}"><span>${esc(MUSCLE_BY_ID[x.muscleId].name)}${x.hold ? '<small>Holding still</small>' : ''}</span><span class="meter"><i data-live="${x.muscleId}" style="width:100%;transform:scaleX(${x.activation / 100});--c:${heatColor(x.activation / 100)}"></i></span><span class="v">${x.activation}%</span></button></li>`;
  const why = r ? `<h3>Number ${at + 1} of ${list.length} for ${esc(m.name.toLowerCase())}</h3><dl class="why">${[['Loads the muscle', r.parts.directness], ['Tension when stretched', r.parts.stretch], ['Stability', r.parts.stability], ['Room to add weight', r.parts.overload]].map(([n, v]) => `<div><dt>${n}</dt><dd>${Math.round(v * 10)}/10</dd>${meter(v, 'var(--soft)')}</div>`).join('')}</dl>` : '';
  return `<h2>${esc(e.name)}</h2><p class="sub">${esc(e.equipment)}. ${e.profile === 'long' ? 'Hardest at the stretch' : e.profile === 'short' ? 'Hardest at the top' : 'Hardest in the middle'}</p>
  <h3>Every muscle it works</h3><ul class="load">${load.map(row).join('')}</ul>
  <p class="note">Percent is the estimated share of that muscle’s capacity used in a hard set. The bars follow the rep. Not involved: ${esc(idle.map((x) => x.name.toLowerCase()).join(', '))}.</p>
  ${why}<h3>How to do it</h3><p>${esc(e.setup)}</p><ol class="cues" style="margin-top:10px">${e.cues.map((c) => `<li>${esc(c)}</li>`).join('')}</ol><h3>Common mistake</h3><p>${esc(e.mistake)}</p>${credits}`;
}

// ------------------------------------------------------------ 3D
let S, body, controls, props, live = [], dirty = 2, tween = null; const target = new Float32Array(64 * 3), offset = { x: 0, y: 0 };
function rect() { // part of the screen not covered by the panel
  const W = innerWidth, H = innerHeight, open = state.view !== 'home';
  if (wide.matches) return { x: 0, y: H < 520 ? 14 : 40, w: W - (open ? Math.min(420, W * 0.48) : 0), h: H - (H < 520 ? 28 : 80) };
  const sheet = open ? Math.min(sheetPx(state.snap), H * 0.62) : 0; return { x: 0, y: open ? 58 : 60, w: W, h: H - sheet - (open ? 118 : 160) };
}
const sheetPx = (snap) => Math.round(innerHeight * (snap === 'tall' ? 0.88 : state.view === 'exercise' ? 0.44 : 0.48));
let keepAngle = false;
function moveCamera(at, yaw, pitch, need, instant) { if (keepAngle) { yaw = controls.getAzimuthalAngle() * 180 / Math.PI; pitch = 90 - controls.getPolarAngle() * 180 / Math.PI; } // need: metres of width and height to fit
  const r = rect(), H = innerHeight, t = Math.tan((S.camera.fov * Math.PI) / 360), dist = Math.max(need.h / 2 / (t * r.h / H), need.w / 2 / (t * r.w / H)) + need.d;
  const p = pitch * Math.PI / 180, y0 = controls.getAzimuthalAngle(), end = { at: new THREE.Vector3(...at), yaw: yaw * Math.PI / 180, pitch: p, dist: Math.min(dist, 9), x: innerWidth / 2 - (r.x + r.w / 2), y: H / 2 - (r.y + r.h / 2) };
  end.yaw = y0 + Math.atan2(Math.sin(end.yaw - y0), Math.cos(end.yaw - y0)); const rel = S.camera.position.clone().sub(controls.target);
  tween = { t: instant || calm ? 1 : 0, a: { at: controls.target.clone(), yaw: y0, pitch: Math.asin(THREE.MathUtils.clamp(rel.y / rel.length(), -1, 1)), dist: rel.length(), x: offset.x, y: offset.y }, b: end }; dirty = 2;
}
function stepCamera(dt) {
  if (!tween) return; tween.t = Math.min(1, tween.t + dt / 0.75); const e = 1 - (1 - tween.t) ** 3, m = (k) => tween.a[k] + (tween.b[k] - tween.a[k]) * e, y = m('yaw'), p = m('pitch'), d = m('dist');
  offset.x = m('x'); offset.y = m('y'); if (!tween.free) { controls.target.lerpVectors(tween.a.at, tween.b.at, e); S.camera.position.set(Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)).multiplyScalar(d).add(controls.target); }
  S.camera.setViewOffset(innerWidth, innerHeight, offset.x, offset.y, innerWidth, innerHeight); if (tween.t >= 1) tween = null; dirty = 2;
}
function frameBody(yaw = 14, instant) { moveCamera([0, 0.875, 0.03], yaw, 3, { w: 0.86, h: 1.82, d: 0.15 }, instant); }
function frameMuscle(m) {
  const i = body.meta.muscles.find((x) => x.id === m.id), limb = ['Arms', 'Thighs', 'Lower legs', 'Hips'].includes(m.region), s = Math.max(0.3, i.size * 1.05 + 0.16), c = i.center;
  const yaw = m.id === 'glute-med' ? 128 : m.view === 'back' ? (limb ? 165 : 172) : m.view === 'side' ? 68 : limb ? 24 : 12;
  moveCamera([limb || m.view === 'side' ? c[0] * 0.8 : 0, c[1], c[2] * 0.6], yaw, 4, { w: Math.max(s, limb ? 0.34 : c[0] * 2 + 0.34), h: s, d: 0.12 });
}
const held = (m, rig) => m.props.flatMap((p) => { // what is in the hands has to fit on screen too
  const L = rig.grip.L, R = rig.grip.R, up = new THREE.Vector3(0, 0.07, 0); if (p.type !== 'barbell') return p.type === 'dumbbells' ? [L.clone().add(up), R.clone().add(up)] : [];
  const c = p.on ? rig.carry(p.on[0], p.on[1]) : L.clone().add(R).multiplyScalar(0.5), h = p.small ? 0.42 : 0.6, r = p.small ? 0.1 : 0.2; return [-1, 1].flatMap((s) => [-r, r].map((y) => c.clone().add(new THREE.Vector3(s * h, y, 0))));
});
function frameExercise(id) {
  const m = MOTIONS[id], c = m.camera; if (c.dist < 3.3) { const f = c.dist * 0.3; return moveCamera(c.at, c.yaw, c.pitch, { w: f, h: f, d: 0.3 }); }
  const y = c.yaw * Math.PI / 180, p = c.pitch * Math.PI / 180, F = new THREE.Vector3(Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)), R = new THREE.Vector3(Math.cos(y), 0, -Math.sin(y)), U = new THREE.Vector3().crossVectors(F, R), b = [R, U, F].map(() => [9, -9]);
  for (const k of [0, 0.5, 1]) { const rig = body.rig.solve(m.pose(k)); for (const v of [...Object.values(rig.pos), rig.grip.L, rig.grip.R, rig.carry('head', [0, 1.74, 0.05]), ...held(m, rig)]) [R, U, F].forEach((a, i) => { const d = v.dot(a); b[i][0] = Math.min(b[i][0], d); b[i][1] = Math.max(b[i][1], d); }); }
  const mid = b.map((q) => (q[0] + q[1]) / 2), at = R.clone().multiplyScalar(mid[0]).addScaledVector(U, mid[1]).addScaledVector(F, mid[2]); moveCamera(at.toArray(), c.yaw, c.pitch, { w: b[0][1] - b[0][0] + 0.26, h: b[1][1] - b[1][0] + 0.2, d: (b[2][1] - b[2][0]) / 2 });
}
const T = (i, heat, fade, pick) => { target[i * 3] = heat; target[i * 3 + 1] = fade; target[i * 3 + 2] = pick; };
function paint() { // what every muscle should look like now
  const sel = state.view === 'muscle' ? MUSCLE_BY_ID[state.muscle] : null, e = state.view === 'exercise' ? EXERCISE_BY_ID[state.exercise] : null, see = state.xray || sel?.deep; let r;
  if (e) r = repAt(state.time);
  MUSCLES.forEach((m, i) => {
    const act = e ? (e.activation[m.id] || 0) / 100 : 0, heat = e ? act * tension(e, m.id, r.k, r.phase) : sel === m ? 0.82 : 0; let fade = 1;
    if (see && sel !== m && !(m.deep && (state.xray || !sel))) fade = e && act >= 0.3 ? 0.3 : 0.09; T(i + 1, heat, fade, sel === m ? 1 : 0);
  });
  T(ID.INERT, 0, see ? 0.09 : 1, 0); T(ID.BONE, 0, 1, 0); T(ID.SKIN, 0, see ? 0.35 : 1, 0); T(ID.FASCIA, 0, see ? 0.07 : 1, 0);
}
function settle(dt) { // ease the table towards its target
  const t = body.table, q = calm ? 1 : 1 - Math.exp(-dt * 9), fast = state.view === 'exercise' ? 1 - Math.exp(-dt * 22) : q; let moving = false;
  for (let i = 0; i < 64; i++) for (let k = 0; k < 3; k++) { const o = i * 4 + k, d = target[i * 3 + k] - t[o]; if (Math.abs(d) > 0.002) { t[o] += d * (k === 0 ? fast : q); moving = true; } else t[o] = target[i * 3 + k]; }
  for (let i = 1; i <= 50; i++) t[i * 4 + 3] = state.view === 'exercise' ? t[i * 4] : 0; if (moving) { body.tex.needsUpdate = true; dirty = Math.max(dirty, 1); }
}
const PHASE = { lift: 'Lift', squeeze: 'Squeeze', lower: 'Lower slowly', stretch: 'Stretch' };
function applyRep() {
  const e = EXERCISE_BY_ID[state.exercise], r = repAt(state.time); body.pose(MOTIONS[e.id].pose(r.k)); props?.update(body.rig, r.k); $('phase').textContent = PHASE[r.phase]; if (!seeking) $('seek').value = Math.round((state.time % REP_TIME) / REP_TIME * 1000);
  for (const [el, id, a] of live) el.style.transform = `scaleX(${(a * tension(e, id, r.k, r.phase)).toFixed(3)})`; dirty = 2;
}
let wasBack = false, last = 0, slow = 0, frames = 0;
function loop(now) {
  requestAnimationFrame(loop); const raw = (now - last) / 1000, dt = Math.min(0.05, raw); last = now; if (document.hidden) return;
  if (state.view === 'exercise' && state.playing && !seeking) { state.time = (state.time + dt * state.speed) % REP_TIME; applyRep(); }
  stepCamera(dt); if (controls.update()) dirty = 2; paint(); settle(dt); if (dirty <= 0) { frames = slow = 0; return; } dirty--; const back = Math.cos(tween && !tween.free ? tween.b.yaw : controls.getAzimuthalAngle()) < 0; if (back !== wasBack) { wasBack = back; $('front').setAttribute('aria-pressed', !back); $('rear').setAttribute('aria-pressed', back); }
  S.follow(controls.target); S.renderer.render(S.scene, S.camera);
  if (raw < 0.5 && ++frames > 0) { slow += raw; if (frames === 45) { const avg = slow / frames; frames = slow = 0; if (avg > 0.03) ease3d(); } } // slow phone: lower the cost, never the motion
}
let level = 0; function ease3d() { level++; const px = S.renderer.getPixelRatio(); if (level === 1 && px > 1.4) S.renderer.setPixelRatio(1.35); else if (S.key.castShadow) { S.key.castShadow = false; } else if (px > 1) S.renderer.setPixelRatio(1); dirty = 2; }
let size = ''; function resize() { const now = innerWidth + 'x' + innerHeight; if (now === size) return; const first = !size; size = now; if (S) { S.renderer.setSize(innerWidth, innerHeight, false); S.camera.aspect = innerWidth / innerHeight; S.camera.updateProjectionMatrix(); keepAngle = !first; reframe(true); keepAngle = false; } if (state.view !== 'home') setSheet(state.snap); }
function reframe(instant) { if (!body) return; if (state.view === 'muscle') frameMuscle(MUSCLE_BY_ID[state.muscle]); else if (state.view === 'exercise') { frameExercise(state.exercise); applyRep(); } else frameBody($('rear').getAttribute('aria-pressed') === 'true' ? 186 : 14, instant); }

// ------------------------------------------------------------ views, kept in the address so Back works
function go(id) { if (location.hash.slice(1) === id) return; if (state.view === 'muscle' && own(EXERCISE_BY_ID, id)) cameFrom[id] = state.muscle; state.depth++; location.hash = id; }
function route() {
  const id = location.hash.slice(1), prev = state.view, prevEx = state.exercise; $('chip').hidden = true;
  try { if (history.state?.depth >= 0) state.depth = history.state.depth; else history.replaceState({ depth: state.depth }, ''); } catch { /* history is not available in every frame */ }
  if (own(EXERCISE_BY_ID, id)) { state.view = 'exercise'; state.exercise = id; const m = cameFrom[id]; state.from = rankFor(m || '').some((r) => r.exercise.id === id) ? m : musclesFor(id)[0].muscleId; } else if (own(MUSCLE_BY_ID, id)) { state.view = 'muscle'; state.muscle = id; } else state.view = 'home';
  const open = state.view !== 'home', ex = state.view === 'exercise'; document.body.classList.toggle('open', open); $('sheet').hidden = !open; $('back').hidden = !open; $('hint').hidden = open; $('transport').hidden = !ex; $('brand').textContent = open ? '' : 'Muscle atlas';
  if (ex) { $('content').innerHTML = exerciseHTML(EXERCISE_BY_ID[id], MUSCLE_BY_ID[state.from]); live = [...$('content').querySelectorAll('[data-live]')].map((el) => [el, el.dataset.live, EXERCISE_BY_ID[id].activation[el.dataset.live] / 100]); state.time = REP.lift + REP.squeeze + REP.lower; } else if (open) $('content').innerHTML = muscleHTML(MUSCLE_BY_ID[id]);
  $('content').scrollTop = 0; setSheet('mid'); document.title = ex ? EXERCISE_BY_ID[id].name : open ? MUSCLE_BY_ID[id].name : 'Muscle atlas'; if (!body) return;
  const swap = () => { props?.dispose(); props = null; if (ex) { props = buildProps(MOTIONS[id].props); S.scene.add(props.group); frameExercise(id); applyRep(); } else { body.pose(STAND); open ? frameMuscle(MUSCLE_BY_ID[id]) : reframe(); } if (ex !== (prev === 'exercise') && tween) tween.t = Math.max(tween.t, 0.35); paint(); dirty = 3; $('stage').classList.remove('dip'); };
  clearTimeout(route.t); if (!calm && (ex || prev === 'exercise') && !(ex && prevEx === id && prev === 'exercise')) { $('stage').classList.add('dip'); route.t = setTimeout(swap, 150); } else swap();
}
function setSheet(snap, px) { state.snap = snap; const h = state.view === 'home' ? 0 : wide.matches ? 0 : px ?? sheetPx(snap); document.documentElement.style.setProperty('--sheet', h + 'px'); if (wide.matches) $('sheet').style.height = '100%'; else $('sheet').style.height = ''; $('tools').style.visibility = snap === 'tall' && !wide.matches ? 'hidden' : ''; }

// ------------------------------------------------------------ controls
let seeking = false;
const playUI = () => { $('playicon').setAttribute('d', state.playing ? 'M8 5v14M16 5v14' : 'M8 5l11 7-11 7z'); $('play').setAttribute('aria-label', state.playing ? 'Pause' : 'Play'); };
$('play').onclick = () => { state.playing = !state.playing; playUI(); }; playUI();
$('speed').onclick = () => { state.speed = state.speed === 1 ? 0.5 : state.speed === 0.5 ? 0.25 : 1; $('speed').textContent = { 1: '1×', 0.5: '½×', 0.25: '¼×' }[state.speed]; };
$('seek').addEventListener('input', () => { seeking = true; state.playing = false; playUI(); state.time = $('seek').value / 1000 * REP_TIME * 0.9999; if (body) applyRep(); seeking = false; });
$('back').onclick = () => { // the browser's own Back, or one level up when there is nothing to go back to or it is blocked
  const here = location.hash, up = state.view === 'exercise' ? state.from : 'body'; if (state.depth <= 0) { location.hash = up; return; } history.back(); setTimeout(() => { if (location.hash === here) { state.depth = 0; location.hash = up; } }, 350);
};
const side = (rear) => { if (!body) return; const p = controls.target.toArray(), c = tween?.b; if (state.view === 'home') return frameBody(rear ? 186 : 14); const d = c ? c.dist : S.camera.position.distanceTo(controls.target); moveCamera(c ? c.at.toArray() : p, rear ? 190 : 14, 5, { w: 0.1, h: 0.1, d: 0 }); tween.b.dist = d; };
$('front').onclick = () => side(false); $('rear').onclick = () => side(true);
$('xray').onclick = () => { state.xray = !state.xray; $('xray').setAttribute('aria-pressed', state.xray); dirty = 2; };
$('content').addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (b?.dataset.ex) go(b.dataset.ex); else if (b?.dataset.mu) go(b.dataset.mu); });
$('chip').onclick = () => go($('chip').dataset.mu);
{ let y0 = null, h0 = 0, moved = false; const g = $('grab');
  g.addEventListener('pointerdown', (e) => { y0 = e.clientY; h0 = $('sheet').offsetHeight; moved = false; g.setPointerCapture(e.pointerId); $('sheet').classList.add('drag'); });
  g.addEventListener('pointermove', (e) => { if (y0 === null) return; const d = y0 - e.clientY; if (Math.abs(d) > 6) moved = true; document.documentElement.style.setProperty('--sheet', Math.max(90, Math.min(innerHeight * 0.92, h0 + d)) + 'px'); });
  const up = (e) => { if (y0 === null) return; const d = y0 - e.clientY; y0 = null; $('sheet').classList.remove('drag'); if (moved && d < -110 && state.snap === 'mid') return state.view === 'muscle' ? go('body') : setSheet('mid'); setSheet(moved ? (d > 50 ? 'tall' : d < -50 ? 'mid' : state.snap) : state.snap === 'mid' ? 'tall' : 'mid'); };
  g.addEventListener('pointerup', up); g.addEventListener('pointercancel', up); g.addEventListener('click', (e) => { if (e.detail === 0) setSheet(state.snap === 'mid' ? 'tall' : 'mid'); }); }

function results() {
  const q = $('query').value.trim().toLowerCase(), hit = (...s) => !q || s.some((x) => x.toLowerCase().includes(q)); let h = '';
  const li = (id, a, b) => `<li><button data-go="${id}"><span>${esc(a)}</span><small>${esc(b)}</small></button></li>`;
  for (const r of REGIONS) { const m = MUSCLES.filter((x) => x.region === r && hit(x.name, x.latin, r)); if (m.length) h += `<h3>${r}</h3><ul>${m.map((x) => li(x.id, x.name, x.latin.split(',')[0])).join('')}</ul>`; }
  const ex = EXERCISES.filter((e) => hit(e.name, e.equipment)); if (ex.length) h += `<h3>Exercises</h3><ul>${ex.map((e) => li(e.id, e.name, e.equipment)).join('')}</ul>`;
  $('results').innerHTML = h || `<p class="sub">Nothing matches “${esc(q)}”. Try a muscle like “chest” or a machine like “cable”.</p>`;
}
$('find').onclick = () => { $('query').value = ''; results(); $('finder').showModal(); if (!wide.matches) $('query').blur(); $('results').scrollTop = 0; };
$('query').addEventListener('input', results); $('query').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('results').querySelector('button')?.click(); } });
$('results').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { $('finder').close(); go(b.dataset.go); } });
addEventListener('hashchange', route); addEventListener('resize', resize);
addEventListener('keydown', (e) => { if (e.target.matches('input,button') || $('finder').open) return; if (e.key === ' ' && state.view === 'exercise') { e.preventDefault(); $('play').click(); } if (e.key === 'Escape' && state.view !== 'home') $('back').click(); });

function tapping(canvas) {
  let d = null, many = false;
  canvas.addEventListener('pointerdown', (e) => { many = !!d && e.pointerId !== d.id; d = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId }; if (many && tween) tween.free = true; });
  canvas.addEventListener('pointermove', (e) => { if (d && tween && (many || Math.hypot(e.clientX - d.x, e.clientY - d.y) >= 9)) tween.free = true; }); // a finger that turns the body takes over from a camera move
  canvas.addEventListener('wheel', () => { if (tween) tween.free = true; }, { passive: true });
  canvas.addEventListener('pointerup', (e) => {
    const ok = d && !many && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 9 && performance.now() - d.t < 450; d = null; if (!ok) return;
    const find = (ghosts) => body.pick(S.renderer, S.camera, e.clientX, e.clientY, innerWidth, innerHeight, props?.group, ghosts), i = find(false) || find(true); dirty = 2; if (!i) { $('chip').hidden = true; return; } const m = MUSCLES[i - 1];
    if (state.view === 'exercise') { const a = EXERCISE_BY_ID[state.exercise].activation[m.id] || 0; $('chip').textContent = `${m.name}, ${a ? a + '% load' : 'not working'}`; $('chip').dataset.mu = m.id; $('chip').hidden = false; } else go(m.id);
  });
  canvas.addEventListener('pointercancel', () => { d = null; });
}

async function start() {
  route();
  try {
    S = makeStage($('stage'), { ratio: Math.min(devicePixelRatio || 1, 2) });
    body = await loadBody('./', (p) => { $('bar').value = p; });
  } catch (err) {
    console.error(err); body = null; S = null; $('load').firstElementChild.textContent = 'The 3D body could not load'; $('bar').hidden = true; $('loadnote').textContent = 'Reload to try again. You can still use Find to browse the rankings.'; return;
  }
  controls = new OrbitControls(S.camera, $('stage')); Object.assign(controls, { enablePan: false, enableDamping: !calm, dampingFactor: 0.09, minDistance: 0.7, maxDistance: 10, minPolarAngle: 0.35, maxPolarAngle: 1.75, rotateSpeed: 0.75 });
  S.camera.position.set(1, 1, 5); controls.target.set(0, 0.875, 0.03);
  S.scene.add(body.mesh); const floor = new THREE.Mesh(new THREE.CircleGeometry(2.4, 48), new THREE.ShadowMaterial({ opacity: 0.42 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; S.scene.add(floor);
  controls.addEventListener('change', () => { dirty = 2; }); $('stage').addEventListener('webglcontextrestored', () => { S.relight(); dirty = 3; }); tapping($('stage')); body.pose(STAND); resize(); frameBody(14, true); stepCamera(1); route(); $('load').remove(); requestAnimationFrame((t) => { last = t; loop(t); });
  window.atlas = { state, body, S, controls, get tween() { return tween; }, get props() { return props?.group; } };
}
start();
// keeps a copy on the phone, so the app opens without a connection (not available in every frame)
if (import.meta.env.PROD) try { navigator.serviceWorker?.register('./sw.js').catch(() => {}); } catch { /* works online only */ }
