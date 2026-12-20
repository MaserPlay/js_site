"""Split the audited v13 project GLBs without changing Blender or vertex data.
Usage: python content/3dPortfolio/Tools/pack-project-interiors.py
Mixed shell geometry is kept in the shell; only identified exhibits and fit-out are deferred.
"""
import argparse
import copy
import hashlib
import json
import re
import struct
from pathlib import Path

PACK = Path(__file__).resolve().parents[1] / 'Public/exports/actors-runtime-candidate-v13-native-vehicles'
INTERIOR = {
    'AppAi': r'chat exhibit|settings exhibit|comment|phone inset|placeholder line|small tablet',
    'ArcadeGames': r'launcher screenshot|comment|game display',
    'EscapeFromLava': r'comment|lava exhibit surface|lava screenshot|screenshot carved|screenshot stone sill',
    'FenesyyySupport': r'• (comments|furniture|guards|stairs|ВАШИ КОММЕНТАРИИ|ДОМ СООБЩЕСТВА)',
    'FinalContact': r'^CP • (interior|Продолжение следует)$',
    'GamesM2023': r'comment|old website|placeholder line|small tablet',
    'QuickVox': r'• (comments|ground|lounge|stairs|visitors)',
    'TelegramBot': r'bot profile|comment|placeholder line|small tablet|telegram conversation',
}
SHA = 'sha256'


def parse(path):
    raw = path.read_bytes()
    magic, version, length, size, kind = struct.unpack_from('<5I', raw)
    bin_at = 20 + size
    if (magic, version, length, kind) != (0x46546C67, 2, len(raw), 0x4E4F534A):
        raise ValueError(f'Unexpected GLB header: {path.name}')
    count, kind = struct.unpack_from('<2I', raw, bin_at)
    if kind != 0x004E4942 or count != len(raw) - bin_at - 8:
        raise ValueError(f'Unexpected BIN chunk: {path.name}')
    return json.loads(raw[20:bin_at]), raw[bin_at+8:], hashlib.sha256(raw).hexdigest()


def textures_of(material):
    # Core and KHR_materials_* use TextureInfo properties ending in Texture.
    def walk(obj):
        for key, value in obj.items():
            if isinstance(value, dict):
                if key.endswith('Texture') and 'index' in value:
                    yield value
                elif key != 'extras':
                    yield from walk(value)
    return list(walk(material))


def pack(doc, binary, keep, interior):
    doc = copy.deepcopy(doc)
    if (len(doc['buffers']) != 1 or len(doc['meshes']) != 1 or len(doc['scenes']) != 1
        or doc.get('skins') or doc.get('animations') or doc.get('extensions')
        or any(p.get('extensions') for p in doc['meshes'][0]['primitives'])
        or any(a.get('sparse') or a.get('extensions') for a in doc['accessors'])
        or any(v.get('extensions') for v in doc['bufferViews'])):
        raise ValueError('The split needs an audited uncompressed static single-root export')
    mesh = doc['meshes'][0]
    mesh['primitives'] = [mesh['primitives'][i] for i in keep]
    if not interior:
        # Keep the exported node tree and origin, but no interior-only marker metadata.
        root, = doc['scenes'][0]['nodes']
        if doc['nodes'][root].get('mesh') != 0:
            raise ValueError('Unexpected project root')
        doc['nodes'] = [{k: v for k, v in doc['nodes'][root].items() if k != 'children'}]
        doc['scenes'][0]['nodes'] = [0]
    return pack_resources(doc, binary)


