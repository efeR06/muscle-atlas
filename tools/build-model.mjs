// Builds public/body.bin + public/body.json from the Z-Anatomy data package.
// usage: node tools/build-model.mjs <path to releases/1.2.0>
import fs from 'node:fs';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { openAtlas, readChunk } from './load-atlas.mjs';
import { MUSCLES } from '../src/data/muscles.js';

const ROOT = process.argv[2] || process.env.ATLAS_DATA;
if (!ROOT) throw new Error('Pass the path to the unpacked releases/1.2.0 folder of @authorod/svitylo-3d-anatomy-data');
await MeshoptEncoder.ready; await MeshoptSimplifier.ready;

const INERT = 0, BONE = 60, SKIN = 61, FASCIA = 62, NAVEL = 1.03;
const V = (x, y, z) => [x, y, z];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(...a);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// ---------- 1. load every needed structure as its own welded mesh ----------
const atlas = await openAtlas(ROOT);
const byMesh = new Map();
for (const s of atlas.manifest.structures) for (const m of s.meshes || []) byMesh.set(m, s);
const tendonMats = new Set(atlas.manifest.materials.flatMap((x, i) => (['tendon', 'ligament', 'fascia'].includes(x.kind) ? [i] : [])));

const SKIN_KEEP = /^(anterior_notch|antihelix|antitragus|apex_of|auric|cavity_of|concha|crura|cymba|eminentia|fossa_antihel|helix|intertragic|lobule|posterior_auricular|scapha|tragus|triangular_fossa|frontal_region|eyebrow|mastoid_region|occipital_region|parietal_region|temporal_region|buccal|infra_orbital|mental_region|mentolabial|nasal_region|nasolabial|oral_region|angle_of_mouth|labial|philtrum|tubercle_of_upper|orbital_region|parotideo|zygomatic_region|submental|submandibular|dorsum_of|heel_region|lateral_border_of_foot|medial_border_of_foot|metatarsal_region|hallucial|dorsal_surfaces|nail_plate|perionyx|plantar_surfaces|sole|distal_transverse_arch|lateral_part_of_long|medial_part_of_long|proximal_transverse|anterior_region_of_ankle|lateral_malleolus|medial_malleolus|lateral_retro|medial_retro|palm|palmar_surfaces|anterior_region_of_wrist|posterior_region_of_wrist|radial_foveola)/;
const BONE_DROP = /tooth|incisor|molar|canine|cartilage$|cartilage_[lr]$|hyoid|sinus|sesamoid|stapes|incus|malleus|ethmoid|vomer|lacrimal|concha|palatine|frontal_bone|occipital|parietal|sphenoid|temporal|zygomatic|maxilla|mandible|nasal|metatars|metacarp|phalan|(capitate|hamate|lunate|pisiform|scaphoid|trapezium|trapezoid|triquetrum|cuboid|navicular)_bone|cuneiform/;
const INERT_KEEP = /^(external_intercostal|obturator_(internus|externus)|piriformis|quadratus_femoris|.*gemellus|sternohyoid|omohyoid|sternothyroid|scalenus|coracobrachialis|pectoralis_minor|popliteus|flexor_digitorum_longus|flexor_hallucis_longus|tibialis_posterior|serratus_posterior|digastric|anterior_belly|mylohyoid|subclavius)/;
const FASCIA_KEEP = /^(iliotibial_tract|linea_alba)/;

const wanted = (s) => {
  const base = s.id.replace(/^[^.]+\./, ''), n = base.replace(/_[lr]$/, '');
  if (s.system === 'regions') return SKIN_KEEP.test(n) ? { kind: SKIN, n } : null;
  if (s.system === 'skeletal') return BONE_DROP.test(base) ? null : { kind: BONE, n };
  if (s.system !== 'muscular') return null;
  const hits = MUSCLES.filter((m) => m.parts.some((p) => new RegExp(p).test(n)));
  if (hits.length) return { kind: 'muscle', hits, n };
  if (FASCIA_KEEP.test(n)) return { kind: FASCIA, n };
  if (INERT_KEEP.test(n)) return { kind: INERT, n };
  return null;
};

