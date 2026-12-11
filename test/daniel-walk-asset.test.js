// Real GLB gait regression developed with ChatGPT assistance.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

describe('Daniel walk animation asset', () => {
    it('binds to the city rig, transfers weight and reduces flat-stance skating', async function () {
        const pack = path.resolve(__dirname, '../content/3dPortfolio/exports/actors-runtime-candidate-v13-native-vehicles');
        const base = fs.readFileSync(path.join(pack, 'pedestrians.glb'));
        const trial = fs.readFileSync(path.join(pack, 'daniel-walk.glb'));
        // A checkout without downloaded LFS payloads cannot run an asset regression.
        if ([base, trial].some(bytes => bytes.subarray(0, 42).toString().startsWith('version https://git-lfs.github.com/spec/'))) this.skip();

        const [T, { GLTFLoader }, { clone }] = await Promise.all([
            import('three'), import('three/addons/loaders/GLTFLoader.js'),
            import('three/addons/utils/SkeletonUtils.js'),
        ]);
        const self = globalThis.self;
        const bitmap = globalThis.createImageBitmap;
        let original, candidate;
        try {
            globalThis.self = globalThis;
            globalThis.createImageBitmap = async () => ({ width: 1, height: 1, close() {} });
            const load = bytes => new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
            [original, candidate] = await Promise.all([load(base), load(trial)]);
        } finally {
            if (self === undefined) delete globalThis.self; else globalThis.self = self;
            if (bitmap === undefined) delete globalThis.createImageBitmap; else globalThis.createImageBitmap = bitmap;
        }

        const rig = original.scene.children.find(object => object.userData.web_id === 'city-people.rig.v1');
        const old = T.AnimationClip.findByName(original.animations, 'Walk');
        const clip = T.AnimationClip.findByName(candidate.animations, 'Walk');
        assert(clip?.validate());
        assert.equal(clip.duration, 1);
        assert.equal(candidate.animations.length, 1);
        assert.equal(candidate.scene.getObjectsByProperty('isMesh', true).length, 0);
        assert.deepEqual(clip.tracks.map(track => track.name), old.tracks.map(track => track.name));
        for (const track of clip.tracks) {
            assert(T.PropertyBinding.findNode(rig, T.PropertyBinding.parseTrackName(track.name).nodeName)?.isBone, track.name);
        }

        const sample = animation => {
            const actor = clone(rig);
            const mixer = new T.AnimationMixer(actor);
            mixer.clipAction(animation).play();
            const hips = actor.getObjectByName('hips');
            const left = actor.getObjectByName('footL');
            const anchor = new T.Vector3();
            const world = new T.Vector3();
            let drift = 0, minX = Infinity, maxX = -Infinity;
            for (let frame = 0; frame < 60; ++frame) {
                const time = frame / 60;
                mixer.setTime(time);
                // Simulate nominal +Z travel over the left foot's flat stance.
                left.getWorldPosition(world);
                world.z += 1.3 * time;
                if (frame === 0) anchor.copy(world);
                if (frame < 24) drift = Math.max(drift, Math.hypot(world.x - anchor.x, world.z - anchor.z));
                const x = hips.getWorldPosition(world).x;
                minX = Math.min(minX, x);
                maxX = Math.max(maxX, x);
            }
            return { drift, lateralTransfer: maxX - minX };
        };
        const before = sample(old), after = sample(clip);
        assert(after.drift < 0.03 && after.drift < before.drift * 0.5);
        assert(after.lateralTransfer > 0.04 && after.lateralTransfer < 0.07);
    });
});
