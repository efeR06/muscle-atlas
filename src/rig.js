// Poses the body. Every joint is solved in world space, so a pose can be given as
// targets (hands on a bar, feet on the floor) or as directions.
import { Vector3 as V3, Quaternion as Q, Matrix4 } from 'three';

const DEG = Math.PI / 180;
const X = new V3(1, 0, 0), Y = new V3(0, 1, 0), Z = new V3(0, 0, 1);
const v = (a) => new V3(a[0], a[1], a[2]);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const perp = (a, n) => a.clone().addScaledVector(n, -a.dot(n));
const m4 = new Matrix4();
// rotation taking the frame (dir, side) of the rest pose to the wanted one
const frame = (dir, side) => { const s = perp(side, dir).normalize(); return new Q().setFromRotationMatrix(m4.makeBasis(s, dir, new V3().crossVectors(s, dir))); };
const euler = ([flex = 0, side = 0, twist = 0], k = 1) => new Q().setFromAxisAngle(Y, twist * k * DEG).multiply(new Q().setFromAxisAngle(Z, side * k * DEG)).multiply(new Q().setFromAxisAngle(X, flex * k * DEG));
const signed = (a, b, n) => Math.atan2(new V3().crossVectors(a, b).dot(n), a.dot(b));

export const GRIP = { along: 0.088, out: 0.026 }; // centre of a held bar, from the wrist

export class Rig {
  constructor(joints) {
    this.joints = joints;
    this.index = Object.fromEntries(joints.map((j, i) => [j.name, i]));
    this.rest = Object.fromEntries(joints.map((j) => [j.name, v(j.pos)]));
    this.pos = Object.fromEntries(joints.map((j) => [j.name, v(j.pos)]));
    this.rot = Object.fromEntries(joints.map((j) => [j.name, new Q()]));
    this.grip = { L: new V3(), R: new V3() };
    this.handFrame = { L: {}, R: {} };
    const r = this.rest; this.bind = {};
    for (const S of ['L', 'R']) {
      const seg = (a, b) => r[b + S].clone().sub(r[a + S]);
      const ua = seg('arm', 'fore'), fa = seg('fore', 'hand'), th = seg('thigh', 'shin'), sh = seg('shin', 'foot');
      const b = { la: ua.length(), lf: fa.length(), lt: th.length(), ls: sh.length() };
      b.ua = ua.normalize(); b.fa = fa.normalize(); b.th = th.normalize(); b.sh = sh.normalize();
      b.armHinge = new V3().crossVectors(b.ua, Z).normalize(); b.legHinge = new V3().crossVectors(b.th, Z).negate().normalize();
      b.palm = perp(new V3(0, 0.35, 1), b.fa).normalize();
      const knuckle = r['fingA' + S].clone().sub(r['hand' + S]).normalize(); b.hand = knuckle; b.handPalm = perp(b.palm, knuckle).normalize();
      this.bind[S] = b;
    }
  }

  place(name, parent) { this.pos[name].copy(this.rest[name]).sub(this.rest[parent]).applyQuaternion(this.rot[parent]).add(this.pos[parent]); }

  solve(pose) {
    const { pos, rot, rest } = this;
    rot.pelvis.copy(euler(pose.tilt || [0, 0, 0])); pos.pelvis.copy(v(pose.root));
    const sp = pose.spine || [0, 0, 0]; let prev = 'pelvis';
    for (const [n, k] of [['spine1', 0.33], ['spine2', 0.33], ['chest', 0.34]]) { this.place(n, prev); rot[n].copy(rot[prev]).multiply(euler(sp, k)); prev = n; }
    const nk = pose.neck || [0, 0, 0];
    for (const [n, k] of [['neck', 0.6], ['head', 0.4]]) { this.place(n, prev); rot[n].copy(rot[prev]).multiply(euler(nk, k)); prev = n; }
    for (const S of ['L', 'R']) { this.arm(S, pose['arm' + S]); this.leg(S, pose['leg' + S]); }
    void rest; return this;
  }

