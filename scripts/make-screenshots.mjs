#!/usr/bin/env node
// Реальные скриншоты приложения для README и сайта: скрипт открывает PSBees в
// headless Chromium, загружает настоящую плату (test/fixtures/test1.lay6) и
// снимает те же состояния, что на картинках в assets/screenshots/ — файлы
// перезаписываются на месте (и копия в public/screenshots/ для веб-сервера).
//
// Запуск:
//   npm run dev                      # в отдельном терминале
//   npm i --no-save puppeteer-core @sparticuz/chromium   # один раз
//   node scripts/make-screenshots.mjs [--url http://localhost:5173] [--only name]
//
// Chromium берётся из npm-пакета @sparticuz/chromium (headless, без установки
// браузера). Недостающие системные библиотеки (nss/nspr) распаковываются из
// al2023.tar.br того же пакета.
import { spawnSync } from 'node:child_process';
import { mkdirSync, existsSync, writeFileSync, copyFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const arg = (name, def) => {
  const i = argv.indexOf('--' + name);
  return i === -1 ? def : (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true);
};
const BASE = arg('url', 'http://localhost:5173');
const ONLY = arg('only', null);

// ---------------- headless Chromium ----------------

async function ensureBrowser() {
  const chromium = (await import('@sparticuz/chromium')).default;
  const bin = await chromium.executablePath();
  // системные библиотеки nss/nspr: распаковать al2023 при необходимости
  const libDir = '/tmp/al2023/lib';
  if (!existsSync(join(libDir, 'libnss3.so'))) {
    const zlib = await import('node:zlib');
    const { readFileSync } = await import('node:fs');
    const tarPath = '/tmp/al2023.tar';
    writeFileSync(tarPath, zlib.brotliDecompressSync(
      readFileSync(join(root, 'node_modules/@sparticuz/chromium/bin/al2023.tar.br'))));
    mkdirSync(libDir, { recursive: true });
    spawnSync('tar', ['-xf', tarPath, '-C', '/tmp/al2023'], { stdio: 'inherit' });
  }
  process.env.LD_LIBRARY_PATH = `${libDir}:/tmp${process.env.LD_LIBRARY_PATH ? ':' + process.env.LD_LIBRARY_PATH : ''}`;
  return { chromium, bin };
}

// ---------------- ожидание и действия ----------------

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForApp(page) {
  await page.waitForSelector('.canvas-over', { timeout: 30_000 });
  await page.waitForFunction(() => {
    const cv = document.querySelector('.canvas-base');
    return !!cv && cv.width > 0;
  }, { timeout: 30_000 });
  await sleep(600);
}

async function loadBoard(page) {
  const input = await page.$('input[type="file"][accept*="lay6"]');
  if (!input) throw new Error('не найден input для открытия платы');
  await input.uploadFile(join(root, 'test/fixtures/test1.lay6'));
  await sleep(1200); // загрузка и перерисовка
  await page.click('button[title*="всю плату"]').catch(() => {}); // вписать плату (F)
  await sleep(500);
}

async function newPage(browser, { theme = 'dark' } = {}) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
  await page.evaluateOnNewDocument((th) => {
    try {
      localStorage.setItem('psbees.tour.completed', '1'); // без обучающего тура
      localStorage.setItem('psbees.perf', 'high');        // максимальное качество
      localStorage.setItem('psbees.theme', th);
    } catch { /* приватный режим */ }
  }, theme);
  return page;
}

