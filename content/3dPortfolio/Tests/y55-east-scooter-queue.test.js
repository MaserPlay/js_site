import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

describe('east Y55 curb', function () {
    this.timeout(60_000);

    it('lets a scooter and a walker clear a green curb after wedging side by side', () => {
        const run = spawnSync(process.execPath, [
            'content/3dPortfolio/Tools/soak-city-pedestrians.mjs', 'open', '23', '30', '25', 'jitter', '1',
        ], {
            cwd: fileURLToPath(new URL('../../../', import.meta.url)),
            encoding: 'utf8',
            env: {...process.env,
                CITY_SOAK_INCIDENT:'',
                CITY_SOAK_REPLAY:'content/3dPortfolio/Tests/fixtures/y55-east-scooter-queue-stage1.json',
            },
        });
        assert.ifError(run.error);
        assert.equal(run.signal, null);
        const row = run.stdout.trim().split(/\r?\n/).at(-1);
        assert(row?.startsWith('{'), run.stderr || run.stdout);
        const result = JSON.parse(row);
        assert.equal(result.replay, 'edge.y55.crosswalk.E.0');
        assert(result.admissionsByCrossing[result.replay] >= 2, row);
        assert.deepEqual(result.incidents.filter(x => x.key === result.replay ||
            ['body-overlap', 'outside-route'].includes(x.kind)), []);
    });
});
