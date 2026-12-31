// The water's shader parts, one statement a line (owner, 2026-11-01: readable shaders apart from the code).
// water-effects.mjs configureWaterMaterial puts them into three's standard material: pools with depth, caustics and
// ripples, the sky (or Ultra's cube map) mirrored in them, and the glowing falls with their streaks and foam.
import { POND_EDGE_GLSL } from '../pond-shape.mjs';

const glsl = value => value.toFixed(4);

// falls: FALLS (water-effects.mjs), the lip speed, gravity and streak count the sheets are drawn with.
export function waterShaders(falls) {
  // Seconds since the water passed the lip (negative upstream), fallAge in water-effects.mjs; the root never sees
  // less than speed squared, so it cannot produce NaN.
  const speed = glsl(falls.speed),
    speedSquared = glsl(falls.speed * falls.speed),
    twiceGravity = glsl(2 * falls.gravity),
    gravity = glsl(falls.gravity);
  const fallAge = `
    float waterAge(float d){
      return min(d,0.)/${speed}+(sqrt(${speedSquared}+${twiceGravity}*max(d,0.))-${speed})/${gravity};
    }
  `;
  return {
    // Attributes of the pool, channel and fall mesh, passed on to the fragment stage.
    vertexHead: `
      attribute float basinDepth;
      attribute vec3 flowData;
      attribute vec4 lakeData;
      varying float vBasinDepth;
      varying vec3 vWaterFlow;
      varying float vWaterAcross;
      varying vec4 vLakeData;
      varying vec3 vWaterWorld;
    `,
    beginVertex: `
      #include <begin_vertex>
      vBasinDepth=basinDepth;
      vWaterFlow=flowData;
      vWaterAcross=uv.x;
      vLakeData=lakeData;
      vWaterWorld=(modelMatrix*vec4(transformed,1.)).xyz;
    `,
    // Uniforms, the noise helpers, the fall clock, the pond outline and the painted sky the pools mirror.
    fragmentHead: `
      #ifdef WATER_ENV
      uniform samplerCube waterEnv;
      #endif
      uniform float waterTime;
      uniform float waterQuality;
      uniform vec2 pondState87;
      uniform float waterGlow;
      uniform vec3 waterSkyTop;
      uniform vec3 waterSkyHorizon;
      uniform vec3 waterSkyLow;
      uniform vec3 waterSunColor;
      uniform float waterSunStrength;
      uniform vec3 waterSunDir;
      varying float vBasinDepth;
      varying vec3 vWaterFlow;
      varying float vWaterAcross;
      varying vec4 vLakeData;
      varying vec3 vWaterWorld;
      // Hash without Sine, David Hoskins (third-party-notices.txt).
      float waterHash(vec2 p){
        vec3 q=fract(vec3(p.xyx)*.1031);
        q+=dot(q,q.yzx+33.33);
        return fract((q.x+q.y)*q.z);
      }
      float waterNoise(vec2 p){
        vec2 i=floor(p),f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(mix(waterHash(i),waterHash(i+vec2(1.,0.)),f.x),
            mix(waterHash(i+vec2(0.,1.)),waterHash(i+vec2(1.)),f.x),f.y);
      }
      ${fallAge}
      ${POND_EDGE_GLSL}
      vec3 waterSky(vec3 d){
        float h=d.y;
        vec3 color=mix(waterSkyHorizon,waterSkyTop,smoothstep(-.16,.24,h));
        color=mix(color,waterSkyLow,1.-smoothstep(-.30,-.055,h));
        if(waterQuality>.5&&h>-.24&&h<.40){
          vec2 p=vec2((atan(d.x,d.z)/6.2831853+.5)*64.,(h+.26)*96.);
          p.x+=sin(p.y*.63)*.24;
          float broad=waterNoise(p),detail=waterNoise(p*3.+vec2(0.,8.)),
              density=smoothstep(.40,.98,broad*.72+detail*.28)*.55*smoothstep(-.24,-.16,h)*
              (1.-smoothstep(.27,.40,h));
          float warm=clamp((waterSkyHorizon.r-waterSkyHorizon.b)*2.,0.,1.)*waterSunStrength;
          vec3 cloud=mix(mix(waterSkyTop,waterSkyHorizon,.40),mix(waterSunColor,waterSkyHorizon,.64),
              warm*(.72+.28*detail));
          color=mix(color,cloud,density*(.20+waterSunStrength*.38));
        }
        return color;
      }
    `,
    // Three's chunks and what each becomes, in order.
    replacements: [
      // map: the lake, its banks, the falls and the outlet
      [
        '#include <map_fragment>',
        `
          float falling=clamp(vWaterFlow.y,0.,1.);


          float localFlow=smoothstep(.3,1.1,vLakeData.y)*(1.-smoothstep(.22,.9,abs(vLakeData.x)));


          float preview=step(3.5,vLakeData.w),tag=vLakeData.w-4.*preview,ringed=step(1.5,tag),
              pondSeed=tag-2.*ringed;
          float shoreWobble=waterQuality>.5?.03*(waterNoise(vLakeData.xy*3.7+pondSeed*17.)-.5)+.012*
              (waterNoise(vLakeData.xy*11.+pondSeed*5.)-.5):0.;
          float shoreD=length(vLakeData.xy)/((pondEdge(vLakeData.xy,pondSeed,ringed*(1.-preview))+shoreWobble)*(1.+.45*preview));
          float mouth=max((1.-smoothstep(.46,.62,abs(vLakeData.x)))*smoothstep(.45,.75,vLakeData.y),
              smoothstep(1.15,1.4,vLakeData.y));
          float bankSpan=mix(.16,.001,ringed),shoreAA=fwidth(shoreD)*1.2+.004;
          float inWater=1.-smoothstep(1.-shoreAA,1.+shoreAA,shoreD);
          float bank=(1.-inWater)*(1.-mouth)*(1.-ringed);
          float lakeStill=(1.-falling)*(1.-smoothstep(.12,.72,localFlow));
          vec3 quietBase=diffuseColor.rgb;
          #include <map_fragment>

          diffuseColor.rgb=mix(quietBase,diffuseColor.rgb,1.-lakeStill);
        `
      ],
      // colour and cover: depth, caustics, streaks, foam, the curtain's ragged edges
      [
        '#include <alphatest_fragment>',
        `


          float travel=(waterAge(vWaterFlow.x)-waterTime)*${glsl(falls.speed)};
          float streakPhase=vWaterAcross*${glsl(falls.streaks)}*clamp(1.2*vBasinDepth-.27,.32,1.);
          float runIn=clamp(-vWaterFlow.x,0.,1.5);
          travel-=(.5*${gravity}/${speedSquared})*runIn*runIn;

          float cellPx=fwidth(streakPhase),runPx=fwidth(travel);
          float streakFade=1.-smoothstep(.45,1.4,max(cellPx,runPx*.9));
          float laceFade=1.-smoothstep(.14,.61,max(cellPx*2.15,runPx*3.15));
          float streak=.5,swell=.5,curl=.5,fold=.5;
          bool atLip=vWaterFlow.x>-.76&&vWaterFlow.x<3.201;
          if(streakFade>0.&&(falling>0.||(localFlow>0.&&vWaterFlow.x>-1.4))){


            float drift=waterNoise(vec2(streakPhase*.235+pondSeed*8.7,travel*.59+streakPhase*.072));
            float turn=drift-.5;
            swell=waterNoise(vec2(streakPhase*.61+turn*1.28+pondSeed*4.,
                travel*.83+streakPhase*.17-turn*.46));
            curl=waterNoise(vec2(streakPhase*1.46+turn*1.64+swell*.85+3.9,
                travel*1.85-streakPhase*.23+turn*1.16));
            fold=mix(.5,drift,streakFade);
            curl=mix(.5,curl,streakFade);
            swell=mix(.5,swell,streakFade);
            streak=mix(.5,smoothstep(.23,.82,.61*swell+.39*curl),streakFade);
          }
          float foamNoise=0.;
          if(falling>0.||atLip||vWaterFlow.z>.4)
            foamNoise=waterNoise(vec2(streakPhase*.76+fold*1.69+1.2,
                travel*1.26+streakPhase*.16+swell*.91));
          float froth=smoothstep(.55,.85,foamNoise)*(1.-smoothstep(.55,2.,runPx*1.4));
          float surge=falling>0.?smoothstep(.55,.85,waterNoise(vec2(vWaterAcross*2.4+7.,travel*.28)))*falling:0.;
          float lipFoam=0.,crest=0.,filament=0.,glass=0.;
          if(atLip){
            float d=vWaterFlow.x;
            float channel=max(localFlow,falling)*mouth;
            float skew=.31*(fold-.5)+.15*(curl-.5)+.12*(swell-.5);
            float roll=d+skew;
            float broken=mix(.48,smoothstep(.29,.77,.57*foamNoise+.43*curl),streakFade);
            crest=(1.-smoothstep(.025,.245+min(.15,runPx),abs(roll-.045)))*channel;
            float lift=smoothstep(-.45,.13,roll);
            float fade=1.-smoothstep(.42,1.52+1.6*foamNoise,d);


            if(waterQuality>.5&&laceFade>0.&&channel>0.&&lift*fade+crest>0.){
              float fringe=waterNoise(vec2(streakPhase*2.27+curl*1.15+swell*1.32,
                  travel*2.48+curl*1.25-streakPhase*.27+fold));
              float arc=abs(fringe-.49+.39*(curl-.5));
              filament=(1.-smoothstep(.026,.166,arc))*laceFade*(.12+.88*broken);
            }
            lipFoam=clamp(channel*lift*fade*(.22+.47*broken+.42*filament)
                +crest*(.075+.27*broken+.31*filament),0.,1.);
            glass=channel*smoothstep(-.74,-.19,d)*(1.-smoothstep(.1,.86,d))*(1.-lipFoam);
          }
          float footFoam=smoothstep(.40,.90,vWaterFlow.z)*(.4+.6*foamNoise);
          float whiteWater=clamp(max(max(lipFoam,footFoam),surge*(.45+.4*foamNoise)),0.,1.);

          float shelf=smoothstep(.12,1.,shoreD);

          vec3 lake=mix(vec3(.006,.03,.055),vec3(.09,.24,.24),shelf*shelf);
          float pondCover=lakeStill*(1.-mouth)*inWater;
          float pondDeep=pondCover*(1.-shelf),pondLace=0.;
          float pool87=0.,depth87=0.,ice87=0.,iceLip87=0.,spring87=0.,pulse87=0.;
          if(pondCover>0.){

            float crossGrade=vLakeData.x*((pondSeed-.5)*.54)-.12*vLakeData.y+1.65*shoreWobble;
            float shoal=clamp(shelf+2.5*crossGrade*shelf*(1.-shelf),0.,1.);
            pool87=pondCover*(1.-smoothstep(.02,.26,localFlow))*(1.-smoothstep(.90,1.,shoreD));
            // Same profile as the mesh rings, distances in world units.
            float slope87=clamp(vBasinDepth,.28,1.19);
            float floor87=mix(.301+1.03*slope87,.261+.65*slope87,min(1.,2.*shoreD));
            floor87=mix(floor87,.213+.11*slope87,clamp((shoreD-.50)*4.255319,0.,1.));
            floor87=mix(floor87,.167,clamp((shoreD-.735)*5.714286,0.,1.));
            depth87=max(0.,floor87-.192*clamp((shoreD-.91)*11.111111,0.,1.));
            float shoal87=1.-smoothstep(.155,1.11,depth87);
            shoal87=clamp(shoal87+1.30*crossGrade*shoal87*(1.-shoal87),0.,1.);
            shoal=mix(shoal,shoal87,.90*pool87);
            float clear87=1.;
            if(vLakeData.y<-.29){
              float dx87=vLakeData.x+.19,dy87=vLakeData.y+.68;
              float sy87=dy87-.060*ringed*(1.-smoothstep(.0,.15,pondSeed));
              float d287=dx87*dx87+sy87*sy87;
              spring87=(1.-smoothstep(.0036,.0576,d287))*pool87;
              if(pondState87.x>.5)clear87=smoothstep(.0576,.1024,min(d287,dx87*dx87+dy87*dy87));
              if(spring87>0.&&pondState87.y>.5&&shoreAA<.12){
                float age87=fract(waterTime*.46+pondSeed),front87=abs(d287-.0576*age87*age87);
                pulse87=(1.-smoothstep(.0008,.003+.009*age87,front87))*4.*age87*(1.-age87)
                  *(1.-smoothstep(.04,.12,shoreAA));
              }
            }
            if(pondState87.x>.5&&shoreD>.58&&vLakeData.y<.28&&localFlow<=0.&&mouth<=0.&&falling<=0.){
              float edge87=clamp(.769+.115*vLakeData.y+.16*(pondSeed-.5)*vLakeData.x
                +.093*vLakeData.x*vLakeData.y+4.85*shoreWobble,.636,.955);
              float width87=clamp(.91*shoreAA,.008,.049);
              float frost87=smoothstep(edge87-width87,edge87+width87,shoreD);
              float quiet87=pondCover*(1.-smoothstep(.0,.28,vLakeData.y))*(1.-smoothstep(.973,1.,shoreD));
              ice87=quiet87*frost87*clear87;
              iceLip87=4.*ice87*(1.-frost87);
            }
            vec3 bed=mix(vec3(.0025,.018,.036),vec3(.079,.362,.318),shoal*shoal);
            bed+=vec3(.003,.062,.074)*(4.*shoal*(1.-shoal));
            lake=mix(lake,bed,pondCover);
            lake+=vec3(.10,.20,.17)*spring87*(.18+.58*pulse87)*(.24+.76*clamp(waterSunStrength,0.,1.));
          }


          if(waterQuality>.5){
            vec2 C=vWaterWorld.xz;
            if(pool87>0.&&waterSunStrength>0.){
              vec3 ray87=vWaterWorld-cameraPosition;
              float refr87=.75*inversesqrt(max(1.e-5,ray87.y*ray87.y+.4375*dot(ray87.xz,ray87.xz)));
              C+=depth87*pool87*(ray87.xz*refr87-.40*waterSunDir.xz);
            }
            C*=2.3;
            float webFade=1.-smoothstep(.15,.5,fwidth(C.x));
            float sandFade=1.-smoothstep(.25,.6,fwidth(vWaterWorld.x*7.));
            if(waterSunStrength>0.&&lakeStill>0.&&webFade>0.){
              float web=abs(waterNoise(C+vec2(waterTime*.21,-waterTime*.13))-waterNoise(C*1.37+
                  vec2(-waterTime*.17,waterTime*.19)+4.1));
              pondLace=1.-smoothstep(0.,.17,web);
              lake+=vec3(.10,.20,.17)*(.41*pondLace)*(.3+.7*shelf-.19*pondDeep)*
                  clamp(waterSunStrength,0.,1.)*lakeStill*webFade*(1.-ice87);
            }
            if(shoreD>.80&&shoreD<1.06&&mouth<1.&&sandFade>0.){
              float peb=waterNoise(vWaterWorld.xz*7.+pondSeed*31.);
              float sandK=smoothstep(.80,.97,shoreD)*(1.-smoothstep(.99,1.06,shoreD))*
                  (.4+.6*smoothstep(.35,.7,peb))*sandFade*(1.-mouth);
              lake=mix(lake,vec3(.26,.24,.15),sandK*.55*clamp(waterSunStrength+.25,0.,1.));
            }
          }
          lake=mix(lake,diffuseColor.rgb*.55,localFlow*.48);

          lake=mix(lake,vec3(.80,.89,.93),
              max(localFlow*streak*streak*smoothstep(-1.4,-.2,vWaterFlow.x)*.28,lipFoam*.84));
          vec3 curtain=mix(vec3(.03,.13,.46),vec3(.60,.86,1.),.04+.96*streak);
          curtain+=vec3(.15,.19,.21)*froth*(.15+.28*vWaterFlow.z);
          float core=1.-abs(vWaterAcross-.5)*2.;
          curtain=mix(curtain,vec3(.62,.80,.88),core*core*.16);
          curtain=mix(curtain,vec3(.70,.88,1.),smoothstep(.30,.95,vWaterFlow.z)*(.16+.20*froth));
          curtain=mix(curtain,vec3(.90,.95,.98),whiteWater*.88);
          diffuseColor.rgb=mix(lake,curtain,falling);
          if(glass>0.){

            float sheetLight=.48*curl+.32*swell+.20*fold;
            vec3 tint=mix(vec3(.019,.114,.18),vec3(.13,.48,.54),sheetLight);
            diffuseColor.rgb=mix(diffuseColor.rgb,tint,.47*glass);
            diffuseColor.a*=1.-glass*(.034+.082*(1.-sheetLight));
          }




          if(falling>0.){
          float edgeNoise=waterNoise(vec2(vWaterAcross*26.+1.46*fold,travel*1.9+curl));
          float leftEdge=.02+(.14*waterNoise(vec2(3.1,travel*.35))+.07*edgeNoise)*falling,rightEdge=.02+
              (.14*waterNoise(vec2(9.7,travel*.35))+.07*edgeNoise)*falling;
          float edge=smoothstep(leftEdge-.02,leftEdge+.05,vWaterAcross)*
              (1.-smoothstep(.98-rightEdge-.05,1.-rightEdge+.02,vWaterAcross));
          float sheet=mix(.46+.54*streak,1.,whiteWater);

          float parting=0.;
          if(falling>.001)parting=smoothstep(.40,.72,waterNoise(vec2(vWaterAcross*6.5+4.3,travel*.05+2.)))*
              smoothstep(.10,.75,vWaterFlow.z)*.85;
          sheet*=1.-parting*(1.-whiteWater);
          float flutter=.46*smoothstep(.015,.36,vWaterFlow.x)*(1.-falling)*(1.-edge);
          diffuseColor.a*=mix(1.,sheet*edge,falling+flutter);
          }
          diffuseColor.a*=1.-smoothstep(.77,1.,vWaterFlow.z);

          float facing=1.;
          if(falling>.001)facing=abs(dot(normalize(vNormal),normalize(vViewPosition)));
          diffuseColor.a=clamp(diffuseColor.a*mix(1.,mix(.72,1.18,1.-facing),falling),0.,1.);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.78,.90,1.),falling*(1.-facing)*(1.-facing)*.45);

          diffuseColor.a*=mix(inWater+(1.-inWater)*(1.-smoothstep(1.,1.+bankSpan,shoreD))*.62*
              (1.-ringed),1.,mouth);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.045,.055,.035),bank*.85);


          diffuseColor.a*=mix(1.,.55,shelf*shelf*lakeStill*(1.-bank));
          diffuseColor.a=min(1.,diffuseColor.a*(1.+.085*pondDeep));
          if(pool87>0.&&ringed>.5&&preview<.5){
            float tau87=.83*depth87+3.01*max(depth87-.41,0.);
            float trans87=.925/(1.+tau87*(1.+.5*tau87));
            diffuseColor.a=mix(diffuseColor.a,1.-trans87,pool87);
          }

          float glitterFade=1.-smoothstep(.2,.6,cellPx*2.7);
          float glitter=0.;
          if(falling>0.&&waterQuality>0.&&glitterFade>0.)
            glitter=smoothstep(.78,.95,waterNoise(vec2(streakPhase*2.7+9.,travel*2.2+waterTime*1.3)))*
              smoothstep(.72,.92,waterNoise(vec2(streakPhase*1.3+2.,travel*1.1-waterTime*.7)))*
              glitterFade*falling*waterQuality;
          glitter+=crest*filament*.092*waterQuality;
          #include <alphatest_fragment>
        `
      ],
      // roughness: calmer pools than falls
      [
        '#include <roughnessmap_fragment>',
        `
          #include <roughnessmap_fragment>
          roughnessFactor=mix(.34,.23,lakeStill)+.28*ice87;
        `
      ],
      // ripples: wind waves and drip rings on still pools
      [
        '#include <normal_fragment_maps>',
        `
          #include <normal_fragment_maps>
          if(lakeStill>.01&&waterQuality>.5){

            vec2 P=vWaterWorld.xz;
            float a=dot(P,vec2(3.2,1.5))-waterTime*.9,b=dot(P,vec2(-1.3,4.1))-waterTime*.7,
                c=dot(P,vec2(6.1,-4.7))-waterTime*1.5,e=dot(P,vec2(-7.4,-2.2))-waterTime*1.9;
            float filterWave=1.-smoothstep(.35,1.4,max(fwidth(a),fwidth(b))),
                filterFine=1.-smoothstep(.35,1.4,max(fwidth(c),fwidth(e)));
            vec2 slope=(vec2(3.2,1.5)*.024*cos(a)+vec2(-1.3,4.1)*.014*cos(b))*
                filterWave+(vec2(6.1,-4.7)*.008*cos(c)+vec2(-7.4,-2.2)*.006*cos(e))*filterFine;
            vec2 R=P*1.2,cell=floor(R);
            float drip=waterHash(cell);
            vec2 dv=R-cell-.3-.4*vec2(drip,waterHash(cell+3.7));
            float age=fract(waterTime*.3+drip*5.3),ringRadius=age*.32,r=length(dv)+1e-4,
                ringPhase=(r-ringRadius)*40.;
            float ring=cos(ringPhase)*(1.-smoothstep(0.,.1,abs(r-ringRadius)))*(1.-age)*step(.9,drip)*
                (1.-smoothstep(.35,1.4,fwidth(ringPhase)));
            slope=(slope+dv/r*ring*.07)*(1.-.42*pool87)*lakeStill*(1.-ice87)*(1.+.55*spring87*pulse87);
            normal=normalize(normal+(viewMatrix*vec4(-slope.x,0.,-slope.y,0.)).xyz);
          }
        `
      ],
      // glow: the falls' blue-violet light, white water and the pools that feed them
      [
        '#include <emissivemap_fragment>',
        `
          #include <emissivemap_fragment>

          totalEmissiveRadiance*=mix(.12,.18,falling)*(1.-.75*pool87);
          totalEmissiveRadiance+=vec3(.013,.027,.032)*streak*falling;

          float fallCore=core;
          totalEmissiveRadiance+=vec3(.16,.60,1.45)*falling*(.12+.88*streak)*(.45+.55*fallCore)*
              (1.-smoothstep(.8,1.,vWaterFlow.z))*(1.-.7*whiteWater)*waterGlow;

          totalEmissiveRadiance+=vec3(.10,.15,.20)*whiteWater*waterGlow;


          totalEmissiveRadiance+=vec3(.02,.07,.13)*(1.-falling)*(1.-bank)*(.35+.65*localFlow)*(1.-.60*pool87)*
              (1.-.5*clamp(waterSunStrength,0.,1.))*waterGlow;
        `
      ],
      // highlights: the sun and lamps on the water kept small
      [
        '#include <lights_fragment_end>',
        `
          #include <lights_fragment_end>
          reflectedLight.directSpecular*=mix(.14,.045,falling);
          reflectedLight.indirectSpecular*=.12;
        `
      ],
      // reflections: the sky (or the Ultra cube map), the sun's glint, shore foam
      [
        '#include <opaque_fragment>',
        `
          float glintFade=1.-smoothstep(.25,.9,length(fwidth(vWaterWorld.xz*23.)));
          if(lakeStill>.01&&bank<1.){
            vec3 worldNormal=inverseTransformDirection(normal,viewMatrix),
                viewDir=normalize(vWaterWorld-cameraPosition),reflection=reflect(viewDir,worldNormal);
            float grazing87=1.-clamp(dot(-viewDir,worldNormal),0.,1.);
            float fresnel=pow(grazing87,4.);

            vec3 mirrored=reflect(viewDir,normalize(mix(vec3(0.,1.,0.),worldNormal,.4)));
          #ifdef WATER_ENV

            vec3 sky=textureLod(waterEnv,mirrored,1.).rgb;
          #else
            vec3 sky=waterSky(mirrored);
          #endif
            float mirror87=.14+.78*fresnel-.058*pondDeep*(1.-fresnel);
            if(pool87>0.){
              float glance87=grazing87*grazing87;
              mirror87=mix(mirror87,.061-.027*depth87+.17*glance87+.72*fresnel,pool87);
              diffuseColor.a+=(1.-diffuseColor.a)*pool87*(.13*glance87+.84*fresnel);
            }
            outgoingLight=mix(outgoingLight,sky,lakeStill*(1.-bank)*mirror87);


            float sunDot=dot(reflection,normalize(waterSunDir+vec3(0.,1e-4,0.)));
            #ifdef WATER_ENV
            if(pondCover>0.&&waterQuality>.5&&waterSunStrength>0.&&glintFade>0.){

              float facet=clamp((abs(dot(worldNormal.xz,vec2(.96,-.28)))-.084)*12.,0.,1.);
              float fleck=facet*facet*(.24+.76*pondLace)*clamp(.45+.55*sunDot,0.,1.);
              outgoingLight+=waterSunColor*(.31*waterSunStrength*pondCover*glintFade*fleck*(1.-ice87));
            }
            #endif
            if(pool87>0.&&sunDot>.90&&waterSunStrength>0.&&waterQuality>.5){
              float halo87=smoothstep(.90,.999,sunDot);
              outgoingLight+=waterSunColor*(.105*waterSunStrength*halo87*halo87*pool87*(1.-ice87));
            }
            if(sunDot>.95&&waterSunStrength>0.&&waterQuality>0.){
              float sparkle=smoothstep(.62,.9,waterNoise(vWaterWorld.xz*9.+vec2(waterTime*1.7,-waterTime*1.3)))*
                smoothstep(.5,.85,waterNoise(vWaterWorld.xz*23.-vec2(waterTime*2.3,waterTime)));
            float glint=smoothstep(.993,.9995,sunDot)*.8+smoothstep(.95,.996,sunDot)*sparkle*.9*
                glintFade;
            outgoingLight+=waterSunColor*glint*waterSunStrength*lakeStill*(1.-bank)*1.6*waterQuality*(1.-ice87);
            }
          }


          if(lakeStill>0.&&mouth<1.&&shoreD>.874&&shoreD<1.066){
          float rimDistance=shoreD+.05*(waterNoise(vLakeData.xy*5.+vec2(waterTime*.5,-waterTime*.35))-.5),
              brokenRim=smoothstep(.3,.7,waterNoise(vLakeData.xy*9.+vec2(waterTime*.3,0.))),
              rimFoam=smoothstep(.90,.975,rimDistance)*(1.-smoothstep(.99,1.04,rimDistance))*
              brokenRim*lakeStill*(1.-mouth);

          float wash=max(0.,1.-39.*abs(rimDistance-.927))*max(0.,1.-15.*shoreAA);
          wash*=pondCover*(.032+.152*brokenRim)*(.46+.54*clamp(waterSunStrength,0.,1.));
          outgoingLight=mix(outgoingLight,vec3(.84,.90,.92)*
              (.3+.7*clamp(waterSunStrength,0.,1.)),(rimFoam*.22+wash)*(1.-ice87));
          }
          if(ice87>0.){
            float rime87=clamp(.45+8.*shoreWobble+1.9*(shoreD-.855),.08,.97);
            vec3 frozen87=mix(waterSkyHorizon*.57,vec3(.76,.88,.96),rime87)*(.17+.70*clamp(waterSunStrength,0.,1.));
            float skim872=clamp(.88-.52*(shoreD-.676)-2.8*shoreWobble,.57,1.);
            outgoingLight=mix(outgoingLight,frozen87,skim872*ice87)+frozen87*(.76*iceLip87);
            diffuseColor.a+=(1.-diffuseColor.a)*.84*ice87;
          }
          outgoingLight+=waterSunColor*glitter*waterSunStrength*2.2;
          #include <opaque_fragment>
        `
      ]
    ]
  };
}

