// Yield between large glTF parses rather than releasing all actor decoders together.
// Developed with ChatGPT assistance.
export function afterActorFrame(): Promise<void> {
    return new Promise(resolve => {
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(resolve, 0));
        else setTimeout(resolve, 0);
    });
}

export function createActorLoadQueue(yieldFrame: () => Promise<void> = afterActorFrame) {
    let queue = Promise.resolve();
    return <T,>(load: () => Promise<T>): Promise<T> => {
        const ready = queue.then(async () => {
            await yieldFrame();
            return load();
        });
        queue = ready.then(() => undefined, () => undefined);
        return ready;
    };
}
