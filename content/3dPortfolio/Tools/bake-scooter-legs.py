# Blender source for the knee morphs on the moving v15 riders (ChatGPT-assisted).
# Open City_Exposition_v15.blend in Blender, then run in background:
# blender --background City_Exposition_v15.blend --python content/3dPortfolio/Tools/bake-scooter-legs.py -- <Blender project root> <output folder>
# The project root contains work/city_v15_riders.py; this baker never saves the scene.
import bpy, sys, json
from pathlib import Path
import numpy as np
base,p=map(Path,sys.argv[sys.argv.index('--')+1:])
sys.path.insert(0,str(base/'work'))
text=(base/'work/city_v15_riders.py').read_text(encoding='utf-8')
text=text.replace("target_k=(side*.06,.05 if side>0 else .30,.74)","target_k=(side*.08,-.14 if side>0 else .075,.744)")
ns={'__name__':'scooter_trial'}
exec(compile(text,'rider_pose_trial.py','exec'),ns)

def xyz(vertices):
    pos=np.zeros(len(vertices)*3,dtype=np.float32)
    vertices.foreach_get('co',pos);return pos.reshape((-1,3))

scene=bpy.context.scene
for id,key in ((6,'daniel'),(7,'amara')):
 source=next(o for o in scene.objects if o.get('city_v11_person') and o.get('people_asset')==key)
 root=bpy.data.objects[f'RIDER v15 • scooter {id}']
 roles={o.name.rsplit(' • ',1)[-1]:o for o in root.children}
 original=roles['person']
 arm=original.copy();arm.data=ns['pose_mesh'](source,'scooter')[0]
 scene.collection.objects.link(arm);arm.hide_render=True
 old,new=map(lambda o:xyz(o.data.vertices),(original,arm))
 src=xyz(source.data.vertices);src=src*1.75/src[:,2].max()
 assert np.array_equal(old[src[:,2]<.13],new[src[:,2]<.13])
 meshdata={}
 for i,(a,b) in enumerate(zip(old,new)):
  if np.linalg.norm(a-b)<.00001:continue
  # The attribute export duplicates UV seams, so pair the unchanged source position and material.
  meshdata[str(i)]=[[float(a[0]),float(a[2]),float(-a[1])],[float(b[0]),float(b[2]),float(-b[1])]]
 (p/f'pose-legs-{id}.json').write_text(json.dumps(meshdata,separators=(',',':')))
 print(id, 'leg vertices changed',len(meshdata),'sole verts exactly preserved',int(np.count_nonzero(src[:,2]<.13)),flush=True)
print('SCOOTER_LEGS_BAKED')
