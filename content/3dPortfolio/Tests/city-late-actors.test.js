const assert=require('node:assert/strict');
const fs=require('node:fs');
const base='../../../node_modules/.city-tests/content/3dPortfolio/Public/';
const pack='content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/astra-stage1/';
const read=name=>JSON.parse(fs.readFileSync(pack+name,'utf8'));
describe('Late city actors do not pop into view',()=>{
    it('queues initial late cars and admits at most one hidden, non-overlapping car per interval',async()=>{
        const [T,{RoadNetwork},{RoadSimulationManager}]=await Promise.all([import('three'),import(base+'road_network.mjs'),import(base+'simulation.mjs')]);
        const network=new RoadNetwork({...read('road-network.json'),exportId:'test'});
        const camera=new T.PerspectiveCamera(75,1.8);camera.position.set(0,22,12);camera.lookAt(0,2,-20);camera.updateMatrixWorld(true);
        const scene=new T.Scene();scene.fog=new T.Fog(0,84,138);
        const mesh={name:'test',geometry:{boundingBox:new T.Box3(new T.Vector3(-1,0,-2),new T.Vector3(1,2,2))}};
        const actors=[],poses=[],state={network,actors,vehiclesModelsPoses:new Map([[mesh,poses]]),findVehicaleInstanceByName:()=>[mesh,poses]};
        const manager=new RoadSimulationManager(read('simulation-zones.json'),Object.assign(()=>state,state),{camera,scene},()=>[{id:'test',speed:10,rotatingSpeed:8}]);
        manager.populateVehicles({startingVehiclesCountGetter:()=>6},true);
        assert.equal(actors.length,0);assert.equal(poses.length,0);
        let previous=0;
        for(let i=0;i<45&&actors.length<6;i++){
            if(i===10)camera.lookAt(0,2,40);
            manager.update(.25);
            assert(actors.length<=previous+1);
            if(actors.length>previous){
                const actor=actors.at(-1);assert(manager.canRecycleVehicle(actor),'new actor hidden in current view');
                assert(!actors.slice(0,-1).some(other=>actor.getUpdateboudingBox().intersectsBox(other.getUpdateboudingBox())));
            }
            previous=actors.length;
        }
        assert.equal(actors.length,6);assert.equal(poses.length,6);
    });
    it('checks actual pedestrian candidate pose before insertion and staggers initial crowd',async()=>{
        const [T,{StreetCrowd},{CityActorVisibility},{SidewalkTraffic}]=await Promise.all([import('three'),import(base+'street-crowd.mjs'),import(base+'city-actor-visibility.mjs'),import(base+'sidewalk-traffic.mjs')]);
        const network=read('road-network.json'),path=network.edges.find(e=>e.mode==='pedestrian'&&e.kind==='sidewalk');
        const traffic=new SidewalkTraffic(network,()=>true);let candidate;
        assert.equal(traffic.spawn(path.id,.5,'walk',.5,pose=>{candidate=pose;return false;}),undefined);
        assert(candidate);assert.equal(traffic.agents.length,0);
        assert(traffic.spawn(path.id,.5,'walk',.5,pose=>Math.abs(pose.x-candidate.x)<1e-6));
        const camera=new T.PerspectiveCamera(75,1.8);camera.position.set(0,22,12);camera.lookAt(0,2,-20);camera.updateMatrixWorld(true);
        const crowd=StreetCrowd.create(network,new T.Group(),()=>true);
        crowd.prototypes.push({});
        crowd.createView=(agent)=>{
            assert(new CityActorVisibility(camera,138).hiddenPerson(crowd.traffic.pose(agent)),'new pedestrian outside visible camera area');
            crowd.views.push({agent});
        };
        for(let i=0;i<40&&crowd.views.length<6;i++){
            const before=crowd.views.length;
            if(i===12)camera.lookAt(0,2,40);
            crowd.setPopulation(6,.1,camera,138);
            assert(crowd.views.length<=before+1);
            if(i<3)assert.equal(crowd.views.length,0);
        }
        assert.equal(crowd.views.length,6);
    });
});
