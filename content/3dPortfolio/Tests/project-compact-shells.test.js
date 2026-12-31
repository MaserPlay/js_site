const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const {createHash}=require('node:crypto');
const {join}=require('node:path');
const dir='content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/project-interiors-v1';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
describe('Certified compact project shells',()=>{
    let select,load;
    before(async()=>{const m=await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/project-compact-shells.mjs');select=m.compactProjectShell;load=m.loadCompactProjectShell;});
    it('selects only installed candidates tied to exact original and alternate hashes',async()=>{
        const files=(await fs.readdir(dir)).filter(n=>/\.shell\.compact-v[12]\.glb$/.test(n));
        assert(files.length>=7);
        for(const candidate of files){
            const file=candidate.replace(/\.compact-v[12]/,'');
            const original=sha(await fs.readFile(join(dir,file))),packed=sha(await fs.readFile(join(dir,candidate)));
            const path=n=>'/project-interiors-v1/'+n+'?v='+(n===file?original:packed);
            const query=candidate.includes('compact-v2')?'project-compact-morph=1':'';
            assert.deepEqual(select(file,path,query),{url:path(candidate),sha:packed});
            assert.equal(select(file,path,'project-compact-shells=0'),undefined);
            assert.equal(select(file,path,'debug=1'),undefined);
            assert.deepEqual(select(file,path,'debug=1&project-compact-shells=1&'+query),{url:path(candidate),sha:packed});
            assert.equal(select(file,n=>n===file?path(n):n,''),undefined);
            assert.equal(select(file,n=>n===candidate?path(n):n+'?v='+'0'.repeat(64),''),undefined);
        }
        assert(!select('Unknown.shell.glb',n=>n,''));
        const file='QuickVox.shell.glb',v1='QuickVox.shell.compact-v1.glb',v2='QuickVox.shell.compact-v2.glb';
        const hashes=new Map(await Promise.all([file,v1,v2].map(async f=>[f,sha(await fs.readFile(join(dir,f)))])));
        const path=n=>'/project-interiors-v1/'+n+'?v='+hashes.get(n);
        assert.equal(select(file,path,'',true).url,path(v2));
        assert.equal(select(file,path,'',false).url,path(v1));
        assert.equal(select(file,path,'project-compact-morph=0',true).url,path(v1));
        assert.equal(select(file,n=>n===v2?n:path(n),'',true).url,path(v1));
    });
    it('falls back to the original revision without touching the room or another revision',async()=>{
        let calls=[];
        const original=async()=>{calls.push('original');return 'raw';};
        const zipped={url:'/current.shell.compact-v1.glb?v=abc',sha:'abc'};
        assert.equal(await load(zipped,original,async(u,h)=>{calls.push(u,h);return 'candidate';}),'candidate');
        assert.deepEqual(calls,[zipped.url,'abc']);
        calls=[];assert.equal(await load(zipped,original,async u=>{calls.push(u);throw Error('decode or hash mismatch');}),'raw');
        assert.deepEqual(calls,[zipped.url,'original']);
        calls=[];assert.equal(await load(undefined,original,async()=>{throw Error('unexpected');}),'raw');
        assert.deepEqual(calls,['original']);
    });
});
