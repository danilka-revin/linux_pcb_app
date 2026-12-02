import { NI } from './ui/widgets';
import { activeClearance, trackClearance, type TrackClearanceViolation } from './pcb/track-clearance';
import { ClearanceExceptions } from './ui/clearance-exceptions';
import { boardShape, boardPath } from './pcb/board-shape';
import { pickTrackNode, terminalPath, trackNodeTerminal, type TrackNodeTerminal } from './pcb/manual-route';
// PSBees — редактор печатных плат для Linux и Windows (аналог Sprint-Layout;
// фирменный стиль «пчелиный»: оса с молнией, золото на графите; тёмная и светлая темы).
import { Fragment, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as M from './pcb/model';
import { expandComp, expandDoc, libElsToEnts } from './pcb/expand';
import { lockedByLayer } from './pcb/locking';
import { drawBoardComment, hitBoardComment, normalizeBoardComments } from './pcb/board-comments';
import {
  compressImageFile, drawBoardImage, getImageBitmap, hitBoardImage, hitImageResizeHandle,
  normalizeBoardImages, IMAGE_DEFAULT_OP,
} from './pcb/board-images';
import { bboxOf as libBBox } from './pcb/footprint';
import { lay6ToDoc, docToLay6, hasLay6Magic, lmkToEnts } from './pcb/lay6';
import {
  addMacro, buildTree, createFolder, exportJSON, folderPath, importJSON, loadStore, makeMacro,
  moveMacro, removeFolder, removeMacro, renameFolder, safeName, saveStore, updateMacro,
  type Macro, type Store,
} from './pcb/userlib';
import { generate } from './pcb/gen';
import {
  expandSelection, groupBBox, groupIndex, groupSelection,
  pruneGroups, remapGroups, renameGroup, ungroupAll, ungroupSelection,
} from './pcb/group';
import {
  bboxArray, CANVAS_UI, COLORS, drawEnt, drawFlat, renderPrint, setCanvasTheme, skippedId, toWorld, zOrdered,
  type ThemeId, type View,
} from './pcb/render';
import { noteFrame, perfDpr } from './perf';
import { usePerfProfile } from './ui/perf';
import {
  cycleGrid, drawGrid, fmtGridFull, gridSummary, nearestRefPts, snapPoint,
  type GridConf,
} from './pcb/grid';
import { productionFiles } from './pcb/gerber';
import { autoroute, clearanceAt, pickEndpoint, endpointOf, routeOptsForLayers, type RouteEnd, type RouteOpts } from './pcb/autoroute';
import {
  deleteNode, insertNode, joinTrackPts, moveTrackNode, nearestOnPts, nodeAction, nodeUnder,
  pickSolderPair, splitTrackAt, trackEndsNear,
} from './pcb/trackedit';
import { copperComponents, type NetRouteVariants, type NetRouteVariant } from './pcb/netroute';
import { computeThermal, thermalColor, type ThermalResult } from './pcb/thermal';
import { repairClearance } from './pcb/drc-repair';
import { fmtOhm, fmtVolt } from './pcb/trackcalc';
import { AutoPlaceDialog, RouteVariantsDialog } from './ui/auto-layout';
import { NetsPanel, NET_COLORS } from './ui/nets';
import { InventoryDialog } from './ui/inventory';
import { StatsDialog } from './ui/stats';
import { ImageImportDialog } from './ui/image-import';
import { alignSnap, collectSnapTagged, nearestSnap, selBBox, type AlignGuide, type SnapKind } from './pcb/snapguide';
import { download, makeZip } from './pcb/zip';
// ввод стилуса/пальцев на планшетах: palm rejection, нажим, жесты щипком
import {
  coalescedSamples, gestureView, isPalmTouch, makePenTracker, notePenUp, notePointer,
  penPressure, TAP_SLOP_PX, TwoFingerGesture,
} from './input/stylus';
import { pressureWidth, strokeToTracks, type StrokeSample } from './pcb/freedraw';
// быстрая отрисовка платы через WebGL: сцена собирается при правке, кадр — один draw call
import { buildScene, GlScene, type Scene } from './pcb/glscene';

// ЧПУ открывают редко; CAM и его интерфейс загружаются по запросу, не при старте редактора.
const CncDialog = lazy(() => import('./ui/cnc').then((m) => ({ default: m.CncDialog })));
// Предпросмотр платы (2D и 3D) — тяжёлый (Three.js), грузим лениво.
const BoardPreviewDialog = lazy(() => import('./ui/board-preview').then((m) => ({ default: m.BoardPreviewDialog })));
// Лазерный редактор развёрток (векторное ядро + Clipper) открывается не всегда —
// поэтому тоже подгружается по запросу, отдельным чанком.
const LaserEditor = lazy(() => import('./ui/laser').then((m) => ({ default: m.LaserEditor })));
// Генератор коробок — самостоятельное окно: открывается из шапки в любом режиме
// и грузится отдельно, чтобы каталог и расчёт шип-паза не тянулись в главный чанк.
const BoxWindow = lazy(() => import('./ui/box-window').then((m) => ({ default: m.BoxWindow })));
import type { BoxApplyPayload } from './ui/box-studio';
// Переключение режимов рабочего пространства: платы / чертежи / 3D.
import { ModeSwitcher, loadWorkspaceMode, saveWorkspaceMode, type WorkspaceMode } from './ui/mode-switcher';
import { Modeling3DView } from './ui/modeling-3d';
import { Ic } from './ui/icons';
import {
  LayersPanel, PropsPanel, TOOLS,
  type Defs, type ToolId,
} from './ui/panels';
// Окно настроек: отдельное (перемещаемое) окно со всеми параметрами программы.
import { SettingsWindow } from './ui/settings';
// Общие настройки программы (автосохранение, вид, экспорт) и конфигурация интерфейса.
import { DEFAULT_PREFS, usePrefs } from './ui/prefs';
// Горячие клавиши настраиваются пользователем (окно настроек → «Горячие клавиши»).
import { comboOf, reverseHotkeys } from './ui/hotkeys';
import {
  DEFAULT_SIDES, LEFT_TAB_NAMES, LEFT_TABS, UI_REV, clampW, loadUi, normalizeSides, saveUi,
  type LeftTabId, type UiState,
} from './ui/uiconf';
import { GenPanel, MacroTree, genSpecText } from './ui/genpanel';
import { CommunityLibraryPanel } from './ui/community-library';
import { GroupsPanel } from './ui/groups';
import { FootprintCatalog, type CatalogSelection } from './ui/catalog';
import {
  AboutDialog, ColorsDialog, ExportDialog, NewBoardDialog, PanelizeDialog, type ExportPngOpts,
} from './ui/dialogs';
import { GridDialog, GridQuickPanel, GridToolbar, gridOf } from './ui/grid';
import { LibPreviewDialog } from './ui/libpreview';
import { applyCustomColors, canvasOverrides, loadCustomColors, saveCustomColors, type CustomColors } from './ui/palette';
import {
  loadUserPresets, mergeUserPresets, normalizeUserPresets, saveUserPresets, type UserPresets,
} from './ui/presets';
import { UiBuilderDialog, useUpdater } from './ui/updater';
import { TourDialog } from './ui/tour';
import {
  CoachOverlay, LearnBar, learnAsked, markLearnAsked, markPracticeDone, nextPracticeId,
  type CoachInput, type PracticeId,
} from './ui/coach';
import { ConfirmDialog, MenuBtn, Modal, SplitBtn } from './ui/widgets';
import { ProgressBar } from './ui/progress';
import { cloudApi, cloudError, CloudError, type CloudProject, type CloudProjectDetail, type ProjectParticipant, type CloudUser } from './cloud/api';
import { mergeDocuments, documentsEqual } from '../scripts/document-merge.mjs';
import { CloudAccountDialog, CloudProjectsDialog, cloudSaveLabel, type CloudSaveState } from './cloud/projects';
import { ProjectVersionsDialog } from './cloud/versions';
import { findOnBoard, type FindHit } from './pcb/find';
import { netLengths, lengthenNet, alignBus, type NetLength } from './pcb/lengths';
import { nextReference, componentRows, metadataPatch, bomCsv, pickPlaceCsv, assemblySvg, type ComponentRow } from './pcb/component-data';
import { panelizeDoc, type PanelizeOptions } from './pcb/panelize';
import { type KicadNetlistImport } from './pcb/kicad-netlist';
import { DrcDialog } from './ui/drc';
import { ThermalPanel } from './ui/thermal';
import { ManufacturingDialog } from './ui/manufacturing';
import { NetlistImportDialog } from './ui/netlist-import';
import { DifferentialPairsDialog } from './ui/differential-pairs';
import { GerberPreviewDialog } from './ui/gerber-preview';
import { FindPanel } from './ui/find';
// История правок состояниями (см. pcb/history.ts): список операций,
// «отменить до операции N» и возврат вперёд одним щелчком.
import { historyRows, makeStep, newHistory, pushStep, stepLabel, undoDepth, type HistStep } from './pcb/history';
// Панель объектов: дерево всего на плате с поиском, скрытием и блокировкой.
import { ObjectPanel } from './ui/objects';
import { CommentsPanel, CommentEditorDialog, type CommentDraft } from './ui/comments';
import { HistoryDialog } from './ui/history';
import { newEntsLabel, type ObjNode } from './pcb/objtree';
import { CopilotFab, CopilotPanel } from './ui/copilot';
import { execCopilot, parseCopilot } from './pcb/copilot';
import { aiReady, loadAiSettings, runAiTurn, summarizeBoard, type AiMsg } from './pcb/ai-agent';
import type { CopilotCmd } from './pcb/copilot';

declare global {
  interface Window {
    psbees?: {
      closeApp: () => void;
    };
  }
}

type ToolId2 = ToolId;

/** Живая полоса прогресса трассировки: процент по вариантам и прошедшее время. */
function RoutingProgress({ text }: { text: string }) {
  const start = useRef(Date.now());
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);
  const m = /Вариант (\d+)\/(\d+)/.exec(text);
  const attempt = m ? Number(m[1]) : 0, total = m ? Number(m[2]) : 0;
  const pct = total ? ((attempt - 1) / total) * 100 : 0;
  const secs = Math.max(0, Math.round((now - start.current) / 1000));
  const time = secs < 60 ? `${secs} с` : `${Math.floor(secs / 60)} мин ${String(secs % 60).padStart(2, '0')} с`;
  return <ProgressBar
    label={text || 'Подготовка трассировки…'}
    pct={pct}
    indeterminate={!total}
    live
    steps={total ? [
      { id: 'prep', label: 'Подготовка сетки и связей', state: 'done' },
      { id: 'search', label: `Перебор вариантов (${attempt}/${total})`, state: 'run', frac: total ? (attempt - 1) / total : 0 },
      { id: 'apply', label: 'Применить разводку одним действием', state: 'wait' },
    ] : undefined}
    meta={<>{m ? `вариант ${attempt} из ${total}` : 'строим карту связей'} · прошло {time}</>}
  />;
}

/** Фирменный логотип (оса с молнией) — значок в шапке. */
function BeeMark({ size = 40 }: { size?: number }) {
  return <img src="/logo.png" alt="" width={size} height={size} draggable={false} />;
}

const THEME_KEY = 'psbees.theme';

function loadTheme(): ThemeId {
  try {
    const t = localStorage.getItem(THEME_KEY);
    if (t === 'light' || t === 'dark') return t;
  } catch { /* приватный режим / SSR */ }
  return 'dark';
}

/** Русские формы множественного числа: [1, 2, 5] → «1 дорожка», «2 дорожки», «5 дорожек» */
function plur(n: number, w: [string, string, string]): string {
  const a = Math.abs(n) % 100, d = Math.abs(n) % 10;
  const f = a > 10 && a < 20 ? 2 : d === 1 ? 0 : d >= 2 && d <= 4 ? 1 : 2;
  return `${n} ${w[f]}`;
}

/** Общий пустой список нарушений: стабильная ссылка для memo-зависимостей. */
const EMPTY_MARKS: TrackClearanceViolation[] = [];

/**
 * Сколько шагов истории отмены хранить. Копия документа — это вся плата целиком,
 * поэтому на очень крупных платах (тысячи примитивов) сто копий съедали память
 * и роняли слабые устройства. Мелкие платы получают полные 100 шагов, крупные —
 * меньше (не ниже 12), чтобы отмена всегда работала и редактор не падал.
 * Значение из настроек («Шагов отмены») перекрывает расчёт; 0 — автоматически.
 */
function historyLimit(doc: M.Doc, depth = 0): number {
  if (depth > 0) return depth;
  const n = doc.entities.length;
  if (n <= 800) return 100;
  return Math.max(12, Math.round(80_000 / n));
}

/** Состояние курсора (пиксели холста, мировые координаты, привязка, модификаторы). */
type CursorState = {
  px: number; py: number; wx: number; wy: number; rx: number; ry: number; alt: boolean; sh: boolean;
};

/**
 * Курсор для «живых» подсказок (DRC под курсором). При ms <= 0 отдаём состояние
 * как есть — профиль «высокий» ничего не теряет. При ms > 0 значение обновляется
 * не чаще, чем раз в ms миллисекунд: подсказка догоняет курсор с задержкой, зато
 * тяжёлая проверка зазоров не выполняется на каждый кадр (важно для слабых машин).
 */
function useLiveCursor(mouse: CursorState, ms: number): CursorState {
  const latest = useRef(mouse);
  latest.current = mouse;
  const [slow, setSlow] = useState(mouse);
  useEffect(() => {
    if (ms <= 0) return;
    setSlow(latest.current);
    const t = window.setInterval(() => {
      setSlow((prev) => (prev === latest.current ? prev : latest.current));
    }, ms);
    return () => window.clearInterval(t);
  }, [ms]);
  return ms > 0 ? slow : mouse;
}

type Draft =
  | { t: 'track'; pts: { x: number; y: number; layer: 'k1' | 'k2' }[] }
  | { t: 'poly'; pts: M.Pt[] }
  | { t: 'line'; p1: M.Pt }
  | { t: 'rect'; p1: M.Pt }
  | { t: 'circle'; c: M.Pt }
  | { t: 'ruler'; pts: M.Pt[] }
  | { t: 'dim'; p1: M.Pt; p2: M.Pt | null };

type Drag =
  | { mode: 'pan'; startPx: { x: number; y: number }; view0: View }
  | { mode: 'move'; startWorld: M.Pt; doc0: M.Doc; moved: boolean; dx: number; dy: number; guides?: AlignGuide[]; statics?: M.Pt[] }
  | { mode: 'marquee'; startWorld: M.Pt; curWorld: M.Pt }
  | { mode: 'node'; entId: string; idx: number; doc0: M.Doc; moved: boolean; startWorld: M.Pt; preview?: M.Pt; cache?: M.Entity }
  | { mode: 'comment'; commentId: string; moved: boolean; startWorld: M.Pt; origin: M.Pt; preview: M.Pt }
  | { mode: 'imgmove'; imgId: string; moved: boolean; startWorld: M.Pt; origin: M.Pt; preview: M.Pt }
  | { mode: 'imgresize'; imgId: string; moved: boolean; startWorld: M.Pt; originW: number; originH: number; previewW: number; previewH: number };

/**
 * Мини-событие нажатия: React-событие приводится к этому виду, чтобы можно было
 * «повторить» нажатие по поднятию пальца (тап-семантика на планшетах: палец
 * выполняет действие по поднятию, когда понятно, что это тап, а не жест).
 */
type DownEvent = {
  clientX: number; clientY: number;
  altKey: boolean; shiftKey: boolean; button: number;
  pointerType: string; pressure: number;
  preventDefault?: () => void;
  capture?: () => void;
};

/** Что писать справа после того, как узел поставлен двойным кликом. */
const NODE_HINT = 'Узел поставлен — тяните его мышью или задайте X/Y справа.';

const AUTOSAVE_KEY = 'lauaut.autosave';
const QUERY_KEY = 'lauaut.genQuery';
const queryKey = (userId?: string) => userId ? `${QUERY_KEY}.${userId}` : QUERY_KEY;
const loadQuery = (userId?: string): string => {
  try {
    return globalThis.localStorage?.getItem(queryKey(userId)) ?? 'dip 8';
  } catch {
    return 'dip 8';
  }
};
const saveQuery = (q: string, userId?: string): void => {
  try {
    globalThis.localStorage?.setItem(queryKey(userId), q);
  } catch {
    /* приватный режим — не страшно */
  }
};

/** Деталь, готовая к установке: сущности + габарит + откуда взялась */
interface Detail {
  name: string;
  ents: M.Entity[];
  bl: [number, number, number, number];
  spec?: string;
  note?: string;
  /** строка генератора, из которой деталь получилась */
  query?: string;
  /** id сохранённой детали (для «обновить») */
  macroId?: string;
}
const DEFS_KEY = 'lauaut.defs';

/** Группы кнопок тулбара, настраиваемые конструктором интерфейса. */
const GROUP_DEFS: { id: string; label: string }[] = [
  { id: 'file', label: 'Файл' },
  { id: 'gen', label: 'Генератор деталей' },
  { id: 'undo', label: 'Отмена / повтор' },
  { id: 'tools', label: 'Инструменты (вертикальный док у холста)' },
  { id: 'group', label: 'Группировка элементов' },
  { id: 'grid', label: 'Сетка и углы' },
  { id: 'layer', label: 'Слой K1 / K2' },
  { id: 'view', label: 'Вид' },
  { id: 'preview', label: 'Предпросмотр 2D/3D' },
  { id: 'about', label: 'Тема и справка' },
];
const GROUP_ORDER: string[] = GROUP_DEFS.map((g) => g.id);
const GROUP_NAMES: Record<string, string> = Object.fromEntries(GROUP_DEFS.map((g) => [g.id, g.label]));

/**
 * Группы, которые нельзя спрятать конструктором интерфейса.
 * Быстрые кнопки обновления и настроек добавляются сразу после undo/redo,
 * поэтому эта группа остаётся на панели даже при пользовательской настройке.
 */
const PINNED_GROUPS: string[] = ['undo'];

/**
 * Инструменты рисования вынесены из верхней панели в вертикальный док у холста
 * (как в Sprint-Layout/KiCad): верхняя панель остаётся в одну строку.
 * Группы дока разделены тонкими линиями: выбор и анализ → медь → графика → прочее.
 */
const TOOL_GROUPS: ToolId2[][] = [
  ['select'],
  ['route', 'probe', 'thermal', 'comment'],
  ['track', 'cut', 'solder', 'pad', 'smd', 'via', 'hole'],
  ['line', 'rect', 'circle', 'fill', 'text'],
  ['ruler', 'dim', 'comp'],
];
/** Цифровые горячие клавиши инструментов (для подсказок) */
const TOOL_KEYS: Partial<Record<ToolId2, string>> = {
  select: '1', track: '2', pad: '3', via: '4', hole: '5',
  line: '6', text: '7', ruler: '8', route: '9', probe: '0', comment: 'C',
  cut: 'X', solder: 'S', dim: 'U', thermal: 'T',
};

const DEFAULT_DEFS: Defs = {
  grid: 1.27,
  gridUnit: 'mm',
  gridStyle: 'dots',
  gridDiv: 1,
  gridMajor: 5,
  gridOx: 0,
  gridOy: 0,
  snapOn: true,
  snapObj: true,
  snapPx: 10,
  showAxes: true,
  angle: '45',
  trackW: 0.6,
  drcClear: 0.2,
  drcEnabled: true,
  cutGap: 2,
  cutPads: false,
  padShape: 'round',
  padSize: 1.9,
  padDrill: 0.9,
  viaSize: 1.8,
  viaDrill: 0.8,
  holeD: 1.0,
  smdW: 1.2,
  smdH: 2.2,
  lineW: 0.25,
  lineLayer: 's1',
  circleW: 0.25,
  circleLayer: 's1',
  rectLayer: 's1',
  rectFilled: false,
  rectTh: 0.25,
  text: 'Текст',
  textSize: 2.5,
  textTh: 0.3,
  textRot: 0,
  textMirror: false,
  textLayer: 's1',
  dimTh: 0.15,
  dimSize: 2.5,
  dimLayer: 's1',
  dimMode: 'aligned',
  copperUm: 35,
  tempRise: 10,
  thermalA: 1,
  rtW: 0.8,
  rtClear: 0.4,
  rtHoleClear: 0.6,
  rtStep: 0.635,
  rtViaCost: 8,
  rtTopMul: 1.5,
  rtAllowTop: true,
  rtNoBridges: false,
  rtAngle: '45',
  rtAutoPad: true,
};

function draftKey(userId?: string): string { return userId ? `psbees.cloud.draft.${userId}` : AUTOSAVE_KEY; }
function openCloudKey(userId: string): string { return `psbees.cloud.open.${userId}`; }
function rememberCloud(userId: string, project: CloudProject | null): void {
  try {
    if (project) sessionStorage.setItem(openCloudKey(userId), JSON.stringify({ id: project.id, version: project.version }));
    else sessionStorage.removeItem(openCloudKey(userId));
  } catch { /* недоступно хранилище вкладки */ }
}
function rememberDraft(userId: string, document: M.Doc): void {
  try { sessionStorage.setItem(draftKey(userId), JSON.stringify(document)); } catch { /* лимит браузера */ }
}

function loadDoc(userId?: string, restore = true): M.Doc {
  if (!restore) return M.newBoard(100, 80, 'Плата');
  try {
    // На общем сервере не пишем приватную плату в общий localStorage компьютера:
    // черновик живёт только в этой вкладке и удаляется при выходе из аккаунта.
    const raw = (userId ? sessionStorage : localStorage).getItem(draftKey(userId));
    if (raw) {
      const d = JSON.parse(raw);
      if (d && Array.isArray(d.entities) && typeof d.w === 'number') {
        const nd = d as M.Doc;
        nd.comments = normalizeBoardComments(nd.comments);
        nd.images = normalizeBoardImages(nd.images);
        if (nd.groups?.length) nd.groups = pruneGroups(nd.groups, new Set(nd.entities.map((e) => e.id)));
        return nd;
      }
    }
  } catch { /* ignore */ }
  return M.newBoard(100, 80, 'Плата');
}

function loadDefs(): Defs {
  try {
    const raw = localStorage.getItem(DEFS_KEY);
    if (raw) return { ...DEFAULT_DEFS, ...JSON.parse(raw) };
  } catch { /* ignore */ }
  return DEFAULT_DEFS;
}

const baseId = (id: string): string => id.split(':')[0];

