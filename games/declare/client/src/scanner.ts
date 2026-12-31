import {
  ADDRESS_CLAMP_TO_EDGE,
  type Application,
  ASPECT_MANUAL,
  BLEND_ADDITIVE,
  CULLFACE_NONE,
  Color,
  Entity,
  FILTER_LINEAR,
  Layer,
  Mesh,
  MeshInstance,
  PIXELFORMAT_RGBA8,
  PRIMITIVE_TRIANGLES,
  PROJECTION_ORTHOGRAPHIC,
  RenderTarget,
  SEMANTIC_COLOR,
  SEMANTIC_POSITION,
  SEMANTIC_TEXCOORD0,
  ShaderMaterial,
  Texture,
} from 'playcanvas';
import { MODELS, type Models } from './models.ts';
import type { Packed } from './sim.ts';

/**
 * The X-ray. A thing always lies the same side up, so what a ray from above meets in it was worked out beforehand
 * (scripts/sculpt/xray.py): laying the pictures over each other, adding up, gives what it meets in the whole case. The
 * screens turn those amounts into colours. Two draws for the picture, one for the screen.
 */

const { tile, columns, rows, order, screen, middle } = MODELS.xray;
/** More than this many "full" layers of a stuff all look alike: 8 bits have to hold the sum. */
const DEPTH = 3;
const MAX_THINGS = 12;
const PIXELS = { w: 816, h: 608 } as const;

const PICTURE_VS = `
attribute vec3 vertex_position;
attribute vec2 vertex_texCoord0;
attribute vec4 vertex_color;
uniform mat4 matrix_viewProjection;
uniform mat4 matrix_model;
varying vec2 vUv;
varying float vMarked;
void main(void) {
  vUv = vertex_texCoord0;
  vMarked = vertex_color.r;
  gl_Position = matrix_viewProjection * matrix_model * vec4(vertex_position, 1.0);
}`;
const PICTURE_FS = `
precision highp float;
varying vec2 vUv;
varying float vMarked;
uniform sampler2D uAmounts;
void main(void) {
  vec3 amount = texture2D(uAmounts, vUv).rgb;
  float any = clamp((amount.r + amount.g + amount.b) * 3.0, 0.0, 1.0);
  gl_FragColor = vec4(amount / ${DEPTH.toFixed(1)}, any * vMarked);
}`;

const SCREEN_VS = `
attribute vec3 vertex_position;
attribute vec2 vertex_texCoord0;
uniform mat4 matrix_viewProjection;
uniform mat4 matrix_model;
varying vec2 vUv;
void main(void) {
  vUv = vertex_texCoord0;
  gl_Position = matrix_viewProjection * matrix_model * vec4(vertex_position, 1.0);
}`;
const SCREEN_FS = `
precision highp float;
varying vec2 vUv;
uniform sampler2D uSeen;
uniform float uTime;
uniform float uWipe;
uniform float uColour;
uniform float uReveal;
float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main(void) {
  vec4 seen = texture2D(uSeen, vUv);
  vec3 a = seen.rgb * ${(DEPTH * 1.6).toFixed(2)};
  vec3 inks = exp(-(a.r * vec3(0.05, 0.62, 1.9) + a.g * vec3(1.9, 0.35, 1.25) + a.b * vec3(2.1, 1.15, 0.35)));
  float light = exp(-(a.r * 0.95 + a.g * 1.05 + a.b * 1.25));
  // The old machine: one phosphor, a bad tube.
  vec3 old = mix(vec3(0.03, 0.10, 0.07), vec3(0.80, 1.0, 0.86), light);
  old *= 0.90 + 0.10 * sin(vUv.y * 420.0 - uTime * 7.0);
  old += (grain(vUv + fract(uTime)) - 0.5) * 0.12;
  vec3 c = mix(old, inks * vec3(0.95, 0.985, 1.0), uColour);
  // Found out: everything else fades, it glows.
  float beat = 0.72 + 0.28 * sin(uTime * 7.0);
  vec3 found = vec3(1.0, 0.15, 0.10) * (0.78 + 0.22 * light);
  vec3 pale = mix(vec3(dot(c, vec3(0.3, 0.6, 0.1))), vec3(1.0), 0.62);
  c = mix(c, mix(pale, found, seen.a * beat), uReveal);
  // It is drawn from left to right, behind a bright line.
  vec3 empty = mix(vec3(0.05, 0.12, 0.09), vec3(0.80, 0.90, 0.95), uColour);
  float drawn = step(vUv.x, uWipe);
  c = mix(empty, c, drawn);
  c += vec3(0.15, 0.6, 0.95) * smoothstep(0.045, 0.0, abs(vUv.x - uWipe)) * step(uWipe, 0.995);
  c *= 0.975 + 0.025 * sin(vUv.y * 700.0);
  vec2 g = abs(vUv - 0.5) * 2.0;
  c *= 1.0 - 0.20 * pow(max(g.x, g.y), 7.0);
  gl_FragColor = vec4(c, 1.0);
}`;