def pack_resources(doc, binary):
    # The caller selects nodes and compacts mesh indices before remapping resources.
    if (len(doc['buffers']) != 1 or len(doc['scenes']) != 1 or doc.get('skins')
        or doc.get('animations') or doc.get('extensions')
        or any(p.get('extensions') for mesh in doc['meshes'] for p in mesh['primitives'])
        or any(a.get('sparse') or a.get('extensions') for a in doc['accessors'])
        or any(v.get('extensions') for v in doc['bufferViews'])):
        raise ValueError('Unsupported resources in project GLB')
    maps = {}
    for key in ('materials', 'accessors', 'textures', 'images', 'samplers', 'bufferViews'):
        maps[key] = {}
    def mark(key, index):
        mapping = maps[key]
        if index not in mapping:
            mapping[index] = len(mapping)
        return mapping[index]
    for prim in (prim for mesh in doc['meshes'] for prim in mesh['primitives']):
        if 'indices' in prim:
            prim['indices'] = mark('accessors', prim['indices'])
        for key, idx in prim['attributes'].items():
            prim['attributes'][key] = mark('accessors', idx)
        for target in prim.get('targets', []):
            for key, idx in target.items():
                target[key] = mark('accessors', idx)
        prim['material'] = mark('materials', prim['material'])
    for idx in maps['materials']:
        for info in textures_of(doc['materials'][idx]):
            info['index'] = mark('textures', info['index'])
    for idx in maps['textures']:
        tex = doc['textures'][idx]
        if 'sampler' in tex:
            tex['sampler'] = mark('samplers', tex['sampler'])
        for source in [tex, *tex.get('extensions', {}).values()]:
            if 'source' in source:
                source['source'] = mark('images', source['source'])
    for key in ['accessors', 'images']:
        for idx in maps[key]:
            entry = doc[key][idx]
            if 'uri' in entry or (key == 'images' and 'bufferView' not in entry):
                raise ValueError('Unexpected external resource')
            if 'bufferView' in entry: entry['bufferView'] = mark('bufferViews', entry['bufferView'])
    data = bytearray()
    for idx in maps['bufferViews']:
        view = doc['bufferViews'][idx]
        offset, size = view.get('byteOffset', 0), view['byteLength']
        if view['buffer'] != 0 or offset + size > len(binary):
            raise ValueError('Invalid buffer slice')
        view['byteOffset'] = len(data)
        data += binary[offset:offset+size]
        data += b'\0' * (-len(data) % 4)
    for key, mapping in maps.items():
        if mapping:
            doc[key] = [doc[key][idx] for idx in mapping]
        else:
            doc.pop(key, None)
    # The audited baseline already has its original extension declarations.
    if not maps['textures']:
        for key in ('extensionsUsed','extensionsRequired'):
            values = [v for v in doc.get(key, []) if v not in ('EXT_texture_webp','KHR_texture_transform')]
            if values:
                doc[key] = values
            else:
                doc.pop(key, None)
    doc['buffers'][0]['byteLength'] = len(data)
    header = json.dumps(doc, ensure_ascii=False, separators=(',', ':')).encode()
    header += b' ' * (-len(header) % 4)
    return (struct.pack('<5I', 0x46546C67, 2, 28+len(header)+len(data), len(header), 0x4E4F534A)
            + header + struct.pack('<2I', len(data), 0x004E4942) + data)


def split(model):
    source = PACK / model['url']
    doc, binary, sha = parse(source)
    if sha != model[SHA]:
        raise ValueError(f'Catalog hash mismatch for {source.name}')
    outside, inside = [], []
    for i, prim in enumerate(doc['meshes'][0]['primitives']):
        node = prim['extras']['sourceNode']
        if source.stem == 'FinalContact' and re.fullmatch(
                r'CP • (label |link_)(api|email|github)', node):
            # The live contact board behind the counter replaces these three exterior plaques.
            continue
        mat = doc['materials'][prim['material']]['name']
        defer = re.search(INTERIOR[source.stem], node, re.IGNORECASE)
        if source.stem == 'FenesyyySupport' and '• screens' in node and not mat.endswith('• icon'):
            # The navy primitive also contains the outdoor icon frame. Keep it.
            defer = not mat.endswith('• navy')
        if source.stem == 'EscapeFromLava' and node.endswith('static details'):
            defer = mat in ['red', 'hot']
        (inside if defer else outside).append(i)
    if not outside or not inside:
        raise ValueError(f'Split did not find both components of {source.name}')
    return sha, pack(doc,binary,outside,False), pack(doc,binary,inside,True)


LAVA_ID = 'building.avenue.03'
LAVA_SOURCE = '1fbe2470735f7b4f2657592308f77909b61cd9ae87c24c0458e0e1194cfe8171'
LAVA_REVISION = 'astra-r1'


def take_image(doc, binary, name):
    image, = [image for image in doc['images'] if image['name'] == name]
    view = doc['bufferViews'][image['bufferView']]
    start = view.get('byteOffset', 0)
    return binary[start:start+view['byteLength']]


def keep_lava_part(doc, inside):
    doc = copy.deepcopy(doc)
    root_index, = doc['scenes'][0]['nodes']
    root = doc['nodes'][root_index]
    primary = doc['meshes'][root['mesh']]
    hot = lambda p: doc['materials'][p['material']]['name'] == 'hot'
    assert sum(hot(p) for p in primary['primitives']) == 1
    primary['primitives'] = [p for p in primary['primitives'] if hot(p) == inside]
    keep = [root]
    if inside:
        for i in root['children']:
            node = doc['nodes'][i]
            extras = node.get('extras', {})
            if ('mesh' in node or 'web_id' in extras) and not node.get('children'):
                keep.append(node)
    root.pop('children', None)
    if len(keep) > 1:
        root['children'] = list(range(1, len(keep)))
    meshes = []
    for node in keep:
        if 'mesh' in node:
            meshes.append(doc['meshes'][node['mesh']])
            node['mesh'] = len(meshes) - 1
    doc['nodes'], doc['meshes'] = keep, meshes
    doc['scenes'][0]['nodes'] = [0]
    return doc


