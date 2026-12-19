// Lossless v13 web-only fog export, developed with ChatGPT assistance.
// Keeps .blend, the full GLBs, roads, lamps and other runtime geometry intact.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const certifiedInputs = new Set([
    '8bbb298befa0acc7f8c020102883a0aac2a4b4858f3a704cb39698d0f3cb00d8', // v13
    'd8b30b289166ef4334dfe8e38b3ce80ae215206c009038bf2758774eac054980', // Astra stage 1
]);
const streetNames = new Set(['v12 • green cycle loop • static model', 'v12 • tree boulevard • static model']);
const hardFogLimit = 189; // 50 m orbit + 138 m full fog + 1 m buffer, from the pan-target rectangle.
const foliage = /\/\s*road_(?:trunk|leaf_[0-9]+|grass_blade|grass_dry|weed_leaf|seed_head)$/;

function align4(n) { return Math.ceil(n / 4) * 4; }

export function buildFogCity(source) {
    const digest = createHash('sha256').update(source).digest('hex');
    if (!certifiedInputs.has(digest)) throw new Error('This trim requires a certified exact Meshopt input.');
    const jsonLength = source.readUInt32LE(12);
    const binStart = 28 + jsonLength;
    if (source.readUInt32LE(0) !== 0x46546c67 || source.readUInt32LE(4) !== 2 ||
        source.readUInt32LE(8) !== source.length || source.readUInt32LE(16) !== 0x4e4f534a ||
        source.readUInt32LE(binStart - 4) !== 0x004e4942 ||
        source.readUInt32LE(binStart - 8) !== source.length - binStart) throw new Error('Unexpected GLB layout.');
    const doc = JSON.parse(source.toString('utf8', 20, 20 + jsonLength));
    if (doc.scenes.length !== 1 || doc.animations?.length || doc.skins?.length || doc.buffers.length !== 2 ||
        !doc.buffers[1]?.extensions?.EXT_meshopt_compression?.fallback) throw new Error('Unexpected v13 schema.');
    const removed = new Set(), audited = [];
    for (const [id, node] of doc.nodes.entries()) {
        if (!streetNames.has(node.name)) continue;
        if (!doc.scenes[0].nodes.includes(id) || doc.nodes.some(n => n.children?.includes(id)) ||
            node.children?.length || node.skin != null || node.rotation || node.matrix || node.scale ||
            node.extensions || node.extras?.web_role ||
            doc.nodes.some((n, other) => other !== id && n.mesh === node.mesh)) throw new Error('Street visual is no longer standalone.');

        const mesh = doc.meshes[node.mesh];
        const kept = [], pruned = [];
        const shift = node.translation ?? [0, 0, 0];
        for (const p of mesh.primitives) {
            const mat = doc.materials[p.material];
            if (!mat || !foliage.test(mat.name) || mat.alphaMode === 'BLEND' ||
                mat.extensions?.KHR_materials_transmission || mat.extensions?.KHR_materials_unlit) {
                kept.push(p);
                continue;
            }
            const { min, max } = doc.accessors[p.attributes.POSITION];
            if (!min || !max || p.extensions || p.targets || p.indices == null) throw new Error('Missing static foliage bounds.');
            const distance = Math.hypot(
                Math.max(min[0] + shift[0] - 12, -12 - max[0] - shift[0], 0),
                Math.max(min[2] + shift[2] + 20, -110 - max[2] - shift[2], 0),
            );
            if (distance <= hardFogLimit) throw new Error('A foliage primitive can be visible: ' + mat.name);
            pruned.push({ material: mat.name, distance: +distance.toFixed(2), triangles: doc.accessors[p.indices].count / 3 });
            for (const accessor of [...Object.values(p.attributes), p.indices]) removed.add(accessor);
        }
        if (!pruned.length || !kept.some(p => /\/\s*road_sidewalk$/.test(doc.materials[p.material]?.name)) ||
            !kept.some(p => /\/\s*road_asphalt$/.test(doc.materials[p.material]?.name))) throw new Error('Street render/collision geometry changed.');
        mesh.primitives = kept;
        audited.push({ name: node.name, removed: pruned, retained: kept.length });
    }
    if (audited.length !== streetNames.size) throw new Error('Missing certified street objects.');

    const refs = p => [p.indices, ...Object.values(p.attributes), ...(p.targets ?? []).flatMap(t => Object.values(t))]
        .filter(i => i !== undefined);
    for (const mesh of doc.meshes) for (const p of mesh.primitives) for (const index of refs(p)) removed.delete(index);
    // Track dependencies explicitly before applying index remaps. This pack contains no skin, animation, or instancing accessors.
    const viewRefs = a => [a.bufferView, a.sparse?.indices?.bufferView, a.sparse?.values?.bufferView]
        .filter(i => i !== undefined);
    const removedViews = new Set([...removed].flatMap(i => viewRefs(doc.accessors[i])));
    const accessorMap = new Map();
    doc.accessors = doc.accessors.filter((a, i) => {
        if (removed.has(i)) return false;
        accessorMap.set(i, accessorMap.size);
        for (const v of viewRefs(a)) removedViews.delete(v);
        return true;
    });
    const mapAttributes = attrs => Object.fromEntries(Object.entries(attrs).map(([k, i]) => [k, accessorMap.get(i)]));
    for (const mesh of doc.meshes) for (const p of mesh.primitives) {
        p.attributes = mapAttributes(p.attributes);
        if (p.indices !== undefined) p.indices = accessorMap.get(p.indices);
        if (p.targets) p.targets = p.targets.map(mapAttributes);
    }
    for (const image of doc.images ?? []) removedViews.delete(image.bufferView);

    let binLength = 0;
    const chunks = [], viewMap = new Map();
    const copyPayload = desc => {
        const offset = desc.byteOffset ?? 0;
        const length = desc.byteLength;
        if (offset < 0 || length < 0 || offset + length > source.length - binStart) throw new Error('Invalid packed buffer range.');
        binLength = align4(binLength);
        chunks.push([binLength, source.subarray(binStart + offset, binStart + offset + length)]);
        desc.byteOffset = binLength;
        binLength += length;
    };
    doc.bufferViews = doc.bufferViews.filter((v,i) => {
        if (removedViews.has(i)) return false;
        viewMap.set(i, viewMap.size);
        const ext = v.extensions?.EXT_meshopt_compression;
        if (ext) {
            if (v.buffer !== 1 || ext.buffer !== 0) throw new Error('Unexpected compressed buffer reference.');
            copyPayload(ext);
        } else {
            if (v.buffer !== 0) throw new Error('Unexpected ordinary buffer reference.');
            copyPayload(v);
        }
        return true;
    });
    const remapView = o => {
        if (!o || o.bufferView === undefined) return;
        if (!viewMap.has(o.bufferView)) throw new Error('The retained asset references a pruned payload.');
        o.bufferView = viewMap.get(o.bufferView);
    };
    for (const a of doc.accessors) {
        remapView(a);
        remapView(a.sparse?.values);
        remapView(a.sparse?.indices);
    }
    for (const image of doc.images ?? []) remapView(image);
    doc.buffers[0].byteLength = align4(binLength);

    const json = Buffer.from(JSON.stringify(doc), 'utf8');
    const padded = align4(json.length);
    const asset = Buffer.alloc(28 + padded + align4(binLength));
    source.copy(asset, 0, 0, 20);
    asset.writeUInt32LE(asset.length, 8);
    asset.writeUInt32LE(padded, 12);
    asset.fill(0x20, 20, 20 + padded);
    json.copy(asset, 20);
    asset.writeUInt32LE(align4(binLength), 20 + padded);
    asset.writeUInt32LE(0x004e4942, 24 + padded);
    for (const [offset, bytes] of chunks) bytes.copy(asset, 28 + padded + offset);
    return { asset, report: { inputBytes: source.length, outputBytes: asset.length, removedViews: removedViews.size, audited } };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const [, , input, output] = process.argv;
    if (!input || !output) throw new Error('Usage: node content/3dPortfolio/Tools/pack-city-web-fog.mjs city.meshopt.glb city.fog.meshopt.glb');
    const { asset, report } = buildFogCity(readFileSync(input));
    writeFileSync(output, asset, { flag: 'wx' });
    console.log(JSON.stringify({ ...report, sha256: createHash('sha256').update(asset).digest('hex') }, null, 2));
}
