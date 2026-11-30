// WebGL-сцена платы: быстрая отрисовка примитивов документа (всё, кроме текста
// и размерных линий — их немного, они остаются обычным canvas поверх).
//
// Зачем: панорамирование и масштаб на крупных платах каждый кадр гоняли сотни
// canvas-операций по каждому примитиву. Здесь геометрия документа собирается
// один раз в вершинный батч (при правке платы), а кадр — это один draw call
// с обновлённой матрицей вида.
//
// Формат вершины (12 float): позиция (мир), нормаль сегмента, код угла,
// полуширина/радиус (мир), мин. полуширина (пиксели), режим, цвет RGBA.
// Режимы: 0 — готовая геометрия (заливки), 1 — сегмент (толщина с минимумом
// в пикселях — «волоски» не исчезают при отдалении, как и в canvas-рендере),
// 2 — радиальный квад (круг фраг-шейдером: площадки, переходы, отверстия).
//
// Порядок вершин = порядок документа (как zOrdered в pcb/render.ts), поэтому
// перекрытия выглядят так же, как в классическом рендере.

import type { Entity, LayerId, Pt } from './model';
import { skippedId } from './render';
import { triangulate } from './triangulate';

export type RGBA = [number, number, number, number];

/** Разбор CSS-цвета (#hex, rgb/rgba) в компоненты 0…1. Неизвестное — серый. */
export function cssColorToRgba(css: string): RGBA {
  const s = (css ?? '').trim().toLowerCase();
  if (s.startsWith('#')) {
    const h = s.slice(1);
    const dig = (i: number) => parseInt(h[i], 16) / 15;
    const b2 = (i: number) => parseInt(h.slice(i, i + 2), 16) / 255;
    if (h.length === 3) return [dig(0), dig(1), dig(2), 1];
    if (h.length === 4) return [dig(0), dig(1), dig(2), dig(3)];
    if (h.length === 6) return [b2(0), b2(2), b2(4), 1];
    if (h.length === 8) return [b2(0), b2(2), b2(4), b2(6)];
    return [0.5, 0.5, 0.5, 1];
  }
  const m = s.match(/^rgba?\(([^)]+)\)$/);
  if (m) {
    const parts = m[1].split(/[,/\s]+/).filter(Boolean).map((v) => v.endsWith('%')
      ? parseFloat(v) / 100
      : parseFloat(v) > 1 ? parseFloat(v) / 255 : parseFloat(v));
    if (parts.length >= 3 && parts.every((v) => Number.isFinite(v)))
      return [parts[0], parts[1], parts[2], parts.length > 3 ? parts[3] : 1];
  }
  return [0.5, 0.5, 0.5, 1];
}

// ---------------- построитель сцены ----------------

const STRIDE = 12; // float на вершину

export interface SceneColors {
  board: string; k1: string; k2: string; s1: string; s2: string;
  outline: string; both: string; holeFill: string; holeRing: string;
}

export interface SceneOpts {
  hidden?: ReadonlySet<LayerId>;
  skip?: Set<string> | null;
  colors: SceneColors;
}

export interface Scene {
  verts: Float32Array;
  count: number; // вершин (кратно 3)
}

class Builder {
  private data: number[] = [];

  get floats(): number[] { return this.data; }

  private vert(x: number, y: number, nx: number, ny: number, cs: number, size: number, minPx: number, mode: number, c: RGBA): void {
    this.data.push(x, y, nx, ny, cs, size, minPx, mode, c[0], c[1], c[2], c[3]);
  }

  /** Готовый треугольник (заливка). */
  tri(a: Pt, b: Pt, c: Pt, col: RGBA): void {
    this.vert(a.x, a.y, 0, 0, 0, 0, 0, 0, col);
    this.vert(b.x, b.y, 0, 0, 0, 0, 0, 0, col);
    this.vert(c.x, c.y, 0, 0, 0, 0, 0, 0, col);
  }

  /** Прямоугольная заливка. */
  fillRect(x: number, y: number, w: number, h: number, col: RGBA): void {
    const a = { x, y }, b = { x: x + w, y }, c = { x: x + w, y: y + h }, d = { x, y: y + h };
    this.tri(a, b, c, col); this.tri(a, c, d, col);
  }

  /** Полигон (уже триангулированный). */
  fillTris(pts: Pt[], tris: number[], col: RGBA): void {
    for (let i = 0; i + 2 < tris.length; i += 3)
      this.tri(pts[tris[i]], pts[tris[i + 1]], pts[tris[i + 2]], col);
  }

