/** Mesh data ready for upload: interleaved position, normal and uv, 8 floats per vertex. */
export interface Model {
  vertices: Float32Array;
  indices: Uint16Array;
  center: [number, number, number];
  diagonal: number;
}

/**
 * Load a mesh in the compact format the helmet ships in: a header with the
 * vertex and index counts and the position and uv ranges, then quantized
 * positions (uint16), normals (int8, padded to 4) and uvs (uint16), then indices.
 */
export async function loadModel(url: string): Promise<Model> {
  const buffer = await (await fetch(url)).arrayBuffer();
  const header = new DataView(buffer, 0, 48);
  const vertexCount = header.getUint32(0, true);
  const indexCount = header.getUint32(4, true);
  const range = (offset: number, n: number) =>
    Array.from({ length: n }, (_, i) => header.getFloat32(offset + i * 4, true));
  const [lo, hi] = [range(8, 3), range(20, 3)];
  const [uvLo, uvHi] = [range(32, 2), range(40, 2)];

  let offset = 48;
  const positions = new Uint16Array(buffer, offset, vertexCount * 3);
  offset += vertexCount * 6;
  const normals = new Int8Array(buffer, offset, vertexCount * 4);
  offset += vertexCount * 4;
  const uvs = new Uint16Array(buffer, offset, vertexCount * 2);
  offset += vertexCount * 4;
  const indices = new Uint16Array(buffer, offset, indexCount);

  const vertices = new Float32Array(vertexCount * 8);
  for (let v = 0; v < vertexCount; v++) {
    const out = v * 8;
    for (let k = 0; k < 3; k++) {
      vertices[out + k] = lo[k] + (positions[v * 3 + k] / 65535) * (hi[k] - lo[k]);
      vertices[out + 3 + k] = normals[v * 4 + k] / 127;
    }
    for (let k = 0; k < 2; k++) {
      vertices[out + 6 + k] = uvLo[k] + (uvs[v * 2 + k] / 65535) * (uvHi[k] - uvLo[k]);
    }
  }

  return {
    vertices,
    indices,
    center: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2],
    diagonal: Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]),
  };
}
