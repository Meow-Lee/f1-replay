import { EYE, MATERIALS, MIDDLE, PARTS, meshOf, scaleFor } from './car3d.ts';
import type { Car, Material, PartId, View } from './car3d.ts';

export interface Paint {
  view: View; width: number; height: number; dpr: number;
  /** 팀 색과 뗀 타이어의 색 */
  color: string; tyre: string | null;
  /** 이상이 있는 부위와 색 */
  marks: { part: PartId; color: string }[];
  blueprint: boolean;
}
type RGB = [number, number, number];
/** 재질의 색과 번쩍임 정도 */
export const LOOK: Record<Material, [color: string, gloss: number]> = {
  paint: ['#888888', 0.75], carbon: ['#1d1f22', 0.35], tyre: ['#17181a', 0.08], band: ['#8a8a8a', 0.08], rim: ['#6d7177', 0.6], hub: ['#26282c', 0.4],
  metal: ['#8b9097', 0.7], dark: ['#060708', 0], helmet: ['#e9e9e6', 0.8], visor: ['#101418', 1], light: ['#c4242b', 0.4],
};
const rgb = (hex: string): RGB => { const v = parseInt(hex.replace('#', '').slice(0, 6), 16) || 0; return [(v >> 16) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255]; };
const linear = (hex: string): RGB => rgb(hex).map(c => c ** 2.2) as RGB;

const TURN = `
uniform vec2 yaw, pitch; uniform vec2 zoom;
vec3 turn(vec3 p) { float b = p.x * yaw.y + p.y * yaw.x; return vec3(p.y * yaw.y - p.x * yaw.x, b * pitch.x + p.z * pitch.y, p.z * pitch.x - b * pitch.y); }
vec4 place(vec3 q) { const float E = ${EYE.toFixed(1)}, N = E - 4.0, F = E + 4.0; float w = E - q.y; return vec4(q.x * zoom.x, q.z * zoom.y, (w * (F + N) - 2.0 * F * N) / (F - N), w); }
vec3 seat(vec3 p) { return turn(p - vec3(0.0, 0.0, ${MIDDLE.toFixed(2)})); }`;
const SOLID = [`
attribute vec3 position, normal; attribute vec3 kind;
uniform vec4 look[${MATERIALS.length}]; uniform vec4 mark[${PARTS.length}];
varying vec3 n, p; varying vec4 surface, tone; varying float thin, painted;
${TURN}
void main() { p = position; n = turn(normal); surface = look[int(kind.y + 0.5)]; tone = mark[int(kind.x + 0.5)]; thin = kind.z; painted = kind.y < 0.5 ? 1.0 : 0.0; gl_Position = place(seat(position)); }`, `
precision highp float;
uniform vec2 pitch; uniform float blueprint;
varying vec3 n, p; varying vec4 surface, tone; varying float thin, painted;
void main() {
  vec3 m = normalize(n);
  if (thin > 0.5 && m.y < 0.0) m = -m;
  if (blueprint > 0.5) { vec3 c = mix(vec3(0.055, 0.1, 0.145), vec3(0.11, 0.19, 0.27), abs(m.y)); gl_FragColor = vec4(mix(c, tone.rgb, tone.a * 0.5), 1.0); return; }
  // 차체 아래쪽은 탄소섬유 그대로 둔다.
  float raw = painted * (1.0 - smoothstep(0.165, 0.175, p.z)) * step(abs(p.y), 0.8) * step(abs(p.x), 2.4);
  vec3 base = mix(surface.rgb, vec3(0.012, 0.013, 0.015), raw); float gloss = mix(surface.a, 0.35, raw);
  vec3 up = vec3(0.0, pitch.y, pitch.x), sun = normalize(vec3(-0.45, 0.55, 0.75));
  float sky = 0.5 + 0.5 * dot(m, up), lit = max(0.0, dot(m, sun));
  vec3 c = base * (0.16 + 0.62 * sky + 1.05 * lit);
  vec3 r = reflect(vec3(0.0, -1.0, 0.0), m); float high = dot(r, up);
  float edge = pow(1.0 - max(0.0, m.y), 4.0), soft = smoothstep(0.35, 0.75, high) * 0.16 + smoothstep(-0.1, 0.5, high) * 0.05;
  c += gloss * (soft * (0.35 + edge) + pow(max(0.0, dot(r, sun)), 42.0) * 0.55 + edge * 0.05);
  c = mix(c, tone.rgb * (0.35 + 0.75 * sky), tone.a * 0.72);
  gl_FragColor = vec4(pow(c / (1.0 + c * 0.25), vec3(1.0 / 2.2)), 1.0);
}`];
const WIRE = [`
attribute vec3 position; attribute float part; uniform vec4 mark[${PARTS.length}]; varying vec4 tone;
${TURN}
void main() { tone = mark[int(part + 0.5)]; vec4 q = place(seat(position)); q.z -= 0.004 * q.w; gl_Position = q; }`, `
precision mediump float; varying vec4 tone;
void main() { gl_FragColor = vec4(mix(vec3(0.5, 0.68, 0.82), tone.rgb, tone.a) * 0.9, 1.0) * 0.9; }`];
const SHADOW = [`
attribute vec2 position; uniform vec2 size; varying vec2 at;
${TURN}
void main() { at = position; gl_Position = place(seat(vec3(position * size, -0.005))); }`, `
precision mediump float; varying vec2 at;
void main() { float d = length(at); gl_FragColor = vec4(0.0, 0.0, 0.0, 0.62 * (1.0 - smoothstep(0.35, 1.0, d))); }`];