def pack_lava_revision(source, original, directory):
    doc, binary, sha = parse(source)
    if sha != LAVA_SOURCE:
        raise ValueError('Use the audited Escape from Lava export (03-04-r1)')
    base, base_binary, _ = parse(original)
    root = doc['nodes'][doc['scenes'][0]['nodes'][0]]
    assert root['extras']['web_id'] == LAVA_ID
    assert not any(key in root for key in ('translation','rotation','scale','matrix'))
    assert len(doc['meshes']) == 8

    # Keep the actual two screenshots from the previous release, without the
    # mock screenshot pagination or fictional reviews baked into the preview.
    data = bytearray(binary)
    for i, name in enumerate(('screenshot_0.webp.002', 'screenshot_1.webp.002'), 1):
        primitive, = [m for m in doc['meshes'] if m['name'] == f'frame_03_0{i}'][0]['primitives']
        material = doc['materials'][primitive['material']]
        texture = doc['textures'][material['pbrMetallicRoughness']['baseColorTexture']['index']]
        image_index = texture.pop('source')
        pic = take_image(base, base_binary, name)
        if pic[:4] != b'RIFF' or pic[8:16] != b'WEBPVP8X':
            raise ValueError('Expected extended WebP screenshots')
        width = 1 + int.from_bytes(pic[24:27], 'little')
        height = 1 + int.from_bytes(pic[27:30], 'little')
        node, = [n for n in doc['nodes'] if n['name'] == f'frame_03_0{i}']
        scale = node.setdefault('scale',[1, 1, 1])
        frame_aspect = node['extras']['width_m'] / node['extras']['height_m']
        scale[0] *= min(1, width / height / frame_aspect)
        scale[1] *= min(1, frame_aspect / (width / height))
        doc['images'][image_index] = {
            'name': f'actual_project_screenshot_{i}', 'mimeType': 'image/webp',
            'bufferView': len(doc['bufferViews']),
        }
        data += b'\0' * (-len(data) % 4)
        doc['bufferViews'].append({'buffer': 0, 'byteOffset': len(data), 'byteLength': len(pic)})
        data += pic
        texture['extensions'] = {'EXT_texture_webp': {'source': image_index}}
    for material in doc['materials']:
        if material['name'].startswith('Display_review_03_'):
            pbr = material['pbrMetallicRoughness']
            pbr.pop('baseColorTexture', None)
            pbr['baseColorFactor'] = [0.025, 0.016, 0.022, 1.0]
        if material['name'] == 'City v09 \x07 pedestrian stone':
            old, = [m for m in base['materials'] if m['name'] == material['name']]
            material.update({key: copy.deepcopy(old[key]) for key in ('extras',) if key in old})

    shell_doc, room_doc = keep_lava_part(doc, False), keep_lava_part(doc, True)
    room_doc['extensionsUsed'].append('EXT_texture_webp')
    room_doc['extensionsRequired'] = ['EXT_texture_webp']
    shell = pack_resources(shell_doc, data)
    room = pack_resources(room_doc, data)
    stem = f'EscapeFromLava.{LAVA_REVISION}'
    a, b = stem + '.shell.glb', stem + '.interior.glb'
    (directory/a).write_bytes(shell)
    (directory/b).write_bytes(room)
    print(f'{stem}: {len(shell):,} shell + {len(room):,} deferred bytes')
    return {'id': LAVA_REVISION, 'sourceSha256': sha, 'shell': a, 'interior': b}


