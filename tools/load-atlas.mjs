// Reads the Svitylo / Z-Anatomy data package and returns one mesh per anatomical structure.
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

export async function openAtlas(root, quality = 'standard') {
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json')));
  const names = JSON.parse(fs.readFileSync(path.join(root, 'names/en.json')));
  return { io, manifest, names, root, quality };
}

export async function readChunk(atlas, chunk) {
  const doc = await atlas.io.read(path.join(atlas.root, chunk.files[atlas.quality].path));
  const node = doc.getRoot().listNodes().find((n) => n.getMesh());
  const prim = node.getMesh().listPrimitives()[0];
  const m = node.getWorldMatrix();
  const pos = prim.getAttribute('POSITION');
  const n = pos.getCount();
  const positions = new Float32Array(n * 3);
  const v = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    pos.getElement(i, v);
    for (let k = 0; k < 3; k++) positions[i * 3 + k] = m[k] * v[0] + m[4 + k] * v[1] + m[8 + k] * v[2] + m[12 + k];
  }
  return { positions, indices: prim.getIndices().getArray(), id: prim.getAttribute('_ID'), prim, node };
}
