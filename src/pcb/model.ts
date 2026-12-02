// Модель документа печатной платы и геометрические утилиты.
// Все координаты — миллиметры, ось Y направлена вверх (как в Gerber).

import { dimGeom, dimSegments } from './dim';

export type LayerId = 'k1' | 'k2' | 's1' | 's2' | 'outline';

/**
 * Сколько слоёв меди у платы.
 * `1` — односторонняя плата (ЛУТ/фоторезист/односторонний ЧПУ): вся медь живёт
 * на K2 (сторона пайки), верхний слой K1 не используется, переходов-«мостов» нет.
 * `2` — обычная двусторонняя плата (по умолчанию).
 */
export type CopperLayers = 1 | 2;

export interface Pt {
  x: number;
  y: number;
}

let idc = 1;
export const uid = (): string =>
  'e' + (idc++).toString(36) + Math.random().toString(36).slice(2, 7);

export type PadShape = 'round' | 'square' | 'oct';

interface Base {
  id: string;
}

/** Контактная площадка с металлизацией — существует на обоих слоях меди */
export interface Pad extends Base {
  kind: 'pad';
  x: number; y: number;
  shape: PadShape;
  size: number;   // диаметр / сторона, мм
  drill: number;  // диаметр отверстия, мм (0 = без отверстия)
  pin?: string;   // номер вывода футпринта (для импорта цепей KiCad)
  noPlate?: boolean; // без металлизации отверстия (типично для самодельных плат Sprint-Layout)
}

/** Планарная (SMD) площадка — только на одном слое меди */
export interface Smd extends Base {
  kind: 'smd';
  x: number; y: number;
  w: number; h: number;
  rot: number;    // 0 или 90
  layer: 'k1' | 'k2';
  pin?: string;   // номер вывода футпринта (для импорта цепей KiCad)
}

/** Дорожка (полилиния с шириной) */
export interface Track extends Base {
  kind: 'track';
  pts: Pt[];
  w: number;
  layer: 'k1' | 'k2';
}

/** Переходное отверстие */
export interface Via extends Base {
  kind: 'via';
  x: number; y: number;
  size: number;
  drill: number;
}

/** Неметаллизированное монтажное отверстие */
export interface Hole extends Base {
  kind: 'hole';
  x: number; y: number;
  d: number;
}

/** Линия (шелкография/контур) */
export interface LineE extends Base {
  kind: 'line';
  x1: number; y1: number; x2: number; y2: number;
  w: number;
  layer: LayerId;
}

/** Окружность (обводка) */
export interface Circ extends Base {
  kind: 'circle';
  x: number; y: number; r: number;
  w: number;
  layer: LayerId;
}

/** Прямоугольник: обводка или залитый (слой меди = сплошной полигон) */
export interface RectE extends Base {
  kind: 'rect';
  x: number; y: number; w: number; h: number;
  filled: boolean;
  th: number; // толщина обводки, если не залит
  layer: LayerId;
}

/** Текст */
export interface TextE extends Base {
  kind: 'text';
  x: number; y: number;
  size: number;   // высота, мм
  th: number;     // толщина штриха, мм
  rot: number;    // 0/90/180/270
  text: string;
  mirror: boolean;
  layer: LayerId;
}

/** Залитый полигон (земляной полигон на слое меди или векторный рисунок на шелкографии) */
export interface Poly extends Base {
  kind: 'poly';
  pts: Pt[];
  /** дырки внутри полигона (например, у векторизованного логотипа); у меди не используются */
  holes?: Pt[][];
  layer: LayerId;
}

/** Размерная линия чертежа: две измеряемые точки, смещение размерной линии и подпись */
export interface DimE extends Base {
  kind: 'dim';
  x1: number; y1: number;   // первая измеряемая точка
  x2: number; y2: number;   // вторая измеряемая точка
  off: number;              // смещение размерной линии, мм (знак — сторона)
  th: number;               // толщина линий, мм
  size: number;             // высота текста, мм
  mode: 'aligned' | 'horiz' | 'vert';
  text?: string;            // своя подпись (пусто/нет — число с «мм»)
  layer: LayerId;
}

