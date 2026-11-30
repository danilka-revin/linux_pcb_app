// Свободное рисование дорожки стилусом: штрих (сэмплы с нажимом) → примитивы
// Track с шириной от давления пера. Используется в App.tsx при протяжке стилусом
// в режиме «Дорожка»: жест пишет дорожку как кисть, нажим сильнее — шире.
//
// Штрих разбивается на участки одинаковой ширины (квантование нажима по 0.1),
// чтобы не плодить дорожку на каждый сэмпл буфера высокой частоты.

import type { Pt, Track } from './model';
import { uid } from './model';

/** Сэмпл штриха: точка в мире (мм) + нажим 0…1. */
export interface StrokeSample extends Pt {
  pressure: number;
}

/** Ширина дорожки по нажиму: 0.5×…1.5× базовой. */
export function pressureWidth(baseW: number, pressure: number): number {
  return baseW * (0.5 + Math.min(Math.max(pressure, 0), 1));
}

/** Квантование нажима: ступени по 0.1 — не больше десятка дорожек на штрих. */
function pressureBand(p: number): number {
  return Math.round(Math.min(Math.max(p, 0), 1) * 10) / 10;
}

/** Упрощение штриха: отбрасывает точки ближе eps мм к последней оставленной. */
export function simplifyStroke(pts: StrokeSample[], eps = 0.02): StrokeSample[] {
  if (pts.length < 2) return pts.slice();
  const out: StrokeSample[] = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const last = out[out.length - 1];
    if (Math.hypot(pts[i].x - last.x, pts[i].y - last.y) >= eps) out.push(pts[i]);
  }
  out.push(pts[pts.length - 1]); // конец штриха — всегда
  return out;
}

/**
 * Штрих → дорожки: подряд идущие сегменты с одинаковым квантованным нажимом
 * сливаются в одну дорожку. null — если штрих слишком короткий (тап, а не штрих).
 */
export function strokeToTracks(
  samples: StrokeSample[],
  baseW: number,
  layer: Track['layer'],
  opts: { minLen?: number; makeId?: () => string } = {},
): Track[] | null {
  const minLen = opts.minLen ?? 0.05;
  const makeId = opts.makeId ?? uid;
  const pts = simplifyStroke(samples);
  if (pts.length < 2) return null;

  let total = 0;
  for (let i = 1; i < pts.length; i++)
    total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  if (total < minLen) return null;

  const tracks: Track[] = [];
  let cur: Pt[] | null = null;
  let curW = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if (Math.hypot(b.x - a.x, b.y - a.y) < 1e-9) continue;
    const w = pressureWidth(baseW, pressureBand(b.pressure));
    if (cur && Math.abs(curW - w) < 1e-9) {
      cur.push({ x: b.x, y: b.y });
    } else {
      if (cur && cur.length >= 2) tracks.push({ id: makeId(), kind: 'track', pts: cur, w: curW, layer });
      cur = [{ x: a.x, y: a.y }, { x: b.x, y: b.y }];
      curW = w;
    }
  }
  if (cur && cur.length >= 2) tracks.push({ id: makeId(), kind: 'track', pts: cur, w: curW, layer });
  return tracks.length ? tracks : null;
}