const parts = [];
for (const chunk of atlas.manifest.chunks.filter((c) => ['muscular', 'skeletal', 'regions'].includes(c.system))) {
  const r = await readChunk(atlas, chunk);
  const nv = r.id.getCount(), mid = new Uint16Array(nv), mat = new Uint16Array(nv), e = [];
  for (let i = 0; i < nv; i++) { r.id.getElement(i, e); mid[i] = e[0]; mat[i] = e[1]; }
  const tris = new Map();
  for (let i = 0; i < r.indices.length; i += 3) {
    const k = mid[r.indices[i]]; if (!tris.has(k)) tris.set(k, []);
    tris.get(k).push(r.indices[i], r.indices[i + 1], r.indices[i + 2]);
  }
  for (const [k, idx] of tris) {
    const s = byMesh.get(k), w = s && wanted(s); if (!w) continue;
    const seen = new Map(), pos = [], ten = [], cnt = [], ind = [];
    for (const i of idx) {
      const p = [r.positions[i * 3], r.positions[i * 3 + 1], r.positions[i * 3 + 2]];
      const key = p.map((v) => Math.round(v * 2e4)).join();
      let j = seen.get(key);
      if (j === undefined) { j = pos.length / 3; seen.set(key, j); pos.push(...p); ten.push(0); cnt.push(0); }
      ten[j] += tendonMats.has(mat[i]) ? 1 : 0; cnt[j]++; ind.push(j);
    }
    let cx = 0; for (let i = 0; i < pos.length; i += 3) cx += pos[i]; cx /= pos.length / 3;
    const side = s.side === 'left' ? 'L' : s.side === 'right' ? 'R' : Math.abs(cx) < 0.012 ? 'M' : cx > 0 ? 'L' : 'R';
    parts.push({ ...w, side, id: s.id, pos: new Float32Array(pos), ten: ten.map((t, i) => t / cnt[i]), ind: new Uint32Array(ind) });
  }
}
// hands and feet are covered by skin, so tendons end just inside it
const cover = (x, y, z) => (y > 0.6 ? y < 0.838 && Math.abs(x) > 0.2 : y < 0.085);
for (const p of parts) if (p.kind === 'muscle' || p.kind === INERT) { const o = []; for (let i = 0; i < p.ind.length; i += 3) { if ([0, 1, 2].every((k) => { const v = p.ind[i + k] * 3; return cover(p.pos[v], p.pos[v + 1], p.pos[v + 2]); })) continue; o.push(p.ind[i], p.ind[i + 1], p.ind[i + 2]); } p.ind = new Uint32Array(o); }
for (let i = parts.length - 1; i >= 0; i--) if (!parts[i].ind.length) parts.splice(i, 1);
// the flat front sheets of the obliques cover the abs: open them so the abs can be seen and touched
{ const edge = new Map(); for (const p of parts) if (/^rectus_abdominis/.test(p.n)) for (let i = 0; i < p.pos.length; i += 3) { const b = Math.round(p.pos[i + 1] * 100); edge.set(b, Math.max(edge.get(b) || 0, Math.abs(p.pos[i]))); }
  for (const p of parts) if (/abdominal_oblique|^transversus_abdominis/.test(p.n)) { const o = [], inside = (v) => { const x = Math.abs(p.pos[v * 3]), y = p.pos[v * 3 + 1], z = p.pos[v * 3 + 2]; const b = Math.round(y * 100), e = edge.get(b) ?? (y < 0.9 ? edge.get(90) * 0.8 : 0); return z > 0.07 && x < e - 0.003; };
    for (let i = 0; i < p.ind.length; i += 3) if (![0, 1, 2].some((k) => inside(p.ind[i + k]))) o.push(p.ind[i], p.ind[i + 1], p.ind[i + 2]); p.ind = new Uint32Array(o); } }
// mirrored source meshes are inside out: turn them
for (const p of parts) {
  const at = (i) => [p.pos[i * 3], p.pos[i * 3 + 1], p.pos[i * 3 + 2]]; let vol = 0; const c = [0, 0, 0], n = p.pos.length / 3; for (let i = 0; i < p.pos.length; i++) c[i % 3] += p.pos[i] / n;
  if (p.kind === SKIN) { const s = Math.sign(c[0]) || 1; if (c[1] > 1.3) c.splice(0, 3, 0, 1.585, 0.05); else if (c[1] > 0.5) c.splice(0, 3, s * 0.268, c[1] > 0.835 ? c[1] : c[1], 0.075 + Math.max(0, 0.83 - c[1]) * 0.38); else c.splice(0, 3, s * (0.08 + Math.max(0, c[2] - 0.06) * 0.2), c[1] > 0.06 ? c[1] : 0.03, c[1] > 0.06 ? 0.012 : c[2]); }
  for (let i = 0; i < p.ind.length; i += 3) vol += dot(sub(at(p.ind[i]), c), cross(sub(at(p.ind[i + 1]), c), sub(at(p.ind[i + 2]), c)));
  p.vol = vol; if (vol < 0) for (let i = 0; i < p.ind.length; i += 3) [p.ind[i + 1], p.ind[i + 2]] = [p.ind[i + 2], p.ind[i + 1]];
}
// skin patches become one surface so the shading has no seams
{ const skin = parts.filter((p) => p.kind === SKIN), seen = new Map(), pos = [], ind = [], dup = new Set(); for (const p of skin) { const map = []; for (let i = 0; i < p.pos.length; i += 3) { const key = [0, 1, 2].map((k) => Math.round(p.pos[i + k] * 4000)).join(); if (!seen.has(key)) { seen.set(key, pos.length / 3); pos.push(p.pos[i], p.pos[i + 1], p.pos[i + 2]); } map.push(seen.get(key)); } for (let i = 0; i < p.ind.length; i += 3) { const t = [map[p.ind[i]], map[p.ind[i + 1]], map[p.ind[i + 2]]]; if (new Set(t).size < 3) continue; const k = [...t].sort((a, b) => a - b).join(); if (dup.has(k)) continue; dup.add(k); ind.push(...t); } }
  for (const p of skin) parts.splice(parts.indexOf(p), 1); parts.push({ kind: SKIN, n: 'skin', side: 'M', id: 'skin', pos: new Float32Array(pos), ten: new Array(pos.length / 3).fill(0), ind: new Uint32Array(ind) }); }
