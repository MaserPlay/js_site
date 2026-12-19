"""Rebind Amara wrists, skirt and ankle cuffs, with ChatGPT assistance.

Run with Blender's Python: blender --background --python this.py -- INPUT.glb OUTPUT.glb
The rest pose, material/texture data, motion, and the other actors are unchanged.
"""
import json
import struct
import sys
from pathlib import Path
import numpy as np


def data(doc, binary, index):
    info = doc['accessors'][index]
    view = doc['bufferViews'][info['bufferView']]
    dtype = np.dtype({5121: 'u1', 5123: '<u2', 5125: '<u4', 5126: '<f4'}[info['componentType']])
    count = {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4}[info['type']]
    start = view.get('byteOffset', 0) + info.get('byteOffset', 0)
    return np.ndarray((info['count'], count), dtype=dtype, buffer=binary, offset=start,
                      strides=(view.get('byteStride', dtype.itemsize * count), dtype.itemsize)).copy()


def connected(points, indices):
    """Treat coincident UV seam vertices as connected."""
    roots = list(range(len(points)))
    def find(i):
        while roots[i] != i:
            roots[i] = roots[roots[i]]
            i = roots[i]
        return i
    def link(a, b):
        roots[find(a)] = find(b)
    vertices = {}
    for i, coords in enumerate(np.rint(points * 100000).astype(int)):
        link(i, vertices.setdefault(tuple(coords), i))
    for a, b, c in indices.reshape((-1, 3)):
        link(a, b)
        link(a, c)
    groups = {}
    for i in range(len(points)):
        groups.setdefault(find(i), []).append(i)
    return groups.values()


def smooth(low, high, value):
    t = min(1., max(0., (value - low) / (high - low)))
    return t * t * (3 - 2 * t)


