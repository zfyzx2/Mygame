import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const ids = process.argv.slice(2);

for (const id of ids) {
  const doc = await io.read(`D:/Mytrae cn project/doubao/models/${id}.glb`);
  const root = doc.getRoot();
  const mats = root.listMaterials();
  const texs = root.listTextures();
  const meshes = root.listMeshes();
  let prims = 0;
  let tris = 0;
  const sizeOf = new Map();
  for (const m of meshes) {
    for (const p of m.listPrimitives()) {
      prims++;
      const n = (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3;
      tris += n;
      const mat = p.getMaterial();
      const k = mat?.getName() || '(无材质)';
      sizeOf.set(k, (sizeOf.get(k) || 0) + n);
    }
  }
  console.log(`\n=== ${id} === 材质 ${mats.length} 纹理 ${texs.length} mesh ${meshes.length} prim ${prims} 面 ${Math.round(tris)}`);
  for (const m of mats.slice(0, 10)) {
    const bc = m.getBaseColorFactor();
    console.log(`  ${(m.getName() || '(未命名)').slice(0, 30).padEnd(30)} color=[${bc.map((v) => v.toFixed(2)).join(',')}] metal=${m.getMetallicFactor().toFixed(2)} rough=${m.getRoughnessFactor().toFixed(2)} 贴图=${m.getBaseColorTexture() ? '有' : '无'} 面=${Math.round(sizeOf.get(m.getName()) || 0)}`);
  }
  if (mats.length > 10) console.log(`  ... 还有 ${mats.length - 10} 个材质`);
}