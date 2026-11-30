// WebGL-сцена платы: триангуляция полигонов, разбор цветов, сборка вершинного
// батча (порядок, фильтры слоёв, скрытые объекты, пропуск текста/размеров).
import assert from 'node:assert/strict';
import { buildScene, circleSegments, cssColorToRgba, type SceneColors } from '../src/pcb/glscene';
import { triangulate } from '../src/pcb/triangulate';
import type { Entity, Pad, Pt, TextE, Track } from '../src/pcb/model';

// ------------------------------------------------------------- цвета
{
  const w = cssColorToRgba('#fff');
  assert.deepEqual(w, [1, 1, 1, 1], '#fff');
  const c = cssColorToRgba('#2f80ed');
  assert(Math.abs(c[0] - 47 / 255) < 1e-9 && Math.abs(c[2] - 237 / 255) < 1e-9, '#rrggbb');
  const a = cssColorToRgba('#0f111580');
  assert(Math.abs(a[3] - 128 / 255) < 1e-9, '#rrggbbaa');
  const r = cssColorToRgba('rgba(233, 236, 241, .35)');
  assert(Math.abs(r[3] - 0.35) < 1e-9 && Math.abs(r[0] - 233 / 255) < 1e-9, 'rgba()');
  const g = cssColorToRgba('rgb(0, 50%, 100%)');
  assert(Math.abs(g[1] - 0.5) < 1e-9, 'проценты в rgb()');
  assert.equal(cssColorToRgba('what')[3], 1, 'неизвестный цвет не роняет рендер');
}

// ------------------------------------------------------------- триангуляция
const area = (pts: Pt[], tris: number[]): number => {
  let s = 0;
  for (let i = 0; i + 2 < tris.length; i += 3) {
    const a = pts[tris[i]], b = pts[tris[i + 1]], c = pts[tris[i + 2]];
    s += ((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)) / 2;
  }
  return s;
};
{
  // выпуклый квадрат
  const q: Pt[] = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
  const t = triangulate(q);
  assert.equal(t.tris.length / 3, 2, 'квадрат — два треугольника');
  assert(Math.abs(area(t.pts, t.tris) - 1) < 1e-9, 'площадь квадрата = 1');

  // вогнутый L-образный
  const l: Pt[] = [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 1 }, { x: 1, y: 1 }, { x: 1, y: 2 }, { x: 0, y: 2 }];
  const tl = triangulate(l);
  assert(Math.abs(area(tl.pts, tl.tris) - 3) < 1e-9, 'площадь L-формы = 3');
  for (const i of tl.tris) assert(i >= 0 && i < tl.pts.length, 'индексы в границах');

  // «бублик»: квадрат с квадратной дырой — площадь внешнего минус дыра
  const outer: Pt[] = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }];
  const hole: Pt[] = [{ x: 1, y: 1 }, { x: 1, y: 3 }, { x: 3, y: 3 }, { x: 3, y: 1 }];
  const td = triangulate(outer, [hole]);
  assert(td.tris.length / 3 >= 8, `бублик режется минимум на 8 треугольников (got ${td.tris.length / 3})`);
  assert(Math.abs(area(td.pts, td.tris) - (16 - 4)) < 1e-6, 'площадь бублика = 12');
  for (const i of td.tris) assert(i >= 0 && i < td.pts.length);

  // вырожденные входы не падают
  assert.equal(triangulate([{ x: 0, y: 0 }, { x: 1, y: 1 }]).tris.length, 0, 'две точки — нет треугольников');
  assert.equal(triangulate([{ x: 0, y: 0 }]).tris.length, 0);
}

// ------------------------------------------------------------- сцена
const COLORS: SceneColors = {
  board: '#191e25', k1: '#2f80ed', k2: '#35c46a', s1: '#e5484d', s2: '#e8c93e',
  outline: '#e9ecf1', both: '#f0a63c', holeFill: '#0f1115', holeRing: 'rgba(233,236,241,.35)',
};
const track = (id: string, pts: [number, number][], layer: 'k1' | 'k2' = 'k1'): Track =>
  ({ id, kind: 'track', pts: pts.map(([x, y]) => ({ x, y })), w: 0.3, layer });
const pad = (id: string, x: number, y: number, drill = 1): Pad =>
  ({ id, kind: 'pad', x, y, shape: 'circle', size: 2, drill });

{
  // дорожка: 1 сегмент (6 вершин) + 2 диска-шапки (12) = 18 вершин
  const s = buildScene([track('t', [[0, 0], [1, 0]])], { colors: COLORS });
  assert.equal(s.count % 3, 0, 'вершины кратны трём');
  assert.equal(s.count, 18, `дорожка из 2 точек: 18 вершин (got ${s.count})`);
  // цвет K1 — во всех вершинах
  const k1 = cssColorToRgba(COLORS.k1);
  for (let v = 0; v < s.count; v++)
    assert(Math.abs(s.verts[v * 12 + 8] - k1[0]) < 1e-6, 'цвет K1 в вершине');
}
{
  // площадка с отверстием: диск + диск отверстия = 12 вершин
  const s = buildScene([pad('p', 5, 5)], { colors: COLORS });
  assert.equal(s.count, 12, `площадка с отверстием: 12 вершин (got ${s.count})`);
}
{
  // текст и размеры пропускаются — их рисует обычный canvas
  const text: TextE = { id: 'x', kind: 'text', x: 0, y: 0, size: 2, th: 0.2, rot: 0, text: 'X', mirror: false, layer: 's1' };
  const s = buildScene([text, track('t', [[0, 0], [1, 0]])], { colors: COLORS });
  assert.equal(s.count, 18, 'текст не попал в сцену');
}
{
  // скрытый слой не рисуется; «оба слоя» (площадки) — только при скрытии обоих
  const ents: Entity[] = [track('t', [[0, 0], [1, 0]], 'k1'), pad('p', 0, 0, 0)];
  const s1 = buildScene(ents, { hidden: new Set(['k1']), colors: COLORS });
  assert.equal(s1.count, 6, 'дорожка на скрытом K1 исчезла, площадка осталась');
  const s2 = buildScene(ents, { hidden: new Set(['k1', 'k2']), colors: COLORS });
  assert.equal(s2.count, 0, 'при скрытии обоих слоёв площадки тоже скрыты');
}
{
  // объекты, скрытые в панели «Объекты» (id вида «comp:idx»), не рисуются
  const s = buildScene([track('comp:0', [[0, 0], [1, 0]]), track('t', [[0, 0], [1, 0]])], {
    skip: new Set(['comp']), colors: COLORS,
  });
  assert.equal(s.count, 18, 'скрытая деталь пропущена, соседняя дорожка на месте');
}
{
  // порядок документа сохраняется (важно для перекрытий)
  const a = pad('a', 0, 0, 0), b = pad('b', 0, 0, 0);
  const s = buildScene([a, b], { colors: COLORS });
  const colA = cssColorToRgba(COLORS.both);
  assert.equal(s.count, 12, 'две площадки');
  assert(Math.abs(s.verts[8] - colA[0]) < 1e-6, 'первая в батче — первая в документе');
}
{
  assert(circleSegments(0.1) >= 24, 'мелкий круг не меньше 24 сегментов');
  assert(circleSegments(1000) <= 256, 'огромный круг ограничен 256');
  assert.equal(circleSegments(1), circleSegments(1), 'детерминированно');
}

console.log('GLSCENE OK: цвета, триангуляция (дыры, вогнутые), батч-сборка сцены');
