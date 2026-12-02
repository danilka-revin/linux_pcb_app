// DOM-проверка картинок-подложек: фильтрация мусора при загрузке, выбор тапом,
// приоритет объектов под картинкой, перетаскивание, масштаб маркером и кнопками,
// прозрачность, удаление Del и кнопкой. jsdom не умеет canvas и ResizeObserver —
// они подменены заглушками (как в test/objects-dom.tsx).
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: 'http://127.0.0.1/',
  pretendToBeVisual: true,
});
const win = dom.window as unknown as Window & typeof globalThis & Record<string, any>;

const ctx2d = (): unknown => new Proxy({} as Record<string, unknown>, {
  get: (_t, prop) => {
    if (prop === 'measureText') return () => ({ width: 24 });
    if (prop === 'createLinearGradient' || prop === 'createRadialGradient' || prop === 'createPattern')
      return () => ({ addColorStop: () => undefined });
    return () => undefined;
  },
  set: () => true,
});
win.HTMLCanvasElement.prototype.getContext = () => ctx2d() as never;
win.ResizeObserver = class { observe(): void {} unobserve(): void {} disconnect(): void {} } as never;
win.Element.prototype.setPointerCapture = (): void => undefined;
win.Element.prototype.releasePointerCapture = (): void => undefined;
win.fetch = (() => Promise.reject(new Error('офлайн'))) as never;

for (const k of [
  'window', 'document', 'navigator', 'HTMLElement', 'HTMLInputElement', 'Element', 'Node', 'Event',
  'MouseEvent', 'KeyboardEvent', 'CustomEvent', 'localStorage', 'sessionStorage',
  'requestAnimationFrame', 'cancelAnimationFrame', 'getComputedStyle', 'DOMParser', 'Blob',
]) {
  Object.defineProperty(globalThis, k, { value: win[k], configurable: true, writable: true });
}
Object.defineProperty(globalThis, 'ResizeObserver', { value: win.ResizeObserver, configurable: true, writable: true });
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

// 1×1 красный пиксель PNG — настоящий dataURL, как после вставки картинки
const PX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const board = {
  name: 'Тест картинок', w: 200, h: 150,
  entities: [
    { id: 'p1', kind: 'pad', x: 80, y: 80, shape: 'round', size: 1.9, drill: 0.9 },
    // площадка ПОД картинкой: объекты должны выбираться, а не картинка
    { id: 'p2', kind: 'pad', x: 25, y: 15, shape: 'round', size: 1.9, drill: 0.9 },
  ],
  images: [
    { id: 'im1', x: 10, y: 10, w: 40, h: 25, src: PX, op: 0.8, name: 'схема-1.png' },
    { id: 'im2', x: 30, y: 20, w: 40, h: 25, src: PX, op: 0.8, name: 'схема-2.png' },
    // мусор: должен быть отсеян при загрузке
    { id: 'bad', x: 1, y: 1, w: -5, h: 5, src: 'http://not-a-data-url' },
    { id: 'bad2', x: Number.NaN, y: 1, w: 5, h: 5, src: PX },
  ],
};
win.localStorage.setItem('lauaut.autosave', JSON.stringify(board));
win.localStorage.setItem('lauaut.defs', JSON.stringify({ snapOn: false, grid: 1 }));

const React = await import('react');
const { createRoot } = await import('react-dom/client');
const { act } = await import('react');
const App = (await import('../src/App')).default;

const root = createRoot(win.document.getElementById('root')!);
await act(async () => { root.render(React.createElement(App)); });

// --- помощники (как в test/objects-dom.tsx) ---------------------------------
const frame = () => new Promise((r) => win.requestAnimationFrame(() => r(null)));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const over = () => win.document.querySelector('.canvas-over') as unknown as HTMLElement;
const q = (s: string) => win.document.querySelector(s) as unknown as HTMLElement | null;
const qa = (s: string) => [...win.document.querySelectorAll(s)] as unknown as HTMLElement[];
const header = () => q('.props h3')?.textContent ?? '';
const savedDoc = async () => {
  await act(async () => { await wait(750); });
  return JSON.parse(win.localStorage.getItem('lauaut.autosave')!) as typeof board;
};
const cursor = () => {
  const spans = qa('.status > span');
  return {
    x: Number(spans[0].querySelectorAll('b')[0].textContent),
    y: Number(spans[1].querySelectorAll('b')[0].textContent),
  };
};
let a = { x: 0, y: 0 }, sx = 1, sy = 1;
const calib = async () => {
  await act(async () => {
    over().dispatchEvent(new win.MouseEvent('pointermove', { clientX: 0, clientY: 0, bubbles: true }));
    await frame();
  });
  const p0 = cursor();
  await act(async () => {
    over().dispatchEvent(new win.MouseEvent('pointermove', { clientX: 100, clientY: 100, bubbles: true }));
    await frame();
  });
  const p1 = cursor();
  a = p0;
  sx = (p1.x - p0.x) / 100;
  sy = (p0.y - p1.y) / 100;
};
const pointer = async (type: string, wx: number, wy: number) => {
  await act(async () => {
    over().dispatchEvent(new win.MouseEvent(type, {
      clientX: (wx - a.x) / sx, clientY: (a.y - wy) / sy, bubbles: true, cancelable: true,
      button: 0, buttons: type === 'pointerup' ? 0 : 1,
    }));
    await frame();
  });
};
const clickWorld = async (wx: number, wy: number) => {
  await pointer('pointerdown', wx, wy);
  await pointer('pointerup', wx, wy);
};
const key = async (code: string) => {
  await act(async () => {
    win.dispatchEvent(new win.KeyboardEvent('keydown', {
      code, key: code, bubbles: true, cancelable: true,
    }));
    await frame();
  });
};