def rebind(doc, binary):
    nodes = doc['nodes']
    amara = next(n for n in nodes if n.get('extras', {}).get('web_variant_id') ==
                 'city-people.amara.default.high')
    joints = [nodes[i]['name'] for i in doc['skins'][amara['skin']]['joints']]
    result = {}
    clearance = .018
    for part in doc['meshes'][amara['mesh']]['primitives']:
        material = doc['materials'][part['material']]['name']
        if material not in {'woman skin', 'woman female_elegantsuit01', 'woman shoes03'}:
            continue
        attributes = part['attributes']
        points, joint_ids, weights = [data(doc, binary, attributes[k]) for k in ('POSITION', 'JOINTS_0', 'WEIGHTS_0')]
        edited = 0
        for indices in connected(points, data(doc, binary, part['indices'])):
            low, high = points[indices].min(axis=0), points[indices].max(axis=0)
            is_hand = material == 'woman skin' and .66 < low[1] and high[1] < .973 and low[2] > .040 \
                and (low[0] > .124 or high[0] < -.124)
            is_skirt = material != 'woman skin' and len(indices) > 500 and .50 < low[1] < .60 and .96 < high[1] < 1.02
            is_jacket = material != 'woman skin' and len(indices) > 4500 and .80 < low[1] < .92 and high[1] > 1.39
            is_boot = material == 'woman shoes03'
            is_leg = material == 'woman skin' and not is_hand
            if not (is_hand or is_jacket or is_skirt or is_boot or is_leg):
                continue
            for i in indices:
                x, y, _ = points[i]
                side = 'L' if x < 0 else 'R'
                current = {}
                for joint_id, w in zip(joint_ids[i], weights[i]):
                    if w > 1e-6:
                        name = joints[joint_id]
                        current[name] = current.get(name, 0.) + float(w)
                if is_skirt:
                    # Leave the waist alone; a little lower-hem ease prevents knees poking through.
                    radial = np.asarray([x, 0., points[i, 2] - .015])
                    points[i] += radial * (clearance * (1 - smooth(.58, .77, y)) /
                                            max(.03, np.linalg.norm(radial)))
                    # Arm bones must not be able to pull up independent panels of the skirt.
                    moved = sum(current.pop(k) for k in list(current)
                                if k.startswith(('hand.', 'forearm.', 'upper_arm.')))
                    current['hips'] = current.get('hips', 0.) + moved
                    # The center seam must not switch abruptly between opposite thigh bones.
                    # Distribute its weights continuously and keep the waist on the pelvis.
                    thigh = .90 * (1 - smooth(.67, .985, y))
                    right = smooth(-.102, .102, x)
                    goal = {'hips': 1 - thigh, 'thigh.L': thigh * (1 - right), 'thigh.R': thigh * right}
                    factor = .97 * (1 - smooth(.035, .102, abs(x))) * (1 - smooth(.92, .99, y))
                    current = {k: (1 - factor) * w for k, w in current.items()}
                    for k, w in goal.items():
                        current[k] = current.get(k, 0.) + factor * w
                elif is_boot:
                    # Keep the shoe rigid and blend the sock through the ankle rather
                    # than letting neighboring polygons follow the shin abruptly.
                    if y > .32 or abs(x) < .035:
                        continue
                    ankle = 1 - smooth(.109, .228, y)
                    current = {'foot.' + side: ankle, 'shin.' + side: 1 - ankle}
                elif is_leg:
                    if y > .93 or y < .48 or abs(x) > .20 or current.get('thigh.' + side, 0.) < .36:
                        continue
                    moved = sum(current.pop(k) for k in list(current)
                                if k.startswith(('hand.', 'forearm.', 'upper_arm.')))
                    if moved < 1e-6:
                        continue
                    current['thigh.' + side] += moved
                else:
                    # Follow the same wrist blend on both sides of the visible sleeve seam.
                    factor = 1. if is_hand else smooth(.151, .185, abs(x)) * (1 - smooth(1.05, 1.26, y))
                    if factor < 1e-3:
                        continue
                    wrist = 1 - smooth(.821, .913, y)
                    upper = smooth(1.045, 1.175, y)
                    arm = {'hand.' + side: wrist, 'forearm.' + side: (1 - wrist) * (1 - upper),
                           'upper_arm.' + side: (1 - wrist) * upper}
                    current = {k: (1 - factor) * w for k, w in current.items()}
                    for k, w in arm.items():
                        current[k] = current.get(k, 0.) + factor * w
                top = sorted(((k, w) for k, w in current.items() if w > 1e-6),
                             key=lambda p: p[1], reverse=True)[:4]
                total = sum(w for _, w in top)
                joint_ids[i], weights[i] = 0, 0.
                for slot, (k, w) in enumerate(top):
                    joint_ids[i, slot], weights[i, slot] = joints.index(k), w / total
                edited += 1
        assert edited > 500, (material, edited)
        result[material] = edited
        fields = [('JOINTS_0', joint_ids.astype('u1'), 5121), ('WEIGHTS_0', weights.astype('<f4'), 5126)]
        if material == 'woman female_elegantsuit01':
            fields.append(('POSITION', points.astype('<f4'), 5126))
        for key, array, component in fields:
            payload = array.tobytes()
            binary.extend(b'\0' * (-len(binary) % 4))
            view = len(doc['bufferViews'])
            doc['bufferViews'].append({'buffer': 0, 'byteOffset': len(binary), 'byteLength': len(payload), 'target': 34962})
            binary.extend(payload)
            attributes[key] = len(doc['accessors'])
            doc['accessors'].append({'bufferView': view, 'componentType': component,
                                     'count': len(array), 'type': 'VEC3' if key == 'POSITION' else 'VEC4'})
            if key == 'POSITION':
                doc['accessors'][-1].update(min=array.min(axis=0).tolist(), max=array.max(axis=0).tolist())
    assert len(result) == 3, result
    return result


source, output = (Path(f) for f in sys.argv[sys.argv.index('--') + 1:sys.argv.index('--') + 3])
blob = source.read_bytes()
assert blob[:4] == b'glTF'
json_len, = struct.unpack_from('<I', blob, 12)
doc = json.loads(blob[20:20 + json_len])
binary = bytearray(blob[28 + json_len:])
print('AMARA_BINDING', rebind(doc, binary), flush=True)
binary.extend(b'\0' * (-len(binary) % 4))
doc['buffers'][0]['byteLength'] = len(binary)
raw = json.dumps(doc, separators=(',', ':'), ensure_ascii=False).encode()
raw += b' ' * (-len(raw) % 4)
with output.open('xb') as f:
    f.write(struct.pack('<4sIII4s', b'glTF', 2, 28 + len(raw) + len(binary), len(raw), b'JSON'))
    f.write(raw)
    f.write(struct.pack('<I4s', len(binary), b'BIN\0'))
    f.write(binary)