/** Компонент: деталь, поставленная на плату со своими примитивами */
export interface Comp extends Base {
  kind: 'comp';
  lib: string; // служебное: пустое поле у деталей из генератора (см. ents)
  name: string;
  /** Обозначение, номинал и данные закупки для BOM и netlist. */
  ref?: string;
  value?: string;
  footprint?: string;
  manufacturer?: string;
  mpn?: string;
  datasheet?: string;
  x: number; y: number;
  rot: number;
  side: 'top' | 'bottom';
  bl: [number, number, number, number]; // локальный bbox
  ents?: Entity[]; // примитивы детали (генератор, своя библиотека или .lmk-импорт)
}

export type Entity =
  | Pad | Smd | Track | Via | Hole | LineE | Circ | RectE | TextE | Poly | DimE | Comp;

/**
 * Личные правила трассировки группы соединений. Любое поле можно не задавать —
 * тогда берётся общая настройка автотрассировки (см. netRouteOpts).
 */
export interface NetRules {
  w?: number;         // ширина дорожки группы, мм
  clear?: number;     // зазор до чужой меди, мм
  viaSize?: number;   // площадка перехода, мм
  viaDrill?: number;  // сверло перехода, мм
  allowTop?: boolean; // false — группа прокладывается только по K2, без переходов
}

/** Группа электрически связанных площадок; ссылки на ID развёрнутых примитивов. */
export interface Net {
  id: string;
  name: string;
  pads: string[];
  rules?: NetRules;   // личная ширина/зазор группы (в .lay6 не переносится)
  /** источник группы: ручная разметка или netlist KiCad */
  source?: 'manual' | 'kicad';
  /** шина выравнивания длин: группы с одинаковым именем выравниваются по самой длинной */
  bus?: string;
}

/** Настройки и пара электрических цепей для дифференциальной пары. */
export interface DifferentialPair {
  id: string;
  name: string;
  positiveNetId: string;
  negativeNetId: string;
  targetOhm: number;
  widthMm: number;
  gapMm: number;
  maxSkewMm: number;
}

/**
 * Группа элементов: выбранные примитивы связаны и дальше выбираются, двигаются,
 * поворачиваются и удаляются вместе (см. src/pcb/group.ts).
 * Группы не пересекаются: элемент входит не более чем в одну группу.
 */
export interface Group {
  id: string;
  name: string;
  /** id элементов верхнего уровня документа */
  ids: string[];
}

/** Ревью-комментарий на плате. Не является геометрией и не попадает в Gerber/ЧПУ. */
export interface BoardComment {
  id: string;
  x: number;
  y: number;
  text: string;
  resolved?: boolean;
}

/** Картинка-подложка на рабочем поле (схема подключений, референс) — не геометрия. */
export interface BoardImage {
  id: string;
  /** левый нижний угол в мире, мм */
  x: number;
  y: number;
  /** размер в мм (h — вверх, как и вся система координат мира) */
  w: number;
  h: number;
  /** dataURL (уже ужатый при вставке) */
  src: string;
  /** прозрачность 0…1, по умолчанию 0.75 */
  op?: number;
  name?: string;
}

/** Производственные атрибуты панелизации, не являющиеся обычной геометрией платы. */
export interface PanelInfo {
  cols: number;
  rows: number;
  breakawayTabs: boolean;
  /** Panel perimeter is exported to the outline Gerber but is not a board copper region. */
  railBounds?: { x: number; y: number; w: number; h: number };
  /** Fiducials and tooling/mouse-bite drillings are manufacturing-panel features. */
  featureIds?: string[];
  vCuts: { x1: number; y1: number; x2: number; y2: number }[];
}

export interface Doc {
  name: string;
  w: number; // ширина рабочего поля / платы без замкнутого контура, мм
  h: number; // высота рабочего поля / платы без замкнутого контура, мм
  /** число слоёв меди: 1 — односторонняя плата, 2 (и старые проекты без поля) — двусторонняя */
  layers?: CopperLayers;
  entities: Entity[];
  nets?: Net[]; // сохраняются в проекте JSON, не в Sprint-Layout
  diffPairs?: DifferentialPair[]; // правила пар хранятся в проекте JSON, не в Sprint-Layout
  panelInfo?: PanelInfo; // технологические данные панелизации и V-cut для экспорта Gerber
  ignoredClearance?: string[]; // geometry-bound DRC exceptions, stored in JSON projects
  groups?: Group[]; // сохраняются в проекте JSON, не в Sprint-Layout
  comments?: BoardComment[]; // заметки ревью: JSON/облако, отдельно от производственной геометрии
  images?: BoardImage[]; // картинки-подложки (схемы): JSON/облако, не попадают в производство
}

