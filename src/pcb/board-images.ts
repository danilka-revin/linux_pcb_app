// Картинки-подложки на рабочем поле (схема подключений, референс для роутинга).
// Как и заметки ревью, картинки намеренно отделены от Entity: они не влияют на
// DRC, Gerber и ЧПУ — существуют только в JSON-проекте и облаке.
import { uid, type BoardImage, type Pt } from './model';
import type { View } from './render';

/** Прозрачность по умолчанию: схема видна, но не перетягивает внимание с меди. */
export const IMAGE_DEFAULT_OP = 0.75;

/** Проверка/миграция картинок из JSON проекта старой или повреждённой схемы. */
export function normalizeBoardImages(raw: unknown): BoardImage[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const images: BoardImage[] = [];
  for (const value of raw) {
    if (!value || typeof value !== 'object') continue;
    const item = value as Partial<BoardImage>;
    if (typeof item.src !== 'string' || !item.src.startsWith('data:image/')) continue;
    // NaN в JSON становится null, а Number(null) === 0 — проверяем исходный тип
    const { x, y, w, h } = item;
    if (typeof x !== 'number' || typeof y !== 'number' || typeof w !== 'number' || typeof h !== 'number') continue;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(w) || !Number.isFinite(h)) continue;
    if (w <= 0.1 || h <= 0.1) continue;
    let id = typeof item.id === 'string' && item.id.trim() ? item.id : uid();
    if (seen.has(id)) id = uid();
    seen.add(id);
    const op = item.op;
    images.push({
      id, x, y, w, h,
      src: item.src,
      op: typeof op === 'number' && Number.isFinite(op) ? Math.min(1, Math.max(0.05, op)) : IMAGE_DEFAULT_OP,
      name: typeof item.name === 'string' ? item.name.slice(0, 120) : undefined,
    });
  }
  return images;
}

/** Прямоугольник картинки в экранных пикселях (с учётом mirror-вида снизу). */
export function imageScreenRect(
  view: View,
  img: Pick<BoardImage, 'x' | 'y' | 'w' | 'h'>,
): { x1: number; y1: number; x2: number; y2: number } {
  const k = view.s * (view.mir ? -1 : 1);
  const ax = view.ox + img.x * k;
  const bx = view.ox + (img.x + img.w) * k;
  const top = view.oy - (img.y + img.h) * view.s;
  const bottom = view.oy - img.y * view.s;
  return {
    x1: Math.min(ax, bx), x2: Math.max(ax, bx),
    y1: Math.min(top, bottom), y2: Math.max(top, bottom),
  };
}

/** Верхняя картинка под экранным курсором (последняя в списке — самая верхняя). */
export function hitBoardImage(
  view: View,
  images: BoardImage[],
  px: number,
  py: number,
): BoardImage | null {
  for (let i = images.length - 1; i >= 0; i--) {
    const r = imageScreenRect(view, images[i]);
    if (px >= r.x1 && px <= r.x2 && py >= r.y1 && py <= r.y2) return images[i];
  }
  return null;
}

/** Экранные координаты углового маркера масштабирования (правый нижний угол). */
export function imageResizeHandle(
  view: View,
  img: Pick<BoardImage, 'x' | 'y' | 'w' | 'h'>,
): Pt {
  return {
    x: view.ox + (img.x + img.w) * view.s * (view.mir ? -1 : 1),
    y: view.oy - img.y * view.s,
  };
}

const HANDLE_HIT_R = 16;

/** Попал ли курсор в угловой маркер масштабирования выбранной картинки. */
export function hitImageResizeHandle(
  view: View,
  img: Pick<BoardImage, 'x' | 'y' | 'w' | 'h'> | null | undefined,
  px: number,
  py: number,
): boolean {
  if (!img) return false;
  const h = imageResizeHandle(view, img);
  return (px - h.x) ** 2 + (py - h.y) ** 2 <= HANDLE_HIT_R ** 2;
}

/**
 * Рисует картинку в мире (мм): холст уже переведён в экранные пиксели, поэтому
 * подстраховываемся матрицей — она корректна и для обычного, и для mirror-вида.
 * Пока битмап не загружен (или в тестах), рисуется пунктирная рамка с именем.
 */