type Draw = (car: Car, p: Paint) => HTMLCanvasElement | null;
/** 화면에 없는 캔버스 하나에 그려 여러 도면이 나눠 쓴다. 브라우저가 허용하는 WebGL 화면 수를 넘지 않기 위해서다. */
let shared: Draw | null | undefined;
export const drawCar: Draw = (car, p) => { if (shared === undefined) shared = create(); return shared ? shared(car, p) : null; };

function create(): Draw | null {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true });
  if (!gl) return null;
  canvas.addEventListener('webglcontextlost', () => { shared = undefined; });
  const program = ([vs, fs]: string[]) => {
    const g = gl.createProgram()!;
    for (const [kind, text] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) { const s = gl.createShader(kind)!; gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(g, s); }
    gl.linkProgram(g);
    if (!gl.getProgramParameter(g, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(g) || gl.getAttachedShaders(g)!.map(s => gl.getShaderInfoLog(s)).join());
    return g;
  };
  let solid: WebGLProgram, wire: WebGLProgram, shadow: WebGLProgram;
  try { solid = program(SOLID); wire = program(WIRE); shadow = program(SHADOW); } catch (e) { console.warn('차량을 간단한 도면으로 그립니다.', e); return null; }
  const buffer = (data: Float32Array) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return b; };
  const meshes = new Map<Car, { solid: WebGLBuffer; count: number; lines: WebGLBuffer; edges: number }>();
  const plane = buffer(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]));
  const use = (g: WebGLProgram, b: WebGLBuffer, layout: [name: string, size: number][]) => {
    gl.useProgram(g); gl.bindBuffer(gl.ARRAY_BUFFER, b);
    for (let i = 0; i < 4; i++) gl.disableVertexAttribArray(i);
    const stride = layout.reduce((s, l) => s + l[1], 0) * 4; let at = 0;
    for (const [name, size] of layout) { const l = gl.getAttribLocation(g, name); if (l >= 0) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, size, gl.FLOAT, false, stride, at); } at += size * 4; }
  };

  return (car, p) => {
    if (gl.isContextLost()) return null;
    let mesh = meshes.get(car);
    if (!mesh) { const m = meshOf(car); meshes.set(car, mesh = { solid: buffer(m.triangles)!, count: m.triangles.length / 9, lines: buffer(m.lines)!, edges: m.lines.length / 4 }); }
    const w = Math.max(1, Math.round(p.width * p.dpr)), h = Math.max(1, Math.round(p.height * p.dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const k = scaleFor(p.view, p.width, p.height) * EYE * 2, { view } = p;
    const camera = (g: WebGLProgram) => {
      const u = (n: string) => gl.getUniformLocation(g, n);
      gl.uniform2f(u('yaw'), Math.cos(view.yaw), Math.sin(view.yaw)); gl.uniform2f(u('pitch'), Math.cos(view.pitch), Math.sin(view.pitch)); gl.uniform2f(u('zoom'), k / p.width, k / p.height);
      const mark = new Float32Array(PARTS.length * 4);
      for (const m of p.marks) mark.set([...(p.blueprint ? rgb(m.color) : linear(m.color)), 1], PARTS.indexOf(m.part) * 4);
      gl.uniform4fv(u('mark'), mark);
      return u;
    };
    if (!p.blueprint) {
      use(shadow, plane!, [['position', 2]]);
      const u = camera(shadow); gl.uniform2f(u('size'), 3.05, 1.25);
      gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.disable(gl.BLEND);
    }
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
    use(solid, mesh.solid, [['position', 3], ['normal', 3], ['kind', 3]]);
    const u = camera(solid);
    gl.uniform4fv(u('look'), new Float32Array(MATERIALS.flatMap(m => [...linear(m === 'paint' ? p.color : m === 'band' ? p.tyre ?? LOOK.band[0] : LOOK[m][0]), LOOK[m][1]])));
    gl.uniform1f(u('blueprint'), p.blueprint ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    if (p.blueprint) { use(wire, mesh.lines, [['position', 3], ['part', 1]]); camera(wire); gl.drawArrays(gl.LINES, 0, mesh.edges); }
    return canvas;
  };
}
