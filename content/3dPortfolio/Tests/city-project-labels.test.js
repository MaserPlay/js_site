const assert = require('node:assert/strict');

describe('City project labels', () => {
    let projectLabelsEnabled, ProjectBuilding, T;
    before(async () => {
        T=await import('three');
        ({ProjectBuilding}=await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/buildings.mjs'));
        ({ projectLabelsEnabled } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-project-label-preview.mjs'));
    });
    it('shows labels by default, remembers a disabled preference, and permits explicit preview comparisons', () => {
        assert.equal(projectLabelsEnabled(null, null), true);
        assert.equal(projectLabelsEnabled('false', null), false);
        assert.equal(projectLabelsEnabled('true', null), true);
        assert.equal(projectLabelsEnabled('false', '1'), true);
        assert.equal(projectLabelsEnabled('true', '0'), false);
    });

    it('does not label an unloaded shell, follows the actual roof through emergence and fades above the rim', async () => {
        const model=new T.Group();
        const collision=new T.Box3(new T.Vector3(-2,0,-2),new T.Vector3(2,10,2));
        const placement={position:[3,2,5],quaternion:[0,0,0,1],scale:[2,2,2]};
        const facade=new T.Group();
        const mesh=new T.Mesh(new T.BoxGeometry(4,6,3));
        mesh.position.y=3; facade.add(mesh);
        const project=new ProjectBuilding({id:'label-test',technical_name:'LabelTest'},model,()=>{},
            undefined,undefined,undefined,collision,async()=>({scene:facade}));
        const anchor=new T.Vector3();
        project.showProjectAt(placement);
        const collisionAtHome=project.boudingBox.clone();
        assert.equal(project.readLabelPose(anchor),0,'a collision placeholder must not show a label');
        let settle;
        project.onExteriorMount(()=>new Promise(resolve=>{project.setEmergenceOffset(-16,2);settle=resolve;}));
        const ready=project.ensureExterior();
        await new Promise(resolve=>setImmediate(resolve));
        assert.equal(project.readLabelPose(anchor),0,'the roof is still under the lift rim');
        assert.ok(project.boudingBox.equals(collisionAtHome),'label animation must not move collision');
        project.setEmergenceOffset(-11.8);
        const first=project.readLabelPose(anchor);
        assert.ok(first>0&&first<.1);
        assert.ok(Math.abs(anchor.y-(14-11.8+.65))<1e-6,'anchor uses visual roof, not proxy roof at 22');
        project.setEmergenceOffset(-10);
        const second=project.readLabelPose(anchor);
        assert.ok(second>first&&second<1);
        assert.ok(Math.abs(anchor.y-4.65)<1e-6);
        assert.equal(project.readLabelPose(anchor,true),1,'reduced motion skips opacity animation');
        project.setEmergenceOffset(0); settle(); await ready;
        assert.equal(project.readLabelPose(anchor),1);
        assert.deepEqual(anchor.toArray(),[3,14.65,5]);
        assert.ok(project.boudingBox.equals(collisionAtHome));

        project.setParcelInMotion(true);
        project.setParcelMotionPosition(3,-8,5,2);
        const sinking=project.readLabelPose(anchor);
        assert.ok(sinking>0&&sinking<1);
        project.setParcelMotionPosition(3,-20,5,2);
        assert.equal(project.readLabelPose(anchor),0);
        project.showProjectAt({...placement,position:[21,4,-12]},-16);
        assert.equal(project.readLabelPose(anchor),0,'the hidden jump to the new lot has no label');
        project.setParcelMotionPosition(21,-6,-12,4);
        assert.ok(project.readLabelPose(anchor)>0&&project.readLabelPose(anchor)<1);
        assert.deepEqual([anchor.x,anchor.z],[21,-12]);
        project.setParcelMotionPosition(21,4,-12,4);
        project.setParcelInMotion(false);
        assert.equal(project.readLabelPose(anchor),1);
        assert.deepEqual(anchor.toArray(),[21,16.65,-12]);
        project.hideProject();
        assert.equal(project.readLabelPose(anchor),0);
    });

    it('never displays a label for a failed deferred exterior',async()=>{
        const bounds=new T.Box3(new T.Vector3(-1,0,-1),new T.Vector3(1,4,1));
        const project=new ProjectBuilding({id:'bad',technical_name:'Bad'},new T.Group(),()=>{},
            undefined,undefined,undefined,bounds,async()=>{throw Error('offline')});
        project.showProjectAt({position:[0,0,0],quaternion:[0,0,0,1],scale:[1,1,1]});
        await assert.rejects(project.ensureExterior(),/offline/);
        assert.equal(project.readLabelPose(new T.Vector3()),0);
    });
});
