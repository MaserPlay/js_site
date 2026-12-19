// Amara motion authoring, with ChatGPT assistance.
// Run with Node from the repo: node content/3dPortfolio/Tests/fixtures/make-amara-motion.mjs SOURCE.glb OUTPUT.glb
// Optional third argument is a strength (0..1) for the pelvis motion.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { AnimationMixer, PropertyBinding, Quaternion, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const [, , source, target, amount = '.9'] = process.argv;
const pelvisAmount = Number(amount);
assert(pelvisAmount >= 0 && pelvisAmount <= 1);
const bytes = fs.readFileSync(source);
const jsonLength = bytes.readUInt32LE(12);
const original = JSON.parse(bytes.subarray(20, 20 + jsonLength));

globalThis.self = globalThis;
globalThis.createImageBitmap = async () => ({ width: 1, height: 1, close() {} });
const gltf = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
const rig = gltf.scene.children.find(o => o.userData.web_id === 'city-people.rig.v1');
assert(rig);
const bone = name => {
    const found = rig.getObjectByName(PropertyBinding.sanitizeNodeName(name));
    assert(found?.isBone, name);
    return found;
};
const suffixes = ['L', 'R'];
const names = ['hips', 'spine', 'head', ...suffixes.flatMap(side =>
    ['thigh', 'shin', 'foot', 'upper_arm', 'forearm', 'hand'].map(part => part + '.' + side))];
const bones = new Map(names.map(name => [name, bone(name)]));
const rest = new Map(names.map(name => [name, bone(name).quaternion.clone()]));
const amara = rig.children.find(o => o.userData.web_variant_id === 'city-people.amara.default.high');
const skin = amara.children.find(o => o.material?.name === 'woman skin');
assert(skin?.isSkinnedMesh);

const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);
const radians = degrees => degrees * Math.PI / 180;
const rotation = (axis, degrees) => new Quaternion().setFromAxisAngle(axis, radians(degrees));
const point = o => o.getWorldPosition(new Vector3());
const orientation = o => o.getWorldQuaternion(new Quaternion());
const setWorld = (o, q) => o.quaternion.copy(orientation(o.parent).invert().multiply(q)).normalize();
const weight = (i, j, skinIndex, skinWeight) => {
    let v = 0;
    for (let k = 0; k < 4; k++) if (skinIndex.getComponent(i, k) === j) v += skinWeight.getComponent(i, k);
    return v;
};

// The bend is partly in the mesh's bind pose; simply zeroing a wrist track cannot fix it.
// Estimate the actual palm direction from skin tightly bound to the hand, not a generic bone axis.
const palm = new Map(suffixes.map(side => {
    const hand = bone('hand.' + side);
    const wrist = point(hand), q = orientation(hand).invert();
    const j = skin.skeleton.bones.indexOf(hand);
    const { position, skinIndex, skinWeight } = skin.geometry.attributes;
    const axis = new Vector3(), vertex = new Vector3();
    let count = 0;
    for (let i = 0; i < position.count; i++) {
        if (weight(i, j, skinIndex, skinWeight) < .85) continue;
        skin.getVertexPosition(i, vertex);
        skin.localToWorld(vertex).sub(wrist);
        if (vertex.length() < .05 || vertex.length() > .125) continue;
        axis.add(vertex);
        count++;
    }
    assert(count > 100);
    return [side, axis.normalize().applyQuaternion(q)];
}));

// Measure Amara's own shoes in flat stance. A generic toe pivot made the shoe
// sink into the paving; measuring the lower silhouette also catches heel height.
const shoe = amara.children.find(o => o.material?.name === 'woman shoes03');
assert(shoe?.isSkinnedMesh);
const flatStance = new AnimationMixer(rig);
flatStance.clipAction(gltf.animations.find(clip => clip.name === 'Walk')).play();
const soles = new Map(suffixes.map((side, index) => {
    flatStance.setTime(.25 + .5 * index);
    rig.updateMatrixWorld(true);
    const foot = bone('foot.' + side), ankle = point(foot);
    const joint = shoe.skeleton.bones.indexOf(foot);
    const { position, skinIndex, skinWeight } = shoe.geometry.attributes;
    const bands = new Map(), vertex = new Vector3();
    for (let i = 0; i < position.count; i++) {
        if (weight(i, joint, skinIndex, skinWeight) < .85) continue;
        shoe.getVertexPosition(i, vertex);
        shoe.localToWorld(vertex).sub(ankle);
        const band = Math.round(vertex.z / .004);
        if (!bands.has(band) || vertex.y < bands.get(band).y) bands.set(band, vertex.clone());
    }
    const contour = [...bands.values()];
    assert(contour.length > 30);
    const bottom = Math.min(...contour.map(v => v.y));
    const contact = contour.filter(v => v.y < bottom + .018);
    return [side, { contour, bottom, heel: Math.min(...contact.map(v => v.z)), toe: Math.max(...contact.map(v => v.z)) }];
}));
flatStance.stopAllAction();

