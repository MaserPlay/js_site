const assert=require('node:assert/strict');
const fs=require('node:fs');
const crypto=require('node:crypto');
const path=require('node:path');
const ejs=require('ejs');
const express=require('express');
const request=require('supertest');
const {registerRoutes}=require('../node_modules/.city-tests/server/controller.js');
const {pagesRouter}=require('../node_modules/.city-tests/server/pages.js');

const root='static/vendor/city-ui-v1/';
const files={
 'bootstrap.css':'d85327d99c7a3ee1f9b5d0500d1370acea3ad2db39c163c2f51f232baedbdede',
 'bootstrap.bundle.js':'e4fd49181388c48ec5040bd3fe66f57c29c8e67fcd8502b3354b96ec7ab47cc7',
 'jquery.js':'fc9a93dd241f6b045cbff0481cf4e1901becd0e12fb45166a8f17f95823f0b1a',
 'bootstrap-icons.css':'a5d6387a32ca3baec4d02336b5b3edab50c9dd518355576a011ea3dd9c1d884e',
 'fonts/bootstrap-icons.woff2':'6c75710364a1ca5604267716f6d28997b26319fdb078cf11e0b42ab66ff2ea61',
 'fonts/bootstrap-icons.woff':'f55513b7b591cb84a3b87ff0e34ea24d4831d6fedc22e54b911ca64b5b544a15',
 'site.css':'6390eb86d63bde57d280dd46e98ea000ec335ab25ce4bc04837e6899d0fcee67',
};
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const baseTemplate=path.resolve('views/base/main.ejs');
function page(localCityUi, activeEvent='') {
 const data={name:'Test',description:'Test',styleOfPage:2,pageStyle:()=>({2:'Bare',Standart:0}),pageLayout:{template:'../layouts/bare'},
 getLocale:()=> 'ru',theme:()=> 'dark',event:()=>activeEvent,eventGoingSnow:()=>false,
 css_include:s=>s+'.min.css',js_include:s=>s+'.min.js',
 is_static_file_exists:()=>false,is_content_file_exists:()=>false,body:'',style:'',meta:'',script:''};
 if(localCityUi!==undefined)data.localCityUi=localCityUi;
 return ejs.render(fs.readFileSync(baseTemplate,'utf8'),data,{filename:baseTemplate});
}
describe('Local pinned interface assets for the city',()=>{
 it('preserves byte-identical UI dependencies, licenses and relative icon fonts',()=>{
   for(const [file,hash] of Object.entries(files))assert.equal(sha(fs.readFileSync(root+file)),hash,file);
   for(const file of ['bootstrap-LICENSE','jquery-LICENSE','bootstrap-icons-LICENSE','PROVENANCE.txt'])assert.ok(fs.statSync(root+file).size>100);
   assert.match(fs.readFileSync(root+'bootstrap-icons.css','utf8'),/fonts\/bootstrap-icons\.woff2/);
   assert.doesNotMatch(fs.readFileSync(root+'site.css','utf8'),/@import|url\(/);
 });
 it('uses local exact CSS and scripts for the city only, retaining the shared other-page layout',()=>{
   const local=page(true),normal=page(undefined);
   for(const file of ['bootstrap.css','bootstrap.bundle.js','jquery.js','bootstrap-icons.css','site.css']){
      assert.ok(local.includes('/vendor/city-ui-v1/'+file),file);
      assert.ok(!normal.includes('/vendor/city-ui-v1/'+file),file);
   }
   assert.doesNotMatch(local,/https:\/\/(?:maserplay\.ru\/css\/site|cdn\.jsdelivr\.net\/npm\/bootstrap|code\.jquery\.com)/);
   assert.match(normal,/https:\/\/maserplay\.ru\/css\/site\.min\.css/);
   assert.match(normal,/https:\/\/code\.jquery\.com\/jquery-3\.7\.1/);
 });
 it('advertises local mode only for the city and serves versioned dependencies with correct HTTP types',async()=>{
   const pages=express();pages.use((req,res,next)=>{res.__=v=>v;res.render=(_,o)=>res.json({localCityUi:o.localCityUi??false});next();});pages.use(pagesRouter);
   await request(pages).get('/content/3dPortfolio').expect(200,{localCityUi:true});
   await request(pages).get('/content/CsvReader').expect(200,{localCityUi:false});
   const app=express();registerRoutes(app);
   for(const [file,mime] of [['site.css',/text\/css/],['jquery.js',/javascript/],['fonts/bootstrap-icons.woff2',/font\/woff2/]]){
      await request(app).get('/vendor/city-ui-v1/'+file).expect(200).expect('Content-Type',mime).expect('Cache-Control',/immutable/);
   }
 });
 it('quotes the seasonal event attribute in HTML syntax, escaping only its value',()=>{
   const tag=html=>html.match(/<html[^>]*>/)[0];
   assert.match(tag(page(true,'snow')),/data-bs-event-theme="snow"/);
   assert.doesNotMatch(tag(page(true)),/data-bs-event-theme/);
   assert.match(tag(page(true,'snow" test')),/data-bs-event-theme="snow&#34; test"/);
 });});
