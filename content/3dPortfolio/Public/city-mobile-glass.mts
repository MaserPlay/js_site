import { Mesh, MeshPhysicalMaterial, type Object3D } from 'three';

type FullGlass = { transmission: number; transparent: boolean; depthWrite: boolean; forceSinglePass: boolean; alphaScale: number };

/** A tinted pane instead of a second full scene draw for refraction on mobile Auto. */
export class CityMobileGlass {
    private readonly materials = new Map<MeshPhysicalMaterial, FullGlass>();
    private simple = false;

    setSimple(simple: boolean): void {
        if (this.simple === simple) return;
        this.simple = simple;
        for (const [material, full] of this.materials) this.apply(material, full);
    }

    track(root: Object3D): void {
        root.traverse(object => {
            if (!(object instanceof Mesh)) return;
            for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
                if (!(material instanceof MeshPhysicalMaterial) || material.transmission <= 0 ||
                    this.materials.has(material)) continue;
                // The shared vehicle atlas masks transmission to its windows. Do not fade the whole body.
                const alphaScale = material.transmissionMap ? 1 : Math.max(0.27, 1 - material.transmission * 0.72);
                const full = { transmission: material.transmission, transparent: material.transparent,
                    depthWrite: material.depthWrite, forceSinglePass: material.forceSinglePass, alphaScale };
                this.materials.set(material, full);
                if (this.simple) this.apply(material, full);
            }
        });
    }

    private apply(material: MeshPhysicalMaterial, full: FullGlass): void {
        material.transmission = this.simple ? 0 : full.transmission;
        material.transparent = full.transparent || (this.simple && full.alphaScale < 1);
        material.depthWrite = full.depthWrite && !(this.simple && full.alphaScale < 1);
        material.forceSinglePass = full.forceSinglePass || (this.simple && full.alphaScale < 1);
        if (full.alphaScale < 1) material.opacity *= this.simple ? full.alphaScale : 1 / full.alphaScale;
        material.needsUpdate = true;
    }
}
