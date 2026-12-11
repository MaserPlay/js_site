// Real Amara mesh and clip regression, developed with ChatGPT assistance.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

describe('Amara pedestrian motion', () => {
    it('transfers weight, rolls heel to toe, and relaxes the wrists', async function () {
        const pack = path.resolve(__dirname, '../content/3dPortfolio/exports/actors-runtime-candidate-v13-native-vehicles');
        const base = fs.readFileSync(path.join(pack, 'pedestrians.glb'));
        const motion = fs.readFileSync(path.join(pack, 'amara-motion.glb'));
        if ([base, motion].some(b => b.toString('utf8', 0, 42).startsWith('version https://git-lfs.github.com/spec/'))) this.skip();

        const [T, { GLTFLoader }, { clone }] = await Promise.all([
            import('three'), import('three/addons/loaders/GLTFLoader.js'),
            import('three/addons/utils/SkeletonUtils.js'),
        ]);
        const beforeGlobals = { self: globalThis.self, createImageBitmap: globalThis.createImageBitmap };
        let original, candidate;
        try {
            globalThis.self = globalThis;
            globalThis.createImageBitmap = async () => ({ width: 1, height: 1, close() {} });
            const load = bytes => new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
            [original, candidate] = await Promise.all([load(base), load(motion)]);
        } finally {
            for (const [k, v] of Object.entries(beforeGlobals)) {
                if (v === undefined) delete globalThis[k]; else globalThis[k] = v;
            }
        }

        const catalog = JSON.parse(fs.readFileSync(path.join(pack, 'pedestrian-catalog.json')));
        const manifest = JSON.parse(fs.readFileSync(path.join(pack, 'candidate-manifest.json')));
        const amara = catalog.models.find(model => model.id === 'city-people.amara.default.high');
        const hash = data => crypto.createHash('sha256').update(data).digest('hex');
        assert.equal(hash(base), amara.sha256);
        assert.equal(hash(motion), manifest.assets['amara-motion.glb'].sha256);
        assert.equal(amara.animations.walkSource, 'amara-motion.glb');
        assert.equal(amara.animations.idleSource, 'amara-motion.glb');
        assert.equal(amara.animations.plantedIdle, undefined);
        assert(catalog.models.filter(model => model.id.includes('daniel')).every(model => model.animations.plantedIdle));
        assert.equal(candidate.scene.getObjectsByProperty('isMesh', true).length, 0);

        const source = original.scene.children.find(o => o.userData.web_id === amara.nodeId);
        assert(source);
        const point = b => b.getWorldPosition(new T.Vector3());
        function samples(clip) {
            assert(clip?.validate());
            const actor = clone(source);
            const bone = name => actor.getObjectByName(name);
            const variant = actor.children.find(o => o.userData.web_variant_id === amara.meshNodeId);
            const skin = variant.children.find(o => o.material?.name === 'woman skin');
            assert(skin?.isSkinnedMesh);
            const { position, skinIndex, skinWeight } = skin.geometry.attributes;
            // Palm direction uses the skin mesh. Using only two bone axes missed the warped hand.
            const palms = ['L', 'R'].map(side => {
                const hand = bone('hand' + side), fore = bone('forearm' + side);
                const handIdx = skin.skeleton.bones.indexOf(hand), vertices = [];
                for (let i = 0; i < position.count; i++) {
                    let handWeight = 0;
                    for (let j = 0; j < 4; j++) if (skinIndex.getComponent(i, j) === handIdx) handWeight += skinWeight.getComponent(i, j);
                    if (handWeight >= .85) vertices.push(i);
                }
                assert(vertices.length > 100);
                const v = new T.Vector3();
                return () => {
                    const wrist = point(hand), palm = new T.Vector3();
                    let n = 0;
                    for (const i of vertices) {
                        skin.getVertexPosition(i, v);
                        skin.localToWorld(v).sub(wrist);
                        if (v.length() >= .05 && v.length() <= .125) { palm.add(v); n++; }
                    }
                    assert(n > 100);
                    return T.MathUtils.radToDeg(palm.angleTo(wrist.clone().sub(point(fore))));
                };
            });
            const shoes = variant.children.find(o => o.material?.name === 'woman shoes03');
            assert(shoes?.isSkinnedMesh);
            const feet = [bone('footL'), bone('footR')];
            const { position: bootPosition, skinIndex: bootIndex, skinWeight: bootWeight } = shoes.geometry.attributes;
            const shoePoints = feet.map(foot => {
                const joint = shoes.skeleton.bones.indexOf(foot), vertices = [];
                for (let i = 0; i < bootPosition.count; ++i) {
                    let w = 0;
                    for (let k = 0; k < 4; ++k) if (bootIndex.getComponent(i, k) === joint) w += bootWeight.getComponent(i, k);
                    if (w >= .85) vertices.push(i);
                }
                assert(vertices.length > 100);
                return vertices;
            });
            const v = new T.Vector3();
            function sampleFeet() {
                return feet.map((foot, i) => {
                    let sole = Infinity;
                    for (const index of shoePoints[i]) {
                        shoes.getVertexPosition(index, v);
                        shoes.localToWorld(v);
                        sole = Math.min(sole, v.y);
                    }
                    return { ankle: point(foot), sole, q: foot.getWorldQuaternion(new T.Quaternion()) };
                });
            }
            const skirt = variant.children.find(o => o.material?.name === 'woman female_elegantsuit01');
            assert(skirt?.isSkinnedMesh);
            const skirtVertices = skirt.geometry.attributes.position, edges = skirt.geometry.index;
            const rearSeam = new Map(), a = new T.Vector3(), b = new T.Vector3();
            for (let i = 0; i < edges.count; i += 3) {
                for (let j = 0; j < 3; j++) {
                    const left = edges.getX(i + j), right = edges.getX(i + (j + 1) % 3);
                    a.fromBufferAttribute(skirtVertices, left);
                    b.fromBufferAttribute(skirtVertices, right);
                    const length = a.distanceTo(b);
                    if (Math.abs((a.x + b.x) / 2) < .035 && (a.z + b.z) / 2 < -.04 &&
                            (a.y + b.y) / 2 > .5 && (a.y + b.y) / 2 < .85 && length > .0035) {
                        rearSeam.set([Math.min(left, right), Math.max(left, right)].join(':'), { left, right, length });
                    }
                }
            }
            assert(rearSeam.size > 20);
            const seamStretch = () => Math.max(...[...rearSeam.values()].map(({ left, right, length }) => {
                skirt.getVertexPosition(left, a);
                skirt.getVertexPosition(right, b);
                const travel = a.distanceTo(b);
                return travel - length > .016 ? travel / length : 1;
            }));
            const mixer = new T.AnimationMixer(actor);
            mixer.clipAction(clip).play();
            return Array.from({ length: 60 }, (_, i) => {
                mixer.setTime(clip.duration * i / 60);
                actor.updateMatrixWorld(true);
                const across = point(bone('upper_armR')).sub(point(bone('upper_armL')));
                return {
                    sway: point(bone('hips')).x,
                    shoulders: T.MathUtils.radToDeg(Math.atan2(across.z, across.x)),
                    arm: point(bone('handL')).z,
                    wristAngles: palms.map(measure => measure()),
                    feet: sampleFeet(), seamStretch: seamStretch(),
                };
            });
        }
        const range = (rows, key) => Math.max(...rows.map(r => r[key])) - Math.min(...rows.map(r => r[key]));
        for (const name of ['Walk', 'Idle']) {
            const old = T.AnimationClip.findByName(original.animations, name);
            const clip = T.AnimationClip.findByName(candidate.animations, name);
            assert.equal(clip?.duration, old.duration);
            for (const track of clip.tracks) {
                assert(T.PropertyBinding.findNode(source, T.PropertyBinding.parseTrackName(track.name).nodeName)?.isBone);
            }
            const before = samples(old), after = samples(clip);
            if (name === 'Walk') {
                assert(range(after, 'sway') > .03 && range(after, 'sway') < .045);
                assert(range(after, 'shoulders') > 11 && range(after, 'shoulders') < 15);
                assert(range(after, 'arm') > .22);
                for (let f = 0; f < 2; f++) {
                    const start = f * 30 + 9;
                    const worldContact = after.slice(start, start + 13).map((row, i) =>
                        row.feet[f].ankle.z + i * amara.animations.walkCycleSpeedMps / 60);
                    assert(Math.max(...worldContact) - Math.min(...worldContact) < .005);
                }
                assert(after.every(row => row.seamStretch < 1.8), 'rear skirt seam must not stretch between opposite thighs');
            }
            for (let i = 0; i < after.length; i++) {
                assert(after[i].wristAngles.every(a => a > 5 && a < 21));
                after[i].feet.forEach((p, f) => {
                    const oldFoot = before[i].feet[f];
                    const phase = (i + 30 * f) % 60;
                    const pitch = T.MathUtils.radToDeg(new T.Euler().setFromQuaternion(
                        p.q.clone().multiply(oldFoot.q.clone().invert())).x);
                    if (name === 'Idle' || (phase >= 9 && phase <= 21)) {
                        assert(p.ankle.distanceTo(oldFoot.ankle) < .003);
                        assert(Math.abs(pitch) < .15);
                    }
                    if (name === 'Walk' && phase === 0) assert(pitch < -15 && pitch > -19);
                    if (name === 'Walk' && phase === 30) assert(pitch > 24 && pitch < 30);
                    assert(Math.abs(p.sole - oldFoot.sole) < .003, 'sole must not sink or float as it rolls');
                });
            }
        }
    });
});