console.log('structures kept', parts.length, 'triangles', parts.reduce((a, p) => a + p.ind.length / 3, 0));

// ---------- 2. joints from the bones ----------
const boneParts = parts.filter((p) => p.kind === BONE);
const verts = (re, side) => { const out = []; for (const p of boneParts) if (re.test(p.n) && (!side || p.side === side)) for (let i = 0; i < p.pos.length; i += 3) out.push([p.pos[i], p.pos[i + 1], p.pos[i + 2]]); if (!out.length) throw new Error('no bone ' + re); return out; };
const mean = (a) => { const s = [0, 0, 0]; for (const p of a) for (let k = 0; k < 3; k++) s[k] += p[k] / a.length; return s; };
const solve = (A, b) => { const n = b.length; for (let i = 0; i < n; i++) { let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r; [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]]; for (let r = 0; r < n; r++) if (r !== i) { const f = A[r][i] / A[i][i]; for (let c = i; c < n; c++) A[r][c] -= f * A[i][c]; b[r] -= f * b[i]; } } return b.map((v, i) => v / A[i][i]); };
const sphere = (pts) => { const A = Array.from({ length: 4 }, () => [0, 0, 0, 0]), b = [0, 0, 0, 0]; for (const p of pts) { const r = [...p, 1], d = dot(p, p); for (let i = 0; i < 4; i++) { b[i] += r[i] * d; for (let j = 0; j < 4; j++) A[i][j] += r[i] * r[j]; } } const s = solve(A, b), c = [s[0] / 2, s[1] / 2, s[2] / 2]; return { c, r: Math.sqrt(s[3] + dot(c, c)) }; };
// robust fit: refit on the points that lie near the fitted sphere
const ball = (pts) => { let f = sphere(pts); for (let i = 0; i < 8; i++) { const near = pts.filter((p) => Math.abs(len(sub(p, f.c)) - f.r) < f.r * 0.15); if (near.length < 30) break; f = sphere(near); } return f; };

