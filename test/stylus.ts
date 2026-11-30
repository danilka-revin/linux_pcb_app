// Стилус и пальцы на планшетах: palm rejection, нажим, жесты щипком,
// штрих стилусом → дорожки с шириной от давления.
import assert from 'node:assert/strict';
import {
  coalescedSamples, gestureView, isPalmTouch, makePenTracker, notePenUp, notePointer,
  PALM_SIZE_PX, PALM_WINDOW_MS, penPressure, TAP_SLOP_PX, TwoFingerGesture,
} from '../src/input/stylus';
import { pressureWidth, simplifyStroke, strokeToTracks, type StrokeSample } from '../src/pcb/freedraw';

// ------------------------------------------------------------- нажим
{
  assert.equal(penPressure({ pointerType: 'pen', pressure: 0.7 }), 0.7, 'стилус отдаёт давление');
  assert.equal(penPressure({ pointerType: 'pen', pressure: 0 }), 0.5, 'дешёвое перо без давления — 0.5');
  assert.equal(penPressure({ pointerType: 'pen', pressure: 1.7 }), 1, 'давление ограничивается единицей');
  assert.equal(penPressure({ pointerType: 'mouse' }), 0.5, 'мышь — половина');
  assert.equal(penPressure({ pointerType: 'touch', pressure: 0.25 }), 0.25, 'палец с поддержкой давления');
}

// ------------------------------------------------------------- palm rejection
{
  const t = makePenTracker();
  // касание без стилуса — обычный ввод
  assert.equal(isPalmTouch(t, { pointerType: 'touch', width: 200, height: 200 }, 1000), false, 'без стилуса касания проходят');

  // стилус рисует: ЛЮБОЕ касание — ладонь
  notePointer(t, { pointerType: 'pen', buttons: 1 }, 2000);
  assert.equal(t.penDown, true, 'стилус нажат');
  assert.equal(isPalmTouch(t, { pointerType: 'touch', width: 10, height: 10 }, 2050), true, 'пока перо пишет, пальцы игнорируются');
  assert.equal(isPalmTouch(t, { pointerType: 'mouse' }, 2050), false, 'мышь не ладонь');

  // перо поднято: крупные касания в окне — ладонь, мелкие (жест щипком) — нет
  notePenUp(t);
  assert.equal(isPalmTouch(t, { pointerType: 'touch', width: PALM_SIZE_PX + 10, height: 40 }, 2200), true, 'крупное пятно после пера — ладонь');
  assert.equal(isPalmTouch(t, { pointerType: 'touch', width: 20, height: 20 }, 2200), false, 'мелкое касание после пера — палец (жесты работают)');

  // окно закрылось — всё как обычно
  const late = 2000 + PALM_WINDOW_MS + 50;
  assert.equal(isPalmTouch(t, { pointerType: 'touch', width: 200, height: 200 }, late), false, 'после окна касания проходят');

  // hover стилуса (buttons=0) обновляет окно, но не блокирует пальцы полностью
  notePointer(t, { pointerType: 'pen', buttons: 0 }, 5000);
  assert.equal(t.penDown, false, 'наведение — не нажатие');
  assert.equal(isPalmTouch(t, { pointerType: 'touch', width: 20, height: 20 }, 5100), false, 'жест щипком при наведённом пере работает');
  assert.equal(isPalmTouch(t, { pointerType: 'touch', width: 120, height: 90 }, 5100), true, 'ладонь при наведённом пере отклоняется');
}

// ------------------------------------------------------------- сэмплы высокой частоты
{
  const ev = { clientX: 10, clientY: 20, pressure: 0.4, pointerType: 'pen' };
  const plain = coalescedSamples(ev);
  assert.equal(plain.length, 1, 'без буфера — один сэмпл');
  assert.equal(plain[0].pressure, 0.4);
  const buffered = coalescedSamples({
    ...ev,
    getCoalescedEvents: () => [
      { clientX: 1, clientY: 1, pressure: 0.2, pointerType: 'pen' },
      { clientX: 2, clientY: 2, pressure: 0.6, pointerType: 'pen' },
    ],
  });
  assert.equal(buffered.length, 2, 'буфер стилуса раскладывается в сэмплы');
  assert.equal(buffered[1].pressure, 0.6);
}

