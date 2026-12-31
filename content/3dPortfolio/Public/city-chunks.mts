// Spatial transfer for the audited city pack; shared geometry is grouped once.
// Required walkable surfaces reside in the core, even when facades are deferred.
import { Box3, Frustum, Matrix4, PerspectiveCamera, Vector3, type Object3D } from 'three';
import { cityFullFogDistance } from './city-fog.mjs';

export type CityChunkBounds = [number, number, number, number, number, number];
export type ChunkFile = {file:string;bytes:number;gzipBytes:number;sha256:string};
export type CityCoreAlternate<Model> = {file:ChunkFile;load:(url:string,sha256:string,signal?:AbortSignal)=>Promise<Model>};
type ChunkEntry = {id:string;sourceRoot:number;bounds:CityChunkBounds;colliders:CityChunkBounds[]};
export type CityChunk = ChunkFile & {id:string;entries:ChunkEntry[]};
export type CityChunkManifest = {version:2;sourceSha256:string;core:ChunkFile;chunks:CityChunk[]};
export const cityChunkSourceSha = '6b5fe4481c7ae059116aef87494c54465cf78d1b7493aa6d3ad575a171381697';

const validFile = (value:unknown, name:RegExp): value is ChunkFile => {
    if (!value || typeof value !== 'object') return false;
    const f=value as Partial<ChunkFile>;
    return typeof f.file==='string' && name.test(f.file) && Number.isSafeInteger(f.bytes) && f.bytes!>0 &&
        Number.isSafeInteger(f.gzipBytes) && f.gzipBytes!>0 && /^[a-f0-9]{64}$/.test(f.sha256??'');
};
function validBounds(value:unknown): value is CityChunkBounds {
    return Array.isArray(value) && value.length===6 && value.every(Number.isFinite) &&
        value.slice(0,3).every((n,i)=>n<=value[i+3]);
}
export function readCityChunkManifest(value:unknown): CityChunkManifest | undefined {
    if(!value || typeof value!=='object') return;
    const raw = value as Partial<CityChunkManifest>;
    if(raw.version!==2 || raw.sourceSha256!==cityChunkSourceSha ||
        !validFile(raw.core,/^city-core\.glb$/) || !Array.isArray(raw.chunks) || raw.chunks.length!==29) return;
    const seenFiles=new Set<string>(), seenEntries=new Set<string>();
    for(const chunk of raw.chunks) {
        if(!validFile(chunk,/^city-chunk-\d{2}\.glb$/) || chunk.id!==chunk.file.slice(0,-4) ||
            seenFiles.has(chunk.file) || !Array.isArray(chunk.entries) || !chunk.entries.length) return;
        seenFiles.add(chunk.file);
        for(const item of chunk.entries) {
            if(!item || !/^node-\d+(?:-visual)?$/.test(item.id) || !Number.isSafeInteger(item.sourceRoot) ||
                item.sourceRoot<0 || seenEntries.has(item.id) || !validBounds(item.bounds) ||
                !Array.isArray(item.colliders) || !item.colliders.every(validBounds)) return;
            seenEntries.add(item.id);
        }
    }
    if(seenEntries.size!==1361) return;
    return raw as CityChunkManifest;
}

export function cityChunkDistance(chunk:Pick<CityChunk,'entries'>, x:number,z:number):number {
    let squared=Infinity;
    for(const {bounds:b} of chunk.entries){
        const dx=Math.max(b[0]-x,0,x-b[3]), dz=Math.max(b[2]-z,0,z-b[5]);
        squared=Math.min(squared,dx*dx+dz*dz);
    }
    return Math.sqrt(squared);
}
const startupPosition = [0,22,12] as const;
export function cityChunkViewportDistance(camera: { projectionMatrix:Matrix4; matrixWorldInverse:Matrix4 },
    x:number,z:number,fog:number): (chunk:CityChunk)=>number {
    const frustum=new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    const box=new Box3(), horizon=(fog+1)**2;
    return chunk=>{
        let nearest=Infinity;
        for(const {bounds:b} of chunk.entries){
            const dx=Math.max(b[0]-x,0,x-b[3]), dz=Math.max(b[2]-z,0,z-b[5]), squared=dx*dx+dz*dz;
            if(squared>horizon||squared>=nearest)continue;
            box.min.set(b[0]-1,b[1]-1,b[2]-1);box.max.set(b[3]+1,b[4]+1,b[5]+1);
            if(frustum.intersectsBox(box))nearest=squared;
        }
        return Math.sqrt(nearest);
    };
}
export function cityChunkViewport(camera: { projectionMatrix:Matrix4; matrixWorldInverse:Matrix4 },
    x:number,z:number,fog:number): (chunk:CityChunk)=>boolean {
    const distance=cityChunkViewportDistance(camera,x,z,fog);
    return chunk=>Number.isFinite(distance(chunk));
}
// The audited first view has a gap between nearby blocks (~42m) and the distant skyline (~98m).
// Start in a gentle fog bank, allowing the viewer to use the streets while the skyline streams.
export const cityProgressiveStartupFog = 75;