  /**
   * Сегмент с круглыми стыками (как stroke с lineCap/lineJoin round):
   * сам сегмент — квад с мин. толщиной в пикселях, концы/стыки — диски.
   */
  seg(x1: number, y1: number, x2: number, y2: number, halfW: number, minHalfPx: number, col: RGBA, caps = true): void {
    const dx = x2 - x1, dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 1e-12) return;
    const nx = -dy / len, ny = dx / len; // единичная нормаль
    // углы: (end, side) → код end*2+side ∈ {-3,-1,1,3}; два треугольника
    const order = [-3, -1, 3, -3, 3, 1];
    for (const cs of order) {
      const end = cs >= 0 ? 1 : -1;
      const side = cs - end * 2;
      const bx = end > 0 ? x2 : x1, by = end > 0 ? y2 : y1;
      this.vert(bx, by, nx, ny, cs, halfW, minHalfPx, 1, col);
    }
    if (caps) {
      this.disc(x1, y1, halfW, minHalfPx, col);
      this.disc(x2, y2, halfW, minHalfPx, col);
    }
  }

  /** Круг: радиальный квад + круг во фраг-шейдере. minPx — мин. радиус в пикселях. */
  disc(cx: number, cy: number, r: number, minPx: number, col: RGBA): void {
    const order = [-3, -1, 3, -3, 3, 1];
    for (const cs of order) {
      const end = cs >= 0 ? 1 : -1;
      const side = cs - end * 2;
      this.vert(cx, cy, 0, 0, cs, r, minPx, 2, col);
    }
  }

  /** Кольцо (окружность штрихом) из сегментов. */
  ring(cx: number, cy: number, r: number, halfW: number, minHalfPx: number, col: RGBA, n: number): void {
    if (r <= 0) return;
    for (let i = 0; i < n; i++) {
      const a1 = (i / n) * Math.PI * 2, a2 = ((i + 1) / n) * Math.PI * 2;
      this.seg(
        cx + r * Math.cos(a1), cy + r * Math.sin(a1),
        cx + r * Math.cos(a2), cy + r * Math.sin(a2),
        halfW, minHalfPx, col, false,
      );
    }
  }

  build(): Scene {
    return { verts: new Float32Array(this.data), count: this.data.length / STRIDE };
  }
}

/** Число сегментов окружности по допуску хорды (как в board-shape.ts, с потолком). */
export function circleSegments(r: number, tol = 0.01): number {
  if (!(r > 0)) return 24;
  const n = Math.ceil((Math.PI * 2) / Math.acos(Math.max(-1, 1 - tol / r)));
  return Math.max(24, Math.min(256, Number.isFinite(n) ? n : 24));
}

function passOf(e: Entity): string {
  switch (e.kind) {
    case 'pad': case 'via': return 'both';
    case 'hole': return 'holes';
    default: return (e as { layer?: string }).layer ?? 'outline';
  }
}

/**
 * Сборка сцены из плоского списка примитивов (как zOrdered в pcb/render.ts:
 * компоненты должны быть развёрнуты). Текст и размерные линии пропускаются —
 * их рисует обычный canvas поверх (см. App.tsx).
 */
