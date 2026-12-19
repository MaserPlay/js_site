"""Pack reviewed two-story gallery rooms without changing their audited exterior GLBs."""
import argparse
import copy
import hashlib
import json
from pathlib import Path
import runpy

glb = runpy.run_path(str(Path(__file__).with_name('pack-project-interiors.py')))
PACK = glb['PACK']
parse = glb['parse']
pack_resources = glb['pack_resources']
textures_of = glb['textures_of']
take_image = glb['take_image']
REVISION = 'astra-r1'
PROJECTS = (
    ('FenesyyySupport', '04', 'fddf9b1b6587c979ff8088ddaac7bbfc5d9dc1cf061979463e2353d6703fb3ef',
     'd7197dc40f0358eec6ff8e949659413cf5d8f41da1878c9afbadcfc1590e8fc3'),
    ('QuickVox', '06', '9493c66eb3114efe8d3c6f520c845024702176578d160b2e850eee551f29a296',
     '998384a8efbcbe4711b4d04d1d1ff2c76840cf076ade1b5fc908ca4133f33805'),
)
SUPPORT_THIRD_SCREEN = '1b6ab7764b903547e7a8f7c0fd9985efc9eb239dc7f0e06a8564caa058655ab5'


def seal_view(doc, data, chunk, entry=None):
    original = copy.deepcopy(entry) if entry else {}
    data.extend(b'\0' * (-len(data) % 4))
    original.update(buffer=0, byteLength=len(chunk), byteOffset=len(data))
    data.extend(chunk)
    doc['bufferViews'].append(original)
    return len(doc['bufferViews']) - 1


def webp_size(pic):
    if pic[:4] != b'RIFF' or pic[8:12] != b'WEBP':
        raise ValueError('Expected an audited WebP screenshot')
    if pic[12:16] == b'VP8X':
        return [1+int.from_bytes(pic[i:i+3], 'little') for i in [24,27]]
    if pic[12:16] == b'VP8 ' and pic[23:26] == b'\x9d\x01\x2a':
        return [16383 & int.from_bytes(pic[i:i+2], 'little') for i in [26,28]]
    if pic[12:16] == b'VP8L' and pic[20] == 47:
        bits = int.from_bytes(pic[21:25], 'little')
        return [1+(bits & 16383),1+((bits >> 14) & 16383)]
    raise ValueError('Unsupported WebP image header')


class AddResources:
    """Copy only resources used by the added panels/signs, keeping original room data."""
    def __init__(self, base, data, candidate, candidate_data):
        self.base, self.data, self.candidate, self.source = base, data, candidate, candidate_data
        self.maps = {key: {} for key in ('textures','samplers','images','bufferViews','accessors')}

    def remap(self, key, src):
        cache = self.maps[key]
        if src in cache:
            return cache[src]
        val = copy.deepcopy(self.candidate[key][src])
        if key == 'bufferViews':
            start = val.get('byteOffset', 0)
            dst = seal_view(self.base, self.data, self.source[start:start+val['byteLength']], val)
        else:
            if key in ('accessors','images') and 'bufferView' in val:
                val['bufferView'] = self.remap('bufferViews',val['bufferView'])
            if key == 'textures':
                if 'sampler' in val:
                    val['sampler'] = self.remap('samplers',val['sampler'])
                for entry in [val,*val.get('extensions',{}).values()]:
                    if 'source' in entry:
                        entry['source'] = self.remap('images',entry['source'])
            self.base.setdefault(key,[]).append(val)
            dst = len(self.base[key])-1
        cache[src] = dst
        return dst

    def append(self, node, gallery_texture=None, media_index=None):
        out = copy.deepcopy(node)
        extras = out.setdefault('extras',{})
        for key in list(extras):
            if key.endswith('_demo'):
                del extras[key]
        if 'mesh' in out:
            mesh = copy.deepcopy(self.candidate['meshes'][out['mesh']])
            for p in mesh['primitives']:
                p['attributes'] = {k:self.remap('accessors',a) for k,a in p['attributes'].items()}
                if 'indices' in p:
                    p['indices'] = self.remap('accessors',p['indices'])
                material = copy.deepcopy(self.candidate['materials'][p['material']])
                pbr = material['pbrMetallicRoughness']
                if gallery_texture is not None:
                    pbr['baseColorTexture']={'index':gallery_texture}
                    extras['gallery_page']=media_index
                elif extras.get('web_role')=='review-surface':
                    pbr.pop('baseColorTexture',None)
                    pbr['baseColorFactor']=[.014,.028,.045,1]
                else:
                    for infotex in textures_of(material):
                        infotex['index']=self.remap('textures',infotex['index'])
                self.base['materials'].append(material)
                p['material']=len(self.base['materials'])-1
            self.base['meshes'].append(mesh)
            out['mesh']=len(self.base['meshes'])-1
        self.base['nodes'].append(out)
        return len(self.base['nodes'])-1