export default function App({ cloudUser, onLogout }: { cloudUser?: CloudUser; onLogout?: () => Promise<void> } = {}) {
  // ---------------- состояние ----------------
  // Общие настройки программы читаются первыми: от них зависит, восстанавливать
  // ли прошлую плату. Дальше к ним обращаются и обработчики мыши (через prefsRef),
  // поэтому объект настроек не должен попадать в списки зависимостей на каждый кадр.
  const [prefs, setPrefs] = usePrefs();
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const [doc, setDoc] = useState<M.Doc>(() => loadDoc(cloudUser?.id, prefs.restoreDraft));
  const [activeCloud, setActiveCloud] = useState<CloudProject | null>(null);
  const activeCloudRef = useRef<CloudProject | null>(null);
  activeCloudRef.current = activeCloud;
  const syncedCloudDoc = useRef<M.Doc | null>(null);
  const savingCloud = useRef(false);
  const restoreGeneration = useRef(0);
  const [cloudStatus, setCloudStatus] = useState<CloudSaveState>('local');
  const [cloudMessage, setCloudMessage] = useState('');
  const [cloudParticipants, setCloudParticipants] = useState<ProjectParticipant[]>([]);
  const [sel, setSel] = useState<Set<string>>(new Set());
  // мини-корзина у холста: подсвечивается, пока объект тащат на неё
  const [trashHot, setTrashHot] = useState(false);
  const [tool, setToolRaw] = useState<ToolId2>('select');
  // Выбранный узел одиночной дорожки/полигона в инструменте «Выбор».
  const [editNode, setEditNode] = useState<number | null>(null);
  // сообщения правки узлов / инструментов «Разрыв» и «Пайка» (показываются справа)
  const [trackMsg, setTrackMsg] = useState<{ msg: string; ok: boolean | null }>({ msg: '', ok: null });
  const [draft, setDraft] = useState<Draft | null>(null);
  // ---------------- практическое обучение (src/ui/coach.tsx) ----------------
  // Обучение добровольное: сам редактор урок не запускает — пока уроки не
  // пройдены, под холстом висит полоса «Пройти обучение / Пропустить».
  // run — перезапуск того же урока (рост числа).
  const [practice, setPractice] = useState<{ id: PracticeId; run: number } | null>(null);
  /** полоса «пройти обучение» внизу окна (видна, пока пользователь не ответил) */
  const [learnAsk, setLearnAsk] = useState(false);
  /** сколько раз плату сохраняли: урок «сохрани и экспортируй» ждёт именно это */
  const [savedTick, setSavedTick] = useState(0);
  const [view, setView] = useState<View>({ s: 8, ox: 80, oy: 500, mir: false });
  const [defs, setDefsState] = useState<Defs>(loadDefs);
  const [hidden, setHidden] = useState<Set<M.LayerId>>(new Set());
  const [lockedLayers, setLockedLayers] = useState<Set<M.LayerId>>(new Set());
  // ---------------- панель объектов (src/ui/objects.tsx) ----------------
  // Скрытые объекты холст не рисует, заблокированные — не даёт выбрать мышью.
  // Блокировки — рабочий режим окна, комментарии же хранятся в документе и ревью.
  const [hiddenEnts, setHiddenEnts] = useState<Set<string>>(new Set());
  const [lockedEnts, setLockedEnts] = useState<Set<string>>(new Set());
  const [activeCommentId, setActiveCommentId] = useState<string | null>(null);
  const [commentEdit, setCommentEdit] = useState<CommentDraft | null>(null);
  // картинка-подложка (схема): выбранная картинка и тик перерисовки после загрузки битмапа
  const [activeImageId, setActiveImageId] = useState<string | null>(null);
  const [imgTick, setImgTick] = useState(0);
  // живой предпросмотр прозрачности ползунком; в историю — один раз при отпускании
  const [imgOpPreview, setImgOpPreview] = useState<number | null>(null);
  /** сколько раз открывали поиск по объектам (перевести фокус в строку) */
  const [objFocus, setObjFocus] = useState(0);
  const [activeCu, setActiveCu] = useState<'k1' | 'k2'>('k1');
  const [mouse, setMouse] = useState<CursorState>({ px: -100, py: -100, wx: 0, wy: 0, rx: 0, ry: 0, alt: false, sh: false });
  const [size, setSize] = useState({ w: 640, h: 480 });
  // Профиль качества (адаптивно под устройство, см. src/perf.ts). Смена уровня
  // перерисовывает холсты в другом разрешении и меняет частоту живых подсказок.
  const perfLevel = usePerfProfile();
  // --- генератор деталей и личная библиотека (папки + сохранённые футпринты) ---
  // «что ставим»: снапшот детали (чтобы правка строки не меняла призрак под курсором)
  const [place, setPlace] = useState<Detail | null>(null);
  // деталь, открытая крупным предпросмотром
  const [preview, setPreview] = useState<Detail | null>(null);
  const [query, setQueryRaw] = useState<string>(() => loadQuery(cloudUser?.id));
  const [store, setStore] = useState<Store>(() => loadStore(cloudUser?.id));
  const [libTab, setLibTab] = useState<'gen' | 'lib' | 'catalog' | 'shared'>('gen');
  const [publishingMacroId, setPublishingMacroId] = useState<string | null>(null);
  const [publishingAll, setPublishingAll] = useState(false);
  const [publishProgress, setPublishProgress] = useState<{ done: number; total: number } | null>(null);
  const [libFilter, setLibFilter] = useState('');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  // деталь из библиотеки, которую правим строкой генератора («Обновить»)
  const [editId, setEditId] = useState<string | null>(null);
  const patchStore = useCallback((fn: (s: Store) => Store) => {
    setStore((prev) => {
      const nx = fn(prev);
      saveStore(nx, cloudUser?.id);
      return nx;
    });
  }, [cloudUser]);
  const setQuery = useCallback((q: string) => {
    setQueryRaw(q);
    saveQuery(q, cloudUser?.id);
  }, [cloudUser]);
  // генерация — чистая функция строки: правка любого параметра = правка строки
  const gen = useMemo(() => generate(query), [query]);
  const tree = useMemo(() => buildTree(store, libFilter), [store, libFilter]);
  const detailFromGen = useCallback((macroId?: string): Detail | null => {
    if (!gen.ok || !gen.els || !gen.bl) return null;
    return {
      name: gen.title ?? gen.family?.title ?? 'Деталь',
      ents: libElsToEnts(gen.els),
      bl: gen.bl,
      spec: genSpecText(gen),
      note: gen.notes.join(' '),
      query: gen.query,
      macroId,
    };
  }, [gen]);
  const detailFromMacro = (m: Macro): Detail => ({
    name: m.name,
    ents: m.ents,
    bl: m.bl,
    spec: `${m.ents.length} прим.${m.query ? ' · строка: ' + m.query : ''}`,
    note: m.note,
    query: m.query,
    macroId: m.id,
  });
  const [placeRot, setPlaceRot] = useState(0);
  const [placeSide, setPlaceSide] = useState<'top' | 'bottom'>('top');
  const [pasteTpl, setPasteTpl] = useState<M.Entity[] | null>(null);
  // габарит буфера вставки: один раз на копирование, а не на каждый кадр мыши
  const pasteBB = useMemo(() => (pasteTpl ? M.unionBBox(pasteTpl.map(M.entBBox)) : null), [pasteTpl]);
  const [leftTab, setLeftTab] = useState<LeftTabId>('layers');
  // тема оформления: тёмная (по умолчанию) или светлая, переключается в шапке
  const [theme, setTheme] = useState<ThemeId>(loadTheme);
  // ---------------- режимы рабочего пространства ----------------
  // «Платы» — этот редактор; «Чертежи» — векторный редактор чертежей и развёрток
  // (в духе CorelDRAW, обмен DXF / PDF / EPS / PLT / SVG); «3D моделирование» — в разработке.
  // Плата при переключении не теряется: состояние редактора остаётся в памяти,
  // а черновик — в хранилище браузера.
  const [mode, setModeState] = useState<WorkspaceMode>(loadWorkspaceMode);
  const modeRef = useRef<WorkspaceMode>(mode);
  modeRef.current = mode;
  const setMode = useCallback((next: WorkspaceMode) => {
    setModeState(next);
    saveWorkspaceMode(next);
    if (next !== 'pcb') setDialog(null);
  }, []);
  // кастомные цвета интерфейса (акцент/фон/панели/текст), см. ui/palette
  const [colors, setColorsState] = useState<CustomColors>(loadCustomColors);
  const setColors = useCallback((c: CustomColors) => {
    setColorsState(c);
    saveCustomColors(c);
  }, []);
  // свои пресеты (темы и профили настроек), см. ui/presets
  const [userPresets, setUserPresetsState] = useState<UserPresets>(loadUserPresets);
  const setUserPresets = useCallback((p: UserPresets) => {
    setUserPresetsState(p);
    saveUserPresets(p);
  }, []);
  const [routeMode, setRouteMode] = useState<'pair' | 'nets'>('pair');
  const [activeNet, setActiveNet] = useState<string | null>(null);
  const [routing, setRouting] = useState<string | null>(null);
  const [routeVariants, setRouteVariants] = useState<{ snapshot: M.Doc; variants: NetRouteVariant[] } | null>(null);
  const routeWorker = useRef<Worker | null>(null);
  const docRef = useRef(doc);
  docRef.current = doc;
  useEffect(() => () => {
    routeWorker.current?.terminate();
    cancelAnimationFrame(baseRaf.current);
    cancelAnimationFrame(overRaf.current);
    cancelAnimationFrame(moveRaf.current);
  }, []);
  // развёрнутый список примитивов — один раз на изменение doc.entities, переиспользуется везде
  const expanded = useMemo(() => expandDoc(doc.entities), [doc.entities]);
  const netGeometry = useMemo(() => {
    const ends = new Map<string, RouteEnd>();
    if (tool === 'route' && routeMode === 'nets') for (const e of expanded) {
      const end = endpointOf(e);
      if (end) ends.set(e.id, end);
    }
    return { ends, comp: ends.size ? copperComponents(doc.entities) : new Map<string, string>() };
  }, [expanded, doc.entities, tool, routeMode]);
  // длины цепей — только в режиме групп (там же считается связность меди)
  const netLen = useMemo(() => (routeMode === 'nets'
    ? netLengths(doc.entities, doc.nets ?? [])
    : new Map<string, NetLength>()), [doc.entities, doc.nets, routeMode]);
  const [lenInfo, setLenInfo] = useState<{ msg: string; ok: boolean | null }>({ msg: '', ok: null });
  const [routeA, setRouteA] = useState<RouteEnd | null>(null);
  const [routeMsg, setRouteMsg] = useState<{ msg: string; ok: boolean | null }>({ msg: '', ok: null });
  const [dialog, setDialog] = useState<'new' | 'export' | 'cnc' | 'panelize' | 'about' | 'inventory' | 'stats' | 'imgimport' | 'uib' | 'colors' | 'grid' | 'close' | 'cloud' | 'account' | 'versions' | 'board-preview' | 'autoplace' | 'settings' | 'tour' | 'history' | 'drc' | 'bom' | 'netlist' | 'cam' | 'diffpairs' | null>(null);
  // PCB-помощник («разводка словами»): панель чата и память последних
  // постановок — чтобы «соедини их» знало, о каких деталях речь.
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [copilotFocus, setCopilotFocus] = useState(0);
  const copilotLast = useRef<string[]>([]);
  /** ИИ-режим помощника готов (включён и настроен в «Настройки → ИИ-помощник») */
  const [aiOn, setAiOn] = useState(() => aiReady(loadAiSettings()));
  /** короткие реплики диалога с моделью (контекст, только эта сессия) */
  const aiHistory = useRef<AiMsg[]>([]);
  // подтверждение опасного действия (удаление по настройке «Подтверждать удаление»)
  const [confirmAsk, setConfirmAsk] = useState<{ title: string; text: string; ok: string; onOk: () => void } | null>(null);
  const [boardPreviewTab, setBoardPreviewTab] = useState<'2d' | '3d'>('2d');
  const [uiConf, setUiConf] = useState<UiState>(() => loadUi(GROUP_ORDER, PINNED_GROUPS));
  // сохраняем конфигурацию интерфейса сразу (не autosave через таймаут)
  const persistUi = useCallback((c: UiState) => {
    setUiConf(c);
    saveUi(c);
  }, []);
  // свернуть/развернуть правую панель свойств (кнопки-«язычки» у её края)
  const toggleRight = useCallback((show: boolean) => {
    persistUi({ ...uiConf, sides: normalizeSides({ ...uiConf.sides, showRight: show }) });
  }, [persistUi, uiConf]);
  // версия продукта и SHA сборки (сервер отдаёт /version из dist/version.json)
  const [appVer, setAppVer] = useState<string | null>(null);
  const [productVersion, setProductVersion] = useState<string | null>(null);
  const upd = useUpdater(appVer, !cloudUser && prefs.checkUpdates);
  // «Тест цепи»: подсвеченная электрическая цепь (все связные пятки и дорожки)
  const [probe, setProbe] = useState<{
    entId: string; ents: Set<string>;
    pads: number; smd: number; vias: number; tracks: number;
  } | null>(null);
  // связность меди пересчитывается только в режиме «Тест цепи»
  const probeData = useMemo(() => {
    if (tool !== 'probe') return null;
    return { flat: expanded, comp: copperComponents(doc.entities) };
  }, [expanded, doc.entities, tool]);
  // если инструмент сменили напрямую (установка компонента, импорт макроса) — подсветку снять
  useEffect(() => { if (tool !== 'probe') setProbe(null); }, [tool]);
  // «Тепловизор»: выбранная цепь (ключи связных компонентов + точка клика)
  const [thermal, setThermal] = useState<{ entId: string; keys: string[] } | null>(null);
  const thermalConn = useMemo(() => {
    if (tool !== 'thermal') return null;
    return { flat: expanded, comp: copperComponents(doc.entities) };
  }, [expanded, doc.entities, tool]);
  useEffect(() => { if (tool !== 'thermal') setThermal(null); }, [tool]);
  const thermalResult = useMemo((): ThermalResult | null => {
    if (tool !== 'thermal' || !thermal || !thermalConn) return null;
    return computeThermal(thermalConn.flat, thermalConn.comp, new Set(thermal.keys),
      thermal.entId, defs.thermalA, defs.copperUm, defs.tempRise);
  }, [thermal, thermalConn, tool, defs.thermalA, defs.copperUm, defs.tempRise]);
  useEffect(() => {
    fetch('/version')
      .then((r) => r.json())
      .then((v) => {
        const rawVersion = String(v?.productVersion || '');
        setProductVersion(rawVersion.replace(/^(\d+\.\d+)\.0$/, '$1') || null);
        setAppVer(v && (v.short || v.sha) ? `${v.short}${v.built ? ' от ' + new Date(v.built).toLocaleDateString('ru-RU') : ''}` : null);
      })
      .catch(() => { setAppVer(null); setProductVersion(null); });
  }, []);

  /** состояния платы по порядку: последнее — текущее (см. src/pcb/history.ts) */
  const past = useRef<HistStep[]>(newHistory(doc, 'Плата открыта'));
  /** отменённые состояния: последнее — ближайшее к возврату (Ctrl+Y) */
  const future = useRef<HistStep[]>([]);
  const drag = useRef<Drag | null>(null);
  // ---------------- стилус и пальцы (планшеты) ----------------
  /** Palm rejection: касания ладони игнорируются, пока/после работы стилусом. */
  const palmRef = useRef(makePenTracker());
  /** Жест двумя пальцами: панорама центроидом + масштаб щипком. */
  const gestureRef = useRef(new TwoFingerGesture());
  /** Вид на момент старта жеста (жест считается от него, без накопления ошибки). */
  const gestureView0 = useRef<View | null>(null);
  /**
   * Отложенное нажатие (тап-семантика планшетов): палец выполняет действие по
   * поднятию, когда понятно, что это тап, а не жест/перетаскивание. Стилус в
   * режиме «Дорожка» тоже ждёт: тап — прежняя точка полилинии, протяжка — штрих.
   */
  const pendingTap = useRef<{
    ev: DownEvent; px: number; py: number; moved: boolean; id: number;
  } | null>(null);
  /** Текущий штрих стилусом (свободное рисование дорожки с шириной от нажима). */
  const penStroke = useRef<{ samples: StrokeSample[]; layer: 'k1' | 'k2'; baseW: number } | null>(null);
  // ---------------- быстрый рендер: WebGL-сцена документа ----------------
  // Примитивы платы собираются в вершинный батч при правке (см. pcb/glscene.ts),
  // а панорама/масштаб — это один draw call с новой матрицей вида. Текст и
  // размерные линии остаются обычным canvas поверх. 'psbees.gl' = '0' — старый путь.
  const glRef = useRef<HTMLCanvasElement>(null);
  const glSceneRef = useRef<GlScene | null>(null);
  const glCache = useRef<{ key: [unknown, unknown, unknown, unknown, unknown]; scene: Scene } | null>(null);
  const [glTick, setGlTick] = useState(0);
  const glEnabled = useMemo(() => {
    if (typeof document === 'undefined') return false;
    try { if (localStorage.getItem('psbees.gl') === '0') return false; } catch { /* приватный режим */ }
    return GlScene.available();
  }, []);
  const [dragTick, setDragTick] = useState(0);
  const dragTickRef = useRef(0);
  dragTickRef.current = dragTick;
  const clipboard = useRef<M.Entity[]>([]);
  // группы, целиком попавшие в буфер обмена: вставляются вместе с элементами
  const clipboardGroups = useRef<M.Group[]>([]);
  // группы шаблона вставки (id совпадают с pasteTpl)
  const pasteGroups = useRef<M.Group[]>([]);
  const wrapRef = useRef<HTMLDivElement>(null);
  // слои холста: базовый (сетка + плата + выделение), тест цепи и оверлей (черновики,
  // фантомы, перекрестие). Движение мыши перерисовывает только лёгкий оверлей —
  // дорогая база обновляется, лишь когда меняются плата/вид/слои/выделение.
  const baseRef = useRef<HTMLCanvasElement>(null);
  const probeRef = useRef<HTMLCanvasElement>(null);
  // поиск по плате (Ctrl+Shift+F): подсвечивается выбранный результат
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [findActive, setFindActive] = useState(0);
  const [findFocus, setFindFocus] = useState(0);
  const findRef = useRef<HTMLCanvasElement>(null);
  const thermalRef = useRef<HTMLCanvasElement>(null);
  const findHits = useMemo(() => (findOpen && findQuery.trim() ? findOnBoard(doc, findQuery) : []), [findOpen, findQuery, doc]);
  const findHit: FindHit | null = findOpen ? findHits[findActive] ?? null : null;
  const drcRef = useRef<HTMLCanvasElement>(null);
  const overRef = useRef<HTMLCanvasElement>(null);
  const trashRef = useRef<HTMLDivElement>(null);
  const baseRaf = useRef(0);
  const overRaf = useRef(0);
  // обработка pointermove не чаще кадра (rAF): мышь шлёт события до 125+ Гц
  const moveRaf = useRef(0);
  const moveData = useRef<{
    px: number; py: number; wx: number; wy: number; rx: number; ry: number; alt: boolean; sh: boolean;
  } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const libFileRef = useRef<HTMLInputElement>(null);
  const imgFileRef = useRef<HTMLInputElement>(null);
  const genInputRef = useRef<HTMLDivElement>(null);
  const fitted = useRef(false);
  const selRef = useRef(sel);
  selRef.current = sel;

  const setDefs = useCallback((p: Partial<Defs>) => setDefsState((d) => ({ ...d, ...p })), []);
  /** Слои/объектные замки и скрытие относятся к окну, сбрасываем их при открытии другой платы. */
  const resetBoardViewFlags = useCallback(() => {
    setHidden(new Set()); setLockedLayers(new Set());
    setHiddenEnts(new Set()); setLockedEnts(new Set());
    setActiveCommentId(null); setCommentEdit(null);
  }, []);

  // ---------------- группы элементов (см. src/pcb/group.ts) ----------------
  /** индекс «id элемента → группа»: клик по элементу выбирает всю его группу */
  const groupIdx = useMemo(() => groupIndex(doc.groups), [doc]);
  const entityById = useMemo(() => new Map(doc.entities.map((entity) => [entity.id, entity])), [doc.entities]);
  /** Слойный или объектный замок распространяется на группу целиком. */
  const entityBlocked = useCallback((id: string, objectLocks = lockedEnts, layerLocks = lockedLayers): boolean => {
    const blocked = (memberId: string): boolean => {
      if (objectLocks.has(memberId)) return true;
      const entity = entityById.get(memberId);
      return !!entity && lockedByLayer(entity, layerLocks);
    };
    if (blocked(id)) return true;
    const group = groupIdx.get(id);
    return !!group && group.ids.some(blocked);
  }, [entityById, groupIdx, lockedEnts, lockedLayers]);
  /** Выбирает только целые незаблокированные группы/объекты. */
  const unlockedSelection = useCallback((ids: Iterable<string>, objectLocks = lockedEnts, layerLocks = lockedLayers): Set<string> => {
    const expandedIds = expandSelection(doc.groups, [...ids]);
    const out = new Set<string>();
    for (const id of expandedIds) if (!entityBlocked(id, objectLocks, layerLocks)) out.add(id);
    return out;
  }, [doc.groups, entityBlocked, lockedEnts, lockedLayers]);
  /** группы, которых касается текущее выделение */
  const selGroups = useMemo((): M.Group[] => {
    const out: M.Group[] = [];
    for (const id of sel) {
      const g = groupIdx.get(id);
      if (g && !out.some((x) => x.id === g.id)) out.push(g);
    }
    return out;
  }, [sel, groupIdx]);
  /** группа текущего выделения, если всё выделенное лежит в одной группе */
  const selGroup = selGroups.length === 1 ? selGroups[0] : null;
  /** выделено два элемента и больше — их можно связать в группу */
  const canGroupSel = sel.size >= 2;
  /** сколько групп на плате (для подписи в колонке «Слои») */
  const groupCount = (doc.groups ?? []).length;

  // ---------------- история ----------------
  // Состояния платы по порядку (см. src/pcb/history.ts): последний элемент
  // «past» — текущий документ, «future» — отменённые состояния для повтора.
  // Список, а не пара стеков «до/после», нужен окну «История правок»: там видно
  // все операции и можно отменить сразу до нужной.
  const commit = useCallback((next: M.Doc, label?: string) => {
    past.current = pushStep(
      past.current, makeStep(next, label),
      historyLimit(next, prefsRef.current.historyDepth),
    );
    future.current = [];
    setDoc(next);
  }, []);

  /** Новая история — открыли другой документ (файл, облако, новая плата). */
  const resetHistory = useCallback((d: M.Doc, label?: string) => {
    past.current = newHistory(d, label);
    future.current = [];
  }, []);

  const pruneSel = useCallback((d: M.Doc) => {
    const ids = new Set(d.entities.map((e) => e.id));
    setSel((s) => new Set([...s].filter((id) => ids.has(id))));
  }, []);

  /** Переход истории к другому состоянию: чистим всё, что зависит от геометрии. */
  const applyHistoryDoc = useCallback((d: M.Doc) => {
    setDoc(d);
    pruneSel(d);
    setDraft(null);
    setRouteA(null); setRouteMsg({ msg: '', ok: null });
    // Индекс узла после отмены может указывать на другую геометрию.
    setEditNode(null);
    setTrackMsg({ msg: '', ok: null });
  }, [pruneSel]);

  const undo = useCallback(() => {
    if (past.current.length < 2) return;
    const back = past.current.pop()!;
    future.current = [...future.current, back];
    applyHistoryDoc(past.current[past.current.length - 1].doc);
  }, [applyHistoryDoc]);

  const redo = useCallback(() => {
    const next = future.current.pop();
    if (!next) return;
    past.current = [...past.current, next];
    applyHistoryDoc(next.doc);
  }, [applyHistoryDoc]);

  /**
   * «Отменить до операции N»: возвращаемся к состоянию `step` (номер строки в
   * списке истории), отменяя сразу все операции после него.
   */
  const undoTo = useCallback((step: number) => {
    const target = Math.max(0, Math.min(Math.round(step), past.current.length - 1));
    const moved: HistStep[] = [];
    while (past.current.length - 1 > target) moved.push(past.current.pop()!);
    if (!moved.length) return;
    // future хранит состояния от ближнего к дальнему: первым к возврату — шаг target+1
    future.current = [...future.current, ...moved.reverse()];
    applyHistoryDoc(past.current[past.current.length - 1].doc);
  }, [applyHistoryDoc]);

  /** «Вернуть до операции N»: повторяем отменённые операции до состояния `step`. */
  const redoTo = useCallback((step: number) => {
    const target = Math.max(0, Math.round(step));
    let moved = false;
    while (past.current.length <= target && future.current.length) {
      past.current = [...past.current, future.current.pop()!];
      moved = true;
    }
    if (moved) applyHistoryDoc(past.current[past.current.length - 1].doc);
  }, [applyHistoryDoc]);

  // ---------------- автосохранение ----------------
  // Пишет черновик не сразу, а когда правки прекратились: интервал задаётся
  // в настройках («Интервал автосохранения»), выключить — там же.
  useEffect(() => {
    if (!prefs.autosave) return;
    const t = setTimeout(() => {
      if (docRef.current !== doc) return;
      const ric = (globalThis as any).requestIdleCallback as any;
      const save = () => {
        try { (cloudUser ? sessionStorage : localStorage).setItem(draftKey(cloudUser?.id), JSON.stringify(doc)); } catch { /* ignore */ }
      };
      if (ric) ric(save, { timeout: 1000 });
      else save();
    }, prefs.autosaveMs);
    return () => clearTimeout(t);
  }, [doc, cloudUser, prefs.autosave, prefs.autosaveMs]);
  useEffect(() => {
    try { localStorage.setItem(DEFS_KEY, JSON.stringify(defs)); } catch { /* ignore */ }
  }, [defs]);

  // применяем тему: CSS-переменные на <html> + палитра холста + пользовательские цвета
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    // «Компактный интерфейс» — плотнее шапка, панели и поля (см. styles.css)
    document.documentElement.dataset.compact = prefs.compactUi ? '1' : '0';
    // «Опытный» прячет пояснения по всему интерфейсу (см. styles.css)
    document.documentElement.dataset.mode = prefs.mode;
    setCanvasTheme(theme, canvasOverrides(colors, theme));
    applyCustomColors(colors, theme);
    try { localStorage.setItem(THEME_KEY, theme); } catch { /* ignore */ }
  }, [theme, colors, prefs.compactUi, prefs.mode]);

  // ---------------- размер холста ----------------
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      setSize({ w: el.clientWidth, h: el.clientHeight });
    });
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
    // mode: после возвращения из «Лазерного»/«3D» холст платы создаётся заново —
    // наблюдатель нужно перевесить на новый элемент.
  }, [mode]);

  // ---------------- fit ----------------
  const fit = useCallback((d?: M.Doc) => {
    const dd = d ?? doc;
    const w = Math.max(dd.w, 1), h = Math.max(dd.h, 1);
    const s = M.clamp(Math.min((size.w - 60) / w, (size.h - 60) / h), 0.2, 120);
    setView((v) => ({
      s,
      ox: v.mir ? (size.w + w * s) / 2 : (size.w - w * s) / 2,
      oy: (size.h + h * s) / 2,
      mir: v.mir,
    }));
  }, [doc, size]);

  useEffect(() => {
    if (!fitted.current && size.w > 100) { fitted.current = true; fit(); }
  }, [size, fit]);
  const fitRef = useRef(fit);
  fitRef.current = fit;

  // После обновления страницы безопасно восстанавливаем последний открытый
  // проект. При несовпадении с черновиком вкладки НЕ отправляем его на сервер
  // автоматически: это мог быть изменённый на другом компьютере проект.
  useEffect(() => {
    if (!cloudUser) return;
    let saved: { id: string; version: number } | null = null;
    try {
      const raw = sessionStorage.getItem(openCloudKey(cloudUser.id));
      if (raw) saved = JSON.parse(raw);
    } catch { /* хранилище недоступно */ }
    if (!saved || !/^[0-9a-f-]{36}$/i.test(saved.id)) return;
    const userId = cloudUser.id;
    const generation = restoreGeneration.current;
    let alive = true;
    void cloudApi<{ project: CloudProjectDetail }>(`/projects/${saved.id}`).then(({ project }) => {
      if (!alive || generation !== restoreGeneration.current || activeCloudRef.current) return;
      const incoming = M.cloneDoc(project.document);
      incoming.comments = normalizeBoardComments(incoming.comments);
      incoming.images = normalizeBoardImages(incoming.images);
      let hasDraft = false;
      try { hasDraft = !!sessionStorage.getItem(draftKey(userId)); } catch { /* ignore */ }
      const matches = !hasDraft || JSON.stringify(docRef.current) === JSON.stringify(incoming);
      syncedCloudDoc.current = incoming;
      activeCloudRef.current = project; setActiveCloud(project);
      rememberCloud(userId, project);
      if (matches) {
        setDoc(incoming); rememberDraft(userId, incoming); resetBoardViewFlags();
        setCloudStatus('saved'); setCloudMessage('');
        setTimeout(() => fitRef.current(incoming), 50);
      } else {
        setCloudStatus('conflict');
        setCloudMessage('Черновик этой вкладки отличается от серверной платы. Сохраните копию или загрузите версию с сервера.');
      }
    }).catch((error: unknown) => {
      if (!alive || generation !== restoreGeneration.current) return;
      if (error instanceof CloudError && error.status === 404) rememberCloud(userId, null);
      else { setCloudStatus('error'); setCloudMessage(cloudError(error)); }
    });
    return () => { alive = false; };
  }, [cloudUser, resetBoardViewFlags]);

  // ---------------- сетка и привязка ----------------
  // настройки сетки живут в общих настройках инструментов (defs), см. ui/grid.tsx
  const gridConf: GridConf = useMemo(() => gridOf(defs), [
    defs.grid, defs.gridUnit, defs.gridStyle, defs.gridDiv, defs.gridMajor,
    defs.gridOx, defs.gridOy, defs.snapOn, defs.snapObj, defs.snapPx,
  ]);
  // точки, к которым «прилипает» курсор при привязке к объектам: концы, середины,
  // центры и пересечения строятся один раз при изменении платы, а не на каждый кадр
  const snapPts = useMemo(
    // скрытые в панели «Объекты» примитивы не притягивают курсор: их не видно
    () => (defs.snapOn && defs.snapObj
      ? collectSnapTagged(hiddenEnts.size ? expanded.filter((e) => !skippedId(hiddenEnts, e.id)) : expanded)
      : null),
    [defs.snapOn, defs.snapObj, expanded, hiddenEnts],
  );

  const routePrimitives = expanded;
  const trackTerminal = useCallback((w: M.Pt, fine: boolean) => {
    if (fine) return null;
    const starting = draft?.t !== 'track';
    const tolerance = defs.snapPx / Math.max(view.s, 0.01);
    return pickTrackNode(routePrimitives, w, tolerance, {
      layer: starting ? undefined : activeCu, preferredLayer: activeCu, hidden,
    }) ?? pickEndpoint(routePrimitives, w, tolerance, starting ? undefined : activeCu);
  }, [routePrimitives, draft, activeCu, defs.snapPx, view.s, hidden]);

  const snapPt = useCallback((w: M.Pt, fine: boolean): M.Pt => {
    if (fine) return w;                       // Alt — временно без привязки
    if (!defs.snapOn) return w;
    if (snapPts && snapPts.length) {
      const hit = nearestRefPts(snapPts, w, defs.snapPx / Math.max(view.s, 0.01));
      if (hit) return hit;
    }
    return snapPoint(w, gridConf);
  }, [defs.snapOn, defs.snapPx, snapPts, gridConf, view.s]);

  const constrain = useCallback((from: M.Pt, to: M.Pt): M.Pt => {
    if (defs.angle === 'free') return to;
    const step = defs.angle === '45' ? Math.PI / 4 : Math.PI / 2;
    const dx = to.x - from.x, dy = to.y - from.y;
    const ang = Math.atan2(dy, dx);
    const k = Math.round(ang / step);
    const ux = Math.cos(k * step), uy = Math.sin(k * step);
    const len = dx * ux + dy * uy;
    return { x: from.x + ux * len, y: from.y + uy * len };
  }, [defs.angle]);

  const toPx = useCallback((x: number, y: number): { px: number; py: number } => ({
    px: view.ox + x * view.s * (view.mir ? -1 : 1),
    py: view.oy - y * view.s,
  }), [view]);

  const entVisible = useCallback((e: M.Entity): boolean => {
    if (hiddenEnts.has(e.id)) return false;   // скрыт в панели «Объекты»
    if (e.kind === 'pad' || e.kind === 'via') return !(hidden.has('k1') && hidden.has('k2'));
    if (e.kind === 'hole') return true;
    if (e.kind === 'comp') return expandComp(e).some((c) => entVisible(c));
    return !hidden.has((e as { layer: M.LayerId }).layer);
  }, [hidden, hiddenEnts]);

  /**
   * Объект под курсором. Заблокированные (панель «Объекты») пропускаются —
   * их нельзя ни выбрать, ни сдвинуть; для подсказки их можно запросить
   * отдельно (includeLocked).
   */
  const hitAt = useCallback((p: M.Pt, includeLocked = false): string | null => {
    const tol = 3.5 / view.s + 0.05;
    const ents = doc.entities;
    for (let i = ents.length - 1; i >= 0; i--) {
      const e = ents[i];
      if (!entVisible(e)) continue;
      if (!includeLocked && entityBlocked(e.id)) continue;
      if (e.kind === 'comp') {
        if (expandComp(e).some((c) => M.hitEnt(c, p, tol))) return e.id;
      } else if (M.hitEnt(e, p, tol)) return e.id;
    }
    return null;
  }, [doc, entVisible, view.s, entityBlocked]);

  // ---------------- правка дорожек звеньями (как в Sprint-Layout) ----------------
  /** Узлы видны только у одиночной выбранной дорожки/полигона. */
  const editEnt = useMemo(() => {
    if (tool !== 'select' || sel.size !== 1) return null;
    const e = doc.entities.find((x) => sel.has(x.id));
    return e && (e.kind === 'track' || e.kind === 'poly') ? e : null;
  }, [doc, sel, tool]);
  const selectedNodeOwner = editEnt?.id ?? null;
  // Смена выделенной дорожки/полигона не должна оставлять индекс узла от предыдущего.
  useEffect(() => { setEditNode(null); }, [selectedNodeOwner]);

  /** индекс узла под курсором (квадратики ~7 px) — null, если рядом узлов нет */
  const findNode = useCallback((ent: M.Entity, p: M.Pt): number | null => {
    if (ent.kind !== 'track' && ent.kind !== 'poly') return null;
    return nodeUnder(ent.pts, p, 7 / view.s);
  }, [view.s]);

  /** допуск попадания в дорожку/полигон: половина ширины меди + несколько пикселей */
  const segTol = useCallback((ent: M.Track | M.Poly): number =>
    (ent.kind === 'track' ? ent.w / 2 : 0.15) + 3.5 / view.s + 0.05, [view.s]);

  /**
   * Поставить новый узел на звено: точка клика привязывается к сетке (Alt — без неё)
   * и проецируется на ломаную, поэтому узел всегда лежит ровно на дорожке.
   * Возвращает индекс узла и документ до/после — чтобы в истории это был один шаг.
   */
  const insertNodeAtEnt = useCallback((ent: M.Track | M.Poly, raw: M.Pt, alt: boolean) => {
    const closed = ent.kind === 'poly';
    const near = nearestOnPts(ent.pts, raw, closed);
    if (!near || near.dist > segTol(ent)) return null;
    // сам узел ставим в проекции привязанной точки — попадание проверяем по raw,
    // иначе при крупной сетке клик по дорожке перестал бы работать
    const sp = snapPt(raw, alt);
    const spot = nearestOnPts(ent.pts, sp, closed) ?? near;
    const ins = insertNode(ent.pts, spot.seg, spot.pt);
    const next = M.cloneDoc(doc);
    const t = next.entities.find((x) => x.id === ent.id);
    if (!t || (t.kind !== 'track' && t.kind !== 'poly')) return null;
    t.pts = ins.pts;
    return { idx: ins.idx, next, added: ins.pts.length !== ent.pts.length };
  }, [doc, snapPt, segTol]);

  /** удалить узел (двойной клик / ПКМ / Del / кнопка справа) — одним действием в истории */
  const deleteEditNode = useCallback((entId: string, idx: number) => {
    if (entityBlocked(entId)) return;
    const ent = doc.entities.find((x) => x.id === entId);
    if (!ent || (ent.kind !== 'track' && ent.kind !== 'poly')) return;
    const nx = deleteNode(ent.pts, idx, ent.kind === 'poly');
    if (!nx) {
      setTrackMsg({
        msg: ent.kind === 'poly'
          ? 'У полигона минимум 3 вершины — дальше только удалять целиком.'
          : 'У дорожки минимум 2 узла — снимите выбор узла (Esc) и удалите дорожку (Del).',
        ok: false,
      });
      return;
    }
    const nd = M.cloneDoc(doc);
    const t = nd.entities.find((x) => x.id === entId);
    if (t && (t.kind === 'track' || t.kind === 'poly')) t.pts = nx;
    commit(nd, 'Удалён узел');
    setEditNode(null);
    setTrackMsg({ msg: '', ok: null });
  }, [doc, commit, entityBlocked]);

  /** двигать выбранный узел числами (поля справа) */
  const patchEditNode = useCallback((x: number, y: number) => {
    if (!editEnt || editNode == null || entityBlocked(editEnt.id)) return;
    const nd = M.cloneDoc(doc);
    const t = nd.entities.find((e) => e.id === editEnt.id);
    if (!t || (t.kind !== 'track' && t.kind !== 'poly') || !t.pts[editNode]) return;
    if (t.kind === 'track') moveTrackNode(nd.entities, t.id, editNode, { x, y });
    else t.pts[editNode] = { x, y };
    commit(nd, 'Сдвинут узел');
  }, [doc, commit, editEnt, editNode, entityBlocked]);

  /** «Разрыв»: вырезать зазор под амперметр в точке клика */
  const cutAt = (w: M.Pt) => {
    const hitId = hitAt(w);
    const hit = hitId ? doc.entities.find((e) => e.id === hitId) : undefined;
    if (!hit || hit.kind !== 'track') {
      setTrackMsg({
        msg: !hit
          ? 'Кликните по дорожке — в этом месте появится зазор.'
          : hit.kind === 'comp'
            ? 'Это деталь: разрыв работает только с дорожками на плате.'
            : 'Разрывать можно только дорожки — кликните по дорожке.',
        ok: false,
      });
      return;
    }
    const gap = Math.max(0.2, defs.cutGap);
    const parts = splitTrackAt(hit, w, gap);
    if (!parts) {
      setTrackMsg({ msg: 'Дорожка короче зазора — резать нечего. Уменьшите зазор справа.', ok: false });
      return;
    }
    const nd = M.cloneDoc(doc);
    nd.entities = nd.entities.filter((e) => e.id !== hit.id);
    const born: M.Entity[] = [];
    const faces: M.Pt[] = [];
    if (parts.left) {
      born.push({ id: M.uid(), kind: 'track', pts: parts.left, w: hit.w, layer: hit.layer });
      faces.push(parts.left[parts.left.length - 1]);
    }
    if (parts.right) {
      born.push({ id: M.uid(), kind: 'track', pts: parts.right, w: hit.w, layer: hit.layer });
      faces.push(parts.right[0]);
    }
    // площадки под провода щупов — на обрезах, смотрящих в зазор
    if (defs.cutPads) for (const f of faces)
      born.push({ id: M.uid(), kind: 'pad', x: f.x, y: f.y, shape: 'round', size: defs.padSize, drill: defs.padDrill });
    nd.entities.push(...born);
    // куски наследуют группу разрезанной дорожки
    const bornTracks = born.filter((e) => e.kind === 'track').map((e) => e.id);
    if (nd.groups) nd.groups = nd.groups.map((g) => (g.ids.includes(hit.id)
      ? { ...g, ids: g.ids.flatMap((id) => (id === hit.id ? bornTracks : [id])) }
      : g));
    nd.groups = pruneGroups(nd.groups, new Set(nd.entities.map((e) => e.id)));
    commit(nd, 'Разрыв дорожки');
    setSel(new Set(born.map((e) => e.id)));
    setTrackMsg({
      msg: `Разрыв готов: зазор ${M.fmt(gap)} мм, кусков: ${bornTracks.length}. Цепляйте амперметр; запаять обратно — инструмент «Пайка» (S).`,
      ok: true,
    });
  };

  /** «Пайка»: соединить два ближайших конца разных дорожек на одном слое */
  const solderAt = (w: M.Pt) => {
    const radius = Math.max(3, defs.cutGap);
    const ends = trackEndsNear(doc.entities.filter(entVisible), w, radius);
    const pair = pickSolderPair(ends);
    if (!pair) {
      const layers = new Set(ends.map((e) => e.ent.layer));
      setTrackMsg({
        msg: ends.length < 2
          ? 'Рядом нет двух концов дорожек — кликните прямо по зазору.'
          : layers.size > 1
            ? 'Ближайшие концы на разных слоях (K1/K2) — спаять можно только один слой.'
            : 'Ближайшие концы принадлежат одной дорожке — нужны концы разных дорожек.',
        ok: false,
      });
      return;
    }
    const [a, b] = pair;
    const pts = joinTrackPts(a.ent, a.end, b.ent, b.end);
    const nd = M.cloneDoc(doc);
    const dead = new Set([a.ent.id, b.ent.id]);
    nd.entities = nd.entities.filter((e) => !dead.has(e.id));
    const merged: M.Track = { id: M.uid(), kind: 'track', pts, w: a.ent.w, layer: a.ent.layer };
    nd.entities.push(merged);
    // спаянная дорожка остаётся в группе, если куски были в группах
    if (nd.groups) {
      const ga = nd.groups.find((g) => g.ids.includes(a.ent.id));
      const gb = nd.groups.find((g) => g.ids.includes(b.ent.id));
      const keep = ga && gb && ga.id === gb.id ? ga.id : (ga ?? gb)?.id;
      nd.groups = nd.groups.map((g) => ({ ...g, ids: g.ids.filter((id) => !dead.has(id)) }));
      if (keep) nd.groups = nd.groups.map((g) => (g.id === keep ? { ...g, ids: [...g.ids, merged.id] } : g));
    }
    nd.groups = pruneGroups(nd.groups, new Set(nd.entities.map((e) => e.id)));
    commit(nd, 'Пайка дорожек');
    setSel(new Set([merged.id]));
    const added = Math.hypot(a.pt.x - b.pt.x, a.pt.y - b.pt.y);
    setTrackMsg({ msg: `Запаяно: перемычка ${M.fmt(added)} мм на слое ${a.ent.layer.toUpperCase()}.`, ok: true });
  };

  const addEnts = useCallback((ents: M.Entity[], label?: string) => {
    const nd = M.cloneDoc(doc);
    nd.entities.push(...ents);
    commit(nd, label ?? newEntsLabel(ents));
    // подпись операции видна в списке истории правок
  }, [doc, commit]);

  // ---------------- черновики дорожек/полигонов ----------------
  const commitTrack = useCallback(() => {
    const d = draft;
    if (!d || d.t !== 'track') return;
    // убрать подряд идущие дубликаты (одинаковые координаты и слой)
    const pts: { x: number; y: number; layer: 'k1' | 'k2' }[] = [];
    for (const p of d.pts) {
      const last = pts[pts.length - 1];
      if (last && Math.hypot(last.x - p.x, last.y - p.y) < 1e-6 && last.layer === p.layer) continue;
      pts.push(p);
    }
    if (pts.length >= 2) {
      const ents: M.Entity[] = [];
      // разбить по смене слоя, в точках смены — переходы
      const cuts: number[] = [];
      for (let i = 1; i < pts.length; i++)
        if (pts[i].layer !== pts[i - 1].layer) cuts.push(i);
      const bounds: [number, number][] = [];
      let from = 0;
      for (const c of cuts) { bounds.push([from, c]); from = c; }
      bounds.push([from, pts.length - 1]);
      for (const [a, b] of bounds) {
        const seg: M.Pt[] = [];
        for (let i = a; i <= b; i++) {
          const p = pts[i];
          if (!seg.length || Math.hypot(seg[seg.length - 1].x - p.x, seg[seg.length - 1].y - p.y) > 1e-6)
            seg.push({ x: p.x, y: p.y });
          }
        if (seg.length >= 2)
          ents.push({ id: M.uid(), kind: 'track', pts: seg, w: defs.trackW, layer: pts[a].layer });
      }
      for (const i of cuts)
        ents.push({ id: M.uid(), kind: 'via', x: pts[i].x, y: pts[i].y, size: defs.viaSize, drill: defs.viaDrill });
      if (ents.length) addEnts(ents);
    }
    setDraft(null);
  }, [draft, addEnts, defs.trackW, defs.viaSize, defs.viaDrill]);

  const commitPoly = useCallback(() => {
    const d = draft;
    if (!d || d.t !== 'poly') return;
    const pts: M.Pt[] = [];
    for (const p of d.pts) {
      const last = pts[pts.length - 1];
      if (last && Math.hypot(last.x - p.x, last.y - p.y) < 1e-6) continue;
      pts.push(p);
    }
    if (pts.length >= 3)
      addEnts([{ id: M.uid(), kind: 'poly', pts, layer: activeCu }]);
    setDraft(null);
  }, [draft, addEnts, activeCu]);

  const finishOrCancel = useCallback(() => {
    if (editNode != null && tool === 'select') { setEditNode(null); setTrackMsg({ msg: '', ok: null }); return; }
    if (tool === 'route' && routeMode === 'nets' && activeNet) { setActiveNet(null); return; }
    if (routeA) { setRouteA(null); setRouteMsg({ msg: '', ok: null }); return; }
    if (draft?.t === 'track') { commitTrack(); return; }
    if (draft?.t === 'poly') { commitPoly(); return; }
    if (draft) { setDraft(null); return; }
    if (pasteTpl) { setPasteTpl(null); return; }
    if (place) { setPlace(null); return; }
    if (probe) { setProbe(null); return; }
    if (thermal) { setThermal(null); return; }
    if (sel.size) { setSel(new Set()); }
    if (activeImageId) { setActiveImageId(null); }
    setTrackMsg({ msg: '', ok: null });
  }, [draft, commitTrack, commitPoly, pasteTpl, place, probe, thermal, sel.size, routeA, activeNet, routeMode, tool, editNode, activeImageId]);

  const setTool = useCallback((t: ToolId2) => {
    if (t !== tool) { finishOrCancel(); setToolRaw(t); }
    setEditNode(null);
    setTrackMsg({ msg: '', ok: null });
    if (t === 'route') setSel(new Set());
  }, [tool, finishOrCancel]);

  const startBranch = useCallback((node: TrackNodeTerminal) => {
    setToolRaw('track');
    setSel(new Set()); setEditNode(null); drag.current = null;
    setActiveCu(node.layers[0]);
    setDefs({ trackW: node.width });
    setDraft({ t: 'track', pts: [{ x: node.x, y: node.y, layer: node.layers[0] }] });
    setTrackMsg({ msg: '', ok: null });
  }, [setDefs]);

  const branchFromSelectedNode = useCallback(() => {
    if (editEnt?.kind === 'track' && editNode != null && editEnt.pts[editNode])
      startBranch(trackNodeTerminal(editEnt, editNode));
  }, [editEnt, editNode, startBranch]);

  // ---------------- операции с выделением ----------------
  const selBbox = useCallback((ids: Iterable<string> = selRef.current): [number, number, number, number] | null => {
    const allowed = unlockedSelection(ids);
    const list = doc.entities.filter((e) => allowed.has(e.id)).map(M.entBBox);
    return list.length ? M.unionBBox(list) : null;
  }, [doc, unlockedSelection]);

  const rotateSel = useCallback(() => {
    const ids = unlockedSelection(selRef.current);
    const b = selBbox(ids);
    if (!b || !ids.size) return;
    const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
    const nd = M.cloneDoc(doc);
    nd.entities.forEach((e) => { if (ids.has(e.id)) M.rotateEnt90(e, cx, cy); });
    commit(nd, 'Поворот выделенного');
  }, [doc, commit, selBbox, unlockedSelection]);

  const mirrorSel = useCallback(() => {
    const ids = unlockedSelection(selRef.current);
    const b = selBbox(ids);
    if (!b || !ids.size) return;
    const cx = (b[0] + b[2]) / 2;
    const nd = M.cloneDoc(doc);
    nd.entities.forEach((e) => { if (ids.has(e.id)) M.mirrorEnt(e, cx); });
    commit(nd, 'Перенос на другую сторону');
  }, [doc, commit, selBbox, unlockedSelection]);

  const doDeleteSel = useCallback(() => {
    const ids = unlockedSelection(selRef.current);
    if (!ids.size) return;
    const n = ids.size;
    const nd = M.cloneDoc(doc);
    nd.entities = nd.entities.filter((e) => !ids.has(e.id));
    // группы теряют удалённые элементы; в группе меньше двух элементов смысла нет
    nd.groups = pruneGroups(nd.groups, new Set(nd.entities.map((e) => e.id)));
    commit(nd, n > 1 ? `Удалено объектов: ${n}` : 'Удалён объект');
    setSel(new Set());
    setEditNode(null);
  }, [doc, commit, unlockedSelection]);

  const deleteSel = useCallback(() => {
    const count = unlockedSelection(selRef.current).size;
    if (!count) return;
    // Настройка «Подтверждать удаление»: сначала вопрос, плату трогаем только
    // после ответа — история отмены не замусоривается лишними шагами.
    if (prefsRef.current.confirmDelete) {
      const n = count;
      setConfirmAsk({
        title: 'Удалить выделенное?',
        text: `Будет удалено элементов: ${n}. Действие можно отменить (Ctrl+Z).`,
        ok: 'Удалить',
        onOk: () => { setConfirmAsk(null); doDeleteSel(); },
      });
      return;
    }
    doDeleteSel();
  }, [doDeleteSel, unlockedSelection]);

  const duplicateSel = useCallback(() => {
    const selectedIds = unlockedSelection(selRef.current);
    if (!selectedIds.size) return;
    const nd = M.cloneDoc(doc);
    const clones: M.Entity[] = [];
    const idMap = new Map<string, string>();
    for (const e of nd.entities) {
      if (selectedIds.has(e.id)) {
        const c = JSON.parse(JSON.stringify(e)) as M.Entity;
        c.id = M.uid();
        M.translateEnt(c, defs.grid * 2, defs.grid * 2);
        clones.push(c);
        idMap.set(e.id, c.id);
      }
    }
    nd.entities.push(...clones);
    // копия группы едет вместе с копией элементов
    const extra = remapGroups(doc.groups, idMap, ' (копия)');
    if (extra.length) nd.groups = [...(nd.groups ?? []), ...extra];
    commit(nd, clones.length > 1 ? `Дублировано объектов: ${clones.length}` : 'Дублирован объект');
    setSel(new Set(clones.map((c) => c.id)));
  }, [doc, commit, defs.grid, unlockedSelection]);

  // ---------------- операции с группами ----------------
  /** Связать выделенное в группу (Ctrl+Shift+G). */
  const groupSel = useCallback((): string | null => {
    const r = groupSelection(doc, selRef.current);
    if (!r) return null;
    commit(r.doc, `Связано в группу: ${r.group.name}`);
    setSel(new Set(r.group.ids));
    return r.group.name;
  }, [doc, commit]);

  /** Распустить группу выделенного (Ctrl+Shift+U). */
  const ungroupSel = useCallback((): string[] | null => {
    const r = ungroupSelection(doc, selRef.current);
    if (!r) return null;
    commit(r.doc, `Разгруппировано: ${r.names.join(', ')}`);
    return r.names;
  }, [doc, commit]);

  /** Распустить одну группу из списка слева. */
  const ungroupOne = useCallback((g: M.Group) => {
    const r = ungroupSelection(doc, g.ids);
    if (r) commit(r.doc, `Разгруппировано: ${g.name}`);
  }, [doc, commit]);

  /** Распустить все группы на плате. */
  const ungroupAllGroups = useCallback(() => {
    const r = ungroupAll(doc);
    if (r) commit(r.doc, 'Разгруппировано всё');
  }, [doc, commit]);

  const renameGroupCb = useCallback((groupId: string, name: string) => {
    const nd = renameGroup(doc, groupId, name);
    if (nd) commit(nd, `Группа переименована: ${name}`);
  }, [doc, commit]);

  /** Выделить группу целиком (клик по строке в списке групп). */
  const selectGroup = useCallback((g: M.Group) => {
    const allowed = unlockedSelection(g.ids);
    setSel(allowed);
    if (!allowed.size) setTrackMsg({ msg: 'Группа содержит заблокированный объект или слой: снимите замок, чтобы выбрать и сдвинуть её.', ok: false });
    else setTrackMsg({ msg: '', ok: null });
  }, [unlockedSelection]);

  const nudge = useCallback((dx: number, dy: number) => {
    const ids = unlockedSelection(selRef.current);
    if (!ids.size) return;
    const nd = M.cloneDoc(doc);
    nd.entities.forEach((e) => { if (ids.has(e.id)) M.translateEnt(e, dx, dy); });
    const step = M.fmt(Math.abs(dx || dy), 3);
    commit(nd, `Сдвиг выделенного на ${step} мм`);
  }, [doc, commit, unlockedSelection]);

  const patchEnt = useCallback((id: string, patch: Record<string, unknown>) => {
    if (entityBlocked(id)) return;
    const nd = M.cloneDoc(doc);
    nd.entities = nd.entities.map((e) => (e.id === id ? ({ ...e, ...patch } as M.Entity) : e));
    commit(nd, 'Правка свойств объекта');
  }, [doc, commit, entityBlocked]);

  const setDocSize = useCallback((w: number, h: number) => {
    const nd = M.cloneDoc(doc);
    const outline = nd.entities.find(
      (e) => e.kind === 'rect' && e.layer === 'outline' && !e.filled &&
        Math.abs(e.w - nd.w) < 0.001 && Math.abs(e.h - nd.h) < 0.001,
    );
    nd.w = w; nd.h = h;
    if (outline && outline.kind === 'rect') { outline.w = w; outline.h = h; }
    commit(nd, `Размер платы: ${M.fmt(w)} × ${M.fmt(h)} мм`);
  }, [doc, commit]);

  /**
   * Число слоёв меди платы. Односторонняя плата (1 слой) — вся медь на K2, верхний
   * слой не используется, переходов-«мостов» нет: так делают ЛУТ, фоторезист и
   * одностороннюю фрезеровку. Медь, уже нарисованную на K1, не удаляем — её
   * показывает DRC, чтобы пользователь перенёс дорожки осознанно.
   */
  const setBoardLayers = useCallback((layers: M.CopperLayers) => {
    if (M.boardLayers(doc) === layers) return;
    const nd = M.cloneDoc(doc);
    if (layers === 1) nd.layers = 1; else delete nd.layers;
    const onTop = layers === 1
      ? expandDoc(nd.entities).filter((e) => (e.kind === 'track' || e.kind === 'smd' || e.kind === 'poly') && e.layer === 'k1').length
      : 0;
    commit(nd, layers === 1 ? 'Плата односторонняя: 1 слой меди' : 'Плата двусторонняя: 2 слоя меди');
    setActiveCu('k2');
    setTrackMsg({
      msg: layers === 1
        ? (onTop
          ? `Односторонняя плата. На верхнем слое K1 осталось элементов: ${onTop} — перенесите их на K2, список покажет DRC.`
          : 'Односторонняя плата: медь только на K2, автотрассировка без переходов-«мостов».')
        : 'Плата снова двусторонняя: верхний слой K1 и переходы доступны.',
      ok: layers === 1 ? onTop === 0 : true,
    });
  }, [doc, commit]);

  /**
   * Смена активного слоя меди. На односторонней плате K1 недоступен: иначе рисунок
   * уехал бы на сторону, которую никто не травит.
   */
  const pickCuLayer = useCallback((l: 'k1' | 'k2') => {
    if (l === 'k1' && M.isSingleSided(docRef.current)) {
      setActiveCu('k2');
      setTrackMsg({ msg: 'Односторонняя плата: медь только на K2. Второй слой включается в панели «Слои».', ok: false });
      return;
    }
    setActiveCu(l);
  }, []);

  /** Параметры трассировки: общие настройки → запрет мостов → число слоёв платы. */
  const routeOptsNow = useCallback((): RouteOpts => routeOptsForLayers({
    trackW: defs.rtW, clearance: defs.rtClear, holeClear: defs.rtHoleClear,
    viaSize: defs.viaSize, viaDrill: defs.viaDrill, step: defs.rtStep,
    viaCost: defs.rtViaCost, topMul: defs.rtTopMul,
    allowVias: !defs.rtNoBridges, noBridges: defs.rtNoBridges,
    allowTop: defs.rtAllowTop, angle: defs.rtAngle,
  }, M.boardLayers(doc)), [defs, doc]);

  // ---------------- буфер обмена ----------------
  const copySel = useCallback(() => {
    const ids = unlockedSelection(selRef.current);
    if (!ids.size) return;
    clipboard.current = doc.entities
      .filter((e) => ids.has(e.id))
      .map((e) => JSON.parse(JSON.stringify(e)) as M.Entity);
    // в буфер уходит и группа, если она попала в выделение целиком
    const picked = new Set(clipboard.current.map((e) => e.id));
    clipboardGroups.current = (doc.groups ?? []).filter((g) => g.ids.every((id) => picked.has(id)));
  }, [doc, unlockedSelection]);

  const startPaste = useCallback(() => {
    if (!clipboard.current.length) return;
    const idMap = new Map<string, string>();
    const tpl = clipboard.current.map((e) => {
      const c = JSON.parse(JSON.stringify(e)) as M.Entity;
      c.id = M.uid();
      idMap.set(e.id, c.id);
      return c;
    });
    pasteGroups.current = remapGroups(clipboardGroups.current, idMap);
    setPasteTpl(tpl);
    setSel(new Set());
  }, []);

  const dropPaste = useCallback((at: M.Pt) => {
    if (!pasteTpl) return;
    const bb = M.unionBBox(pasteTpl.map(M.entBBox));
    const dx = at.x - bb[0], dy = at.y - bb[1];
    const clones: M.Entity[] = [];
    const idMap = new Map<string, string>();
    for (const e of pasteTpl) {
      const c = JSON.parse(JSON.stringify(e)) as M.Entity;
      c.id = M.uid();
      M.translateEnt(c, dx, dy);
      clones.push(c);
      idMap.set(e.id, c.id);
    }
    const nd = M.cloneDoc(doc);
    nd.entities.push(...clones);
    const extra = remapGroups(pasteGroups.current, idMap, ' (копия)');
    if (extra.length) nd.groups = [...(nd.groups ?? []), ...extra];
    commit(nd, `Вставлено объектов: ${clones.length}`);
    setSel(new Set(clones.map((c) => c.id)));
    setPasteTpl(null);
  }, [pasteTpl, doc, commit]);

  // ---------------- файл/экспорт ----------------
  const saveFile = useCallback(() => {
    const snapshot = docRef.current;
    const blob = new Blob([JSON.stringify(snapshot, null, 1)], { type: 'application/json' });
    download(`${snapshot.name || 'board'}.laypcb.json`, blob);
    setSavedTick((n) => n + 1);   // урок «сохрани плату» ждёт именно этого
  }, []);

  // На общем сервере локальный файл остаётся резервной копией. Новая плата,
  // импорт и открытие другого проекта ОТВЯЗЫВАЮТ текущий ID: иначе автосейв
  // тихо перезапишет чужую плату новым содержимым.
  const prepareReplace = useCallback((): boolean => {
    if (!cloudUser) return true;
    if (savingCloud.current) { alert('Дождитесь окончания сохранения на сервере.'); return false; }
    const current = activeCloudRef.current, snapshot = docRef.current;
    const localWork = !current && (snapshot.entities.length > 1 || snapshot.name !== 'Плата' || snapshot.w !== 100 || snapshot.h !== 80 || !!snapshot.nets?.length || !!snapshot.comments?.length);
    if ((current && !documentsEqual(snapshot, syncedCloudDoc.current)) || localWork) {
      if (!window.confirm('Текущая плата ещё не сохранена в облаке. Скачать её локальную копию и продолжить?')) return false;
      saveFile();
    }
    restoreGeneration.current++;
    rememberCloud(cloudUser.id, null);
    setActiveCloud(null); activeCloudRef.current = null; syncedCloudDoc.current = null;
    setCloudStatus('local'); setCloudMessage('');
    return true;
  }, [cloudUser, saveFile]);

  const acceptCollaborativeProject = useCallback((serverProject: CloudProjectDetail, localBase?: M.Doc): boolean => {
    const currentProject = activeCloudRef.current;
    if (currentProject?.id === serverProject.id && serverProject.version < currentProject.version) return true;
    const incoming = M.cloneDoc(serverProject.document);
    incoming.comments = normalizeBoardComments(incoming.comments);
    incoming.images = normalizeBoardImages(incoming.images);
    const baseline = localBase ?? syncedCloudDoc.current;
    const local = docRef.current;
    let merged = incoming;
    if (baseline) {
      const result = mergeDocuments(baseline, local, incoming);
      if (!result.ok) {
        activeCloudRef.current = serverProject; setActiveCloud(serverProject);
        setCloudStatus('conflict');
        setCloudMessage(`Изменён один и тот же объект: ${result.conflicts.slice(0, 4).join(', ')}. Скачайте копию или загрузите серверную версию.`);
        return false;
      }
      merged = result.document as M.Doc;
    }
    syncedCloudDoc.current = incoming;
    activeCloudRef.current = serverProject; setActiveCloud(serverProject);
    if (cloudUser) rememberCloud(cloudUser.id, serverProject);
    if (documentsEqual(merged, incoming)) {
      if (!documentsEqual(local, incoming)) setDoc(incoming);
      if (cloudUser) rememberDraft(cloudUser.id, incoming);
      setCloudStatus('saved'); setCloudMessage('');
    } else {
      if (!documentsEqual(local, merged)) setDoc(merged);
      if (cloudUser) rememberDraft(cloudUser.id, merged);
      setCloudStatus('dirty'); setCloudMessage('Изменения объединены; сохраняем общую плату…');
    }
    return true;
  }, [cloudUser]);

  const saveCloud = useCallback(async (): Promise<void> => {
    if (!cloudUser) return;
    const project = activeCloudRef.current;
    if (!project) { setDialog('cloud'); return; }
    if (cloudStatus === 'conflict') throw new CloudError('Сначала скачайте копию или загрузите актуальную версию с сервера.', 409);
    if (savingCloud.current) throw new CloudError('Сохранение уже выполняется.', 409);
    const snapshot = docRef.current;
    const baseDocument = syncedCloudDoc.current ?? snapshot;
    if (documentsEqual(snapshot, baseDocument)) { setCloudStatus('saved'); return; }
    savingCloud.current = true; setCloudStatus('saving'); setCloudMessage('');
    try {
      const { project: updated } = await cloudApi<{ project: CloudProjectDetail }>(`/projects/${project.id}/sync`, 'POST', {
        baseVersion: project.version, baseDocument, document: snapshot,
      });
      const accepted = acceptCollaborativeProject(updated, snapshot);
      if (!accepted) throw new CloudError('Обнаружен конфликт в одном объекте. Сохраните локальную копию или загрузите серверную версию.', 409);
      if (documentsEqual(docRef.current, syncedCloudDoc.current)) rememberDraft(cloudUser.id, syncedCloudDoc.current!);
    } catch (error) {
      setCloudStatus(error instanceof CloudError && error.status === 409 ? 'conflict' : 'error');
      setCloudMessage(cloudError(error));
      throw error;
    } finally { savingCloud.current = false; }
  }, [cloudUser, cloudStatus, acceptCollaborativeProject]);

  // Синхронизация изменений выполняется длинным опросом (сервер отвечает сразу
  // при новой версии) и отдельным heartbeat для списка участников онлайн.
  useEffect(() => {
    if (!cloudUser || !activeCloud?.id) { setCloudParticipants([]); return; }
    const projectId = activeCloud.id;
    const controller = new AbortController();
    let live = true;
    const presenceTick = async () => {
      try {
        const result = await cloudApi<{ participants: ProjectParticipant[] }>(`/projects/${projectId}/presence`, 'POST', {}, controller.signal);
        if (live) setCloudParticipants(result.participants);
      } catch (error) {
        if (!live || controller.signal.aborted) return;
        if (error instanceof CloudError && (error.status === 401 || error.status === 404)) {
          setCloudStatus('error'); setCloudMessage(error.status === 404 ? 'Проект удалён или доступ к нему отозван.' : cloudError(error));
        }
      }
    };
    void presenceTick();
    const heartbeat = window.setInterval(() => void presenceTick(), 15_000);
    const sync = async () => {
      while (live && !controller.signal.aborted) {
        const current = activeCloudRef.current;
        if (!current || current.id !== projectId) break;
        try {
          const result = await cloudApi<import('./cloud/api').SyncResponse>(
            `/projects/${projectId}/sync?since=${current.version}&wait=20`, 'GET', undefined, controller.signal,
          );
          if (!live) break;
          setCloudParticipants(result.participants);
          if (result.project && result.project.version > (activeCloudRef.current?.version ?? 0)) {
            if (savingCloud.current) {
              await new Promise((resolve) => window.setTimeout(resolve, 250));
              continue;
            }
            acceptCollaborativeProject(result.project);
          }
        } catch (error) {
          if (!live || controller.signal.aborted) break;
          if (error instanceof CloudError && (error.status === 401 || error.status === 404)) {
            setCloudStatus('error');
            setCloudMessage(error.status === 404 ? 'Проект удалён или доступ к нему отозван.' : cloudError(error));
            break;
          }
          await new Promise((resolve) => window.setTimeout(resolve, 1500));
        }
      }
    };
    void sync();
    return () => { live = false; controller.abort(); window.clearInterval(heartbeat); };
  }, [cloudUser, activeCloud?.id, acceptCollaborativeProject]);

  // После привязки к проекту плата автоматически уходит на сервер через 1.8 с
  // после последнего изменения. Несовместимые правки одного объекта остаются явными.
  useEffect(() => {
    if (!cloudUser || !activeCloud || documentsEqual(doc, syncedCloudDoc.current) || cloudStatus === 'error' || cloudStatus === 'conflict') return;
    if (!savingCloud.current && cloudStatus !== 'dirty') setCloudStatus('dirty');
    const timer = setTimeout(() => { if (!savingCloud.current) void saveCloud().catch(() => {}); }, 1800);
    return () => clearTimeout(timer);
  }, [cloudUser, activeCloud, doc, cloudStatus, saveCloud]);

  useEffect(() => {
    if (!cloudUser) return;
    const onLeave = (event: BeforeUnloadEvent) => {
      rememberDraft(cloudUser.id, docRef.current);
      const hasLocalWork = !activeCloud && (doc.entities.length > 1 || doc.name !== 'Плата' || !!doc.comments?.length);
      if (savingCloud.current || (activeCloud && !documentsEqual(doc, syncedCloudDoc.current)) || hasLocalWork) {
        event.preventDefault(); event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onLeave);
    return () => window.removeEventListener('beforeunload', onLeave);
  }, [cloudUser, activeCloud, doc]);

  const createCloud = useCallback(async (name: string): Promise<void> => {
    if (!cloudUser || savingCloud.current) throw new CloudError('Дождитесь окончания сохранения на сервере.', 409);
    restoreGeneration.current++;
    const snapshot = docRef.current;
    savingCloud.current = true; setCloudStatus('saving'); setCloudMessage('');
    try {
      const { project } = await cloudApi<{ project: CloudProject }>('/projects', 'POST', { name, document: snapshot });
      const updatedDoc = snapshot.name === project.name ? snapshot : { ...snapshot, name: project.name };
      syncedCloudDoc.current = updatedDoc;
      activeCloudRef.current = project; setActiveCloud(project);
      rememberCloud(cloudUser.id, project);
      const unchangedDuringCreate = documentsEqual(docRef.current, snapshot);
      if (unchangedDuringCreate) {
        if (!documentsEqual(docRef.current, updatedDoc)) setDoc(updatedDoc);
        rememberDraft(cloudUser.id, updatedDoc);
      }
      setCloudStatus(unchangedDuringCreate || documentsEqual(docRef.current, updatedDoc) ? 'saved' : 'dirty');
    } catch (error) {
      setCloudStatus('error'); setCloudMessage(cloudError(error)); throw error;
    } finally { savingCloud.current = false; }
  }, [cloudUser]);

  const loadCloud = useCallback(async (project: CloudProject): Promise<boolean> => {
    if (savingCloud.current) throw new CloudError('Дождитесь окончания сохранения на сервере.', 409);
    const { project: latest } = await cloudApi<{ project: CloudProjectDetail }>(`/projects/${project.id}`);
    if (!prepareReplace()) return false;
    const incoming = M.cloneDoc(latest.document);
    incoming.comments = normalizeBoardComments(incoming.comments);
    incoming.images = normalizeBoardImages(incoming.images);
    resetHistory(incoming, 'Проект загружен из облака');
    setDoc(incoming); syncedCloudDoc.current = incoming;
    setActiveCloud(latest); activeCloudRef.current = latest;
    if (cloudUser) { rememberDraft(cloudUser.id, incoming); rememberCloud(cloudUser.id, latest); }
    setCloudStatus('saved'); setCloudMessage('');
    setSel(new Set()); setDraft(null); setRouteA(null); setActiveNet(null); resetBoardViewFlags();
    setTimeout(() => fit(incoming), 50);
    return true;
  }, [prepareReplace, fit, cloudUser, resetBoardViewFlags]);

  const reloadCloud = useCallback(async (): Promise<boolean> => {
    const project = activeCloudRef.current;
    if (!project) return false;
    return loadCloud(project);
  }, [loadCloud]);

  const renameCloud = useCallback(async (project: CloudProject, name: string): Promise<void> => {
    if (savingCloud.current) throw new CloudError('Дождитесь окончания сохранения на сервере.', 409);
    try {
      const { project: renamed } = await cloudApi<{ project: CloudProject }>(`/projects/${project.id}`, 'PATCH', { name, version: project.version });
      if (activeCloudRef.current?.id === project.id) {
        const currentDoc = docRef.current;
        const wasSynced = documentsEqual(currentDoc, syncedCloudDoc.current);
        const nextDoc = { ...currentDoc, name: renamed.name };
        if (wasSynced) syncedCloudDoc.current = nextDoc;
        setDoc(nextDoc);
        activeCloudRef.current = renamed; setActiveCloud(renamed);
        if (cloudUser) { rememberCloud(cloudUser.id, renamed); rememberDraft(cloudUser.id, nextDoc); }
        setCloudStatus(wasSynced ? 'saved' : 'dirty');
      }
    } catch (error) {
      if (activeCloudRef.current?.id === project.id && error instanceof CloudError && error.status === 409) {
        setCloudStatus('conflict'); setCloudMessage(cloudError(error));
      }
      throw error;
    }
  }, [cloudUser]);

  const deleteCloud = useCallback(async (project: CloudProject): Promise<void> => {
    if (savingCloud.current) throw new CloudError('Дождитесь окончания сохранения на сервере.', 409);
    await cloudApi(`/projects/${project.id}`, 'DELETE', { version: project.version });
    if (activeCloudRef.current?.id === project.id) {
      if (!documentsEqual(docRef.current, syncedCloudDoc.current)) saveFile(); // сохранить несохранённую копию перед отвязкой
      if (cloudUser) { rememberCloud(cloudUser.id, null); rememberDraft(cloudUser.id, docRef.current); }
      setActiveCloud(null); activeCloudRef.current = null; syncedCloudDoc.current = null;
      setCloudStatus('local'); setCloudMessage('');
    }
  }, [saveFile, cloudUser]);

  const logoutCloud = useCallback(async () => {
    if (!onLogout) return;
    if (savingCloud.current) throw new CloudError('Дождитесь окончания сохранения на сервере.', 409);
    if ((activeCloud && !documentsEqual(doc, syncedCloudDoc.current)) || (!activeCloud && (doc.entities.length > 1 || doc.name !== 'Плата' || !!doc.comments?.length))) {
      if (!window.confirm('Есть несохранённая плата. Скачать локальную копию и выйти?')) return;
      saveFile();
    }
    await onLogout();
    if (cloudUser) {
      rememberCloud(cloudUser.id, null);
      try { sessionStorage.removeItem(draftKey(cloudUser.id)); } catch { /* приватный режим */ }
    }
  }, [cloudUser, onLogout, activeCloud, doc, saveFile]);

  const openFile = useCallback((f: File) => {
    f.arrayBuffer().then((ab) => {
      try {
        if (hasLay6Magic(ab)) {
          // Sprint-Layout: .lay6 — плата. Макросы .lmk платой не хранятся:
          // деталь рисует генератор по строке описания (.lmk грузится в библиотеку)
          const { doc: nd, warnings } = lay6ToDoc(ab);
          if (!prepareReplace()) return;
          if (cloudUser) { resetHistory(nd, 'Открыт файл Sprint-Layout'); setDoc(nd); rememberDraft(cloudUser.id, nd); }
          else commit(nd, 'Открыт файл Sprint-Layout');
          setSel(new Set()); resetBoardViewFlags();
          setTimeout(() => fit(nd), 50);
          if (warnings.length)
            alert('Файл Sprint-Layout открыт с замечаниями:\n• ' + warnings.slice(0, 6).join('\n• ') + (warnings.length > 6 ? `\n…и ещё ${warnings.length - 6}` : ''));
          return;
        }
        const d = JSON.parse(new TextDecoder().decode(ab));
        if (!d || !Array.isArray(d.entities) || typeof d.w !== 'number')
          throw new Error('формат');
        const nd = d as M.Doc;
        nd.comments = normalizeBoardComments(nd.comments);
        nd.images = normalizeBoardImages(nd.images);
        nd.entities.forEach((e) => { if (!e.id) e.id = M.uid(); });
        // группы из чужого файла могут ссылаться на отсутствующие элементы
        if (nd.groups?.length) nd.groups = pruneGroups(nd.groups, new Set(nd.entities.map((e) => e.id)));
        if (!prepareReplace()) return;
        if (cloudUser) { past.current = []; future.current = []; setDoc(nd); rememberDraft(cloudUser.id, nd); }
        else commit(nd, 'Открыт проект (JSON)');
        setSel(new Set()); resetBoardViewFlags();
        setTimeout(() => fit(nd), 50);
      } catch {
        alert('Не удалось открыть файл: неверный формат проекта.');
      }
    });
  }, [commit, fit, cloudUser, prepareReplace, resetBoardViewFlags]);

  const exportLay6 = useCallback(() => {
    if ((doc.comments?.length || doc.images?.length) && !window.confirm('Формат Sprint-Layout .lay6 не хранит комментарии ревью и картинки-подложки. Для их сохранения оставьте копию проекта .laypcb.json. Продолжить экспорт?')) return;
    const base = (doc.name || 'board').replace(/[^\wа-яА-ЯёЁ-]+/g, '_');
    download(`${base}.lay6`, new Blob([docToLay6(doc, expandDoc(doc.entities)).slice().buffer], { type: 'application/octet-stream' }));
  }, [doc]);

  // ---------- личная библиотека: сохранение выделенного, папки, резервная копия ----------

  /** выделенное на плате → деталь в библиотеке (по имени; «Папка/Имя» не нужен — папка выбирается) */
  const saveSelToLibrary = useCallback((name: string, folderId: string | null = null) => {
    const ents = doc.entities.filter((e) => selRef.current.has(e.id));
    if (!ents.length) return;
    const m = makeMacro(name, ents, { folderId });
    patchStore((st) => addMacro(st, m));
    setLibTab('lib');
    setEditId(m.id);
  }, [doc, patchStore]);

  /** то, что нарисовал генератор → деталь в библиотеке */
  const saveGenToLibrary = useCallback((name: string, folderId: string | null) => {
    const d = detailFromGen();
    if (!d) return;
    const m = makeMacro(name, d.ents, { folderId, query: gen.query, bl: d.bl });
    patchStore((st) => addMacro(st, m));
    setEditId(m.id);
    setPlace((prev) => (prev ? { ...prev, macroId: m.id } : prev));
  }, [detailFromGen, gen.query, patchStore]);

  /** «Обновить»: заменяем примитивы сохранённой детали текущей генерацией */
  const updateGenMacro = useCallback(() => {
    if (!editId) return;
    const d = detailFromGen(editId);
    if (!d) return;
    patchStore((st) => updateMacro(st, editId, { ents: d.ents, bl: d.bl, query: gen.query }));
    setPlace((prev) => (prev && prev.macroId === editId ? d : prev));
  }, [detailFromGen, editId, gen.query, patchStore]);

  const cloudLibraryBody = useCallback((macro: Macro) => ({
    name: macro.name,
    category: folderPath(store, macro.folderId, ' / '),
    ents: macro.ents,
    bl: macro.bl,
    query: macro.query,
    note: macro.note,
  }), [store]);

  const publishMacroToCloud = useCallback(async (macro: Macro) => {
    if (!cloudUser) return;
    setPublishingMacroId(macro.id);
    try {
      await cloudApi('/library', 'POST', cloudLibraryBody(macro));
      setLibTab('shared');
    } catch (error) {
      alert(cloudError(error));
    } finally {
      setPublishingMacroId(null);
    }
  }, [cloudUser, cloudLibraryBody]);

  const publishAllToCloud = useCallback(async () => {
    if (!cloudUser || !store.macros.length || publishingAll) return;
    const macros = [...store.macros];
    if (!window.confirm(`Опубликовать все ${macros.length} деталей личной библиотеки в общую библиотеку? Они станут доступны всем пользователям этого сервера.`)) return;
    setPublishingAll(true);
    setPublishProgress({ done: 0, total: macros.length });
    let done = 0;
    try {
      for (let index = 0; index < macros.length; index += 20) {
        const batch = macros.slice(index, index + 20);
        const { results } = await cloudApi<{ results: Array<{ entry: unknown; created: boolean }> }>(
          '/library/batch', 'POST', { entries: batch.map(cloudLibraryBody) },
        );
        done += results.length;
        setPublishProgress({ done, total: macros.length });
      }
      setLibTab('shared');
      alert(`Готово: опубликовано или обновлено деталей — ${done}.`);
    } catch (error) {
      setLibTab('shared');
      alert(`Отправлено деталей: ${done} из ${macros.length}. ${cloudError(error)}`);
    } finally {
      setPublishingAll(false);
      setPublishProgress(null);
    }
  }, [cloudUser, store, publishingAll, cloudLibraryBody]);

  const exportLibJson = useCallback(() => {
    download('library.json', new Blob([exportJSON(store)], { type: 'application/json' }));
  }, [store]);

  /**
   * Загрузка в свою библиотеку: JSON-бэкап (`library.json`) или макрос `.lmk`
   * из Sprint-Layout — он становится обычной деталью (её можно править и переименовывать).
   */
  const importLibJson = useCallback((f: File) => {
    if (/\.lmk$/i.test(f.name)) {
      f.arrayBuffer().then((ab) => {
        const { ents, warnings } = lmkToEnts(ab);
        if (!ents.length) { alert('В файле нет примитивов — пустой или чужой .lmk.'); return; }
        const name = safeName(f.name.replace(/\.[^.]+$/, ''), 'Деталь из .lmk');
        patchStore((st) => addMacro(st, makeMacro(name, ents, { note: 'импорт из .lmk' })));
        setLibTab('lib');
        alert(`«${name}» — добавлено ${ents.length} примитивов.`
          + (warnings.length ? `\nЗамечания: ${warnings.slice(0, 3).join('; ')}` : ''));
      }).catch(() => alert('Не удалось прочитать .lmk.'));
      return;
    }
    f.text().then((txt) => {
      const r = importJSON(txt, store);
      if (!r.ok) { alert(r.error); return; }
      setStore(r.store);
      saveStore(r.store, cloudUser?.id);
      setLibTab('lib');
      alert(`Загружено деталей: ${r.added}`);
    }).catch(() => alert('Не удалось прочитать файл.'));
  }, [store, patchStore, cloudUser]);

  const exportGerber = useCallback(() => {
    const base = (doc.name || 'board').replace(/[^\wа-яА-ЯёЁ-]+/g, '_');
    download(`${base}_gerber.zip`, makeZip(productionFiles(doc)));
  }, [doc]);

  const applyComponentRows = useCallback((rows: ComponentRow[]) => {
    const patchById = new Map(rows.map((row) => [row.id, metadataPatch(row)]));
    const next = M.cloneDoc(doc);
    for (const entity of next.entities) if (entity.kind === 'comp') {
      const patch = patchById.get(entity.id);
      if (patch) Object.assign(entity, patch);
    }
    commit(next, 'Обновлены данные компонентов');
  }, [doc, commit]);

  const applyNetlistImport = useCallback((result: KicadNetlistImport) => {
    const next = M.cloneDoc(doc);
    for (const entity of next.entities) if (entity.kind === 'comp') {
      const patch = result.componentUpdates.get(entity.id);
      if (patch) Object.assign(entity, patch);
    }
    next.nets = result.nets;
    commit(next, `Импортирована netlist KiCad: ${result.nets.length} цепей`);
    setRouteMode('nets'); setTool('route'); setDialog(null);
    const importNotes = result.warnings.length ? ` ${result.warnings.slice(0, 2).join(' ')}` : '';
    setTrackMsg({ msg: `Импортировано цепей: ${result.nets.length}; выводов сопоставлено: ${result.matchedPads}.${importNotes}`, ok: result.warnings.length === 0 });
  }, [doc, commit, setTool]);

  const applyDifferentialPairs = useCallback((pairs: M.DifferentialPair[]) => {
    const next = M.cloneDoc(doc);
    const previousByNet = new Map<string, M.DifferentialPair>();
    for (const pair of next.diffPairs ?? []) {
      previousByNet.set(pair.positiveNetId, pair); previousByNet.set(pair.negativeNetId, pair);
    }
    next.diffPairs = pairs;
    const byNet = new Map<string, M.DifferentialPair>();
    for (const pair of pairs) { byNet.set(pair.positiveNetId, pair); byNet.set(pair.negativeNetId, pair); }
    next.nets = (next.nets ?? []).map((net) => {
      const pair = byNet.get(net.id);
      if (pair) return { ...net, bus: pair.name, rules: { ...(net.rules ?? {}), w: pair.widthMm } };
      const previous = previousByNet.get(net.id);
      if (!previous) return net;
      const clean: M.Net = { ...net, rules: net.rules ? { ...net.rules } : undefined };
      if (clean.bus === previous.name) delete clean.bus;
      if (clean.rules?.w === previous.widthMm) delete clean.rules.w;
      if (clean.rules && !Object.keys(clean.rules).length) delete clean.rules;
      return clean;
    });
    commit(next, 'Обновлены дифференциальные пары');
  }, [doc, commit]);

  const exportPng = useCallback((o: ExportPngOpts) => {
    const cv = renderPrint(doc, o.layer, o.mirror, o.dpi, o.drill);
    cv.toBlob((b) => {
      if (b) download(`${doc.name || 'board'}_${o.layer}${o.mirror ? '_зерк' : ''}_${o.dpi}dpi.png`, b);
    }, 'image/png');
  }, [doc]);

  const panelize = useCallback((options: PanelizeOptions) => {
    if (doc.panelInfo) {
      setTrackMsg({ msg: 'Эта плата уже является панелью. Для новой панели откройте исходный проект платы.', ok: false });
      return;
    }
    const result = panelizeDoc(doc, options);
    commit(result.doc, `Панелизация: ${options.cols} × ${options.rows}`);
    setTrackMsg({ msg: result.warnings.join(' ')
      || `Создана панель ${options.cols} × ${options.rows}. Перед заказом проверьте контур и производственные требования.`, ok: result.warnings.length ? false : true });
    setTimeout(() => fit(result.doc), 50);
  }, [doc, commit, fit]);

  const newBoardDlg = useCallback((name: string, w: number, h: number, layers: M.CopperLayers = 2) => {
    if (!prepareReplace()) return;
    const next = M.newBoard(w, h, name, layers);
    if (cloudUser) { resetHistory(next, 'Создана плата'); setDoc(next); rememberDraft(cloudUser.id, next); }
    else commit(next, 'Создана плата');
    resetBoardViewFlags();
    setSel(new Set()); setDraft(null); setRouteA(null);
    setDialog(null);
    setTimeout(() => fit(next), 50);
  }, [commit, fit, cloudUser, prepareReplace, resetBoardViewFlags]);

  const savePrimary = useCallback(() => {
    if (!cloudUser) { saveFile(); return; }
    if (!activeCloudRef.current || cloudStatus === 'conflict') { setDialog('cloud'); return; }
    void saveCloud().catch(() => setDialog('cloud'));
  }, [cloudUser, cloudStatus, saveCloud, saveFile]);

  // ---------------- указатель ----------------
  const getPos = (e: { clientX: number; clientY: number }) => {
    const r = overRef.current!.getBoundingClientRect();
    return { px: e.clientX - r.left, py: e.clientY - r.top };
  };

  /** Попадает ли указатель в мини-корзину (с запасом — палец неточен). */
  const overTrash = (clientX: number, clientY: number) => {
    const el = trashRef.current;
    if (!el) return false;
    const r = el.getBoundingClientRect();
    // не отрисована (скрытый интерфейс, заглушки в тестах) — не считать зону под ней корзиной
    if (r.width <= 0 || r.height <= 0) return false;
    const pad = 20;
    return clientX >= r.left - pad && clientX <= r.right + pad && clientY >= r.top - pad && clientY <= r.bottom + pad;
  };

  const zoomAt = useCallback((px: number, py: number, factor: number) => {
    setView((v) => {
      // диапазон шире, чем у fit() (0.2…120): иначе после «показать всю плату»
      // для крупной платы колесо вниз давало скачок к 100%
      const ns = M.clamp(v.s * factor, 0.05, 2000);
      const w = toWorld(v, px, py);
      return {
        s: ns,
        ox: px - w.x * ns * (v.mir ? -1 : 1),
        oy: py + w.y * ns,
        mir: v.mir,
      };
    });
  }, []);

  /** Поставить выбранную деталь в точку `at`; возвращает id компонента */
  const addComp = useCallback((at: M.Pt): string | null => {
    if (!place) return null;
    const comp: M.Comp = {
      id: M.uid(), kind: 'comp', lib: '', name: place.name,
      ref: nextReference(place.name, doc.entities), value: place.name, footprint: place.name,
      x: at.x, y: at.y, rot: placeRot, side: placeSide,
      bl: place.bl.map((v) => v) as [number, number, number, number],
      ents: place.ents.map((e) => ({ ...JSON.parse(JSON.stringify(e)), id: M.uid() } as M.Entity)),
    };
    addEnts([comp]);
    return comp.id;
  }, [place, placeRot, placeSide, doc.entities, addEnts]);

  // «Добавить на плату» из окна предпросмотра: ставим деталь в центр видимой
  // области (с привязкой к сетке — как при обычном клике) и выделяем, чтобы
  // сразу было видно, куда она всталa.
  const addLibFromPreview = useCallback(() => {
    const id = addComp(snapPt(toWorld(view, size.w / 2, size.h / 2), false));
    if (id) setSel(new Set([id]));
    setPreview(null);
  }, [addComp, snapPt, view, size]);

  // ---------------- PCB-помощник («разводка словами») ----------------
  // Применение готовых команд к документу одной записью истории.
  const applyCopilotCmds = useCallback((cmds: CopilotCmd[], label: string): string[] => {
    const world = toWorld(view, size.w / 2, size.h / 2);
    const res = execCopilot(docRef.current, cmds, {
      center: { x: world.x, y: world.y },
      w: docRef.current.w, h: docRef.current.h,
      activeCu, trackW: defs.trackW,
      selIds: [...sel], lastIds: copilotLast.current,
    });
    copilotLast.current = res.lastIds;
    if (res.changed) commit(res.doc, label);
    if (res.select) setSel(new Set(res.select));
    for (const fx of res.effects) {
      if (fx.t === 'undo') undo();
      else if (fx.t === 'fit') fit();
      else zoomAt(size.w / 2, size.h / 2, fx.f);
    }
    return res.lines.map((l) => l.text);
  }, [view, size, activeCu, defs.trackW, sel, commit, undo, fit, zoomAt]);

  // Реплика пользователя → локальный разбор или ИИ-агент (с откатом на локальный).
  const runCopilot = useCallback((text: string): string | Promise<string> => {
    const settings = loadAiSettings();
    if (!aiReady(settings)) {
      return applyCopilotCmds(parseCopilot(text), `Помощник: ${text.trim().slice(0, 48)}`).join('\n');
    }
    return (async (): Promise<string> => {
      try {
        const world = toWorld(view, size.w / 2, size.h / 2);
        const turn = await runAiTurn({
          settings,
          history: aiHistory.current,
          userText: text,
          boardSummary: summarizeBoard(docRef.current, {
            center: { x: world.x, y: world.y },
            selIds: [...sel], lastIds: copilotLast.current,
            activeCu, trackW: defs.trackW,
          }),
          execute: (cmds) => applyCopilotCmds(cmds, `ИИ-помощник: ${text.trim().slice(0, 44)}`),
        });
        aiHistory.current = turn.history;
        return turn.reply;
      } catch (e) {
        const local = applyCopilotCmds(parseCopilot(text), `Помощник: ${text.trim().slice(0, 48)}`).join('\n');
        return `⚠️ ИИ недоступен: ${e instanceof Error ? e.message : String(e)}\n${local}`;
      }
    })();
  }, [applyCopilotCmds, view, sel, activeCu, defs.trackW]);

  const toggleCopilot = useCallback(() => {
    setCopilotOpen((v) => !v);
    setCopilotFocus((f) => f + 1);
  }, []);
  // Настройки ИИ могли поменяться в окне настроек — обновить бейдж при его закрытии.
  useEffect(() => {
    if (dialog !== 'settings') setAiOn(aiReady(loadAiSettings()));
  }, [dialog]);

  // установка из строки генератора: снапшот замирает, чтобы правка строки
  // не «поехала» под курсором
  const placeFromGen = useCallback(() => {
    const d = detailFromGen();
    if (!d) return;
    setPlace(d);
    setToolRaw('comp');
  }, [detailFromGen]);

  const detailFromCatalog = useCallback((selection: CatalogSelection): Detail => {
    const fp = selection.footprint;
    const sizeText = `${M.fmt(fp.bbox[2] - fp.bbox[0])} × ${M.fmt(fp.bbox[3] - fp.bbox[1])} мм`;
    const spec = [
      fp.stats.smd ? `${fp.stats.smd} SMD` : '',
      fp.stats.plated ? `${fp.stats.plated} PTH` : '',
      fp.stats.holes ? `${fp.stats.holes} отверстий` : '',
      sizeText,
    ].filter(Boolean).join(' · ');
    const note = [
      `Источник: ${selection.source || 'PartReel'} (${selection.pageUrl}).`,
      `Лицензия: ${selection.license}; атрибуция: ${selection.source || 'PartReel'}.`,
      selection.verified ? 'Источник помечает запись как verified.' : 'Запись не отмечена как verified.',
      selection.provenance ? `Происхождение: ${selection.provenance}.` : '',
      ...fp.warnings,
      'Проверьте размеры по даташиту перед изготовлением.',
    ].filter(Boolean).join(' ');
    return {
      name: selection.part.name || fp.name,
      ents: libElsToEnts(fp.els),
      bl: libBBox(fp.els),
      spec,
      note,
      query: `${selection.source || 'PartReel'}:${selection.part.id}`,
    };
  }, []);

  const placeFromCatalog = useCallback((selection: CatalogSelection) => {
    setDraft(null);
    setPasteTpl(null);
    setRouteA(null);
    setSel(new Set());
    setPlace(detailFromCatalog(selection));
    setPlaceRot(0);
    setPlaceSide('top');
    setToolRaw('comp');
    setPreview(null);
  }, [detailFromCatalog]);

  const saveCatalogToLibrary = useCallback((selection: CatalogSelection) => {
    const detail = detailFromCatalog(selection);
    const macro = makeMacro(detail.name, detail.ents, { note: detail.note });
    patchStore((st) => addMacro(st, macro));
    setLibTab('lib');
  }, [detailFromCatalog, patchStore]);

  /** деталь из дерева → ставим на плату */
  const pickMacro = useCallback((m: Macro) => {
    setPlace(detailFromMacro(m));
    setToolRaw('comp');
    setPreview(null);
  }, []);

  const copyCloudMacroToPersonal = useCallback((macro: Macro) => {
    const copy = makeMacro(macro.name, macro.ents, { query: macro.query, note: macro.note });
    patchStore((current) => addMacro(current, copy));
    setLibTab('lib');
  }, [patchStore]);

  // имя детали из панели свойств: спрашиваем и складываем выделенное в библиотеку
  const saveSelFromProps = useCallback(() => {
    const n = (window.prompt('Имя детали для личной библиотеки:', 'Деталь') || '').trim();
    if (!n) return;
    const into = editId ? store.macros.find((m) => m.id === editId)?.folderId ?? null : null;
    saveSelToLibrary(n, into);
  }, [editId, saveSelToLibrary, store.macros]);

  /** деталь из дерева → правим строкой генератора (если она была сгенерирована) */
  const editMacro = useCallback((m: Macro) => {
    if (m.query) setQuery(m.query);
    setEditId(m.id);
    setLibTab('gen');
    setPreview(null);
  }, [setQuery]);

  // ---------------- автотрассировка ----------------
  // змейка: ширина и зазор — как у трассировки этой группы (правила группы или общие настройки)
  const meanderOptsFor = useCallback((net: M.Net, height: number) => ({
    trackW: net.rules?.w ?? defs.rtW, clearance: net.rules?.clear ?? defs.rtClear, maxHeight: height,
  }), [defs]);
  const lengthenNetApp = useCallback((netId: string, target: number, height: number) => {
    const nets = doc.nets ?? [];
    const net = nets.find((n) => n.id === netId);
    if (!net) return;
    const r = lengthenNet(doc.entities, nets, netId, target, meanderOptsFor(net, height));
    setLenInfo({ msg: r.message, ok: r.complete });
    if (r.teeth) commit({ ...doc, entities: r.entities }, 'Выравнивание длины цепи');
  }, [doc, commit, meanderOptsFor]);
  const alignBusApp = useCallback((bus: string, height: number) => {
    const nets = doc.nets ?? [];
    const r = alignBus(doc.entities, nets, bus, (net) => meanderOptsFor(net, height));
    setLenInfo({ msg: r.message, ok: r.aligned });
    if (r.results.some((x) => x.after > x.before)) commit({ ...doc, entities: r.entities }, 'Выравнивание шины');
  }, [doc, commit, meanderOptsFor]);

  // ---------------- панель объектов: скрытие, блокировка, переход ----------
  /** Скрыть/показать объекты: скрытое снимается с выделения, чтобы не «слепло». */
  const setObjectsHidden = useCallback((ids: string[], hide: boolean) => {
    setHiddenEnts((prev) => {
      const n = new Set(prev);
      for (const id of ids) { if (hide) n.add(id); else n.delete(id); }
      return n;
    });
    if (!hide) return;
    setSel((s) => {
      const n = new Set(s);
      let cut = false;
      for (const id of ids) if (n.delete(id)) cut = true;
      return cut ? n : s;
    });
  }, []);

  /**
   * Замок: элемент группы запирает всю группу — иначе группу нельзя было бы
   * сдвинуть целиком (группа двигается только вместе). С выделения снимаем.
   */
  const setObjectsLocked = useCallback((ids: string[], lock: boolean) => {
    const all = lock ? [...expandSelection(doc.groups, ids)] : ids;
    const next = new Set(lockedEnts);
    for (const id of all) { if (lock) next.add(id); else next.delete(id); }
    setLockedEnts(next);
    if (lock) setSel((s) => unlockedSelection(s, next, lockedLayers));
  }, [doc.groups, lockedEnts, lockedLayers, unlockedSelection]);

  /** Замок слоя — не даёт выбрать/двинуть его объекты; группы блокируются целиком. */
  const toggleLayerLocked = useCallback((layer: M.LayerId) => {
    const next = new Set(lockedLayers);
    const lock = !next.has(layer);
    if (lock) next.add(layer); else next.delete(layer);
    setLockedLayers(next);
    if (lock) setSel((s) => unlockedSelection(s, lockedEnts, next));
  }, [lockedLayers, lockedEnts, unlockedSelection]);

  const unlockAllLayers = useCallback(() => setLockedLayers(new Set()), []);

  /** «Показать всё» из панели: возвращаем и объекты, и скрытые слои. */
  const showAllObjects = useCallback(() => {
    setHiddenEnts(new Set());
    setHidden(new Set());
  }, []);

  const unlockAllObjects = useCallback(() => setLockedEnts(new Set()), []);

  /** Показать область платы так, чтобы объект занял заметную часть окна. */
  const zoomToBox = useCallback((box: [number, number, number, number]) => {
    const w = Math.max(box[2] - box[0], 2), h = Math.max(box[3] - box[1], 2);
    // как в «Найти на плате»: объект занимает примерно 40 % окна
    const s = M.clamp(Math.min((size.w * 0.4) / w, (size.h * 0.4) / h), 1, 60);
    const cx = (box[0] + box[2]) / 2, cy = (box[1] + box[3]) / 2;
    setView((v) => ({ ...v, s, ox: size.w / 2 - (v.mir ? -cx : cx) * s, oy: size.h / 2 + cy * s }));
  }, [size]);

  /**
   * Клик по строке панели «Объекты»: выделить (скрытое — сначала показать,
   * иначе выделение было бы не видно) и перевести вид к габариту строки.
   */
  const pickObjNode = useCallback((node: ObjNode) => {
    if (!node.ids.length) return;
    const allowed = unlockedSelection(node.ids);
    if (node.ids.some((id) => hiddenEnts.has(id))) setObjectsHidden(node.ids, false);
    setSel(allowed);
    setEditNode(null);
    setTrackMsg(allowed.size
      ? { msg: '', ok: null }
      : { msg: 'Объект или его слой заблокирован. Снимите замок во вкладке «Слои» или «Объекты».', ok: false });
    if (node.box) zoomToBox(node.box);
  }, [hiddenEnts, setObjectsHidden, zoomToBox, unlockedSelection]);

  const focusComment = useCallback((comment: M.BoardComment) => {
    setActiveCommentId(comment.id);
    zoomToBox([comment.x - 1, comment.y - 1, comment.x + 1, comment.y + 1]);
  }, [zoomToBox]);

  const editComment = useCallback((comment: M.BoardComment) => {
    setActiveCommentId(comment.id);
    setCommentEdit({ id: comment.id, x: comment.x, y: comment.y, text: comment.text });
  }, []);

  const beginComment = useCallback(() => {
    setLeftTab('comments');
    setTool('comment');
    setTrackMsg({ msg: 'Щёлкните по плате, чтобы поставить метку ревью. Введите, что нужно проверить или перерисовать.', ok: null });
  }, [setTool]);

  const saveComment = useCallback((text: string) => {
    if (!commentEdit) return;
    const next = M.cloneDoc(doc);
    const comments = normalizeBoardComments(next.comments);
    let id = commentEdit.id;
    if (id) {
      const index = comments.findIndex((comment) => comment.id === id);
      if (index < 0) return;
      comments[index] = { ...comments[index], text };
    } else {
      id = M.uid();
      comments.push({ id, x: commentEdit.x, y: commentEdit.y, text, resolved: false });
    }
    next.comments = comments;
    commit(next, commentEdit.id ? 'Изменён комментарий ревью' : 'Добавлен комментарий ревью');
    setActiveCommentId(id);
    setCommentEdit(null);
    setLeftTab('comments');
    setTrackMsg({ msg: '', ok: null });
  }, [commentEdit, doc, commit]);

  const deleteComment = useCallback((comment: M.BoardComment) => {
    const next = M.cloneDoc(doc);
    next.comments = (next.comments ?? []).filter((item) => item.id !== comment.id);
    commit(next, 'Удалён комментарий ревью');
    setActiveCommentId((id) => id === comment.id ? null : id);
    setCommentEdit((draft) => draft?.id === comment.id ? null : draft);
  }, [doc, commit]);

  const toggleCommentResolved = useCallback((comment: M.BoardComment) => {
    const next = M.cloneDoc(doc);
    next.comments = (next.comments ?? []).map((item) => item.id === comment.id
      ? { ...item, resolved: !item.resolved }
      : item);
    commit(next, comment.resolved ? 'Комментарий снова открыт' : 'Комментарий выполнен');
  }, [doc, commit]);

  const commentAt = useCallback((px: number, py: number): M.BoardComment | null => {
    const ctx = overRef.current?.getContext('2d');
    if (!ctx) return null;
    return hitBoardComment(ctx, view, doc.comments ?? [], px, py, size.w, size.h);
  }, [doc.comments, view, size]);

  // ---------------- картинки-подложки (схема подключений на рабочем поле) ----------------

  const imageAt = useCallback((px: number, py: number): M.BoardImage | null =>
    hitBoardImage(view, doc.images ?? [], px, py), [doc.images, view]);

  const deleteImageById = useCallback((id: string) => {
    const next = M.cloneDoc(doc);
    next.images = (next.images ?? []).filter((img) => img.id !== id);
    commit(next, 'Удалена картинка-подложка');
    setActiveImageId(null);
  }, [doc, commit]);

  const setImageOp = useCallback((id: string, op: number) => {
    const next = M.cloneDoc(doc);
    next.images = (next.images ?? []).map((im) => (im.id === id ? { ...im, op } : im));
    commit(next, 'Прозрачность картинки');
    setImgOpPreview(null);
  }, [doc, commit]);

  const scaleImage = useCallback((id: string, k: number) => {
    const next = M.cloneDoc(doc);
    next.images = (next.images ?? []).map((im) => (im.id === id
      ? { ...im, w: Math.max(2, im.w * k), h: Math.max(2, im.h * k) }
      : im));
    commit(next, 'Масштаб картинки-подложки');
  }, [doc, commit]);

  /** Вставка ужатой картинки в центр вида, ширина ~55% экрана. */
  const addImageFromDataUrl = useCallback((src: string, pxW: number, pxH: number, name: string) => {
    const wMm = Math.max(5, (size.w * 0.55) / view.s);
    const hMm = Math.max(2, (wMm * pxH) / Math.max(1, pxW));
    const c = toWorld(view, size.w / 2, size.h / 2);
    const img: M.BoardImage = {
      id: M.uid(), x: c.x - wMm / 2, y: c.y - hMm / 2, w: wMm, h: hMm,
      src, op: IMAGE_DEFAULT_OP, name,
    };
    const next = M.cloneDoc(doc);
    next.images = [...(next.images ?? []), img];
    commit(next, 'Добавлена картинка-подложка');
    setActiveImageId(img.id);
    setSel(new Set());
  }, [doc, commit, size, view]);

  // Автопочинка из диалога DRC: переложить дорожку в обход — одним шагом истории.
  const repairDrcViolation = useCallback((v: { x: number; y: number; layer?: string; entities?: string[] }, rule: number) => {
    const layer = v.layer === 'K1' ? 'k1' : v.layer === 'K2' ? 'k2' : undefined;
    const preferId = (v.entities ?? []).find((id) =>
      !id.includes(':') && doc.entities.some((e) => e.id === id && e.kind === 'track'));
    const r = repairClearance({
      doc, x: v.x, y: v.y, rule, layer, preferId,
      step: Math.min(defs.rtStep, 0.25), holeClear: defs.rtHoleClear,
    });
    if (r.ok && r.doc) commit(r.doc, 'DRC: автоисправление зазора');
    return { ok: r.ok, msg: r.msg };
  }, [doc, defs.rtStep, defs.rtHoleClear, commit]);

  useEffect(() => {
    if (activeCommentId && !(doc.comments ?? []).some((comment) => comment.id === activeCommentId))
      setActiveCommentId(null);
  }, [doc.comments, activeCommentId]);

  // переход к точке (мм) без смены масштаба
  const locateAt = useCallback((x: number, y: number) => {
    setView((v) => ({ ...v, ox: size.w / 2 - (v.mir ? -x : x) * v.s, oy: size.h / 2 + y * v.s }));
  }, [size]);
  // переход к найденному: масштаб — чтобы объект занимал около 40% окна; деталь выделяется
  const pickFind = useCallback((h: FindHit) => {
    const [x1, y1, x2, y2] = h.box;
    const w = Math.max(x2 - x1, 2), hh = Math.max(y2 - y1, 2);
    const s = M.clamp(Math.min((size.w * 0.4) / w, (size.h * 0.4) / hh), 4, 60);
    const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2;
    setView((v) => ({ ...v, s, ox: size.w / 2 - (v.mir ? -cx : cx) * s, oy: size.h / 2 + cy * s }));
    if (h.topId) setSel(new Set([h.topId]));
  }, [size]);

  // восстановление версии — обычная правка через commit, поэтому отменяется Ctrl+Z
  const restoreVersion = useCallback((snap: M.Doc) => {
    const next = M.cloneDoc(snap);
    next.comments = normalizeBoardComments(next.comments);
    next.images = normalizeBoardImages(next.images);
    commit(next, 'Восстановлена версия проекта');
    setSel(new Set()); setDraft(null); setRouteA(null);
    setDialog(null);
    setTimeout(() => fit(next), 50);
  }, [commit, fit]);

  const changeNets = useCallback((nets: M.Net[]) => {
    commit({ ...doc, nets }, 'Изменены группы соединений');
    setRouteMsg({ msg: '', ok: null });
  }, [doc, commit]);
  const cancelRouting = useCallback(() => {
    routeWorker.current?.terminate();
    routeWorker.current = null;
    setRouting(null);
    setRouteMsg({ msg: 'Трассировка отменена. Плата не изменена.', ok: null });
  }, []);
  const routeAll = useCallback(() => {
    if (routeWorker.current) return;
    setRouteA(null);
    setActiveNet(null);
    setRouting('Подготовка трассировки…');
    const snapshot = doc;
    try {
      const worker = new Worker(new URL('./pcb/netroute.worker.ts', import.meta.url), { type: 'module' });
      routeWorker.current = worker;
      const finish = () => { worker.terminate(); routeWorker.current = null; setRouting(null); };
      worker.onerror = () => { if (routeWorker.current !== worker) return; finish(); setRouteMsg({ msg: 'Ошибка запуска трассировки. Плата не изменена.', ok: false }); };
      worker.onmessage = (event: MessageEvent) => {
        if (routeWorker.current !== worker) return;
        if (event.data.type === 'progress') { setRouting(event.data.text); return; }
        finish();
        if (event.data.type === 'error') { setRouteMsg({ msg: event.data.text, ok: false }); return; }
        if (docRef.current !== snapshot) { setRouteMsg({ msg: 'Плата была изменена во время расчёта. Запустите трассировку ещё раз.', ok: false }); return; }
        const r = event.data.result as NetRouteVariants;
        if (r.errors.length) { setRouteMsg({ msg: r.errors.join('\n'), ok: false }); return; }
        setRouteVariants({ snapshot, variants: r.variants });
      };
      worker.postMessage({ doc: snapshot, opts: routeOptsNow() });
    } catch {
      routeWorker.current?.terminate(); routeWorker.current = null; setRouting(null);
      setRouteMsg({ msg: 'Не удалось запустить фоновую трассировку. Плата не изменена.', ok: false });
    }
  }, [doc, routeOptsNow]);
  const applyRouteVariant = (r: NetRouteVariant) => {
    if (!routeVariants) return;
    const { snapshot } = routeVariants;
    setRouteVariants(null);
    if (docRef.current !== snapshot) {
      setRouteMsg({ msg: 'Плата изменилась. Рассчитайте варианты заново.', ok: false }); return;
    }
    if (r.ents.length) commit({ ...snapshot, entities: [...snapshot.entities, ...r.ents] }, 'Применён вариант автотрассировки');
    setSel(new Set());
    const details = r.unresolved.map((n) => `«${n.name}»: ${n.missing}`).join('; ');
    const rip = r.rips ? ` Переложено дорожек: ${r.rips}.` : '';
    setRouteMsg({ msg: `«${r.title}». ${r.missing ? `Осталось связей: ${r.missing}.` : 'Все группы соединены.'} Добавлено: ${r.length.toFixed(1)} мм, переходов: ${r.vias}.${rip}` + (details ? `\nНе разведены: ${details}.` : ''), ok: r.missing === 0 });
  };
  const routeClick = useCallback((w: M.Pt, sp: M.Pt) => {
    const tol = defs.snapPx / Math.max(view.s, 0.01);
    let end = pickEndpoint(doc.entities, w, tol);
    if (routeMode === 'nets') {
      const nets = doc.nets ?? [];
      const net = nets.find((n) => n.id === activeNet);
      if (!net) { setRouteMsg({ msg: 'Создайте или выберите группу справа, затем кликните её площадки.', ok: null }); return; }
      if (!end?.entId) { setRouteMsg({ msg: 'Кликните по площадке с медью, SMD или переходу. Крепёжное отверстие не является контактом.', ok: false }); return; }
      const id = end.entId;
      const owner = nets.find((n) => n.id !== net.id && n.pads.includes(id));
      if (owner) { setRouteMsg({ msg: `Эта площадка уже в группе «${owner.name}». Сначала уберите её оттуда.`, ok: false }); return; }
      const pads = net.pads.includes(id) ? net.pads.filter((p) => p !== id) : [...net.pads, id];
      commit({ ...doc, nets: nets.map((n) => n.id === net.id ? { ...n, pads } : n) }, `Цепь «${net.name}»: площадок ${pads.length}`);
      setRouteMsg({ msg: `«${net.name}»: ${pads.length} площадок. Добавьте остальные или создайте следующую группу.`, ok: null });
      return;
    }
    let base = doc;
    let newPad: M.Pad | null = null;
    if (!end) {
      if (!defs.rtAutoPad) { setRouteMsg({ msg: 'Кликните по площадке, переходу или SMD', ok: false }); return; }
      if (clearanceAt(doc.entities, sp.x, sp.y, defs.padSize / 2) < Math.max(defs.rtClear, defs.rtHoleClear)) {
        setRouteMsg({ msg: 'Здесь нельзя поставить площадку: слишком близко к другой меди', ok: false });
        return;
      }
      newPad = { id: M.uid(), kind: 'pad', x: sp.x, y: sp.y, shape: defs.padShape, size: defs.padSize, drill: defs.padDrill };
      base = M.cloneDoc(doc);
      base.entities.push(newPad);
      end = { x: newPad.x, y: newPad.y, layers: ['k2'], r: newPad.size / 2, entId: newPad.id, tht: true };
    }
    if (!routeA) {
      if (newPad) commit(base, 'Добавлена площадка под дорожку');
      setRouteA(end);
      setRouteMsg({ msg: `Первый контакт (${end.kind === 'smd' ? 'SMD' : end.tht ? 'PTH' : 'переход'}, ${end.layers.join('/').toUpperCase()}): ` + M.fmt(end.x) + '; ' + M.fmt(end.y) + ' — выберите вторую', ok: null });
      return;
    }
    const r = autoroute(base.entities, base.w, base.h, routeA, end, routeOptsNow());
    if (!r.ok) {
      if (newPad) commit(base, 'Добавлена площадка под дорожку');
      setRouteMsg({ msg: r.msg, ok: false });
      setRouteA(null);
      return;
    }
    const nd = M.cloneDoc(base);
    nd.entities.push(...r.ents);
    commit(nd, `Автотрассировка: ${r.ents.length} прим.`);
    setSel(new Set(r.ents.map((x) => x.id)));
    setRouteMsg({ msg: r.msg, ok: r.drc === 0 });
    setRouteA(null);
  }, [view.s, doc, defs, routeA, commit, routeMode, activeNet, routeOptsNow]);

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const { px, py } = getPos(e);
    const now = performance.now();
    notePointer(palmRef.current, e, now);
    // ладонь на планшете: касание игнорируется целиком (palm rejection)
    if (isPalmTouch(palmRef.current, e, now)) { e.preventDefault(); return; }

    const g = gestureRef.current;
    if (e.pointerType === 'touch') {
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* палец уже поднят */ }
      g.down(e.pointerId, px, py);
      if (g.active) {
        // жест двумя пальцами: панорама/масштаб; drag инструмента отменяется
        if (!gestureView0.current) gestureView0.current = view;
        drag.current = null;
        pendingTap.current = null;
        return;
      }
      if (g.residue) return; // остаток жеста: этот палец ничего не делает
    }

    const ev: DownEvent = {
      clientX: e.clientX, clientY: e.clientY,
      altKey: e.altKey, shiftKey: e.shiftKey, button: e.button,
      pointerType: e.pointerType, pressure: e.pressure,
      preventDefault: () => e.preventDefault(),
      capture: () => { try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* палец уже поднят */ } },
    };

    // Тап-семантика планшетов: палец выполняет действие по поднятию (чтобы второй
    // палец в жесте ничего не наставил), стилус в «Дорожке» — тап или штрих с
    // нажимом. Остальное (мышь, стилус в прочих инструментах) — как раньше.
    const b0 = e.button === 0;
    const touch = e.pointerType === 'touch';
    const pen = e.pointerType === 'pen';
    const dragType = tool === 'select' && !pasteTpl;
    const penStrokeStart = pen && b0 && tool === 'track' && (!draft || draft.t !== 'track');
    if ((touch && b0 && !dragType) || penStrokeStart) {
      pendingTap.current = { ev, px, py, moved: false, id: e.pointerId };
      if (penStrokeStart) {
        const w0 = toWorld(view, px, py);
        penStroke.current = {
          samples: [{ x: w0.x, y: w0.y, pressure: penPressure(e) }],
          layer: activeCu, baseW: defs.trackW,
        };
      }
      return;
    }

    handleDown(ev);
  };

  /** Действие нажатия (кнопка 0 и прочие) — вынесено, чтобы тап пальцем/стилусом
   *  можно было выполнить по поднятию, когда понятно, что это тап, а не жест. */
  const handleDown = (e: DownEvent) => {
    const { px, py } = getPos(e);
    if (e.button === 1) {
      e.preventDefault?.();
      drag.current = { mode: 'pan', startPx: { x: px, y: py }, view0: view };
      e.capture?.();
      return;
    }
    const w = toWorld(view, px, py);
    const terminal = tool === 'track' ? trackTerminal(w, e.altKey) : null;
    const sp = terminal ? { x: terminal.x, y: terminal.y } : snapPt(w, e.altKey);

    if (e.button === 2) {
      // ПКМ по узлу выбранной дорожки удаляет узел; в остальных местах — отмена.
      if (editEnt) {
        const ni = findNode(editEnt, w);
        if (ni != null) { deleteEditNode(editEnt.id, ni); return; }
      }
      finishOrCancel(); return;
    }
    if (e.button !== 0) return;
    e.capture?.();

    if (pasteTpl) { dropPaste(sp); return; }

    const comment = commentAt(px, py);
    if (tool === 'comment') {
      if (comment) {
        setActiveCommentId(comment.id);
        setCommentEdit({ id: comment.id, x: comment.x, y: comment.y, text: comment.text });
      } else {
        setActiveCommentId(null);
        setCommentEdit({ id: null, x: sp.x, y: sp.y, text: '' });
      }
      return;
    }
    if (tool === 'select' && comment) {
      setSel(new Set());
      setEditNode(null);
      setActiveCommentId(comment.id);
      drag.current = {
        mode: 'comment', commentId: comment.id, moved: false, startWorld: w,
        origin: { x: comment.x, y: comment.y }, preview: { x: comment.x, y: comment.y },
      };
      return;
    }

    // Картинка-подложка: маркер масштабирования (угол выбранной) имеет приоритет,
    // даже если курсор уже вне рамки картинки.
    const imgAct = (doc.images ?? []).find((im) => im.id === activeImageId) ?? null;
    if (tool === 'select' && hitImageResizeHandle(view, imgAct, px, py) && imgAct) {
      setSel(new Set());
      setEditNode(null);
      drag.current = {
        mode: 'imgresize', imgId: imgAct.id, moved: false, startWorld: w,
        originW: imgAct.w, originH: imgAct.h, previewW: imgAct.w, previewH: imgAct.h,
      };
      return;
    }
    const img = imageAt(px, py);
    const nodeHot = editEnt && !e.shiftKey && findNode(editEnt, w) != null;
    if (tool === 'select' && img && !hitAt(w) && !nodeHot) {
      setSel(new Set());
      setEditNode(null);
      setActiveImageId(img.id);
      drag.current = {
        mode: 'imgmove', imgId: img.id, moved: false, startWorld: w,
        origin: { x: img.x, y: img.y }, preview: { x: img.x, y: img.y },
      };
      return;
    }

    switch (tool) {
      case 'select': {
        // Узел одиночной дорожки/полигона выбирается и тянется прямо здесь.
        if (editEnt && !e.shiftKey && !entityBlocked(editEnt.id)) {
          const ni = findNode(editEnt, w);
          if (ni != null) {
            setEditNode(ni);
            drag.current = { mode: 'node', entId: editEnt.id, idx: ni, doc0: M.cloneDoc(doc), moved: false, startWorld: w };
            break;
          }
        }
        setEditNode(null);
        setTrackMsg({ msg: '', ok: null });
        const hitId = hitAt(w);
        // под курсором только заблокированный объект: объясняем, почему «не выбирается»
        if (!hitId) {
          const lockedId = hitAt(w, true);
          if (lockedId && entityBlocked(lockedId)) {
            setTrackMsg({
              msg: 'Объект заблокирован замком объекта или слоя: его нельзя выбрать и сдвинуть. Снимите замок во вкладке «Слои» или «Объекты» слева.',
              ok: false,
            });
          }
        }
        if (hitId) {
          // клик по элементу группы выбирает (и двигает) всю группу
          const grp = groupIdx.get(hitId);
          const members = grp ? grp.ids : [hitId];
          let ns: Set<string>;
          if (e.shiftKey) {
            ns = new Set(sel);
            const has = members.some((id) => ns.has(id));
            for (const id of members) { if (has) ns.delete(id); else ns.add(id); }
          } else {
            ns = sel.has(hitId) ? new Set(sel) : new Set(members);
          }
          setSel(ns);
          setActiveImageId(null);
          if (ns.has(hitId))
            drag.current = { mode: 'move', startWorld: w, doc0: M.cloneDoc(doc), moved: false, dx: 0, dy: 0 };
        } else {
          if (!e.shiftKey) { setSel(new Set()); setActiveImageId(null); }
          drag.current = { mode: 'marquee', startWorld: w, curWorld: w };
        }
        break;
      }
      case 'cut': cutAt(w); break;
      case 'solder': solderAt(w); break;
      case 'track': {
        if (!draft || draft.t !== 'track') {
          if (terminal?.kind === 'track') { startBranch(terminal); break; }
          const layer = terminal && !terminal.layers.includes(activeCu) ? terminal.layers[0] : activeCu;
          setActiveCu(layer);
          setDraft({ t: 'track', pts: [{ ...sp, layer }] });
        } else {
          const last = draft.pts[draft.pts.length - 1];
          const next = terminal ? terminalPath(last, sp, defs.angle) : [constrain(last, sp)];
          const points = next.filter(p => Math.hypot(p.x - last.x, p.y - last.y) > 1e-6);
          setDraft({ ...draft, pts: [...draft.pts, ...points.map(p => ({ ...p, layer: activeCu }))] });
        }
        break;
      }
      case 'pad':
        addEnts([{ id: M.uid(), kind: 'pad', x: sp.x, y: sp.y, shape: defs.padShape, size: defs.padSize, drill: defs.padDrill }]);
        break;
      case 'smd':
        addEnts([{ id: M.uid(), kind: 'smd', x: sp.x, y: sp.y, w: defs.smdW, h: defs.smdH, rot: 0, layer: activeCu }]);
        break;
      case 'via':
        if (M.isSingleSided(doc)) {
          setTrackMsg({ msg: 'Односторонняя плата: переходы-«мосты» не нужны — медь и так на K2.', ok: false });
          break;
        }
        addEnts([{ id: M.uid(), kind: 'via', x: sp.x, y: sp.y, size: defs.viaSize, drill: defs.viaDrill }]);
        break;
      case 'hole':
        addEnts([{ id: M.uid(), kind: 'hole', x: sp.x, y: sp.y, d: defs.holeD }]);
        break;
      case 'line': {
        if (!draft || draft.t !== 'line') setDraft({ t: 'line', p1: sp });
        else {
          const p2 = constrain(draft.p1, sp);
          addEnts([{ id: M.uid(), kind: 'line', x1: draft.p1.x, y1: draft.p1.y, x2: p2.x, y2: p2.y, w: defs.lineW, layer: defs.lineLayer }]);
          setDraft(null);
        }
        break;
      }
      case 'rect': {
        if (!draft || draft.t !== 'rect') setDraft({ t: 'rect', p1: sp });
        else {
          const x = Math.min(draft.p1.x, sp.x), y = Math.min(draft.p1.y, sp.y);
          const w2 = Math.abs(sp.x - draft.p1.x), h2 = Math.abs(sp.y - draft.p1.y);
          if (w2 > 0.05 && h2 > 0.05)
            addEnts([{ id: M.uid(), kind: 'rect', x, y, w: w2, h: h2, filled: defs.rectFilled, th: defs.rectTh, layer: defs.rectLayer }]);
          setDraft(null);
        }
        break;
      }
      case 'circle': {
        if (!draft || draft.t !== 'circle') setDraft({ t: 'circle', c: sp });
        else {
          const r = Math.hypot(sp.x - draft.c.x, sp.y - draft.c.y);
          if (r > 0.1)
            addEnts([{ id: M.uid(), kind: 'circle', x: draft.c.x, y: draft.c.y, r, w: defs.circleW, layer: defs.circleLayer }]);
          setDraft(null);
        }
        break;
      }
      case 'fill': {
        setDraft((d) => {
          if (!d || d.t !== 'poly') return { t: 'poly', pts: [sp] };
          return { ...d, pts: [...d.pts, sp] };
        });
        break;
      }
      case 'text': {
        if (defs.text.trim())
          addEnts([{
            id: M.uid(), kind: 'text', x: sp.x, y: sp.y, size: defs.textSize, th: defs.textTh,
            rot: defs.textRot, text: defs.text, mirror: defs.textMirror, layer: defs.textLayer,
          }]);
        break;
      }
      case 'ruler': {
        setDraft((d) => {
          if (!d || d.t !== 'ruler' || d.pts.length >= 2) return { t: 'ruler', pts: [sp] };
          return { ...d, pts: [...d.pts, sp] };
        });
        break;
      }
      case 'dim': {
        // три клика: первая точка → вторая точка → смещение размерной линии
        const d = draft && draft.t === 'dim' ? draft : null;
        if (!d) { setDraft({ t: 'dim', p1: sp, p2: null }); break; }
        if (!d.p2) { setDraft({ ...d, p2: sp }); break; }
        const mode = defs.dimMode;
        let off: number;
        if (mode === 'horiz') off = sp.y - (d.p1.y + d.p2.y) / 2;
        else if (mode === 'vert') off = sp.x - (d.p1.x + d.p2.x) / 2;
        else {
          // смещение вдоль нормали к p1→p2
          const ddx = d.p2.x - d.p1.x, ddy = d.p2.y - d.p1.y;
          const L = Math.hypot(ddx, ddy) || 1;
          const nx = -ddy / L, ny = ddx / L;
          const mx = (d.p1.x + d.p2.x) / 2, my = (d.p1.y + d.p2.y) / 2;
          off = (sp.x - mx) * nx + (sp.y - my) * ny;
        }
        if (Math.hypot(d.p2.x - d.p1.x, d.p2.y - d.p1.y) > 0.01) {
          addEnts([{
            id: M.uid(), kind: 'dim',
            x1: d.p1.x, y1: d.p1.y, x2: d.p2.x, y2: d.p2.y,
            off, th: defs.dimTh, size: defs.dimSize, mode, layer: defs.dimLayer,
          }]);
        }
        setDraft({ t: 'dim', p1: sp, p2: null });
        break;
      }
      case 'comp': addComp(sp); break;
      case 'route': routeClick(w, sp); break;
      case 'probe': {
        // «Тест цепи»: подсветить всю электрически связанную медь под курсором
        const hitId = hitAt(w);
        if (!hitId) { setProbe(null); break; }
        const pd = probeData;
        if (!pd) break;
        // компоненты: id подэлементов вида «compId:idx»
        const keys = new Set<string>();
        for (const s of pd.flat) {
          if (s.id !== hitId && !s.id.startsWith(hitId + ':')) continue;
          const k = pd.comp.get(s.id);
          if (k) keys.add(k);
        }
        if (!keys.size) { setProbe(null); break; } // клик не по меди (шелкография, текст…)
        const ents = new Set<string>();
        let pads = 0, smd = 0, vias = 0, tracks = 0;
        for (const e of pd.flat) {
          const k = pd.comp.get(e.id);
          if (!k || !keys.has(k)) continue;
          ents.add(e.id);
          if (e.kind === 'pad') pads++;
          else if (e.kind === 'smd') smd++;
          else if (e.kind === 'via') vias++;
          else if (e.kind === 'track') tracks++;
        }
        setProbe({ entId: hitId, ents, pads, smd, vias, tracks });
        break;
      }
      case 'thermal': {
        // «Тепловизор»: выбрать цепь под курсором для теплового расчёта
        const hitId = hitAt(w);
        if (!hitId) { setThermal(null); break; }
        const pd = thermalConn;
        if (!pd) break;
        const keys = new Set<string>();
        for (const s of pd.flat) {
          if (s.id !== hitId && !s.id.startsWith(hitId + ':')) continue;
          const k = pd.comp.get(s.id);
          if (k) keys.add(k);
        }
        if (!keys.size) { setThermal(null); break; }
        setThermal({ entId: hitId, keys: [...keys] });
        break;
      }
    }
  };

  // Применение последнего движения мыши: состояние курсора и drag-операции
  // обновляются одним пакетом не чаще раза в кадр (см. onPointerMove).
  const flushMove = useCallback(() => {
    moveRaf.current = 0;
    const m = moveData.current;
    if (!m) return;
    setMouse({ ...m });
    const d = drag.current;
    if (!d) return;
    if (d.mode === 'pan') {
      setView({ ...d.view0, ox: d.view0.ox + (m.px - d.startPx.x), oy: d.view0.oy + (m.py - d.startPx.y) });
    } else if (d.mode === 'move') {
      const mdx = m.rx - d.startWorld.x, mdy = m.ry - d.startWorld.y;
      if (!d.moved && Math.hypot(mdx, mdy) * view.s < 4) return;
      let sdx = m.alt ? mdx : M.snap(mdx, defs.grid);
      let sdy = m.alt ? mdy : M.snap(mdy, defs.grid);
      if (!m.alt && defs.snapOn && defs.snapObj) {
        // «умные» направляющие: край/центр выделения прилипает к краям и центрам соседей
        if (!d.statics) {
          const others = d.doc0.entities.filter((e) => !selRef.current.has(e.id));
          d.statics = collectSnapTagged(others, false);
        }
        const box = selBBox(d.doc0.entities, selRef.current);
        if (box) {
          const tol = 8 / Math.max(view.s, 0.01);
          const res = alignSnap(box, sdx, sdy, d.statics, tol);
          sdx = res.dx; sdy = res.dy;
          d.guides = res.guides;
        }
      } else {
        d.guides = undefined;
      }
      const first = !d.moved;
      d.moved = true;
      d.dx = sdx; d.dy = sdy;
      if (first) {
        // первый сдвиг — прячем оригинал из базы, теперь рисуем только превью в оверлее
        setDragTick(t => t + 1);
      }
      // превью рисуется в оверлее, документ не клонируем каждый кадр — меньше фризов
    } else if (d.mode === 'node') {
      const mdx = m.rx - d.startWorld.x, mdy = m.ry - d.startWorld.y;
      if (!d.moved && Math.hypot(mdx, mdy) * view.s < 4) return;
      let target = snapPt({ x: m.rx, y: m.ry }, m.alt);
      if (m.sh) {
        const origin = d.doc0.entities.find((x) => x.id === d.entId);
        const start = origin && (origin.kind === 'track' || origin.kind === 'poly') ? origin.pts[d.idx] : null;
        if (start) target = Math.abs(mdx) >= Math.abs(mdy) ? { x: target.x, y: start.y } : { x: start.x, y: target.y };
      }
      const first = !d.moved;
      d.moved = true;
      d.preview = target;
      if (first) setDragTick(t => t + 1);
    } else if (d.mode === 'comment') {
      const dx = m.rx - d.startWorld.x, dy = m.ry - d.startWorld.y;
      if (!d.moved && Math.hypot(dx, dy) * view.s < 4) return;
      const first = !d.moved;
      d.moved = true;
      d.preview = snapPt({ x: d.origin.x + dx, y: d.origin.y + dy }, m.alt);
      if (first) setDragTick(t => t + 1);
    } else if (d.mode === 'imgmove') {
      const dx = m.rx - d.startWorld.x, dy = m.ry - d.startWorld.y;
      if (!d.moved && Math.hypot(dx, dy) * view.s < 4) return;
      const first = !d.moved;
      d.moved = true;
      d.preview = snapPt({ x: d.origin.x + dx, y: d.origin.y + dy }, m.alt);
      if (first) setDragTick(t => t + 1);
    } else if (d.mode === 'imgresize') {
      const mdx = m.rx - d.startWorld.x, mdy = m.ry - d.startWorld.y;
      if (!d.moved && Math.hypot(mdx, mdy) * view.s < 4) return;
      // масштаб от противоположного угла, пропорции сохраняются; Alt — свободно
      let nw: number, nh: number;
      if (m.alt) {
        nw = Math.max(2, M.snap(m.rx - d.startWorld.x + d.originW, defs.grid));
        nh = Math.max(2, M.snap(m.ry - d.startWorld.y + d.originH, defs.grid));
      } else {
        const k = Math.max(0.05,
          Math.abs(mdx) >= Math.abs(mdy)
            ? (d.originW + mdx) / Math.max(0.01, d.originW)
            : (d.originH + mdy) / Math.max(0.01, d.originH));
        nw = Math.max(2, M.snap(d.originW * k, defs.grid));
        nh = Math.max(2, M.snap(d.originH * k, defs.grid));
      }
      const first = !d.moved;
      d.moved = true;
      d.previewW = nw; d.previewH = nh;
      if (first) setDragTick(t => t + 1);
    }
  }, [view.s, defs.grid, snapPt]);

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const now = performance.now();
    notePointer(palmRef.current, e, now);
    if (isPalmTouch(palmRef.current, e, now)) return;
    const { px, py } = getPos(e);

    // жест двумя пальцами: панорама центроидом + масштаб щипком
    const g = gestureRef.current;
    if (e.pointerType === 'touch' && g.has(e.pointerId)) {
      const cur = g.move(e.pointerId, px, py);
      const base = g.base;
      const v0 = gestureView0.current;
      if (cur && base && v0) {
        setView({ ...gestureView(base, cur, v0), mir: v0.mir });
        return;
      }
      if (g.residue) return; // остаток жеста: этот палец ничего не делает
      // одиночный палец: жеста нет — обычная обработка ниже (перетаскивания)
    }

    // отложенный тап/штрих: следим за «это уже перетаскивание», штрих стилусом
    // собираем из буфера высокой частоты — кривая получается гладкой
    const tap = pendingTap.current;
    const stroke = penStroke.current;
    if (tap && e.pointerId === tap.id) {
      if (!tap.moved && Math.hypot(px - tap.px, py - tap.py) > TAP_SLOP_PX) tap.moved = true;
      if (stroke && e.pointerType === 'pen') {
        const rect = overRef.current!.getBoundingClientRect();
        for (const s of coalescedSamples(e)) {
          const ww = toWorld(view, s.x - rect.left, s.y - rect.top);
          const last = stroke.samples[stroke.samples.length - 1];
          if (!last || Math.hypot(ww.x - last.x, ww.y - last.y) > 1e-6)
            stroke.samples.push({ x: ww.x, y: ww.y, pressure: s.pressure });
        }
      }
    }

    const w = toWorld(view, px, py);
    const terminal = tool === 'track' ? trackTerminal(w, e.altKey) : null;
    const sp = terminal ? { x: terminal.x, y: terminal.y } : snapPt(w, e.altKey);
    moveData.current = { px, py, wx: sp.x, wy: sp.y, rx: w.x, ry: w.y, alt: e.altKey, sh: e.shiftKey };
    const d = drag.current;
    // мини-корзина: подсвечиваем, пока объект тащат прямо на неё
    if (d && (d.mode === 'move' || d.mode === 'comment' || d.mode === 'imgmove') && d.moved) {
      const hot = overTrash(e.clientX, e.clientY);
      setTrashHot((h) => (h === hot ? h : hot));
    }
    // рамку выделения обновляем синхронно — её читает onPointerUp
    if (d && d.mode === 'marquee') d.curWorld = w;
    if (!moveRaf.current) moveRaf.current = requestAnimationFrame(flushMove);
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const now = performance.now();
    notePointer(palmRef.current, e, now);
    if (e.pointerType === 'pen') notePenUp(palmRef.current);

    const g = gestureRef.current;
    const tap = pendingTap.current;
    if (e.pointerType === 'touch') {
      const wasGesture = g.active || g.residue;
      g.up(e.pointerId);
      if (g.touches === 0) gestureView0.current = null;
      if (wasGesture || g.residue) {
        // жест или его остаток: отложенный тап отменяется
        if (tap && e.pointerId === tap.id) { pendingTap.current = null; penStroke.current = null; }
        return;
      }
      if (tap && e.pointerId === tap.id) {
        pendingTap.current = null;
        if (!tap.moved) handleDown(tap.ev); // тап: то же действие, что было бы по нажатию мышью
        return;
      }
      // drag-режимы (перетаскивание, маркиза) — обычный путь ниже
    } else if (isPalmTouch(palmRef.current, e, now)) return;

    // стилус: тап — прежняя точка дорожки; штрих — дорожки с шириной от нажима
    if (tap && e.pointerId === tap.id) {
      pendingTap.current = null;
      const stroke = penStroke.current;
      penStroke.current = null;
      if (!tap.moved) {
        handleDown(tap.ev);
      } else if (stroke) {
        const tracks = strokeToTracks(stroke.samples, stroke.baseW, stroke.layer);
        if (tracks)
          addEnts(tracks, tracks.length > 1 ? `Штрих стилусом: ${tracks.length} дорожки` : 'Дорожка стилусом');
      }
      return;
    }

    // дожидаться кадра нельзя: применяем последнее движение сразу
    if (moveRaf.current) { cancelAnimationFrame(moveRaf.current); flushMove(); }
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    // бросок в мини-корзину: объекты удаляются вместо перемещения
    // (жест явный — вопрос «удалить?» не нужен, действие отменяется Ctrl+Z)
    if (trashHot) setTrashHot(false);
    if ((d.mode === 'move' || d.mode === 'comment' || d.mode === 'imgmove') && d.moved && overTrash(e.clientX, e.clientY)) {
      setDragTick((t) => t + 1);
      if (d.mode === 'move') {
        doDeleteSel();
      } else if (d.mode === 'imgmove') {
        deleteImageById(d.imgId);
      } else {
        const next = M.cloneDoc(doc);
        next.comments = (next.comments ?? []).filter((c) => c.id !== d.commentId);
        commit(next, 'Удалён комментарий');
        setActiveCommentId(null);
      }
      return;
    }
    if (d.mode === 'move' && d.moved) {
      // финальный коммит — только один раз, а не каждый кадр
      const nd = M.cloneDoc(d.doc0);
      nd.entities.forEach((ent) => {
        if (selRef.current.has(ent.id)) M.translateEnt(ent, d.dx, d.dy);
      });
      const n = selRef.current.size;
      commit(nd, n > 1 ? `Перемещение элементов: ${n}` : 'Перемещение объекта');
      setDragTick(t => t + 1);
    } else if (d.mode === 'node' && d.moved && d.preview) {
      const nd = M.cloneDoc(d.doc0);
      const t = nd.entities.find((x) => x.id === d.entId);
      if (t && (t.kind === 'track' || t.kind === 'poly') && t.pts[d.idx]) {
        if (t.kind === 'track') moveTrackNode(nd.entities, t.id, d.idx, d.preview);
        else t.pts[d.idx] = d.preview;
        commit(nd, 'Сдвинут узел');
      }
      setDragTick(t => t + 1);
    } else if (d.mode === 'comment') {
      const comment = (doc.comments ?? []).find((item) => item.id === d.commentId);
      if (!comment) return;
      setActiveCommentId(comment.id);
      if (d.moved && (Math.abs(d.preview.x - comment.x) > 1e-6 || Math.abs(d.preview.y - comment.y) > 1e-6)) {
        const next = M.cloneDoc(doc);
        next.comments = (next.comments ?? []).map((item) => item.id === comment.id
          ? { ...item, x: d.preview.x, y: d.preview.y }
          : item);
        commit(next, 'Перемещена метка ревью');
      } else if (!d.moved) {
        setCommentEdit({ id: comment.id, x: comment.x, y: comment.y, text: comment.text });
      }
    } else if (d.mode === 'imgmove') {
      const img = (doc.images ?? []).find((item) => item.id === d.imgId);
      if (!img) return;
      if (d.moved && (Math.abs(d.preview.x - img.x) > 1e-6 || Math.abs(d.preview.y - img.y) > 1e-6)) {
        const next = M.cloneDoc(doc);
        next.images = (next.images ?? []).map((item) => item.id === d.imgId
          ? { ...item, x: d.preview.x, y: d.preview.y }
          : item);
        commit(next, 'Перемещена картинка-подложка');
      }
    } else if (d.mode === 'imgresize') {
      const img = (doc.images ?? []).find((item) => item.id === d.imgId);
      if (!img) return;
      if (d.moved && (Math.abs(d.previewW - img.w) > 1e-6 || Math.abs(d.previewH - img.h) > 1e-6)) {
        const next = M.cloneDoc(doc);
        next.images = (next.images ?? []).map((item) => item.id === d.imgId
          ? { ...item, w: d.previewW, h: d.previewH }
          : item);
        commit(next, 'Масштаб картинки-подложки');
      }
    } else if (d.mode === 'marquee') {
      const x1 = Math.min(d.startWorld.x, d.curWorld.x), x2 = Math.max(d.startWorld.x, d.curWorld.x);
      const y1 = Math.min(d.startWorld.y, d.curWorld.y), y2 = Math.max(d.startWorld.y, d.curWorld.y);
      if ((x2 - x1) * view.s > 4 || (y2 - y1) * view.s > 4) {
        const ns = new Set<string>();
        for (const ent of doc.entities) {
          if (!entVisible(ent)) continue;
          if (entityBlocked(ent.id)) continue;   // замок объекта/его слоя, включая группу
          const b = M.entBBox(ent);
          if (b[0] <= x2 && b[2] >= x1 && b[1] <= y2 && b[3] >= y1) ns.add(ent.id);
        }
        // группа попадает в рамку целиком: достаточно задеть один её элемент
        const full = unlockedSelection(ns);
        if (e.shiftKey) setSel((s) => unlockedSelection([...s, ...full]));
        else setSel(full);
      }
    }
  };

  /** Двойной клик по звену добавляет узел, по существующему узлу — удаляет. */
  const onDblClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (draft?.t === 'track') { commitTrack(); return; }
    if (draft?.t === 'poly') { commitPoly(); return; }
    if (tool !== 'select') return;

    const { px, py } = getPos(e);
    const p = toWorld(view, px, py);
    const isSeg = (en?: M.Entity | null): en is M.Track | M.Poly =>
      !!en && (en.kind === 'track' || en.kind === 'poly');
    const hitId = hitAt(p);
    const hit = hitId ? doc.entities.find((x) => x.id === hitId) : undefined;
    // Выбранная дорожка остаётся доступной даже под деталями на плате.
    const target: M.Track | M.Poly | null = isSeg(hit) ? hit : editEnt;
    if (!target || sel.size !== 1 || !sel.has(target.id)) return;

    const act = nodeAction(target.pts, p, {
      closed: target.kind === 'poly',
      hitTol: segTol(target),
      nodeTol: 7 / view.s,
    });
    if (!act) return;

    if (act.kind === 'delete') { deleteEditNode(target.id, act.idx); return; }
    if (act.kind !== 'insert') return;
    const ins = insertNodeAtEnt(target, p, e.altKey);
    if (!ins) return;
    setEditNode(ins.idx);
    if (ins.added) commit(ins.next, 'Добавлен узел дорожки');
    setTrackMsg({ msg: NODE_HINT, ok: true });
  };

  const onWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    // Настройки: колесом можно не масштабировать, а инвертировать или сменить шаг.
    const p = prefsRef.current;
    if (!p.wheelZoom) return;
    const step = p.zoomStep > 1.01 ? p.zoomStep : 1.28;
    const up = p.invertWheel ? e.deltaY > 0 : e.deltaY < 0;
    const { px, py } = getPos(e);
    zoomAt(px, py, up ? step : 1 / step);
  };

  // ---------------- клавиатура ----------------
  /**
   * «сочетание → действие» из настроек. Пересобирается при смене привязок:
   * пользователь назначает клавишу в окне настроек — и она сразу работает.
   */
  const hotkeyIndex = useMemo(() => reverseHotkeys(prefs.hotkeys), [prefs.hotkeys]);

  const keyHandler = useCallback((e: KeyboardEvent) => {
    // В режимах «Лазерный» и «3D моделирование» горячие клавиши платы не работают:
    // там свои сочетания (см. ui/laser.tsx), иначе правки уходили бы в невидимую плату.
    if (modeRef.current !== 'pcb') return;
    if (routeWorker.current) {
      if (e.code === 'Escape') { routeWorker.current.terminate(); routeWorker.current = null; setRouting(null); setRouteMsg({ msg: 'Трассировка отменена. Плата не изменена.', ok: null }); }
      e.preventDefault(); return;
    }
    if (dialog || preview || routeVariants || commentEdit) return;   // окно открыто — плату не трогаем
    const t = e.target as HTMLElement;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;

    // Какое действие стоит за нажатым сочетанием — решает настройка
    // «Горячие клавиши» (окно настроек), а не жёстко прописанный switch.
    const combo = comboOf(e);
    if (!combo) return;
    const action = hotkeyIndex.get(combo);
    if (!action) return;
    e.preventDefault();

    // Инструменты: действие вида tool.<id> — просто переключает инструмент
    if (action.startsWith('tool.')) {
      const id = action.slice(5) as ToolId2;
      if (TOOLS.some((x) => x.id === id)) setTool(id);
      return;
    }

    // сдвиг стрелками: шаг сетки, Shift — в 10 раз больше, Alt — в 10 раз меньше
    const stepNudge = defs.grid * (e.shiftKey ? 10 : e.altKey ? 0.1 : 1);
    // шаг масштабирования — общая настройка (колесо мыши и клавиши ±)
    const zoomStep = prefsRef.current.zoomStep > 1.01 ? prefsRef.current.zoomStep : 1.3;
    const zoomBy = (f: number) => zoomAt(size.w / 2, size.h / 2, f);

    switch (action) {
      // ---------------- файл ----------------
      case 'file.new': setDialog('new'); return;
      case 'file.open': fileRef.current?.click(); return;
      case 'file.save': savePrimary(); return;
      case 'file.export': setDialog('export'); return;
      case 'file.panelize': setDialog('panelize'); return;
      case 'file.autoplace': setDialog('autoplace'); return;
      case 'file.cnc': setDialog('cnc'); return;
      case 'file.inventory': setDialog('inventory'); return;
      case 'file.stats': setDialog('stats'); return;
      case 'file.imgimport': setDialog('imgimport'); return;

      // ---------------- правка ----------------
      case 'edit.undo': undo(); return;
      case 'edit.redo': redo(); return;
      // скрытые и заблокированные объекты в «выделить всё» не попадают:
      // иначе их случайно сдвинут или удалят вместе с остальным
      case 'edit.selectAll':
        setSel(unlockedSelection(doc.entities.filter(entVisible).map((en) => en.id)));
        return;
      case 'edit.copy': copySel(); return;
      case 'edit.paste': startPaste(); return;
      case 'edit.duplicate': duplicateSel(); return;
      case 'edit.delete':
        // В «Выборе» Del удаляет узел, если он выбран, иначе — элементы.
        if (tool === 'select' && editNode != null && editEnt) deleteEditNode(editEnt.id, editNode);
        else if (activeImageId && !sel.size) deleteImageById(activeImageId);
        else deleteSel();
        return;
      case 'edit.rotate':
        if (place) setPlaceRot((r) => (r + 90) % 360);
        else rotateSel();
        return;
      case 'edit.mirror': mirrorSel(); return;
      case 'edit.side': if (place) setPlaceSide((s) => (s === 'top' ? 'bottom' : 'top')); return;
      case 'edit.group': groupSel(); return;
      case 'edit.ungroup': ungroupSel(); return;
      case 'edit.nudgeLeft': nudge(-stepNudge, 0); return;
      case 'edit.nudgeRight': nudge(stepNudge, 0); return;
      case 'edit.nudgeUp': nudge(0, stepNudge); return;
      case 'edit.nudgeDown': nudge(0, -stepNudge); return;
      case 'edit.find': setFindOpen(true); setFindFocus((f) => f + 1); return;
      case 'edit.history': setDialog('history'); return;
      // панель «Объекты» слева: сразу в строку поиска — ищем объект на плате
      case 'edit.objects': setLeftTab('objects'); setObjFocus((f) => f + 1); return;

      // ---------------- вид ----------------
      case 'view.fit': fit(); return;
      case 'view.zoomIn': zoomBy(zoomStep); return;
      case 'view.zoomOut': zoomBy(1 / zoomStep); return;
      case 'view.mirrorView': setView((v) => ({ ...v, mir: !v.mir })); return;
      case 'view.layer': {
        const other: 'k1' | 'k2' = activeCu === 'k1' ? 'k2' : 'k1';
        if (other === 'k1' && M.isSingleSided(doc)) {
          setTrackMsg({ msg: 'Односторонняя плата: медь только на K2, менять слой некуда.', ok: false });
          return;
        }
        if (draft?.t === 'track') {
          // точка смены слоя на текущей позиции курсора
          setDraft((d2) => {
            if (!d2 || d2.t !== 'track') return d2;
            return { ...d2, pts: [...d2.pts, { x: mouse.wx, y: mouse.wy, layer: other }] };
          });
        }
        setActiveCu(other);
        return;
      }
      case 'view.gridNext': setDefs({ grid: cycleGrid(defs.grid, 1), gridUnit: defs.gridUnit }); return;
      case 'view.gridPrev': setDefs({ grid: cycleGrid(defs.grid, -1) }); return;
      case 'view.snapToggle': setDefs({ snapOn: !defs.snapOn }); return;
      case 'view.drc': setDefs({ drcEnabled: !defs.drcEnabled }); return;

      // ---------------- окна и программа ----------------
      // I — строка генератора: создать/поправить деталь, не снимая рук с клавиатуры
      case 'gen.focus':
        if (tool !== 'route') {
          setLeftTab('lib'); setLibTab('gen');
          const el = document.getElementById('gen-query') as HTMLInputElement | null;
          el?.focus(); el?.select();
        }
        return;
      case 'app.preview': setDialog('board-preview'); return;
      case 'app.preview2d': setBoardPreviewTab('2d'); setDialog('board-preview'); return;
      case 'app.preview3d': setBoardPreviewTab('3d'); setDialog('board-preview'); return;
      case 'app.theme': setTheme((t) => (t === 'dark' ? 'light' : 'dark')); return;
      case 'app.colors': setDialog('colors'); return;
      case 'app.uib': setDialog('uib'); return;
      case 'app.about': setDialog('about'); return;
      case 'app.tour': setPrefs({ setSection: 'learn' }); setDialog('settings'); return;
      case 'app.settings': setDialog('settings'); return;
      case 'app.cancel': finishOrCancel(); return;
      default: return;
    }
  }, [
    hotkeyIndex, dialog, routeVariants, commentEdit, doc, undo, redo, savePrimary, copySel, startPaste,
    duplicateSel, finishOrCancel, deleteSel, place, preview, rotateSel, mirrorSel, draft, unlockedSelection,
    activeCu, mouse.wx, mouse.wy, fit, zoomAt, size, nudge, defs.grid, defs.gridUnit,
    defs.snapOn, defs.drcEnabled, setDefs, setTool, groupSel, ungroupSel, tool, editEnt,
    editNode, deleteEditNode, setTheme, setPrefs,
  ]);

  const keyRef = useRef(keyHandler);
  keyRef.current = keyHandler;
  useEffect(() => {
    const h = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  // ---------------- отрисовка ----------------
  // zEnts — плоский список в порядке отрисовки, строится из уже развёрнутых примитивов
  const zEnts = useMemo(() => {
    const under: M.Entity[] = [], over: M.Entity[] = [];
    for (let i = 0; i < expanded.length; i++) {
      const e = expanded[i];
      if (e.kind === 'pad' || e.kind === 'via') over.push(e);
      else under.push(e);
    }
    return [...under, ...over];
  }, [expanded]);
  // Габариты всех примитивов одной таблицей: кадр больше не вызывает entBBox
  // на каждый элемент (см. drawFlat/bboxArray в pcb/render.ts).
  const zBoxes = useMemo(() => bboxArray(zEnts), [zEnts]);
  // Во время перетаскивания база рисует плату без выбранных/перетаскиваемых —
  // списки строятся один раз на начало перетаскивания, а не каждый кадр.
  const dragFilter = useMemo(() => {
    const d = drag.current;
    if (!d || d.mode === 'pan' || d.mode === 'marquee' || !d.moved) return null;
    if (d.mode === 'move') {
      const ids = selRef.current;
      return { mode: 'move' as const, ents: zEnts.filter(e => !ids.has(e.id) && !ids.has(e.id.split(':')[0])) };
    }
    if (d.mode === 'node') {
      return { mode: 'node' as const, ents: zEnts.filter(e => e.id !== d.entId && !e.id.startsWith(d.entId + ':')) };
    }
    return null;
    // dragTick меняется на старте/конце перетаскивания — этого достаточно
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zEnts, dragTick, sel]);

  // boardClearance — тяжёлая O(n²) проверка, не должна фризить UI при каждом движении.
  // Делаем её асинхронно с дебаунсом и храним в состоянии, а не в синхронном useMemo.
  const [boardClearance, setBoardClearance] = useState<TrackClearanceViolation[]>([]);
  useEffect(() => {
    if (!defs.drcEnabled) { setBoardClearance([]); return; }
    let alive = true;
    const t = setTimeout(() => {
      // requestIdleCallback если есть, иначе сразу
      const run = () => {
        if (!alive) return;
        try {
          const res = trackClearance(expanded as any, defs.drcClear);
          if (alive) setBoardClearance(res);
        } catch { if (alive) setBoardClearance([]); }
      };
      const ric = (globalThis as any).requestIdleCallback as ((cb: () => void, opts?: any) => number) | undefined;
      if (ric) ric(run, { timeout: 300 });
      else run();
    }, 180);
    return () => { alive = false; clearTimeout(t); };
  }, [expanded, defs.drcEnabled, defs.drcClear]);

  // «Живой» DRC под курсором — самая тяжёлая проверка в кадре. На среднем и
  // слабом профиле обновляем её реже (perfLevel.liveMs), а не каждый кадр
  // движения мыши: подсказка остаётся, но плата не «думает» 60 раз в секунду.
  // Троттлинг включается только когда живая подсказка действительно нужна —
  // в покое никаких таймеров (важно и для батареи, и для тестов).
  const liveNeeded = defs.drcEnabled && draft?.t === 'track' && draft.pts.length > 0;
  const liveCursor = useLiveCursor(mouse, liveNeeded ? perfLevel.liveMs : 0);
  const liveClearance = useMemo(() => {
    if (!defs.drcEnabled || draft?.t !== 'track' || !draft.pts.length) return EMPTY_MARKS;
    const pts = draft.pts, last = pts[pts.length - 1];
    const terminal = trackTerminal({ x: liveCursor.rx, y: liveCursor.ry }, liveCursor.alt);
    const target = terminal ?? { x: liveCursor.wx, y: liveCursor.wy };
    const next = terminal ? terminalPath(last, target, defs.angle) : [constrain(last, target)];
    const tracks: M.Track[] = pts.slice(1).map((p, i) => ({
      id: 'drc-draft', kind: 'track', pts: [pts[i], p], layer: pts[i].layer, w: defs.trackW,
    }));
    tracks.push({ id: 'drc-live', kind: 'track', pts: [last, ...next], layer: activeCu, w: defs.trackW });
    return trackClearance(expanded as any, defs.drcClear, tracks);
  }, [expanded, defs.drcEnabled, defs.drcClear, defs.trackW, defs.angle, draft,
    liveCursor.rx, liveCursor.ry, liveCursor.wx, liveCursor.wy, liveCursor.alt, trackTerminal, constrain, activeCu]);
  // Пустой список — всегда один и тот же объект: холст меток и оверлей не
  // перерисовываются впустую на каждое движение мыши, когда нарушений нет.
  const clearanceMarks = useMemo(() => {
    const list = [...activeClearance(boardClearance, doc.ignoredClearance), ...liveClearance]
      .filter(v => !hidden.has(v.layer));
    return list.length ? list : EMPTY_MARKS;
  }, [boardClearance, liveClearance, hidden, doc.ignoredClearance]);
  const hasClearanceMarks = clearanceMarks.length > 0;

  const outlineKey = useMemo(() => {
    // ключ только по контуру — плата не пересчитывается при движении дорожек
    const ol = zEnts.filter(e => (e as any).layer === 'outline');
    // быстрый хеш: id + координаты, без JSON.stringify всего doc
    let s = '' + ol.length + '|' + doc.w + '|' + doc.h + '|';
    for (let i = 0; i < ol.length; i++) {
      const e = ol[i] as any;
      s += e.id + ':' + (e.kind) + ':' + (e.x ?? '') + ',' + (e.y ?? '') + ',' + (e.x1 ?? '') + ',' + (e.y1 ?? '') + ',' + (e.x2 ?? '') + ',' + (e.y2 ?? '') + ',' + (e.w ?? '') + ',' + (e.h ?? '') + ',' + (e.r ?? '') + ';';
    }
    return s;
  }, [zEnts, doc.w, doc.h]);
  const substrate = useMemo(() => {
    const outlineEnts = zEnts.filter(e => (e as any).layer === 'outline');
    return boardShape(doc, outlineEnts as any);
  }, [outlineKey]);

  // WebGL-сцена документа: создаётся один раз; при потере контекста — пересоздаётся
  // (браузер может отобрать WebGL под нагрузкой — тогда просто вернётся старый путь).
  useEffect(() => {
    if (!glEnabled) return;
    const cv = glRef.current;
    if (!cv) return;
    const scene = new GlScene(cv, () => setGlTick((t) => t + 1));
    if (!scene.ok) return;
    glSceneRef.current = scene;
    glCache.current = null;
    return () => { scene.dispose(); glSceneRef.current = null; };
  }, [glEnabled, glTick]);

  // ---------------- отрисовка: базовый слой (сетка + плата) ----------------
  // Перерисовывается только когда меняются плата/вид/слои/выделение/тема —
  // движение мыши базовый слой НЕ трогает (кроме старта/конца перетаскивания).
  // Во время перетаскивания выбранных элементов база рисует плату без них,
  // а превью — в оверлее: меньше клонирований doc и меньше фризов.
  useEffect(() => {
    const cv = baseRef.current;
    if (!cv) return;
    cancelAnimationFrame(baseRaf.current);
    baseRaf.current = requestAnimationFrame(() => {
      baseRaf.current = 0;
      const t0 = performance.now();
      const dpr = perfDpr();
      if (cv.width !== Math.round(size.w * dpr)) cv.width = Math.round(size.w * dpr);
      if (cv.height !== Math.round(size.h * dpr)) cv.height = Math.round(size.h * dpr);
      cv.style.width = size.w + 'px';
      cv.style.height = size.h + 'px';
      const ctx = cv.getContext('2d')!;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // фон
      ctx.fillStyle = COLORS.bg;
      ctx.fillRect(0, 0, size.w, size.h);

      // Подложка следует контуру; объекты за краем не скрываем — их можно исправить.
      boardPath(ctx, substrate, p => { const q = toPx(p.x, p.y); return { x: q.px, y: q.py }; });
      ctx.fillStyle = COLORS.board;
      ctx.fill('evenodd');

      // сетка (шаг, вид, подразбиение, «главные» линии и начало — из настроек)
      drawGrid(ctx, gridConf, view, size.w, size.h, {
        minor: COLORS.grid, major: COLORS.gridMajor, origin: COLORS.gridOrigin,
      }, dpr);

      // оси начала координат
      if (defs.showAxes) {
        ctx.strokeStyle = COLORS.axes;
        ctx.lineWidth = 1;
        const o = toPx(0, 0);
        ctx.beginPath();
        if (o.px >= 0 && o.px <= size.w) { ctx.moveTo(o.px + 0.5, 0); ctx.lineTo(o.px + 0.5, size.h); }
        if (o.py >= 0 && o.py <= size.h) { ctx.moveTo(0, o.py + 0.5); ctx.lineTo(size.w, o.py + 0.5); }
        ctx.stroke();
      }

      // Картинки-подложки (схема подключений) — под геометрией платы;
      // перетаскиваемая/масштабируемая рисуется в оверлее как превью.
      {
        const dr = drag.current;
        const movingImg = dr && (dr.mode === 'imgmove' || dr.mode === 'imgresize') && dr.moved ? dr.imgId : null;
        for (const img of doc.images ?? []) {
          if (img.id === movingImg) continue;
          const bmp = getImageBitmap(img.src, () => setImgTick((t) => t + 1));
          drawBoardImage(ctx, view, img, bmp, {
            alpha: imgOpPreview != null && img.id === activeImageId ? imgOpPreview : undefined,
            selected: img.id === activeImageId,
          });
        }
      }

      // документ: примитивы вне видимого прямоугольника не рисуются
      const cA = toWorld(view, 0, 0), cB = toWorld(view, size.w, size.h);
      const clipPad = 4 / view.s + 2;
      const clip = {
        x1: Math.min(cA.x, cB.x) - clipPad, x2: Math.max(cA.x, cB.x) + clipPad,
        y1: Math.min(cA.y, cB.y) - clipPad, y2: Math.max(cA.y, cB.y) + clipPad,
      } as const;
      // объекты, скрытые в панели «Объекты», не рисуются (геометрия платы,
      // DRC и экспорт их по-прежнему видят)
      const skip = hiddenEnts.size ? hiddenEnts : null;
      const dragNow = drag.current;
      const dragActive = (dragNow?.mode === 'move' && dragNow.moved) || (dragNow?.mode === 'node' && dragNow.moved);
      const gl = glEnabled ? glSceneRef.current : null;
      if (gl && !dragActive) {
        // Быстрый путь: готовая сцена WebGL (пересобирается только при правке
        // платы/слоёв/темы), кадр панорамы и зума — один draw call. Список
        // кэша — по идентичности: сцена строится после применения темы, цвета
        // берутся из актуального COLORS.
        const key: [unknown, unknown, unknown, unknown, unknown] = [zEnts, hidden, hiddenEnts, theme, colors];
        const cached = glCache.current;
        const stale = !cached || cached.key[0] !== key[0] || cached.key[1] !== key[1]
          || cached.key[2] !== key[2] || cached.key[3] !== key[3] || cached.key[4] !== key[4];
        if (stale) {
          const scene = buildScene(zEnts, {
            hidden, skip,
            colors: {
              board: COLORS.board, k1: COLORS.k1, k2: COLORS.k2, s1: COLORS.s1, s2: COLORS.s2,
              outline: COLORS.outline, both: COLORS.both, holeFill: COLORS.holeFill, holeRing: COLORS.holeRing,
            },
          });
          glCache.current = { key, scene };
          gl.setScene(scene);
        }
        gl.render(view, size.w, size.h, dpr);
        ctx.drawImage(glRef.current!, 0, 0, size.w, size.h);
        // текст и размерные линии — обычным canvas поверх (шрифты и стрелки)
        const textOpts = { hidden, skip: skip && skip.size ? skip : undefined };
        for (let i = 0; i < zEnts.length; i++) {
          const ent = zEnts[i];
          if (ent.kind !== 'text' && ent.kind !== 'dim') continue;
          if (zBoxes) {
            const k = i * 4;
            if (zBoxes[k + 2] < clip.x1 || zBoxes[k] > clip.x2 || zBoxes[k + 3] < clip.y1 || zBoxes[k + 1] > clip.y2) continue;
          }
          drawEnt(ctx, view, ent, textOpts);
        }
      } else if (dragNow?.mode === 'move' && dragNow.moved && dragFilter?.mode === 'move') {
        // во время перетаскивания не рисуем выбранное в базе — оно в оверлее
        drawFlat(ctx, view, dragFilter.ents, hidden, clip, null, skip);
      } else if (dragNow?.mode === 'node' && dragNow.moved && dragFilter?.mode === 'node') {
        drawFlat(ctx, view, dragFilter.ents, hidden, clip, null, skip);
      } else {
        drawFlat(ctx, view, zEnts, hidden, clip, zBoxes, skip);
      }

      // выделение
      if (sel.size) {
        ctx.save();
        // один объект настроек на весь список: drawEnt не принимает Set по ссылке,
        // а создавать его для каждого выделенного элемента — лишний мусор в кадре
        const selDraw = { tint: COLORS.sel, alpha: 0.5, hidden: new Set<M.LayerId>() };
        for (const ent of doc.entities) {
          if (!sel.has(ent.id)) continue;
          drawEnt(ctx, view, ent, selDraw);
          const b = M.entBBox(ent);
          const p1 = toPx(b[0], b[1]), p2 = toPx(b[2], b[3]);
          ctx.strokeStyle = COLORS.sel;
          ctx.setLineDash([4, 3]);
          ctx.lineWidth = 1;
          ctx.strokeRect(Math.min(p1.px, p2.px) - 2.5, Math.min(p1.py, p2.py) - 2.5,
            Math.abs(p2.px - p1.px) + 5, Math.abs(p2.py - p1.py) + 5);
          ctx.setLineDash([]);
        }
        ctx.restore();
      }

      // группы: рамка и подпись группы, которой касается выделение
      if (selGroups.length) {
        ctx.save();
        ctx.font = '11px sans-serif';
        for (const g of selGroups) {
          const b = groupBBox(doc, g);
          if (!b) continue;
          const p1 = toPx(b[0], b[1]), p2 = toPx(b[2], b[3]);
          const x = Math.min(p1.px, p2.px) - 7, y = Math.min(p1.py, p2.py) - 7;
          const w = Math.abs(p2.px - p1.px) + 14, h = Math.abs(p2.py - p1.py) + 14;
          ctx.strokeStyle = COLORS.sel;
          ctx.globalAlpha = 0.9;
          ctx.lineWidth = 1.2;
          ctx.setLineDash([7, 4]);
          ctx.strokeRect(x, y, w, h);
          ctx.setLineDash([]);
          // имя группы: над рамкой, а если там край холста — под ней
          const label = `${g.name} · ${g.ids.length}`;
          const tw = ctx.measureText(label).width;
          const baseline = y - 6 > 12 ? y - 6 : y + h + 15;
          ctx.globalAlpha = 1;
          ctx.fillStyle = CANVAS_UI.labelBg;
          ctx.fillRect(x, baseline - 11, tw + 10, 14);
          ctx.fillStyle = COLORS.sel;
          ctx.fillText(label, x + 5, baseline);
        }
        ctx.restore();
      }

      // автотрассировка: зоны зазора вокруг отверстий (ближе дорожка не подойдёт)
      if (tool === 'route' && defs.rtHoleClear > 0) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255,180,60,.45)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        for (const e of zEnts) {
          let r = 0;
          if (e.kind === 'pad' && e.drill > 0) r = e.size / 2;
          else if (e.kind === 'via') r = e.size / 2;
          else if (e.kind === 'hole') r = e.d / 2;
          else continue;
          const q = toPx(e.x, e.y);
          const rr = (r + defs.rtHoleClear) * view.s;
          if (q.px < -rr || q.py < -rr || q.px > size.w + rr || q.py > size.h + rr) continue;
          ctx.beginPath(); ctx.arc(q.px, q.py, rr, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.restore();
      }

      // Цветные группы и воздушные связи; это подсказки, не медь.
      if (tool === 'route' && routeMode === 'nets') {
        ctx.save();
        ctx.font = '11px sans-serif';
        (doc.nets ?? []).forEach((net, i) => {
          const points = net.pads.map((id) => netGeometry.ends.get(id)).filter((p): p is RouteEnd => !!p);
          ctx.strokeStyle = ctx.fillStyle = NET_COLORS[i % NET_COLORS.length];
          ctx.globalAlpha = activeNet && activeNet !== net.id ? 0.45 : 0.95;
          ctx.lineWidth = activeNet === net.id ? 2 : 1;
          ctx.setLineDash([4, 5]);
          const first = points[0];
          if (first) for (const p of points.slice(1)) {
            if (netGeometry.comp.get(first.entId!) === netGeometry.comp.get(p.entId!)) continue;
            const a = toPx(first.x, first.y), b = toPx(p.x, p.y);
            ctx.beginPath(); ctx.moveTo(a.px, a.py); ctx.lineTo(b.px, b.py); ctx.stroke();
          }
          ctx.setLineDash([]);
          for (const p of points) {
            const q = toPx(p.x, p.y), r = Math.max(6, p.r * view.s + 3);
            ctx.beginPath(); ctx.arc(q.px, q.py, r, 0, Math.PI * 2); ctx.stroke();
            ctx.fillText(net.rules?.w !== undefined ? `${net.name} · ${M.fmt(net.rules.w)} мм` : net.name, q.px + r + 3, q.py - r);
          }
        });
        ctx.restore();
      }

      // Превью перетаскиваемой/масштабируемой картинки-подложки
      {
        const dr = drag.current;
        if (dr && (dr.mode === 'imgmove' || dr.mode === 'imgresize') && dr.moved) {
          const img = (doc.images ?? []).find((item) => item.id === dr.imgId);
          if (img) {
            const preview: M.BoardImage = dr.mode === 'imgmove'
              ? { ...img, x: dr.preview.x, y: dr.preview.y }
              : { ...img, w: dr.previewW, h: dr.previewH };
            const bmp = getImageBitmap(img.src, () => setImgTick((t) => t + 1));
            drawBoardImage(ctx, view, preview, bmp, { preview: true, alpha: img.op });
          }
        }
      }

      // Комментарии ревью — отдельные экранные карточки, не геометрия Gerber/ЧПУ.
      const movingComment = drag.current?.mode === 'comment' && drag.current.moved ? drag.current.commentId : null;
      for (const comment of doc.comments ?? []) {
        if (comment.id === movingComment) continue;
        drawBoardComment(ctx, view, comment, size, comment.id === activeCommentId);
      }
      // Сообщаем профилю качества, сколько занял кадр: если стабильно тяжело,
      // уровень опустится сам (см. src/perf.ts).
      noteFrame(performance.now() - t0);
    });
  }, [
    doc, zEnts, substrate, view, hidden, hiddenEnts, sel, gridConf, defs.showAxes,
    defs.rtHoleClear, size, tool, routeMode, activeNet, netGeometry, theme, colors, toPx,
    selGroups, dragTick, activeCommentId, perfLevel.level,
    imgTick, imgOpPreview, activeImageId,
  ]);

  // «Тест цепи»: отдельный слой мигает через CSS, не перерисовывая плату
  // и не пересчитывая связность меди на каждом такте.
  useEffect(() => {
    const cv = probeRef.current;
    if (!cv) return;
    const dpr = perfDpr();
    if (cv.width !== Math.round(size.w * dpr)) cv.width = Math.round(size.w * dpr);
    if (cv.height !== Math.round(size.h * dpr)) cv.height = Math.round(size.h * dpr);
    cv.style.width = size.w + 'px';
    cv.style.height = size.h + 'px';
    const ctx = cv.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);
    if (tool !== 'probe' || !probe || !probeData) return;
    for (const e of probeData.flat) {
      if (probe.ents.has(e.id)) drawEnt(ctx, view, e, { tint: COLORS.probe });
    }
  }, [probe, probeData, tool, view, size, theme, colors, perfLevel.level]);

  // Поиск: подсветка выбранного результата — тот же слой и мигание, что у «Тест цепи»
  useEffect(() => {
    const cv = findRef.current;
    if (!cv) return;
    const dpr = perfDpr();
    if (cv.width !== Math.round(size.w * dpr)) cv.width = Math.round(size.w * dpr);
    if (cv.height !== Math.round(size.h * dpr)) cv.height = Math.round(size.h * dpr);
    cv.style.width = size.w + 'px';
    cv.style.height = size.h + 'px';
    const ctx = cv.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);
    if (!findHit) return;
    const ids = new Set(findHit.ids);
    for (const e of expanded) if (ids.has(e.id)) drawEnt(ctx, view, e, { tint: COLORS.probe });
  }, [findHit, expanded, view, size, theme, colors, perfLevel.level]);

  // Тепловизор: тёмная вуаль + цепь в тепловых цветах + бегущий пунктир тока.
  // Анимация — rAF только пока инструмент активен и цепь выбрана; на огромных
  // цепях (>900 участков) рисуем один статичный кадр без анимации.
  useEffect(() => {
    const cv = thermalRef.current;
    if (!cv) return;
    const dpr = perfDpr();
    if (cv.width !== Math.round(size.w * dpr)) cv.width = Math.round(size.w * dpr);
    if (cv.height !== Math.round(size.h * dpr)) cv.height = Math.round(size.h * dpr);
    cv.style.width = size.w + 'px';
    cv.style.height = size.h + 'px';
    const ctx = cv.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const res = tool === 'thermal' ? thermalResult : null;
    if (!res || !res.segs.length) { ctx.clearRect(0, 0, size.w, size.h); return; }
    const vis = res.segs.filter((s) => !hidden.has(s.layer));
    const trace = (pts: { x: number; y: number }[]): void => {
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const { px, py } = toPx(pts[i].x, pts[i].y);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
    };
    const frame = (t: number): void => {
      ctx.clearRect(0, 0, size.w, size.h);
      ctx.fillStyle = 'rgba(3,6,16,0.66)';
      ctx.fillRect(0, 0, size.w, size.h);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const s of vis) {
        const pts = s.flip ? [...s.pts].reverse() : s.pts;
        const wpx = Math.max(2.5, s.w * view.s);
        trace(pts);
        ctx.setLineDash([]);
        ctx.strokeStyle = thermalColor(s.t01);
        ctx.lineWidth = wpx;
        ctx.stroke();
        // ток: белый пунктир бежит от точки клика (фаза сдвинута по hop)
        trace(pts);
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = Math.max(1.2, Math.min(2.4, wpx * 0.3));
        ctx.setLineDash([7, 9]);
        ctx.lineDashOffset = s.hop * 16 - t / 28;
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.lineDashOffset = 0;
    };
    if (vis.length > 900) { frame(0); return; }
    let raf = 0;
    const tick = (t: number): void => { frame(t); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [thermalResult, tool, hidden, view, size, theme, colors, toPx, perfLevel.level]);

  // Предупреждения DRC («зазор дорожек») — отдельный холст между платой и оверлеем.
  // Пересчёт меток идёт по простоям и при правке, а не каждый кадр, поэтому слой
  // перерисовывается только на изменение меток/вида, а мигание делает CSS-анимация
  // (.canvas-drc). Так движение мыши и таймер не гоняют React ради подсветки.
  // DRC — только редактор: в печать, Gerber и ЧПУ метки не попадают.
  useEffect(() => {
    const cv = drcRef.current;
    if (!cv) return;
    const dpr = perfDpr();
    if (cv.width !== Math.round(size.w * dpr)) cv.width = Math.round(size.w * dpr);
    if (cv.height !== Math.round(size.h * dpr)) cv.height = Math.round(size.h * dpr);
    cv.style.width = size.w + 'px';
    cv.style.height = size.h + 'px';
    const ctx = cv.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);
    if (!clearanceMarks.length) return;
    ctx.strokeStyle = '#ff354f';
    ctx.lineWidth = 3;
    for (const mark of clearanceMarks) {
      const a = toPx(mark.a.x, mark.a.y), b = toPx(mark.b.x, mark.b.y);
      ctx.beginPath(); ctx.moveTo(a.px, a.py); ctx.lineTo(b.px, b.py); ctx.stroke();
      ctx.beginPath(); ctx.arc((a.px + b.px) / 2, (a.py + b.py) / 2, 8, 0, Math.PI * 2); ctx.stroke();
    }
  }, [clearanceMarks, hasClearanceMarks, view, size, theme, colors, toPx, perfLevel.level]);

  // ---------------- отрисовка: оверлей (черновики, фантомы, перекрестие) ----------------
  // Лёгкий слой поверх платы: обновляется при движении курсора и рисовании,
  // но это несколько штрихов — тяжёлая база при этом не перерисовывается.
  useEffect(() => {
    const cv = overRef.current;
    if (!cv) return;
    cancelAnimationFrame(overRaf.current);
    overRaf.current = requestAnimationFrame(() => {
      overRaf.current = 0;
      const t0 = performance.now();
      const dpr = perfDpr();
      if (cv.width !== Math.round(size.w * dpr)) cv.width = Math.round(size.w * dpr);
      if (cv.height !== Math.round(size.h * dpr)) cv.height = Math.round(size.h * dpr);
      cv.style.width = size.w + 'px';
      cv.style.height = size.h + 'px';
      const ctx = cv.getContext('2d')!;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size.w, size.h);

      const commentDrag = drag.current;
      if (commentDrag?.mode === 'comment' && commentDrag.moved) {
        const comment = (doc.comments ?? []).find((item) => item.id === commentDrag.commentId);
        if (comment) drawBoardComment(ctx, view, { ...comment, ...commentDrag.preview }, size, true);
      }

      // Подсветка контакта, к которому привяжется дорожка (включая выводы макросов).
      if ((tool === 'track' || tool === 'route') && mouse.px >= 0 && mouse.py >= 0) {
        const at = { x: mouse.rx, y: mouse.ry };
        const terminal = tool === 'route'
          ? pickEndpoint(routePrimitives, at, defs.snapPx / Math.max(view.s, 0.01))
          : trackTerminal(at, mouse.alt);
        if (terminal) {
          const p = toPx(terminal.x, terminal.y);
          ctx.strokeStyle = COLORS.sel;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(p.px, p.py, Math.max(6, terminal.r * view.s + 3), 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // черновик дорожки
      if (draft?.t === 'track' && draft.pts.length) {
        const pts = draft.pts;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (let i = 0; i < pts.length - 1; i++) {
          ctx.strokeStyle = pts[i].layer === 'k1' ? COLORS.k1 : COLORS.k2;
          ctx.lineWidth = Math.max(defs.trackW * view.s, 1);
          const a = toPx(pts[i].x, pts[i].y), b = toPx(pts[i + 1].x, pts[i + 1].y);
          ctx.beginPath(); ctx.moveTo(a.px, a.py); ctx.lineTo(b.px, b.py); ctx.stroke();
        }
        // резиновый сегмент к курсору
        const last = pts[pts.length - 1];
        const terminal = trackTerminal({ x: mouse.rx, y: mouse.ry }, mouse.alt);
        const target = terminal ?? { x: mouse.wx, y: mouse.wy };
        const next = terminal ? terminalPath(last, target, defs.angle) : [constrain(last, target)];
        const a = toPx(last.x, last.y);
        ctx.globalAlpha = 0.5;
        ctx.lineWidth = Math.max(defs.trackW * view.s, 1);
        ctx.strokeStyle = activeCu === 'k1' ? COLORS.k1 : COLORS.k2;
        ctx.beginPath(); ctx.moveTo(a.px, a.py);
        for (const p of next) { const b = toPx(p.x, p.y); ctx.lineTo(b.px, b.py); }
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.fillStyle = CANVAS_UI.ink;
        pts.forEach((p) => {
          const q = toPx(p.x, p.y);
          ctx.fillRect(q.px - 1.5, q.py - 1.5, 3, 3);
        });
      }

      // штрих стилусом (свободное рисование дорожки): ширина участков — от нажима
      const strokeNow = penStroke.current;
      if (strokeNow && strokeNow.samples.length > 1) {
        const pts = strokeNow.samples;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = strokeNow.layer === 'k1' ? COLORS.k1 : COLORS.k2;
        for (let i = 1; i < pts.length; i++) {
          ctx.lineWidth = Math.max(pressureWidth(strokeNow.baseW, pts[i].pressure) * view.s, 1);
          const a = toPx(pts[i - 1].x, pts[i - 1].y), b = toPx(pts[i].x, pts[i].y);
          ctx.beginPath(); ctx.moveTo(a.px, a.py); ctx.lineTo(b.px, b.py); ctx.stroke();
        }
      }

      // черновик полигона
      if (draft?.t === 'poly' && draft.pts.length) {
        const pts = [...draft.pts, { x: mouse.wx, y: mouse.wy }];
        ctx.beginPath();
        const p0 = toPx(pts[0].x, pts[0].y);
        ctx.moveTo(p0.px, p0.py);
        for (let i = 1; i < pts.length; i++) {
          const q = toPx(pts[i].x, pts[i].y);
          ctx.lineTo(q.px, q.py);
        }
        const col = activeCu === 'k1' ? COLORS.k1 : COLORS.k2;
        ctx.globalAlpha = 0.3;
        ctx.fillStyle = col;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // черновики линий/прямоугольников/окружностей
      if (draft?.t === 'line') {
        const p2 = constrain(draft.p1, { x: mouse.wx, y: mouse.wy });
        const a = toPx(draft.p1.x, draft.p1.y), b = toPx(p2.x, p2.y);
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = CANVAS_UI.ink;
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(a.px, a.py); ctx.lineTo(b.px, b.py); ctx.stroke();
        ctx.setLineDash([]);
      }
      if (draft?.t === 'rect') {
        const a = toPx(draft.p1.x, draft.p1.y), b = toPx(mouse.wx, mouse.wy);
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = CANVAS_UI.ink;
        ctx.strokeRect(Math.min(a.px, b.px), Math.min(a.py, b.py), Math.abs(b.px - a.px), Math.abs(b.py - a.py));
        ctx.setLineDash([]);
      }
      if (draft?.t === 'circle') {
        const a = toPx(draft.c.x, draft.c.y);
        const rr = Math.hypot(mouse.wx - draft.c.x, mouse.wy - draft.c.y);
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = CANVAS_UI.ink;
        ctx.beginPath(); ctx.arc(a.px, a.py, rr * view.s, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = CANVAS_UI.labelInk;
        ctx.font = '11px monospace';
        ctx.fillText('R ' + M.fmt(rr), a.px + 10, a.py - 8);
      }

      // линейка
      if (draft?.t === 'ruler' && draft.pts.length) {
        const a0 = draft.pts[0];
        const b0 = draft.pts.length > 1 ? draft.pts[1] : { x: mouse.wx, y: mouse.wy };
        const a = toPx(a0.x, a0.y), b = toPx(b0.x, b0.y);
        ctx.strokeStyle = '#7ac0ff';
        ctx.setLineDash([6, 4]);
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(a.px, a.py); ctx.lineTo(b.px, b.py); ctx.stroke();
        ctx.setLineDash([]);
        const dx = b0.x - a0.x, dy = b0.y - a0.y;
        const len = Math.hypot(dx, dy);
        const label = `${M.fmt(len)} мм (${M.fmt(M.mm2mil(len), 1)} mil)  Δx ${M.fmt(dx)} Δy ${M.fmt(dy)}`;
        ctx.font = '11px monospace';
        const tw = ctx.measureText(label).width;
        const lx = (a.px + b.px) / 2 + 12, ly = (a.py + b.py) / 2 - 10;
        ctx.fillStyle = CANVAS_UI.labelBg;
        ctx.fillRect(lx - 4, ly - 12, tw + 8, 17);
        ctx.fillStyle = '#7ac0ff';
        ctx.fillText(label, lx, ly);
        [[a.px, a.py], [b.px, b.py]].forEach(([x, y]) => {
          ctx.fillStyle = '#7ac0ff';
          ctx.fillRect(x - 2, y - 2, 4, 4);
        });
      }

      // размерная линия: черновик первых точек и превью готового размера
      if (draft?.t === 'dim') {
        const cur = { x: mouse.wx, y: mouse.wy };
        if (!draft.p2) {
          const a = toPx(draft.p1.x, draft.p1.y), b = toPx(cur.x, cur.y);
          ctx.setLineDash([5, 4]);
          ctx.strokeStyle = CANVAS_UI.ink;
          ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(a.px, a.py); ctx.lineTo(b.px, b.py); ctx.stroke();
          ctx.setLineDash([]);
          const len = Math.hypot(cur.x - draft.p1.x, cur.y - draft.p1.y);
          ctx.fillStyle = CANVAS_UI.labelBg;
          ctx.fillRect(b.px + 8, b.py - 16, 74, 15);
          ctx.fillStyle = CANVAS_UI.labelInk;
          ctx.font = '11px monospace';
          ctx.fillText(`${M.fmt(len)} мм`, b.px + 12, b.py - 5);
        } else {
          const mode = defs.dimMode;
          let off: number;
          if (mode === 'horiz') off = cur.y - (draft.p1.y + draft.p2.y) / 2;
          else if (mode === 'vert') off = cur.x - (draft.p1.x + draft.p2.x) / 2;
          else {
            const dx = draft.p2.x - draft.p1.x, dy = draft.p2.y - draft.p1.y;
            const L = Math.hypot(dx, dy) || 1;
            const mx = (draft.p1.x + draft.p2.x) / 2, my = (draft.p1.y + draft.p2.y) / 2;
            off = (cur.x - mx) * (-dy / L) + (cur.y - my) * (dx / L);
          }
          drawEnt(ctx, view, {
            id: 'g', kind: 'dim',
            x1: draft.p1.x, y1: draft.p1.y, x2: draft.p2.x, y2: draft.p2.y,
            off, th: defs.dimTh, size: defs.dimSize, mode, layer: defs.dimLayer,
          }, { alpha: 0.8, hidden: new Set<M.LayerId>() });
        }
      }

      // маркер привязки к объектам: конец/середина/центр/угол/пересечение
      if (snapPts && mouse.px >= 0 && mouse.py >= 0 && !drag.current) {
        const hitSnap = nearestSnap(snapPts, { x: mouse.rx, y: mouse.ry }, defs.snapPx / Math.max(view.s, 0.01));
        if (hitSnap) {
          const q = toPx(hitSnap.x, hitSnap.y);
          const SNAP_LABEL: Record<SnapKind, string> = {
            end: 'конец', mid: 'середина', center: 'центр', corner: 'угол', cross: 'пересечение',
          };
          ctx.strokeStyle = '#7ac0ff';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(q.px, q.py - 6); ctx.lineTo(q.px + 6, q.py);
          ctx.lineTo(q.px, q.py + 6); ctx.lineTo(q.px - 6, q.py);
          ctx.closePath();
          ctx.stroke();
          ctx.font = '10px monospace';
          const lbl = SNAP_LABEL[hitSnap.kind];
          const tw = ctx.measureText(lbl).width;
          ctx.fillStyle = CANVAS_UI.labelBg;
          ctx.fillRect(q.px + 9, q.py - 8, tw + 8, 14);
          ctx.fillStyle = '#7ac0ff';
          ctx.fillText(lbl, q.px + 13, q.py + 2);
        }
      }

      // автотрассировка: первая точка и резиновая линия
      if (tool === 'route' && routeA) {
        const a = toPx(routeA.x, routeA.y);
        ctx.strokeStyle = COLORS.sel;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(a.px, a.py, Math.max(routeA.r * view.s + 4, 8), 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([6, 5]);
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(a.px, a.py); ctx.lineTo(mouse.px, mouse.py); ctx.stroke();
        ctx.setLineDash([]);
      }

      // Узлы видны у одиночной выбранной дорожки/полигона в «Выборе».
      {
        const nodeEnt = editEnt;
        if (nodeEnt) {
          const closed = nodeEnt.kind === 'poly';
          // кружок-перекрестие в месте будущего узла, когда курсор над звеном
          if (mouse.px >= 0 && mouse.py >= 0 && !drag.current) {
            const cur = { x: mouse.rx, y: mouse.ry };
            const overNode = nodeEnt.pts.some((q) => Math.hypot(q.x - cur.x, q.y - cur.y) <= 7 / view.s);
            if (!overNode) {
              const near = nearestOnPts(nodeEnt.pts, cur, closed);
              const tol = (nodeEnt.kind === 'track' ? nodeEnt.w / 2 : 0.15) + 3.5 / view.s + 0.05;
              if (near && near.dist <= tol) {
                const q = toPx(near.pt.x, near.pt.y);
                ctx.strokeStyle = COLORS.sel;
                ctx.lineWidth = 1.5;
                ctx.beginPath(); ctx.arc(q.px, q.py, 5, 0, Math.PI * 2); ctx.stroke();
                ctx.beginPath();
                ctx.moveTo(q.px - 9, q.py); ctx.lineTo(q.px - 4, q.py);
                ctx.moveTo(q.px + 4, q.py); ctx.lineTo(q.px + 9, q.py);
                ctx.moveTo(q.px, q.py - 9); ctx.lineTo(q.px, q.py - 4);
                ctx.moveTo(q.px, q.py + 4); ctx.lineTo(q.px, q.py + 9);
                ctx.stroke();
              }
            }
          }
          nodeEnt.pts.forEach((p, i) => {
            const q = toPx(p.x, p.y);
            const isSel = i === editNode;
            const r = isSel ? 5 : 4;
            ctx.fillStyle = isSel ? COLORS.sel : CANVAS_UI.labelBg;
            ctx.strokeStyle = COLORS.sel;
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.rect(q.px - r, q.py - r, r * 2, r * 2);
            ctx.fill(); ctx.stroke();
          });
        }
      }

      // «Разрыв»: красный зазор-превью под курсором
      if (tool === 'cut' && mouse.px >= 0 && mouse.py >= 0 && !drag.current) {
        const cur = { x: mouse.rx, y: mouse.ry };
        const id = hitAt(cur);
        const ent = id ? doc.entities.find((e) => e.id === id) : undefined;
        if (ent && ent.kind === 'track') {
          const gap = Math.max(0.2, defs.cutGap);
          const parts = splitTrackAt(ent, cur, gap);
          ctx.save();
          ctx.strokeStyle = '#ff5a5a';
          ctx.lineWidth = 2;
          if (parts && (parts.left || parts.right)) {
            const marks: M.Pt[] = [];
            if (parts.left) marks.push(parts.left[parts.left.length - 1]);
            if (parts.right) marks.push(parts.right[0]);
            for (const mpt of marks) {
              const q = toPx(mpt.x, mpt.y);
              ctx.beginPath(); ctx.arc(q.px, q.py, 4, 0, Math.PI * 2); ctx.stroke();
            }
            if (marks.length === 2) {
              const a = toPx(marks[0].x, marks[0].y), b = toPx(marks[1].x, marks[1].y);
              ctx.setLineDash([4, 3]);
              ctx.beginPath(); ctx.moveTo(a.px, a.py); ctx.lineTo(b.px, b.py); ctx.stroke();
              ctx.setLineDash([]);
            }
          } else {
            // резать нечего (дорожка короче зазора) — крест
            const q = toPx(cur.x, cur.y);
            ctx.beginPath();
            ctx.moveTo(q.px - 6, q.py - 6); ctx.lineTo(q.px + 6, q.py + 6);
            ctx.moveTo(q.px + 6, q.py - 6); ctx.lineTo(q.px - 6, q.py + 6);
            ctx.stroke();
          }
          ctx.restore();
        }
      }

      // «Пайка»: подсветить концы-кандидаты рядом с курсором
      if (tool === 'solder' && mouse.px >= 0 && mouse.py >= 0 && !drag.current) {
        const cur = { x: mouse.rx, y: mouse.ry };
        const radius = Math.max(3, defs.cutGap);
        const ends = trackEndsNear(doc.entities.filter(entVisible), cur, radius);
        const pair = pickSolderPair(ends);
        ctx.save();
        for (const e of ends.slice(0, 6)) {
          const q = toPx(e.pt.x, e.pt.y);
          const inPair = !!pair && (pair[0] === e || pair[1] === e);
          ctx.strokeStyle = inPair ? '#35c46a' : COLORS.sel;
          ctx.lineWidth = inPair ? 2 : 1.2;
          ctx.beginPath(); ctx.arc(q.px, q.py, inPair ? 7 : 5, 0, Math.PI * 2); ctx.stroke();
        }
        if (pair) {
          const a = toPx(pair[0].pt.x, pair[0].pt.y), b = toPx(pair[1].pt.x, pair[1].pt.y);
          ctx.strokeStyle = '#35c46a';
          ctx.setLineDash([5, 4]);
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(a.px, a.py); ctx.lineTo(b.px, b.py); ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.restore();
      }

      // превью перетаскивания выбранных элементов — рисуем в оверлее, а не клонируя doc каждый кадр
      const dragNow = drag.current;
      if (dragNow?.mode === 'move' && dragNow.moved) {
        // сдвиг задаём трансформацией холста: раньше каждый выбранный примитив
        // глубоко клонировался (structuredClone/JSON) на каждом кадре — при
        // выделении сотен элементов это и был главный фриз перетаскивания
        const dxPx = dragNow.dx * view.s * (view.mir ? -1 : 1);
        const dyPx = -dragNow.dy * view.s;
        const dragDraw = { tint: COLORS.sel, alpha: 0.85, hidden: new Set<M.LayerId>() };
        ctx.save();
        ctx.translate(dxPx, dyPx);
        // выбранные — полупрозрачно с цветом выделения, чтобы отличать от оригинала (который скрыт в базе)
        for (const ent of dragNow.doc0.entities) {
          if (!selRef.current.has(ent.id)) continue;
          drawEnt(ctx, view, ent, dragDraw);
        }
        ctx.restore();
        // направляющие выравнивания: тонкие линии к краям/центрам соседей
        if (dragNow.guides?.length) {
          ctx.save();
          ctx.strokeStyle = '#7ac0ff';
          ctx.setLineDash([4, 3]);
          ctx.lineWidth = 1;
          for (const g of dragNow.guides) {
            ctx.beginPath();
            if (g.axis === 'x') {
              const p = toPx(g.at, 0);
              ctx.moveTo(p.px + 0.5, 0); ctx.lineTo(p.px + 0.5, size.h);
            } else {
              const p = toPx(0, g.at);
              ctx.moveTo(0, p.py + 0.5); ctx.lineTo(size.w, p.py + 0.5);
            }
            ctx.stroke();
          }
          ctx.restore();
        }
      } else if (dragNow?.mode === 'node' && dragNow.moved && dragNow.preview) {
        // клон одной дорожки держим между кадрами: точка меняется на месте,
        // глубокое клонирование на каждый кадр здесь больше не нужно
        let c = dragNow.cache;
        if (!c) {
          const orig = dragNow.doc0.entities.find(x => x.id === dragNow.entId);
          if (orig && (orig.kind === 'track' || orig.kind === 'poly')) {
            const sc = (globalThis as any).structuredClone as (<T>(v:T)=>T)|undefined;
            try { c = sc ? sc(orig) : JSON.parse(JSON.stringify(orig)) as M.Entity; }
            catch { c = JSON.parse(JSON.stringify(orig)) as M.Entity; }
            dragNow.cache = c;
          }
        }
        if (c && (c.kind === 'track' || c.kind === 'poly')) {
          // применяем moveTrackNode логику упрощённо: меняем точку
          const pts = (c as any).pts as M.Pt[];
          if (pts[dragNow.idx]) pts[dragNow.idx] = dragNow.preview;
          drawEnt(ctx, view, c, { tint: COLORS.sel, alpha: 0.9, hidden: new Set<M.LayerId>() });
        }
      }

      // фантомы размещения
      const ghostOpts = { alpha: 0.55, hidden: new Set<M.LayerId>() };
      const pasteOpts = { alpha: 0.55, tint: COLORS.sel, hidden: new Set<M.LayerId>() };
      const ghost = (ent: M.Entity) => drawEnt(ctx, view, ent, ghostOpts);
      if (!sel.size && !drag.current) {
        const at = { x: mouse.wx, y: mouse.wy };
        if (tool === 'pad') ghost({ id: 'g', kind: 'pad', ...at, shape: defs.padShape, size: defs.padSize, drill: defs.padDrill });
        else if (tool === 'via') ghost({ id: 'g', kind: 'via', ...at, size: defs.viaSize, drill: defs.viaDrill });
        else if (tool === 'hole') ghost({ id: 'g', kind: 'hole', ...at, d: defs.holeD });
        else if (tool === 'smd') ghost({ id: 'g', kind: 'smd', ...at, w: defs.smdW, h: defs.smdH, rot: 0, layer: activeCu });
        else if (tool === 'text' && defs.text.trim()) ghost({
          id: 'g', kind: 'text', ...at, size: defs.textSize, th: defs.textTh, rot: defs.textRot,
          text: defs.text, mirror: defs.textMirror, layer: defs.textLayer,
        });
        else if (tool === 'comp' && place) {
          ghost({
            id: 'g', kind: 'comp', lib: '', name: place.name, ...at, rot: placeRot, side: placeSide,
            bl: place.bl, ents: place.ents,
          });
        }
        // буфер вставки: сдвиг задаём трансформацией холста — раньше здесь
        // клонировался каждый примитив через JSON на каждый кадр движения мыши
        if (pasteTpl && pasteBB) {
          const dx = (at.x - pasteBB[0]) * view.s * (view.mir ? -1 : 1);
          const dy = -(at.y - pasteBB[1]) * view.s;
          ctx.save();
          ctx.translate(dx, dy);
          for (let i = 0; i < pasteTpl.length; i++) drawEnt(ctx, view, pasteTpl[i], pasteOpts);
          ctx.restore();
        }
      }

      // рамка выделения
      if (drag.current?.mode === 'marquee') {
        const d = drag.current;
        const a = toPx(d.startWorld.x, d.startWorld.y), b = toPx(d.curWorld.x, d.curWorld.y);
        ctx.fillStyle = 'rgba(79,140,255,.08)';
        ctx.fillRect(Math.min(a.px, b.px), Math.min(a.py, b.py), Math.abs(b.px - a.px), Math.abs(b.py - a.py));
        ctx.setLineDash([4, 3]);
        ctx.strokeStyle = COLORS.sel;
        ctx.strokeRect(Math.min(a.px, b.px) + 0.5, Math.min(a.py, b.py) + 0.5, Math.abs(b.px - a.px), Math.abs(b.py - a.py));
        ctx.setLineDash([]);
      }

      // перекрестие курсора (обе части — из настроек «Холст и курсор»)
      if (mouse.px >= 0 && mouse.px <= size.w && mouse.py >= 0 && mouse.py <= size.h) {
        if (prefsRef.current.crosshair) {
          ctx.strokeStyle = CANVAS_UI.crosshair;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(0, mouse.py + 0.5); ctx.lineTo(size.w, mouse.py + 0.5);
          ctx.moveTo(mouse.px + 0.5, 0); ctx.lineTo(mouse.px + 0.5, size.h);
          ctx.stroke();
        }
        if (!prefsRef.current.cursorLabel) { noteFrame(performance.now() - t0); return; }
        const lbl = `X ${M.fmt(mouse.wx)}  Y ${M.fmt(mouse.wy)}`;
        ctx.font = '10px monospace';
        ctx.fillStyle = CANVAS_UI.labelBg;
        const tw = ctx.measureText(lbl).width;
        ctx.fillRect(mouse.px + 10, mouse.py - 22, tw + 8, 15);
        ctx.fillStyle = CANVAS_UI.labelInk;
        ctx.fillText(lbl, mouse.px + 14, mouse.py - 11);
      }
      noteFrame(performance.now() - t0);
    });
  });

  // ---------------- производные для UI ----------------
  const counts = useMemo(() => {
    const c: Record<string, number> = { k1: 0, k2: 0, s1: 0, s2: 0, outline: 0 };
    const bump = (l: string) => { if (l in c) c[l]++; };
    for (const e of doc.entities) {
      if (e.kind === 'comp') { expandComp(e).forEach((s) => bump((s as { layer?: string }).layer ?? '')); continue; }
      if (e.kind === 'pad' || e.kind === 'via') { c.k1++; c.k2++; continue; }
      if (e.kind === 'hole') continue;
      bump((e as { layer?: string }).layer ?? '');
    }
    return c;
  }, [doc]);

  // ---------------- чем «дышит» обучение ----------------
  // Снимок редактора для практических уроков (src/ui/coach.tsx): шаги не знают
  // внутренностей App, они сравнивают «до» и «после» в этом объекте. Считается
  // только пока открыт оверлей — в обычном режиме редактор не платит за это ничем.
  const coachOpen = practice !== null;
  /**
   * «Отпечаток» геометрии: любое движение, поворот, удаление или отмена его меняют.
   * Хеш (FNV-подобный) по всем числовым координатам — точнее, чем сумма, и не
   * зависит от порядка слагаемых. Считается только пока открыт урок.
   */
  const coachSig = useMemo(() => {
    if (!coachOpen) return '';
    let h = 2166136261;
    const mix = (v: number) => { h = ((h ^ Math.round(v * 1000)) * 16777619) % 4294967296; };
    for (const e of doc.entities) {
      mix(e.id.length);
      mix(e.kind.length);
      const ent = e as unknown as Record<string, unknown>;
      for (const k of ['x', 'y', 'x1', 'y1', 'x2', 'y2', 'w', 'h', 'r', 'rot', 'size', 'drill']) {
        const v = ent[k];
        if (typeof v === 'number') mix(v);
      }
      // точки полилинии — не больше 16 на элемент: сигнал «плату тронули»
      // должен оставаться дешёвым на больших платах
      const pts = ent.pts;
      if (Array.isArray(pts)) {
        for (let i = 0; i < pts.length && i < 16; i++) {
          const q = pts[i] as { x?: number; y?: number };
          mix(typeof q.x === 'number' ? q.x : 0);
          mix(typeof q.y === 'number' ? q.y : 0);
        }
      }
    }
    mix(doc.w); mix(doc.h); mix(doc.entities.length);
    return `${doc.entities.length}:${h >>> 0}`;
  }, [doc, coachOpen]);
  const coachCounts = useMemo(() => {
    const c = { tracks: 0, vias: 0, comps: 0 };
    if (!coachOpen) return c;
    for (const e of doc.entities) {
      if (e.kind === 'track') c.tracks++;
      else if (e.kind === 'via') c.vias++;
      else if (e.kind === 'comp') c.comps++;
    }
    return c;
  }, [doc.entities, coachOpen]);
  const coachState = useMemo<CoachInput>(() => ({
    tool,
    draftT: draft ? draft.t : null,
    draftPts: draft && 'pts' in draft ? draft.pts.length : 0,
    ...coachCounts,
    docSig: coachSig,
    activeCu,
    hidden: hidden.size,
    sel: sel.size,
    placing: place !== null,
    viewS: view.s,
    viewX: view.ox,
    viewY: view.oy,
    mir: view.mir,
    grid: defs.grid,
    snapOn: defs.snapOn,
    routeA: routeA !== null,
    probe: probe !== null,
    query,
    genOk: !!gen.ok,
    // панель генератора реально видна: левая колонка на вкладке «Детали» и вкладка «Генератор»
    genVisible: libTab === 'gen' && leftTab === 'lib',
    dialog,
    previewTab: boardPreviewTab,
    saved: savedTick,
  }), [
    tool, draft, doc.entities.length, coachCounts, coachSig, activeCu, hidden, sel, place,
    view, defs.grid, defs.snapOn, routeA, probe, query, gen, libTab, leftTab,
    dialog, boardPreviewTab, savedTick,
  ]);

  /** Старт урока: настройки закрываем, подсказку-предложение убираем совсем. */
  const startPractice = useCallback((id: PracticeId) => {
    setDialog(null);
    setLearnAsk(false);
    markLearnAsked();
    setPractice((prev) => ({ id, run: (prev?.id === id ? prev.run : 0) + 1 }));
  }, []);
  /** Пересчитать, висит ли полоса «пройти обучение». Её показывают, только если
   * человек ещё не отвечал, режим «ask» и остались непройденные уроки. Плату уже
   * разбирали (на ней есть медь) — в роли новичка этот человек не ходит, полосу
   * не показываем. Нужна и после настроек: там можно сбросить прогресс, и
   * предложение должно вернуться. */
  const syncLearnAsk = useCallback(() => {
    if (prefsRef.current.learnOnStart !== 'ask' || learnAsked() || !nextPracticeId()) {
      setLearnAsk(false);
      return;
    }
    const busy = docRef.current.entities.some(
      (e) => e.kind === 'track' || e.kind === 'pad' || e.kind === 'smd' || e.kind === 'comp' || e.kind === 'via',
    );
    setLearnAsk(!busy);
  }, []);

  /** Выход из урока: и пройденный, и пропущенный больше не предлагаем. */
  const exitPractice = useCallback((id: PracticeId) => {
    markPracticeDone(id);
    setPractice(null);
  }, []);

  // Полоса «пройти обучение» внизу окна, пока уроки не пройдены. Она ничего не
  // блокирует, «Пропустить» убирает её навсегда, а режим «auto» (Настройки →
  // Обучение) запускает урок сразу, без полосы — ему даём дорисоваться первому
  // кадру, чтобы подсветка встала по реальным координатам.
  useEffect(() => {
    if (typeof location !== 'undefined' && location.hash === '#settings') return;
    if (prefsRef.current.learnOnStart === 'auto') {
      const next = nextPracticeId();
      if (!next) return () => undefined;
      const t = setTimeout(() => {
        markLearnAsked();
        setPractice((prev) => ({ id: next, run: (prev?.id === next ? prev.run : 0) + 1 }));
      }, 900);
      return () => clearTimeout(t);
    }
    syncLearnAsk();
    return () => undefined;
  }, [syncLearnAsk]);
  const selEnts = useMemo(() => doc.entities.filter((e) => sel.has(e.id)), [doc, sel]);
  const toolMeta = TOOLS.find((t) => t.id === tool)!;
  /** Координата в строке состояния: мм, mil или обе системы (настройка «Единицы координат»). */
  const statusCoord = (mm: number): ReactNode => {
    const u = prefs.statusUnits;
    return (
      <>
        <b>{M.fmt(mm)}</b>{u !== 'mil' && ' мм'}
        {u !== 'mm' && <><b> {M.fmt(M.mm2mil(mm), 1)}</b> mil</>}
      </>
    );
  };
  const toggleHidden = useCallback((l: M.LayerId) =>
    setHidden((h) => { const n = new Set(h); if (n.has(l)) n.delete(l); else n.add(l); return n; }), []);

  // настройки боковых колонок — мемо: идентичность объекта не должна меняться каждый кадр
  const sidesConf = useMemo(() => normalizeSides(uiConf.sides), [uiConf]);
  // полный порядок групп тулбара (включая скрытые) — для конструктора интерфейса
  const uiOrder = useMemo(() => {
    const base = (uiConf.ids.length ? uiConf.ids : GROUP_ORDER).filter((id) => GROUP_DEFS.some((g) => g.id === id));
    // группы, появившиеся в новой версии, дописываем в конец: старый сохранённый
    // порядок интерфейса не должен прятать новые кнопки
    const add = GROUP_ORDER.filter((id) => !base.includes(id));
    if (!add.length) return base;
    const tail = base[base.length - 1] === 'about' ? ['about'] : [];
    return [...base.filter((id) => id !== 'about'), ...add, ...tail];
  }, [uiConf]);
  const updButton = upd.Button;
  const closeApplication = useCallback(() => {
    if (cloudUser && (savingCloud.current || (activeCloud && !documentsEqual(doc, syncedCloudDoc.current))
      || (!activeCloud && (doc.entities.length > 1 || doc.name !== 'Плата' || !!doc.comments?.length)))) {
      if (!window.confirm('Изменения ещё не сохранены на сервере. Скачать локальную копию и закрыть?')) return;
      saveFile();
    }
    // Синхронно сбрасываем текущую плату перед выходом, не полагаясь на таймер autosave.
    try {
      (cloudUser ? sessionStorage : localStorage).setItem(draftKey(cloudUser?.id), JSON.stringify(doc));
      localStorage.setItem(DEFS_KEY, JSON.stringify(defs));
      saveUi(uiConf);
    } catch { /* приватный режим / переполненное хранилище */ }

    if (window.psbees?.closeApp) {
      window.psbees.closeApp();
      return;
    }

    // В обычной вкладке браузер может запретить закрытие окна, открытого вручную.
    try { window.close(); } catch { /* браузер запрещает закрывать вкладку */ }
    setDialog('close');
  }, [doc, defs, uiConf, cloudUser, activeCloud, saveFile]);

  // ---------------- верхняя панель (одна строка, конструктор интерфейса) ----------------
  // Мемоизирована: движение мыши не пересобирает шапку (в ней, среди прочего,
  // выпадающий список шага сетки почти на сотню позиций). Быстрые кнопки
  // обновления и настройки стоят сразу после стрелок undo/redo.
  const toolbar = useMemo(() => {
    const tb = (
      n: string, title: string, onClick: () => void, opts?: { active?: boolean; disabled?: boolean },
    ) => (
      // data-learn — якорь для подсветки в практических уроках (src/ui/coach.tsx)
      <button key={n} type="button" className={'tb-btn' + (opts?.active ? ' active' : '')} title={title}
        data-learn={'tb-' + n} onClick={onClick} disabled={opts?.disabled}>
        <Ic n={n} />
      </button>
    );

    const groups: Record<string, ReactNode> = {
      file: (
        <div className="tb-group" key="file">
          {tb('new', 'Новая плата', () => setDialog('new'))}
          {tb('open', 'Открыть локальный файл (Ctrl+O)', () => fileRef.current?.click())}
          {tb('save', cloudUser ? 'Сохранить на сервере (Ctrl+S)' : 'Скачать проект (Ctrl+S)', savePrimary)}
          {tb('png', 'Вставить картинку-подложку (схему подключений)…', () => imgFileRef.current?.click())}
          <MenuBtn
            title="Экспорт и операции с платой"
            learn="tb-export"
            items={[
              { icon: 'save', label: 'Скачать проект файлом (.laypcb.json)', onClick: saveFile },
              ...(cloudUser ? [{ icon: 'cloud', label: 'Мои облачные проекты…', onClick: () => setDialog('cloud') }] : []),
              ...(cloudUser && activeCloud ? [{ icon: 'cloud', label: 'Версии проекта…', onClick: () => setDialog('versions') }] : []),
              { sep: true },
              { icon: 'gerber', label: 'Экспорт Gerber / PNG / ЧПУ…', kbd: 'Ctrl+E', onClick: () => setDialog('export') },
              { icon: 'cnc', label: 'G-code для фрезерного станка…', onClick: () => setDialog('cnc') },
              { icon: 'fit', label: 'Автокомпоновка компонентов…', onClick: () => setDialog('autoplace') },
              { icon: 'panel', label: 'Размножить плату (панелизация)…', onClick: () => setDialog('panelize') },
              { sep: true },
              { icon: 'probe', label: 'Проверка перед производством (DRC)…', onClick: () => setDialog('drc') },
              { icon: 'gerber', label: 'Просмотр Gerber / Excellon…', onClick: () => setDialog('cam') },
              { icon: 'inventory', label: 'BOM и комплект для сборки…', onClick: () => setDialog('bom') },
              { icon: 'route', label: 'Импорт netlist KiCad (.net)…', onClick: () => setDialog('netlist') },
              { icon: 'track', label: 'Дифференциальные пары / импеданс…', onClick: () => setDialog('diffpairs') },
              { sep: true },
              { icon: 'inventory', label: 'Перечень площадок и отверстий…', onClick: () => setDialog('inventory') },
              { icon: 'inventory', label: 'Статистика платы…', onClick: () => setDialog('stats') },
              { icon: 'png', label: 'Изображение → шелкография…', onClick: () => setDialog('imgimport') },
              { icon: 'png', label: 'Картинка-подложка на поле (схема подключений)…', onClick: () => imgFileRef.current?.click() },
              { sep: true },
              { icon: 'gear', label: 'Настройки…', kbd: 'Ctrl+,', onClick: () => setDialog('settings') },
            ]}
          />
        </div>
      ),
      gen: (
        <div className="tb-group" key="gen">
          <button
            type="button"
            className="tb-btn"
            title="Генератор деталей (I): опишите корпус словами — шаг, размер, крепёж, подписи"
            data-learn="tb-gen"
            onClick={() => {
              setLeftTab('lib');
              setLibTab('gen');
              const el = document.getElementById('gen-query') as HTMLInputElement | null;
              el?.focus(); el?.select();
            }}
          >
            <Ic n="gen" />
          </button>
          <button
            type="button"
            className="tb-btn wide"
            title="Автокомпоновка компонентов"
            aria-label="Автокомпоновка компонентов"
            onClick={() => setDialog('autoplace')}
          >
            <Ic n="panel" /><span>Компоновка</span>
          </button>
        </div>
      ),
      undo: (
        <div className="tb-group" key="undo">
          {tb('undo', 'Отменить (Ctrl+Z)', undo, { disabled: undoDepth(past.current) === 0 })}
          {tb('redo', 'Повторить (Ctrl+Y)', redo, { disabled: !future.current.length })}
          <MenuBtn
            icon="history"
            title={undoDepth(past.current) === 0
              ? 'История правок списком: пока пусто — сделайте пару правок'
              : `История правок списком — отменить сразу до нужной операции (Ctrl+Shift+H). Шагов: ${undoDepth(past.current)}`}
            learn="tb-history"
            items={[
              { icon: 'undo', label: 'Отменить (Ctrl+Z)', kbd: 'Ctrl+Z', onClick: undo },
              { icon: 'redo', label: 'Повторить (Ctrl+Y)', kbd: 'Ctrl+Y', onClick: redo },
              { sep: true },
              { icon: 'history', label: 'История правок списком…', kbd: 'Ctrl+Shift+H', onClick: () => setDialog('history') },
            ]}
          />
        </div>
      ),
      group: (
        <div className="tb-group" key="group">
          {tb('group',
            canGroupSel
              ? 'Сгруппировать выделенное (Ctrl+Shift+G): элементы будут выбираться и двигаться вместе'
              : 'Сгруппировать (Ctrl+Shift+G) — выделите два элемента и больше',
            groupSel, { disabled: !canGroupSel })}
          {tb('ungroup',
            selGroups.length
              ? `Разгруппировать ${selGroups.length > 1 ? `выделенные группы (${selGroups.length})` : `«${selGroups[0].name}»`} (Ctrl+Shift+U)`
              : 'Разгруппировать (Ctrl+Shift+U) — в выделении нет групп',
            ungroupSel, { disabled: !selGroups.length })}
        </div>
      ),
      grid: (
        <div className="tb-group" key="grid">
          <GridToolbar
            defs={defs} setDefs={setDefs} scale={view.s}
            onOpen={() => setDialog('grid')}
          />
        </div>
      ),
      layer: (
        <div className="tb-group" key="layer">
          <button type="button" className={'tb-btn cu' + (activeCu === 'k1' ? ' active' : '')}
            data-learn="cu-k1"
            style={{ borderColor: COLORS.k1, color: activeCu === 'k1' ? 'var(--text)' : COLORS.k1 }}
            title="Активный слой: верхняя медь (L)" onClick={() => pickCuLayer('k1')}>K1</button>
          <button type="button" className={'tb-btn cu' + (activeCu === 'k2' ? ' active' : '')}
            data-learn="cu-k2"
            style={{ borderColor: COLORS.k2, color: activeCu === 'k2' ? 'var(--text)' : COLORS.k2 }}
            title="Активный слой: нижняя медь (L)" onClick={() => pickCuLayer('k2')}>K2</button>
        </div>
      ),
      view: (
        <div className="tb-group" key="view">
          {tb('zoomin', 'Приблизить (+)', () => zoomAt(size.w / 2, size.h / 2, 1.3))}
          {tb('zoomout', 'Отдалить (−)', () => zoomAt(size.w / 2, size.h / 2, 1 / 1.3))}
          {tb('fit', 'Показать всю плату (F)', () => fit())}
          {tb('mirror', view.mir ? 'Вид снизу — включён' : 'Вид сверху / переключить на вид снизу',
            () => setView((v) => ({ ...v, mir: !v.mir })), { active: view.mir })}
        </div>
      ),
      preview: (
        // одна кнопка вместо трёх: клик открывает окно предпросмотра в том
        // режиме, который смотрели последним, стрелка выбирает 2D или 3D
        <div className="tb-group" key="preview">
          <SplitBtn
            icon="preview"
            learn="tb-preview"
            title={boardPreviewTab === '3d'
              ? 'Предпросмотр платы: 3D — объёмная плата'
              : 'Предпросмотр платы: 2D — Sprint Layout'}
            menuTitle="Выбрать режим предпросмотра: 2D или 3D"
            onClick={() => setDialog('board-preview')}
            items={[
              { icon: 'preview2d', label: '2D предпросмотр — Sprint Layout', onClick: () => { setBoardPreviewTab('2d'); setDialog('board-preview'); } },
              { icon: 'preview3d', label: '3D предпросмотр — объёмная плата', onClick: () => { setBoardPreviewTab('3d'); setDialog('board-preview'); } },
            ]}
          />
        </div>
      ),
      about: (
        <div className="tb-group" key="about">
          {tb(theme === 'dark' ? 'sun' : 'moon',
            theme === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему',
            () => setTheme(theme === 'dark' ? 'light' : 'dark'))}
          {tb('about', 'О программе', () => setDialog('about'))}
        </div>
      ),
    };

    const quickActions = (
      <div className="tb-group toolbar-quick" key="quick-actions" aria-label="Обновление и настройки интерфейса">
        {!cloudUser && updButton}
        {tb('gear', 'Настройки программы (Ctrl+,) — отдельным окном', () => setDialog('settings'))}
        {tb('uib', 'Конструктор интерфейса', () => setDialog('uib'))}
        {tb('palette', 'Настроить цвета интерфейса', () => setDialog('colors'))}
      </div>
    );

    // порядок групп: сохранённый в localStorage, иначе порядок по умолчанию;
    // инструменты рисования живут в вертикальном доке у холста. Группа undo
    // закреплена и всегда выводит быстрые кнопки сразу после стрелок отмены/повтора.
    const hiddenSet = new Set(uiConf.hidden);
    const order = uiOrder.filter((id) => id !== 'tools' && (!hiddenSet.has(id) || PINNED_GROUPS.includes(id)));
    return (
      <div className="toolbar">
        <div className="brand">
          <span className="brandmark"><BeeMark /></span>
          <span className="brandtext"><b>PS<em>Bees</em></b><small>PCB · LINUX · WINDOWS · SPRINT-LAYOUT</small></span>
        </div>
        {/* режимы рабочего пространства: платы / чертежи / 3D */}
        <ModeSwitcher mode={mode} onChange={setMode} />
        {/* Генератор коробок открывается из тулбара редактора чертежей — в шапке
            режима «Платы» его кнопки нет. */}
        {order.map((id) => (
          <Fragment key={id}>
            {groups[id]}
            {id === 'undo' && quickActions}
          </Fragment>
        ))}
        {cloudUser && <div className="tb-group cloud-header-group" aria-label="Облачное хранилище">
          <button className={'tb-btn cloud-header-save ' + cloudStatus} type="button"
            title={`${activeCloud?.name ?? 'Локальный черновик'}: ${cloudSaveLabel(cloudStatus)}${cloudMessage ? ' · ' + cloudMessage : ''}`}
            onClick={() => setDialog('cloud')}><Ic n="cloud" size={17} /><span>{cloudStatus === 'saved' ? 'Сохранено' : cloudStatus === 'saving' ? 'Сохранение…' : cloudStatus === 'conflict' ? 'Конфликт' : cloudStatus === 'error' ? 'Ошибка' : activeCloud ? 'Изменения…' : 'Не в облаке'}</span>
            {cloudStatus === 'saving' && <span className="cloud-btn-bar" />}</button>
          <button className="tb-btn cloud-header-projects" type="button" title="Открыть мои проекты на сервере" onClick={() => setDialog('cloud')}>Проекты</button>
          {activeCloud && <button className="tb-btn cloud-header-versions" type="button" title="Именованные версии проекта: сохранить, сравнить, восстановить" onClick={() => setDialog('versions')}>Версии</button>}
          {activeCloud && <button className="tb-btn cloud-header-collab" type="button"
            title={'Совместный доступ: ' + cloudParticipants.filter((participant) => participant.online).map((participant) => participant.email).join(', ')}
            onClick={() => setDialog('cloud')}>👥 {cloudParticipants.filter((participant) => participant.online).length}/2</button>}
          <button className="tb-btn cloud-header-account" type="button" title={`Учётная запись: ${cloudUser.email}`} onClick={() => setDialog('account')}>
            {cloudUser.email.split('@')[0]}</button>
        </div>}
        <div className="tb-group toolbar-exit" key="exit" aria-label="Выход">
          <button type="button" className="tb-btn close-app" title="Закрыть приложение / сайт"
            aria-label="Закрыть приложение или вкладку" onClick={closeApplication}>
            <Ic n="close" />
          </button>
        </div>
      </div>
    );
  }, [uiConf, uiOrder, defs, view.s, view.mir, activeCu, size, theme, updButton, saveFile, savePrimary,
    cloudUser, activeCloud, cloudStatus, cloudMessage, undo, redo, fit, zoomAt, setDefs, closeApplication,
    // переключатель режимов рабочего пространства (платы / чертежи / 3D)
    mode, setMode,
    // подсказка единой кнопки предпросмотра показывает последний режим
    boardPreviewTab,
    // группировка: доступность и подсказки кнопок зависят от выделения
    sel.size, selGroups, groupSel, ungroupSel]);

  // ---------------- док инструментов у холста ----------------
  // Группа «Инструменты» конструктора интерфейса управляет видимостью дока.
  const showDock = prefs.showDock && !uiConf.hidden.includes('tools');
  const toolDock = useMemo(() => (
    <div className="tool-dock" role="toolbar" aria-label="Инструменты">
      {TOOL_GROUPS.map((grp, gi) => (
        <Fragment key={gi}>
          {gi > 0 && <div className="dock-sep" />}
          {grp.map((id) => {
            const t = TOOLS.find((x) => x.id === id)!;
            const k = TOOL_KEYS[id];
            return (
              <button
                key={id}
                type="button"
                data-tool-id={id}
                className={'tb-btn dock-btn' + (tool === id && !(id === 'comp' && !place) ? ' active' : '')}
                title={`${t.name}${k ? ` (${k})` : ''} — ${t.hint}`}
                onClick={() => setTool(id)}
              >
                <Ic n={t.icon} />
              </button>
            );
          })}
        </Fragment>
      ))}
    </div>
  ), [tool, place, setTool]);

  // ---------------- боковые колонки (конструктор интерфейса) ----------------
  // Мемоизированы: при движении мыши колонки не перерисовываются.
  const leftColumn = useMemo(() => {
    const leftTabs: LeftTabId[] = sidesConf.leftTabs.length ? sidesConf.leftTabs : DEFAULT_SIDES.leftTabs;
    // активная вкладка левой колонки: выбранная вручную, если она видна; иначе первая
    const activeLeft: LeftTabId = leftTabs.includes(leftTab) ? leftTab : leftTabs[0];
    const renderLayersPane = () => (
      <>
        <LayersPanel
          activeCu={activeCu} setActiveCu={pickCuLayer}
          hidden={hidden} toggleHidden={toggleHidden}
          locked={lockedLayers} toggleLocked={toggleLayerLocked} unlockAll={unlockAllLayers}
          counts={counts}
          layers={M.boardLayers(doc)} setLayers={setBoardLayers}
        />
        <div style={{ flex: 1 }} />
        <div className="hint keep" style={{ padding: '0 12px 10px' }}>
          Плата: {M.fmt(substrate.bounds[2] - substrate.bounds[0])} × {M.fmt(substrate.bounds[3] - substrate.bounds[1])} мм<br />
          {substrate.openChains > 0 && <><span role="status">Контур не замкнут. Соедините концы линий.{substrate.fallback ? ' Пока используется размер рабочего поля.' : ''}</span><br /></>}
          Элементов: {doc.entities.length} · Выделено: {sel.size}
          {groupCount > 0 && <> · Групп: {groupCount}</>}
          <button type="button" className="btn inventory-open" onClick={() => setDialog('inventory')}>Площадки и отверстия…</button>
        </div>
      </>
    );
    const macroCount = store.macros.length;
    const renderGenPane = () => (
      <>
        <div className="tabs lib-tabs">
          <button type="button" className={libTab === 'gen' ? 'on' : ''} onClick={() => setLibTab('gen')}>
            Генератор
          </button>
          <button type="button" className={libTab === 'lib' ? 'on' : ''} onClick={() => setLibTab('lib')}>
            Библиотека{macroCount ? ` (${macroCount})` : ''}
          </button>
          <button type="button" className={libTab === 'catalog' ? 'on' : ''} onClick={() => setLibTab('catalog')}>
            Каталог
          </button>
          {cloudUser && (
            <button type="button" className={libTab === 'shared' ? 'on' : ''} onClick={() => setLibTab('shared')}
              title="Общая облачная библиотека: элементы доступны всем пользователям сервера">
              <Ic n="cloud" size={13} /> Общая
            </button>
          )}
        </div>
        <div className="pane-scroll">
          {libTab === 'gen' ? (
            <div ref={genInputRef}>
              <GenPanel
                query={query}
                onQuery={setQuery}
                gen={gen}
                store={store}
                source={editId ? store.macros.find((m) => m.id === editId) ?? null : null}
                onPlace={placeFromGen}
                onPreview={() => { const d = detailFromGen(); if (d) setPreview(d); }}
                onSave={saveGenToLibrary}
                onUpdate={editId ? updateGenMacro : undefined}
                onNewFolder={(n) => { patchStore((st) => createFolder(st, n, null)); setLibTab('lib'); }}
              />
            </div>
          ) : libTab === 'lib' ? (
            <>
            {cloudUser && <div className="cloud-library-hint">Личная библиотека остаётся в этом браузере. Нажмите ☁ у детали, чтобы поделиться ею, или «Опубликовать все» для переноса библиотеки в общую — её увидят остальные пользователи сервера.</div>}
            <MacroTree
              store={store}
              tree={tree}
              pickedId={place?.macroId ?? null}
              filter={libFilter}
              onFilter={setLibFilter}
              collapsed={collapsed}
              toggle={(id) => setCollapsed((prev) => {
                const nx = new Set(prev);
                if (nx.has(id)) nx.delete(id); else nx.add(id);
                return nx;
              })}
              onPick={pickMacro}
              onPreview={(m) => setPreview(detailFromMacro(m))}
              onRename={(m, name) => patchStore((st) => updateMacro(st, m.id, { name }))}
              onDelete={(m) => {
                patchStore((st) => removeMacro(st, m.id));
                if (place?.macroId === m.id) setPlace(null);
                if (preview?.macroId === m.id) setPreview(null);
                if (editId === m.id) setEditId(null);
              }}
              onMove={(m, folderId) => patchStore((st) => moveMacro(st, m.id, folderId))}
              onNewFolder={(parentId) => patchStore((st) => createFolder(st, `Папка ${st.folders.length + 1}`, parentId))}
              onRenameFolder={(id, name) => patchStore((st) => renameFolder(st, id, name))}
              onDeleteFolder={(id) => {
                const n = store.macros.filter((m) => m.folderId === id).length;
                if (n && !confirm(`Удалить папку с деталями? Деталей в ней: ${n} (они переедут в корень).`)) return;
                patchStore((st) => removeFolder(st, id, false));
              }}
              onExport={exportLibJson}
              onImport={() => libFileRef.current?.click()}
              onPublish={cloudUser ? publishMacroToCloud : undefined}
              publishingId={publishingMacroId}
              onPublishAll={cloudUser ? publishAllToCloud : undefined}
              publishingAll={publishingAll}
              publishProgress={publishProgress}
            />
            </>
          ) : libTab === 'shared' && cloudUser ? (
            <CommunityLibraryPanel
              onPlace={pickMacro}
              onPreview={(macro) => setPreview(detailFromMacro(macro))}
              onCopyToPersonal={copyCloudMacroToPersonal}
            />
          ) : (
            <FootprintCatalog onPlace={placeFromCatalog} onSave={saveCatalogToLibrary} onExport={(selection) => {
              const detail = detailFromCatalog(selection);
              const macro = makeMacro(detail.name, detail.ents, { note: detail.note });
              download(`${selection.part.id}.json`, new Blob([exportJSON({ v: 2, folders: [], macros: [macro] })], { type: 'application/json' }));
            }} />
          )}
        </div>
      </>
    );
    const renderObjectsPane = () => (
      <ObjectPanel
        doc={doc}
        sel={sel}
        hiddenEnts={hiddenEnts}
        lockedEnts={lockedEnts}
        hiddenLayers={hidden}
        onPick={pickObjNode}
        onToggleHidden={setObjectsHidden}
        onToggleLocked={setObjectsLocked}
        onShowAll={showAllObjects}
        onUnlockAll={unlockAllObjects}
        // 0 — «ещё не вызывали»: иначе при старте фокус улетал бы в поиск
        onFocusSearch={objFocus || undefined}
      />
    );
    const renderCommentsPane = () => (
      <CommentsPanel
        comments={doc.comments ?? []}
        activeId={activeCommentId}
        onAdd={beginComment}
        onPick={focusComment}
        onEdit={editComment}
        onDelete={deleteComment}
        onToggleResolved={toggleCommentResolved}
      />
    );
    const renderGroupsPane = () => (
      <GroupsPanel
        groups={doc.groups ?? []}
        selGroup={selGroup}
        canGroup={canGroupSel}
        canUngroup={selGroups.length > 0}
        onGroup={() => groupSel()}
        onSelect={selectGroup}
        onUngroup={ungroupOne}
        onUngroupAll={ungroupAllGroups}
        onRename={renameGroupCb}
      />
    );
    return (
      <div className="side" style={{ width: clampW(sidesConf.leftW) }}>
        <div className="pane-full">
          {leftTabs.length > 1 && (
            <div className="tabs">
              {leftTabs.map((t) => (
                <button key={t} type="button" className={activeLeft === t ? 'on' : ''} onClick={() => setLeftTab(t)}>
                  {LEFT_TABS.find((x) => x.id === t)?.label ?? t}
                </button>
              ))}
            </div>
          )}
          {activeLeft === 'layers' ? renderLayersPane()
            : activeLeft === 'objects' ? renderObjectsPane()
              : activeLeft === 'comments' ? renderCommentsPane()
                : activeLeft === 'lib' ? renderGenPane()
                  : renderGroupsPane()}
        </div>
      </div>
    );
  }, [
    sidesConf, leftTab, activeCu, hidden, lockedLayers, counts, doc, substrate, sel, place, preview, gen, query, store, tree,
    activeCommentId, beginComment, focusComment, editComment, deleteComment, toggleCommentResolved,
    cloudUser, libTab, libFilter, collapsed, editId, toggleHidden, toggleLayerLocked, unlockAllLayers, setQuery, setLeftTab,
    placeFromGen, placeFromCatalog, saveCatalogToLibrary, pickMacro, editMacro, saveGenToLibrary, updateGenMacro, exportLibJson, patchStore,
    publishingMacroId, publishingAll, publishProgress, publishMacroToCloud, publishAllToCloud, copyCloudMacroToPersonal,
    // вкладка «Группы»
    groupCount, selGroup, selGroups, canGroupSel, groupSel, selectGroup, ungroupOne, ungroupAllGroups, renameGroupCb,
    // вкладка «Объекты»
    hiddenEnts, lockedEnts, objFocus, pickObjNode, setObjectsHidden, setObjectsLocked, showAllObjects, unlockAllObjects,
  ]);

  const rightColumn = useMemo(() => (
    <div
      className={`side right${sidesConf.showRight ? '' : ' side-closed'}`}
      style={{ width: sidesConf.showRight ? clampW(sidesConf.rightW) : 0 }}
    >
      <div className="pane-full">
        {tool === 'route' && <>
          <div className="props route-modes">
            <button type="button" className={'btn' + (routeMode === 'pair' ? ' primary' : '')} onClick={() => { setRouteMode('pair'); setRouteA(null); setSel(new Set()); setRouteMsg({ msg: '', ok: null }); }}>Две точки</button>
            <button type="button" className={'btn' + (routeMode === 'nets' ? ' primary' : '')} onClick={() => { setRouteMode('nets'); setRouteA(null); setSel(new Set()); setRouteMsg({ msg: '', ok: null }); }}>Группы / вся плата</button>
          </div>
          {routeMode === 'nets' && <NetsPanel nets={doc.nets ?? []} active={activeNet} setActive={setActiveNet}
            ends={netGeometry.ends} comp={netGeometry.comp} info={routeMsg} onChange={changeNets} onRoute={routeAll}
            lengths={netLen} lenInfo={lenInfo} onLengthen={lengthenNetApp} onAlignBus={alignBusApp}
            defaults={{ w: defs.rtW, clear: defs.rtClear, viaSize: defs.viaSize, viaDrill: defs.viaDrill,
              // на односторонней плате верхнего слоя нет, поэтому личное правило группы его не вернёт
              allowTop: defs.rtAllowTop && !M.isSingleSided(doc) }}
            onNew={() => {
              const id = M.uid();
              const used = new Set((doc.nets ?? []).map((n) => n.name));
              let i = 1; while (used.has(`Цепь ${i}`)) i++;
              changeNets([...(doc.nets ?? []), { id, name: `Цепь ${i}`, pads: [] }]);
              setActiveNet(id);
            }} />}
        </>}
        {tool === 'thermal' && <ThermalPanel
          currentA={defs.thermalA} copperUm={defs.copperUm} tempRise={defs.tempRise}
          onParams={(p) => setDefs({
            ...(p.currentA !== undefined ? { thermalA: p.currentA } : null),
            ...(p.copperUm !== undefined ? { copperUm: p.copperUm } : null),
            ...(p.tempRise !== undefined ? { tempRise: p.tempRise } : null),
          })}
          result={thermalResult}
          onLocate={(x, y) => locateAt(x, y)} />}
        <PropsPanel
          tool={tool} defs={defs} setDefs={setDefs}
          activeCu={activeCu} setActiveCu={setActiveCu}
          selEnts={selEnts} patchEnt={patchEnt}
          doRotate={rotateSel} doMirror={mirrorSel} doDuplicate={duplicateSel} doDelete={deleteSel}
          doc={doc} setDocSize={setDocSize} setBoardLayers={setBoardLayers}
          placeName={place?.name ?? null} placeRot={placeRot} placeSide={placeSide}
          setPlaceRot={setPlaceRot} setPlaceSide={setPlaceSide} cancelPlace={() => setPlace(null)}
          onSaveSel={selEnts.length ? saveSelFromProps : undefined}
          selGroup={selGroup}
          onGroup={canGroupSel ? () => groupSel() : undefined}
          onUngroup={selGroup ? () => ungroupSel() : undefined}
          onRenameGroup={renameGroupCb}
          textRot={defs.textRot} setTextRot={(r) => setDefs({ textRot: r })}
          routeGroups={routeMode === 'nets'}
          routeInfo={{ ...routeMsg, msg: routeMode === 'nets' ? '' : routeMsg.msg, picking: routeA ? 'b' : 'a' }}
          editInfo={editEnt ? {
            pts: editEnt.pts.length,
            node: editNode,
            x: editNode != null ? editEnt.pts[editNode]?.x ?? 0 : 0,
            y: editNode != null ? editEnt.pts[editNode]?.y ?? 0 : 0,
          } : null}
          onEditNode={patchEditNode}
          onBranchNode={editEnt?.kind === 'track' && editNode != null ? branchFromSelectedNode : undefined}
          onDeleteEditNode={editEnt && editNode != null ? () => deleteEditNode(editEnt.id, editNode) : undefined}
          toolMsg={trackMsg.msg ? trackMsg : null}
        />
        <div className="props">
          <h3>Контроль зазора дорожек</h3>
          <label><input type="checkbox" checked={defs.drcEnabled}
            onChange={e => setDefs({ drcEnabled: e.target.checked })} /> Подсвечивать нарушения</label>
          <NI label="Минимальный зазор, мм" value={defs.drcClear} min={0} step={0.05}
            on={v => setDefs({ drcClear: v })} />
          <ClearanceExceptions violations={boardClearance} ignored={doc.ignoredClearance ?? []}
            onChange={ignoredClearance => commit({ ...doc, ignoredClearance }, 'Исключения контроля зазоров')}
            onLocate={v => {
              const x = (v.a.x + v.b.x) / 2, y = (v.a.y + v.b.y) / 2;
              setHidden(old => { const next = new Set(old); next.delete(v.layer); return next; });
              setView(old => ({ ...old, ox: size.w / 2 - (old.mir ? -x : x) * old.s, oy: size.h / 2 + y * old.s }));
            }} />
        </div>
        <GridQuickPanel
          defs={defs} setDefs={setDefs} scale={view.s}
          onOpen={() => setDialog('grid')}
        />
      </div>
    </div>
  ), [
    sidesConf, tool, routeMode, activeNet, doc, netGeometry, routeMsg, routeA, defs, activeCu,
    selEnts, place, placeRot, placeSide, view.s, changeNets, routeAll, patchEnt, rotateSel, toggleRight,
    mirrorSel, duplicateSel, deleteSel, setDocSize, setBoardLayers, setDefs, saveSelFromProps,
    selGroup, canGroupSel, groupSel, ungroupSel, renameGroupCb,
    editEnt, editNode, trackMsg, patchEditNode, deleteEditNode, branchFromSelectedNode, boardClearance, commit, size,
    netLen, lenInfo, lengthenNetApp, alignBusApp,
  ]);

  // ---------------- окно настроек (отдельное окно) ----------------
  /**
   * Настоящее отдельное окно: открываем редактор второй раз с хэшем #settings —
   * в браузере это всплывающее окно, в Electron (Windows) — отдельное окно программы.
   * Если всплывающие окна запрещены, настройки просто остаются в текущем окне.
   */
  const openSettingsWindow = useCallback(() => {
    try {
      const w = window.open(`${location.pathname}#settings`, 'psbees-settings', 'width=980,height=700');
      if (w) { setDialog(null); return; }
    } catch { /* всплывающие окна запрещены — останемся в этом окне */ }
    setDialog('settings');
  }, []);

  // Если страницу открыли как «окно настроек» (#settings), сразу показываем их.
  useEffect(() => {
    if (typeof location !== 'undefined' && location.hash === '#settings') setDialog('settings');
  }, []);

  /** Все настройки одним файлом: программа, инструменты, интерфейс, цвета. */
  const exportSettings = useCallback(() => {
    const data = {
      app: 'psbees', kind: 'settings', version: 1,
      prefs, defs, colors, theme,
      ui: { ids: uiConf.ids, hidden: uiConf.hidden, sides: sidesConf },
      presets: userPresets,
    };
    try {
      download('psbees-settings.json', new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    } catch { alert('Не удалось сохранить файл настроек.'); }
  }, [prefs, defs, colors, theme, uiConf, sidesConf, userPresets]);

  const importSettings = useCallback((file: File) => {
    file.text().then((txt) => {
      let ok = false;
      try {
        const d = JSON.parse(txt);
        if (!d || typeof d !== 'object') throw new Error('формат');
        if (d.prefs) { setPrefs({ ...DEFAULT_PREFS, ...d.prefs }); ok = true; }
        if (d.defs) { setDefs({ ...DEFAULT_DEFS, ...d.defs }); ok = true; }
        if (d.ui) {
          persistUi({
            ids: Array.isArray(d.ui.ids) ? d.ui.ids.filter((x: string) => GROUP_DEFS.some((g) => g.id === x)) : [],
            hidden: Array.isArray(d.ui.hidden) ? d.ui.hidden.filter((x: string) => GROUP_DEFS.some((g) => g.id === x)) : [],
            sides: normalizeSides(d.ui.sides),
          });
          ok = true;
        }
        if (d.colors && typeof d.colors === 'object') { setColors(d.colors); ok = true; }
        if (d.theme === 'dark' || d.theme === 'light') { setTheme(d.theme); ok = true; }
        if (d.presets && typeof d.presets === 'object') {
          setUserPresets(mergeUserPresets(loadUserPresets(), normalizeUserPresets(d.presets)));
          ok = true;
        }
      } catch { /* ниже — сообщение */ }
      if (!ok) alert('Не удалось прочитать настройки из файла.');
    }).catch(() => alert('Не удалось прочитать файл.'));
  }, [setPrefs, setDefs, persistUi, setColors, setTheme, setUserPresets]);

  /** Сброс всех настроек: программа, инструменты, интерфейс и цвета. */
  const resetSettings = useCallback(() => {
    setPrefs({ ...DEFAULT_PREFS });
    setDefs({ ...DEFAULT_DEFS });
    setColors({});
    persistUi({ ids: [], hidden: [], sides: DEFAULT_SIDES, rev: UI_REV });
  }, [setPrefs, setDefs, setColors, persistUi]);

  /** Удалить черновик платы из браузера и начать с чистой платы. */
  const clearDraft = useCallback(() => {
    setConfirmAsk({
      title: 'Очистить черновик платы?',
      text: 'Сохранённая копия текущей платы будет удалена из этого браузера, откроется чистая плата. '
        + 'Если проект нужен — сначала скачайте его файлом (Ctrl+S).',
      ok: 'Очистить',
      onOk: () => {
        setConfirmAsk(null);
        try { (cloudUser ? sessionStorage : localStorage).removeItem(draftKey(cloudUser?.id)); } catch { /* ignore */ }
        const next = M.newBoard(prefs.newW, prefs.newH, prefs.newName);
        resetHistory(next, 'Создана плата');
        setDoc(next);
        resetBoardViewFlags();
        setSel(new Set()); setDraft(null); setRouteA(null); setProbe(null);
        setEditNode(null); setTrackMsg({ msg: '', ok: null }); setRouteMsg({ msg: '', ok: null });
        setDialog(null);
        setTimeout(() => fit(next), 50);
      },
    });
  }, [cloudUser, prefs.newW, prefs.newH, prefs.newName, fit, resetBoardViewFlags]);

  // ---------------- генератор коробок: самостоятельное окно ----------------

  const [boxWindow, setBoxWindow] = useState(false);
  const [boxPayload, setBoxPayload] = useState<BoxApplyPayload | null>(null);

  // Раскладка из окна коробок уходит в редактор чертежей: если он не открыт,
  // переключаем режим — редактор подхватит детали сразу после монтирования.
  const placeBox = useCallback((p: BoxApplyPayload) => {
    setBoxPayload(p);
    setBoxWindow(false);
    if (modeRef.current !== 'laser') setMode('laser');
  }, [setMode]);

  const boxWindowNode = boxWindow ? (
    <Suspense fallback={null}>
      <BoxWindow onPlace={placeBox} onClose={() => setBoxWindow(false)} />
    </Suspense>
  ) : null;

  // ---------------- другие режимы рабочего пространства ----------------
  // Плата остаётся в памяти (и в черновике браузера), поэтому возврат в режим
  // «Платы» мгновенный: ни документ, ни история правок не теряются.
  if (mode === 'laser') {
    return (
      <>
      <Suspense fallback={<div className="mode-loading">
        <ProgressBar label="Загружаем редактор чертежей…" indeterminate live
          meta="векторное ядро, генераторы развёрток и коробок, форматы DXF, PDF, EPS и PLT подгружаются отдельным чанком" />
      </div>}>
        <LaserEditor
          mode={mode}
          onModeChange={setMode}
          theme={theme}
          setTheme={setTheme}
          onCloseApp={closeApplication}
          cloudUser={cloudUser ? { id: cloudUser.id, email: cloudUser.email } : null}
          onOpenBoxes={() => setBoxWindow(true)}
          boxPayload={boxPayload}
          onBoxApplied={() => setBoxPayload(null)}
        />
      </Suspense>
      {boxWindowNode}
      </>
    );
  }
  if (mode === '3d') {
    return (
      <Modeling3DView
        mode={mode}
        onModeChange={setMode}
        theme={theme}
        onToggleTheme={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
        onOpenPcb3DPreview={() => {
          setBoardPreviewTab('3d');
          setMode('pcb');
          setDialog('board-preview');
        }}
        onCloseApp={closeApplication}
        boardName={doc.name}
        boardW={doc.w}
        boardH={doc.h}
      />
    );
  }

  // ---------------- разметка ----------------
  return (
    <>
      {toolbar}

      <div className="main">
        {leftColumn}

        <div className="canvas-wrap" ref={wrapRef}>
          {/* скрытый холст WebGL: сцена документа вставляется в базовый слой drawImage */}
          <canvas ref={glRef} aria-hidden="true" className="canvas-gl" />
          {/* базовый слой: сетка + плата (не реагирует на мышь) */}
          <canvas ref={baseRef} className="canvas-base" />
          <canvas ref={probeRef} aria-hidden="true"
            className={`canvas-probe${tool === 'probe' && probe ? ' is-active' : ''}`} />
          <canvas ref={findRef} aria-hidden="true"
            className={`canvas-probe canvas-find${findHit ? ' is-active' : ''}`} />
          <canvas ref={thermalRef} aria-hidden="true"
            className={`canvas-thermal${tool === 'thermal' && thermalResult ? ' is-active' : ''}`} />
          <canvas ref={drcRef} aria-hidden="true"
            className={`canvas-drc${hasClearanceMarks ? ' is-active' : ''}`} />
          {/* оверлей: черновики, фантомы, перекрестие; принимает события */}
          <canvas
            ref={overRef}
            className="canvas-over"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={(e) => {
              // браузер прервал указатель (жест/штрих): ничего не коммитим
              gestureRef.current.up(e.pointerId);
              if (gestureRef.current.touches === 0) gestureView0.current = null;
              if (pendingTap.current?.id === e.pointerId) pendingTap.current = null;
              penStroke.current = null;
              drag.current = null;
              setTrashHot(false);
            }}
            onDoubleClick={onDblClick}
            onWheel={onWheel}
            onContextMenu={(e) => e.preventDefault()}
            onPointerLeave={() => {
              if (moveRaf.current) { cancelAnimationFrame(moveRaf.current); moveRaf.current = 0; }
              moveData.current = null;
              setMouse((m) => ({ ...m, px: -100, py: -100 }));
            }}
          />
          {findOpen && <FindPanel query={findQuery} hasQuery={!!findQuery.trim()} hits={findHits} active={findActive}
            focusKey={findFocus}
            onQuery={(q) => { setFindQuery(q); setFindActive(0); }}
            onActive={setFindActive} onPick={pickFind} onClose={() => setFindOpen(false)} />}
          {showDock && toolDock}
          {/* мини-корзина: перетащите сюда объект — он удалится (на планшете — вместо Del) */}
          <div
            ref={trashRef}
            className={`mini-trash${trashHot ? ' hot' : ''}`}
            role="button"
            aria-label="Корзина"
            title="Корзина: перетащите сюда объект, чтобы удалить. Тап по корзине с выделением тоже удалит."
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => {
              if (sel.size) deleteSel();
              else if (activeImageId) deleteImageById(activeImageId);
            }}
          >
            <Ic n="trash" size={18} />
          </div>
          {/* панель выбранной картинки-подложки: прозрачность, размер, удаление */}
          {activeImageId && (() => {
            const img = (doc.images ?? []).find((im) => im.id === activeImageId);
            if (!img) return null;
            const opNow = imgOpPreview ?? img.op ?? IMAGE_DEFAULT_OP;
            return (
              <div className="img-chip" role="group" aria-label="Картинка-подложка">
                <div className="img-chip-t">
                  Картинка-подложка{img.name ? ` · ${img.name}` : ''}
                  <button type="button" className="img-chip-x" title="Снять выделение"
                    onClick={() => setActiveImageId(null)}>×</button>
                </div>
                <label className="img-chip-row">
                  <span>Прозрачность</span>
                  <input
                    type="range" min={5} max={100} value={Math.round(opNow * 100)}
                    onChange={(e) => setImgOpPreview(Number(e.target.value) / 100)}
                    onPointerUp={() => { if (imgOpPreview != null) setImageOp(img.id, imgOpPreview); }}
                    onBlur={() => { if (imgOpPreview != null) setImageOp(img.id, imgOpPreview); }}
                  />
                  <b>{Math.round(opNow * 100)}%</b>
                </label>
                <div className="img-chip-row">
                  <span>Размер</span>
                  <button type="button" className="btn" title="Уменьшить"
                    onClick={() => scaleImage(img.id, 0.8)}>−25%</button>
                  <button type="button" className="btn" title="Увеличить"
                    onClick={() => scaleImage(img.id, 1.25)}>+25%</button>
                  <b>{M.fmt(img.w)}×{M.fmt(img.h)} мм</b>
                </div>
                <div className="img-chip-row">
                  <button type="button" className="btn danger" onClick={() => deleteImageById(img.id)}>
                    Удалить картинку
                  </button>
                </div>
              </div>
            );
          })()}
          <input
            ref={fileRef} type="file" accept=".json,.lay6,application/json"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) openFile(f);
              e.target.value = '';
            }}
          />
          <input
            ref={libFileRef} type="file" accept=".json,application/json,.lmk"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) importLibJson(f);
              e.target.value = '';
            }}
          />
          <input
            ref={imgFileRef} type="file" accept="image/*"
            style={{ display: 'none' }}
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              try {
                const { src, w, h } = await compressImageFile(f);
                addImageFromDataUrl(src, w, h, f.name);
              } catch (err) {
                setTrackMsg({ msg: String((err as Error)?.message ?? err), ok: false });
              }
            }}
          />
        </div>

        {/* язычок у края панели: свернуть/развернуть, панель не перекрывает */}
        <button
          type="button"
          className="side-tab"
          title={sidesConf.showRight ? 'Свернуть панель свойств' : 'Показать панель свойств'}
          aria-label={sidesConf.showRight ? 'Свернуть панель свойств' : 'Показать панель свойств'}
          onClick={() => toggleRight(!sidesConf.showRight)}
        >{sidesConf.showRight ? '›' : '‹'}</button>
        {rightColumn}
      </div>

      {learnAsk && !practice && (
        <LearnBar
          onStart={startPractice}
          onSkip={() => { markLearnAsked(); setLearnAsk(false); }}
        />
      )}
      {prefs.statusBar && <div className="status">
        <span>X {statusCoord(mouse.wx)}</span>
        <span>Y {statusCoord(mouse.wy)}</span>
        <span title={gridSummary(gridConf, view.s)}>
          Сетка: <b>{fmtGridFull(defs.grid)}</b>
          {' · '}{defs.gridStyle === 'dots' ? 'точки' : defs.gridStyle === 'lines' ? 'линии' : defs.gridStyle === 'cross' ? 'перекрестия' : 'выкл.'}
          {defs.gridDiv > 1 ? ` ÷${defs.gridDiv}` : ''}
          {defs.gridMajor > 1 ? ` · главные ×${defs.gridMajor}` : ''}
          {' · '}
          <b className={defs.snapOn ? '' : 'off'}>{defs.snapOn ? (defs.snapObj ? 'привязка + объекты' : 'привязка') : 'без привязки'}</b>
        </span>
        <span>Масштаб: <b>{Math.round(view.s * 12.5)}%</b></span>
        <span className="lg">
          <span className="sw" style={{ background: activeCu === 'k1' ? COLORS.k1 : COLORS.k2 }} />
          <b>{activeCu === 'k1' ? 'K1 верх' : 'K2 низ'}</b>
        </span>
        {view.mir && <span><b>вид снизу</b></span>}
        <span className="sp" />
        {probe && (
          <span className="probe-info" title="Электрическая цепь под курсором (инструмент «Тест цепи»)">
            ⚡ цепь: {plur(probe.pads, ['площадка', 'площадки', 'площадок'])} · {plur(probe.smd, ['SMD', 'SMD', 'SMD'])} · {plur(probe.vias, ['переход', 'перехода', 'переходов'])} · {plur(probe.tracks, ['дорожка', 'дорожки', 'дорожек'])}
          </span>
        )}
        {tool === 'thermal' && thermalResult && (
          <span className="probe-info" title="Тепловизор: нагрев цепи при заданном токе (прикидка сверху)">
            🌡 +{thermalResult.maxDT >= 10 ? thermalResult.maxDT.toFixed(0) : thermalResult.maxDT.toFixed(1)} °C · ΔV {fmtVolt(thermalResult.totalDrop)} В · R {fmtOhm(thermalResult.totalR)}
          </span>
        )}
        {/* «плохое» сообщение инструмента не всегда попадает в панель свойств
            (например, клик по заблокированному объекту — выделения нет),
            поэтому важное видно и в строке состояния */}
        {trackMsg.msg && trackMsg.ok === false && (
          <span className="status-alert" title={trackMsg.msg}>{trackMsg.msg}</span>
        )}
        {prefs.statusHint && prefs.mode !== 'expert' && <span>{toolMeta.name}: {toolMeta.hint}</span>}
        <span className="lg" title={cloudUser ? `${activeCloud?.name ?? 'Черновик'}: ${cloudSaveLabel(cloudStatus)}${cloudMessage ? ' · ' + cloudMessage : ''}` : 'Локальный режим без сервера проектов'}>
          <span className={'pulse' + (cloudUser && (cloudStatus === 'error' || cloudStatus === 'conflict') ? ' cloud-pulse-error' : '')} />
          {cloudUser ? `Облако · ${cloudStatus === 'saved' ? 'сохранено' : cloudStatus === 'saving' ? 'сохраняем' : cloudStatus === 'error' ? 'ошибка' : cloudStatus === 'conflict' ? 'конфликт' : activeCloud ? 'изменено' : 'черновик'}` : 'локально · офлайн'}
        </span>
      </div>}

      <CopilotFab open={copilotOpen} onClick={toggleCopilot} />
      {copilotOpen && <CopilotPanel onRun={runCopilot} onClose={() => setCopilotOpen(false)} focusTick={copilotFocus} aiOn={aiOn} onOpenAiSettings={() => { setPrefs({ setSection: 'ai' }); setDialog('settings'); }} />}

      {commentEdit && <CommentEditorDialog
        draft={commentEdit}
        onSave={saveComment}
        onDelete={commentEdit.id ? () => {
          const comment = (doc.comments ?? []).find((item) => item.id === commentEdit.id);
          if (comment) deleteComment(comment);
          else setCommentEdit(null);
        } : undefined}
        onClose={() => setCommentEdit(null)}
      />}
      {dialog === 'autoplace' && <AutoPlaceDialog doc={doc} selected={sel} clearance={defs.rtClear}
        onClose={() => setDialog(null)} onApply={(r) => {
          commit({ ...doc, entities: r.entities, groups: pruneGroups(doc.groups, new Set(r.entities.map((e) => e.id))) }, 'Автокомпоновка компонентов');
          setDraft(null); setRouteA(null); setProbe(null); setRouteMsg({ msg: '', ok: null });
          setDialog(null); fit();
        }} />}
      {routeVariants && <RouteVariantsDialog doc={routeVariants.snapshot} variants={routeVariants.variants}
        onApply={applyRouteVariant} onClose={() => {
          setRouteVariants(null);
          setRouteMsg({ msg: 'Выбор отменён. Плата не изменена.', ok: null });
        }} />}
      {routing !== null && <div className="modal-bg" role="dialog" aria-modal="true" aria-labelledby="routing-title">
        <div className="modal">
          <h2 id="routing-title">Расчёт трёх вариантов трассировки групп</h2>
          <RoutingProgress text={routing} />
          <p>Поиск выполняется в фоне. После расчёта выберите один из трёх вариантов. До выбора плата не изменяется; Ctrl+Z отменит применение.</p>
          <button className="btn" autoFocus onClick={cancelRouting}>Отменить (Esc)</button>
        </div>
      </div>}
      {preview && <LibPreviewDialog
        title={preview.name}
        spec={preview.spec}
        note={preview.note ?? (preview.query ? 'строка генератора: ' + preview.query : undefined)}
        onClose={() => setPreview(null)}
        onAdd={addLibFromPreview}
        rot={placeRot} side={placeSide}
        onRot={setPlaceRot} onSide={setPlaceSide}
        ents={preview.ents} bl={preview.bl}
      />}
      {dialog === 'new' && <NewBoardDialog
        defaults={{ name: prefs.newName, w: prefs.newW, h: prefs.newH, layers: M.boardLayers(doc) }}
        onOk={newBoardDlg} onClose={() => setDialog(null)} />}
      {dialog === 'history' && <HistoryDialog
        rows={historyRows(past.current, future.current)}
        limit={historyLimit(doc, prefs.historyDepth)}
        onUndoTo={undoTo}
        onRedoTo={redoTo}
        onClose={() => setDialog(null)} />}
      {dialog === 'export' && (
        <ExportDialog
          defaults={{ layer: prefs.pngLayer, mirror: prefs.pngMirror, drill: prefs.pngDrill, dpi: prefs.pngDpi }}
          onGerber={exportGerber} onPng={exportPng} onLay6={exportLay6}
          onCnc={() => setDialog('cnc')} onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'cnc' && <Suspense fallback={<div className="modal-bg" role="status"><div className="modal modal-loading">
        <h2>Настройки ЧПУ</h2>
        <ProgressBar label="Загружаем настройки ЧПУ…" indeterminate live meta="модуль фрезеровки и сверловки подгружается по запросу" />
      </div></div>}>
        <CncDialog doc={doc} onClose={() => setDialog(null)} />
      </Suspense>}
      {dialog === 'board-preview' && <Suspense fallback={<div className="modal-bg" role="status"><div className="modal modal-loading">
        <h2>Предпросмотр платы</h2>
        <ProgressBar label="Загружаем 3D предпросмотр…" indeterminate live meta="Three.js и текстуры платы подгружаются по запросу" />
      </div></div>}>
        <BoardPreviewDialog doc={doc} initialTab={boardPreviewTab}
          onTab={setBoardPreviewTab} onClose={() => setDialog(null)} />
      </Suspense>}
      {dialog === 'panelize' && (
        <PanelizeDialog defX={doc.w + 2} defY={doc.h + 2} onOk={(options) => { panelize(options); setDialog(null); }} onClose={() => setDialog(null)} />
      )}
      {dialog === 'drc' && <DrcDialog doc={doc} onLocate={(x, y) => locateAt(x, y)} onClose={() => setDialog(null)} onRepair={repairDrcViolation} />}
      {dialog === 'bom' && <ManufacturingDialog doc={doc} onApply={applyComponentRows} onClose={() => setDialog(null)} />}
      {dialog === 'netlist' && <NetlistImportDialog doc={doc} onApply={applyNetlistImport} onClose={() => setDialog(null)} />}
      {dialog === 'cam' && <GerberPreviewDialog doc={doc} onClose={() => setDialog(null)} />}
      {dialog === 'diffpairs' && <DifferentialPairsDialog doc={doc} onApply={applyDifferentialPairs}
        onAlignBus={(bus) => alignBusApp(bus, 1.2)} onClose={() => setDialog(null)} />}
      {dialog === 'inventory' && <InventoryDialog doc={doc} onClose={() => setDialog(null)} />}
      {dialog === 'stats' && <StatsDialog doc={doc} onClose={() => setDialog(null)} />}
      {dialog === 'imgimport' && (
        <ImageImportDialog
          onClose={() => setDialog(null)}
          onInsert={(ents) => {
            setDialog(null);
            if (!ents.length) return;
            setPasteTpl(ents);
            pasteGroups.current = [];
            setToolRaw('select');
            setTrackMsg({ msg: 'Кликните по плате, чтобы поставить рисунок (R — повернуть, Esc — отмена).', ok: true });
          }}
        />
      )}
      {boxWindowNode}
      {dialog === 'colors' && (
        <ColorsDialog
          colors={colors} theme={theme} setColors={setColors}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'uib' && (
        <UiBuilderDialog
          ids={uiOrder}
          names={GROUP_NAMES}
          hidden={uiConf.hidden}
          pinned={PINNED_GROUPS}
          sideTabs={sidesConf.leftTabs}
          sideNames={LEFT_TAB_NAMES}
          leftW={sidesConf.leftW}
          rightW={sidesConf.rightW}
          showRight={sidesConf.showRight}
          onChange={(next) => persistUi({ ...uiConf, ids: next.ids, hidden: next.hidden })}
          onSides={(next) => persistUi({ ...uiConf, sides: next })}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'grid' && (
        <GridDialog
          defs={defs} setDefs={setDefs} onClose={() => setDialog(null)}
          cursor={{ x: mouse.wx, y: mouse.wy }}
        />
      )}
      {dialog === 'about' && <AboutDialog version={appVer} productVersion={productVersion} onClose={() => setDialog(null)} />}
      {dialog === 'tour' && <TourDialog onClose={() => setDialog(null)} onPractice={startPractice} />}
      {cloudUser && dialog === 'cloud' && <CloudProjectsDialog
        current={activeCloud} userId={cloudUser.id} docName={doc.name} status={cloudStatus} statusMessage={cloudMessage}
        onClose={() => setDialog(null)} onCreate={createCloud} onOpen={loadCloud} onSave={saveCloud}
        onReload={reloadCloud} onRename={renameCloud} onDelete={deleteCloud} onSaveFile={saveFile}
      />}
      {cloudUser && activeCloud && dialog === 'versions' && <ProjectVersionsDialog
        project={activeCloud} current={doc} onClose={() => setDialog(null)}
        onRestore={(d) => restoreVersion(d)}
        onLocate={(x, y) => { setDialog(null); locateAt(x, y); }} />}
      {cloudUser && dialog === 'account' && <CloudAccountDialog user={cloudUser}
        onClose={() => setDialog(null)} onLogout={logoutCloud} />}
      {dialog === 'close' && (
        <Modal
          title="Закрытие сайта"
          className="close-help-modal"
          onClose={() => setDialog(null)}
          foot={<button className="btn primary" onClick={() => setDialog(null)}>Понятно</button>}
        >
          <p>
            Браузер не разрешает сайту закрывать вкладки, которые открыли вручную.
            Закройте эту вкладку сочетанием Ctrl+W или кнопкой × в браузере.
          </p>
          <p>В установленном приложении PSBees эта кнопка закрывает окно программы.</p>
        </Modal>
      )}
      {dialog === 'settings' && (
        <SettingsWindow
          prefs={prefs}
          setPrefs={setPrefs}
          defs={defs}
          setDefs={setDefs}
          theme={theme}
          setTheme={setTheme}
          colors={colors}
          setColors={setColors}
          presets={userPresets}
          setPresets={setUserPresets}
          ui={{
            ids: uiOrder,
            hidden: uiConf.hidden,
            sides: sidesConf,
            pinned: PINNED_GROUPS,
            names: GROUP_NAMES,
          }}
          onUi={(next) => persistUi({ ...uiConf, ids: next.ids, hidden: next.hidden })}
          onSides={(next) => persistUi({ ...uiConf, sides: normalizeSides(next) })}
          onUiAll={(next) => persistUi({
            ids: next.ids.filter((x) => GROUP_DEFS.some((g) => g.id === x)),
            hidden: next.hidden.filter((x) => GROUP_DEFS.some((g) => g.id === x) && !PINNED_GROUPS.includes(x)),
            sides: normalizeSides(next.sides),
          })}
          activeCu={activeCu}
          setActiveCu={setActiveCu}
          hiddenLayers={hidden}
          toggleLayer={toggleHidden}
          layerCounts={counts}
          board={{
            name: doc.name,
            w: doc.w,
            h: doc.h,
            entities: doc.entities.length,
            groups: groupCount,
            violations: clearanceMarks.length,
          }}
          version={appVer}
          onClose={() => { setDialog(null); syncLearnAsk(); }}
          onDetach={openSettingsWindow}
          onReset={resetSettings}
          onExport={exportSettings}
          onImport={importSettings}
          onClearDraft={clearDraft}
          onPractice={startPractice}
        />
      )}
      {practice && (
        <CoachOverlay
          practice={practice.id}
          run={practice.run}
          state={coachState}
          paused={dialog !== null}
          onExit={exitPractice}
          onNext={startPractice}
        />
      )}
      {confirmAsk && (
        <ConfirmDialog
          title={confirmAsk.title}
          text={confirmAsk.text}
          ok={confirmAsk.ok}
          danger
          onOk={confirmAsk.onOk}
          onClose={() => setConfirmAsk(null)}
        />
      )}
      {!cloudUser && upd.Dialog}
    </>
  );
}
