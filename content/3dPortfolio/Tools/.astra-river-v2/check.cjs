const {registerHooks}=require('node:module');
const {join,resolve,basename}=require('node:path');
const {readFileSync:read,existsSync}=require('node:fs');
const {pathToFileURL,fileURLToPath}=require('node:url');
const ts=require('typescript');
process.chdir(join(__dirname,'..','..','..','..'));
const dir=resolve('content/3dPortfolio/Public');
function overlay(name){
 const file=resolve(name);
 if(!file.startsWith(dir+require('node:path').sep))return name;
 const alt=join(__dirname,'water',file.slice(dir.length+1));
 return existsSync(alt)?alt:name;
}
const options={strict:true,noEmit:true,skipLibCheck:true,target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.NodeNext,moduleResolution:ts.ModuleResolutionKind.NodeNext};
const host=ts.createCompilerHost(options);
const original=host.readFile;
host.readFile=f=>original(overlay(f));
const program=ts.createProgram([join(dir,'city-river-water.mts'),join(__dirname,'grass/city-grass.mts')],options,host);
const errors=ts.getPreEmitDiagnostics(program);
if(errors.length)throw Error(ts.formatDiagnostics(errors,host));
console.log('Candidate types OK');
registerHooks({
 resolve(id,context,next){
 const match=id.match(/^(?:\.\.\/)+node_modules\/\.city-tests\/content\/3dPortfolio\/Public\/(.*)\.mjs$/);
 if(match)return {shortCircuit:true,url:pathToFileURL(join(dir,match[1]+'.mts')).href};
 if(context.parentURL?.endsWith('.mts')&&id.endsWith('.mjs'))return {shortCircuit:true,url:new URL(id.replace(/\.mjs$/,'.mts'),context.parentURL).href};
 return next(id,context);
 },
 load(url,context,next){
 if(url.endsWith('.mts')){
 const text=read(overlay(fileURLToPath(url)),'utf8');
 return {shortCircuit:true,format:'module',source:ts.transpileModule(text,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText};
 }
 return next(url,context);
 }
});
const Mocha=require('mocha');
const mocha=new Mocha({grep:/bobs and sails/});
mocha.addFile(resolve('content/3dPortfolio/Tests/city-river-wave-geometry.test.js'));
mocha.run(n=>{process.exitCode=n});
