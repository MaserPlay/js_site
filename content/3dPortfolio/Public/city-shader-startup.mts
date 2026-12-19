// Start the WebGL programs the city actually uses before the first full draw.
// Developed with ChatGPT assistance.
import { BackSide, DoubleSide, Mesh, MeshPhysicalMaterial, NoToneMapping, Object3D,
    WebGLRenderTarget, type Camera, type Scene, type WebGLRenderer } from 'three';
import { prepareCityShadows } from './city-shadows.mjs';

type StartupRenderer = Pick<WebGLRenderer, 'compileAsync' | 'extensions' | 'getActiveCubeFace' |
    'getActiveMipmapLevel' | 'getRenderTarget' | 'setRenderTarget' | 'shadowMap' | 'toneMapping'>;

const afterBrowserFrame = () => new Promise<void>(resolve => setTimeout(resolve, 0));

export async function prepareCityPrograms(renderer: StartupRenderer, scene: Scene, camera: Camera,
    yieldFrame = afterBrowserFrame): Promise<void> {
    // Without non-blocking shader completion, normal rendering is the fallback.
    if (!renderer.extensions.has('KHR_parallel_shader_compile')) return;
    if (!scene.children.length) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Shader preflight timed out')), 22000);
    });
    const ready = <T,>(task: Promise<T>) => Promise.race([task, limit]);
    try {
        scene.updateMatrixWorld(true);
        prepareCityShadows(scene, renderer);
        await ready(yieldFrame());
        await ready(renderer.compileAsync(scene, camera));

        const doubleSided = new Set<MeshPhysicalMaterial>();
        const meshes: Mesh[] = [];
        let hasTransmission = false;
        scene.traverseVisible(object => {
            if (!(object instanceof Mesh) || !object.layers.test(camera.layers)) return;
            let usesBackface = false;
            for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
                if (!(material instanceof MeshPhysicalMaterial) || material.transmission <= 0 || !material.visible) continue;
                hasTransmission = true;
                if (material.side === DoubleSide) {
                    doubleSided.add(material);
                    usesBackface = true;
                }
            }
            if (usesBackface) meshes.push(object);
        });
        if (!hasTransmission) return;

        const target = new WebGLRenderTarget(1, 1);
        // compileAsync starts compilation synchronously. Restore renderer and material
        // state immediately, before yielding while its completion check is pending.
        function compileInLinearBuffer(root: Object3D, backFaces = false): Promise<Object3D> {
            const previous = renderer.getRenderTarget();
            const face = renderer.getActiveCubeFace(), mip = renderer.getActiveMipmapLevel();
            const toneMapping = renderer.toneMapping;
            try {
                renderer.setRenderTarget(target);
                renderer.toneMapping = NoToneMapping;
                if (backFaces) for (const material of doubleSided) {
                    material.side = BackSide;
                    material.needsUpdate = true;
                }
                return renderer.compileAsync(root, camera, scene);
            } finally {
                if (backFaces) for (const material of doubleSided) {
                    material.side = DoubleSide;
                    material.needsUpdate = true;
                }
                renderer.toneMapping = toneMapping;
                renderer.setRenderTarget(previous, face, mip);
            }
        }

        try {
            await ready(yieldFrame());
            await ready(compileInLinearBuffer(scene));
            if (!meshes.length || renderer.extensions.has('WEBGL_multisampled_render_to_texture')) return;
            // The extra refraction pass uses the actual meshes and their shader
            // features, not a generic stand-in quad or a clone of the whole city.
            const selection = new Object3D();
            selection.traverse = callback => meshes.forEach(callback);
            selection.traverseVisible = selection.traverse;
            await ready(yieldFrame());
            await ready(compileInLinearBuffer(selection, true));
        } finally {
            target.dispose();
        }
    } finally {
        if (timer !== undefined) clearTimeout(timer);
    }
}
