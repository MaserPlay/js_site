// The ordinary visitor never starts this pipeline while traffic is suppressed.
// In-flight stages may finish into a cache; the next stage and scene mount wait
// for a future enabled frame. Each successful stage runs once.
export class CityDeferredTrafficAsset<Source, Prepared> {
    private stage: 'idle'|'loading'|'downloaded'|'preparing'|'prepared'|'mounted'|'failed' = 'idle';
    private source?: Source;
    private prepared?: Prepared;

    constructor(private readonly download: () => Promise<Source>,
        private readonly prepare: (source: Source) => Promise<Prepared>,
        private readonly mount: (prepared: Prepared) => void,
        private readonly error: (error: unknown) => void) {}

    update(enabled: boolean): void {
        if(!enabled)return;
        const fail = (error: unknown) => { this.stage = 'failed'; this.error(error); };
        if(this.stage==='idle'){
            this.stage='loading';
            void Promise.resolve().then(this.download).then(source=>{
                this.source=source;this.stage='downloaded';
            }).catch(fail);
        } else if(this.stage==='downloaded'){
            const source=this.source!;
            this.source=undefined;
            this.stage='preparing';
            void Promise.resolve().then(()=>this.prepare(source)).then(prepared=>{
                this.prepared=prepared;this.stage='prepared';
            }).catch(fail);
        } else if(this.stage==='prepared'){
            const prepared=this.prepared!;
            this.prepared=undefined;
            this.stage='mounted';
            try{this.mount(prepared);}catch(error){fail(error);}
        }
    }
}