const ease = (lo, hi, value) => {
    const t = Math.max(0, Math.min(1, (value - lo) / (hi - lo)));
    return t * t * (3 - 2 * t);
};
function rolledFoot(side, t, ankle, footQ) {
    const phase = (t + (side === 'R' ? .5 : 0)) % 1;
    // Heel strike -> flat stance -> toe-off -> swing to the next heel strike.
    const pitch = phase <= .5
        ? -17 * (1 - ease(0, .142, phase)) + 27 * ease(.348, .5, phase)
        : 27 * (1 - ease(.5, .72, phase)) - 17 * ease(.78, .97, phase);
    const { contour, bottom, heel, toe } = soles.get(side);
    const roll = rotation(X, pitch);
    const pivot = new Vector3(0, bottom, pitch < 0 ? heel : toe);
    const shift = pivot.clone().sub(pivot.applyQuaternion(roll));
    // Keep the baseline sole height throughout the support and airborne phases.
    const scratch = new Vector3();
    shift.y = bottom - Math.min(...contour.map(v => scratch.copy(v).applyQuaternion(roll).y));
    return { ankle: ankle.add(shift), footQ: roll.multiply(footQ) };
}

function walkPose(t) {
    const phase = 2 * Math.PI * t;
    const stride = Math.cos(phase), sideLoad = Math.sin(phase);
    const hips = bone('hips'), spine = bone('spine'), head = bone('head');
    const legs = suffixes.map(side => {
        const [thigh, shin, foot] = ['thigh', 'shin', 'foot'].map(part => bone(part + '.' + side));
        return { thigh, shin, foot, knee: point(shin), ...rolledFoot(side, t, point(foot), orientation(foot)) };
    });
    // Move weight over the planted side. Re-solve both legs against their original foot
    // locations so the expressive upper body doesn't translate the feet across the paving.
    if (pelvisAmount > 0) {
        hips.position.x -= .019 * sideLoad * pelvisAmount;
        hips.position.y += .017 * sideLoad * sideLoad * pelvisAmount;
        hips.quaternion.premultiply(rotation(Y, 3.8 * stride * pelvisAmount))
            .premultiply(rotation(Z, 1.65 * sideLoad * pelvisAmount));
        for (const { thigh, shin, foot, ankle } of legs) {
            const limit = shin.position.length() + foot.position.length() - .0015;
            const diff = point(thigh).sub(ankle);
            hips.position.y -= Math.max(0, diff.y - Math.sqrt(Math.max(0, limit * limit - diff.x * diff.x - diff.z * diff.z)));
        }
        for (const { thigh, shin, foot, knee, ankle, footQ } of legs) {
            const a = shin.position.length(), b = foot.position.length();
            const hip = point(thigh), aim = ankle.clone().sub(hip), d = aim.length();
            aim.normalize();
            const along = (a * a - b * b + d * d) / (2 * d);
            const bend = knee.clone().sub(hip);
            bend.addScaledVector(aim, -bend.dot(aim));
            if (bend.lengthSq() < 1e-6) bend.copy(Z).addScaledVector(aim, -Z.dot(aim));
            bend.normalize();
            const target = hip.clone().addScaledVector(aim, along).addScaledVector(bend, Math.sqrt(Math.max(0, a * a - along * along)));
            const align = (joint, child, dir) => {
                const q = orientation(joint);
                const current = child.position.clone().normalize().applyQuaternion(q);
                setWorld(joint, new Quaternion().setFromUnitVectors(current, dir.normalize()).multiply(q));
            };
            align(thigh, shin, target.clone().sub(hip));
            align(shin, foot, ankle.clone().sub(point(shin)));
            setWorld(foot, footQ);
        }
    }
    // Shoulders counter-rotate the pelvis. Keep the eyes facing the direction of travel.
    setWorld(spine, rotation(Y, -6.4 * stride)
        .multiply(rotation(Z, 1.65 * sideLoad)).multiply(rotation(X, 2.8 + .6 * Math.sin(2 * phase))));
    setWorld(head, rotation(Y, -.9 * stride).multiply(rotation(Z, .55 * sideLoad))
        .multiply(rotation(X, 1.1 + .35 * Math.sin(2 * phase))));

    for (const side of suffixes) {
        const sign = side === 'L' ? 1 : -1;
        const upper = bone('upper_arm.' + side), fore = bone('forearm.' + side);
        const swing = sign * (10.4 * stride + 1.5 * sideLoad);
        upper.quaternion.copy(rest.get('upper_arm.' + side));
        fore.quaternion.copy(rest.get('forearm.' + side));
        // Swing in the sagittal plane, not by rolling the arm around its own axis.
        setWorld(upper, rotation(X, swing).multiply(orientation(upper)));
        setWorld(fore, rotation(X, -6 + .30 * swing).multiply(orientation(fore)));
    }
}

