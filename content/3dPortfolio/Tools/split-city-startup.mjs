// Split the exact audited stage-1 WebGL pack without re-encoding its meshes or textures.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const digest = value => createHash('sha256').update(value).digest('hex');
const sourceHash = 'dde1ec2ad5c72d7c3a6aca2165ce695da025d342d2a08c2369ca797e96dd24c6';
const align = n => Math.ceil(n / 4) * 4;

function isSceneryActor(node) {
    return node.extras?.city_v11_person === true ||
        /^(?:Fairground visitor v14|RIDER v15) • /.test(node.name ?? '');
}

export function splitCityForStartup(source) {
    if (digest(source) !== sourceHash) throw new Error('Expected the audited stage-1 fog pack.');
    const length = source.readUInt32LE(12);
    const original = JSON.parse(source.toString('utf8', 20, 20 + length));
    const binary = source.subarray(28 + length);

    const roots = original.scenes[0].nodes;
    const actors = original.nodes.flatMap((node, id) => isSceneryActor(node) ? [id] : []);
    if (actors.length !== 75 || actors.some(id => !roots.includes(id) ||
        original.nodes[id].children?.length || original.nodes[id].mesh === undefined)) {
        throw new Error('Static actors are no longer standalone scenery.');
    }
    const selected = new Set(actors);
    return {
        city: buildPart(original, binary, roots.filter(id => !selected.has(id))),
        sceneryActors: buildPart(original, binary, actors),
    };
}

export function buildPart(original, binary, roots) {
    const doc = structuredClone(original);
    // Copy only the graph reachable from this part's roots, preserving transforms/materials.
    const index = {};
    for (const key of ['nodes', 'meshes', 'materials', 'textures', 'images', 'samplers',
        'accessors', 'bufferViews']) index[key] = new Map();

    function move(key, id, patch) {
        if (id === undefined) return id;
        const map = index[key];
        if (!map.has(id)) {
            map.set(id, map.size);
            patch?.(doc[key][id]);
        }
        return map.get(id);
    }
    const attributes = attrs => Object.fromEntries(Object.entries(attrs).map(([key, id]) =>
        [key, accessor(id)]));
    const view = id => move('bufferViews', id);
    const accessor = id => move('accessors', id, data => {
        if (data.bufferView !== undefined) data.bufferView = view(data.bufferView);
        if (data.sparse) {
            data.sparse.indices.bufferView = view(data.sparse.indices.bufferView);
            data.sparse.values.bufferView = view(data.sparse.values.bufferView);
        }
    });
    const image = id => move('images', id, data => { data.bufferView = view(data.bufferView); });
    const texture = id => move('textures', id, data => {
        if (data.source !== undefined) data.source = image(data.source);
        if (data.sampler !== undefined) data.sampler = move('samplers', data.sampler);
        if (data.extensions?.EXT_texture_webp) {
            data.extensions.EXT_texture_webp.source = image(data.extensions.EXT_texture_webp.source);
        }
    });
    function updateMaterialTextures(data) {
        for (const [key, value] of Object.entries(data)) {
            if (key === 'extras' || !value || typeof value !== 'object') continue;
            if (key.endsWith('Texture') && Number.isInteger(value.index)) value.index = texture(value.index);
            else updateMaterialTextures(value);
        }
    }
    const mesh = id => move('meshes', id, data => {
        for (const p of data.primitives) {
            p.attributes = attributes(p.attributes);
            if (p.indices !== undefined) p.indices = accessor(p.indices);
            if (p.targets) p.targets = p.targets.map(attributes);
            if (p.material !== undefined) p.material = move('materials', p.material, updateMaterialTextures);
        }
    });
    const node = id => move('nodes', id, data => {
        if (data.mesh !== undefined) data.mesh = mesh(data.mesh);
        if (data.children) data.children = data.children.map(node);
    });
    doc.scenes[0].nodes = roots.map(node);
    for (const [key, map] of Object.entries(index)) doc[key] = [...map.keys()].map(id => doc[key][id]);

    // Multiple Blender objects contain byte-identical attributes/images. Buffer views
    // may share the same transmitted range while keeping their own metadata.
    let bytes = 0;
    const ranges = new Map();
    for (const v of doc.bufferViews) {
        const payload = v.extensions?.EXT_meshopt_compression ?? v;
        const start = payload.byteOffset ?? 0;
        const end = start + payload.byteLength;
        if (payload.buffer !== 0 || start < 0 || end > binary.length) throw new Error('Invalid GLB buffer range.');
        const part = binary.subarray(start, end);
        const key = digest(part);
        if (!ranges.has(key)) {
            ranges.set(key, { offset: bytes, part });
            bytes += align(part.length);
        }
        payload.byteOffset = ranges.get(key).offset;
    }
    doc.buffers[0].byteLength = bytes;
    const json = Buffer.from(JSON.stringify(doc));
    const jsonLength = align(json.length);
    const result = Buffer.alloc(28 + jsonLength + bytes);
    result.write('glTF', 0);
    result.writeUInt32LE(2, 4);
    result.writeUInt32LE(result.length, 8);
    result.writeUInt32LE(jsonLength, 12);
    result.write('JSON', 16);
    result.fill(32, 20, 20 + jsonLength);
    json.copy(result, 20);
    result.writeUInt32LE(bytes, 20 + jsonLength);
    result.writeUInt32LE(0x004e4942, 24 + jsonLength);
    for (const { offset, part } of ranges.values()) part.copy(result, 28 + jsonLength + offset);
    return result;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const [, , input, cityOutput, actorsOutput] = process.argv;
    if (!input || !cityOutput || !actorsOutput) throw new Error(
        'Usage: node split-city-startup.mjs city.fog.meshopt.glb city.startup.meshopt.glb city.actors.meshopt.glb');
    const { city, sceneryActors } = splitCityForStartup(readFileSync(input));
    writeFileSync(cityOutput, city, { flag: 'wx' });
    writeFileSync(actorsOutput, sceneryActors, { flag: 'wx' });
    console.log(JSON.stringify({ city: city.length, actors: sceneryActors.length }));
}
