// Replays the original W.0 green-light deadlock against the real walk network.
// Developed with ChatGPT assistance.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, readFileSync, unlinkSync, rmdirSync, existsSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const west = 'edge.y55.crosswalk.W.0';

describe('West Y55 approach deadlock', function () {
    this.timeout(20000);
    for (const [fps, speed] of [['30','1'], ['jitter','3']]) {
        it('drains the pinched queue and scooter on green at ' + speed + '×, ' + fps, () => {
            const dir = mkdtempSync(join(tmpdir(), 'city-west-taper-test-'));
            const report = join(dir, 'report.json');
            try {
                const child = spawnSync(process.execPath, ['content/3dPortfolio/Tools/soak-city-pedestrians.mjs',
                    'open', '23', '36', '18', fps, speed, report], { encoding: 'utf8',
                    env: { ...process.env, CITY_SOAK_REPLAY: 'content/3dPortfolio/Tests/fixtures/west-y55-queue-stage1.json',
                        CITY_SOAK_INCIDENT: west } });
                // The comprehensive soak can still report unrelated queues.
                // Assert this specific release against the original snapshot.
                assert(existsSync(report), child.error?.message ?? child.stderr ?? child.stdout);
                const { greenWindows, incidents } = JSON.parse(readFileSync(report, 'utf8'));
                const admissions = greenWindows.filter(w => w.id === west).flatMap(w => w.admissions);
                assert(admissions.some(row => row.id === 33 && row.at < 6), 'front walker must cross');
                assert(admissions.some(row => row.id === 2 && row.at < 8), 'yielding scooter recovers and crosses');
                assert(admissions.length >= 5, 'the remaining queue must continue on the same green');
                assert(!incidents.some(i => ['entered-on-red', 'body-overlap', 'stopped-on-zebra'].includes(i.kind)));
                assert(!incidents.some(i => i.kind === 'waiting-on-green' && i.key === west));
            } finally {
                if (existsSync(report)) unlinkSync(report);
                rmdirSync(dir);
            }
        });
    }
});