const J = [];            // {name,parent,pos}
const joint = (name, parent, pos) => { J.push({ name, parent, pos }); };
const mid = (y, z) => V(0, y, z);
joint('pelvis', null, mid(0.86, 0.035));
joint('spine1', 'pelvis', mid(0.985, 0.03));
joint('spine2', 'spine1', mid(1.065, 0.03));
joint('chest', 'spine2', mid(1.145, 0.025));
joint('neck', 'chest', mid(1.445, 0.02));
joint('head', 'neck', mid(1.548, 0.035));
for (const S of ['L', 'R']) {
  const s = S === 'L' ? 1 : -1, sx = (p) => p[0] * s;
  const cl = verts(/^clavicle/, S), hu = verts(/^humerus/, S), fe = verts(/^femur/, S), sc = verts(/^scapula/, S);
  const sorted = [...cl].sort((a, b) => sx(a) - sx(b)), k = Math.ceil(cl.length * 0.06);
  const SC = mean(sorted.slice(0, k)), AC = mean(sorted.slice(-k));
  const hTop = Math.max(...hu.map((p) => p[1])), GH = ball(hu.filter((p) => p[1] > hTop - 0.04 && sx(p) < Math.min(...hu.filter((q) => q[1] > hTop - 0.04).map(sx)) + 0.03));
  const hBot = Math.min(...hu.map((p) => p[1])), low = hu.filter((p) => p[1] < hBot + 0.022), EL = mean(low);
  const fTop = Math.max(...fe.map((p) => p[1])), hp = fe.filter((p) => p[1] > fTop - 0.05 && sx(p) < Math.min(...fe.filter((q) => q[1] > fTop - 0.05).map(sx)) + 0.04), HIP = ball(hp);
  const fBot = Math.min(...fe.map((p) => p[1])), KN = mean(fe.filter((p) => p[1] < fBot + 0.035)); KN[1] = fBot + 0.022;
  const ta = verts(/^talus/, S), AN = mean(ta); AN[1] = Math.max(...ta.map((p) => p[1])) - 0.012;
  const ra = verts(/^radius/, S), rBot = Math.min(...ra.map((p) => p[1])), ul = verts(/^ulna/, S);
  const WR = mean([...ra, ...ul].filter((p) => p[1] < rBot + 0.012)); WR[1] = rBot - 0.004;
  console.log(S, 'hip r', HIP.r.toFixed(4), 'shoulder r', GH.r.toFixed(4));
  joint('clav' + S, 'chest', SC);
  joint('scap' + S, 'clav' + S, AC);
  joint('armH' + S, 'scap' + S, GH.c);   // half-rotation helpers keep volume at big angles
  joint('arm' + S, 'scap' + S, GH.c);
  joint('elbowH' + S, 'arm' + S, EL);
  joint('fore' + S, 'arm' + S, EL);
  for (const k of [1, 2, 3]) joint('twist' + k + S, 'fore' + S, EL.map((v, i) => v + (WR[i] - v) * k / 3.2)); // pronation is shared along the forearm
  joint('hand' + S, 'fore' + S, WR);
  joint('fingA' + S, 'hand' + S, V(s * 0.268, 0.772, 0.094));
  joint('fingB' + S, 'fingA' + S, V(s * 0.27, 0.739, 0.112));
  joint('thumb' + S, 'hand' + S, V(s * 0.29, 0.836, 0.088));
  joint('hipH' + S, 'pelvis', HIP.c);
  joint('thigh' + S, 'pelvis', HIP.c);
  joint('kneeH' + S, 'thigh' + S, KN);
  joint('shin' + S, 'thigh' + S, KN);
  joint('foot' + S, 'shin' + S, AN);
  joint('toes' + S, 'foot' + S, V(s * 0.095, 0.016, 0.125));
}
const JI = Object.fromEntries(J.map((j, i) => [j.name, i]));
for (const j of J) if (/L$|^(pelvis|spine|chest|neck|head)/.test(j.name)) console.log(j.name.padEnd(8), j.pos.map((v) => v.toFixed(3)).join(' '));

// ---------- 3. which joints each tissue may follow ----------
const AX = ['pelvis', 'spine1', 'spine2', 'chest', 'neck', 'head'];
const FOLLOW = {
  scm: 'chest clav neck head', 'neck-ext': 'chest scap neck head', 'traps-upper': 'chest neck head scap clav', 'traps-mid': 'chest neck scap', 'traps-lower': 'chest scap spine2',
  'delt-front': 'clav arm', 'delt-side': 'scap arm', 'delt-rear': 'scap arm', supraspinatus: 'scap arm', infraspinatus: 'scap arm', subscapularis: 'scap arm',
  'pec-upper': 'chest clav arm', 'pec-mid': 'chest arm', 'pec-lower': 'chest arm', serratus: 'chest scap', lats: 'pelvis spine1 spine2 chest arm', 'teres-major': 'scap arm', rhomboids: 'chest scap',
  erectors: 'pelvis spine1 spine2 chest', ql: 'pelvis spine1 spine2 chest', 'biceps-long': 'scap arm fore', 'biceps-short': 'scap arm fore', brachialis: 'arm fore', brachioradialis: 'arm fore',
  'triceps-long': 'scap arm fore', 'triceps-lateral': 'arm fore', 'triceps-medial': 'arm fore', 'forearm-flexors': 'arm fore hand', 'forearm-extensors': 'arm fore hand',
  'abs-upper': 'pelvis spine1 spine2 chest', 'abs-lower': 'pelvis spine1 spine2 chest', obliques: 'pelvis spine1 spine2 chest', 'deep-core': 'pelvis spine1 spine2 chest',
  'glute-max': 'pelvis thigh', 'glute-med': 'pelvis thigh', tfl: 'pelvis thigh', 'hip-flexors': 'pelvis spine1 spine2 thigh', adductors: 'pelvis thigh shin', 'adductor-magnus': 'pelvis thigh',
  'rectus-femoris': 'pelvis thigh shin', 'vastus-lateralis': 'thigh shin', 'vastus-medialis': 'thigh shin', 'vastus-intermedius': 'thigh shin', sartorius: 'pelvis thigh shin',
  'biceps-femoris': 'pelvis thigh shin', 'inner-hamstrings': 'pelvis thigh shin', gastrocnemius: 'thigh shin foot', soleus: 'shin foot', tibialis: 'shin foot toes', peroneals: 'shin foot',
};
const inertFollow = (n) => /intercostal|serratus_post/.test(n) ? 'chest' : /hyoid|scalen|thyroid|digas|belly/.test(n) ? 'chest neck head' : /coraco/.test(n) ? 'scap arm' : /pectoralis_minor|subclav/.test(n) ? 'chest scap' : /popliteus/.test(n) ? 'thigh shin' : /flexor_|tibialis/.test(n) ? 'shin foot toes' : /iliotibial/.test(n) ? 'pelvis thigh shin' : /linea/.test(n) ? 'pelvis spine1 spine2 chest' : 'pelvis thigh';
const boneJoint = (p) => {
  const S = p.side, n = p.n;
  if (/clavicle/.test(n)) return 'clav' + S; if (/scapula/.test(n)) return 'scap' + S; if (/humerus/.test(n)) return 'arm' + S;
  if (/ulna/.test(n)) return 'fore' + S; if (/radius/.test(n)) return 'fore' + S; if (/femur/.test(n)) return 'thigh' + S; if (/patella/.test(n)) return 'kneeH' + S;
  if (/tibia|fibula/.test(n)) return 'shin' + S; if (/talus|calcaneus/.test(n)) return 'foot' + S; if (/hip_bone|sacrum|coccyx/.test(n)) return 'pelvis';
  if (/rib|stern|xiph/.test(n)) return 'chest';
  return null; // vertebrae follow their height
};
// spine blend by height
const AY = [0.985, 1.065, 1.145, 1.445, 1.548], AB = [0.03, 0.03, 0.035, 0.035, 0.02];
const axial = (y) => { const up = AY.map((a, i) => smooth(a - AB[i], a + AB[i], y)); const w = []; for (let i = 0; i < 6; i++) w.push((i ? up[i - 1] : 1) * (i < 5 ? 1 - up[i] : 1)); const t = w.reduce((a, b) => a + b); return w.map((v) => v / t); };

