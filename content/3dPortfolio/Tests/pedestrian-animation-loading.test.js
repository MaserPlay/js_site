// Optional pedestrian clip loading coverage developed with ChatGPT assistance.
const assert = require('node:assert/strict');

describe('Per-model pedestrian clips', () => {
    it('loads one shared Walk override and falls back without changing the other model', async () => {
        const { StreetCrowd } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/street-crowd.mjs');
        const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
        const { AnimationClip, Bone, Group, VectorKeyframeTrack } = await import('three');
        const source = new Group();
        source.userData.web_id = 'rig';
        const hips = new Bone();
        hips.name = 'hips';
        source.add(hips);
        const make = (name, length, bone = 'hips') => new AnimationClip(name, length, [
            new VectorKeyframeTrack(bone + '.position', [0, length], [0, 0, 0, 0, 0.01, 0]),
        ]);
        const walk = make('Walk', 2);
        const idle = make('Idle', 3);
        const alternate = make('Walk', 1);
        const models = ['base', 'override-a', 'override-b', 'incompatible'].map((id, i) => {
            const mesh = new Group();
            mesh.userData.web_id = id;
            source.add(mesh);
            const animations = { walk: 'Walk', idle: 'Idle' };
            if (i > 0) animations.walkSource = i < 3 ? 'new-walk.glb' : 'different-rig.glb';
            return { id, url: 'pedestrians.glb', nodeId: 'rig', meshNodeId: id, animations };
        });
        const baseUrl = 'http://pedestrian-test.invalid';
        const originalFetch = globalThis.fetch;
        const originalLoad = GLTFLoader.prototype.loadAsync;
        const originalParse = GLTFLoader.prototype.parseAsync;
        const loads = [];
        try {
            globalThis.fetch = async url => {
                if (url === baseUrl + '/pedestrian-catalog.json') return Response.json({ models });
                assert.equal(url, baseUrl + '/pedestrians.glb');
                loads.push('pedestrians.glb');
                return new Response(new Uint8Array([0x67, 0x6c, 0x54, 0x46]));
            };
            GLTFLoader.prototype.parseAsync = async (data, path) => {
                assert.equal(path, baseUrl + '/');
                assert.deepEqual([...new Uint8Array(data)], [0x67, 0x6c, 0x54, 0x46]);
                return { scene: source, animations: [walk, idle] };
            };
            GLTFLoader.prototype.loadAsync = async url => {
                assert(url.startsWith(baseUrl + '/'));
                const file = url.slice(baseUrl.length + 1);
                loads.push(file);
                if (file === 'new-walk.glb') return { animations: [alternate] };
                if (file === 'different-rig.glb') return { animations: [make('Walk', 1, 'absentBone')] };
                assert.fail(file);
            };
            const crowd = StreetCrowd.create({ edges: [], controls: [], signalGroups: [] }, new Group(), () => false);
            await crowd.loadPedestrians(baseUrl);
            assert.deepEqual(loads, ['pedestrians.glb', 'new-walk.glb', 'different-rig.glb']);
            assert.deepEqual(crowd.prototypes.map(p => p.walk.duration), [2, 1, 1, 2]);
            assert(crowd.prototypes.every(p => p.idle === idle && !p.plantOnStop));
        } finally {
            globalThis.fetch = originalFetch;
            GLTFLoader.prototype.loadAsync = originalLoad;
            GLTFLoader.prototype.parseAsync = originalParse;
        }
    });
});
