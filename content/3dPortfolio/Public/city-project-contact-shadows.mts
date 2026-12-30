// Contact occlusion grounded on actual city geometry. This complements the
// bounded moon shadow map and remains available on the economy preset.
import * as T from 'three';
import type { ProjectBuilding } from './buildings.mjs';

const groundNames=/(?:Flat_terrain|ground_with_open_river_channel|v20_courtyard_partition|v10_project_promenades|City_v09_pedestrian_connections|South_extension_lots_and_walks|Infill_planted_courts|Static_shaft_and_guide_frames|Retractable_perimeter_guard|Lift_guard)/i;
const maxProjects=8;
const projectPaving=/(?:pedestrian stone|paving|sidewalk|walkway|courtyard stone|ground slab|platform surface)/i;
const nonWall=/(?:pedestrian stone|paving|sidewalk|walkway|lift steel|bevel edge|status light|leaf|trunk|plant|grass|lamp|sign|solar|window preview)/i;

/** Fit to the actual lower wall primitives, not the much larger moving foundation. */
export function projectContactBounds(root:T.Object3D):T.Box3 {
    root.updateWorldMatrix(true,true);
    const inverse=root.matrixWorld.clone().invert(),local=new T.Matrix4(),box=new T.Box3(),result=new T.Box3();
    root.traverse(o=>{
        if(!(o instanceof T.Mesh)||o.userData.projectWindowPreview)return;
        const materials=Array.isArray(o.material)?o.material:[o.material];
        if(materials.every(m=>nonWall.test(m.name)))return;
        if(!o.geometry.boundingBox)o.geometry.computeBoundingBox();
        if(!o.geometry.boundingBox)return;
        local.multiplyMatrices(inverse,o.matrixWorld);
        box.copy(o.geometry.boundingBox).applyMatrix4(local);
        if(box.min.y>.75||box.max.y<1.25||box.max.y-box.min.y<1.1)return;
        result.union(box);
    });
    return result;
}

export class CityProjectContactShadows {
    private readonly rects=Array.from({length:maxProjects},()=>new T.Vector4());
    private readonly parameters=Array.from({length:maxProjects},()=>new T.Vector4());
    private readonly patched=new WeakSet<T.Material>();
    private readonly materials=new WeakMap<T.Material,T.Material>();
    constructor(private readonly projects:readonly ProjectBuilding[]) {}

    update():void {
        for(let i=0;i<maxProjects;i++){
            const project=this.projects[i];
            if(project)project.readContactShadow(this.rects[i]!,this.parameters[i]!);
            else this.parameters[i]!.set(0,0,0,0);
        }
    }

    install(city:T.Object3D, projectPlatform=false):void {
        const wrap=(source:T.Material):T.Material=>{
            if(!(source instanceof T.MeshStandardMaterial)||source.transparent||this.patched.has(source))return source;
            const existing=this.materials.get(source);if(existing)return existing;
            const material=source.clone();
            const rects=this.rects,params=this.parameters;
            material.onBeforeCompile=function(shader,renderer){
                source.onBeforeCompile.call(this,shader,renderer);
                Object.assign(shader.uniforms,{cityContactRects:{value:rects},cityContactParameters:{value:params}});
                shader.vertexShader='varying vec3 vCityContactPosition;\n'+shader.vertexShader.replace('#include <project_vertex>',`
                    #include <project_vertex>
                    vec4 cityContactPoint=vec4(transformed,1.);
                    #ifdef USE_INSTANCING
                        cityContactPoint=instanceMatrix*cityContactPoint;
                    #endif
                    vCityContactPosition=(modelMatrix*cityContactPoint).xyz;
                `);
                shader.fragmentShader=`
                    varying vec3 vCityContactPosition;
                    uniform vec4 cityContactRects[${maxProjects}];
                    uniform vec4 cityContactParameters[${maxProjects}];
                    float cityContactOcclusion(){
                        if(abs(vCityContactPosition.x)>42. || vCityContactPosition.z>5. || vCityContactPosition.z< -130.)return 0.;
                        float shade=0.;
                        for(int i=0;i<${maxProjects};++i){
                            vec4 r=cityContactRects[i], p=cityContactParameters[i];
                            // Actual receivers only: never darken the shaft floor, roofs or distant terrain.
                            if(p.y<=0. || vCityContactPosition.y<p.x-1.2 || vCityContactPosition.y>p.x+.45)continue;
                            vec2 edge=abs(vCityContactPosition.xz-r.xy)-r.zw;
                            float d=length(max(edge,0.))+min(max(edge.x,edge.y),0.);
                            // Rounded exterior falloff, no opaque square, no alpha blending or shadow pass.
                            float s=.60*(1.-smoothstep(-.30,p.z,d));
                            vec2 shifted=abs(vCityContactPosition.xz-r.xy-vec2(.83,.55)*p.w*.55)-r.zw;
                            float farDist=length(max(shifted,0.))+min(max(shifted.x,shifted.y),0.);
                            s=max(s,.29*(1.-smoothstep(-.30,p.z+p.w*.6,farDist)))*p.y;
                            shade=max(shade,s);
                        }
                        return shade;
                    }
                `+shader.fragmentShader.replace('#include <opaque_fragment>',
                    'outgoingLight *= 1.0-cityContactOcclusion();\n#include <opaque_fragment>');
            };
            material.customProgramCacheKey=()=>source.customProgramCacheKey()+'|city-project-contact-v1';
            this.patched.add(material);this.materials.set(source,material);return material;
        };
        city.traverse(o=>{
            if(!(o instanceof T.Mesh))return;
            if(projectPlatform){
                const apply=(m:T.Material)=>projectPaving.test(m.name)?wrap(m):m;
                o.material=Array.isArray(o.material)?o.material.map(apply):apply(o.material);
            }else if(groundNames.test(o.name))o.material=Array.isArray(o.material)?o.material.map(wrap):wrap(o.material);
        });
    }
}
