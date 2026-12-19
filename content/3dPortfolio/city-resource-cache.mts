// Keep resolved public data for this page, not for individual room visits.
export class CityResourceCache<K, V> {
    private readonly entries = new Map<K, { pending: Promise<V>; value?: V }>();

    constructor(private readonly capacity = Infinity) {}

    peek(key: K): V | undefined { return this.entries.get(key)?.value; }

    get(key: K, load: () => Promise<V>, refresh = false): Promise<V> {
        const previous = this.entries.get(key);
        if (previous && !refresh) {
            this.entries.delete(key);
            this.entries.set(key, previous);
            return previous.pending;
        }
        const entry: { pending: Promise<V>; value?: V } = {
            pending: Promise.resolve().then(load).then(value => {
                entry.value = value;
                return value;
            }).catch(error => {
                if (this.entries.get(key) === entry) {
                    if (previous && previous.value !== undefined) this.entries.set(key, previous);
                    else this.entries.delete(key);
                }
                throw error;
            }),
        };
        this.entries.delete(key);
        this.entries.set(key, entry);
        if (this.entries.size > this.capacity) this.entries.delete(this.entries.keys().next().value!);
        return entry.pending;
    }
}
