import { isBeautyOn, MAX_SPOTS, spotAt } from './beautyTools';
import type { ClipBeauty } from './types';

/**
 * 美肌：用 WebGL 在 GPU 上處理每一格畫面，預覽與匯出共用。
 * - 以膚色範圍（YCbCr）找出皮膚；磨皮在皮膚上全強度，其他地方較輕（彩色燈光下膚色會偏離範圍）
 * - 磨皮：保邊模糊（依顏色差加權），抹平膚質又不糊掉眼睛、頭髮與輪廓
 * - 美白：提亮皮膚；紅潤：讓膚色帶一點血色
 * 沒有臉部偵測，接近膚色的背景也可能被輕微柔化。
 */

export const BEAUTY_PRESETS: { id: string; name: string; value: ClipBeauty }[] = [
  { id: 'natural', name: '自然', value: { smooth: 35, whiten: 15, rosy: 10 } },
  { id: 'soft', name: '柔膚', value: { smooth: 65, whiten: 20, rosy: 10 } },
  { id: 'bright', name: '亮白', value: { smooth: 40, whiten: 50, rosy: 5 } },
  { id: 'rosy', name: '元氣', value: { smooth: 35, whiten: 20, rosy: 40 } },
];

export { isBeautyOn };

const VERT = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const FRAG = `
precision mediump float;
uniform sampler2D u_tex;
uniform sampler2D u_person;
uniform vec2 u_texel;
uniform float u_radius;
uniform float u_smooth;
uniform float u_whiten;
uniform float u_rosy;
uniform float u_texture;
uniform float u_warm;
uniform float u_blush;
uniform float u_tan;
uniform float u_fill;
uniform float u_matte;
uniform float u_even;
uniform vec4 u_face;
uniform float u_faceOn;
uniform float u_usePerson;
uniform float u_show;
uniform vec3 u_center;
uniform vec3 u_spots[${MAX_SPOTS}];
varying vec2 v_uv;

float skin(vec3 c) {
  float y = dot(c, vec3(0.299, 0.587, 0.114));
  float cb = 0.564 * (c.b - y) + 0.5;
  float cr = 0.713 * (c.r - y) + 0.5;
  // 使用者點過臉：以取到的色度為中心，取代內建的膚色範圍
  if (u_center.z > 0.5) return (1.0 - smoothstep(0.045, 0.09, distance(vec2(cb, cr), u_center.xy))) * smoothstep(0.12, 0.22, y);
  float m = smoothstep(0.27, 0.32, cb) * (1.0 - smoothstep(0.49, 0.54, cb));
  m *= smoothstep(0.50, 0.55, cr) * (1.0 - smoothstep(0.67, 0.72, cr));
  return m * smoothstep(0.12, 0.22, y);
}

void main() {
  vec3 c = texture2D(u_tex, v_uv).rgb;
  float mask = skin(c);
  vec3 sum = c;
  float wsum = 1.0;
  vec3 around = vec3(0.0);
  // 三圈、每圈 8 個方向的保邊模糊
  for (int i = 0; i < 24; i++) {
    float ring = float(i / 8) + 1.0;
    float a = float(i) * 0.785398 + ring * 0.39;
    vec2 off = vec2(cos(a), sin(a)) * u_texel * u_radius * ring;
    vec3 s = texture2D(u_tex, v_uv + off).rgb;
    if (i >= 16) around += texture2D(u_tex, v_uv + off * 1.6).rgb / 8.0;
    vec3 d = s - c;
    // 顏色差越大權重越小（保留邊緣）；膚色樣本權重較高
    float w = exp(-dot(d, d) / 0.012) * (0.45 + 0.55 * skin(s));
    sum += s * w;
    wsum += w;
  }
  vec3 blurred = sum / wsum;
  // 打彩色燈時膚色可能偏離範圍，所以整個畫面都有基本強度的保邊磨皮，皮膚全強度
  float amount = clamp(u_smooth * mix(0.45, 1.0, mask), 0.0, 0.92);
  vec3 r = mix(c, blurred, amount);
  // 保留膚質：只把最細的紋理加回來（痘痘比這個尺度大，不會跟著回來）
  vec3 near = (texture2D(u_tex, v_uv + vec2(u_texel.x * 1.5, 0.0)).rgb + texture2D(u_tex, v_uv - vec2(u_texel.x * 1.5, 0.0)).rgb
    + texture2D(u_tex, v_uv + vec2(0.0, u_texel.y * 1.5)).rgb + texture2D(u_tex, v_uv - vec2(0.0, u_texel.y * 1.5)).rgb) * 0.25;
  r += (c - near) * u_texture * amount;
  // 痘痘：用圓外一圈的顏色往裡面補
  for (int i = 0; i < ${MAX_SPOTS}; i++) {
    vec3 spot = u_spots[i];
    if (spot.z <= 0.0) continue;
    float dist = length((v_uv - spot.xy) / u_texel);
    if (dist >= spot.z) continue;
    vec3 fillSum = vec3(0.0);
    float fillW = 0.0;
    for (int k = 0; k < 16; k++) {
      float a = float(k) * 0.392699;
      vec2 edge = spot.xy + vec2(cos(a), sin(a)) * spot.z * 1.35 * u_texel;
      vec2 gap = (v_uv - edge) / u_texel;
      float w = 1.0 / max(1.0, dot(gap, gap));
      fillSum += texture2D(u_tex, edge).rgb * w;
      fillW += w;
    }
    r = mix(r, fillSum / fillW, 1.0 - smoothstep(0.7, 1.0, dist / spot.z));
  }
  // 去油光：反光常常白到不像膚色，所以也看周圍是不是皮膚
  float y = dot(r, vec3(0.299, 0.587, 0.114));
  float shine = max(mask, skin(around)) * smoothstep(0.03, 0.18, y - dot(around, vec3(0.299, 0.587, 0.114))) + mask * smoothstep(0.72, 0.95, y);
  r = mix(r, min(r, around) * 0.97, clamp(shine, 0.0, 1.0) * u_matte);
  // 勻膚色：只拉色度（不動明暗）往周圍的平均色靠，抹掉局部的紅斑、色塊
  vec3 lw = vec3(0.299, 0.587, 0.114);
  r += ((around - dot(around, lw)) - (r - dot(r, lw))) * u_even * 0.85 * mask;
  // 美白：只提亮、不改色相，皮膚為主、其他地方很輕微
  vec3 lifted = 1.0 - (1.0 - r) * (1.0 - r);
  r = mix(r, lifted, u_whiten * 0.55 * (0.25 + 0.75 * mask));
  // 補光：皮膚越暗提越多
  float dark = 1.0 - smoothstep(0.25, 0.7, dot(r, vec3(0.299, 0.587, 0.114)));
  r = mix(r, 1.0 - (1.0 - r) * (1.0 - r), u_fill * 0.9 * dark * mask);
  // 紅潤：皮膚多一點紅、少一點綠
  r += vec3(0.07, -0.015, 0.0) * u_rosy * mask;
  r += vec3(0.06, 0.008, -0.06) * u_warm * mask;
  r += vec3(0.012, -0.028, 0.03) * u_blush * mask;
  r = mix(r, r * vec3(0.87, 0.72, 0.58) + vec3(0.025, 0.005, 0.0), u_tan * mask);
  float person = mix(1.0, texture2D(u_person, v_uv).a, u_usePerson);
  // 臉部範圍：橢圓內全強度，邊緣柔和淡出，橢圓外維持原樣
  float fd = length((v_uv - u_face.xy) / max(u_face.zw, vec2(0.001)));
  person *= mix(1.0, 1.0 - smoothstep(0.85, 1.25, fd), u_faceOn);
  r = mix(c, clamp(r, 0.0, 1.0), person);
  // 檢視處理範圍：會被當成皮膚處理的地方塗綠色
  r = mix(r, vec3(0.1, 0.95, 0.45), u_show * mask * person * 0.6);
  gl_FragColor = vec4(r, 1.0);
}`;

