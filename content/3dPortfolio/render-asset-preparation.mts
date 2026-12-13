// Prepare GPU resources before revealing the crowd, with a frame between texture uploads.
// Developed with ChatGPT assistance.
import { Mesh, MeshPhysicalMaterial, NoToneMapping, Texture, WebGLRenderTarget,
    type Camera, type Object3D, type Scene, type WebGLRenderer } from 'three';

export type PrepareRenderAssets = (roots: readonly Object3D[]) => Promise<void>;
type Preparer = Pick<WebGLRenderer, 'compileAsync' | 'extensions' | 'getActiveCubeFace' | 'getActiveMipmapLevel' |
    'getRenderTarget' | 'initTexture' | 'setRenderTarget' | 'toneMapping'>;

function hasTransmission(root: Object3D, camera: Camera): boolean {
    let found = false;
    root.traverseVisible(object => {
        if (found || !(object instanceof Mesh) || !object.layers.test(camera.layers)) return;
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        found = materials.some(material => material instanceof MeshPhysicalMaterial &&
            material.visible && material.transmission > 0);
    });
    return found;
}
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

            const linear = renderer.extensions.has('KHR_parallel_shader_compile') &&
                (hasTransmission(scene, camera) ||
                    uniqueRoots.some(root => hasTransmission(root, camera)));
            const target = linear ? new WebGLRenderTarget(1, 1) : undefined;

            function compileLinear(root: Object3D, buffer: WebGLRenderTarget): Promise<Object3D> {
                const previous = renderer.getRenderTarget();
                const face = renderer.getActiveCubeFace(), mip = renderer.getActiveMipmapLevel();
                const tone = renderer.toneMapping;
                try {
                    renderer.setRenderTarget(buffer);
                    renderer.toneMapping = NoToneMapping;
                    // Three starts compilation synchronously. Restore live renderer
                    // state before waiting for its asynchronous readiness check.
                    return renderer.compileAsync(root, camera, scene);
                } finally {
                    renderer.toneMapping = tone;
                    renderer.setRenderTarget(previous, face, mip);
                }
            }

            // Starting a WebGL compile is synchronous even when completion is async.
            // Compile one actor appearance per frame against live scene lights/fog.
            const compiling: Promise<Object3D>[] = [];
            const enqueue = (request: Promise<Object3D>) => {
                void request.catch(() => {});
                compiling.push(request);
            };
            try {
                for (const root of uniqueRoots) {
                    await yieldFrame();
                    enqueue(renderer.compileAsync(root, camera, scene));
                    if (!target) continue;
                    // The opaque actors are drawn into the linear glass buffer too.
                    // Queue on another frame but let the driver overlap the work;
                    // awaiting every appearance separately starved crowd loading.
                    await yieldFrame();
                    enqueue(compileLinear(root, target));
                }

                for (const texture of textures) {
                    if (uploaded.has(texture)) continue;
                    await yieldFrame();
                    renderer.initTexture(texture);
                    uploaded.add(texture);
                }
                await Promise.all(compiling);
            } finally {
                target?.dispose();
            }
        };
        const result = queue.then(prepare);
        queue = result.catch(() => {});
        return result;
    };
}
