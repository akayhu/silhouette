/** 綠幕摳像：在顯示卡上把接近指定顏色的像素變透明 */
import type { ClipChroma } from './types';

export const DEFAULT_CHROMA: ClipChroma = { color: '#00ff00', similarity: 40, smooth: 20 };

const VERTEX = `attribute vec2 p; varying vec2 uv; void main(){ uv = vec2(p.x*0.5+0.5, 0.5-p.y*0.5); gl_Position = vec4(p,0.0,1.0); }`;
const FRAGMENT = `
precision mediump float;
uniform sampler2D tex; uniform vec3 key; uniform float similarity; uniform float smoothness;
varying vec2 uv;
vec2 chroma(vec3 c){ return vec2(-0.169*c.r - 0.331*c.g + 0.5*c.b, 0.5*c.r - 0.419*c.g - 0.081*c.b); }
void main(){
  vec4 c = texture2D(tex, uv);
  float d = distance(chroma(c.rgb), chroma(key));
  float a = smoothstep(similarity, similarity + smoothness + 0.001, d);
  // 邊緣常沾到背景色的反光：把主色超出另外兩色的部分壓下來
  float spill = 1.0 - smoothstep(similarity + smoothness, similarity + smoothness + 0.12, d);
  if (key.g > key.r && key.g > key.b) c.g = mix(c.g, min(c.g, max(c.r, c.b)), spill);
  else if (key.b > key.r) c.b = mix(c.b, min(c.b, max(c.r, c.g)), spill);
  gl_FragColor = vec4(c.rgb * a * c.a, a * c.a);
}`;

let canvas: HTMLCanvasElement | null = null;
let gl: WebGLRenderingContext | null = null;
let uniforms: Record<'key' | 'similarity' | 'smoothness', WebGLUniformLocation | null>;
let broken = false;

function setup() {
  if (gl) return true;
  if (broken) return false;
  canvas = document.createElement('canvas');
  gl = canvas.getContext('webgl', { preserveDrawingBuffer: true, premultipliedAlpha: true });
  if (!gl) {
    broken = true;
    return false;
  }
  const program = gl.createProgram()!;
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    broken = true;
    gl = null;
    return false;
  }
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const p = gl.getAttribLocation(program, 'p');
  gl.enableVertexAttribArray(p);
  gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const [name, value] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
  uniforms = { key: gl.getUniformLocation(program, 'key'), similarity: gl.getUniformLocation(program, 'similarity'), smoothness: gl.getUniformLocation(program, 'smoothness') };
  return true;
}

/** 回傳去掉背景色的畫面；瀏覽器不支援就原樣回傳 */
export function applyChroma(source: CanvasImageSource, width: number, height: number, c: ClipChroma): CanvasImageSource {
  if (!setup() || !gl || !canvas) return source;
  try {
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    gl.viewport(0, 0, width, height);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source as TexImageSource);
    const n = parseInt(c.color.slice(1), 16);
    gl.uniform3f(uniforms.key, ((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
    // 滑桿 0–100 換成色度距離
    gl.uniform1f(uniforms.similarity, (c.similarity / 100) * 0.6);
    gl.uniform1f(uniforms.smoothness, (c.smooth / 100) * 0.3);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return canvas;
  } catch {
    return source;
  }
}