APPROVED_SHARED_SHELL_ROOMS = {
    'building.avenue.01': (
        'AppAi',
        '6d7bf577dab27ce057cd40ebf7caacf0c25d94d60b84bfdc02496b82a0cba8d8',
        '593b74ad5e718548a61952e399a5cc40c9c94043353ccba54c2caae6029eee76',
    ),
    'building.avenue.02': (
        'ArcadeGames',
        'eeb670cb41fd8d1d9717b4c3e1048ec680549c9ec273ce736185a92b360dc826',
        '2a58743029659d48e46622b3dda064540f24ef024a93a7b9e4ea16238330948e',
    ),
    'building.avenue.05': (
        'GamesM2023',
        'd4f26033cb1d221622a531f171674eea98f3e4221f29bd4b589fce3ad9b40ad1',
        'c02ac72005667404378d6de3b068668ce5c53e5260c86d9c8437defcd99bda16',
    ),
    'building.avenue.07': (
        'TelegramBot',
        '5830a5b678ba1f902f0a16780cbd9ad5d26134306ca9767b230aaf5cccedae9f',
        '7a3f4f08e502fa86c958ee47ec154db246c66dba366ad876a16412713f1da192',
    ),
    'building.avenue.04': (
        'FenesyyySupport',
        'fddf9b1b6587c979ff8088ddaac7bbfc5d9dc1cf061979463e2353d6703fb3ef',
        'd7197dc40f0358eec6ff8e949659413cf5d8f41da1878c9afbadcfc1590e8fc3',
    ),
    'building.avenue.06': (
        'QuickVox',
        '9493c66eb3114efe8d3c6f520c845024702176578d160b2e850eee551f29a296',
        '998384a8efbcbe4711b4d04d1d1ff2c76840cf076ade1b5fc908ca4133f33805',
    ),
}


def existing_approved_room(model_id, stem, sha, old, directory):
    # A full baseline rebuild must not discard published local room revisions.
    # An updated baseline - or a partial/unrecognized revision - disables them.
    revision = old.get('revision')
    if not isinstance(revision, dict) or old.get(SHA) != sha:
        return None
    if model_id == LAVA_ID:
        prefix = stem + '.' + LAVA_REVISION
        expected = (LAVA_REVISION, LAVA_SOURCE, prefix+'.shell.glb', prefix+'.interior.glb')
    elif model_id in APPROVED_SHARED_SHELL_ROOMS:
        name, base, candidate = APPROVED_SHARED_SHELL_ROOMS[model_id]
        if (stem, sha) != (name, base):
            return None
        rev = 'astra-r1'
        shell = name+'.shell.glb'
        if stem == 'ArcadeGames' and revision.get('shell') == f'{stem}.{rev}.shell.glb':
            shell = revision['shell']
        expected = (rev, candidate, shell, name+'.'+rev+'.interior.glb')
    else:
        return None
    fields = ('id', 'sourceSha256', 'shell', 'interior')
    if tuple(revision.get(key) for key in fields) != expected:
        return None
    if not all((directory / filename).is_file() for filename in expected[-2:]):
        return None
    packed = dict(zip(fields, expected))
    detail = stem + '.detail.glb'
    if revision.get('detail') == detail and (directory/detail).is_file():
        packed['detail'] = detail
    return packed


def main():
    options = argparse.ArgumentParser(description=__doc__)
    options.add_argument('--lava-revision', type=Path, help='Audited Escape from Lava GLB from Blender')
    args = options.parse_args()
    directory = PACK / 'project-interiors-v1'
    manifest = directory/'manifest.json'
    previous = json.loads(manifest.read_text('utf-8')) if manifest.is_file() else {}
    models = json.loads((PACK/'building-catalog.json').read_text('utf-8'))['models']
    result = {}
    for model in models:
        stem = Path(model['url']).stem
        if not model['technical_name'] and stem != 'FinalContact':
            continue
        sha, shell, indoors = split(model)
        directory.mkdir(exist_ok=True)
        a,b = stem + '.shell.glb', stem + '.interior.glb'
        (directory/a).write_bytes(shell)
        (directory/b).write_bytes(indoors)
        result[model['id']] = row = {SHA:sha, 'shell':a, 'interior':b}
        old = previous.get('models', {}).get(model['id'], {})
        detail = stem + '.detail.glb'
        if old.get(SHA) == sha and old.get('detail') == detail and (directory/detail).is_file():
            row['detail'] = detail
        print(f'{stem}: {len(shell):,} shell + {len(indoors):,} deferred bytes')
        if model['id'] == LAVA_ID and args.lava_revision is not None:
            row['revision'] = pack_lava_revision(args.lava_revision, PACK/model['url'], directory)
        else:
            revision = existing_approved_room(model['id'], stem, sha, old, directory)
            if revision is not None:
                row['revision'] = revision
    kept = {}
    for model_id, row in result.items():
        sign = previous.get('facades', {}).get(model_id, {})
        shell = row.get('revision', {}).get('shell', row['shell'])
        name = shell.split('.')[0] + '.sign.glb'
        if (sign.get('shell') == shell and sign.get('file') == name and (directory/name).is_file()
                and hashlib.sha256((directory/shell).read_bytes()).hexdigest() == sign.get('shellSha256')):
            kept[model_id] = sign
    combined = {'version': 1, 'models': result}
    if kept:
        combined['facades'] = kept
    manifest.write_text(json.dumps(combined,indent=2)+'\n','utf-8')

if __name__ == '__main__':
    main()

