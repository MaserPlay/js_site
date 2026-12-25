// Cache only the compressed bytes of recently visited interiors, never the WebGL scene.
export function createDeferredCityModelLoader<Model>(
    parse: (bytes: ArrayBuffer, url: string) => Promise<Model>,
    maxBytes: number,
    request: typeof fetch = globalThis.fetch,
): (url: string) => Promise<Model> {
    const retained = new Map<string, ArrayBuffer>();
    const loading = new Map<string, Promise<ArrayBuffer>>();
    let retainedBytes = 0;
    const forget = (url: string) => {
        const previous = retained.get(url);
        if (!previous) return;
        retained.delete(url);
        retainedBytes -= previous.byteLength;
    };
    const bytesFor = (url: string): Promise<ArrayBuffer> => {
        const cached = retained.get(url);
        if (cached) {
            retained.delete(url);
            retained.set(url, cached);
            return Promise.resolve(cached);
        }
        const pending = loading.get(url);
        if (pending) return pending;
        const fetching = Promise.resolve().then(async () => {
            const response = await request(url);
            if (!response.ok) throw new Error(`HTTP ${response.status}: ${url}`);
            const bytes = await response.arrayBuffer();
            if (bytes.byteLength <= maxBytes && maxBytes > 0) {
                while (retained.size && retainedBytes + bytes.byteLength > maxBytes) {
                    forget(retained.keys().next().value!);
                }
                retained.set(url, bytes);
                retainedBytes += bytes.byteLength;
            }
            return bytes;
        }).finally(() => loading.delete(url));
        loading.set(url, fetching);
        return fetching;
    };
    return async url => {
        const bytes = await bytesFor(url);
        try {
            // Fresh scene for every visit: interior materials and geometry are disposed on exit.
            return await parse(bytes, url);
        } catch (error) {
            if (retained.get(url) === bytes) forget(url);
            throw error;
        }
    };
}
