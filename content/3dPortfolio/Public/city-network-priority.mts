/** One bounded nonessential lane; selected project assets bypass it.
 * Pause optional traffic/scenery while project facades or a selected room load.
 * Interruptible binary jobs return to the queue on preemption; nonabortable
 * short module/image jobs may finish, but no new optional job starts. */
type Lane='background'|'near'|'interior';
type Job={start:(signal:AbortSignal)=>Promise<void>;abortable:boolean};
export class CityBackgroundPriority {
    private allowed=false;
    private near=false;
    private active?:{controller:AbortController;lane:Lane;abortable:boolean;project?:string};
    private readonly queued:Job[]=[];
    private idleInterior?:{project:string;job:Job};
    private backgroundCompleted=0;
    private nearReservation=0;
    private wake?:ReturnType<typeof setTimeout>;

    setPermissions(background:boolean,near:boolean,selected?:string):void {
        this.allowed=background;
        if(!background)this.idleInterior=undefined;
        this.near=near;
        if(!near)this.nearReservation=0;
        if(this.active?.abortable&&!(this.active.lane==='near'?near:background)&&!(this.active.lane==='interior'&&selected===this.active.project))
            this.active.controller.abort();
        this.pump();
    }
    pauseInteriors(selected?:string):void{this.idleInterior=undefined;if(this.active?.lane==='interior'&&this.active.project!==selected)this.active.controller.abort();}
    get backgroundAllowed():boolean{return this.allowed;}
    get nearAllowed():boolean{return this.near;}
    profile(){return {background:this.allowed,near:this.near,active:this.active?.lane??null,queued:this.queued.length,interior:this.active?.project};}

    /** Optional module/image jobs that cannot be cancelled safely. */
    run<T>(task:()=>Promise<T>):Promise<T>{return this.enqueue(()=>task(),false);}

    /** Transfer abort returns this SAME request to the queue, not failure.
     * This avoids duplicate actors or permanent failures on project changes. */
    runAbortable<T>(task:(signal:AbortSignal)=>Promise<T>):Promise<T>{return this.enqueue(task,true);}
    private enqueue<T>(task:(signal:AbortSignal)=>Promise<T>,abortable:boolean):Promise<T>{
        return new Promise<T>((resolve,reject)=>{
            const job:Job={abortable,start:async signal=>{
                try{signal.throwIfAborted();resolve(await task(signal));}
                catch(error){
                    if(abortable&&signal.aborted)this.queued.unshift(job);
                    else reject(error);
                }
            }};
            this.queued.push(job);
            this.pump();
        });
    }
    /** Chunk candidates are recomputed each frame. A preempted chunk has no
     * queued retry; the caller will reconsider it against the new view. */
    tryStartChunk(task:(signal:AbortSignal)=>Promise<void>,near:boolean):boolean{
        if(!(near?this.near:this.allowed))return false;
        if(this.active){
            if(near){this.nearReservation=performance.now()+350;if(this.active.lane==='interior')this.active.controller.abort();}
            return false;
        }
        this.nearReservation=0;
        this.start({start:task,abortable:true},near?'near':'background');
        return true;
    }
    /** Idle room bytes share the single lane. After two background jobs a room may take a turn; near chunks still win. */
    tryStartInterior(project:string,task:(signal:AbortSignal)=>Promise<void>):boolean{
        if(!this.allowed||this.active?.lane==='interior'||this.idleInterior)return false;
        this.idleInterior={project,job:{start:task,abortable:true}};this.pump();return true;
    }
    private start(job:Job,lane:Lane,project?:string):void{
        const controller=new AbortController();
        this.active={controller,lane,abortable:job.abortable,project};
        void Promise.resolve().then(()=>job.start(controller.signal)).finally(()=>{
            this.active=undefined;
            if(lane==='background')this.backgroundCompleted++;
            this.pump();
        }).catch(()=>undefined);
    }
    private pump():void{
        if(this.active||!this.allowed||(!this.queued.length&&!this.idleInterior))return;
        const wait=this.nearReservation-performance.now();
        if(this.near&&wait>0){
            if(this.wake===undefined)this.wake=setTimeout(()=>{this.wake=undefined;this.pump();},wait+1);
            return;
        }
        this.nearReservation=0;
        if(this.idleInterior&&(!this.queued.length||this.backgroundCompleted>=2)){
            const next=this.idleInterior;this.idleInterior=undefined;this.backgroundCompleted=0;
            this.start(next.job,'interior',next.project);
        }else if(this.queued.length)this.start(this.queued.shift()!,'background');
    }
}
export function cityNetworkPriorityEnabled(search:string):boolean {
    return new URLSearchParams(search).get('city-network-priority')!=='0';
}
