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

            await yieldFrame();
            // Compile for the live scene's lights and fog, without attaching any of the prototypes.
            // Observe rejection immediately while the texture uploads run.
            const compiled = Promise.all(uniqueRoots.map(root => renderer.compileAsync(root, camera, scene)));
            void compiled.catch(() => {});

            for (const texture of textures) {
                if (uploaded.has(texture)) continue;
                await yieldFrame();
                renderer.initTexture(texture);
                uploaded.add(texture);
            }
            await compiled;
        };
        const result = queue.then(prepare);
        queue = result.catch(() => {});
        return result;
    };
}