const sample = {};
for (const p of boneParts) { const j = boneJoint(p); const key = j || 'axial'; const step = Math.max(1, Math.floor(p.pos.length / 3 / 260)); (sample[key] ??= []); for (let i = 0; i < p.pos.length; i += 3 * step) sample[key].push([p.pos[i], p.pos[i + 1], p.pos[i + 2]]); }
for (const S of ['L', 'R']) { const s = S === 'L' ? 1 : -1; sample['hand' + S] = [V(s * 0.262, 0.835, 0.076), V(s * 0.25, 0.8, 0.08), V(s * 0.275, 0.8, 0.08), V(s * 0.26, 0.76, 0.095), V(s * 0.3, 0.8, 0.1), V(s * 0.28, 0.72, 0.12)]; sample['toes' + S] = [V(s * 0.08, 0.02, 0.16), V(s * 0.11, 0.02, 0.15), V(s * 0.135, 0.015, 0.14)]; for (let z = 0.05; z < 0.12; z += 0.015) for (const x of [0.075, 0.1, 0.12]) sample['foot' + S].push(V(s * x, 0.035, z)); }
const near = (p, set) => { let m = 1e9; for (const q of set) { const d = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2; if (d < m) m = d; } return Math.sqrt(m); };

function weightsFor(p, follow) {
  const n = p.pos.length / 3, W = Array.from({ length: n }, () => new Float32Array(J.length));
  const names = follow.split(' '), ax = names.filter((x) => AX.includes(x)), limb = names.filter((x) => !AX.includes(x));
  for (let i = 0; i < n; i++) {
    const v = [p.pos[i * 3], p.pos[i * 3 + 1], p.pos[i * 3 + 2]], S = p.side === 'M' ? (v[0] >= 0 ? 'L' : 'R') : p.side;
    const raw = [];
    if (ax.length) {
      const d = Math.min(ax.includes('pelvis') ? near(v, sample.pelvis) : 9, near(v, sample.axial), ax.includes('chest') ? near(v, sample.chest) : 9);
      raw.push(['*', limb.length ? 1 / (d + 0.004) ** 4 : 1]);
    }
    for (const l of limb) raw.push([l + S, 1 / (near(v, sample[l + S]) + 0.004) ** 4]);
    const tot = raw.reduce((a, r) => a + r[1], 0);
    for (const [k, w] of raw) {
      if (k !== '*') { W[i][JI[k]] += w / tot; continue; }
      const a = axial(v[1]); let t = 0; const keep = a.map((x, q) => (ax.includes(AX[q]) ? x : 0)); t = keep.reduce((x, y) => x + y, 0);
      if (t < 1e-4) { const q = AX.indexOf(v[1] < 1.1 ? ax[0] : ax[ax.length - 1]); keep[q] = 1; t = 1; }
      keep.forEach((x, q) => { W[i][q] += (w / tot) * (x / t); });
    }
  }
  // smooth over the surface
  const adj = Array.from({ length: n }, () => new Set());
  for (let i = 0; i < p.ind.length; i += 3) { const [a, b, c] = [p.ind[i], p.ind[i + 1], p.ind[i + 2]]; adj[a].add(b).add(c); adj[b].add(a).add(c); adj[c].add(a).add(b); }
  let cur = W; const it = Math.min(14, 4 + Math.round(Math.sqrt(n) / 6));
  for (let k = 0; k < it; k++) { const nx = cur.map((w, i) => { const o = new Float32Array(J.length); const a = adj[i]; for (const j of a) for (let q = 0; q < o.length; q++) o[q] += cur[j][q]; const f = a.size ? 0.6 / a.size : 0; for (let q = 0; q < o.length; q++) o[q] = o[q] * f + w[q] * (a.size ? 0.4 : 1); return o; }); cur = nx; }
  return cur;
}
// forearm tissue turns gradually with the hand
function spread(p, W, S) {
  const A = J[JI['fore' + S]].pos, d = sub(J[JI['hand' + S]].pos, A), L = dot(d, d), f = JI['fore' + S];
  W.forEach((w, i) => { if (!w[f]) return; const t = clamp01((dot(sub([p.pos[i * 3], p.pos[i * 3 + 1], p.pos[i * 3 + 2]], A), d) / L - 0.08) / 0.84) * 3, k = Math.min(2, Math.floor(t)), q = t - k, m = w[f]; w[f] = 0; const at = (j) => (j ? JI['twist' + j + S] : f); w[at(k)] += m * (1 - q); w[at(k + 1)] += m * q; });
}
const HALF = [['scap', 'arm', 'armH'], ['clav', 'arm', 'armH'], ['chest', 'arm', 'armH'], ['arm', 'fore', 'elbowH'], ['pelvis', 'thigh', 'hipH'], ['thigh', 'shin', 'kneeH']];
const jn = (b, S) => (AX.includes(b) ? b : b + S);
function halve(W, S) { for (const w of W) for (const [a, b, h] of HALF) { const A = JI[jn(a, S)], B = JI[jn(b, S)], m = Math.min(w[A], w[B]); if (m > 0.004) { w[A] -= m; w[B] -= m; w[JI[h + S]] += 2 * m; } } }

