// Share decoded PNGs between the compact pedestrian and scooter GLBs.
// Developed with ChatGPT assistance.
import { ImageBitmapLoader, Loader, LoaderUtils, LoadingManager, Texture, TextureLoader } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { cityAssetUrl } from './city-asset-url.mjs';

const sharedPath = /^shared-images\/[a-f0-9]{64}\.png$/;

class ScopedActorImages extends Loader<Texture> {
    decoder?: ImageBitmapLoader | TextureLoader;
    private readonly textures = new Map<string, Promise<Texture>>();

    load(url: string, onLoad: (texture: Texture) => void,
        _onProgress?: (event: ProgressEvent) => void, onError?: (error: unknown) => void): void {
        let pending = this.textures.get(url);
        if (!pending) {
            pending = this.decode(url);
            this.textures.set(url, pending);
        }
        // Three mutates the Texture per sampler/material; it can still share Texture.source.
        void pending.then(texture => onLoad(texture.clone()), onError);
    }

    require(url: string): Promise<Texture> {
        return this.textures.get(url) ?? Promise.reject(new Error('Missing actor image request: ' + url));
    }

    private async decode(url: string): Promise<Texture> {
        if (!this.decoder) throw new Error('No actor image decoder');
        if (this.decoder instanceof ImageBitmapLoader) {
            const texture = new Texture(await this.decoder.loadAsync(url));
            texture.needsUpdate = true;
            return texture;
        }
        return this.decoder.loadAsync(url);
    }
}

/** Use one loader per city crowd. Legacy meshes keep their original embedded PNG path. */
export function createSharedActorLoader(): GLTFLoader {
    const manager = new LoadingManager();
    manager.setURLModifier(cityAssetUrl);
    const images = new ScopedActorImages(manager);
    manager.addHandler(sharedPath, images);
    const loader = new GLTFLoader(manager);
    loader.register(parser => {
        // Use Three's own browser compatibility choice, not a second UA heuristic.
        images.decoder ??= parser.textureLoader;
        return {
            name: 'city-shared-actor-images',
            async afterRoot() {
                const definitions: readonly { uri?: string }[] = parser.json.images ?? [];
                // GLTFLoader normally keeps the model and swallows a failed texture.
                // A compact model with an incomplete material must use the old pack instead.
                await Promise.all(definitions.flatMap(image => {
                    const uri = image.uri;
                    return uri && sharedPath.test(uri)
                        ? [images.require(LoaderUtils.resolveURL(uri, parser.options.path))] : [];
                }));
            },
        };
    });
    return loader;
}
