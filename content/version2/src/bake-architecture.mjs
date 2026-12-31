// The former bake expanded every triangle into three full attribute sets,
// transformed shared vertices repeatedly, cloned temporary geometries and then
// concatenated them. Keep the source indices and triangle order. Never weld by
// proximity: UV, normal, owner, twinkle and shoreline seams stay independent.
export function bakeArchitecture(THREE, objects, palette, bridgePlace, normalized) {
  const material = objects[0].material;
  const lawn = material === palette.ground, reveal = !!objects[0].userData.connective;
  let vertexCount = 0, elementCount = 0, indexed = false;
  const layout = new Map();
  const keep = name => name === 'position' || name === 'normal' ||
    (name === 'color' && material.vertexColors) ||
    (name === 'twinkle' && (material.userData.bridgeOf || material) === palette.firLights) ||
    (name === 'uv' && material.map) ||
    (material === palette.water && (name === 'basinDepth' || name === 'flowData' || name === 'lakeData')) ||
    (name === 'terrainPoint' && material === palette.rock) || (name === 'turfDepth' && lawn);

  for (const o of objects) {
    const g = o.geometry, attrs = g.attributes, n = attrs.position.count;
    // Other formats (imported assets) retain three's general conversion path.
    if (o.material !== material || !!o.userData.connective !== reveal ||
        Object.keys(g.morphAttributes).length || attrs.position.itemSize !== 3 ||
        (attrs.normal && attrs.normal.itemSize !== 3)) return null;
    for (const name in attrs) {
      if (!keep(name)) continue;
      const a = attrs[name], prior = layout.get(name);
      if (a.isInterleavedBufferAttribute || a.isInstancedBufferAttribute || a.isFloat16BufferAttribute ||
          a.count !== n || (prior && (prior.itemSize !== a.itemSize ||
          prior.normalized !== a.normalized || prior.array.constructor !== a.array.constructor))) return null;
      if (!prior) layout.set(name, a);
    }
    vertexCount += n;
    elementCount += g.index?.count ?? n;
    indexed ||= !!g.index;
  }
  if (!vertexCount) return null;
  if (lawn && !layout.has('turfDepth')) layout.set('turfDepth', new THREE.BufferAttribute(new Float32Array(0), 1));
  for (const o of objects) {
    for (const name of layout.keys()) if (!o.geometry.attributes[name] && name !== 'turfDepth') return null;
  }

  const combined = new THREE.BufferGeometry(), attributes = combined.attributes;
  const Index = vertexCount >= 65535 ? Uint32Array : Uint16Array;
  const indices = indexed ? new Index(elementCount) : null;
  if (indices) combined.setIndex(new THREE.BufferAttribute(indices, 1));
  for (const [name, a] of layout) {
    const data = new a.array.constructor(vertexCount * a.itemSize);
    combined.setAttribute(name, new THREE.BufferAttribute(data, a.itemSize, a.normalized));
  }
  const owners = new Uint8Array(vertexCount), reveals = reveal ? new Uint8Array(vertexCount) : null;
  const normalMatrix = new THREE.Matrix3(), sources = [];
  let vertex = 0, element = 0;
  for (const o of objects) {
    const g = o.geometry, count = g.attributes.position.count;
    // Offsets are in the original triangle stream, i.e. element numbers
    // when indexed. Source names and triangle-to-mesh attribution do not change.
    sources.push([o.name || o.parent?.name || g.type, element]);
    if (indices && g.index) {
      const src = g.index.array;
      for (let i = 0; i < src.length; i++) indices[element++] = vertex + src[i];
    } else if (indices) {
      for (let i = 0; i < count; i++) indices[element++] = vertex + i;
    } else element += count;
    for (const [name, a] of layout) {
      const from = g.attributes[name];
      if (!from) continue; // plain lawn: zero turf depth
      const to = attributes[name].array, base = vertex * a.itemSize;
      if ((name === 'position' || name === 'normal') && from.array instanceof Float32Array && !from.normalized) {
        const normal = name === 'normal';
        writeVectors(to, base, from.array, normal ? normalMatrix.getNormalMatrix(o.matrixWorld) : o.matrixWorld, normal);
        continue;
      }
      to.set(from.array, base);
      if (name === 'position' || name === 'normal') {
        const span = new THREE.BufferAttribute(to.subarray(base, base + from.array.length), 3, a.normalized);
        if (name === 'position') span.applyMatrix4(o.matrixWorld);
        else span.applyNormalMatrix(normalMatrix.getNormalMatrix(o.matrixWorld));
      }
    }
    if (reveals) {
      // Read back the rounded destination floats, never the unrounded world-space inputs.
      const p = attributes.position, raw = THREE.REVISION==='186' && p.itemSize===3 &&
        !p.normalized && p.array instanceof Float32Array && p.getX===THREE.BufferAttribute.prototype.getX &&
        p.getZ===THREE.BufferAttribute.prototype.getZ ? p.array : null;
      for (let i = vertex, j=vertex*3; i < vertex + count; i++,j+=3) {
        const place = bridgePlace(raw?raw[j]:p.getX(i), raw?raw[j+2]:p.getZ(i), o.userData.connective);
        owners[i] = place.owner;
        reveals[i] = place.reveal;
      }
    } else owners.fill(o.userData.owner || 0, vertex, vertex + count);
    vertex += count;
  }
  if (reveals) combined.setAttribute('gardenRevealPoint', new THREE.BufferAttribute(reveals, 1, normalized));
  combined.setAttribute('gardenOwner', new THREE.BufferAttribute(owners, 1, normalized));
  return { combined, sources };
}