export function buildScene(ents: readonly Entity[], opts: SceneOpts): Scene {
  const b = new Builder();
  const col = {
    k1: cssColorToRgba(opts.colors.k1), k2: cssColorToRgba(opts.colors.k2),
    s1: cssColorToRgba(opts.colors.s1), s2: cssColorToRgba(opts.colors.s2),
    outline: cssColorToRgba(opts.colors.outline), both: cssColorToRgba(opts.colors.both),
    holeFill: cssColorToRgba(opts.colors.holeFill), holeRing: cssColorToRgba(opts.colors.holeRing),
    board: cssColorToRgba(opts.colors.board),
  };
  const hidden = opts.hidden;
  const skip = opts.skip && opts.skip.size ? opts.skip : null;

  const emit = (e: Entity): void => {
    if (skip && skippedId(skip, e.id)) return;
    if (e.kind === 'comp') return; // должен быть развёрнут заранее (expandDoc)

    const pass = passOf(e);
    const layerOf = (e as { layer?: LayerId }).layer;
    const visible =
      pass === 'both'
        ? !(hidden?.has('k1') && hidden?.has('k2'))
        : pass === 'holes'
          ? true
          : layerOf
            ? !hidden?.has(layerOf)
            : true;
    if (!visible) return;

    const c = pass === 'both' ? col.both : layerOf ? (col as Record<string, RGBA>)[layerOf] ?? col.outline : col.outline;

    switch (e.kind) {
      case 'pad': {
        const r = e.size / 2;
        if (e.shape === 'square') b.fillRect(e.x - r, e.y - r, e.size, e.size, c);
        else if (e.shape === 'oct') {
          const pts: Pt[] = [];
          for (let i = 0; i < 8; i++) {
            const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
            pts.push({ x: e.x + r * Math.cos(a), y: e.y + r * Math.sin(a) });
          }
          const t = triangulate(pts);
          b.fillTris(t.pts, t.tris, c);
        } else b.disc(e.x, e.y, r, 0, c);
        if (e.drill > 0) b.disc(e.x, e.y, e.drill / 2, 0.8, col.holeFill);
        break;
      }
      case 'via': {
        b.disc(e.x, e.y, e.size / 2, 0, c);
        b.disc(e.x, e.y, e.drill / 2, 0.7, col.holeFill);
        break;
      }
      case 'smd': {
        const rot = ((e.rot | 0) % 180 + 180) % 180;
        const w = rot === 0 ? e.w : e.h;
        const h = rot === 0 ? e.h : e.w;
        b.fillRect(e.x - w / 2, e.y - h / 2, w, h, c);
        break;
      }
      case 'track': {
        if (e.pts.length < 2) break;
        const half = e.w / 2;
        for (let i = 1; i < e.pts.length; i++)
          b.seg(e.pts[i - 1].x, e.pts[i - 1].y, e.pts[i].x, e.pts[i].y, half, 0.35, c, false);
        // круглые шапки и стыки (lineCap/lineJoin round) — диск в каждой вершине
        for (const p of e.pts) b.disc(p.x, p.y, half, 0.35, c);
        break;
      }
      case 'line': {
        b.seg(e.x1, e.y1, e.x2, e.y2, e.w / 2, 0.3, c, true);
        break;
      }
      case 'circle': {
        b.ring(e.x, e.y, e.r, e.w / 2, 0.3, c, circleSegments(e.r));
        break;
      }
      case 'rect': {
        if (e.filled) b.fillRect(e.x, e.y, e.w, e.h, c);
        else {
          const half = e.th / 2;
          b.seg(e.x, e.y, e.x + e.w, e.y, half, 0.3, c, false);
          b.seg(e.x + e.w, e.y, e.x + e.w, e.y + e.h, half, 0.3, c, false);
          b.seg(e.x + e.w, e.y + e.h, e.x, e.y + e.h, half, 0.3, c, false);
          b.seg(e.x, e.y + e.h, e.x, e.y, half, 0.3, c, false);
        }
        break;
      }
      case 'poly': {
        if (e.pts.length < 3) break;
        const t = triangulate(e.pts, e.holes ?? []);
        b.fillTris(t.pts, t.tris, c);
        // тонкий контур (как stroke в drawEnt: 0.1 мм, мин. 0.5 px)
        const outline = (pts: Pt[]): void => {
          for (let i = 0; i < pts.length; i++) {
            const a = pts[i], p = pts[(i + 1) % pts.length];
            b.seg(a.x, a.y, p.x, p.y, 0.05, 0.25, c, false);
          }
        };
        outline(e.pts);
        for (const h of e.holes ?? []) outline(h);
        break;
      }
      case 'hole': {
        b.disc(e.x, e.y, e.d / 2, 0.9, col.holeFill);
        b.ring(e.x, e.y, e.d / 2, 0.06, 0.3, col.holeRing, circleSegments(e.d / 2));
        break;
      }
      case 'text': case 'dim':
        break; // рисует обычный canvas поверх (шрифты, стрелки, подписи)
    }
  };

  for (const e of ents) emit(e);
  return b.build();
}

// ---------------- рендер ----------------

const VS = `#version 300 es
in vec2 aPos;
in vec2 aNorm;
in float aCs;
in float aSize;
in float aMin;
in float aMode;
in vec4 aColor;
uniform vec4 uView;   // (s * (mir ? -1 : 1), s, ox, oy)
uniform vec2 uSize;   // холст в CSS-пикселях
out vec4 vColor;
out vec2 vLocal;
out float vMode;

vec2 toPx(vec2 w) { return vec2(uView.z + w.x * uView.x, uView.w - w.y * uView.y); }
vec2 toClip(vec2 px) { return vec2(px.x / uSize.x * 2.0 - 1.0, 1.0 - px.y / uSize.y * 2.0); }

void main() {
  vColor = aColor;
  vMode = aMode;
  vLocal = vec2(0.0);
  vec2 px = toPx(aPos);
  if (aMode < 0.5) {
    // готовая геометрия
    gl_Position = vec4(toClip(px), 0.0, 1.0);
    return;
  }
  float end = aCs >= 0.0 ? 1.0 : -1.0;
  float side = aCs - end * 2.0;
  if (aMode > 1.5) {
    // радиальный квад: круг вырезает фраг-шейдер
    vLocal = vec2(end, side);
    float r = max(aSize * abs(uView.y), aMin);
    px += vLocal * r;
  } else {
    // сегмент: расширение в пиксельных осях (единичная нормаль сохраняется:
    // вид — равномерный масштаб с возможным зеркалом)
    vec2 n = vec2(aNorm.x * uView.x, -aNorm.y * uView.y);
    float len = length(n);
    n = len > 1e-9 ? n / len : vec2(0.0, 1.0);
    vec2 dir = vec2(-n.y, n.x);
    float half = max(aSize * abs(uView.y), aMin);
    px += dir * (end * half) + n * (side * half);
  }
  gl_Position = vec4(toClip(px), 0.0, 1.0);
}`;