export function cityInitialChunks(manifest: CityChunkManifest, aspect:number, fog=cityFullFogDistance):CityChunk[] {
    const camera=new PerspectiveCamera(75,aspect>0 && Number.isFinite(aspect)?aspect:16/9);
    camera.position.fromArray(startupPosition);
    camera.lookAt(0,2,-20);
    camera.updateMatrixWorld();
    const visible=cityChunkViewport(camera,startupPosition[0],startupPosition[2],cityFullFogDistance);
    // Include nearby groups which will be visible as the visitor turns; the narrow portrait
    // camera can initially see only the far end of the same groups, not their nearest entry.
    return manifest.chunks.filter(chunk=>visible(chunk)&&cityChunkDistance(chunk,startupPosition[0],startupPosition[2])<=fog+1)
        .sort((a,b)=>cityChunkDistance(a,startupPosition[0],startupPosition[2])-cityChunkDistance(b,startupPosition[0],startupPosition[2]));
}

export type NetworkHints = {downlink?:number;effectiveType?:string;saveData?:boolean};
export function extremeCityConnection(hints:NetworkHints=connectionHints()):boolean {
    return hints.saveData===true||hints.effectiveType==='slow-2g'||hints.effectiveType==='2g'||
        (typeof hints.downlink==='number'&&Number.isFinite(hints.downlink)&&hints.downlink>0&&hints.downlink<=.25);
}
export class CityChunkNetwork {
    private measured?:number;
    constructor(private readonly hints: NetworkHints = {}) {}
    get mbps():number {
        if(this.measured!==undefined) return this.measured;
        if(Number.isFinite(this.hints.downlink) && this.hints.downlink!>0) return this.hints.downlink!;
        return this.hints.effectiveType==='slow-2g' ? .2 : this.hints.effectiveType==='2g' ? .6 :
            this.hints.effectiveType==='3g' ? 1.5 : 6;
    }
    // A full actor pack takes tens of seconds at 3G rates. The initial
    // measured throughput already accounts for concurrent startup downloads.
    get prioritizeProjectTransfers():boolean {
        return !!this.hints.saveData || this.mbps < 3;
    }
    get concurrency():number {
        if(this.hints.saveData || this.mbps<1.5) return 1;
        return this.mbps>=12 ? 3 : 2;
    }
    horizon(bytes:number):number {
        // Required visible coverage always has priority. On a slow/metered
        // connection keep speculative work close; a fast link can look farther.
        if (this.hints.saveData) return 8;
        const seconds = bytes*8/1e6/Math.max(.25,this.mbps);
        const budget = Math.min(82,12+this.mbps*3);
        return Math.max(8,budget-Math.min(18,seconds*2));
    }
    observe(bytes:number, milliseconds:number):void {
        if(!(bytes>0 && milliseconds>=10)) return;
        const rate=Math.min(250,Math.max(.15,bytes*8/1e3/milliseconds));
        this.measured=this.measured===undefined?rate:this.measured*.7+rate*.3;
    }
}
function connectionHints():NetworkHints {
    return typeof navigator==='undefined'?{}:(navigator as Navigator & {connection?:NetworkHints}).connection??{};
}
function measureNetwork(network:CityChunkNetwork,url:string,start:number,bytes:number):void {
    if(typeof performance==='undefined') return;
    if(typeof location!=='undefined' && typeof performance.getEntriesByName==='function') {
        const key=new URL(url,location.href).href;
        const entry=performance.getEntriesByName(key,'resource').at(-1) as PerformanceResourceTiming|undefined;
        if(entry) {
            // Cached responses have no transfer bytes and must not inflate the speed estimate.
            if(entry.transferSize>0 && entry.encodedBodySize>0)
                network.observe(entry.encodedBodySize,entry.responseEnd-entry.responseStart);
            return;
        }
    }
    // The loader may combine download and decode; a conservative fallback when timing is unavailable.
    network.observe(bytes,performance.now()-start);
}