export const LAYERS: { id: LayerId; ru: string; short: string; color: string }[] = [
  { id: 'k1', ru: 'Верхняя медь', short: 'K1', color: '#2f80ed' },
  { id: 'k2', ru: 'Нижняя медь', short: 'K2', color: '#35c46a' },
  { id: 's1', ru: 'Шелкография верх', short: 'Ш1', color: '#e5484d' },
  { id: 's2', ru: 'Шелкография низ', short: 'Ш2', color: '#e8c93e' },
  { id: 'outline', ru: 'Контур платы', short: 'Контур', color: '#e9ecf1' },
];

export function newBoard(w = 100, h = 80, name = 'Плата', layers: CopperLayers = 2): Doc {
  const doc: Doc = {
    name, w, h,
    entities: [
      { id: uid(), kind: 'rect', x: 0, y: 0, w, h, filled: false, th: 0.2, layer: 'outline' },
    ],
  };
  if (layers === 1) doc.layers = 1;
  return doc;
}

/**
 * Число слоёв меди платы. Поле `layers` появилось позже формата проекта,
 * поэтому его отсутствие (старые JSON, .lay6, .lmk) читается как двусторонняя плата.
 */
export const boardLayers = (d: Pick<Doc, 'layers'>): CopperLayers => (d.layers === 1 ? 1 : 2);

/** Односторонняя плата: медь только на K2, верхний слой и переходы-«мосты» не используются. */
export const isSingleSided = (d: Pick<Doc, 'layers'>): boolean => boardLayers(d) === 1;

export const cloneDoc = (d: Doc): Doc => {
  const sc = (globalThis as any).structuredClone as (<T>(v: T) => T) | undefined;
  if (typeof sc === 'function') {
    try { return sc(d); } catch { /* fallback */ }
  }
  return JSON.parse(JSON.stringify(d)) as Doc;
};
export const snap = (v: number, g: number): number => Math.round(v / g) * g;
export const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
export const fmt = (v: number, d = 3): string => String(parseFloat(v.toFixed(d)));
export const mm2mil = (v: number): number => v / 0.0254;

export const swapLayer = (l: LayerId): LayerId =>
  l === 'k1' ? 'k2' : l === 'k2' ? 'k1' : l === 's1' ? 's2' : l === 's2' ? 's1' : 'outline';

export function rotPt(x: number, y: number, cx: number, cy: number, deg: number): Pt {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a), s = Math.sin(a);
  const dx = x - cx, dy = y - cy;
  return { x: cx + dx * c - dy * s, y: cy + dx * s + dy * c };
}

/** Кэш entBBox считает примитивы неизменяемыми — мутация на месте сбрасывает запись. */
function invalidateBBox(e: Entity): void {
  const cache = (entBBox as unknown as { _cache?: WeakMap<Entity, [number, number, number, number]> })._cache;
  cache?.delete(e);
}

export function translateEnt(e: Entity, dx: number, dy: number): void {
  switch (e.kind) {
    case 'pad': case 'via': case 'hole': case 'smd':
    case 'text': case 'circle': case 'comp':
      e.x += dx; e.y += dy; break;
    case 'track':
      e.pts.forEach((p) => { p.x += dx; p.y += dy; });
      break;
    case 'poly':
      e.pts.forEach((p) => { p.x += dx; p.y += dy; });
      e.holes?.forEach((h) => h.forEach((p) => { p.x += dx; p.y += dy; }));
      break;
    case 'line':
      e.x1 += dx; e.y1 += dy; e.x2 += dx; e.y2 += dy; break;
    case 'rect':
      e.x += dx; e.y += dy; break;
    case 'dim':
      e.x1 += dx; e.y1 += dy; e.x2 += dx; e.y2 += dy; break;
  }
  invalidateBBox(e);
}