const SHOTS = {
  // Главный редактор: плата, слои, свойства — тёмная тема
  async 'main-editor-dark'(page) {
    await waitForApp(page);
    await loadBoard(page);
    await sleep(400);
    await page.screenshot({ path: shotPath('main-editor-dark') });
  },

  // То же — светлая тема
  async 'light-theme'(page) {
    await waitForApp(page);
    await loadBoard(page);
    await page.click('button[title="Включить светлую тему"]').catch(() => {});
    await sleep(500);
    await page.screenshot({ path: shotPath('light-theme') });
  },

  // Генератор деталей: строка → footprint
  async 'generator-details'(page) {
    await waitForApp(page);
    await loadBoard(page);
    await page.click('button[title*="Генератор"]'); // открыть панель «Генератор»
    await sleep(600);
    const input = await page.$('input[placeholder*="Опишите деталь"]');
    if (input) {
      await input.click();
      await page.keyboard.type('dip 8 шаг 2.54', { delay: 25 });
    }
    await sleep(1500);
    await page.screenshot({ path: shotPath('generator-details') });
  },

  // Каталог PartReel: поиск деталей (ответ API подменяется — сеть изолирована)
  async 'catalog-partreel'(page) {
    await mockPartReel(page);
    await waitForApp(page);
    await loadBoard(page);
    await page.click('button[title*="Генератор"]'); // открыть левую панель — вкладки появятся
    await sleep(600);
    await clickTab(page, 'Каталог');
    await sleep(600);
    const input = await page.$('input[placeholder*="BME280"]');
    if (input) {
      await input.click();
      await page.keyboard.type('AMS1117', { delay: 25 });
      await page.keyboard.press('Enter');
    }
    await sleep(1500);
    await page.screenshot({ path: shotPath('catalog-partreel') });
  },

  // ЧПУ: предпросмотр проходов фрезеровки
  async 'cnc-preview'(page) {
    await waitForApp(page);
    await loadBoard(page);
    await openMenu(page, 'G-code для фрезерного станка');
    await page.waitForSelector('.cnc-modal', { timeout: 20_000 });
    await sleep(2500); // симуляция проходов
    await page.screenshot({ path: shotPath('cnc-preview') });
  },

  // Автотрассировка: группы соединений
  async 'autoroute-nets'(page) {
    await waitForApp(page);
    await loadBoard(page);
    await page.click('button[title*="Автотрассировка"]').catch(() => {
      return page.keyboard.press('KeyR'); // запасной вариант — хоткей
    });
    await sleep(800);
    await page.screenshot({ path: shotPath('autoroute-nets') });
  },

  // 2D предпросмотр: цвета маски
  async '2d-preview-colors'(page) {
    await waitForApp(page);
    await loadBoard(page);
    await page.click('button[title^="Предпросмотр платы"]'); // SplitBtn: сразу 2D
    await page.waitForSelector('.board-preview-modal', { timeout: 20_000 });
    await clickByText(page, '2D · Sprint Layout');
    await sleep(1800);
    await page.screenshot({ path: shotPath('2d-preview-colors') });
  },

  // 3D предпросмотр: объёмная плата
  async '3d-preview'(page) {
    await waitForApp(page);
    await loadBoard(page);
    await page.click('button[title^="Предпросмотр платы"]');
    await page.waitForSelector('.board-preview-modal', { timeout: 20_000 });
    await clickByText(page, '3D · Объёмный вид');
    await sleep(4000); // сборка Three.js-сцены
    await page.screenshot({ path: shotPath('3d-preview') });
  },

  // Объединённый предпросмотр: вкладки 2D и 3D
  async 'board-preview-both'(page) {
    await waitForApp(page);
    await loadBoard(page);
    await page.click('button[title^="Предпросмотр платы"]');
    await page.waitForSelector('.board-preview-modal', { timeout: 20_000 });
    await sleep(1800);
    await page.screenshot({ path: shotPath('board-preview-both') });
  },
};

function shotPath(name) {
  const dir = join(root, 'assets/screenshots');
  mkdirSync(dir, { recursive: true });
  return join(dir, `${name}.png`);
}

async function clickTab(page, label) {
  const tabs = await page.$$('.lib-tabs button');
  for (const t of tabs) {
    const text = await t.evaluate((el) => el.textContent || '');
    if (text.trim().startsWith(label)) { await t.click(); return; }
  }
  throw new Error(`вкладка «${label}» не найдена`);
}

