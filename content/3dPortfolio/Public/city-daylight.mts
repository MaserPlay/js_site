import * as THREE from 'three';
import { cityNightLightLevels, type CityGraphicsSettings } from './city-quality.mjs';

export const cityNightAtmosphere = {
    sky:new THREE.Color(0x101a2d), hemisphere:new THREE.Color(0xb4cdfd), ground:new THREE.Color(0x746e9b), sun:new THREE.Color(0xa6c0ff),
};
export const cityDayAtmosphere = {
    sky:new THREE.Color(0xc1d9ed), hemisphere:new THREE.Color(0xe1efff), ground:new THREE.Color(0xb7b9a4), sun:new THREE.Color(0xffedd2),
};

/** No new lights or shadow maps: daylight reuses the existing quality controls. */
export function cityAtmosphereLevels(settings:Readonly<CityGraphicsSettings>,daylight:number) {
    const night=cityNightLightLevels(settings);
    const t=settings.shadows?THREE.MathUtils.clamp(settings.shadowStrength,0,1):0;
    const dayAmbient=(.96-.16*t)*settings.ambient,daySun=(1.05+.35*t)*settings.moon;
    return {ambient:THREE.MathUtils.lerp(night.ambient,dayAmbient,daylight),sun:THREE.MathUtils.lerp(night.moon,daySun,daylight)};
}

/** An interruption reverses from the currently displayed value, not from a preset. */
export function advanceCityDaylight(current:number,target:number,seconds:number):number {
    const step=Math.max(0,Math.min(seconds,.2))/.65;
    return current<target?Math.min(target,current+step):Math.max(target,current-step);
}

function daylightEmissiveScale(material:THREE.MeshStandardMaterial):number|undefined {
    if(material.userData.cityFacadeNightFill===true)return .08;
    const name=material.name;
    if(/(?:\/\s*(?:road_lamp_lens|warm opal diffuser)$|^0171\s*\/\s*lamp$|^NewProjects\s*•\s*warm light$)/i.test(name))return 0;
    if(/^Cyber Tower\s*\//i.test(name)){
        if(/\/\s*(?:glass|rib_neon|cyan|amber)$/i.test(name))return .1;
        if(/\/\s*icon$/i.test(name))return .4;
    }
    return undefined;
}

/** Track only known nighttime emission; traffic signals, displays, room lights
 * and original material colors/textures remain untouched. Late chunks/shells
 * mount through childadded; no whole-scene scan is needed each frame. */
export class CityDaylightMaterials {
    private readonly materials=new Map<THREE.MeshStandardMaterial,{night:number;dayScale:number}>();
    private readonly roots=new Map<THREE.Object3D,(event:{child:THREE.Object3D})=>void>();
    private daylight=0;

    track(root:THREE.Object3D):void {
        root.traverse(node=>{
            if(!(node instanceof THREE.Mesh))return;
            for(const material of Array.isArray(node.material)?node.material:[node.material]){
                if(!(material instanceof THREE.MeshStandardMaterial)||this.materials.has(material))continue;
                const dayScale=daylightEmissiveScale(material);
                if(dayScale===undefined)continue;
                const night=material.emissiveIntensity;
                this.materials.set(material,{night,dayScale});
                material.emissiveIntensity=night*THREE.MathUtils.lerp(1,dayScale,this.daylight);
            }
        });
    }
    watch(root:THREE.Object3D,initial=true):void {
        if(this.roots.has(root))return;
        if(initial)this.track(root);
        const listener=({child}:{child:THREE.Object3D})=>this.track(child);
        root.addEventListener('childadded',listener);
        this.roots.set(root,listener);
    }
    setDaylight(value:number):void {
        const daylight=THREE.MathUtils.clamp(value,0,1);
        if(daylight===this.daylight)return;
        this.daylight=daylight;
        for(const [material,{night,dayScale}] of this.materials)
            material.emissiveIntensity=night*THREE.MathUtils.lerp(1,dayScale,daylight);
    }
    dispose():void {
        this.setDaylight(0);
        for(const [root,listener] of this.roots)root.removeEventListener('childadded',listener);
        this.roots.clear();this.materials.clear();
    }
}

export type CityThemeSource={current:()=>boolean;subscribe:(change:(light:boolean)=>void)=>()=>void;reducedMotion?:boolean};
/** The shared classic script exposes only theme/setTheme/onThemeChanged. */
export function browserCityTheme():CityThemeSource {
    return {
        current:()=>{
            if(typeof theme==='function')return theme().effective==='light';
            const mode=typeof document!=='undefined'?document.documentElement.dataset.bsTheme:undefined;
            if(mode==='light'||mode==='dark')return mode==='light';
            return typeof window!=='undefined'&&!window.matchMedia('(prefers-color-scheme: dark)').matches;
        },
        subscribe:change=>typeof onThemeChanged==='function'?onThemeChanged(state=>change(state.effective==='light')):()=>{},
        reducedMotion:typeof window!=='undefined'&&window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    };
}