const FS = `#version 300 es
precision mediump float;
in vec4 vColor;
in vec2 vLocal;
in float vMode;
out vec4 fragColor;
void main() {
  float a = vColor.a;
  if (vMode > 1.5) {
    float d = length(vLocal);
    float aa = fwidth(d) + 1e-3;
    a *= 1.0 - smoothstep(1.0 - aa, 1.0, d);
    if (a <= 0.003) discard;
  }
  // premultiplied alpha: блендинг ONE / ONE_MINUS_SRC_ALPHA — чистые края
  fragColor = vec4(vColor.rgb * a, a);
}`;

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

export interface SceneView {
  s: number; ox: number; oy: number; mir: boolean;
}

/**
 * Рендер сцены на холст. Холст скрыт (лежит под базовым canvas), его битмап
 * вставляется в 2D-холст через drawImage — порядок слоёв (фон/сетка/плата)
 * остаётся ровно как в классическом рендере.
 */
export class GlScene {
  private gl: WebGL2RenderingContext | null = null;
  private prog: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private buf: WebGLBuffer | null = null;
  private uView: WebGLUniformLocation | null = null;
  private uSize: WebGLUniformLocation | null = null;
  private vertexCount = 0;

  constructor(private canvas: HTMLCanvasElement, private onLost?: () => void) {
    let gl: WebGL2RenderingContext | null = null;
    try {
      gl = canvas.getContext('webgl2', {
        alpha: true, antialias: true, premultipliedAlpha: true, preserveDrawingBuffer: true,
      });
    } catch { /* нет WebGL */ }
    if (!gl) return;
    const vs = compile(gl, gl.VERTEX_SHADER, VS);
    const fs = compile(gl, gl.FRAGMENT_SHADER, FS);
    const prog = vs && fs ? gl.createProgram() : null;
    if (!prog) return;
    gl.attachShader(prog, vs!);
    gl.attachShader(prog, fs!);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
    this.gl = gl;
    this.prog = prog;
    this.uView = gl.getUniformLocation(prog, 'uView');
    this.uSize = gl.getUniformLocation(prog, 'uSize');
    this.vao = gl.createVertexArray();
    this.buf = gl.createBuffer();
    canvas.addEventListener('webglcontextlost', (ev) => {
      ev.preventDefault();
      this.gl = null;
      this.onLost?.();
    });
  }

  get ok(): boolean { return this.gl !== null && this.prog !== null; }

  /** Есть ли в принципе WebGL2 (проверка на отдельном холсте). */
  static available(): boolean {
    if (typeof document === 'undefined') return false;
    try {
      const cv = document.createElement('canvas');
      return cv.getContext('webgl2') !== null;
    } catch { return false; }
  }

  /** Загрузить/заменить геометрию (при правке платы, смене слоёв или темы). */
  setScene(scene: Scene): void {
    const gl = this.gl;
    if (!gl || !this.vao || !this.buf) return;
    this.vertexCount = scene.count;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, scene.verts, gl.STATIC_DRAW);
    const stride = 12 * 4;
    const attr = (name: string, size: number, off: number): void => {
      const loc = gl.getAttribLocation(this.prog!, name);
      if (loc < 0) return;
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, off);
    };
    attr('aPos', 2, 0);
    attr('aNorm', 2, 8);
    attr('aCs', 1, 16);
    attr('aSize', 1, 20);
    attr('aMin', 1, 24);
    attr('aMode', 1, 28);
    attr('aColor', 4, 32);
    gl.bindVertexArray(null);
  }

  /** Отрисовка готовой сцены: кадр = один draw call. */
  render(view: SceneView, cssW: number, cssH: number, dpr: number): void {
    const gl = this.gl;
    if (!gl || !this.prog || !this.vao || !this.vertexCount) return;
    const w = Math.max(1, Math.round(cssW * dpr));
    const h = Math.max(1, Math.round(cssH * dpr));
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.prog);
    gl.uniform4f(this.uView, view.s * (view.mir ? -1 : 1), view.s, view.ox, view.oy);
    gl.uniform2f(this.uSize, cssW, cssH);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, this.vertexCount);
    gl.bindVertexArray(null);
  }

  dispose(): void {
    const gl = this.gl;
    if (!gl) return;
    if (this.buf) gl.deleteBuffer(this.buf);
    if (this.vao) gl.deleteVertexArray(this.vao);
    if (this.prog) gl.deleteProgram(this.prog);
    this.gl = null;
  }
}
