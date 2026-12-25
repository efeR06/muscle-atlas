// Loads the packed body and draws it: one skinned mesh, one draw call,
// with a small per-muscle table that sets heat, fade and swell.
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { Rig } from './rig.js';

export const ID = { INERT: 0, BONE: 60, SKIN: 61, FASCIA: 62 };

const COMMON = /* glsl */`
  attribute float aId; attribute float aTendon; attribute float aBelly; attribute vec2 aFib;
  uniform sampler2D uTable;
  varying float vHeat; varying float vFade; varying float vPick; varying float vTendon; varying vec2 vFib; varying float vKind; varying float vId;
`;
const VERT = /* glsl */`
  vec4 row = texelFetch(uTable, ivec2(int(aId + 0.5), 0), 0);
  vHeat = row.r; vFade = row.g; vPick = row.b; vTendon = aTendon; vFib = aFib; vId = aId;
  vKind = aId > 61.5 ? 3.0 : aId > 60.5 ? 2.0 : aId > 59.5 ? 1.0 : 0.0;
  transformed += objectNormal * aBelly * (0.55 + row.a) * 0.0045;
`;
const DITHER = /* glsl */`
  float bayer(vec2 p) { ivec2 i = ivec2(mod(p, 4.0)); int k = i.x + i.y * 4;
    float m[16] = float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.); return (m[k] + 0.5) / 16.0; }
`;

// WebAssembly normally; plain JavaScript where the page is not allowed to use it
const decoder = () => MeshoptDecoder.ready.then(() => MeshoptDecoder, async () => (await import('../node_modules/meshoptimizer/meshopt_decoder_reference.js')).MeshoptDecoder);
async function bytes(url, total, onProgress) {
  const r = await fetch(url); if (!r.ok) throw new Error(url + ' ' + r.status); if (!r.body || !onProgress) return r.arrayBuffer();
  const out = new Uint8Array(total), rd = r.body.getReader(); let at = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; if (at + value.length > total) throw new Error('unexpected size'); out.set(value, at); at += value.length; onProgress(at / total); }
  if (at !== total) throw new Error('incomplete download'); return out.buffer;
}

export async function loadBody(base = '', onProgress) {
  const meta = await fetch(base + 'body.json').then((r) => { if (!r.ok) throw new Error('body.json ' + r.status); return r.json(); });
  const [buf, dec0] = await Promise.all([bytes(base + 'body.bin', meta.bytes, onProgress), decoder()]);
  const n = meta.vertices, dec = meta.streams.map((s) => { const o = new Uint8Array(n * s.stride); dec0.decodeVertexBuffer(o, n, s.stride, new Uint8Array(buf, s.offset, s.bytes)); return o; });
  const ib = new Uint8Array(meta.indices * 4); dec0.decodeIndexBuffer(ib, meta.indices, 4, new Uint8Array(buf, meta.index.offset, meta.index.bytes));
  const q = new Uint16Array(dec[0].buffer), pos = new Float32Array(n * 3), id = new Uint8Array(n), ten = new Uint8Array(n), nor = new Int8Array(n * 3), bel = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) { pos[i * 3 + k] = q[i * 4 + k] / 65535 * meta.span + meta.lo; nor[i * 3 + k] = (dec[1][i * 4 + k] << 24) >> 24; }
    id[i] = dec[0][i * 8 + 6]; ten[i] = dec[0][i * 8 + 7]; bel[i] = dec[1][i * 4 + 3];
  }
  const g = new THREE.BufferGeometry(), at = (name, arr, size, norm) => g.setAttribute(name, new THREE.BufferAttribute(arr, size, norm));
  at('position', pos, 3); at('normal', nor, 3, true); at('aId', id, 1); at('aTendon', ten, 1, true); at('aBelly', bel, 1, true);
  at('skinIndex', dec[2], 4); at('skinWeight', dec[3], 4, true); at('aFib', new Int16Array(dec[4].buffer), 2);
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(ib.buffer), 1));
  return new Body(meta, g);
}

