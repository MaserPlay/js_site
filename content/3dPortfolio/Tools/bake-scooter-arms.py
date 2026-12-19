# Blender source for the wrist morphs on the moving v15 riders (ChatGPT-assisted).
# blender --background City_Exposition_v15.blend --python content/3dPortfolio/Tools/bake-scooter-arms.py -- <Blender project root> <output folder>
# This baker never saves the source scene.
import bpy, sys, json, math
from pathlib import Path
import numpy as np
from mathutils import Vector
base,p=map(Path,sys.argv[sys.argv.index('--')+1:])
sys.path.insert(0,str(base/'work'))
text=(base/'work/city_v15_riders.py').read_text(encoding='utf-8')
text=text.replace("if distance<=0:return Vector((x,y-distance,z+radius))",
"""if kind=='scooter':
        radius=.0185 if wrist_x<.23 else .0205
        palm=(1-smooth(.0,.055,max(0.,distance)))*.32
        radius+=thickness*(1.+palm)
        if distance<=0:
            back=-distance
            return Vector((x,y+back,z+radius+.50*back*smooth(0,.045,back)))
    if distance<=0:return Vector((x,y-distance,z+radius))""")
text=text.replace("elbow=(side*.25,-.25,1.49);wrist=(side*.25,-.385,1.34)","elbow=(side*.24,-.236,1.473);wrist=(side*.25,-.385,1.362)")
text=text.replace("old_wrist=(side*.245,-.065,.89)","old_wrist=(side*.245,-.065,.89) if source.get('people_asset')=='daniel' else (side*.208,-.111,.923)")
text=text.replace("smooth(.89,.94,p.z))","smooth(.855,.926,p.z) if kind=='scooter' else smooth(.89,.94,p.z))")
text=text.replace("    depths=hand_depths(mesh,hand_vertices,factor)", """
    from mathutils.kdtree import KDTree
    sleeve_tree=torso_tree=None
    clothing=set()
    if kind=='scooter':
        materials={i for i,slot in enumerate(source.material_slots) if 'suit' in slot.material.name}
        clothing={i for poly in mesh.polygons if poly.material_index in materials for i in poly.vertices}
        candidates={i for i in clothing if 1.28<mesh.vertices[i].co.z*factor<1.50 and abs(mesh.vertices[i].co.x*factor)>.12}
        sleeves=candidates&arm_vertices; torso_points=candidates-arm_vertices
        if sleeves and torso_points:
            sleeve_tree,torso_tree=KDTree(len(sleeves)),KDTree(len(torso_points))
            for i in sleeves:sleeve_tree.insert(mesh.vertices[i].co*factor,i)
            for i in torso_points:torso_tree.insert(mesh.vertices[i].co*factor,i)
            sleeve_tree.balance();torso_tree.balance()
    depths=hand_depths(mesh,hand_vertices,factor)""")
text=text.replace("        arm_weight=(1-smooth(1.34,1.46,p.z)) if vertex.index in arm_vertices else 0",
"""        proximity=1 if vertex.index in arm_vertices else 0
        if sleeve_tree and vertex.index in clothing and 1.28<p.z<1.50 and abs(p.x)>.12:
            arm_dist=sleeve_tree.find(p)[2]
            torso_dist=torso_tree.find(p)[2]
            weight=smooth(1.28,1.36,p.z)*smooth(.12,.17,abs(p.x))
            proximity=(1-weight)*proximity+weight*smooth(-.015,.015,torso_dist-arm_dist)
        arm_weight=proximity*(1-smooth(1.34,1.46,p.z))""")
ns={'__name__':'scooter_trial'}
exec(compile(text,'rider_pose_trial.py','exec'),ns)

def xyz(vertices):
    pos=np.zeros(len(vertices)*3,dtype=np.float32);vertices.foreach_get('co',pos);return pos.reshape((-1,3))

scene=bpy.context.scene
for id,key in ((6,'daniel'),(7,'amara')):
 source=next(o for o in scene.objects if o.get('city_v11_person') and o.get('people_asset')==key)
 root=bpy.data.objects[f'RIDER v15 • scooter {id}']
 roles={o.name.rsplit(' • ',1)[-1]:o for o in root.children}
 original=roles['person']
 arm=original.copy();arm.data=ns['pose_mesh'](source,'scooter')[0]
 scene.collection.objects.link(arm);arm.hide_render=True
 old,new=map(lambda o:xyz(o.data.vertices),(original,arm))
 fingers=np.array(arm.data.get('grip_hand_indices',[]),dtype=int)
 for side in (-1,1):
  p0=old[fingers];p1=new[fingers]
  def distances(pos):
   v=pos[np.abs(pos[:,0]-.25*side)<.061]
   r=np.linalg.norm(v[:,1:]-[-.44,1.3],axis=1)-.021
   return [int(np.sum(abs(r)<.0025)),int(np.sum(r<-.003)),float(abs(r).min())]
  print(id,side,'grip old/new [contact count, deeply inside count, minimum tolerance]',distances(p0),distances(p1),flush=True)
 meshdata={}
 for i,(a,b) in enumerate(zip(old,new)):
  if np.linalg.norm(a-b)<.00001:continue
  if min(a[2],b[2])<1.25:continue # preserve validated leg bake
  meshdata[str(i)]=[[float(a[0]),float(a[2]),float(-a[1])],[float(b[0]),float(b[2]),float(-b[1])]]
 (p/f'pose-arms-{id}.json').write_text(json.dumps(meshdata,separators=(',',':')))
print('SCOOTER_ARMS_BAKED')
