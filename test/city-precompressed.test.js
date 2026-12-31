const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const http=require('node:http');
const zlib=require('node:zlib');
const crypto=require('node:crypto');
const express=require('express');
const compression=require('compression');
const {registerRoutes}=require('../node_modules/.city-tests/server/controller.js');
const {getContentClass}=require('../node_modules/.city-tests/server/content-registry.js');
const {selectPrecompressedCityAsset}=require('../node_modules/.city-tests/content/3dPortfolio/Server/asset-cache.js');
const relative='exports/actors-runtime-candidate-v13-native-vehicles/astra-stage1/chunks-v3/city-core.lawn.glb';

function rawRequest(port,url,headers={},method='GET'){
    return new Promise((resolve,reject)=>{
        const req=http.request({host:'127.0.0.1',port,path:url,headers,method},res=>{const parts=[];res.on('data',part=>parts.push(part));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(parts)}));});
        req.on('error',reject);req.end();
    });
}

describe('Immutable city core Brotli representation',()=>{
    let content,originalPolicy,server,root,privateDir,raw,br,sha,url,port;
    before(async()=>{
        raw=await fs.readFile('content/CsvReader/index.ts');sha=crypto.createHash('sha256').update(raw).digest('hex');
        br=zlib.brotliCompressSync(raw,{params:{[zlib.constants.BROTLI_PARAM_QUALITY]:9}});
        root=await fs.mkdtemp(path.join(os.tmpdir(),'city-precompressed-test-'));privateDir=path.join(root,'.precompressed-brotli');await fs.mkdir(privateDir);await fs.writeFile(path.join(privateDir,sha+'.br'),br);
        content=await getContentClass('CsvReader');originalPolicy=content.publicAssetCachePolicy;
        content.publicAssetCachePolicy=async(req,file)=>{
            assert.equal(file,'index.ts');
            if(req.query.v!==undefined&&req.query.v!==sha)return {status:410,cacheControl:'no-store'};
            return {etag:`W/"sha256-${sha}"`,cacheControl:'public, max-age=259200, immutable',lastModified:false,
                ...await selectPrecompressedCityAsset(req,relative,sha,privateDir)};
        };
        const app=express();app.use(compression());registerRoutes(app);
        await new Promise(resolve=>{server=app.listen(0,'127.0.0.1',resolve);});port=server.address().port;
        url='/content/CsvReader/index.ts?v='+sha;
    });
    after(async()=>{if(content)content.publicAssetCachePolicy=originalPolicy;if(server)await new Promise(resolve=>server.close(resolve));if(root){await fs.unlink(path.join(privateDir,sha+'.br')).catch(()=>{});await fs.rmdir(privateDir);await fs.rmdir(root);}});
    it('sends exact encoded bytes once with original ETag, content type/length and Vary',async()=>{
        const r=await rawRequest(port,url,{'Accept-Encoding':'gzip, deflate, br, zstd'});
        assert.equal(r.status,200);assert.equal(r.headers['content-encoding'],'br');assert.equal(r.headers['content-type'],'model/gltf-binary');
        assert.equal(Number(r.headers['content-length']),br.length);assert.match(r.headers.vary,/Accept-Encoding/i);
        assert.equal(r.headers.etag,`W/"sha256-${sha}"`);assert.equal(r.headers['cache-control'],'public, max-age=259200, immutable');
        assert(r.body.equals(br));assert(zlib.brotliDecompressSync(r.body).equals(raw));
    });
    it('respects br=0 with wildcard and identity preference; unversioned and stale hashes do not use companion',async()=>{
        const disabled=await rawRequest(port,url,{'Accept-Encoding':'br;q=0, *;q=1'});assert.equal(disabled.status,200);assert.notEqual(disabled.headers['content-encoding'],'br');assert.match(disabled.headers.vary,/Accept-Encoding/i);
        const identity=await rawRequest(port,url,{'Accept-Encoding':'identity, br;q=0.1'});assert.equal(identity.status,200);assert.equal(identity.headers['content-encoding'],undefined);assert(identity.body.equals(raw));
        const mutable=await rawRequest(port,'/content/CsvReader/index.ts',{'Accept-Encoding':'identity'});assert.equal(mutable.status,200);assert(mutable.body.equals(raw));
        const stale=await rawRequest(port,'/content/CsvReader/index.ts?v='+'0'.repeat(64),{'Accept-Encoding':'br'});assert.equal(stale.status,410);assert.equal(stale.headers['cache-control'],'no-store');
    });
    it('keeps HEAD, conditional 304 and original byte-range semantics',async()=>{
        const head=await rawRequest(port,url,{'Accept-Encoding':'br'},'HEAD');assert.equal(head.status,200);assert.equal(head.body.length,0);assert.equal(Number(head.headers['content-length']),br.length);assert.equal(head.headers['content-encoding'],'br');
        const conditional=await rawRequest(port,url,{'Accept-Encoding':'br','If-None-Match':`W/"sha256-${sha}"`});assert.equal(conditional.status,304);assert.equal(conditional.body.length,0);assert.match(conditional.headers.vary,/Accept-Encoding/i);
        const range=await rawRequest(port,url,{'Accept-Encoding':'br, identity','Range':'bytes=0-15'});assert.equal(range.status,206);assert.equal(range.headers['content-range'],`bytes 0-15/${raw.length}`);assert.notEqual(range.headers['content-encoding'],'br');assert(range.body.equals(raw.subarray(0,16)));
    });
    it('falls back to original when the private companion is absent',async()=>{
        await fs.unlink(path.join(privateDir,sha+'.br'));
        const r=await rawRequest(port,url,{'Accept-Encoding':'identity'});assert.equal(r.status,200);assert(r.body.equals(raw));
        const accepted=await rawRequest(port,url,{'Accept-Encoding':'br'});assert.equal(accepted.status,200);assert.match(accepted.headers.vary,/Accept-Encoding/i);
        assert((accepted.headers['content-encoding']==='br'?zlib.brotliDecompressSync(accepted.body):accepted.body).equals(raw));
    });
});
