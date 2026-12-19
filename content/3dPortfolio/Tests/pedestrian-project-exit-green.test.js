// ChatGPT-assisted reproduction: a visit blocks both green directions at west Y55.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

describe('Project exit beside west Y55', function () {
    this.timeout(60_000);

    it('lets both sides use green with real signal phases and mixed traffic', () => {
        const run = spawnSync(process.execPath, [
            'content/3dPortfolio/Tools/soak-city-pedestrians.mjs', 'mixed', '23', '36', '85', 'jitter', '1',
        ], {
            cwd: fileURLToPath(new URL('../../../', import.meta.url)),
            encoding: 'utf8',
            env: {...process.env, CITY_SOAK_EXPORT:'astra-stage1', CITY_SOAK_REPLAY:'', CITY_SOAK_INCIDENT:''},
        });
        assert.ifError(run.error);
        assert.equal(run.signal, null);
        const row = run.stdout.trim().split(/\r?\n/).at(-1);
        assert(row?.startsWith('{'), run.stderr || run.stdout);
        const { incidents, admissionsByCrossing } = JSON.parse(row);
        const west = ['edge.y55.crosswalk.W.0', 'edge.y55.crosswalk.W.1'];
        for (const id of west) assert(admissionsByCrossing[id] > 0, id + ' is used');
        assert.deepEqual(incidents.filter(({ kind, key }) =>
            ['entered-on-red', 'stopped-on-zebra', 'body-overlap'].includes(kind) ||
            west.includes(key) && ['waiting-on-green', 'oscillating-on-green'].includes(kind)), []);
        const rejoin = incidents.find(({ key }) => key === 'visit.lava-promenade');
        assert((rejoin?.seconds ?? 0) < 50, 'the lava promenade exit must clear before it blocks successive cycles');
    });
});