/** Поворот на 90° против часовой вокруг точки */
export function rotateEnt90(e: Entity, cx: number, cy: number): void {
  const R = (p: Pt): Pt => rotPt(p.x, p.y, cx, cy, 90);
  switch (e.kind) {
    case 'pad': case 'via': case 'hole': case 'circle': {
      const p = R(e); e.x = p.x; e.y = p.y; break;
    }
    case 'smd': {
      const p = R(e); e.x = p.x; e.y = p.y; e.rot = (e.rot + 90) % 180; break;
    }
    case 'track':
      e.pts = e.pts.map(R);
      break;
    case 'poly': {
      e.pts = e.pts.map(R);
      if (e.holes) e.holes = e.holes.map((h) => h.map(R));
      break;
    }
    case 'line': {
      const a = R({ x: e.x1, y: e.y1 }), b = R({ x: e.x2, y: e.y2 });
      e.x1 = a.x; e.y1 = a.y; e.x2 = b.x; e.y2 = b.y; break;
    }
    case 'dim': {
      const a = R({ x: e.x1, y: e.y1 }), b = R({ x: e.x2, y: e.y2 });
      e.x1 = a.x; e.y1 = a.y; e.x2 = b.x; e.y2 = b.y;
      // смещение вращается вместе с нормалью: horiz↔vert, знак смещения меняется
      if (e.mode === 'horiz') { e.mode = 'vert'; e.off = -e.off; }
      else if (e.mode === 'vert') { e.mode = 'horiz'; e.off = -e.off; }
      break;
    }
    case 'rect': {
      const a = R({ x: e.x, y: e.y }), b = R({ x: e.x + e.w, y: e.y + e.h });
      e.x = Math.min(a.x, b.x); e.y = Math.min(a.y, b.y);
      e.w = Math.abs(a.x - b.x); e.h = Math.abs(a.y - b.y); break;
    }
    case 'text': {
      const p = R(e); e.x = p.x; e.y = p.y; e.rot = (e.rot + 90) % 360; break;
    }
    case 'comp': {
      const p = R(e); e.x = p.x; e.y = p.y; e.rot = (e.rot + 90) % 360; break;
    }
  }
  invalidateBBox(e);
}

/** Перенос на другую сторону платы (зеркало по вертикали через cx) */
export function mirrorEnt(e: Entity, cx: number): void {
  const F = (x: number): number => 2 * cx - x;
  switch (e.kind) {
    case 'pad': case 'via': case 'hole':
      e.x = F(e.x); break;
    case 'smd':
      e.x = F(e.x); e.layer = e.layer === 'k1' ? 'k2' : 'k1'; e.rot = (180 - e.rot) % 180; break;
    case 'circle':
      e.x = F(e.x); e.layer = swapLayer(e.layer); break;
    case 'track':
      e.pts = e.pts.map((p) => ({ x: F(p.x), y: p.y }));
      e.layer = e.layer === 'k1' ? 'k2' : 'k1'; break;
    case 'poly':
      e.pts = e.pts.map((p) => ({ x: F(p.x), y: p.y }));
      if (e.holes) e.holes = e.holes.map((h) => h.map((p) => ({ x: F(p.x), y: p.y })));
      e.layer = e.layer === 'k1' ? 'k2' : e.layer === 'k2' ? 'k1' : swapLayer(e.layer);
      break;
    case 'dim':
      e.x1 = F(e.x1); e.x2 = F(e.x2);
      e.layer = swapLayer(e.layer);
      break;
    case 'line':
      e.x1 = F(e.x1); e.x2 = F(e.x2); e.layer = swapLayer(e.layer); break;
    case 'rect':
      e.x = F(e.x + e.w); e.layer = swapLayer(e.layer); break;
    case 'text': {
      e.x = F(e.x);
      e.mirror = !e.mirror;
      e.rot = (360 - e.rot) % 360;
      e.layer = swapLayer(e.layer);
      if (e.layer === 'outline') e.layer = 's2';
      break;
    }
    case 'comp':
      e.x = F(e.x);
      e.side = e.side === 'top' ? 'bottom' : 'top';
      e.rot = (360 - e.rot) % 360;
      break;
  }
  invalidateBBox(e);
}

