const assert = require('node:assert/strict');

describe('Project information in the city', () => {
    let model;
    before(async () => { model = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/project-info.mjs'); });

    const catalog = [
        {technical_name:'quickvox',name:'QuickVox',archived:true,hidden:false,
            description:'<p>First line <a href="https://example.test/">linked</a>.</p><p>Second &amp; third.</p>',
            created:'2025-11-07T15:26:52.801Z',last_update:'2026-02-13T14:05:52.246331Z',
            project_Page:'http://maserplay.ru/Project/quickvox'},
        {technical_name:'ArcadeGames',name:'ArcadeGames',archived:false,hidden:false,
            description:'An arcade collection.',created:'2024-07-02T21:23:33.367742Z',
            last_update:'2024-07-29T17:54:12.734722Z',repository:'https://github.com/MaserPlay/ArcadeGamesGlfw',
            distributions:[{platform:'GitHub',download_link:'https://github.com/MaserPlay/ArcadeGamesGlfw'},
                {platform:'Unsafe',download_link:'javascript:alert(1)'}]},
    ];

    it('uses the public API fields and never infers archive status from age', () => {
        const archived = model.cityProjectInfo(catalog,'QUICKVOX','en');
        const arcade = model.cityProjectInfo(catalog,'ArcadeGames','en');
        assert.equal(archived.archived,true);
        assert.equal(archived.created,'Nov 7, 2025');
        assert.equal(archived.updated,'Feb 13, 2026');
        assert.equal(arcade.archived,false);
        assert.equal(arcade.created,'Jul 2, 2024');
        assert.equal(arcade.updated,'Jul 29, 2024');
        assert.equal(model.cityProjectInfo(catalog,'FinalContact','en'),undefined);
        assert.equal(model.cityProjectInfo([{...catalog[0],hidden:true}],'quickvox','en'),undefined);
    });

    it('normalizes links and keeps API descriptions as text', () => {
        const quick = model.cityProjectInfo(catalog,'quickvox','en');
        const arcade = model.cityProjectInfo(catalog,'ArcadeGames','en');
        assert.equal(quick.description,'First line linked.\nSecond & third.');
        assert.equal(quick.links[0].url,'https://maserplay.ru/Project/quickvox');
        assert.deepEqual(arcade.links,[{label:'GitHub',url:'https://github.com/MaserPlay/ArcadeGamesGlfw'}]);
        assert.equal(model.catalogDescription('<img src="a"><script>ignore()</script>Valid &#x41;'),'Valid A');
    });

    it('fits eight description lines on the 3D card without rendering dates', () => {
        const drawn=[];
        const context={fillRect(){},beginPath(){},moveTo(){},lineTo(){},stroke(){},createLinearGradient:()=>({addColorStop(){}}),measureText:value=>({width:value.length*14}),fillText:(value,x,y)=>drawn.push({value,y})};
        const info={...model.cityProjectInfo(catalog,'QuickVox','en'),description:'Several words describing the project and its features. '.repeat(24)};
        model.paintProjectInfo(context,720,400,info,model.fallbackProjectInfoLabels(undefined));
        assert.equal(drawn.filter(row=>row.y>=115&&row.y<=333).length,8);
        assert(!drawn.some(row=>row.value.includes('2025')||row.value.includes('2026')));
        assert(drawn.at(-2).value.endsWith('…'));
    });

    it('preserves classic calendar dates and omits unavailable data', () => {
        assert.equal(model.projectDisplayDate('2026-02-13T23:59:59Z','en-US'),'Feb 13, 2026');
        assert.equal(model.projectDisplayDate('2026-02-13','en-US'),'Feb 13, 2026');
        assert.match(model.projectDisplayDate('2026-02-13','ru-RU'), /13.*2026/);
        assert.equal(model.projectDisplayDate('not a date','ru'),undefined);
        assert.equal(model.cityProjectInfo([{technical_name:'new'}],'new','en').created,undefined);
    });
});
