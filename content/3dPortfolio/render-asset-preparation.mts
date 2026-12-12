// Prepare GPU resources before revealing the crowd, with a frame between texture uploads.
// Developed with ChatGPT assistance.
import { Mesh, Texture, type Camera, type Object3D, type Scene, type WebGLRenderer } from 'three';

export type PrepareRenderAssets = (roots: readonly Object3D[]) => Promise<void>;
type Preparer = Pick<WebGLRenderer, 'compileAsync' | 'initTexture'>;
const afterFrame = () => new Promise<void>(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));

function modelTextures(roots: readonly Object3D[]): Set<Texture> {
    const textures = new Set<Texture>();
    for (const root of roots) root.traverse(object => {
        if (!(object instanceof Mesh)) return;
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) {
            for (const value of Object.values(material)) if (value instanceof Texture) textures.add(value);
        }
    });
    return textures;
}

export function createRenderAssetPreparation(renderer: Preparer, camera: Camera, scene: Scene,
    yieldFrame: () => Promise<void> = afterFrame): PrepareRenderAssets {
    const uploaded = new WeakSet<Texture>();
    let queue = Promise.resolve();

    return roots => {
        const prepare = async () => {
            const uniqueRoots = [...new Set(roots)];
            if (!uniqueRoots.length) return;
            const textures = modelTextures(uniqueRoots);

            // Starting a WebGL compile is synchronous even when completion is async.
            // Compile one actor appearance per frame against live scene lights/fog.
            const compiling: Promise<Object3D>[] = [];
            for (const root of uniqueRoots) {
                await yieldFrame();
                const request = renderer.compileAsync(root, camera, scene);
                void request.catch(() => {});
                compiling.push(request);
            }

            for (const texture of textures) {
                if (uploaded.has(texture)) continue;
                await yieldFrame();
                renderer.initTexture(texture);
                uploaded.add(texture);
            }
            await Promise.all(compiling);
        };
        const result = queue.then(prepare);
        queue = result.catch(() => {});
        return result;
    };
}