/** Remember gaps seen from the same orbit focus. Pulling the camera away
 * cannot forget a pending gap and widen the entire fog band; only loading
 * its geometry permits the fog to retreat. Panning starts a new coverage area. */
export class CityChunkCoverage {
    private readonly seen=new Map<string,number>();
    private x=Infinity;private z=Infinity;private overview?:boolean;private movement=0;
    begin(x:number,z:number,overview:boolean):void {
        if(this.overview!==overview||Math.hypot(x-this.x,z-this.z)>2){
            this.seen.clear();this.x=x;this.z=z;this.overview=overview;
        }
        this.movement=Math.hypot(x-this.x,z-this.z);
    }
    distance(chunk:CityChunk,visibleDistance:number):number {
        // Never replace the nearest seen part with a farther part just because
        // the zoom frustum changed; bounded pan allowance is conservative.
        if(Number.isFinite(visibleDistance))this.seen.set(chunk.id,
            Math.min(this.seen.get(chunk.id)??Infinity,visibleDistance));
        return Math.max(0,(this.seen.get(chunk.id)??Infinity)-this.movement);
    }
}
type LoadedModel = {scene:Object3D};
type ChunkStatus = 'loading'|'loaded'|'failed';
export class CityChunkStream<Model extends LoadedModel> {
    readonly network:CityChunkNetwork;
    private readonly states=new Map<string,ChunkStatus>();
    private active=0;
    constructor(private readonly manifest:CityChunkManifest,private readonly path:(file:string)=>string,
        private readonly loadModel:(url:string)=>Promise<Model>,network=new CityChunkNetwork(connectionHints()),
        private readonly alternates?:ReadonlyMap<string,CityCoreAlternate<Model>>,
        private readonly loadBackgroundModel?:(url:string,signal:AbortSignal)=>Promise<Model>) {
        this.network=network;
    }
    private async fetch(file:ChunkFile,load:(url:string,hash:string,signal?:AbortSignal)=>Promise<Model>=this.loadModel,verified=false,signal?:AbortSignal):Promise<Model> {
        let url=this.path(file.file);if(verified&&typeof location!=='undefined'){const p=new URL(url,location.href);p.searchParams.set('v',file.sha256);url=p.href;}
        const start=typeof performance==='undefined'?0:performance.now();
        signal?.throwIfAborted();
        const model=await load(url,file.sha256,signal);
        measureNetwork(this.network,url,start,file.gzipBytes);
        return model;
    }
    private async request(chunk:CityChunk,consume:(model:Model)=>void|Promise<void>,signal?:AbortSignal):Promise<void> {
        if(this.states.has(chunk.id)) return;
        this.states.set(chunk.id,'loading');
        this.active++;
        try {
            const alternate=this.alternates?.get(chunk.id);
            let model:Model|undefined;
            if(alternate)try{model=await this.fetch(alternate.file,alternate.load,true,signal);}
            catch(error){if(signal?.aborted)throw error;console.warn('City palette chunk unavailable; using the exact original:',chunk.id,error);}
            const result=model??await this.fetch(chunk,signal&&this.loadBackgroundModel?(url)=>this.loadBackgroundModel!(url,signal):this.loadModel,false,signal);
            signal?.throwIfAborted();
            await consume(result);this.states.set(chunk.id,'loaded');
        }
        catch(error){if(signal?.aborted)this.states.delete(chunk.id);else this.states.set(chunk.id,'failed');throw error;}
        finally{this.active--;}
    }
    async loadInitial(aspect:number, fog=cityFullFogDistance,alternate?:CityCoreAlternate<Model>,onProgress?:(completed:number,total:number)=>void):Promise<Model> {
        const selected=cityInitialChunks(this.manifest,aspect,fog);
        // The core counts against the same concurrency budget as the other
        // required transfers; wait for any in-flight jobs before falling back.
        let core: Model | undefined;
        const loaded = new Map<string, Model>();
        let failure: unknown, failed = false, next = -1,completed=0;
        const total=selected.length+1;onProgress?.(0,total);
        const worker = async () => {
            while (!failed && next < selected.length) {
                const index = next++;
                try {
                    if (index === -1) {
                        // The original audited core is the exact fallback, not a larger monolith.
                        if(alternate)try{core=await this.fetch(alternate.file,alternate.load);}
                        catch(error){console.warn('Lossless WebP core unavailable; using the original audited core:',error);}
                        if(!core)core=await this.fetch(this.manifest.core);
                    }
                    else {
                        const chunk = selected[index];
                        await this.request(chunk, model => { loaded.set(chunk.id, model); });
                    }
                    onProgress?.(++completed,total);
                } catch (error) { failed = true; failure = error; }
            }
        };
        await Promise.all(Array.from({ length: this.network.concurrency }, worker));
        if (failed || !core) throw failure ?? Error('City chunk core unavailable');
        // Deterministic root order, independent of completion order.
        for (const chunk of selected) {
            const model = loaded.get(chunk.id);
            if (!model) throw Error('Missing initial chunk ' + chunk.id);
            if (model.scene.children.length) core.scene.add(...model.scene.children.slice());
        }
        return core;
    }
    /** Keep unmounted visible chunks in the fog, not in a visible hole in the skyline.
     * Failed optional chunks settle, so a failed request cannot permanently darken the entire city. */
    coveredFogDistance(x:number,z:number,requested:number,visible:(chunk:CityChunk)=>boolean,
        visibleDistance?:(chunk:CityChunk)=>number):number {
        let reached=requested;
        for(const chunk of this.manifest.chunks){
            const state=this.states.get(chunk.id);
            if(state==='loaded'||state==='failed')continue;
            const distance=visibleDistance?.(chunk)??cityChunkDistance(chunk,x,z);
            if(distance>requested+1||!visible(chunk))continue;
            // Retain a walkable near neighbourhood even when a visitor outruns a slow link.
            reached=Math.min(reached,Math.max(28,distance-3));
        }
        return reached;
    }
    /** Read-only profiling snapshot of actual resident visual chunks. */
    profile():{loaded:string[];loading:string[];failed:string[]} {
        const by=(status:ChunkStatus)=>this.manifest.chunks.filter(c=>this.states.get(c.id)===status).map(c=>c.id);
        return {loaded:by('loaded'),loading:by('loading'),failed:by('failed')};
    }
    /** Keep collision for deferred houses from the verified bounds before the camera can move. */
    deferredBounds():CityChunkBounds[] {
        return this.manifest.chunks.filter(chunk=>this.states.get(chunk.id)!=='loaded').flatMap(chunk=>chunk.entries.flatMap(b=>b.colliders));
    }
    update(x:number,z:number,fog:number,consume:(model:Model)=>void|Promise<void>,visible?:(chunk:CityChunk)=>boolean,
        policy?:{nearOnly:boolean;start:(task:(signal:AbortSignal)=>Promise<void>,urgent:boolean)=>boolean}):void {
        if(this.active>=this.network.concurrency||!Number.isFinite(x)||!Number.isFinite(z)||!Number.isFinite(fog)) return;
        const candidates=this.manifest.chunks.filter(c=>!this.states.has(c.id))
            .map(chunk=>({chunk,distance:cityChunkDistance(chunk,x,z)}))
            .map(item=>({ ...item,required:item.distance<=fog+1&&(visible?.(item.chunk)??true) }))
            // On 3G do not download buildings all the way around the camera's fog circle
            // only because they're potentially visible after a future rotation.
            .filter(({chunk,distance,required})=>policy?.nearOnly?required&&distance<=Math.min(42,fog):required||distance<=this.network.horizon(chunk.gzipBytes))
            .sort((a,b)=>Number(b.required)-Number(a.required)||a.distance-b.distance);
        for(const {chunk,distance,required} of candidates) {
            if(this.active>=this.network.concurrency) break;
            const task=(signal?:AbortSignal)=>this.request(chunk,consume,signal).catch(error=>{if(!signal?.aborted)console.warn('Optional city chunk could not load:',chunk.id,error);});
            if(policy){policy.start(task,required&&distance<=Math.min(42,fog));break;} // One shared background lane.
            void task();
        }
    }
}