export function drawBoardImage(
  ctx: CanvasRenderingContext2D,
  view: View,
  img: BoardImage,
  bmp: HTMLImageElement | null,
  opts?: { alpha?: number; selected?: boolean; preview?: boolean },
): void {
  const rect = imageScreenRect(view, img);
  const alpha = opts?.alpha ?? img.op ?? IMAGE_DEFAULT_OP;
  ctx.save();
  if (bmp && bmp.complete && bmp.naturalWidth > 0) {
    // базис мировых осей в экранных пикселях: (0,0)→левый нижний угол картинки
    const k = view.s * (view.mir ? -1 : 1);
    const x0 = view.ox + img.x * k;
    const y0 = view.oy - img.y * view.s;
    const dx = view.ox + (img.x + img.w) * k - x0;
    const dy = view.oy - (img.y + img.h) * view.s - y0;
    ctx.globalAlpha = Math.min(1, Math.max(0.02, alpha));
    ctx.transform(dx / img.w, 0, 0, dy / img.h, x0, y0);
    ctx.drawImage(bmp, 0, 0, img.w, img.h);
  } else {
    // битмап ещё грузится (или jsdom): показываем рамку, картинка появится сама
    ctx.globalAlpha = 0.55;
    ctx.strokeStyle = '#8fa3b8';
    ctx.setLineDash([6, 4]);
    ctx.lineWidth = 1.5;
    ctx.strokeRect(rect.x1, rect.y1, rect.x2 - rect.x1, rect.y2 - rect.y1);
    ctx.setLineDash([]);
    if (img.name) {
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = '#8fa3b8';
      ctx.font = '11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(img.name, (rect.x1 + rect.x2) / 2, (rect.y1 + rect.y2) / 2);
    }
  }
  ctx.restore();
  if (opts?.selected || opts?.preview) {
    ctx.save();
    ctx.strokeStyle = '#f0a22e';
    ctx.lineWidth = 2;
    ctx.setLineDash(opts.preview ? [5, 4] : []);
    ctx.strokeRect(rect.x1 - 1, rect.y1 - 1, rect.x2 - rect.x1 + 2, rect.y2 - rect.y1 + 2);
    ctx.setLineDash([]);
    if (opts.selected) {
      // угловой маркер масштабирования
      const h = imageResizeHandle(view, img);
      ctx.fillStyle = '#f0a22e';
      ctx.fillRect(h.x - 6, h.y - 6, 12, 12);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(h.x - 6, h.y - 6, 12, 12);
    }
    ctx.restore();
  }
}

/** Мировой центр картинки — для «прыгнуть к картинке» и отладки. */
export function imagePoint(img: Pick<BoardImage, 'x' | 'y' | 'w' | 'h'>): Pt {
  return { x: img.x + img.w / 2, y: img.y + img.h / 2 };
}

/**
 * Сжимает файл картинки для подложки: сторона не больше 1280px, JPEG на белом
 * фоне — dataURL занимает ~150-300 КБ и помещается в автосохранение проекта.
 */
export function compressImageFile(file: File): Promise<{ src: string; w: number; h: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const k = Math.min(1, 1280 / Math.max(img.width, img.height));
      const cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(img.width * k));
      cv.height = Math.max(1, Math.round(img.height * k));
      const ctx = cv.getContext('2d');
      if (!ctx) { reject(new Error('canvas недоступен')); return; }
      // белый фон: прозрачные участки схемы не должны стать чёрными
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.drawImage(img, 0, 0, cv.width, cv.height);
      resolve({ src: cv.toDataURL('image/jpeg', 0.85), w: cv.width, h: cv.height });
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('не удалось прочитать изображение')); };
    img.src = url;
  });
}

/**
 * Кэш декодированных битмапов по src. В модуле, а не в состоянии: перерисовку
 * запускает владелец (imgTick в App), здесь только обещание загрузки.
 */
const cache = new Map<string, HTMLImageElement>();

export function getImageBitmap(src: string, onLoaded: () => void): HTMLImageElement | null {
  const hit = cache.get(src);
  if (hit) return hit;
  if (typeof Image === 'undefined') return null;
  const img = new Image();
  img.onload = () => onLoaded();
  img.src = src;
  cache.set(src, img);
  return img;
}
