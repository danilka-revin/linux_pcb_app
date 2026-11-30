// Триангуляция полигонов (в т.ч. с дырами) для WebGL-сцены: ear clipping
// со сшиванием дыр в наружный контур. Чистая геометрия без DOM — тестируется
// в test/glscene.ts.
//
// Подход: дыры «пришиваются» к наружному контуру мостиком (классика earcut,
// мостик удваивается двумя вершинами), затем кольцо режется «ушами» за O(n²).
// Для плат этого достаточно: типичные контуры — сотни точек, а триангуляция
// идёт только при правке документа.

import type { Pt } from './model';

/** Двусвязный список вершин кольца. */
interface Node {
  x: number; y: number;
  i: number;          // индекс вершины в общем массиве точек
  prev: Node; next: Node;
}

function node(x: number, y: number, i: number): Node {
  const n = { x, y, i } as Node;
  n.prev = n; n.next = n;
  return n;
}

/** Кольцо из массива точек (без повтора первой в конце). */
function ring(pts: Pt[]): Node | null {
  let first: Node | null = null;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
    const n = node(p.x, p.y, i);
    if (!first) { first = n; n.prev = n; n.next = n; }
    else { n.prev = first.prev; n.next = first; first.prev.next = n; first.prev = n; }
  }
  return first;
}

/** Удалить узел из списка (ссылки самого узла сохраняются). */
function remove(n: Node): void {
  n.next.prev = n.prev;
  n.prev.next = n.next;
}