export function entBBox(e: Entity): [number, number, number, number] {
  const cache = (entBBox as any)._cache as WeakMap<Entity, [number, number, number, number]> | undefined;
  if (cache) {
    const hit = cache.get(e);
    if (hit) return hit;
  }
  let box: [number, number, number, number];
  switch (e.kind) {
    case 'pad': { const r = e.size / 2; box = [e.x - r, e.y - r, e.x + r, e.y + r]; break; }
    case 'via': { const r = e.size / 2; box = [e.x - r, e.y - r, e.x + r, e.y + r]; break; }
    case 'hole': { const r = Math.max(e.d / 2, 0.5); box = [e.x - r, e.y - r, e.x + r, e.y + r]; break; }
    case 'smd': {
      const rot = (((Math.round(e.rot) % 180) + 180) % 180);
      const w = rot === 0 ? e.w : e.h;
      const h = rot === 0 ? e.h : e.w;
      box = [e.x - w / 2, e.y - h / 2, e.x + w / 2, e.y + h / 2]; break;
    }
    case 'circle': box = [e.x - e.r, e.y - e.r, e.x + e.r, e.y + e.r]; break;
    case 'track': case 'poly': {
      let x1 = 1e9, y1 = 1e9, x2 = -1e9, y2 = -1e9;
      for (let i = 0; i < e.pts.length; i++) {
        const p = e.pts[i];
        if (p.x < x1) x1 = p.x;
        if (p.y < y1) y1 = p.y;
        if (p.x > x2) x2 = p.x;
        if (p.y > y2) y2 = p.y;
      }
      const m = e.kind === 'track' ? e.w / 2 : 0;
      box = [x1 - m, y1 - m, x2 + m, y2 + m]; break;
    }
    case 'line': {
      const m = e.w / 2;
      const x1 = e.x1 < e.x2 ? e.x1 : e.x2;
      const x2 = e.x1 > e.x2 ? e.x1 : e.x2;
      const y1 = e.y1 < e.y2 ? e.y1 : e.y2;
      const y2 = e.y1 > e.y2 ? e.y1 : e.y2;
      box = [x1 - m, y1 - m, x2 + m, y2 + m]; break;
    }
    case 'rect': box = [e.x, e.y, e.x + e.w, e.y + e.h]; break;
    case 'text': {
      // шаг штрихового шрифта — 0.8 высоты на символ (см. strokefont.textPolylines)
      const w = e.text.length * e.size * 0.8, h = e.size;
      // зеркальный текст (нижняя сторона платы) уходит влево от точки привязки
      const x0 = e.mirror ? -w : 0, x1 = e.mirror ? 0 : w;
      const cs = [[x0, 0], [x1, 0], [x1, h], [x0, h]].map(([xx, yy]) => rotPt(xx, yy, 0, 0, e.rot));
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (let i = 0; i < cs.length; i++) {
        const p = cs[i];
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
      box = [minX + e.x, minY + e.y, maxX + e.x, maxY + e.y]; break;
    }
    case 'comp': {
      const [x1, y1, x2, y2] = e.bl;
      const a = (e.rot * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      const corners = [[x1, y1], [x2, y1], [x2, y2], [x1, y2]] as const;
      for (let i = 0; i < 4; i++) {
        const xx = corners[i][0], yy = corners[i][1];
        const mx = e.side === 'bottom' ? -xx : xx;
        const x = e.x + mx * c - yy * s;
        const y = e.y + mx * s + yy * c;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
      box = [minX, minY, maxX, maxY]; break;
    }
    case 'dim': {
      // консервативный габарит: точки + смещение + запас под подпись
      const m = Math.abs(e.off) + (e.size || 2.5) * (e.text ? e.text.length * 0.4 : 1.2);
      box = [
        Math.min(e.x1, e.x2) - m, Math.min(e.y1, e.y2) - m,
        Math.max(e.x1, e.x2) + m, Math.max(e.y1, e.y2) + m,
      ];
      break;
    }
  }
  if (cache) cache.set(e, box);
  else {
    const wm = new WeakMap<Entity, [number, number, number, number]>();
    wm.set(e, box);
    (entBBox as any)._cache = wm;
  }
  return box;
}

export function unionBBox(bs: [number, number, number, number][]): [number, number, number, number] {
  return [
    Math.min(...bs.map((b) => b[0])), Math.min(...bs.map((b) => b[1])),
    Math.max(...bs.map((b) => b[2])), Math.max(...bs.map((b) => b[3])),
  ];
}

export function docBBox(d: Doc): [number, number, number, number] {
  const list = d.entities.map(entBBox);
  if (!list.length) return [0, 0, d.w, d.h];
  return unionBBox(list);
}

export function distToSeg(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1, dy = y2 - y1;
  const L2 = dx * dx + dy * dy;
  if (L2 === 0) {
    const ddx = px - x1, ddy = py - y1;
    return Math.sqrt(ddx * ddx + ddy * ddy);
  }
  let t = ((px - x1) * dx + (py - y1) * dy) / L2;
  if (t < 0) t = 0; else if (t > 1) t = 1;
  const cx = x1 + t * dx, cy = y1 + t * dy;
  const ddx = px - cx, ddy = py - cy;
  return Math.sqrt(ddx * ddx + ddy * ddy);
}

export function pointInPoly(pts: Pt[], x: number, y: number): boolean {
  let ins = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) ins = !ins;
  }
  return ins;
}

/** Точное попадание точки в примитив (для клика) */
export function hitEnt(e: Entity, p: Pt, tol: number): boolean {
  // быстрый отсев по bbox
  const b = entBBox(e);
  if (p.x < b[0] - tol || p.x > b[2] + tol || p.y < b[1] - tol || p.y > b[3] + tol) return false;
  switch (e.kind) {
    case 'pad': case 'via': {
      const dx = p.x - e.x, dy = p.y - e.y;
      return dx * dx + dy * dy <= (e.size / 2 + tol) * (e.size / 2 + tol);
    }
    case 'hole': {
      const dx = p.x - e.x, dy = p.y - e.y;
      const r = Math.max(e.d / 2 + tol, 0.6);
      return dx * dx + dy * dy <= r * r;
    }
    case 'smd': case 'text': case 'comp': {
      return true; // уже прошли bbox тест
    }
    case 'circle': {
      const dx = p.x - e.x, dy = p.y - e.y;
      const d = Math.sqrt(dx * dx + dy * dy);
      return Math.abs(d - e.r) <= e.w / 2 + tol;
    }
    case 'track': {
      const rad = e.w / 2 + tol;
      for (let i = 0; i < e.pts.length - 1; i++) {
        if (distToSeg(p.x, p.y, e.pts[i].x, e.pts[i].y, e.pts[i + 1].x, e.pts[i + 1].y) <= rad) return true;
      }
      return false;
    }
    case 'poly': {
      if (pointInPoly(e.pts, p.x, p.y)) return true;
      const rad = tol + 0.15;
      const rings = [e.pts, ...(e.holes ?? [])];
      for (const ring of rings) {
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i], b = ring[(i + 1) % ring.length];
          if (distToSeg(p.x, p.y, a.x, a.y, b.x, b.y) <= rad) return true;
        }
      }
      return false;
    }
    case 'dim': {
      const segs = dimSegments(e);
      const rad = Math.max(e.th / 2, 0.15) + tol;
      for (const s of segs) {
        if (distToSeg(p.x, p.y, s[0].x, s[0].y, s[1].x, s[1].y) <= rad) return true;
      }
      const g = dimGeom(e);
      const tw = (g.label.length + 1) * e.size * 0.75;
      const a = (-g.textAngle * Math.PI) / 180;
      const dx = p.x - g.mid.x, dy = p.y - g.mid.y;
      const lx = dx * Math.cos(a) - dy * Math.sin(a);
      const ly = dx * Math.sin(a) + dy * Math.cos(a);
      return Math.abs(lx) <= tw / 2 + tol && ly >= -e.size * 1.2 - tol && ly <= e.size + tol;
    }
    case 'line':
      return distToSeg(p.x, p.y, e.x1, e.y1, e.x2, e.y2) <= e.w / 2 + tol;
    case 'rect': {
      if (e.filled) return true;
      const th = Math.max(e.th / 2, 0.2) + tol;
      if (distToSeg(p.x, p.y, e.x, e.y, e.x + e.w, e.y) <= th) return true;
      if (distToSeg(p.x, p.y, e.x + e.w, e.y, e.x + e.w, e.y + e.h) <= th) return true;
      if (distToSeg(p.x, p.y, e.x + e.w, e.y + e.h, e.x, e.y + e.h) <= th) return true;
      if (distToSeg(p.x, p.y, e.x, e.y + e.h, e.x, e.y) <= th) return true;
      return false;
    }
  }
}