def room_part(name, number, original_room, source, third=None, *, screens_config=None):
    """Reuse the baseline room and attach independent panels from a reviewed candidate."""
    base, binary, _ = parse(original_room)
    model, source_data, _ = parse(source)
    rr, = base['scenes'][0]['nodes']
    cr, = model['scenes'][0]['nodes']
    room_root = base['nodes'][rr]
    candidate_root = model['nodes'][cr]
    assert room_root['extras']['web_id'] == candidate_root['extras']['web_id'] == 'building.avenue.'+number
    assert not any(key in candidate_root or key in room_root for key in ('translation','rotation','scale','matrix'))
    room_root['extras']['interior_revision']=REVISION

    def prior_image(n):
        endings = [image['name'] for image in base['images'] if image['name'].split('.')[0]==f'screenshot_{n}']
        image, = endings
        return take_image(base,binary,image)
    if screens_config:
        files, page_order, removed_labels, counts = screens_config
        images = [take_image(base,binary,file) for file in files]
    else:
        images = [prior_image(0),prior_image(1),third if number=='04' else prior_image(2)]
        counts = (3,3) if name=='FenesyyySupport' else (6,3)
        page_order = [i%len(images) for i in range(counts[0])]
    data=bytearray(binary)
    image_textures=[]
    for i, pic in enumerate(images):
        img=len(base['images'])
        v=seal_view(base,data,pic)
        base['images'].append({'bufferView':v,'mimeType':'image/webp','name':f'actual_project_screenshot_{i+1}'})
        image_textures.append(len(base['textures']))
        base['textures'].append({'extensions':{'EXT_texture_webp':{'source':img}}})

    def old_plate(pr):
        mat=base['materials'][pr['material']]['name'].split(' \u2022 ')[-1]
        node=pr['extras']['sourceNode'].split(' \u2022 ')[-1]
        if screens_config:
            return node in removed_labels
        if number=='04':
            return (node=='screens' and mat in ('portrait','wide')) or node.startswith('\u0412\u0410\u0428\u0418 \u041a\u041e\u041c\u041c\u0415\u041d\u0422\u0410\u0420\u0418\u0418')
        return (node=='ground' and mat in ('chat','settings','media')) or (
            node=='comments' and mat in ('cyan','placeholder'))

    mesh=base['meshes'][room_root['mesh']]
    mesh['primitives']=[p for p in mesh['primitives'] if not old_plate(p)]
    resource=AddResources(base,data,model,source_data)
    screens=reviews=0
    for i in candidate_root['children']:
        node=copy.deepcopy(model['nodes'][i])
        role=node.get('extras',{}).get('web_role')
        label=node['name']
        if label.startswith(f'walk.{number}.') or label.startswith('FS_'):
            room_root['children'].append(resource.append(node))
        elif role in ('media-surface','review-surface'):
            tex=None
            idx=None
            if role=='media-surface':
                idx=page_order[screens]
                tex=image_textures[idx]
                screens+=1
                w,h=webp_size(images[idx])
                meta=node['extras']
                fit=meta['width_m']/meta['height_m']
                scale=node.setdefault('scale',[1,1,1])
                a=model['accessors'][model['meshes'][node['mesh']]['primitives'][0]['attributes']['POSITION']]
                horizontal=max((0,2),key=lambda j:a['max'][j]-a['min'][j])
                scale[horizontal]*=min(1,w/h/fit)
                scale[1]*=min(1,fit/(w/h))
            else:
                reviews+=1
            room_root['children'].append(resource.append(node,tex,idx))
    assert (screens,reviews)==counts
    base['extensionsUsed']=list(dict.fromkeys([*base.get('extensionsUsed',[]),'KHR_materials_unlit','EXT_texture_webp']))
    return pack_resources(base,data)


def main():
    conf=argparse.ArgumentParser(description=__doc__)
    conf.add_argument('--support',required=True,type=Path,help='Audited FenesyyySupport.glb candidate')
    conf.add_argument('--support-screen-3',required=True,type=Path,help='FenesyyySupport3.webp from the source audit')
    conf.add_argument('--quickvox',required=True,type=Path,help='Audited QuickVox.glb candidate')
    args=conf.parse_args()
    third=args.support_screen_3.read_bytes()
    if hashlib.sha256(third).hexdigest()!=SUPPORT_THIRD_SCREEN:
        raise ValueError('Unexpected public FenesyyySupport screenshot')

    directory=PACK/'project-interiors-v1'
    catalog=json.loads((PACK/'building-catalog.json').read_text('utf-8'))
    manifest=json.loads((directory/'manifest.json').read_text('utf-8'))
    additions={}
    for (name,number,expected_original,expected_candidate),source in zip(PROJECTS,(args.support,args.quickvox)):
        row=next(x for x in catalog['models'] if x['id']=='building.avenue.'+number)
        model_id = row['id']
        assert row['sha256']==expected_original
        assert parse(source)[2]==expected_candidate
        base=manifest['models'][model_id]
        assert base['sha256']==expected_original
        target=f'{name}.{REVISION}.interior.glb'
        room=room_part(name,number,directory/base['interior'],source,third)
        (directory/target).write_bytes(room)
        additions[model_id]={'id':REVISION,'sourceSha256':expected_candidate,
                             'shell':base['shell'],'interior':target}
        print(f'{name}: unchanged {base["shell"]}; {len(room):,} bytes deferred')
    # Printed for the calling integration step; do not overwrite concurrent revisions.
    print(json.dumps(additions,indent=2))


if __name__=='__main__':
    main()