  shoulder(S, u, extra) {
    const s = S === 'L' ? 1 : -1, { rot, pos } = this, inv = rot.chest.clone().invert(), c = u.clone().applyQuaternion(inv);
    const elev = Math.acos(clamp(-c.y, -1, 1)) / DEG, up = clamp((elev - 25) * 0.36, 0, 52), lift = extra?.[0] || 0, pro = clamp(c.z * 16, -14, 16) * (elev > 150 ? 0.4 : 1) + (extra?.[1] || 0);
    this.place('clav' + S, 'chest');
    rot['clav' + S].copy(rot.chest).multiply(new Q().setFromAxisAngle(Y, -s * pro * DEG)).multiply(new Q().setFromAxisAngle(Z, s * (up * 0.42 + lift) * DEG));
    this.place('scap' + S, 'clav' + S);
    rot['scap' + S].copy(rot['clav' + S]).multiply(new Q().setFromAxisAngle(Z, s * (up * 0.58 - lift * 0.9) * DEG));
    this.place('arm' + S, 'scap' + S); pos['armH' + S].copy(pos['arm' + S]);
  }

  // a point given in the rest pose, carried along by a joint
  carry(on, p) { return v(p).sub(this.rest[on]).applyQuaternion(this.rot[on]).add(this.pos[on]); }

  arm(S, a) {
    if (a.frame) { a = { ...a }; const q = this.rot[a.frame]; for (const k of ['ua', 'fa', 'pole', 'palm']) if (a[k]) a[k] = v(a[k]).applyQuaternion(q).toArray(); }
    if (a.at) { a = { ...a }; const g = this.carry(a.on || 'chest', a.at); if (a.offc) g.add(v(a.offc).applyQuaternion(this.rot.chest)); if (a.off) g.add(v(a.off)); a.grip = g.toArray(); }
    const b = this.bind[S], { rot, pos } = this, pole = v(a.pole || [0, 0, -1]).normalize(), palmWant = v(a.palm || [S === 'L' ? -1 : 1, 0, 0]).normalize();
    const flex = (a.wrist || 0) * DEG; let u, f, d, n;
    const handFrom = () => { n = perp(palmWant, f); if (n.lengthSq() < 1e-4) n = perp(pole, f); n.normalize(); d = f.clone().multiplyScalar(Math.cos(flex)).addScaledVector(n, Math.sin(flex)); n = n.clone().multiplyScalar(Math.cos(flex)).addScaledVector(f, -Math.sin(flex)); };
    if (a.ua) { u = v(a.ua).normalize(); f = v(a.fa).normalize(); this.shoulder(S, u, a.scap); handFrom(); } else {
      const g = v(a.grip); u = g.clone().sub(pos.chest).normalize(); f = u.clone(); handFrom();
      for (let i = 0; i < 7; i++) {
        this.shoulder(S, u, a.scap);
        const wrist = g.clone().addScaledVector(d, -GRIP.along).addScaledVector(n, -GRIP.out), sh = pos['arm' + S], t = wrist.clone().sub(sh), L = clamp(t.length(), 0.08, (b.la + b.lf) * 0.9985); t.normalize();
        const cs = clamp((b.la * b.la + L * L - b.lf * b.lf) / (2 * b.la * L), -1, 1), p = perp(pole, t).normalize();
        u = t.clone().multiplyScalar(cs).addScaledVector(p, Math.sqrt(1 - cs * cs)); f = t.clone().multiplyScalar(L).addScaledVector(u, -b.la).normalize(); handFrom();
      }
    }
    const h = new V3().crossVectors(u, f).addScaledVector(new V3().crossVectors(u, perp(pole, u).negate()), 0.06).normalize();
    rot['arm' + S].copy(frame(u, h)).multiply(frame(b.ua, b.armHinge).invert());
    rot['armH' + S].copy(rot['scap' + S]).slerp(rot['arm' + S], 0.5);
    this.place('fore' + S, 'arm' + S); pos['elbowH' + S].copy(pos['fore' + S]);
    rot['fore' + S].copy(frame(f, h)).multiply(frame(b.fa, b.armHinge).invert());
    rot['elbowH' + S].copy(rot['arm' + S]).slerp(rot['fore' + S], 0.5);
    const n0 = b.palm.clone().applyQuaternion(rot['fore' + S]), nf = perp(palmWant, f).lengthSq() < 1e-4 ? n0 : perp(palmWant, f).normalize();
    let tw = signed(n0, nf, f); const s = S === 'L' ? 1 : -1; if (tw * s < -100 * DEG) tw += s * 2 * Math.PI; this.twist = this.twist || {}; this.twist[S] = tw * s / DEG;
    for (const k of [1, 2, 3]) { this.place('twist' + k + S, 'fore' + S); rot['twist' + k + S].copy(new Q().setFromAxisAngle(f, tw * k / 3)).multiply(rot['fore' + S]); }
    this.place('hand' + S, 'fore' + S);
    rot['hand' + S].copy(frame(d, n)).multiply(frame(b.hand, b.handPalm).invert());
    // fingers close around whatever is held
    const curl = (a.curl ?? 1), side = new V3().crossVectors(d, n).normalize();
    this.place('fingA' + S, 'hand' + S); rot['fingA' + S].copy(new Q().setFromAxisAngle(side, curl * 62 * DEG)).multiply(rot['hand' + S]);
    this.place('fingB' + S, 'fingA' + S); rot['fingB' + S].copy(new Q().setFromAxisAngle(side, curl * 138 * DEG)).multiply(rot['hand' + S]);
    this.place('thumb' + S, 'hand' + S); rot['thumb' + S].copy(new Q().setFromAxisAngle(side, curl * 38 * DEG)).multiply(new Q().setFromAxisAngle(d, -s * curl * 40 * DEG)).multiply(rot['hand' + S]);
    this.grip[S].copy(pos['hand' + S]).addScaledVector(d, GRIP.along).addScaledVector(n, GRIP.out);
    this.handFrame[S] = { d, n, side };
  }

