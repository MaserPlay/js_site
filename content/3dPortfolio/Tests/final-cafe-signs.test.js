const assert = require('node:assert/strict');
const fs = require('node:fs/promises');

const base = 'content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/';
const split = 'project-interiors-v1/';
const plaques = /^CP \u2022 (label |link_)(api|email|github)$/;

async function model(path) {
    const bytes = await fs.readFile(base + path);
    if (bytes.toString('utf8', 0, 40).startsWith('version https://git-lfs.github.com/spec')) return;
    assert.equal(bytes.toString('ascii', 0, 4), 'glTF');
    assert.equal(bytes.readUInt32LE(8), bytes.length);
    return JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
}

describe('Final cafe signs', () => {
    it('keeps the cafe contact board indoors and leaves no legacy plaques on the exterior', async function () {
        const [original, outside, inside, detail] = await Promise.all([
            model('buildings/FinalContact.glb'),
            model(split + 'FinalContact.shell.glb'),
            model(split + 'FinalContact.interior.glb'),
            model(split + 'FinalContact.detail.glb'),
        ]);
        if (!original || !outside || !inside || !detail) this.skip();
        const names = doc => doc.meshes[0].primitives.map(p => p.extras.sourceNode);
        assert.equal(names(original).filter(name => plaques.test(name)).length, 12);
        assert.deepEqual([...names(outside), ...names(inside)].sort(),
            names(original).filter(name => !plaques.test(name)).sort());
        assert.ok(detail.nodes.some(n => n.extras?.web_role === 'final-contact-links'));
        assert.ok(inside.nodes.some(n => n.extras?.city_role === 'message'));
    });
});