function skinWeights(p) {
  const n = p.pos.length / 3, W = [];
  for (let i = 0; i < n; i++) {
    const [x, y, z] = [p.pos[i * 3], p.pos[i * 3 + 1], p.pos[i * 3 + 2]], S = x >= 0 ? 'L' : 'R', ax = Math.abs(x), w = new Float32Array(J.length);
    if (y > 1.35) { const h = smooth(1.485, 1.53, y + (z - 0.06) * 0.25); w[JI.head] = h; w[JI.neck] = 1 - h; }
    else if (y > 0.6) {
      const thumb = smooth(0.285, 0.302, ax + (y < 0.79 ? -0.012 : 0) - Math.max(0, 0.79 - y) * 1.2) * smooth(0.074, 0.088, z);
      const down = Math.hypot(0, 0.772 - y, z - 0.094) * Math.sign(0.772 - y), a = (1 - thumb) * smooth(-0.01, 0.012, down), b = smooth(0.028, 0.048, down);
      const wr = 1 - smooth(-0.014, 0.018, y - J[JI['hand' + S]].pos[1]);
      w[JI['thumb' + S]] = thumb * wr; w[JI['fingB' + S]] = a * b * wr; w[JI['fingA' + S]] = a * (1 - b) * wr; w[JI['hand' + S]] = (1 - thumb) * (1 - smooth(-0.01, 0.012, down)) * wr; w[JI['twist3' + S]] = 1 - wr;
    } else { const t = smooth(0.112, 0.138, z), sh = smooth(0.075, 0.125, y); w[JI['toes' + S]] = t * (1 - sh); w[JI['shin' + S]] = sh; w[JI['foot' + S]] = (1 - t) * (1 - sh); }
    W.push(w);
  }
  return W;
}