/** Двойная площадь треугольника: > 0 — против часовой (CCW). */
function area2(a: Node, b: Node, c: Node): number {
  return (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
}

/** Точка внутри (или на границе) треугольника CCW. */
function pointInTriangle(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, px: number, py: number): boolean {
  return (cx - px) * (ay - py) - (ax - px) * (cy - py) >= -1e-12
    && (ax - px) * (by - py) - (bx - px) * (ay - py) >= -1e-12
    && (bx - px) * (cy - py) - (cx - px) * (by - py) >= -1e-12;
}

/** «Ухо»: выпуклый угол, внутри которого нет других вершин кольца. */
function isEar(ear: Node): boolean {
  const a = ear.prev, b = ear, c = ear.next;
  if (area2(a, b, c) <= 1e-14) return false; // не выпуклый (кольцо CCW)
  // совпадающие с углами вершины (парные точки мостиков дыр) не мешают уху
  const atCorner = (x: number, y: number) =>
    (x === a.x && y === a.y) || (x === b.x && y === b.y) || (x === c.x && y === c.y);
  let p = c.next;
  while (p !== a) {
    if (!atCorner(p.x, p.y) && pointInTriangle(a.x, a.y, b.x, b.y, c.x, c.y, p.x, p.y)) return false;
    p = p.next;
  }
  return true;
}

/**
 * Ориентация кольца: Σ(x_next − x)(y_next + y) > 0 — по часовой (CW).
 * CCW — отрицательна (проверено на единичном квадрате).
 */
function ringArea(first: Node): number {
  let s = 0;
  let p = first;
  do {
    s += (p.next.x - p.x) * (p.next.y + p.y);
    p = p.next;
  } while (p !== first);
  return s;
}

function flipRing(first: Node): Node {
  let p = first;
  do {
    const t = p.next; p.next = p.prev; p.prev = t;
    p = t;
  } while (p !== first);
  return first;
}

/** Наружный контур — против часовой (CCW): так режут «уши». */
function ensureCCW(first: Node): Node {
  return ringArea(first) > 0 ? flipRing(first) : first;
}

/** Дыры — по часовой (CW), навстречу наружному. */
function ensureCW(first: Node): Node {
  return ringArea(first) < 0 ? flipRing(first) : first;
}

/** Левая (по x, при равенстве — по y) вершина кольца — начало мостика для дыры. */
function leftmost(first: Node): Node {
  let best = first, p = first.next;
  while (p !== first) {
    if (p.x < best.x || (p.x === best.x && p.y < best.y)) best = p;
    p = p.next;
  }
  return best;
}

/**
 * Строгое пересечение отрезков (общие концы и касания не считаются).
 * Нужно для проверки видимости мостика между дырой и контуром.
 */
function segCross(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): boolean {
  const abx = bx - ax, aby = by - ay;
  const d1 = abx * (cy - ay) - aby * (cx - ax);
  const d2 = abx * (dy - ay) - aby * (dx - ax);
  const cdx = dx - cx, cdy = dy - cy;
  const d3 = cdx * (ay - cy) - cdy * (ax - cx);
  const d4 = cdx * (by - cy) - cdy * (bx - cx);
  return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
}

/** Все рёбра кольца (пары соседних узлов). */
function forEachEdge(first: Node, fn: (a: Node, b: Node) => void): void {
  let p = first;
  do {
    fn(p, p.next);
    p = p.next;
  } while (p !== first);
}

/**
 * Пришить дыру (CW) к наружному контуру (CCW) мостиком к ближайшей видимой
 * вершине контура (мостик не должен резать ни контур, ни дыры). Грань мостика
 * проходится дважды (вперёд и назад) — для этого оба конца дублируются
 * (классический splitPolygon из earcut), кольцо остаётся простым.
 */
function bridgeHole(outer: Node, hole: Node, allHoles: Node[]): void {
  const hm = leftmost(hole);

  // рёбра, которые мостик не имеет права пересекать: контур и все дыры
  // (общие концы строгий тест пересечений не считает — рёбра у hm допустимы)
  const blockers: [number, number, number, number][] = [];
  forEachEdge(outer, (a, b) => blockers.push([a.x, a.y, b.x, b.y]));
  for (const h of allHoles) forEachEdge(h, (a, b) => blockers.push([a.x, a.y, b.x, b.y]));
  const blocked = (vx: number, vy: number): boolean =>
    blockers.some(([ax, ay, bx, by]) => segCross(hm.x, hm.y, vx, vy, ax, ay, bx, by));

  // кандидаты — вершины контура по возрастанию расстояния до hm
  const cands: Node[] = [];
  forEachEdge(outer, (a) => cands.push(a));
  cands.sort((a, b) =>
    ((a.x - hm.x) ** 2 + (a.y - hm.y) ** 2) - ((b.x - hm.x) ** 2 + (b.y - hm.y) ** 2));
  let a: Node | null = null;
  for (const v of cands) {
    if (!blocked(v.x, v.y)) { a = v; break; }
  }
  if (!a) a = cands[0] ?? leftmost(outer); // вырожденный случай — ближайшая
  if (!a) return;

  // splitPolygon(a, b=hm): кольцо ...a → hm → (дыра) → hm′ → a′ → (старое a.next)...
  const b = hm;
  const a2 = node(a.x, a.y, a.i); // копия a — конец обратного хода мостика
  const b2 = node(b.x, b.y, b.i); // копия hm
  const an = a.next;
  const bp = b.prev;
  a.next = b; b.prev = a;
  a2.next = an; an.prev = a2;
  b2.next = a2; a2.prev = b2;
  bp.next = b2; b2.prev = bp;
}

/** Ear clipping кольца → треугольники индексами в исходные точки. */
function earclip(first: Node, out: number[]): void {
  let n = 0;
  let p = first;
  do { n++; p = p.next; } while (p !== first);
  if (n < 3) return;

  let guard = n * n + 16;
  let ear = first;
  while (n > 2 && guard-- > 0) {
    if (isEar(ear)) {
      out.push(ear.prev.i, ear.i, ear.next.i);
      const next = ear.next;
      remove(ear);
      n--;
      ear = next;
      continue;
    }
    ear = ear.next;
  }
}

/**
 * Полигон с дырами → треугольники. Возвращает единый массив точек
 * (outer + дыры + точки мостиков) и индексы треугольников (по 3 подряд).
 */
export function triangulate(outer: Pt[], holes: Pt[][] = []): { pts: Pt[]; tris: number[] } {
  const pts: Pt[] = [...outer];
  const tris: number[] = [];
  const flat = ring(outer);
  if (!flat || outer.length < 3) return { pts, tris };

  const outerRing = ensureCCW(flat);
  // дыры — CW, «пришиваются» от правой к левой (порядок почти не важен)
  const holeRings: Node[] = [];
  for (const h of holes) {
    if (!h || h.length < 3) continue;
    const base = pts.length;
    for (const q of h) pts.push(q);
    const hr = ring(h);
    if (!hr) continue;
    let q = hr;
    do { q.i += base; q = q.next; } while (q !== hr);
    holeRings.push(ensureCW(hr));
  }
  holeRings.sort((a, b) => leftmost(b).x - leftmost(a).x);

  for (const hr of holeRings) bridgeHole(outerRing, hr, holeRings);

  earclip(outerRing, tris);
  return { pts, tris };
}
