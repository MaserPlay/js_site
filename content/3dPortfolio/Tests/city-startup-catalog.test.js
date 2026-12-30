const assert=require('node:assert/strict');
const base='../../../node_modules/.city-tests/content/3dPortfolio/Public/';
describe('Bounded city startup catalogue',()=>{
 let api;
 before(async()=>{api=await import(base+'city-project-shell-data.mjs')});
 const rows=[{technical_name:'Newest',name:'Newest',created:'2026-03-01',last_update:'2026-04-01',description:'Do not persist',media:[1]},
             {technical_name:'Older',name:'Older',created:'2025-01-01',last_update:'2025-01-01'}];
 function storage(){const map=new Map();return {map,getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v)}}
 it('uses immediate fresh order, falls back within the budget, and never mutates the chosen order on a late resolve',async()=>{
   assert.deepEqual(await api.resolveCityStartupOrder(Promise.resolve(rows),100,()=>undefined),{order:['newest','older'],source:'fresh'});
   let resolve;
   const pending=new Promise(r=>{resolve=r});
   const t=performance.now();
   const fallback=await api.resolveCityStartupOrder(pending,15,()=>undefined);
   assert(performance.now()-t<200);
   assert.deepEqual(fallback,{source:'authored'});
   resolve(rows);await new Promise(r=>setImmediate(r));
   assert.deepEqual(fallback,{source:'authored'});
   assert.deepEqual(await api.resolveCityStartupOrder(Promise.reject(Error('offline')),15,()=>undefined),{source:'authored'});
 });
 it('uses bounded, public sorting metadata for later visits, never full project content',async()=>{
   const s=storage(),now=1e8;
   api.saveCachedCityParcelCatalog([...rows,{technical_name:'Newest'},{technical_name:''}],s,now);
   const raw=[...s.map.values()][0];
   assert(!raw.includes('description')&&!raw.includes('media')&&!raw.includes('Do not persist'));
   const cached=api.readCachedCityParcelCatalog(s,now+1000);
   assert.equal(cached.length,2);
   const result=await api.resolveCityStartupOrder(new Promise(()=>{}),5,()=>cached);
   assert.deepEqual(result,{order:['newest','older'],source:'cached'});
   assert.equal(api.readCachedCityParcelCatalog(s,now+31*86400000),undefined);
   assert.equal(api.readCachedCityParcelCatalog(s,now-1000),undefined);
 });
});