function softenWrists(t, walking) {
    for (const side of suffixes) {
        const hand = bone('hand.' + side), fore = bone('forearm.' + side);
        const arm = point(hand).sub(point(fore)).normalize();
        const q = orientation(hand);
        const palmAxis = palm.get(side).clone().applyQuaternion(q);
        const angle = palmAxis.angleTo(arm);
        // Keep a little relaxed flexion (+ asymmetry), but do not add an axial twist.
        const relaxed = radians(13 + (walking ? 2 * Math.sin(2 * Math.PI * t + (side === 'R' ? Math.PI : 0)) : 0));
        if (angle > relaxed) {
            const pull = Math.min(angle - relaxed, radians(25)) / angle;
            const turn = new Quaternion().identity().slerp(new Quaternion().setFromUnitVectors(palmAxis, arm), pull);
            setWorld(hand, turn.multiply(q));
        }
    }
}

const nodeNames = new Set(names);
const oldNodes = [...original.nodes.entries()].filter(([, n]) => nodeNames.has(n.name));
assert.equal(oldNodes.length, names.length);
const rename = new Map(oldNodes.map(([i], newIndex) => [i, newIndex]));
const indices = new Map(oldNodes.map(([, n], i) => [n.name, i]));
const nodes = oldNodes.map(([, n]) => {
    const copy = { name: n.name };
    for (const key of ['rotation', 'translation', 'scale']) if (n[key]) copy[key] = n[key];
    if (n.children) copy.children = n.children.filter(i => rename.has(i)).map(i => rename.get(i));
    return copy;
});
const clipDoc = {
    asset: { version: '2.0', generator: 'ChatGPT-assisted Amara motion authoring' },
    scene: 0, scenes: [{ nodes: [indices.get('hips')] }], nodes,
    animations: [], buffers: [{ byteLength: 0 }], bufferViews: [], accessors: [],
};
const chunks = [];
let offset = 0;
function accessor(values, type, count, limits) {
    const data = Buffer.alloc(values.length * 4);
    for (let i = 0; i < values.length; i++) data.writeFloatLE(values[i], i * 4);
    const view = clipDoc.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: data.length }) - 1;
    offset += data.length;
    chunks.push(data);
    return clipDoc.accessors.push({ componentType: 5126, count, type, bufferView: view, ...limits }) - 1;
}
const mixer = new AnimationMixer(rig);
for (const clip of gltf.animations) {
    const walk = clip.name === 'Walk';
    assert(walk || clip.name === 'Idle');
    const times = Array.from({ length: Math.round(clip.duration * 60) + 1 }, (_, i) => i / 60);
    const channels = names.flatMap(name => {
        const tracks = [{ name, key: 'quaternion', path: 'rotation', type: 'VEC4', rows: [] }];
        if (name === 'hips') tracks.push({ name, key: 'position', path: 'translation', type: 'VEC3', rows: [] });
        return tracks;
    });
    const action = mixer.clipAction(clip).play();
    // Sample before editing any bone. AnimationMixer can skip unchanged channels between
    // adjacent samples, so interleaving its writes with pose edits can accumulate offsets.
    const originalPoses = times.slice(0, -1).map(time => {
        mixer.setTime(time);
        return names.map(name => {
            const b = bone(name);
            return [b.position.clone(), b.quaternion.clone(), b.scale.clone()];
        });
    });
    action.stop();
    originalPoses.forEach((pose, i) => {
        const time = times[i];
        names.forEach((name, j) => {
            const b = bone(name);
            b.position.copy(pose[j][0]);
            b.quaternion.copy(pose[j][1]);
            b.scale.copy(pose[j][2]);
        });
        if (walk) walkPose(time / clip.duration);
        softenWrists(time / clip.duration, walk);
        for (const track of channels) {
            const values = bones.get(track.name)[track.key].toArray();
            if (track.path === 'rotation' && track.rows.length) {
                const previous = track.rows.at(-1);
                if (values.reduce((sum, v, j) => sum + v * previous[j], 0) < 0) {
                    for (let j = 0; j < values.length; j++) values[j] *= -1;
                }
            }
            track.rows.push(values);
        }
    });
    const input = accessor(times, 'SCALAR', times.length, { min: [0], max: [clip.duration] });
    const animation = { name: clip.name, channels: [], samplers: [] };
    for (const track of channels) {
        track.rows.push(track.rows[0]);
        animation.channels.push({ sampler: animation.samplers.length, target: { node: indices.get(track.name), path: track.path } });
        animation.samplers.push({ input, output: accessor(track.rows.flat(), track.type, times.length), interpolation: 'LINEAR' });
    }
    clipDoc.animations.push(animation);
}
function writeGlb(file, doc, bin) {
    doc.buffers[0].byteLength = bin.length;
    const json = Buffer.from(JSON.stringify(doc));
    const padded = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 32)]);
    const prefix = Buffer.alloc(20), b = Buffer.alloc(8);
    prefix.write('glTF'); prefix.writeUInt32LE(2, 4);
    prefix.writeUInt32LE(28 + padded.length + bin.length, 8);
    prefix.writeUInt32LE(padded.length, 12); prefix.write('JSON', 16);
    b.writeUInt32LE(bin.length); b.writeUInt32LE(0x004e4942, 4);
    fs.writeFileSync(file, Buffer.concat([prefix, padded, b, bin]), { flag: 'wx' });
}
const bin = Buffer.concat(chunks);
writeGlb(target, clipDoc, bin);
