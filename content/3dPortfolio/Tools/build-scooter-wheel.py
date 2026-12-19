# Blender authoring for v15 commuter scooter wheels (ChatGPT-assisted).
# Run: blender --background --factory-startup --python content/3dPortfolio/Tools/build-scooter-wheel.py -- <generated .mts path>
import bpy
import math
from pathlib import Path
import sys

SIDES = 24
# Profile: axial width along X, radius in the upright plane. Small rounded shoulders.
TIRE = [(-.019,.087),(-.019,.100),(-.016,.110),(-.010,.116),(-.005,.118),(.005,.118),(.010,.116),(.016,.110),(.019,.100),(.019,.087)]
RIM = [(-.020,.025),(-.020,.045),(-.018,.078),(-.0175,.090),(.0175,.090),(.018,.078),(.020,.045),(.020,.025),(.020,0)]
BEARING = [(-.025,0),(-.025,.023),(-.020,.027),(.020,.027),(.025,.023),(.025,0)]


def revolve(name, profile):
    # Blender coordinates: axle +X, Z up.
    vertices=[]; rings=[]; faces=[]; start=0
    for axle,radius in profile:
        if radius == 0:
            vertices.append((axle,0,0)); rings.append([start]); start += 1
        else:
            vertices.extend((axle, radius*math.cos(2*math.pi*i/SIDES),radius*math.sin(2*math.pi*i/SIDES)) for i in range(SIDES))
            rings.append(list(range(start,start+SIDES))); start += SIDES
    rings=list(reversed(rings))
    for a,b in zip(rings,rings[1:]+rings[:1]):
        if len(a)==len(b)==1: continue
        for i in range(SIDES):
            j=(i+1)%SIDES
            if len(a)==1: faces.append((a[0],b[j],b[i]))
            elif len(b)==1: faces.append((a[i],a[j],b[0]))
            else: faces.append((a[i],a[j],b[j],b[i]))
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata(vertices,[],faces); mesh.update()
    # Make the closed shell orientation explicit, even at the poles.
    import bmesh
    bm=bmesh.new(); bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces)); bm.to_mesh(mesh); bm.free()
    for poly in mesh.polygons: poly.use_smooth=True
    obj=bpy.data.objects.new(name,mesh); bpy.context.scene.collection.objects.link(obj)
    mesh.calc_loop_triangles()
    position=[round(x,6) for v in mesh.vertices for x in (v.co.x,v.co.z,-v.co.y)] # glTF +Y up, +Z forward
    index=[i for face in mesh.loop_triangles for i in face.vertices]
    def lines(items, chunk):
        return '\n'.join('        '+','.join(str(v) for v in items[i:i+chunk])+',' for i in range(0,len(items),chunk))
    return '    { position: [\n'+lines(position,24)+'\n    ], index: [\n'+lines(index,30)+'\n    ] },'


out=Path(sys.argv[sys.argv.index('--')+1])
text='// Blender-authored wheel geometry. Regenerate with content/3dPortfolio/Tools/build-scooter-wheel.py. ChatGPT-assisted.\nexport const scooterWheelParts = [\n'
text+='\n'.join(revolve(name,profile) for name,profile in (('Scooter tire',TIRE),('Scooter rim',RIM),('Scooter hub',BEARING)))
text+='\n];\n'
out.write_text(text,encoding='utf-8')
