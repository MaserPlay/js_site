const assert = require('node:assert/strict');

describe('Project order for surveyed city parcels', () => {
    let defaultParcelSort, parcelSortKeys, parseParcelSortChoice, fetchParcelOrder, isParcelPairReversed;

    before(async () => {
        ({ defaultParcelSort, parcelSortKeys, parseParcelSortChoice, fetchParcelOrder, isParcelPairReversed } =
            await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/project-parcel-sort.mjs'));
    });

    it('defaults to newest creation date, with creation at the first slider stop', () => {
        assert.deepEqual(parcelSortKeys, ['created', 'last_update', 'name']);
        assert.deepEqual(parseParcelSortChoice(defaultParcelSort), { key: 'created', descending: true });
    });

    it('sends the API sort and direction unchanged for all six options', async () => {
        for (const key of ['name', 'created', 'last_update']) {
            for (const [direction, descending] of [['asc', false], ['desc', true]]) {
                const choice = parseParcelSortChoice(key + '-' + direction);
                assert.deepEqual(choice, { key, descending });
                const ids = await fetchParcelOrder(choice, async (url, options) => {
                    assert.equal(url.pathname, '/api/projects.json');
                    assert.equal(url.searchParams.get('sort_by'), key);
                    assert.equal(url.searchParams.get('sort_by_descend'), String(descending));
                    assert.equal(options.credentials, 'omit');
                    return { ok: true, json: async () => [
                        { technical_name: ' ArcadeGames ' }, {}, { technical_name: 'Appai' },
                    ] };
                });
                assert.deepEqual(ids, ['arcadegames', 'appai']);
            }
        }
        assert.equal(parseParcelSortChoice('default'), undefined);
        assert.equal(parseParcelSortChoice('name-desc&sort_by=other'), undefined);
    });

    it('keeps unsurveyed entries out of the pair and never moves on a missing project', () => {
        const ids = ['arcadegames', 'quickvox', 'appai'];
        assert.equal(isParcelPairReversed(ids, 'Appai', 'ArcadeGames'), true);
        assert.equal(isParcelPairReversed(ids, 'ArcadeGames', 'Appai'), false);
        assert.equal(isParcelPairReversed(ids, 'Appai', 'missing'), undefined);
    });

    it('does not silently treat an API error or malformed JSON shape as an empty catalog', async () => {
        const choice = parseParcelSortChoice('name-asc');
        await assert.rejects(fetchParcelOrder(choice, async () => ({ ok: false })), /unavailable/);
        await assert.rejects(fetchParcelOrder(choice, async () => ({ ok: true, json: async () => ({}) })), /Invalid/);
    });
});