// ------------------------------------------------------------- жест двумя пальцами
{
  const g = new TwoFingerGesture();
  g.down(1, 100, 100);
  assert.equal(g.active, false, 'один палец — не жест');
  g.down(2, 300, 100);
  assert.equal(g.active, true, 'два пальца — жест');
  assert.equal(g.base!.dist, 200, 'базовое расстояние — между пальцами');

  // панорама + масштаб: сблизили пальцы и уехали вправо
  const cur = g.move(1, 200, 100)!;
  assert.equal(cur.dist, 100, 'пальцы сблизились вдвое');
  assert.equal(cur.cx, 250, 'центроид переехал');
  const v = gestureView(g.base!, cur, { s: 8, ox: 40, oy: 400 });
  assert.equal(v.s, 4, 'масштаб уменьшился вдвое');
  // мир под центроидом базы (200,100) не должен уехать: px = ox + wx*s
  const wx = (200 - 40) / 8;
  const wy = (400 - 100) / 8;
  assert(Math.abs(v.ox + wx * v.s - 250) < 1e-9, 'точка под центроидом осталась под центроидом (x)');
  assert(Math.abs(v.oy - wy * v.s - 100) < 1e-9, 'точка под центроидом осталась под центроидом (y)');

  // третий палец: подняли один — жест продолжается без скачка
  g.down(3, 250, 300);
  g.up(1);
  assert.equal(g.active, true, 'с двумя пальцами жест жив');
  g.up(2);
  assert.equal(g.active, false, 'один палец — жест прерван');
  assert.equal(g.residue, true, 'остаток жеста: оставшийся палец не рисует');
  g.up(3);
  assert.equal(g.residue, false, 'все пальцы подняты — остаток снят');
  assert.equal(g.touches, 0);

  // одиночные тапы не оставляют остатка
  g.down(7, 0, 0);
  g.up(7);
  assert.equal(g.residue, false, 'тап не портит состояние');
  assert.equal(TAP_SLOP_PX > 0, true);
}

// ------------------------------------------------------------- штрих → дорожки
{
  // постоянный нажим — одна дорожка
  const flat: StrokeSample[] = [
    { x: 0, y: 0, pressure: 0.5 }, { x: 1, y: 0, pressure: 0.5 }, { x: 2, y: 0, pressure: 0.5 },
  ];
  let id = 0;
  const tracks = strokeToTracks(flat, 0.3, 'k1', { makeId: () => `t${id++}` })!;
  assert.equal(tracks.length, 1, 'одна ширина — одна дорожка');
  assert.equal(tracks[0].pts.length, 3, 'все точки сохранены');
  assert(Math.abs(tracks[0].w - pressureWidth(0.3, 0.5)) < 1e-9, 'ширина от нажима 0.5');

  // нажим меняется — штрих разбивается на участки одинаковой ширины
  const varied: StrokeSample[] = [
    { x: 0, y: 0, pressure: 0.1 }, { x: 1, y: 0, pressure: 0.1 },
    { x: 2, y: 0, pressure: 0.9 }, { x: 3, y: 0, pressure: 0.9 },
    { x: 4, y: 0, pressure: 0.9 },
  ];
  id = 0;
  const runs = strokeToTracks(varied, 0.2, 'k2', { makeId: () => `t${id++}` })!;
  assert.equal(runs.length, 2, 'две зоны давления — две дорожки');
  assert(Math.abs(runs[0].w - pressureWidth(0.2, 0.1)) < 1e-9, 'первая — тонкая');
  assert(Math.abs(runs[1].w - pressureWidth(0.2, 0.9)) < 1e-9, 'вторая — толстая');
  assert.equal(runs[1].pts.length, 4, 'точки второй зоны сохранены (со стыковочной)');
  // зоны стыкуются: конец первой — начало второй
  assert(Math.abs(runs[0].pts[runs[0].pts.length - 1].x - runs[1].pts[0].x) < 1e-9, 'зоны стыкуются');

  // тап, а не штрих — ничего
  assert.equal(strokeToTracks([{ x: 0, y: 0, pressure: 0.5 }, { x: 0.01, y: 0, pressure: 0.5 }], 0.3, 'k1'), null, 'короткий штрих отбрасывается');
  assert.equal(strokeToTracks([{ x: 0, y: 0, pressure: 0.5 }], 0.3, 'k1'), null, 'одна точка — не дорожка');

  // ширина зажимается в [0.5×; 1.5×] базовой
  assert.equal(pressureWidth(1, 0), 0.5);
  assert.equal(pressureWidth(1, 1), 1.5);
  assert.equal(pressureWidth(1, 5), 1.5);
}

// ------------------------------------------------------------- упрощение штриха
{
  const pts: StrokeSample[] = [
    { x: 0, y: 0, pressure: 0.5 }, { x: 0.001, y: 0, pressure: 0.5 },
    { x: 5, y: 0, pressure: 0.5 }, { x: 5.001, y: 0, pressure: 0.5 }, { x: 10, y: 0, pressure: 0.5 },
  ];
  const s = simplifyStroke(pts, 0.01);
  assert.equal(s.length, 3, 'промежуточные дубли отброшены, концы сохранены');
  assert.equal(s[0].x, 0);
  assert.equal(s[2].x, 10);
}

console.log('STYLUS OK: palm rejection, нажим, сэмплы пера, жесты щипком, штрих → дорожки');