  leg(S, l) {
    if (l.frame) { l = { ...l }; const q = this.rot[l.frame]; for (const k of ['th', 'sh', 'pole', 'toe', 'up']) if (l[k]) l[k] = v(l[k]).applyQuaternion(q).toArray(); }
    const b = this.bind[S], { rot, pos } = this, pole = v(l.pole || [0, 0, 1]).normalize(); let u, f;
    this.place('thigh' + S, 'pelvis'); pos['hipH' + S].copy(pos['thigh' + S]);
    if (l.th) { u = v(l.th).normalize(); f = v(l.sh).normalize(); } else {
      const t = v(l.foot).sub(pos['thigh' + S]), L = clamp(t.length(), 0.1, (b.lt + b.ls) * 0.9992); t.normalize();
      const cs = clamp((b.lt * b.lt + L * L - b.ls * b.ls) / (2 * b.lt * L), -1, 1), p = perp(pole, t).normalize();
      u = t.clone().multiplyScalar(cs).addScaledVector(p, Math.sqrt(1 - cs * cs)); f = t.clone().multiplyScalar(L).addScaledVector(u, -b.lt).normalize();
    }
    const h = new V3().crossVectors(u, f).addScaledVector(new V3().crossVectors(u, perp(pole, u).negate()), 0.06).normalize();
    rot['thigh' + S].copy(frame(u, h)).multiply(frame(b.th, b.legHinge).invert());
    rot['hipH' + S].copy(rot.pelvis).slerp(rot['thigh' + S], 0.5);
    this.place('shin' + S, 'thigh' + S); pos['kneeH' + S].copy(pos['shin' + S]);
    rot['shin' + S].copy(frame(f, h)).multiply(frame(b.sh, b.legHinge).invert());
    rot['kneeH' + S].copy(rot['thigh' + S]).slerp(rot['shin' + S], 0.5);
    this.place('foot' + S, 'shin' + S);
    // toe: world direction of the foot, or `ankle`: degrees of plantarflexion from square to the shin
    if (l.toe) { const z = v(l.toe).normalize(), up = perp(v(l.up || [0, 1, 0]), z).normalize(); rot['foot' + S].setFromRotationMatrix(m4.makeBasis(new V3().crossVectors(up, z), up, z)); } else {
      rot['foot' + S].copy(rot['shin' + S]).multiply(new Q().setFromAxisAngle(X, (l.ankle || 0) * DEG)).multiply(new Q().setFromAxisAngle(Z, (S === 'L' ? 1 : -1) * (l.evert || 0) * DEG));
    }
    this.place('toes' + S, 'foot' + S); rot['toes' + S].copy(rot['foot' + S]).multiply(new Q().setFromAxisAngle(X, -(l.toes || 0) * DEG));
  }
}
