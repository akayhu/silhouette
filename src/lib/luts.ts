import { MAX_LUT_FILE_BYTES, parseCube, type Lut3D } from './lutCore';

/**
 * 使用者匯入的調色檔（.cube）：存在這台電腦的瀏覽器（所有專案共用），不上傳。
 * 套用時在顯示卡上用查表的方式調色，預覽和匯出一樣。
 */

export interface LutInfo {
  id: string;
  name: string;
  size: number;
}
interface StoredLut extends LutInfo {
  data: Uint8Array;
}

function store<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('pianke-luts', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('luts', { keyPath: 'id' });
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('luts', mode);
      const request = run(tx.objectStore('luts'));
      tx.oncomplete = () => (db.close(), resolve(request.result));
      tx.onerror = tx.onabort = () => (db.close(), reject(tx.error));
    };
  });
}

const cache = new Map<string, Lut3D>();
const loading = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();

/** 調色檔載入完成時通知（引擎收到後重畫目前這一格） */
export const onLutsLoaded = (fn: () => void) => (listeners.add(fn), () => void listeners.delete(fn));

/** 同步取得已載入的調色檔；還沒載入就回傳 undefined 並在背景載入 */
export function lutNow(id: string): Lut3D | undefined {
  const hit = cache.get(id);
  if (!hit) void loadLut(id);
  return hit;
}

export function loadLut(id: string): Promise<void> {
  if (cache.has(id)) return Promise.resolve();
  let p = loading.get(id);
  if (!p) {
    p = store('readonly', (s) => s.get(id) as IDBRequest<StoredLut | undefined>)
      .then((row) => {
        if (row) cache.set(id, { size: row.size, data: row.data });
      })
      .catch(() => {})
      .finally(() => {
        loading.delete(id);
        listeners.forEach((fn) => fn());
      });
    loading.set(id, p);
  }
  return p;
}

/** 專案裡有哪些片段用了調色檔 */
export const lutIdsIn = (data: { clips: { filter?: { lut?: string } }[]; overlays?: { filter?: { lut?: string } }[] }): string[] =>
  [...data.clips, ...(data.overlays ?? [])].flatMap((c) => (c.filter?.lut ? [c.filter.lut] : []));

/** 匯出前確保專案用到的調色檔都載入好了 */
export async function preloadLuts(ids: Iterable<string>) {
  await Promise.all([...new Set(ids)].map(loadLut));
}

export async function listLuts(): Promise<LutInfo[]> {
  const rows = (await store('readonly', (s) => s.getAll() as IDBRequest<StoredLut[]>).catch(() => [])) ?? [];
  return rows.map(({ id, name, size }) => ({ id, name, size })).sort((a, b) => a.name.localeCompare(b.name, 'zh-TW'));
}

export async function addLut(file: File): Promise<LutInfo> {
  if (!/\.cube$/i.test(file.name)) throw new Error('只支援 .cube 格式的調色檔');
  if (file.size > MAX_LUT_FILE_BYTES) throw new Error('調色檔太大（上限 8 MB）');
  const { name, lut } = parseCube(await file.text());
  const info: StoredLut = { id: crypto.randomUUID(), name: name || file.name.replace(/\.cube$/i, ''), size: lut.size, data: lut.data };
  await store('readwrite', (s) => s.put(info));
  cache.set(info.id, lut);
  return { id: info.id, name: info.name, size: info.size };
}

export async function removeLut(id: string) {
  await store('readwrite', (s) => s.delete(id));
  cache.delete(id);
}

/** 原始的調色檔資料（打包專案檔用） */
export async function readLutFile(id: string): Promise<{ name: string; lut: Lut3D } | null> {
  const row = await store('readonly', (s) => s.get(id) as IDBRequest<StoredLut | undefined>).catch(() => undefined);
  return row ? { name: row.name, lut: { size: row.size, data: row.data } } : null;
}

/** 專案檔匯入：用指定的 id 存回去（已經有的不覆蓋） */
export async function restoreLut(id: string, name: string, lut: Lut3D) {
  const existing = await store('readonly', (s) => s.get(id) as IDBRequest<StoredLut | undefined>).catch(() => undefined);
  if (existing) return;
  await store('readwrite', (s) => s.put({ id, name, size: lut.size, data: lut.data } satisfies StoredLut));
}

// ---------- 在顯示卡上套用 ----------

