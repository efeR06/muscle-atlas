// Scene, lights and camera shared by the app and the test sheets.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export function makeStage(canvas, { shadows = true, ratio = Math.min(devicePixelRatio, 2) } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(ratio); renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1.3;
  renderer.shadowMap.enabled = shadows; renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(26, 1, 0.1, 30);
  const relight = () => { const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.05).texture; pm.dispose(); }; relight(); scene.environmentIntensity = 0.34;
  const rig = new THREE.Group(); scene.add(rig); // lights travel with the camera so every side is lit
  const L = (c, i, x, y, z) => { const l = new THREE.DirectionalLight(c, i); l.position.set(x, y, z); rig.add(l, l.target); return l; };
  const key = L(0xfff1e2, 2.5, -1.6, 2.4, 2.6); L(0xa9c4ff, 2.3, 2.6, 1.2, -2.2); L(0xffc9a0, 1.5, -2.8, 0.6, -1.6);
  if (shadows) { key.castShadow = true; key.shadow.mapSize.set(1024, 1024); Object.assign(key.shadow.camera, { left: -1.3, right: 1.3, top: 1.3, bottom: -1.3, near: 0.5, far: 8 }); key.shadow.bias = -0.0006; key.shadow.normalBias = 0.006; key.shadow.intensity = 0.75; }
  const follow = (target) => { rig.position.copy(target); rig.rotation.y = Math.atan2(camera.position.x - target.x, camera.position.z - target.z); };
  return { renderer, scene, camera, follow, key, relight };
}