// Garden shader notes: original line numbers in this module.
// GLSL 99 The outlet's share, evaluated here and not between the mesh rows (lakeData.z is the same formula at the vertices), so the
// GLSL 100 calm pond and the channel meet without a straight seam.
// GLSL 102 The pond's shoreline: the basin ellipse bent by this pond's own outline (pond-shape.mjs). shoreD is 1 on the
// GLSL 103 shore and 0 in the middle; the channel and the curtain, downstream of the pond, keep their mesh edges.
// GLSL 117 The scrolling streak map belongs to the outlet and curtain, not the lake interior.
// GLSL 125 One connected body on one clock: flowData.x is the distance from the lip, so the pattern drifts
// GLSL 126 through the channel and then speeds up and stretches as it falls.
// GLSL 131 All derivatives are taken before any per-pixel branch.
// GLSL 138 One broad flow, two smaller eddies. Their bends share the
// GLSL 139 same clock through both sides of the lip. No time wrap.
// GLSL 167 Broken, curved white filaments. Subpixel detail and the
// GLSL 168 economy path use only the already filtered rolling crest.
// GLSL 181 Shallow turquoise toward the shore, deep blue in the middle: the colour follows the pond's own outline.
// GLSL 183 Deep water dark and cool, the shallows a muted green-teal (owner, 2026-11-01: the saturated cyan read as a cartoon).
// GLSL 188 A sloping bottom: the shoal is wider on one side and fades to blue under the pool.
// GLSL 195 Shallow caustics: a slow web of light on the pool floor (full quality, by day, faded before it aliases), and sand
// GLSL 196 and pebbles on the shelf seen through the shallows.
// GLSL 216 The channel carries the same streaks; it breaks white only in the last metre before the lip.
// GLSL 227 Optical thickness and a bent light seam, without a scene-colour pass.
// GLSL 233 Wavy, ragged edges: clumps travel down the sides and the sheet frays into spray. The sheet is
// GLSL 234 thinner between streaks and opaque in white water.
// GLSL 235 A flat pond has no curtain. Its blend weight is exactly zero.
// GLSL 236 Keep derivative operations outside non-uniform branches.
// GLSL 244 As it falls the sheet parts into ribbons: gaps that widen toward the foot show the rock behind.
// GLSL 253 Seen edge-on the sheet is thicker: more opaque and whiter than face-on.
// GLSL 258 The pond is cut along its own shoreline; where it lies on the lawn a soft wet bank fades out round it.
// GLSL 262 The shallows let the basin floor show through, the middle stays deep (owner, 2026-11-01: the pools read as
// GLSL 263 flat paint).
// GLSL 266 Sparse sunlit glints riding the sheet (full quality only, faded before they could shimmer).
// GLSL 291 Wind ripples drift across the pool, and rings spread from drips (one per cell, in 40% of the cells).
// GLSL 316 Pools keep a third of the glow they had; the falls keep theirs (their blue-violet glow follows the reference).
// GLSL 319 Falls glow blue-violet like the reference; the glow fades where the curtain breaks into spray.
// GLSL 323 White water keeps a pale glow of its own, so the foam still reads at night.
// GLSL 325 Pools that feed the falls glow softly too, brightest toward the outlet; by day the glow steps back so
// GLSL 326 the depth, caustics and sky reflection show.
// GLSL 349 The sky mirrors in a calmer surface than the ripples, so the clouds do not shimmer.
// GLSL 352 The real sky, mountains, islands and trees, a little blurred (one mip down) like a breathing surface.
// GLSL 358 The sun's reflection: a small bright core and, round it, glitter where the ripples catch it. (One broad
// GLSL 359 smooth highlight lay on still pools like a pale flat stone in the middle of the water.)
// GLSL 363 Catch a few bright facets on the existing filtered wind ripples.
// GLSL 377 Clumps of foam lap along the shore; they are lit like the scene, not a constant white.
// GLSL 378 A bounded noise offset of +/- .025 cannot move distant pixels into the foam band.
// GLSL 384 The thin inshore wash dies out below pixel scale. Its support is entirely inside the foam branch.