const VERTEX = `attribute vec2 p; varying vec2 uv; void main(){ uv = vec2(p.x*0.5+0.5, 0.5-p.y*0.5); gl_Position = vec4(p,0.0,1.0); }`;
const FRAGMENT = `
precision highp float;
uniform sampler2D tex; uniform sampler2D lut; uniform float size; uniform float amount; uniform vec2 texel; uniform float sharp; uniform float clar;
varying vec2 uv;
vec3 look(vec3 c){
  float n = size - 1.0;
  float b = c.b * n;
  float b0 = floor(b);
  float b1 = min(b0 + 1.0, n);
  float f = b - b0;
  float y = (c.g * n + 0.5) / size;
  float x0 = (b0 * size + c.r * n + 0.5) / (size * size);
  float x1 = (b1 * size + c.r * n + 0.5) / (size * size);
  return mix(texture2D(lut, vec2(x0, y)).rgb, texture2D(lut, vec2(x1, y)).rgb, f);
}
void main(){
  vec4 c = texture2D(tex, uv);
  if (sharp > 0.0) {
    vec3 blur = (texture2D(tex, uv + vec2(texel.x, 0.0)).rgb + texture2D(tex, uv - vec2(texel.x, 0.0)).rgb + texture2D(tex, uv + vec2(0.0, texel.y)).rgb + texture2D(tex, uv - vec2(0.0, texel.y)).rgb) * 0.25;
    c.rgb = clamp(c.rgb + (c.rgb - blur) * sharp * 2.5, 0.0, 1.0);
  }
  if (clar > 0.0) {
    vec2 r = texel * 6.0;
    vec3 blur2 = (texture2D(tex, uv + vec2(r.x, 0.0)).rgb + texture2D(tex, uv - vec2(r.x, 0.0)).rgb + texture2D(tex, uv + vec2(0.0, r.y)).rgb + texture2D(tex, uv - vec2(0.0, r.y)).rgb + texture2D(tex, uv + r).rgb + texture2D(tex, uv - r).rgb + texture2D(tex, uv + vec2(r.x, -r.y)).rgb + texture2D(tex, uv + vec2(-r.x, r.y)).rgb) * 0.125;
    float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
    float mid = 1.0 - abs(l * 2.0 - 1.0);
    c.rgb = clamp(c.rgb + (c.rgb - blur2) * clar * 1.6 * (0.35 + 0.65 * mid), 0.0, 1.0);
  }
  vec3 g = mix(c.rgb, look(clamp(c.rgb, 0.0, 1.0)), amount);
  gl_FragColor = vec4(g * c.a, c.a);
}`;

let canvas: HTMLCanvasElement | null = null;
let gl: WebGLRenderingContext | null = null;
let uniforms: Record<'size' | 'amount' | 'tex' | 'lut' | 'texel' | 'sharp' | 'clar', WebGLUniformLocation | null>;
let lutTexture: WebGLTexture | null = null;
let uploaded: Lut3D | null = null;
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
  const params = [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]] as const;
  // 單元 0：影像；單元 1：調色表
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const [name, value] of params) gl.texParameteri(gl.TEXTURE_2D, name, value);
  gl.activeTexture(gl.TEXTURE1);
  lutTexture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, lutTexture);
  for (const [name, value] of params) gl.texParameteri(gl.TEXTURE_2D, name, value);
  uniforms = {
    size: gl.getUniformLocation(program, 'size'),
    amount: gl.getUniformLocation(program, 'amount'),
    tex: gl.getUniformLocation(program, 'tex'),
    lut: gl.getUniformLocation(program, 'lut'),
    texel: gl.getUniformLocation(program, 'texel'),
    sharp: gl.getUniformLocation(program, 'sharp'),
    clar: gl.getUniformLocation(program, 'clar'),
  };
  gl.uniform1i(uniforms.tex, 0);
  gl.uniform1i(uniforms.lut, 1);
  return true;
}

/** 回傳套上調色檔的畫面；瀏覽器不支援就原樣回傳。amount 0～1 是套用強度 */
export function applyLut(source: CanvasImageSource, width: number, height: number, lut: Lut3D, amount: number, sharpen = 0, clarity = 0): CanvasImageSource {
  if (!setup() || !gl || !canvas) return source;
  try {
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    gl.viewport(0, 0, width, height);
    gl.activeTexture(gl.TEXTURE1);
    if (uploaded !== lut) {
      gl.bindTexture(gl.TEXTURE_2D, lutTexture);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, lut.size * lut.size, lut.size, 0, gl.RGBA, gl.UNSIGNED_BYTE, lut.data);
      uploaded = lut;
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source as TexImageSource);
    gl.uniform1f(uniforms.size, lut.size);
    gl.uniform1f(uniforms.amount, Math.min(1, Math.max(0, amount)));
    gl.uniform2f(uniforms.texel, 1 / width, 1 / height);
    gl.uniform1f(uniforms.sharp, Math.min(1, Math.max(0, sharpen)));
    gl.uniform1f(uniforms.clar, Math.min(1, Math.max(0, clarity)));
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return canvas;
  } catch {
    return source;
  }
}
