// Cache only the compressed bytes of recently visited interiors, never the WebGL scene.
export type ModelTransferProgress = { loaded: number; total?: number; done?: boolean };
export type ModelProgress = (progress: ModelTransferProgress) => void;

export type DeferredCityModelLoader<Model> = ((url:string,progress?:ModelProgress,signal?:AbortSignal)=>Promise<Model>) & {prefetch:(url:string,signal?:AbortSignal)=>Promise<void>};

export function createDeferredCityModelLoader<Model>(
    parse: (bytes: ArrayBuffer, url: string) => Promise<Model>,
    maxBytes: number,
    request: typeof fetch = globalThis.fetch,
): DeferredCityModelLoader<Model> {
    const retained = new Map<string, ArrayBuffer>();
    type Pending={promise:Promise<ArrayBuffer>;progress:ModelTransferProgress;listeners:Set<ModelProgress>;controller:AbortController;waiters:number};
    const loading = new Map<string,Pending>();
    let retainedBytes = 0;
    const forget = (url: string) => {
        const previous = retained.get(url);
        if (!previous) return;
        retained.delete(url);
        retainedBytes -= previous.byteLength;
    };
    const bytesFor = async (url: string, progress?: ModelProgress, signal?:AbortSignal): Promise<ArrayBuffer> => {
        signal?.throwIfAborted();
        const cached = retained.get(url);
        if (cached) {
            retained.delete(url);
            retained.set(url, cached);
            progress?.({loaded:cached.byteLength,total:cached.byteLength,done:true});
            return cached;
        }
        let pending = loading.get(url);
        if (pending?.controller.signal.aborted)pending=undefined;
        if (!pending) {
            const listeners = new Set<ModelProgress>();
            const controller=new AbortController();
            const state = { progress: { loaded: 0 } as ModelTransferProgress, listeners,controller,waiters:0 };
            const report = (value: ModelTransferProgress) => {
                state.progress = value;
                const current = loading.get(url);
                if (current?.controller===controller) current.progress = value;
                for (const listener of listeners) listener(value);
            };
            const promise = Promise.resolve().then(async () => {
                const response = await request(url,{signal:controller.signal});
                if (!response.ok) throw new Error(`HTTP ${response.status}: ${url}`);
                // Fetch reads decoded body bytes, while Content-Length describes encoded bytes.
                const length = Number(response.headers.get('content-length'));
                const total = !response.headers.get('content-encoding') && Number.isFinite(length) && length > 0 ? length : undefined;
                let bytes: ArrayBuffer;
                if (response.body) {
                    const reader = response.body.getReader();
                    const chunks: Uint8Array[] = [];
                    let loaded = 0;
                    report({loaded,total});
                    try {
                        while (true) {
                            controller.signal.throwIfAborted();
                            const {done,value} = await reader.read();
                            if (done) break;
                            chunks.push(value);
                            loaded += value.byteLength;
                            report({loaded,total});
                        }
                    } finally { reader.releaseLock(); }
                    const result = new Uint8Array(loaded);
                    let offset = 0;
                    for (const chunk of chunks) { result.set(chunk,offset); offset += chunk.byteLength; }
                    bytes = result.buffer;
                } else bytes = await response.arrayBuffer();
                controller.signal.throwIfAborted();
                report({loaded:bytes.byteLength,total:bytes.byteLength,done:true});
                if (bytes.byteLength <= maxBytes && maxBytes > 0) {
                    while (retained.size && retainedBytes + bytes.byteLength > maxBytes) forget(retained.keys().next().value!);
                    retained.set(url, bytes);
                    retainedBytes += bytes.byteLength;
                }
                return bytes;
            }).finally(() => {if(loading.get(url)?.controller===controller)loading.delete(url);});
            pending = { ...state, promise };
            loading.set(url, pending);
        }
        const current=pending;
        current.waiters++;
        if (progress) { current.listeners.add(progress); progress(current.progress); }
        let removeAbort:()=>void=()=>{};
        try {
            if(!signal)return await current.promise;
            const cancelled=new Promise<never>((_,reject)=>{
                const abort=()=>reject(signal.reason??new DOMException('Aborted','AbortError'));
                if(signal.aborted)abort();
                else {signal.addEventListener('abort',abort,{once:true});removeAbort=()=>signal.removeEventListener('abort',abort);}
            });
            return await Promise.race([current.promise,cancelled]);
        } finally {
            removeAbort();
            if(progress)current.listeners.delete(progress);
            current.waiters--;
            if(!current.waiters&&loading.get(url)===current&&signal?.aborted)current.controller.abort();
        }
    };
    const load = async (url:string, progress?:ModelProgress, signal?:AbortSignal) => {
        const bytes = await bytesFor(url,progress,signal);
        signal?.throwIfAborted();
        try {
            return await parse(bytes, url);
        } catch (error) {
            if (retained.get(url) === bytes) forget(url);
            throw error;
        }
    };
    return Object.assign(load,{prefetch:async(url:string,signal?:AbortSignal)=>{await bytesFor(url,undefined,signal);}});
}
