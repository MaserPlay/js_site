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
    it('sorts both directions from the cached catalogue, including stable tie reversal, without I/O', async()=>{
        const {sortCachedParcelCatalog}=await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/project-parcel-sort.mjs');
        const data=[{technical_name:'b',name:'B',created:'2025-01-01',last_update:'2026-06-01'},
            {technical_name:'a',name:'A',created:'2025-01-01',last_update:'2026-05-01'},
            {technical_name:'c',name:'C',created:'2026-01-01',last_update:'2025-01-01'}];
        for(const key of ['created','last_update','name']){
            const asc=sortCachedParcelCatalog(data,{key,descending:false});
            const desc=sortCachedParcelCatalog(data,{key,descending:true});
            assert.deepEqual(desc,[...asc].reverse());
        }
        assert.deepEqual(sortCachedParcelCatalog(data,{key:'created',descending:false}),['a','b','c']);
        assert.deepEqual(sortCachedParcelCatalog(data,{key:'last_update',descending:false}),['c','a','b']);
        assert.equal(sortCachedParcelCatalog([{technical_name:'a'}],{key:'name',descending:false}),undefined);
        assert.equal(data[0].technical_name,'b');
    });
});
