// Cache only the compressed bytes of recently visited interiors, never the WebGL scene.
export type ModelTransferProgress = { loaded: number; total?: number; done?: boolean };
export type ModelProgress = (progress: ModelTransferProgress) => void;

export function createDeferredCityModelLoader<Model>(
    parse: (bytes: ArrayBuffer, url: string) => Promise<Model>,
    maxBytes: number,
    request: typeof fetch = globalThis.fetch,
): (url: string, progress?: ModelProgress) => Promise<Model> {
    const retained = new Map<string, ArrayBuffer>();
    const loading = new Map<string, { promise: Promise<ArrayBuffer>; progress: ModelTransferProgress; listeners: Set<ModelProgress> }>();
    let retainedBytes = 0;
    const forget = (url: string) => {
        const previous = retained.get(url);
        if (!previous) return;
        retained.delete(url);
        retainedBytes -= previous.byteLength;
    };
    const bytesFor = async (url: string, progress?: ModelProgress): Promise<ArrayBuffer> => {
        const cached = retained.get(url);
        if (cached) {
            retained.delete(url);
            retained.set(url, cached);
            progress?.({loaded:cached.byteLength,total:cached.byteLength,done:true});
            return cached;
        }
        let pending = loading.get(url);
        if (!pending) {
            const listeners = new Set<ModelProgress>();
            const state = { progress: { loaded: 0 } as ModelTransferProgress, listeners };
            const report = (value: ModelTransferProgress) => {
                state.progress = value;
                const current = loading.get(url);
                if (current) current.progress = value;
                for (const listener of listeners) listener(value);
            };
            const promise = Promise.resolve().then(async () => {
                const response = await request(url);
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
                report({loaded:bytes.byteLength,total:bytes.byteLength,done:true});
                if (bytes.byteLength <= maxBytes && maxBytes > 0) {
                    while (retained.size && retainedBytes + bytes.byteLength > maxBytes) forget(retained.keys().next().value!);
                    retained.set(url, bytes);
                    retainedBytes += bytes.byteLength;
                }
                return bytes;
            }).finally(() => loading.delete(url));
            pending = { ...state, promise };
            loading.set(url, pending);
        }
        if (progress) { pending.listeners.add(progress); progress(pending.progress); }
        try { return await pending.promise; }
        finally { if (progress) pending.listeners.delete(progress); }
    };
    return async (url, progress) => {
        const bytes = await bytesFor(url,progress);
        try {
            return await parse(bytes, url);
        } catch (error) {
            if (retained.get(url) === bytes) forget(url);
            throw error;
        }
    };
}