export class Body {
  constructor(meta, geometry) {
    this.meta = meta; this.rig = new Rig(meta.joints);
    this.table = new Float32Array(64 * 4); for (let i = 0; i < 64; i++) this.table[i * 4 + 1] = 1;
    this.tex = new THREE.DataTexture(this.table, 64, 1, THREE.RGBAFormat, THREE.FloatType); this.tex.needsUpdate = true;
    this.uniforms = { uTable: { value: this.tex }, uFocus: { value: 0 }, uTime: { value: 0 } };
    this.material = this.makeMaterial();
    this.mesh = new THREE.SkinnedMesh(geometry, this.material); this.mesh.frustumCulled = false;
    this.bones = meta.joints.map((j) => { const b = new THREE.Bone(); b.position.fromArray(j.pos); this.mesh.add(b); return b; });
    this.mesh.updateMatrixWorld(true); this.mesh.bind(new THREE.Skeleton(this.bones)); this.mesh.castShadow = true; this.mesh.receiveShadow = true;
    this.depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); this.mesh.customDepthMaterial = this.depth;
    this.pickMaterial = this.makePick(); this.pickTarget = new THREE.WebGLRenderTarget(5, 5, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  }

  makeMaterial() {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.52, metalness: 0.0, color: 0xffffff, side: THREE.DoubleSide });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.uniforms);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + COMMON).replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', /* glsl */`#include <common>
        varying float vHeat; varying float vFade; varying float vPick; varying float vTendon; varying vec2 vFib; varying float vKind; varying float vId;
        uniform float uFocus; uniform float uTime; ${DITHER}
        float h1(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + vec2(1, 1)), f.x), f.y); }
        vec3 heat(float h) { vec3 a = vec3(0.86, 0.42, 0.10), b = vec3(0.90, 0.19, 0.04), c = vec3(0.80, 0.025, 0.03); return h < 0.5 ? mix(a, b, h * 2.0) : mix(b, c, h * 2.0 - 1.0); }`)
        .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        if (vFade < 0.99 && bayer(gl_FragCoord.xy) > vFade) discard;
        vec2 fc = vFib / 50.0;                       // millimetres across the fibres
        float px = max(fwidth(fc.x), fwidth(fc.y));
        float vis = 1.0 - smoothstep(0.35, 1.5, px);
        float vis2 = 1.0 - smoothstep(1.6, 5.0, px);
        float fine = (vn(fc * 0.85) - 0.5) * vis, broad = (vn(fc * 0.22 + 7.0) - 0.5) * vis2, streak = fine * 0.75 + broad * 0.7;
        vec3 flesh = vec3(0.108, 0.113, 0.128) * (1.0 + streak * 0.85);
        vec3 tendon = vec3(0.215, 0.213, 0.212) * (1.0 + streak * 0.25);
        vec3 base = mix(flesh, tendon, smoothstep(0.25, 0.85, vTendon));
        if (vKind > 2.5) base = vec3(0.16, 0.16, 0.168) * (1.0 + streak * 0.2);
        else if (vKind > 1.5) base = vec3(0.062, 0.065, 0.074);
        else if (vKind > 0.5) base = vec3(0.17, 0.165, 0.155);
        float hv = clamp(vHeat, 0.0, 1.0), hm = smoothstep(0.03, 0.42, hv) * (1.0 - 0.55 * smoothstep(0.3, 0.9, vTendon));
        vec3 hot = heat(smoothstep(0.1, 0.95, hv));
        diffuseColor.rgb = mix(base, hot * (0.6 + streak * 0.55), hm);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.90, 0.84), vPick * 0.0);`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = vKind > 1.5 && vKind < 2.5 ? 0.62 : mix(0.5 - streak * 0.25, 0.42, vTendon);`)
        .replace('#include <emissivemap_fragment>', /* glsl */`#include <emissivemap_fragment>
        float ndv = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
        totalEmissiveRadiance += hot * hm * (0.04 + 0.20 * hv) * (0.75 + streak * 0.8);
        totalEmissiveRadiance += vPick * (vec3(1.0, 0.42, 0.12) * 0.12 + vec3(1.0, 0.62, 0.30) * pow(1.0 - ndv, 2.2) * 0.9);`);
    };
    return m;
  }

  makePick() {
    this.ghosts = { value: false };
    const m = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.uniforms, { uGhosts: this.ghosts });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + COMMON).replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform bool uGhosts; varying float vFade; varying float vId;')
        .replace('#include <opaque_fragment>', 'if (vFade < 0.6 && !uGhosts) discard; outgoingLight = vec3((floor(vId + 0.5) + 1.0) / 255.0, 0.0, 0.0);\n#include <opaque_fragment>').replace('#include <colorspace_fragment>', '');
    };
    return m;
  }

  // muscle id (1..50) under a point given in CSS pixels, or 0. `cover` hides what is behind it;
  // `ghosts` also finds muscles that are faded out.
  pick(renderer, camera, x, y, w, h, cover, ghosts = false) {
    const cam = camera.clone(), o = camera.view?.enabled ? camera.view : { offsetX: 0, offsetY: 0 }; cam.setViewOffset(w, h, o.offsetX + x - 2, o.offsetY + y - 2, 5, 5); cam.updateProjectionMatrix();
    const mat = this.mesh.material, parent = this.mesh.parent, scene = (this.pickScene ??= new THREE.Scene()), cc = renderer.getClearColor(new THREE.Color()), ca = renderer.getClearAlpha();
    scene.add(this.mesh); this.mesh.material = this.pickMaterial; renderer.setRenderTarget(this.pickTarget); renderer.setClearColor(0, 0); renderer.clear(); renderer.autoClear = false; this.ghosts.value = ghosts;
    if (cover) { const s = (this.coverScene ??= Object.assign(new THREE.Scene(), { overrideMaterial: new THREE.MeshBasicMaterial({ color: 0 }) })), home = cover.parent; s.add(cover); renderer.render(s, cam); home?.add(cover); }
    renderer.render(scene, cam); renderer.autoClear = true;
    const px = new Uint8Array(100); renderer.readRenderTargetPixels(this.pickTarget, 0, 0, 5, 5, px);
    renderer.setRenderTarget(null); renderer.setClearColor(cc, ca); this.mesh.material = mat; parent.add(this.mesh);
    const hit = (i) => { const k = px[i * 4] - 1; return k >= 1 && k <= 50 ? k : 0; }; if (hit(12)) return hit(12);
    const c = {}; for (let i = 0; i < 25; i++) if (hit(i)) c[hit(i)] = (c[hit(i)] || 0) + 1; return +(Object.entries(c).sort((a, b) => b[1] - a[1])[0]?.[0] || 0);
  }

  set(i, { heat, fade, pick, swell }) { const t = this.table, o = i * 4; if (heat !== undefined) t[o] = heat; if (fade !== undefined) t[o + 1] = fade; if (pick !== undefined) t[o + 2] = pick; if (swell !== undefined) t[o + 3] = swell; this.tex.needsUpdate = true; }

  pose(p) { this.rig.solve(p); this.meta.joints.forEach((j, i) => { this.bones[i].position.copy(this.rig.pos[j.name]); this.bones[i].quaternion.copy(this.rig.rot[j.name]); }); }
}

export const STAND = {
  root: [0, 0.858, 0.035], tilt: [0, 0, 0], spine: [0, 0, 0], neck: [0, 0, 0],
  armL: { ua: [0.2, -0.97, -0.03], fa: [0.13, -0.97, 0.2], pole: [0.3, 0, -1], palm: [-0.85, 0, 0.5], curl: 0.22 }, armR: { ua: [-0.2, -0.97, -0.03], fa: [-0.13, -0.97, 0.2], pole: [-0.3, 0, -1], palm: [0.85, 0, 0.5], curl: 0.22 },
  legL: { foot: [0.095, 0.074, 0.018], toe: [0.16, 0, 1], pole: [0.12, 0, 1] }, legR: { foot: [-0.095, 0.074, 0.018], toe: [-0.16, 0, 1], pole: [-0.12, 0, 1] },
};