// ---------- 4. simplify, fibre direction, weights ----------
const RATIO = (p) => { const t = p.ind.length / 3; const target = p.kind === BONE ? (/rib|vertebra/.test(p.n) ? 260 : /scapula|hip_bone|sacrum/.test(p.n) ? 900 : 500) : p.kind === SKIN ? t : p.kind === INERT ? (/intercostal/.test(p.n) ? 3000 : 400) : /serratus_anterior|latissimus|external_abd/.test(p.n) ? 3400 : /internal_abd|transversus_abd/.test(p.n) ? 1400 : /rectus_abd/.test(p.n) ? 3400 : /gluteus_max|deltoid|pectoralis|trapezius|vastus|rectus_fem/.test(p.n) ? 2300 : 950; return Math.min(1, target / t); };
const PCA = (pts) => { const c = mean(pts), C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]; for (const p of pts) { const d = sub(p, c); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i][j] += d[i] * d[j]; } const mul = (v) => C.map((r) => dot(r, v)); let a = norm([0.3, 1, 0.2]); for (let i = 0; i < 60; i++) a = norm(mul(a)); let b = norm(cross(a, [0.37, 0.21, 0.9])); for (let i = 0; i < 60; i++) { b = mul(b); const k = dot(a, b); b = norm(b.map((v, q) => v - k * a[q])); } return { c, a, b, n: cross(a, b) }; };
const FAN = /deltoid|pectoralis_major|trapezius|latissimus|gluteus|infraspin|subscap|temporalis|adductor_magnus/;

const out = { P: [], N: [], M: [], T: [], B: [], F: [], W: [], I: [] };
const stats = {};
for (const p of parts) {
  const target = Math.max(60, Math.floor(p.ind.length / 3 * RATIO(p)) * 3);
  if (target < p.ind.length) p.ind = MeshoptSimplifier.simplify(p.ind, p.pos, 3, target, 0.02, [])[0];
  const used = new Map(), map = []; const ind = Array.from(p.ind, (i) => { if (!used.has(i)) { used.set(i, map.length); map.push(i); } return used.get(i); });
  p.pos = new Float32Array(map.flatMap((i) => [p.pos[i * 3], p.pos[i * 3 + 1], p.pos[i * 3 + 2]])); p.ten = map.map((i) => p.ten[i]); p.ind = ind;
  const n = map.length, pt = (i) => [p.pos[i * 3], p.pos[i * 3 + 1], p.pos[i * 3 + 2]];
  const N = Array.from({ length: n }, () => [0, 0, 0]);
  for (let i = 0; i < ind.length; i += 3) { const a = pt(ind[i]), f = cross(sub(pt(ind[i + 1]), a), sub(pt(ind[i + 2]), a)); for (let k = 0; k < 3; k++) for (let q = 0; q < 3; q++) N[ind[i + k]][q] += f[q]; }
  let W;
  if (p.kind === BONE) { const j = boneJoint(p); W = Array.from({ length: n }, () => { const w = new Float32Array(J.length); if (j) w[JI[j]] = 1; else axial(mean(Array.from({ length: n }, (_, i) => pt(i)))[1]).forEach((v, q) => { w[q] = v; }); return w; }); if (/ulna|radius/.test(p.n)) spread(p, W, p.side); }
  else if (p.kind === SKIN) W = skinWeights(p);
  else { W = weightsFor(p, p.kind === 'muscle' ? FOLLOW[p.hits[0].id] : inertFollow(p.n)); if (p.side !== 'M') { halve(W, p.side); spread(p, W, p.side); } }
  const pts = Array.from({ length: n }, (_, i) => pt(i)), ax = PCA(pts), al = pts.map((q) => dot(sub(q, ax.c), ax.a)), lo = Math.min(...al), hi = Math.max(...al);
  let fib;
  if (FAN.test(p.n)) {
    const S = p.side, limb = JI[(/gluteus|adductor/.test(p.n) ? 'thigh' : /trapezius/.test(p.n) ? 'scap' : 'arm') + S]; const order = pts.map((_, i) => i).sort((a, b) => W[b][limb] - W[a][limb]); const ins = mean(order.slice(0, Math.max(6, n >> 4)).map((i) => pts[i]));
    const dir = norm(sub(ax.c, ins)), nn = norm(sub(ax.n, dir.map((v) => v * dot(ax.n, dir)))), sd = cross(nn, dir); const reach = Math.max(...pts.map((q) => len(sub(q, ins)))) * 0.6;
    fib = pts.map((q) => { const d = sub(q, ins); return [Math.atan2(dot(d, sd), Math.max(0.004, dot(d, dir))) * reach, dot(d, nn)]; });
  } else fib = pts.map((q) => { const d = sub(q, ax.c); return [dot(d, ax.b), dot(d, ax.n)]; });
  const base = out.P.length / 3;
  for (let i = 0; i < n; i++) {
    const y = p.pos[i * 3 + 1]; let id = p.kind;
    if (p.kind === 'muscle') { const h = p.hits.find((m) => !m.split || (m.split === 'above') === (y > NAVEL)) || p.hits[0]; id = MUSCLES.indexOf(h) + 1; }
    out.P.push(...pt(i)); out.N.push(...norm(N[i])); out.M.push(id); out.T.push(p.kind === FASCIA ? 1 : p.ten[i]); const t = (al[i] - lo) / (hi - lo || 1);
    out.B.push(p.kind === 'muscle' ? (1 - p.ten[i]) * Math.sin(Math.PI * clamp01(t)) ** 0.7 : p.kind === FASCIA ? 0.9 : 0); out.F.push(...fib[i]); out.W.push(W[i]);
  }
  for (const i of ind) out.I.push(i + base);
  const key = p.kind === 'muscle' ? 'muscle' : { [INERT]: 'inert', [BONE]: 'bone', [SKIN]: 'skin', [FASCIA]: 'fascia' }[p.kind]; stats[key] = (stats[key] || 0) + ind.length / 3;
}
console.log('triangles', stats, 'vertices', out.P.length / 3);

