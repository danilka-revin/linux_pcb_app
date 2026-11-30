// Ввод стилуса и пальцев на планшетах (Android, iPad): отклонение ладони,
// нажим стилуса и жесты двумя пальцами (панорама + масштаб щипком).
//
// Модуль не тянет React и DOM: вся логика чистая и тестируется без браузера
// (см. test/stylus.ts). Подключение — через обработчики onPointer* в App.tsx
// (редактор плат) и ui/laser.tsx (редактор чертежей).

/** Как давно должен был «появиться» стилус, чтобы крупные касания считать ладонью, мс. */
export const PALM_WINDOW_MS = 900;

/** Пятно касания (CSS-пиксели), начиная с которого касание при стилусе — ладонь. */
export const PALM_SIZE_PX = 72;

/** Минимальное движение пальца (пиксели), чтобы тап считался перетаскиванием. */
export const TAP_SLOP_PX = 5;

export interface PenTracker {
  /** Момент последнего события стилуса (performance.now(), мс). */
  lastPenMs: number;
  /** Стилус касается холста прямо сейчас. */
  penDown: boolean;
}

export function makePenTracker(): PenTracker {
  return { lastPenMs: -Infinity, penDown: false };
}

interface PointerLike {
  pointerType: string;
  width?: number;
  height?: number;
  buttons?: number;
}

/** Обновить состояние стилуса. Возвращает true, если событие — от стилуса. */
export function notePointer(t: PenTracker, e: PointerLike, now: number): boolean {
  if (e.pointerType !== 'pen') return false;
  t.lastPenMs = now;
  // 1 в buttons — стилус касается; наведение (hover) тоже обновляет окно palm rejection
  t.penDown = (e.buttons ?? 0) !== 0;
  return true;
}

/** Стилус поднят (pointerup/pointercancel). */
export function notePenUp(t: PenTracker): void {
  t.penDown = false;
}

/**
 * Отклонять ли это касание как ладонь.
 *
 * Пока стилус рисует — любые касания (пальцы, ладонь) игнорируются полностью:
 * планшет не отличает подушечку ладони от пальца. Если стилус просто наведён
 * (недавно был), игнорируются только крупные пятна касания — жесты двумя
 * пальцами продолжают работать.
 */
export function isPalmTouch(t: PenTracker, e: PointerLike, now: number): boolean {
  if (e.pointerType !== 'touch') return false;
  if (t.penDown) return true;
  if (now - t.lastPenMs >= PALM_WINDOW_MS) return false;
  return (e.width ?? 0) >= PALM_SIZE_PX || (e.height ?? 0) >= PALM_SIZE_PX;
}

/**
 * Нажим 0…1: стилус отдаёт реальное давление, мышь/палец без поддержки — 0.5.
 * Нулевой нажим у работающего стилуса (дешёвые перья без давления) — тоже 0.5.
 */
export function penPressure(e: { pointerType: string; pressure?: number }): number {
  const p = e.pressure ?? 0;
  if (p > 0) return Math.min(1, p);
  return 0.5;
}

/** Один сэмпл штриха: клиентские координаты + нажим. */
export interface StrokeSample {
  x: number;
  y: number;
  pressure: number;
}

/**
 * Сэмплы из буфера высокой частоты (getCoalescedEvents): стилус опрашивается
 * чаще, чем приходят pointermove, и без буфера штрихи получаются «угловатыми».
 * Если буфера нет — одно событие как есть.
 */
export function coalescedSamples(e: {
  getCoalescedEvents?: () => Array<{ clientX: number; clientY: number; pressure?: number; pointerType: string }>;
  clientX: number;
  clientY: number;
  pressure?: number;
  pointerType: string;
}): StrokeSample[] {
  let events: Array<{ clientX: number; clientY: number; pressure?: number; pointerType: string }> = [];
  try {
    events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
  } catch { /* старые браузеры */ }
  const list = events.length ? events : [e];
  return list.map((ev) => ({ x: ev.clientX, y: ev.clientY, pressure: penPressure(ev) }));
}

// ---------------- жесты двумя пальцами ----------------

export interface GestureFrame {
  /** Центроид пальцев, клиентские координаты. */
  cx: number;
  cy: number;
  /** Расстояние между первыми двумя пальцами (≥1, чтобы не делить на ноль). */
  dist: number;
}

export interface View2D {
  s: number;   // пикселей на мм
  ox: number;
  oy: number;
}

/**
 * Отслеживание пальцев на холсте: жест начинается со второго пальца
 * (панорама центроидом + масштаб расстоянием между пальцами).
 *
 * После жеста оставшийся палец не должен «дорисовывать» — пока все пальцы не
 * подняты, действует residue (жест-остаток), и инструменты молчат.
 */
export class TwoFingerGesture {
  private pts = new Map<number, { x: number; y: number }>();
  private baseFrame: GestureFrame | null = null;
  /** остаток жеста: пальцы ещё на холсте, но жест уже прерван */
  residue = false;

  down(id: number, x: number, y: number): void {
    this.pts.set(id, { x, y });
    if (this.pts.size >= 2 && !this.baseFrame) this.baseFrame = this.frame();
  }

  /** Новая геометрия жеста (null — если жест не активен). */
  move(id: number, x: number, y: number): GestureFrame | null {
    const p = this.pts.get(id);
    if (!p) return null;
    p.x = x;
    p.y = y;
    return this.baseFrame ? this.frame() : null;
  }

  up(id: number): void {
    this.pts.delete(id);
    if (this.pts.size === 0) {
      this.baseFrame = null;
      this.residue = false;
    } else if (this.baseFrame) {
      if (this.pts.size >= 2) {
        // из трёх пальцев поднялся один — продолжаем жест без скачка
        this.baseFrame = this.frame();
      } else {
        this.baseFrame = null;
        this.residue = true;
      }
    }
  }

  /** Жест активен (два и больше пальцев). */
  get active(): boolean { return this.baseFrame !== null; }
  /** Геометрия на момент старта жеста. */
  get base(): GestureFrame | null { return this.baseFrame; }
  get touches(): number { return this.pts.size; }
  has(id: number): boolean { return this.pts.has(id); }

  frame(): GestureFrame {
    let cx = 0, cy = 0;
    for (const p of this.pts.values()) { cx += p.x; cy += p.y; }
    const n = this.pts.size || 1;
    const arr = [...this.pts.values()];
    const dist = arr.length >= 2 ? Math.hypot(arr[0].x - arr[1].x, arr[0].y - arr[1].y) : 1;
    return { cx: cx / n, cy: cy / n, dist: Math.max(dist, 1) };
  }
}

/**
 * Новый вид камеры из жеста: масштаб вокруг центроида.
 * v0 — вид на момент старта жеста, base — геометрия старта, cur — текущая.
 */
export function gestureView(base: GestureFrame, cur: GestureFrame, v0: View2D): View2D {
  const f = Math.min(Math.max(cur.dist / base.dist, 0.02), 50);
  return {
    s: v0.s * f,
    ox: cur.cx - (base.cx - v0.ox) * f,
    oy: cur.cy - (base.cy - v0.oy) * f,
  };
}