let canvas: HTMLCanvasElement | null = null;
let gl: WebGLRenderingContext | null = null;
let program: WebGLProgram | null = null;
let texture: WebGLTexture | null = null;
let personTexture: WebGLTexture | null = null;
let uniforms: Record<string, WebGLUniformLocation | null> = {};
let broken = false;

function setup() {
  if (gl || broken) return !!gl;
  canvas = document.createElement('canvas');
  gl = canvas.getContext('webgl', { preserveDrawingBuffer: true, premultipliedAlpha: false });
  if (!gl) {
    broken = true;
    return false;
  }
  const compile = (type: number, src: string) => {
    const s = gl!.createShader(type)!;
    gl!.shaderSource(s, src);
    gl!.compileShader(s);
    if (!gl!.getShaderParameter(s, gl!.COMPILE_STATUS)) throw new Error(gl!.getShaderInfoLog(s) ?? '美肌著色器編譯失敗');
    return s;
  };
  try {
    program = gl.createProgram()!;
    gl.attachShader(program, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(program);
    gl.useProgram(program);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(program, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const makeTexture = () => {
      const t = gl!.createTexture();
      gl!.bindTexture(gl!.TEXTURE_2D, t);
      gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_S, gl!.CLAMP_TO_EDGE);
      gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_T, gl!.CLAMP_TO_EDGE);
      gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MIN_FILTER, gl!.LINEAR);
      gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MAG_FILTER, gl!.LINEAR);
      return t;
    };
    texture = makeTexture();
    personTexture = makeTexture();
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    for (const n of ['u_tex', 'u_person', 'u_texel', 'u_radius', 'u_smooth', 'u_whiten', 'u_rosy', 'u_texture', 'u_warm', 'u_blush', 'u_tan', 'u_fill', 'u_matte', 'u_usePerson', 'u_show', 'u_even', 'u_face', 'u_faceOn', 'u_center', 'u_spots']) uniforms[n] = gl.getUniformLocation(program, n);
    return true;
  } catch (e) {
    console.warn(e);
    broken = true;
    gl = null;
    return false;
  }
}