await calib();

// --- мусор отсеян при загрузке ---------------------------------------------
{
  const d = await savedDoc();
  assert.equal(d.images?.length, 2, `мусорные картинки отсеяны: ${d.images?.length}`);
}

// --- тап по картинке: выбирается, панель на месте ---------------------------
{
  await clickWorld(25, 25);
  assert.ok(q('.img-chip'), 'панель картинки появилась');
  assert.ok(win.document.body.textContent?.includes('схема-1.png'), 'панель показывает имя картинки');
}

// --- объект под картинкой важнее: тап по площадке выбирает площадку --------
{
  await clickWorld(25, 15);
  assert.match(header(), /^Выделено: 1/, `площадка под картинкой выбрана: ${header()}`);
  assert.ok(!q('.img-chip'), 'панель картинки скрыта');
}

// --- перекрытие: верхняя (последняя) картинка выигрывает -------------------
{
  await clickWorld(40, 25);
  assert.ok(win.document.body.textContent?.includes('схема-2.png'), 'верхняя картинка выбрана');
}

// --- перетаскивание картинки -----------------------------------------------
{
  await pointer('pointerdown', 40, 25);
  await pointer('pointermove', 50, 25);
  await pointer('pointerup', 50, 25);
  const d = await savedDoc();
  const im2 = d.images!.find((i) => i.id === 'im2')!;
  assert.ok(Math.abs(im2.x - 40) < 0.01, `картинка сдвинулась: x=${im2.x}`);
  assert.ok(Math.abs(im2.y - 20) < 0.01, `y на месте: y=${im2.y}`);
}

// --- масштаб угловым маркером (пропорции сохраняются) ----------------------
{
  // im2 теперь 40..80 × 20..45 — маркер в правом нижнем углу (80, 20)
  await pointer('pointerdown', 80, 20);
  await pointer('pointermove', 85, 20);
  await pointer('pointerup', 85, 20);
  const d = await savedDoc();
  const im2 = d.images!.find((i) => i.id === 'im2')!;
  assert.ok(Math.abs(im2.w - 45) < 0.01, `ширина по маркеру: ${im2.w}`);
  assert.ok(Math.abs(im2.h - 28) < 0.01, `высота по пропорции: ${im2.h}`);
}

// --- кнопка +25% -----------------------------------------------------------
{
  const btns = qa('.img-chip .btn');
  const plus = btns.find((b) => (b.textContent ?? '').includes('+25%'))!;
  await act(async () => { plus.dispatchEvent(new win.MouseEvent('click', { bubbles: true })); await frame(); });
  const d = await savedDoc();
  const im2 = d.images!.find((i) => i.id === 'im2')!;
  assert.ok(Math.abs(im2.w - 45 * 1.25) < 0.01, `+25%: ${im2.w}`);
}

// --- прозрачность ползунком ------------------------------------------------
{
  const range = q('.img-chip input[type="range"]') as unknown as HTMLInputElement;
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value')!.set!;
    setter.call(range, '40');
    range.dispatchEvent(new win.Event('input', { bubbles: true }));
    await frame();
    range.dispatchEvent(new win.MouseEvent('pointerup', { bubbles: true }));
    await frame();
  });
  const d = await savedDoc();
  const im2 = d.images!.find((i) => i.id === 'im2')!;
  assert.ok(Math.abs((im2.op ?? 0) - 0.4) < 0.01, `прозрачность записана: ${im2.op}`);
}

// --- удаление кнопкой панели ----------------------------------------------
{
  const btns = qa('.img-chip .btn');
  const del = btns.find((b) => (b.textContent ?? '').includes('Удалить'))!;
  await act(async () => { del.dispatchEvent(new win.MouseEvent('click', { bubbles: true })); await frame(); });
  const d = await savedDoc();
  assert.equal(d.images!.length, 1, `кнопкой удалена: ${d.images!.length}`);
  assert.ok(!q('.img-chip'), 'панель скрыта после удаления');
}

// --- удаление клавишей Del -------------------------------------------------
{
  await clickWorld(25, 25);
  assert.ok(q('.img-chip'), 'im1 снова выбрана');
  await key('Delete');
  const d = await savedDoc();
  assert.equal(d.images!.length, 0, `Del удалил картинку: ${d.images!.length}`);
}

// --- сворачивание правой панели свойств -----------------------------------
{
  const tab = q('.side-tab');
  assert.ok(tab, 'язычок сворачивания есть');
  assert.ok(q('.side.right') && !q('.side.right')!.className.includes('side-closed'), 'панель открыта');
  await act(async () => { tab!.dispatchEvent(new win.MouseEvent('click', { bubbles: true })); await frame(); });
  const closed = q('.side.right')!;
  assert.ok(closed.className.includes('side-closed'), 'панель свёрнута (класс)');
  assert.equal(closed.style.width, '0px', 'ширина панели 0');
  assert.equal(q('.side-tab')!.textContent, '‹', 'иконка возврата');
  await act(async () => { q('.side-tab')!.dispatchEvent(new win.MouseEvent('click', { bubbles: true })); await frame(); });
  assert.ok(!q('.side.right')!.className.includes('side-closed'), 'панель развёрнута');
  assert.notEqual(q('.side.right')!.style.width, '0px', 'ширина возвращена');
}

console.log('IMAGES DOM OK: фильтрация, выбор, приоритет объектов, перетаскивание, маркер, +25%, прозрачность, удаление, сворачивание панели');
// порт jsdom/React не даёт процессу завершиться самому — выходим явно
process.exit(0);