// Fuse the copy with the ordinary Float32 transform. Use Three's exact
// operation order, including inverse length and the homogeneous divide.
// Keep the library path for any attribute requiring a format conversion.
function writeVectors(out, base, data, matrix, normal) {
  const e = matrix.elements;
  if (!normal) {
    for (let i = 0; i < data.length; i += 3) {
      const x = data[i], y = data[i + 1], z = data[i + 2];
      const w = 1 / (e[3] * x + e[7] * y + e[11] * z + e[15]);
      out[base++] = (e[0] * x + e[4] * y + e[8] * z + e[12]) * w;
      out[base++] = (e[1] * x + e[5] * y + e[9] * z + e[13]) * w;
      out[base++] = (e[2] * x + e[6] * y + e[10] * z + e[14]) * w;
    }
  } else {
    for (let i = 0; i < data.length; i += 3) {
      const a = data[i], b = data[i + 1], c = data[i + 2];
      const x = e[0] * a + e[3] * b + e[6] * c;
      const y = e[1] * a + e[4] * b + e[7] * c;
      const z = e[2] * a + e[5] * b + e[8] * c;
      const inverse = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
      out[base++] = x * inverse;
      out[base++] = y * inverse;
      out[base++] = z * inverse;
    }
  }
}

// Narrow path for generated, tightly packed Float32 triangles. Other geometry
// keeps the original implementation. No welding, remapping or normal smoothing.
export function gardenNormals(THREE, g) {
  const p = g.attributes.position, i = g.index;
  let n = g.attributes.normal;
  if (THREE.REVISION !== '186' || g.computeVertexNormals !== THREE.BufferGeometry.prototype.computeVertexNormals ||
      !p || p.itemSize !== 3 || p.normalized || !(p.array instanceof Float32Array) ||
      p.isInterleavedBufferAttribute || (i ? i.count : p.count) % 3 ||
      (i && (i.itemSize !== 1 || i.normalized || i.isInterleavedBufferAttribute ||
      !(i.array instanceof Uint16Array || i.array instanceof Uint32Array))) ||
      (n && (n.itemSize !== 3 || n.normalized || n.isInterleavedBufferAttribute ||
      !(n.array instanceof Float32Array) || n.array.buffer === p.array.buffer))) {
    g.computeVertexNormals();
    return;
  }
  if (!n || n.count !== p.count) {
    n = new THREE.BufferAttribute(new Float32Array(p.count * 3), 3);
    g.setAttribute('normal', n);
  } else if (i) n.array.fill(0);
  const src = p.array, out = n.array;
  if (i) {
    // A shared vertex is rounded back to Float32 after EACH face contribution.
    // Keep the exact accumulation order, including zero-area faces.
    const ids = i.array;
    for (let j = 0; j < ids.length; j += 3) {
      const a = ids[j] * 3, b = ids[j+1] * 3, c = ids[j+2] * 3;
      const ax = src[a] - src[b], ay = src[a+1] - src[b+1], az = src[a+2] - src[b+2];
      const cx = src[c] - src[b], cy = src[c+1] - src[b+1], cz = src[c+2] - src[b+2];
      const x = cy * az - cz * ay, y = cz * ax - cx * az, z = cx * ay - cy * ax;
      out[a] += x; out[a+1] += y; out[a+2] += z;
      if (b !== a) { out[b] += x; out[b+1] += y; out[b+2] += z; }
      if (c !== a && c !== b) { out[c] += x; out[c+1] += y; out[c+2] += z; }
    }
    for (let j = 0; j < out.length; j += 3) {
      const x = out[j], y = out[j+1], z = out[j+2];
      const inv = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
      out[j] = x * inv; out[j+1] = y * inv; out[j+2] = z * inv;
    }
  } else {
    // Flat triangles use three copies of one rounded face normal.
    for (let a = 0; a < src.length; a += 9) {
      const ax = src[a] - src[a+3], ay = src[a+1] - src[a+4], az = src[a+2] - src[a+5];
      const cx = src[a+6] - src[a+3], cy = src[a+7] - src[a+4], cz = src[a+8] - src[a+5];
      const x = Math.fround(cy * az - cz * ay), y = Math.fround(cz * ax - cx * az), z = Math.fround(cx * ay - cy * ax);
      const inv = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
      out[a] = out[a+3] = out[a+6] = x * inv;
      out[a+1] = out[a+4] = out[a+7] = y * inv;
      out[a+2] = out[a+5] = out[a+8] = z * inv;
    }
  }
  n.needsUpdate = true;
}