export interface Scanner {
  /** Lay out a bag for the screens. */
  show(bag: readonly Packed[]): void;
  /** `wipe`: how much of the picture is drawn, 0…1; `reveal`: how much the forbidden thing stands out. */
  set(o: { colour: boolean; wipe: number; reveal: number; time: number }): void;
  /** A screen of this size showing it, upright, facing +z. */
  makeScreen(w: number, h: number): Entity;
}

/** Case units → 0…1 across and up the screen. */
export const onScreen = (x: number, y: number) => ({
  u: (x - middle[0]) / screen[0] + 0.5,
  v: (y - middle[1]) / screen[1] + 0.5,
});
export const offScreen = (u: number, v: number) => ({
  x: (u - 0.5) * screen[0] + middle[0],
  y: (v - 0.5) * screen[1] + middle[1],
});

export function makeScanner(app: Application, models: Models, parent: Entity): Scanner {
  const device = app.graphicsDevice;
  const layer = new Layer({ name: 'xray' });
  app.scene.layers.push(layer);

  const seen = new Texture(device, {
    name: 'seen',
    width: PIXELS.w,
    height: PIXELS.h,
    format: PIXELFORMAT_RGBA8,
    mipmaps: false,
    minFilter: FILTER_LINEAR,
    magFilter: FILTER_LINEAR,
    addressU: ADDRESS_CLAMP_TO_EDGE,
    addressV: ADDRESS_CLAMP_TO_EDGE,
  });
  const camera = new Entity('xray camera');
  camera.addComponent('camera', {
    projection: PROJECTION_ORTHOGRAPHIC,
    orthoHeight: screen[1] / 2,
    aspectRatio: screen[0] / screen[1],
    aspectRatioMode: ASPECT_MANUAL,
    nearClip: 0.1,
    farClip: 10,
    clearColor: new Color(0, 0, 0, 0),
    layers: [layer.id],
    priority: -1,
    renderTarget: new RenderTarget({ colorBuffer: seen, depth: false }),
  });
  camera.setLocalPosition(middle[0], middle[1], 5);
  parent.addChild(camera);

  const picture = (name: string, amounts: Texture) => {
    const m = new ShaderMaterial({
      uniqueName: 'declare-xray',
      vertexGLSL: PICTURE_VS,
      fragmentGLSL: PICTURE_FS,
      attributes: {
        vertex_position: SEMANTIC_POSITION,
        vertex_texCoord0: SEMANTIC_TEXCOORD0,
        vertex_color: SEMANTIC_COLOR,
      },
    });
    m.name = name;
    m.setParameter('uAmounts', amounts);
    m.blendType = BLEND_ADDITIVE;
    m.depthTest = false;
    m.depthWrite = false;
    m.cull = CULLFACE_NONE;
    m.update();
    return m;
  };
  const draw = (name: string, mesh: Mesh, material: ShaderMaterial) => {
    const mi = new MeshInstance(mesh, material);
    mi.cull = false;
    const e = new Entity(name);
    e.addComponent('render', {
      meshInstances: [mi],
      layers: [layer.id],
      castShadows: false,
      receiveShadows: false,
    });
    parent.addChild(e);
    return e;
  };
  draw('xray case', quad(app, screen[0], screen[1], true), picture('xray case', models.xrayCase)).setLocalPosition(
    middle[0],
    middle[1],
    0,
  );

  const position = new Float32Array(MAX_THINGS * 12);
  const uv = new Float32Array(MAX_THINGS * 8);
  const color = new Float32Array(MAX_THINGS * 16);
  const index = new Uint16Array(MAX_THINGS * 6);
  for (let i = 0; i < MAX_THINGS; i++)
    index.set(
      [0, 1, 2, 0, 2, 3].map((k) => i * 4 + k),
      i * 6,
    );
  const mesh = new Mesh(device);
  mesh.clear(true, false, MAX_THINGS * 4, MAX_THINGS * 6);
  const upload = (n: number) => {
    mesh.setPositions(position, 3, n * 4);
    mesh.setUvs(0, uv, 2, n * 4);
    mesh.setColors(color, 4, n * 4);
    mesh.setIndices(index, n * 6);
    mesh.update(PRIMITIVE_TRIANGLES, false);
  };
  // A mesh instance reads which streams the mesh has when it is made: fill them once first.
  upload(1);
  draw('xray things', mesh, picture('xray things', models.xray));

  const material = new ShaderMaterial({
    uniqueName: 'declare-screen',
    vertexGLSL: SCREEN_VS,
    fragmentGLSL: SCREEN_FS,
    attributes: { vertex_position: SEMANTIC_POSITION, vertex_texCoord0: SEMANTIC_TEXCOORD0 },
  });
  material.name = 'screen';
  material.setParameter('uSeen', seen);
  material.update();
  const set: Scanner['set'] = ({ colour, wipe, reveal, time }) => {
    material.setParameter('uTime', time);
    material.setParameter('uWipe', wipe);
    material.setParameter('uColour', colour ? 1 : 0);
    material.setParameter('uReveal', reveal);
  };
  set({ colour: true, wipe: 1, reveal: 0, time: 0 });

  return {
    show(bag) {
      const n = Math.min(bag.length, MAX_THINGS);
      for (let i = 0; i < n; i++) {
        const item = bag[i]!;
        const at = order.indexOf(item.name);
        const u = (at % columns) / columns;
        const v = Math.floor(at / columns) / rows;
        const c = (Math.cos(item.angle) * tile) / 2;
        const s = (Math.sin(item.angle) * tile) / 2;
        [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ].forEach(([a, b], k) => {
          position.set([item.x + a! * c - b! * s, item.y + a! * s + b! * c, 0], (i * 4 + k) * 3);
          // The picture's first row is at the top.
          uv.set([u + (a! * 0.5 + 0.5) / columns, v + (0.5 - b! * 0.5) / rows], (i * 4 + k) * 2);
          color.set([item.forbidden ? 1 : 0, 0, 0, 1], (i * 4 + k) * 4);
        });
      }
      upload(n);
    },
    set,
    makeScreen(w, h) {
      const entity = new Entity('screen');
      const mi = new MeshInstance(quad(app, w, h), material);
      entity.addComponent('render', { meshInstances: [mi], castShadows: false, receiveShadows: false });
      return entity;
    },
  };
}

/** An upright rectangle round the origin. `picture`: for a picture file, whose first row is at the top. */
function quad(app: Application, w: number, h: number, picture = false): Mesh {
  const mesh = new Mesh(app.graphicsDevice);
  mesh.setPositions([-w / 2, -h / 2, 0, w / 2, -h / 2, 0, w / 2, h / 2, 0, -w / 2, h / 2, 0]);
  mesh.setUvs(0, picture ? [0, 1, 1, 1, 1, 0, 0, 0] : [0, 0, 1, 0, 1, 1, 0, 1]);
  mesh.setNormals([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
  mesh.setColors(new Float32Array(16), 4);
  mesh.setIndices([0, 1, 2, 0, 2, 3]);
  mesh.update(PRIMITIVE_TRIANGLES);
  return mesh;
}