export interface BeautyFrame {
  /** 素材秒數：追蹤過的痘痘位置跟著它走 */
  time?: number;
  /** 人物分割遮罩（alpha 是人的程度）；沒有就處理整張 */
  person?: TexImageSource;
  /** 把處理範圍塗色給使用者看 */
  show?: boolean;
  /** 臉部範圍的橢圓（0–1，左上為原點）；沒有就不限制 */
  face?: { cx: number; cy: number; rx: number; ry: number } | null;
}

/** 把 source 以 w×h 處理美肌，回傳處理後的畫布；無法處理（不支援 WebGL、跨網域圖片）時回傳原圖 */
export function applyBeauty(source: CanvasImageSource, w: number, h: number, b: ClipBeauty, frame: BeautyFrame = {}): CanvasImageSource {
  if (!(isBeautyOn(b) || frame.show) || !setup() || !gl || !canvas) return source;
  try {
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    gl.viewport(0, 0, w, h);
    if (frame.person) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, personTexture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, frame.person);
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source as TexImageSource);
    gl.uniform1i(uniforms.u_tex, 0);
    gl.uniform1i(uniforms.u_person, 1);
    gl.uniform1f(uniforms.u_usePerson, frame.person ? 1 : 0);
    gl.uniform1f(uniforms.u_show, frame.show ? 1 : 0);
    gl.uniform3f(uniforms.u_center, b.skinAt?.[0] ?? 0, b.skinAt?.[1] ?? 0, b.skinAt ? 1 : 0);
    for (const k of ['texture', 'tan', 'fill', 'matte'] as const) gl.uniform1f(uniforms[`u_${k}`], (b[k] ?? 0) / 100);
    gl.uniform1f(uniforms.u_even, (b.even ?? 0) / 100);
    gl.uniform1f(uniforms.u_faceOn, frame.face ? 1 : 0);
    // 貼圖上下是反的，所以 y 要翻
    gl.uniform4f(uniforms.u_face, frame.face?.cx ?? 0.5, 1 - (frame.face?.cy ?? 0.5), frame.face?.rx ?? 1, frame.face?.ry ?? 1);
    gl.uniform1f(uniforms.u_warm, (b.warm ?? 0) / 50);
    gl.uniform1f(uniforms.u_blush, (b.blush ?? 0) / 50);
    const spots = new Float32Array(MAX_SPOTS * 3);
    b.spots?.slice(0, MAX_SPOTS).forEach((spot, i) => {
      const at = spotAt(spot, frame.time ?? 0);
      // 貼圖上下是反的
      spots.set([at.u, 1 - at.v, spot.r * w], i * 3);
    });
    gl.uniform3fv(uniforms.u_spots, spots);
    gl.uniform2f(uniforms.u_texel, 1 / w, 1 / h);
    // 模糊半徑跟著畫面大小走，720p、1080p 看起來一樣
    gl.uniform1f(uniforms.u_radius, Math.max(1.5, Math.min(w, h) * 0.0065));
    gl.uniform1f(uniforms.u_smooth, b.smooth / 100);
    gl.uniform1f(uniforms.u_whiten, b.whiten / 100);
    gl.uniform1f(uniforms.u_rosy, b.rosy / 100);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return canvas;
  } catch (e) {
    console.warn('美肌處理失敗，改用原圖', e);
    return source;
  }
}
