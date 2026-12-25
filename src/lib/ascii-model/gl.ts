import type { Model } from './model';
import type { Mat4, Vec3 } from './math';
import { normalize } from './math';

// Lighting constants from dcat's renderer.rs
const HEMISPHERE_SKY: Vec3 = [0.5, 0.5, 0.52];
const HEMISPHERE_GROUND: Vec3 = [0.18, 0.16, 0.14];
const FILL_LIGHT_INTENSITY = 0.18;
const RIM_LIGHT_INTENSITY = 0.22;

const VERTEX_SHADER = `#version 300 es
layout(location = 0) in vec3 position;
layout(location = 1) in vec3 normal;
layout(location = 2) in vec2 uv;
uniform mat4 viewProjection;
uniform mat4 model;
out vec3 worldPosition;
out vec3 worldNormal;
out vec2 vUv;
void main() {
  vec4 world = model * vec4(position, 1.0);
  worldPosition = world.xyz;
  // The model matrix is a rotation, uniform scale and translation
  worldNormal = mat3(model) * normal;
  vUv = uv;
  gl_Position = viewProjection * world;
}`;

// dcat's shader.wgsl lighting, without normal maps or specular
const FRAGMENT_SHADER = `#version 300 es
precision highp float;
in vec3 worldPosition;
in vec3 worldNormal;
in vec2 vUv;
uniform sampler2D baseColor;
uniform sampler2D emissive;
uniform float shade;
uniform vec3 cameraPosition;
uniform vec3 lightDirection;
uniform vec4 fillLight;
uniform vec4 rimLight;
uniform vec3 skyColor;
uniform vec3 groundColor;
out vec4 outColor;

void main() {
  vec3 n = normalize(worldNormal);
  vec3 view = normalize(cameraPosition - worldPosition);
  vec3 diffuse = texture(baseColor, vUv).rgb * shade;

  vec3 light = normalize(lightDirection);
  float key = max(dot(n, light), 0.0);
  vec3 ambient = mix(groundColor, skyColor, dot(n, vec3(0.0, 1.0, 0.0)) * 0.5 + 0.5);
  float fill = max(dot(n, normalize(fillLight.xyz)), 0.0) * fillLight.w;
  float rimEdge = 1.0 - max(dot(n, view), 0.0);
  float rim = pow(rimEdge, 3.0) * max(dot(n, normalize(rimLight.xyz)), 0.0) * rimLight.w;

  vec3 color = diffuse * (key + fill + ambient) + vec3(rim) + texture(emissive, vUv).rgb;
  // Tone mapping and gamma, as in dcat
  vec3 mapped = pow(vec3(1.0) - exp(-max(color, vec3(0.0))), vec3(1.0 / 2.2));
  outColor = vec4(mapped, 1.0);
}`;

export interface FrameParams {
  viewProjection: Mat4;
  cameraPosition: Vec3;
  lightDirection: Vec3;
  /** What to draw: an index into the renderer's meshes, where, and how light (default 1) */
  draws: { mesh: number; model: Mat4; shade?: number }[];
}

interface Mesh {
  vertexArray: WebGLVertexArrayObject;
  indexCount: number;
}

/** Renders meshes off screen and reads each frame back for encoding. */
export class Renderer {
  private canvas = document.createElement('canvas');
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private uniforms: Record<string, WebGLUniformLocation | null> = {};
  private meshes: Mesh[] = [];
  private pixels = new Uint8Array(0);

  /** Without textures the meshes are plain white and don't glow. */
  static create(
    models: Model[],
    baseColor: HTMLImageElement | null = null,
    emissive: HTMLImageElement | null = null,
  ): Renderer | null {
    const renderer = new Renderer();
    return renderer.init(models, baseColor, emissive) ? renderer : null;
  }

  private constructor() {
    this.gl = this.canvas.getContext('webgl2', { antialias: false, premultipliedAlpha: false })!;
    this.program = null!;
  }

  private init(models: Model[], baseColor: HTMLImageElement | null, emissive: HTMLImageElement | null): boolean {
    const { gl } = this;
    if (!gl) return false;
    this.program = link(gl, VERTEX_SHADER, FRAGMENT_SHADER);
    for (const name of [
      'viewProjection', 'model', 'cameraPosition', 'lightDirection',
      'fillLight', 'rimLight', 'skyColor', 'groundColor', 'baseColor', 'emissive', 'shade',
    ]) {
      this.uniforms[name] = gl.getUniformLocation(this.program, name);
    }

    for (const model of models) {
      const vertexArray = gl.createVertexArray()!;
      gl.bindVertexArray(vertexArray);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, model.vertices, gl.STATIC_DRAW);
      const stride = 8 * 4;
      for (const [location, size, offset] of [[0, 3, 0], [1, 3, 12], [2, 2, 24]]) {
        gl.enableVertexAttribArray(location);
        gl.vertexAttribPointer(location, size, gl.FLOAT, false, stride, offset);
      }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, model.indices, gl.STATIC_DRAW);
      this.meshes.push({ vertexArray, indexCount: model.indices.length });
    }

    // Without an image, one pixel of a flat colour: white to light, black to not glow
    const flat = [[255, 255, 255, 255], [0, 0, 0, 255]];
    for (const [unit, image] of [baseColor, emissive].entries()) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      if (image) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      } else {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(flat[unit]));
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      }
    }

    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.clearColor(0, 0, 0, 0);
    return true;
  }

  /** Draw a frame and return its RGBA pixels, bottom row first. */
  render(width: number, height: number, frame: FrameParams): Uint8Array {
    const { gl, uniforms: u } = this;
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.program);

    // Fill and rim lights follow the key light, so lighting stays balanced as the camera moves
    const light = normalize(frame.lightDirection);
    const fill = normalize([-light[0], -light[1] - 0.2, -light[2]]);
    gl.uniformMatrix4fv(u.viewProjection, false, frame.viewProjection);
    gl.uniform3fv(u.cameraPosition, frame.cameraPosition);
    gl.uniform3fv(u.lightDirection, light);
    gl.uniform4f(u.fillLight, fill[0], fill[1], fill[2], FILL_LIGHT_INTENSITY);
    gl.uniform4f(u.rimLight, -light[0], -light[1], -light[2], RIM_LIGHT_INTENSITY);
    gl.uniform3fv(u.skyColor, HEMISPHERE_SKY);
    gl.uniform3fv(u.groundColor, HEMISPHERE_GROUND);
    gl.uniform1i(u.baseColor, 0);
    gl.uniform1i(u.emissive, 1);
    for (const { mesh, model, shade = 1 } of frame.draws) {
      const { vertexArray, indexCount } = this.meshes[mesh];
      gl.bindVertexArray(vertexArray);
      gl.uniformMatrix4fv(u.model, false, model);
      gl.uniform1f(u.shade, shade);
      gl.drawElements(gl.TRIANGLES, indexCount, gl.UNSIGNED_SHORT, 0);
    }

    const size = width * height * 4;
    if (this.pixels.length !== size) this.pixels = new Uint8Array(size);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, this.pixels);
    return this.pixels;
  }
}

function link(gl: WebGL2RenderingContext, vertexSource: string, fragmentSource: string): WebGLProgram {
  const program = gl.createProgram()!;
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertexSource],
    [gl.FRAGMENT_SHADER, fragmentSource],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(shader) ?? 'shader failed to compile');
    }
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) ?? 'program failed to link');
  }
  return program;
}