// ---------- 5. quantise, reorder, compress ----------
let I = new Uint32Array(out.I); const nv = out.P.length / 3;
const [remap, unique] = MeshoptEncoder.reorderMesh(I, true, true);
const LO = -0.4, SPAN = 2.2;
const A = new Uint8Array(unique * 8), B = new Uint8Array(unique * 4), C = new Uint8Array(unique * 4), D = new Uint8Array(unique * 4), F = new Uint8Array(unique * 4);
const Av = new DataView(A.buffer), Fv = new DataView(F.buffer);
for (let i = 0; i < nv; i++) {
  const o = remap[i]; if (o === 0xffffffff) continue;
  for (let k = 0; k < 3; k++) Av.setUint16(o * 8 + k * 2, Math.round((out.P[i * 3 + k] - LO) / SPAN * 65535), true);
  A[o * 8 + 6] = out.M[i]; A[o * 8 + 7] = Math.round(out.T[i] * 255);
  for (let k = 0; k < 3; k++) B[o * 4 + k] = Math.round(out.N[i * 3 + k] * 127) & 255; B[o * 4 + 3] = Math.round(clamp01(out.B[i]) * 255);
  const top = Array.from(out.W[i]).map((w, j) => [w, j]).sort((a, b) => b[0] - a[0]).slice(0, 4), t = top.reduce((a, x) => a + x[0], 0); let left = 255;
  for (let k = 3; k >= 0; k--) { const q = k ? Math.round(top[k][0] / t * 255) : left; left -= q; C[o * 4 + k] = q ? top[k][1] : 0; D[o * 4 + k] = q; }
  for (let k = 0; k < 2; k++) Fv.setInt16(o * 4 + k * 2, Math.max(-32767, Math.min(32767, Math.round(out.F[i * 2 + k] * 5e4))), true);
}
const streams = [[A, 8], [B, 4], [C, 4], [D, 4], [F, 4]].map(([buf, st]) => ({ enc: MeshoptEncoder.encodeVertexBuffer(buf, unique, st), stride: st }));
const idxEnc = MeshoptEncoder.encodeIndexBuffer(new Uint8Array(I.buffer), I.length, 4);
const all = [...streams.map((s) => s.enc), idxEnc]; let off = 0; const meta = all.map((e) => { const r = { offset: off, bytes: e.length }; off += e.length + ((4 - e.length % 4) % 4); return r; });
const bin = new Uint8Array(off); all.forEach((e, i) => bin.set(e, meta[i].offset));
fs.mkdirSync('public', { recursive: true }); fs.writeFileSync('public/body.bin', bin);
const muscleInfo = MUSCLES.map((m, i) => { const lo = [9, 9, 9], hi = [-9, -9, -9]; for (let v = 0; v < nv; v++) if (out.M[v] === i + 1 && out.P[v * 3] >= 0) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], out.P[v * 3 + k]); hi[k] = Math.max(hi[k], out.P[v * 3 + k]); } if (lo[0] > 8) throw new Error('empty muscle ' + m.id); return { id: m.id, center: lo.map((v, k) => +((v + hi[k]) / 2).toFixed(4)), size: +len(sub(hi, lo)).toFixed(4) }; });
fs.writeFileSync('public/body.json', JSON.stringify({ bytes: bin.length, vertices: unique, indices: I.length, lo: LO, span: SPAN, streams: streams.map((s, i) => ({ ...meta[i], stride: s.stride })), index: meta[5], joints: J.map((j) => ({ ...j, pos: j.pos.map((v) => +v.toFixed(5)) })), muscles: muscleInfo }));
console.log('body.bin', (bin.length / 1e6).toFixed(2), 'MB, vertices', unique, 'triangles', I.length / 3);