/** Клик по любой кнопке с текстом (в т.ч. внутри модальных окон). */
async function clickByText(page, text) {
  const el = await page.evaluateHandle((t) => {
    const all = [...document.querySelectorAll('button, [role="menuitem"], [role="tab"]')];
    return all.find((b) => (b.textContent || '').includes(t)) || null;
  }, text);
  const node = el.asElement();
  if (!node) throw new Error(`кнопка «${text}» не найдена`);
  await node.click();
  await sleep(300);
}

/** Пункт меню «…» на тулбаре ищется по тексту (меню раскрывается кликом). */
async function openMenu(page, text) {
  // пункты меню «Экспорт и операции с платой» и «Предпросмотр платы»
  for (const title of ['Экспорт и операции с платой', 'Предпросмотр платы']) {
    const btn = await page.$(`button[title*="${title}"]`);
    if (!btn) continue;
    await btn.click();
    await sleep(400);
    const items = await page.$$('.menu button, [role="menu"] button, .dropdown button, .menu-item');
    for (const it of items) {
      const t = (await it.evaluate((el) => el.textContent || '')) + ' ' + (await it.evaluate((el) => el.title || ''));
      if (t.includes(text)) { await it.click(); return; }
    }
    await page.keyboard.press('Escape');
    await sleep(200);
  }
  // запасной вариант: ищем любую кнопку с нужным текстом
  const byText = await page.evaluateHandle((text) => {
    const all = [...document.querySelectorAll('button, [role="menuitem"]')];
    return all.find((el) => (el.textContent || '').includes(text)) || null;
  }, text);
  const el = byText.asElement();
  if (el) { await el.click(); return; }
  throw new Error(`пункт меню «${text}» не найден`);
}

/** Ответ каталога PartReel — из локального мока (реальный API изолирован). */
async function mockPartReel(page) {
  const results = {
    total: 3, count: 3,
    results: [
      { id: 'ams1117', name: 'AMS1117-3.3', category: 'Стабилизаторы', family: 'SOT-223', manufacturer: 'AMS', keywords: ['ldo', '3.3v'], verified: true, pins: 3 },
      { id: 'ams1117-5', name: 'AMS1117-5.0', category: 'Стабилизаторы', family: 'SOT-223', manufacturer: 'AMS', keywords: ['ldo', '5v'], verified: true, pins: 3 },
      { id: 'ams1117-adj', name: 'AMS1117-ADJ', category: 'Стабилизаторы', family: 'SOT-223', manufacturer: 'AMS', keywords: ['ldo'], verified: false, pins: 3 },
    ],
  };
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    if (req.url().includes('/api/partreel/search') || req.url().includes('/api/modules/search')) {
      req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(results) });
    } else req.continue();
  });
}

// ---------------- запуск ----------------

async function main() {
  const { chromium, bin } = await ensureBrowser();
  const puppeteer = (await import('puppeteer-core')).default;
  const browser = await puppeteer.launch({
    executablePath: bin,
    args: chromium.args,
    headless: true,
    defaultViewport: { width: 1600, height: 1000 },
  });
  const names = ONLY ? [ONLY] : Object.keys(SHOTS);
  for (const name of names) {
    const fn = SHOTS[name];
    if (!fn) { console.log(`нет снимка «${name}», есть: ${Object.keys(SHOTS).join(', ')}`); continue; }
    console.log(`==> ${name}`);
    const page = await newPage(browser);
    try {
      await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60_000 });
      await fn(page);
    } catch (e) {
      console.error(`!! ${name}: ${e.message}`);
      try { await page.screenshot({ path: shotPath(`${name}.FAILED`) }); } catch { /* не удалось */ }
    } finally {
      await page.close().catch(() => {});
    }
  }
  await browser.close();
  // зеркало в public/ для веб-сервера и сайта
  mkdirSync(join(root, 'public/screenshots'), { recursive: true });
  for (const name of Object.keys(SHOTS)) {
    const src = shotPath(name);
    if (existsSync(src)) copyFileSync(src, join(root, 'public/screenshots', `${name}.png`));
  }
  console.log('готово: assets/screenshots/ обновлены');
}

main().catch((e) => { console.error(e); process.exit(1); });
