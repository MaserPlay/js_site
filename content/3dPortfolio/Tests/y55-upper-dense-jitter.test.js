import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

// Regression for a garden-visit route blocking the receiving curb of an
// already-admitted walker. Other sidewalk jams are tracked separately.
describe('upper Y55 at dense jittery frame rates', function () {
    this.timeout(60_000);

    it('clears the occupied upper zebra and starts both opposing queues', () => {
        const run = spawnSync(process.execPath, [
            'content/3dPortfolio/Tools/soak-city-pedestrians.mjs', 'open', '23', '44', '25', 'jitter', '1',
        ], {
            cwd: fileURLToPath(new URL('../../../', import.meta.url)),
            encoding: 'utf8',
            env: {...process.env,
                CITY_SOAK_INCIDENT:'',
                CITY_SOAK_REPLAY:'content/3dPortfolio/Tests/fixtures/y55-upper-dense-jitter-stage1.json',
            },
        });
        assert.ifError(run.error);
        assert.equal(run.signal,null);
        const row = run.stdout.trim().split(/\r?\n/).at(-1);
        assert(row?.startsWith('{'), run.stderr || run.stdout);
        const result = JSON.parse(row);
        assert.equal(result.replay, 'edge.avenue.pedestrian.inner.top');
        assert.equal(result.export, 'astra-stage1');
        assert(result.admissionsByCrossing['edge.avenue.pedestrian.inner.top'] > 0);
        assert(result.admissionsByCrossing['edge.avenue.pedestrian.outer.top'] > 0);
        const relevant = result.incidents.filter(x => x.kind === 'body-overlap' || x.kind === 'entered-on-red' ||
            (x.key === 'edge.avenue.pedestrian.inner.top' || x.key === 'edge.avenue.pedestrian.outer.top') &&
                ['stopped-on-zebra', 'waiting-on-green', 'oscillating-on-green'].includes(x.kind));
        assert.deepEqual(relevant, []);
    });
});
