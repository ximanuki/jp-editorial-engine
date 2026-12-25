/**
 * studio.mjs — Illustrator / After Effects–Style Interactive Kerning Calibration Studio
 *
 * Uses live `/web/editorial.mjs`, `/web/optical-kerning.mjs`, and `/web/wao-calibrate.mjs`
 * so the ENGINE baseline is 100% authentic and every adjustment records exact ground-truth
 * deltas and contour metrics.
 */

import { formatOpticalHeadingHtml } from "/web/editorial.mjs";
import { classifyChar, ensureFontsForText, hydrateOpticalElements } from "/web/optical-kerning.mjs";
import { autoCalibrateWao } from "/web/wao-calibrate.mjs";
import { DEFAULT_SPECIMENS, SPECIMEN_GROUPS, TYPEFACES } from "/studio/specimens.mjs";
import { clearMetricsCache, measureSpecimenPairMetrics } from "/studio/metrics.mjs";

const STORAGE_KEY = "jp-ed-kern-calibrator-v1";
const MIN_DELTA_EM = -1.0;
const MAX_DELTA_EM = 1.0;

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
const state = {
  specimens: DEFAULT_SPECIMENS.map((s) => ({ ...s })),
  customSpecimens: [],
  activeSpecimenId: DEFAULT_SPECIMENS[0].id,
  typeface: DEFAULT_SPECIMENS[0].defaultTypeface,
  fontSizePx: 56,
  polarity: "paper", // "paper" | "darkroom"
  baseMode: "ideal", // "raw" | "engine" | "ideal"
  flashMode: null, // null | "engine" | "raw" (while Space / Shift+Space held)
  stepConfig: { fine: 10, coarse: 50 },
  activePair: 0,
  // Unit-edge selection coordinates in `0 .. N` (caret at pair `i` => selAnchor === selFocus === i + 1)
  selAnchor: 1,
  selFocus: 1,
  drag: {
    active: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    anchorEdge: 1,
    moved: false,
  },
  /**
   * Keyed by `${specimenId}::${typeface}`:
   * {
   *   id, text, typeface, fontFamily, fontWeight, fontSizePx,
   *   status: "untouched" | "edited" | "approved",
   *   fromZero: boolean,
   *   note: string,
   *   waoCalibration: { scale, baselineEm, capsTrackingEm, capsScale, wordSpaceAdjustEm },
   *   units: [{ text, type }],
   *   engineDeltas: number[],
   *   tomoDeltas: number[],
   *   pairMetrics: object[],
   *   undoStack: object[],
   *   redoStack: object[],
   * }
   */
  records: new Map(),
  // Live DOM snapshot for the currently mounted specimen
  live: {
    unitEls: [],
    units: [],
    engineDeltas: [],
    leadTrimEm: 0,
    pairMetrics: [],
    waoCalibration: null,
    boundaries: [],
    edges: [],
    renderSeq: 0,
  },
  waoCache: new Map(),
};

// ---------------------------------------------------------------------------
// DOM References
// ---------------------------------------------------------------------------
const dom = {
  html: document.documentElement,
  btnMincho: document.getElementById("btn-tf-mincho"),
  btnGothic: document.getElementById("btn-tf-gothic"),
  sizeRange: document.getElementById("font-size-range"),
  sizeVal: document.getElementById("font-size-val"),
  btnPolPaper: document.getElementById("btn-pol-paper"),
  btnPolDark: document.getElementById("btn-pol-dark"),
  btnCopyMd: document.getElementById("btn-copy-md"),
  btnCopyJson: document.getElementById("btn-copy-json"),
  btnSave: document.getElementById("btn-save"),
  saveStatus: document.getElementById("save-status"),
  sidebarProgress: document.getElementById("sidebar-progress"),
  playlistContainer: document.getElementById("playlist-container"),
  customForm: document.getElementById("custom-add-form"),
  customInput: document.getElementById("custom-text-input"),
  btnModeRaw: document.getElementById("btn-mode-raw"),
  btnModeEngine: document.getElementById("btn-mode-engine"),
  btnModeIdeal: document.getElementById("btn-mode-ideal"),
  selectFine: document.getElementById("select-fine-step"),
  selectCoarse: document.getElementById("select-coarse-step"),
  btnSelectAll: document.getElementById("btn-select-all"),
  btnUndo: document.getElementById("btn-undo"),
  btnRedo: document.getElementById("btn-redo"),
  btnFromZero: document.getElementById("btn-from-zero"),
  btnResetSpecimen: document.getElementById("btn-reset-specimen"),
  btnApprove: document.getElementById("btn-approve"),
  stageMetaLeft: document.getElementById("stage-meta-left"),
  stageModeBadge: document.getElementById("stage-mode-badge"),
  stageCanvas: document.getElementById("stage-canvas"),
  stageRaw: document.getElementById("stage-raw"),
  stageLive: document.getElementById("stage-live"),
  hoverCaret: document.getElementById("hover-caret"),
  activeCaret: document.getElementById("active-caret"),
  caretTag: document.getElementById("caret-tag"),
  hudPairGlyphs: document.getElementById("hud-pair-glyphs"),
  hudPairSub: document.getElementById("hud-pair-sub"),
  hudEngineVal: document.getElementById("hud-engine-val"),
  hudEngineEm: document.getElementById("hud-engine-em"),
  hudTomoVal: document.getElementById("hud-tomo-val"),
  hudTomoEm: document.getElementById("hud-tomo-em"),
  hudResidualVal: document.getElementById("hud-residual-val"),
  hudResidualEm: document.getElementById("hud-residual-em"),
  hudGeoLine: document.getElementById("hud-geo-line"),
  btnNudgeCMinus: document.getElementById("btn-nudge-cminus"),
  btnNudgeFMinus: document.getElementById("btn-nudge-fminus"),
  btnNudgeFPlus: document.getElementById("btn-nudge-fplus"),
  btnNudgeCPlus: document.getElementById("btn-nudge-cplus"),
  btnResetPair: document.getElementById("btn-reset-pair"),
  stripSummary: document.getElementById("strip-summary"),
  pairStrip: document.getElementById("pair-strip"),
  specimenNote: document.getElementById("specimen-note"),
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function recordKey(specimenId, typeface) {
  return `${specimenId}::${typeface}`;
}

function getAllSpecimens() {
  return [...state.specimens, ...state.customSpecimens];
}

function getActiveSpecimen() {
  return getAllSpecimens().find((s) => s.id === state.activeSpecimenId) || state.specimens[0];
}

function getCurrentKey() {
  return recordKey(state.activeSpecimenId, state.typeface);
}

function getEffectiveViewMode() {
  return state.flashMode || state.baseMode;
}

function round4(v) {
  return Number(Number(v || 0).toFixed(4));
}

function toUnits(em) {
  return Math.round((em || 0) * 1000);
}

function fmtSignedUnits(units) {
  if (units === 0) return "0";
  return units > 0 ? `+${units}` : String(units);
}

function fmtSignedEm(em) {
  const v = Number(em || 0);
  if (Math.abs(v) < 0.0005) return "0.000em";
  return `${v > 0 ? "+" : ""}${v.toFixed(3)}em`;
}

function shortUnitLabel(text) {
  if (!text) return "";
  if (text.length <= 5) return text;
  return `${text.slice(0, 4)}…`;
}

function isWaoSpan(el) {
  return (
    el.classList.contains("ed-tcy") ||
    el.classList.contains("ed-caps") ||
    el.classList.contains("ed-caps-phrase") ||
    el.classList.contains("ed-caps-optical") ||
    el.classList.contains("ed-latin")
  );
}

function readUnitTrackingEm(el) {
  if (isWaoSpan(el)) {
    const raw = el.style.getPropertyValue("--ed-wao-right");
    return raw ? parseFloat(raw) || 0 : 0;
  }
  return el.style.letterSpacing ? parseFloat(el.style.letterSpacing) || 0 : 0;
}

function applyUnitTrackingEm(el, em) {
  const val = round4(em);
  if (isWaoSpan(el)) {
    if (Math.abs(val) >= 0.0005) el.style.setProperty("--ed-wao-right", `${val}em`);
    else el.style.removeProperty("--ed-wao-right");
  } else {
    if (Math.abs(val) >= 0.0005) el.style.letterSpacing = `${val}em`;
    else el.style.removeProperty("letter-spacing");
  }
}

function countEditedPairs(rec) {
  if (!rec || !Array.isArray(rec.engineDeltas) || !Array.isArray(rec.tomoDeltas)) return 0;
  let count = 0;
  const n = Math.min(rec.engineDeltas.length, rec.tomoDeltas.length);
  for (let i = 0; i < n; i++) {
    if (Math.abs(rec.tomoDeltas[i] - rec.engineDeltas[i]) >= 0.0005) count++;
  }
  return count;
}

function isTextInputFocused() {
  const ae = document.activeElement;
  if (!ae) return false;
  const tag = ae.tagName;
  if (tag === "INPUT" && ae.type !== "range" && ae.type !== "button") return true;
  if (tag === "TEXTAREA" || ae.isContentEditable) return true;
  return false;
}

function flashStatus(msg, isError = false) {
  dom.saveStatus.textContent = msg;
  dom.saveStatus.classList.toggle("is-error", isError);
}

// ---------------------------------------------------------------------------
// Fonts & WAO Calibration
// ---------------------------------------------------------------------------
async function warmLoadAllWebFonts() {
  if (!document.fonts) return;
  try {
    await Promise.allSettled([
      document.fonts.load('400 14px "LINE Seed JP"', "標本テスト"),
      document.fonts.load('700 48px "LINE Seed JP"', "思考を止めない、新しいワークスペース。10年後のスタンダード"),
      document.fonts.load('600 48px "Shippori Mincho"', "生成時代の品質基準空間現在地東京からつくる。"),
      document.fonts.load('600 48px "Newsreader"', "Editorial Design Acoustic Craft System Next.js 15 UI UX TOKYO"),
      document.fonts.load('400 13px "JetBrains Mono"', "0123456789+-emENGINE"),
      document.fonts.load('500 13px "JetBrains Mono"', "0123456789+-emENGINE"),
    ]);
    await document.fonts.ready;
    clearMetricsCache();
  } catch {
    // ignore font warm-load edge errors
  }
}

async function getWaoCalibration(typefaceId, sizePx) {
  const tf = TYPEFACES[typefaceId];
  const px = Math.max(12, Math.round(sizePx));
  const cacheKey = `${typefaceId}|${tf.fontWeight}|${px}`;
  if (state.waoCache.has(cacheKey)) return state.waoCache.get(cacheKey);
  const probe = document.createElement("span");
  const cal = await autoCalibrateWao({
    target: probe,
    jpFont: tf.jpFont,
    latinFont: tf.latinFont,
    fontWeight: tf.fontWeight,
    fontSizePx: px,
  });
  state.waoCache.set(cacheKey, cal);
  return cal;
}

function applyWaoToElement(el, cal) {
  const scale = cal?.scale ?? 1;
  const shiftEm = cal?.baselineShiftEm ?? 0;
  const capsScale = cal?.capsScale ?? Number((scale * 0.96).toFixed(4));
  const capsTrackingEm = cal?.capsTrackingEm ?? 0.045;
  const wordSpaceAdjustEm = cal?.wordSpaceAdjustEm ?? 0;
  el.style.setProperty("--ed-latin-scale", String(scale));
  el.style.setProperty("--ed-latin-shift", `${shiftEm}em`);
  el.style.setProperty("--ed-latin-word-space", `${wordSpaceAdjustEm}em`);
  el.style.setProperty("--ed-caps-scale", String(capsScale));
  el.style.setProperty("--ed-caps-tracking", `${capsTrackingEm}em`);
  return {
    scale,
    baselineEm: shiftEm,
    capsTrackingEm,
    capsScale,
    wordSpaceAdjustEm,
  };
}

// ---------------------------------------------------------------------------
// Persistence (localStorage + Server /api/state & /api/save)
// ---------------------------------------------------------------------------
function serializeRecordForExport(rec) {
  const nPairs = Math.max(0, (rec.units?.length || 0) - 1);
  const pairs = [];
  for (let i = 0; i < nPairs; i++) {
    const left = rec.units[i] || { text: "", type: "other" };
    const right = rec.units[i + 1] || { text: "", type: "other" };
    const engineDeltaEm = round4(rec.engineDeltas?.[i] ?? 0);
    const tomoDeltaEm = round4(rec.tomoDeltas?.[i] ?? engineDeltaEm);
    const residualEm = round4(tomoDeltaEm - engineDeltaEm);
    const edited = Math.abs(residualEm) >= 0.0005;
    const rawM = rec.pairMetrics?.[i] || {};
    pairs.push({
      index: i,
      leftText: left.text,
      rightText: right.text,
      leftType: left.type,
      rightType: right.type,
      engineDeltaEm,
      engineUnits: toUnits(engineDeltaEm),
      tomoDeltaEm,
      tomoUnits: toUnits(tomoDeltaEm),
      residualEm,
      residualUnits: toUnits(residualEm),
      edited,
      metrics: {
        rawGapEm: rawM.rawGapEm ?? null,
        rawMeanEm: rawM.rawMeanEm ?? null,
        approachEm: rawM.approachEm ?? null,
        projectionEm: rawM.projectionEm ?? null,
        boxGapEm: rawM.boxGapEm ?? null,
        refRhythmEm: rawM.refRhythmEm ?? null,
        refMinInkEm: rawM.refMinInkEm ?? null,
        refMinProjEm: rawM.refMinProjEm ?? null,
      },
    });
  }
  return {
    id: rec.id,
    text: rec.text,
    typeface: rec.typeface,
    fontFamily: rec.fontFamily,
    fontWeight: rec.fontWeight,
    fontSizePx: rec.fontSizePx,
    status: rec.status,
    note: rec.note || "",
    waoCalibration: rec.waoCalibration || { scale: 1, baselineEm: 0, capsTrackingEm: 0.045 },
    pairs,
  };
}

function buildExportPayload() {
  const specimens = [];
  for (const rec of state.records.values()) {
    if (rec.status === "edited" || rec.status === "approved") {
      specimens.push(serializeRecordForExport(rec));
    }
  }
  return {
    schemaVersion: 1,
    savedAt: new Date().toISOString(),
    stepConfig: { ...state.stepConfig },
    customSpecimens: state.customSpecimens.map((s) => ({ ...s })),
    specimens,
  };
}

function saveToLocalStorage() {
  try {
    const payload = buildExportPayload();
    const uiState = {
      activeSpecimenId: state.activeSpecimenId,
      typeface: state.typeface,
      fontSizePx: state.fontSizePx,
      polarity: state.polarity,
      updatedAt: Date.now(),
      payload,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(uiState));
  } catch {
    // ignore quota errors
  }
}

function hydrateRecordsFromSavedPayload(payload) {
  if (!payload || typeof payload !== "object") return;
  if (payload.stepConfig) {
    const f = Number(payload.stepConfig.fine);
    const c = Number(payload.stepConfig.coarse);
    if ([5, 10, 20].includes(f)) state.stepConfig.fine = f;
    if ([25, 50, 100].includes(c)) state.stepConfig.coarse = c;
  }
  if (Array.isArray(payload.customSpecimens)) {
    const existingIds = new Set(getAllSpecimens().map((s) => s.id));
    for (const cs of payload.customSpecimens) {
      if (cs && cs.id && cs.text && !existingIds.has(cs.id)) {
        state.customSpecimens.push({
          id: cs.id,
          group: "custom",
          text: cs.text,
          defaultTypeface: cs.defaultTypeface || "mincho",
        });
        existingIds.add(cs.id);
      }
    }
  }
  if (Array.isArray(payload.specimens)) {
    const knownIds = new Set(getAllSpecimens().map((s) => s.id));
    for (const sp of payload.specimens) {
      if (!sp || !sp.id || !sp.text || (sp.typeface !== "mincho" && sp.typeface !== "gothic")) continue;
      if (!knownIds.has(sp.id)) {
        state.customSpecimens.push({
          id: sp.id,
          group: "custom",
          text: sp.text,
          defaultTypeface: sp.typeface,
        });
        knownIds.add(sp.id);
      }
      const pairs = Array.isArray(sp.pairs) ? sp.pairs : [];
      const units = [];
      if (pairs.length > 0) {
        units.push({ text: pairs[0].leftText, type: pairs[0].leftType });
        for (const p of pairs) units.push({ text: p.rightText, type: p.rightType });
      }
      const key = recordKey(sp.id, sp.typeface);
      state.records.set(key, {
        id: sp.id,
        text: sp.text,
        typeface: sp.typeface,
        fontFamily: sp.fontFamily || TYPEFACES[sp.typeface].fontFamilyCss,
        fontWeight: sp.fontWeight || TYPEFACES[sp.typeface].fontWeight,
        fontSizePx: sp.fontSizePx || 56,
        status: sp.status === "approved" || sp.status === "edited" ? sp.status : "untouched",
        fromZero: false,
        note: sp.note || "",
        waoCalibration: sp.waoCalibration || { scale: 1, baselineEm: 0, capsTrackingEm: 0.045 },
        units,
        engineDeltas: pairs.map((p) => round4(p.engineDeltaEm)),
        tomoDeltas: pairs.map((p) => round4(p.tomoDeltaEm)),
        pairMetrics: pairs.map((p) => p.metrics || {}),
        undoStack: [],
        redoStack: [],
      });
    }
  }
}

async function restoreInitialState() {
  let serverPayload = null;
  let localObj = null;
  try {
    const res = await fetch("/api/state", { cache: "no-store" });
    if (res.ok) {
      const json = await res.json();
      if (json && json.state) serverPayload = json.state;
    }
  } catch {
    // offline or fresh state
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) localObj = JSON.parse(raw);
  } catch {
    // ignore malformed storage
  }

  const serverTime = serverPayload?.savedAt ? Date.parse(serverPayload.savedAt) || 0 : 0;
  const localTime = localObj?.updatedAt || 0;

  if (serverPayload && serverTime >= localTime) {
    hydrateRecordsFromSavedPayload(serverPayload);
  } else if (localObj?.payload) {
    if (serverPayload) hydrateRecordsFromSavedPayload(serverPayload);
    hydrateRecordsFromSavedPayload(localObj.payload);
  } else if (serverPayload) {
    hydrateRecordsFromSavedPayload(serverPayload);
  }

  if (localObj) {
    if (localObj.polarity === "paper" || localObj.polarity === "darkroom") {
      state.polarity = localObj.polarity;
    }
    if (Number.isFinite(localObj.fontSizePx) && localObj.fontSizePx >= 36 && localObj.fontSizePx <= 84) {
      state.fontSizePx = localObj.fontSizePx;
    }
  }
}

// ---------------------------------------------------------------------------
// Specimen Rendering & Live Engine Hydration
// ---------------------------------------------------------------------------
function ensureActiveRecord() {
  const spec = getActiveSpecimen();
  const tf = TYPEFACES[state.typeface];
  const key = recordKey(spec.id, tf.id);
  let rec = state.records.get(key);
  if (!rec) {
    rec = {
      id: spec.id,
      text: spec.text,
      typeface: tf.id,
      fontFamily: tf.fontFamilyCss,
      fontWeight: tf.fontWeight,
      fontSizePx: state.fontSizePx,
      status: "untouched",
      fromZero: false,
      note: "",
      waoCalibration: state.live.waoCalibration || { scale: 1, baselineEm: 0, capsTrackingEm: 0.045 },
      units: state.live.units.map((u) => ({ ...u })),
      engineDeltas: [...state.live.engineDeltas],
      tomoDeltas: [...state.live.engineDeltas],
      pairMetrics: state.live.pairMetrics.map((m) => ({ ...m })),
      undoStack: [],
      redoStack: [],
    };
    state.records.set(key, rec);
  } else {
    // Sync latest live engine geometry while preserving TOMO's residuals if units still match
    const sameShape =
      rec.units.length === state.live.units.length &&
      rec.units.every((u, idx) => u.text === state.live.units[idx]?.text);
    rec.fontFamily = tf.fontFamilyCss;
    rec.fontWeight = tf.fontWeight;
    rec.fontSizePx = state.fontSizePx;
    rec.waoCalibration = state.live.waoCalibration || rec.waoCalibration;
    rec.pairMetrics = state.live.pairMetrics.map((m) => ({ ...m }));
    if (sameShape) {
      // Preserve TOMO's exact tuned deltas, update engine baseline & metrics
      rec.engineDeltas = [...state.live.engineDeltas];
      if (rec.status === "untouched" && !rec.fromZero) {
        rec.tomoDeltas = [...state.live.engineDeltas];
      }
    } else {
      rec.units = state.live.units.map((u) => ({ ...u }));
      rec.engineDeltas = [...state.live.engineDeltas];
      rec.tomoDeltas = [...state.live.engineDeltas];
    }
  }
  return rec;
}

async function mountActiveSpecimen({ resetCaret = false } = {}) {
  const seq = ++state.live.renderSeq;
  const spec = getActiveSpecimen();
  const tf = TYPEFACES[state.typeface];
  const isMincho = tf.id === "mincho";

  dom.stageLive.classList.toggle("is-mincho", isMincho);
  dom.stageLive.classList.toggle("is-gothic", !isMincho);
  dom.stageRaw.classList.toggle("is-mincho", isMincho);
  dom.stageRaw.classList.toggle("is-gothic", !isMincho);

  dom.stageLive.style.setProperty("--stage-size", `${state.fontSizePx}px`);
  dom.stageRaw.style.setProperty("--stage-size", `${state.fontSizePx}px`);

  dom.stageRaw.textContent = spec.text;
  dom.stageLive.innerHTML = formatOpticalHeadingHtml(spec.text, {
    fontSizePx: state.fontSizePx,
    fontWeight: tf.fontWeight,
    darkMode: false,
    fontFamily: tf.fontFamilyCss,
  });

  // Ensure every unicode-range slice for this phrase is loaded
  await Promise.allSettled([
    ensureFontsForText(`${tf.fontWeight} ${state.fontSizePx}px ${tf.jpFont}`, spec.text),
    ensureFontsForText(`${tf.fontWeight} ${state.fontSizePx}px ${tf.latinFont}`, spec.text),
  ]);
  if (seq !== state.live.renderSeq) return;

  const cal = await getWaoCalibration(tf.id, state.fontSizePx);
  if (seq !== state.live.renderSeq) return;
  const waoSummary = applyWaoToElement(dom.stageLive, cal);

  // Authentic real engine hydration!
  await hydrateOpticalElements(dom.stageLive);
  if (seq !== state.live.renderSeq) return;

  const visualRoot = dom.stageLive.querySelector('.ed-optical > [aria-hidden="true"]') || dom.stageLive.querySelector(".ed-optical");
  const unitEls = visualRoot ? Array.from(visualRoot.querySelectorAll("[data-ed-u]")) : [];
  const units = unitEls.map((el) => {
    const t = el.textContent || "";
    return { text: t, type: classifyChar(t) };
  });
  const nPairs = Math.max(0, unitEls.length - 1);
  const engineDeltas = [];
  for (let i = 0; i < nPairs; i++) {
    engineDeltas.push(round4(readUnitTrackingEm(unitEls[i])));
  }
  const leadTrimEm = unitEls[0] && unitEls[0].style.marginInlineStart ? parseFloat(unitEls[0].style.marginInlineStart) || 0 : 0;

  const cs = getComputedStyle(dom.stageLive);
  const latProbe = visualRoot?.querySelector(".ed-latin") || visualRoot?.querySelector(".ed-caps-phrase, .ed-caps");
  const latCs = latProbe ? getComputedStyle(latProbe) : cs;
  const measured = measureSpecimenPairMetrics(spec.text, {
    fontFamily: cs.fontFamily,
    latinFontFamily: latCs.fontFamily,
    fontWeight: tf.fontWeight,
    fontSizePx: state.fontSizePx,
    latinScale: waoSummary.scale,
    capsScale: waoSummary.capsScale,
    latinShiftEm: waoSummary.baselineEm,
    paltActive: cs.fontFeatureSettings.includes("palt"),
  });

  state.live.unitEls = unitEls;
  state.live.units = units;
  state.live.engineDeltas = engineDeltas;
  state.live.leadTrimEm = leadTrimEm;
  state.live.pairMetrics = measured.pairMetrics;
  state.live.waoCalibration = waoSummary;

  const rec = ensureActiveRecord();
  const nUnits = units.length;
  if (resetCaret || nPairs === 0) {
    setCaretAtPair(0);
  } else {
    state.selAnchor = Math.max(0, Math.min(nUnits, state.selAnchor));
    state.selFocus = Math.max(0, Math.min(nUnits, state.selFocus));
    if (state.selAnchor === state.selFocus) {
      setCaretAtPair(Math.max(0, Math.min(nPairs - 1, state.activePair)));
    } else {
      state.activePair = Math.max(0, Math.min(nPairs - 1, Math.min(state.selAnchor, state.selFocus)));
    }
  }

  dom.specimenNote.value = rec.note || "";
  dom.stageMetaLeft.textContent = `${tf.label} · ${state.fontSizePx}px · WAO ${(waoSummary.scale * 100).toFixed(1)}% / ${fmtSignedEm(waoSummary.baselineEm)}`;

  applyCurrentModeToStage();
  renderAllPanels();
}

// ---------------------------------------------------------------------------
// Selection Model (Caret Kerning vs Range Tracking)
// ---------------------------------------------------------------------------
function isRangeSelected() {
  return state.live.units.length >= 2 && state.selAnchor !== state.selFocus;
}

function getSelectedUnitRange() {
  const n = state.live.units.length;
  const a = Math.max(0, Math.min(n, state.selAnchor));
  const f = Math.max(0, Math.min(n, state.selFocus));
  return { lo: Math.min(a, f), hi: Math.max(a, f) };
}

function isFullLineSelected() {
  const n = state.live.units.length;
  if (n < 2 || !isRangeSelected()) return false;
  const { lo, hi } = getSelectedUnitRange();
  return lo === 0 && hi === n;
}

function getSelectedPairIndices() {
  const nUnits = state.live.units.length;
  const nPairs = Math.max(0, nUnits - 1);
  if (nPairs === 0) return [];
  if (!isRangeSelected()) {
    return [Math.max(0, Math.min(nPairs - 1, state.activePair))];
  }
  const { lo, hi } = getSelectedUnitRange();
  if (hi - lo <= 1) {
    // 1-unit selection: adjust trailing pair (or final pair if last char)
    return [Math.max(0, Math.min(nPairs - 1, lo))];
  }
  const endPair = Math.min(nPairs - 1, hi - 2);
  const out = [];
  for (let p = lo; p <= endPair; p++) out.push(p);
  return out;
}

function setCaretAtPair(pairIdx) {
  const nPairs = Math.max(0, state.live.units.length - 1);
  if (nPairs === 0) {
    state.activePair = 0;
    state.selAnchor = 0;
    state.selFocus = 0;
    return;
  }
  const clamped = Math.max(0, Math.min(nPairs - 1, pairIdx));
  state.activePair = clamped;
  state.selAnchor = clamped + 1;
  state.selFocus = clamped + 1;
}

function setRangeSelection(anchor, focus) {
  const nUnits = state.live.units.length;
  const nPairs = Math.max(0, nUnits - 1);
  const a = Math.max(0, Math.min(nUnits, anchor));
  const f = Math.max(0, Math.min(nUnits, focus));
  if (a === f) {
    setCaretAtPair(Math.max(0, Math.min(nPairs - 1, a - 1)));
    return;
  }
  state.selAnchor = a;
  state.selFocus = f;
  state.activePair = Math.max(0, Math.min(nPairs - 1, Math.min(a, f)));
}

function selectAllUnits() {
  const nUnits = state.live.units.length;
  if (nUnits < 2) return;
  if (state.baseMode === "raw") {
    state.baseMode = "ideal";
    state.flashMode = null;
    applyCurrentModeToStage();
  }
  setRangeSelection(0, nUnits);
  applySelectionVisuals();
  renderControls();
  renderHud();
  renderPairStrip();
}

function toggleSelectAllUnits() {
  if (isFullLineSelected()) {
    collapseSelection("left");
  } else {
    selectAllUnits();
  }
}

function collapseSelection(side = "focus") {
  if (!isRangeSelected()) return false;
  const nPairs = Math.max(0, state.live.units.length - 1);
  const { lo, hi } = getSelectedUnitRange();
  const targetEdge = side === "left" ? lo : side === "right" ? hi : state.selFocus;
  setCaretAtPair(Math.max(0, Math.min(nPairs - 1, targetEdge - 1)));
  applySelectionVisuals();
  renderControls();
  renderHud();
  renderPairStrip();
  return true;
}

function extendSelectionBy(delta) {
  const nUnits = state.live.units.length;
  if (nUnits < 2) return;
  if (state.baseMode === "raw") {
    state.baseMode = "ideal";
    state.flashMode = null;
    applyCurrentModeToStage();
  }
  const nextFocus = Math.max(0, Math.min(nUnits, state.selFocus + delta));
  if (nextFocus === state.selFocus) return;
  setRangeSelection(state.selAnchor, nextFocus);
  applySelectionVisuals();
  renderControls();
  renderHud();
  renderPairStrip();
}

function applySelectionVisuals() {
  const unitEls = state.live.unitEls;
  const rangeActive = isRangeSelected() && getEffectiveViewMode() !== "raw";
  const { lo, hi } = getSelectedUnitRange();
  for (let i = 0; i < unitEls.length; i++) {
    unitEls[i].classList.toggle("is-selected", rangeActive && i >= lo && i < hi);
  }
  positionActiveCaret();
}

// ---------------------------------------------------------------------------
// Stage Application & Caret Geometry
// ---------------------------------------------------------------------------
function applyCurrentModeToStage() {
  const mode = getEffectiveViewMode();
  const rec = ensureActiveRecord();
  const unitEls = state.live.unitEls;
  const nPairs = Math.max(0, unitEls.length - 1);

  dom.stageCanvas.classList.toggle("is-mode-raw", mode === "raw");

  if (mode === "engine") {
    for (let i = 0; i < nPairs; i++) {
      applyUnitTrackingEm(unitEls[i], rec.engineDeltas[i] ?? 0);
    }
  } else if (mode === "ideal") {
    for (let i = 0; i < nPairs; i++) {
      applyUnitTrackingEm(unitEls[i], rec.tomoDeltas[i] ?? rec.engineDeltas[i] ?? 0);
    }
  }

  if (unitEls[0]) {
    if (state.live.leadTrimEm) unitEls[0].style.marginInlineStart = `${state.live.leadTrimEm}em`;
    else unitEls[0].style.removeProperty("margin-inline-start");
  }

  updateModeBadges();
  recomputeBoundariesAndCaret();
}

function updateModeBadges() {
  const mode = getEffectiveViewMode();
  const isFlash = state.flashMode !== null;

  dom.btnModeRaw.classList.toggle("is-active", mode === "raw");
  dom.btnModeEngine.classList.toggle("is-active", mode === "engine");
  dom.btnModeIdeal.classList.toggle("is-active", mode === "ideal");

  dom.stageModeBadge.classList.remove("is-engine", "is-raw");
  if (mode === "raw") {
    dom.stageModeBadge.classList.add("is-raw");
    dom.stageModeBadge.textContent = isFlash ? "BEFORE (素) · ⇧Space" : "BEFORE (素)";
  } else if (mode === "engine") {
    dom.stageModeBadge.classList.add("is-engine");
    dom.stageModeBadge.textContent = isFlash ? "ENGINE · Space" : "ENGINE";
  } else {
    dom.stageModeBadge.textContent = "MY IDEAL";
  }
}

function recomputeBoundariesAndCaret() {
  const unitEls = state.live.unitEls;
  const nUnits = unitEls.length;
  const nPairs = Math.max(0, nUnits - 1);
  if (nPairs === 0) {
    state.live.boundaries = [];
    state.live.edges = [];
    dom.activeCaret.classList.remove("is-visible");
    return;
  }

  const canvasRect = dom.stageCanvas.getBoundingClientRect();
  const scrollL = dom.stageCanvas.scrollLeft;
  const scrollT = dom.stageCanvas.scrollTop;

  const rects = unitEls.map((el) => el.getBoundingClientRect());
  const boundaries = [];
  const edges = [];
  const lineH = state.fontSizePx * 1.18;

  // Edge 0: left edge of unit 0
  {
    const r0 = rects[0];
    const cy = (r0.top + r0.bottom) * 0.5;
    edges.push({
      edgeIndex: 0,
      x: r0.left - canvasRect.left + scrollL,
      top: cy - lineH * 0.5 - canvasRect.top + scrollT,
      height: lineH,
      centerY: cy - canvasRect.top + scrollT,
    });
  }

  for (let i = 0; i < nPairs; i++) {
    const a = rects[i];
    const b = rects[i + 1];
    const aMidY = (a.top + a.bottom) * 0.5;
    const bMidY = (b.top + b.bottom) * 0.5;
    const sameLine = Math.abs(aMidY - bMidY) < state.fontSizePx * 0.65;

    let xClient;
    let centerY;
    if (sameLine) {
      xClient = (a.right + b.left) * 0.5;
      centerY = (aMidY + bMidY) * 0.5;
    } else {
      // Wrapped onto next line: place caret cleanly at start of right glyph
      xClient = b.left;
      centerY = bMidY;
    }

    const x = xClient - canvasRect.left + scrollL;
    const top = centerY - lineH * 0.5 - canvasRect.top + scrollT;
    const entry = { index: i, edgeIndex: i + 1, x, top, height: lineH, centerY: centerY - canvasRect.top + scrollT };
    boundaries.push(entry);
    edges.push(entry);
  }

  // Edge N: right edge of last unit
  {
    const rn = rects[nUnits - 1];
    const cy = (rn.top + rn.bottom) * 0.5;
    edges.push({
      edgeIndex: nUnits,
      x: rn.right - canvasRect.left + scrollL,
      top: cy - lineH * 0.5 - canvasRect.top + scrollT,
      height: lineH,
      centerY: cy - canvasRect.top + scrollT,
    });
  }

  state.live.boundaries = boundaries;
  state.live.edges = edges;
  applySelectionVisuals();
}

function positionActiveCaret() {
  const b = state.live.boundaries[state.activePair];
  if (!b || getEffectiveViewMode() === "raw" || isRangeSelected()) {
    dom.activeCaret.classList.remove("is-visible");
    return;
  }
  dom.activeCaret.style.left = `${b.x}px`;
  dom.activeCaret.style.top = `${b.top}px`;
  dom.activeCaret.style.height = `${b.height}px`;
  dom.activeCaret.classList.add("is-visible");

  const rec = ensureActiveRecord();
  const left = rec.units[state.activePair]?.text || "";
  const right = rec.units[state.activePair + 1]?.text || "";
  const mode = getEffectiveViewMode();
  const eng = rec.engineDeltas[state.activePair] ?? 0;
  const tomo = rec.tomoDeltas[state.activePair] ?? eng;
  const resUnits = toUnits(tomo - eng);
  const shown = mode === "engine" ? `ENG ${fmtSignedUnits(toUnits(eng))}` : resUnits !== 0 ? `${fmtSignedUnits(resUnits)}` : `=${fmtSignedUnits(toUnits(tomo))}`;
  dom.caretTag.textContent = `${shortUnitLabel(left)}|${shortUnitLabel(right)}  ${shown}`;
}

function findNearestBoundaryFromPointer(clientX, clientY) {
  const boundaries = state.live.boundaries;
  if (!boundaries.length) return -1;
  const canvasRect = dom.stageCanvas.getBoundingClientRect();
  const px = clientX - canvasRect.left + dom.stageCanvas.scrollLeft;
  const py = clientY - canvasRect.top + dom.stageCanvas.scrollTop;

  let bestIdx = 0;
  let bestScore = Infinity;
  for (const b of boundaries) {
    const dy = py < b.top ? b.top - py : py > b.top + b.height ? py - (b.top + b.height) : 0;
    const dx = Math.abs(px - b.x);
    const score = dy * 20 + dx;
    if (score < bestScore) {
      bestScore = score;
      bestIdx = b.index;
    }
  }
  return bestIdx;
}

function findNearestEdgeFromPointer(clientX, clientY) {
  const edges = state.live.edges;
  if (!edges.length) return 0;
  const canvasRect = dom.stageCanvas.getBoundingClientRect();
  const px = clientX - canvasRect.left + dom.stageCanvas.scrollLeft;
  const py = clientY - canvasRect.top + dom.stageCanvas.scrollTop;

  let bestEdge = 0;
  let bestScore = Infinity;
  for (const e of edges) {
    const dy = py < e.top ? e.top - py : py > e.top + e.height ? py - (e.top + e.height) : 0;
    const dx = Math.abs(px - e.x);
    const score = dy * 20 + dx;
    if (score < bestScore) {
      bestScore = score;
      bestEdge = e.edgeIndex;
    }
  }
  return bestEdge;
}

// ---------------------------------------------------------------------------
// Editing & Undo/Redo Operations
// ---------------------------------------------------------------------------
function pushUndoSnapshot(rec) {
  rec.undoStack.push({
    tomoDeltas: [...rec.tomoDeltas],
    status: rec.status,
    fromZero: rec.fromZero,
    activePair: state.activePair,
    selAnchor: state.selAnchor,
    selFocus: state.selFocus,
  });
  if (rec.undoStack.length > 200) rec.undoStack.shift();
  rec.redoStack = [];
}

function syncRecordStatus(rec) {
  const edited = countEditedPairs(rec);
  if (edited > 0 || rec.fromZero) {
    rec.status = "edited";
  } else if (rec.status === "edited") {
    rec.status = "untouched";
  }
}

function nudgeSelection(deltaUnits) {
  const rec = ensureActiveRecord();
  const targets = getSelectedPairIndices();
  if (!targets.length) return;

  // Ensure editing always switches base view back to MY IDEAL so user sees their edit immediately
  if (state.baseMode !== "ideal") state.baseMode = "ideal";

  pushUndoSnapshot(rec);
  const deltaEm = deltaUnits / 1000;
  for (const idx of targets) {
    const cur = rec.tomoDeltas[idx] ?? rec.engineDeltas[idx] ?? 0;
    rec.tomoDeltas[idx] = Math.max(MIN_DELTA_EM, Math.min(MAX_DELTA_EM, round4(cur + deltaEm)));
  }
  syncRecordStatus(rec);

  applyCurrentModeToStage();
  renderAllPanels();
  saveToLocalStorage();
}

function resetSelectionToEngine() {
  const rec = ensureActiveRecord();
  const targets = getSelectedPairIndices();
  if (!targets.length) return;
  const anyDiff = targets.some((idx) => {
    const eng = rec.engineDeltas[idx] ?? 0;
    return Math.abs((rec.tomoDeltas[idx] ?? eng) - eng) >= 0.0005;
  });
  if (!anyDiff) return;

  if (state.baseMode !== "ideal") state.baseMode = "ideal";
  pushUndoSnapshot(rec);
  for (const idx of targets) {
    rec.tomoDeltas[idx] = rec.engineDeltas[idx] ?? 0;
  }
  if (countEditedPairs(rec) === 0) rec.fromZero = false;
  syncRecordStatus(rec);

  applyCurrentModeToStage();
  renderAllPanels();
  saveToLocalStorage();
}

function startFromZeroBaseline() {
  const rec = ensureActiveRecord();
  if (!rec.engineDeltas.length) return;
  if (state.baseMode !== "ideal") state.baseMode = "ideal";
  pushUndoSnapshot(rec);
  rec.tomoDeltas = rec.engineDeltas.map(() => 0);
  rec.fromZero = true;
  rec.status = "edited";

  applyCurrentModeToStage();
  renderAllPanels();
  saveToLocalStorage();
}

function resetWholeSpecimen() {
  const rec = ensureActiveRecord();
  if (!rec.engineDeltas.length) return;
  if (state.baseMode !== "ideal") state.baseMode = "ideal";
  pushUndoSnapshot(rec);
  rec.tomoDeltas = [...rec.engineDeltas];
  rec.fromZero = false;
  rec.status = "untouched";

  applyCurrentModeToStage();
  renderAllPanels();
  saveToLocalStorage();
}

function toggleApproveSpecimen() {
  const rec = ensureActiveRecord();
  pushUndoSnapshot(rec);
  const edited = countEditedPairs(rec);
  if (edited > 0) {
    // Already edited -> reset edits & mark approved only if user wants? Keep edits safe: clicking approve when edited keeps edited status and flashes info.
    rec.undoStack.pop();
    flashStatus(`調整済み（${edited}組）として記録中`);
    return;
  }
  rec.status = rec.status === "approved" ? "untouched" : "approved";
  renderAllPanels();
  saveToLocalStorage();
}

function performUndo() {
  const rec = ensureActiveRecord();
  if (!rec.undoStack.length) return;
  rec.redoStack.push({
    tomoDeltas: [...rec.tomoDeltas],
    status: rec.status,
    fromZero: rec.fromZero,
    activePair: state.activePair,
    selAnchor: state.selAnchor,
    selFocus: state.selFocus,
  });
  const snap = rec.undoStack.pop();
  rec.tomoDeltas = [...snap.tomoDeltas];
  rec.status = snap.status;
  rec.fromZero = snap.fromZero;
  if (typeof snap.selAnchor === "number" && typeof snap.selFocus === "number") {
    setRangeSelection(snap.selAnchor, snap.selFocus);
  } else {
    setCaretAtPair(snap.activePair);
  }
  if (state.baseMode !== "ideal") state.baseMode = "ideal";

  applyCurrentModeToStage();
  renderAllPanels();
  saveToLocalStorage();
}

function performRedo() {
  const rec = ensureActiveRecord();
  if (!rec.redoStack.length) return;
  rec.undoStack.push({
    tomoDeltas: [...rec.tomoDeltas],
    status: rec.status,
    fromZero: rec.fromZero,
    activePair: state.activePair,
    selAnchor: state.selAnchor,
    selFocus: state.selFocus,
  });
  const snap = rec.redoStack.pop();
  rec.tomoDeltas = [...snap.tomoDeltas];
  rec.status = snap.status;
  rec.fromZero = snap.fromZero;
  if (typeof snap.selAnchor === "number" && typeof snap.selFocus === "number") {
    setRangeSelection(snap.selAnchor, snap.selFocus);
  } else {
    setCaretAtPair(snap.activePair);
  }
  if (state.baseMode !== "ideal") state.baseMode = "ideal";

  applyCurrentModeToStage();
  renderAllPanels();
  saveToLocalStorage();
}

function moveCaret(delta) {
  if (state.live.engineDeltas.length === 0) return;
  setCaretAtPair(state.activePair + delta);
  applySelectionVisuals();
  renderControls();
  renderHud();
  renderPairStrip();
}

async function switchSpecimenByDelta(delta) {
  const all = getAllSpecimens();
  const idx = all.findIndex((s) => s.id === state.activeSpecimenId);
  if (idx < 0) return;
  const nextIdx = (idx + delta + all.length) % all.length;
  state.activeSpecimenId = all[nextIdx].id;
  await mountActiveSpecimen({ resetCaret: true });
  saveToLocalStorage();
  const activeBtn = dom.playlistContainer.querySelector(".playlist-item.is-active");
  if (activeBtn) activeBtn.scrollIntoView({ block: "nearest" });
}

// ---------------------------------------------------------------------------
// UI Rendering (HUD, Pair Strip, Playlist, Controls)
// ---------------------------------------------------------------------------
function renderAllPanels() {
  renderControls();
  renderHud();
  renderPairStrip();
  renderPlaylist();
}

function renderControls() {
  const rec = ensureActiveRecord();
  dom.btnMincho.classList.toggle("is-active", state.typeface === "mincho");
  dom.btnGothic.classList.toggle("is-active", state.typeface === "gothic");
  dom.btnPolPaper.classList.toggle("is-active", state.polarity === "paper");
  dom.btnPolDark.classList.toggle("is-active", state.polarity === "darkroom");
  dom.html.setAttribute("data-polarity", state.polarity);

  dom.sizeRange.value = String(state.fontSizePx);
  dom.sizeVal.textContent = `${state.fontSizePx}px`;

  dom.selectFine.value = String(state.stepConfig.fine);
  dom.selectCoarse.value = String(state.stepConfig.coarse);
  dom.btnNudgeCMinus.textContent = `-${state.stepConfig.coarse}`;
  dom.btnNudgeFMinus.textContent = `-${state.stepConfig.fine}`;
  dom.btnNudgeFPlus.textContent = `+${state.stepConfig.fine}`;
  dom.btnNudgeCPlus.textContent = `+${state.stepConfig.coarse}`;

  dom.btnSelectAll.classList.toggle("is-active", isFullLineSelected());
  dom.btnSelectAll.textContent = isFullLineSelected() ? "✓ 全選択中 (⌘A)" : "全選択 (⌘A)";
  dom.btnUndo.disabled = rec.undoStack.length === 0;
  dom.btnRedo.disabled = rec.redoStack.length === 0;
  dom.btnResetPair.textContent = isRangeSelected() ? "選択範囲をリセット" : "このペアをリセット";

  const edited = countEditedPairs(rec);
  if (edited > 0) {
    dom.btnApprove.classList.remove("is-approved");
    dom.btnApprove.textContent = `調整記録中（${edited}組）`;
  } else if (rec.status === "approved") {
    dom.btnApprove.classList.add("is-approved");
    dom.btnApprove.textContent = "✓ OK確定済み（調整なし）";
  } else {
    dom.btnApprove.classList.remove("is-approved");
    dom.btnApprove.textContent = "このままOK（調整なし確定）";
  }
}

function renderHud() {
  const rec = ensureActiveRecord();
  const nPairs = rec.engineDeltas.length;
  if (nPairs === 0) {
    dom.hudPairGlyphs.textContent = "—";
    dom.hudPairSub.textContent = "No pairs";
    return;
  }

  if (isRangeSelected()) {
    const { lo, hi } = getSelectedUnitRange();
    const targets = getSelectedPairIndices();
    const full = isFullLineSelected();
    const rawPhrase = rec.units.slice(lo, hi).map((u) => u.text).join("");
    const displayPhrase = rawPhrase.length > 9 ? `${rawPhrase.slice(0, 8)}…` : rawPhrase;

    dom.hudPairGlyphs.innerHTML = "";
    const titleSpan = document.createElement("span");
    titleSpan.textContent = full ? "全選択" : `「${displayPhrase}」`;
    const tagSpan = document.createElement("span");
    tagSpan.className = "hud-range-pill";
    tagSpan.textContent = "TRACKING";
    dom.hudPairGlyphs.append(titleSpan, tagSpan);

    const rangeLabel =
      targets.length > 1 ? `Pair ${targets[0] + 1}–${targets[targets.length - 1] + 1}` : `Pair ${targets[0] + 1}`;
    dom.hudPairSub.textContent = full
      ? `範囲トラッキング · 全${targets.length}ペア`
      : `範囲トラッキング · ${targets.length}ペア (${rangeLabel})`;

    let sumEng = 0;
    let sumTomo = 0;
    let sumRes = 0;
    let minResU = Infinity;
    let maxResU = -Infinity;
    let sumGap = 0;
    let sumApp = 0;
    let gapCnt = 0;
    let refRhythm = null;

    for (const p of targets) {
      const e = rec.engineDeltas[p] ?? 0;
      const t = rec.tomoDeltas[p] ?? e;
      const r = round4(t - e);
      const ru = toUnits(r);
      sumEng += e;
      sumTomo += t;
      sumRes += r;
      if (ru < minResU) minResU = ru;
      if (ru > maxResU) maxResU = ru;
      const m = rec.pairMetrics?.[p];
      if (m && m.rawGapEm != null) {
        sumGap += m.rawGapEm;
        if (m.approachEm != null) sumApp += m.approachEm;
        if (m.refRhythmEm != null) refRhythm = m.refRhythmEm;
        gapCnt++;
      }
    }

    const avgEng = sumEng / targets.length;
    const avgTomo = sumTomo / targets.length;
    const avgRes = sumRes / targets.length;
    const avgResU = toUnits(avgRes);
    const uniformRes = minResU === maxResU;

    dom.hudEngineVal.textContent = `avg ${fmtSignedUnits(toUnits(avgEng))}`;
    dom.hudEngineEm.textContent = fmtSignedEm(avgEng);
    dom.hudTomoVal.textContent = `avg ${fmtSignedUnits(toUnits(avgTomo))}`;
    dom.hudTomoEm.textContent = fmtSignedEm(avgTomo);
    dom.hudResidualVal.textContent = uniformRes ? fmtSignedUnits(minResU) : `avg ${fmtSignedUnits(avgResU)}`;
    dom.hudResidualVal.classList.toggle("is-nonzero", minResU !== 0 || maxResU !== 0);
    dom.hudResidualEm.textContent = uniformRes
      ? fmtSignedEm(avgRes)
      : `${fmtSignedUnits(minResU)}..${fmtSignedUnits(maxResU)}`;

    if (gapCnt > 0) {
      const avgGap = (sumGap / gapCnt).toFixed(3);
      const avgApp = (sumApp / gapCnt).toFixed(3);
      const refStr = refRhythm != null ? refRhythm.toFixed(3) : "—";
      dom.hudGeoLine.innerHTML = `avg gap ${avgGap} · app ${avgApp}<br>ref ${refStr} · ${targets.length} pairs`;
    } else {
      dom.hudGeoLine.textContent = `${targets.length} pairs selected`;
    }
    return;
  }

  const idx = state.activePair;
  const left = rec.units[idx] || { text: "", type: "other" };
  const right = rec.units[idx + 1] || { text: "", type: "other" };
  const engEm = rec.engineDeltas[idx] ?? 0;
  const tomoEm = rec.tomoDeltas[idx] ?? engEm;
  const resEm = round4(tomoEm - engEm);
  const engU = toUnits(engEm);
  const tomoU = toUnits(tomoEm);
  const resU = toUnits(resEm);

  dom.hudPairGlyphs.innerHTML = "";
  const sL = document.createElement("span");
  sL.textContent = left.text;
  const sBar = document.createElement("span");
  sBar.className = "pair-bar";
  sBar.textContent = "|";
  const sR = document.createElement("span");
  sR.textContent = right.text;
  dom.hudPairGlyphs.append(sL, sBar, sR);

  dom.hudPairSub.textContent = `Pair ${idx + 1} / ${nPairs} · ${left.type} | ${right.type}`;

  dom.hudEngineVal.textContent = fmtSignedUnits(engU);
  dom.hudEngineEm.textContent = fmtSignedEm(engEm);
  dom.hudTomoVal.textContent = fmtSignedUnits(tomoU);
  dom.hudTomoEm.textContent = fmtSignedEm(tomoEm);
  dom.hudResidualVal.textContent = fmtSignedUnits(resU);
  dom.hudResidualVal.classList.toggle("is-nonzero", resU !== 0);
  dom.hudResidualEm.textContent = fmtSignedEm(resEm);

  const m = rec.pairMetrics?.[idx];
  if (m && m.rawGapEm !== null && m.rawGapEm !== undefined) {
    const app = m.approachEm !== null && m.approachEm !== undefined ? m.approachEm.toFixed(3) : "—";
    const proj = m.projectionEm !== null && m.projectionEm !== undefined ? m.projectionEm.toFixed(3) : "—";
    const ref = m.refRhythmEm !== null && m.refRhythmEm !== undefined ? m.refRhythmEm.toFixed(3) : "—";
    dom.hudGeoLine.innerHTML = `gap ${m.rawGapEm.toFixed(3)} · app ${app}<br>proj ${proj} · ref ${ref}`;
  } else {
    dom.hudGeoLine.textContent = "gap — · app —";
  }
}

function renderPairStrip() {
  const rec = ensureActiveRecord();
  const nPairs = rec.engineDeltas.length;
  const editedCount = countEditedPairs(rec);
  const rangeActive = isRangeSelected();
  const selectedPairSet = rangeActive ? new Set(getSelectedPairIndices()) : null;
  dom.stripSummary.textContent = rangeActive
    ? `選択中 ${selectedPairSet.size} 組 · 調整済み ${editedCount} / ${nPairs} 組`
    : `調整済み ${editedCount} / ${nPairs} 組`;

  dom.pairStrip.innerHTML = "";
  const frag = document.createDocumentFragment();
  for (let i = 0; i < nPairs; i++) {
    const left = rec.units[i]?.text || "";
    const right = rec.units[i + 1]?.text || "";
    const eng = rec.engineDeltas[i] ?? 0;
    const tomo = rec.tomoDeltas[i] ?? eng;
    const resU = toUnits(tomo - eng);
    const engU = toUnits(eng);
    const isEdited = Math.abs(tomo - eng) >= 0.0005;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pair-pill";
    if (isEdited) btn.classList.add("is-edited");
    if (rangeActive && selectedPairSet.has(i)) btn.classList.add("is-in-range");
    if (!rangeActive && i === state.activePair) btn.classList.add("is-active");
    btn.dataset.pairIndex = String(i);
    btn.title = `${left} | ${right}  ENGINE: ${fmtSignedUnits(engU)} → 調整後: ${fmtSignedUnits(toUnits(tomo))} (差分 ${fmtSignedUnits(resU)})`;

    const lbl = document.createElement("span");
    lbl.textContent = shortUnitLabel(left);
    const sep = document.createElement("span");
    sep.className = "pair-pill-sep";
    sep.textContent = "|";
    const rbl = document.createElement("span");
    rbl.textContent = shortUnitLabel(right);
    btn.append(lbl, sep, rbl);

    if (isEdited || engU !== 0) {
      const num = document.createElement("span");
      num.className = "pair-pill-num";
      num.textContent = isEdited ? fmtSignedUnits(resU) : fmtSignedUnits(engU);
      btn.append(num);
    }

    btn.addEventListener("click", (e) => {
      if (e.shiftKey) {
        const targetEdge = i + 1 >= state.selAnchor ? i + 2 : i;
        setRangeSelection(state.selAnchor, targetEdge);
      } else {
        setCaretAtPair(i);
      }
      applySelectionVisuals();
      renderControls();
      renderHud();
      renderPairStrip();
      dom.stageCanvas.focus({ preventScroll: true });
    });
    frag.appendChild(btn);
  }
  dom.pairStrip.appendChild(frag);
}

function renderPlaylist() {
  const all = getAllSpecimens();
  let completedForCurrentTf = 0;
  for (const sp of all) {
    const rec = state.records.get(recordKey(sp.id, state.typeface));
    if (rec && (rec.status === "edited" || rec.status === "approved")) completedForCurrentTf++;
  }
  dom.sidebarProgress.textContent = `${completedForCurrentTf} / ${all.length} (${state.typeface === "mincho" ? "明朝" : "ゴシック"})`;

  dom.playlistContainer.innerHTML = "";
  const frag = document.createDocumentFragment();

  for (const grp of SPECIMEN_GROUPS) {
    const items = all.filter((s) => s.group === grp.id);
    if (items.length === 0 && grp.id === "custom") continue;

    const section = document.createElement("div");
    section.className = "playlist-group";

    const header = document.createElement("div");
    header.className = "playlist-group-label";
    header.textContent = grp.label;
    section.appendChild(header);

    for (const sp of items) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "playlist-item";
      if (sp.id === state.activeSpecimenId) btn.classList.add("is-active");
      btn.dataset.specimenId = sp.id;

      const txt = document.createElement("span");
      txt.className = "playlist-item-text";
      txt.textContent = sp.text;
      btn.appendChild(txt);

      const rec = state.records.get(recordKey(sp.id, state.typeface));
      if (rec && rec.status === "edited") {
        const editedN = countEditedPairs(rec);
        const badge = document.createElement("span");
        badge.className = "playlist-badge is-edited";
        badge.textContent = `調整 ${editedN}組`;
        btn.appendChild(badge);
      } else if (rec && rec.status === "approved") {
        const badge = document.createElement("span");
        badge.className = "playlist-badge is-approved";
        badge.textContent = "OK";
        btn.appendChild(badge);
      }

      btn.addEventListener("click", async () => {
        state.activeSpecimenId = sp.id;
        await mountActiveSpecimen({ resetCaret: true });
        saveToLocalStorage();
        dom.stageCanvas.focus({ preventScroll: true });
      });

      section.appendChild(btn);
    }
    frag.appendChild(section);
  }
  dom.playlistContainer.appendChild(frag);
}

// ---------------------------------------------------------------------------
// Save & Export Actions
// ---------------------------------------------------------------------------
async function saveToServer() {
  const payload = buildExportPayload();
  flashStatus("保存中…");
  try {
    const res = await fetch("/api/save", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    if (!res.ok || !json.ok) {
      throw new Error(json?.error || `HTTP ${res.status}`);
    }
    saveToLocalStorage();
    flashStatus(`保存済 (${json.savedSpecimens}件 / ${json.editedPairs}組)`);
  } catch (err) {
    flashStatus(`保存失敗: ${err.message}`, true);
  }
}

function buildMarkdownSummary() {
  const payload = buildExportPayload();
  const lines = [
    `# TOMO Kerning Ground Truth`,
    `- Saved: ${payload.savedAt}`,
    `- Specimens: ${payload.specimens.length}`,
    "",
  ];
  for (const sp of payload.specimens) {
    const editedPairs = sp.pairs.filter((p) => p.edited);
    lines.push(`## [${sp.typeface}] ${sp.text} (${sp.status === "approved" ? "OK / residual=0" : `edited ${editedPairs.length} pairs`})`);
    if (sp.note) lines.push(`> Note: ${sp.note}`);
    if (editedPairs.length > 0) {
      lines.push("| # | Pair | Engine | TOMO | Residual | rawGap | approach |");
      lines.push("|---:|---|---:|---:|---:|---:|---:|");
      for (const p of editedPairs) {
        const rg = p.metrics?.rawGapEm != null ? p.metrics.rawGapEm.toFixed(3) : "—";
        const ap = p.metrics?.approachEm != null ? p.metrics.approachEm.toFixed(3) : "—";
        lines.push(
          `| ${p.index + 1} | \`${p.leftText}｜${p.rightText}\` | ${fmtSignedUnits(p.engineUnits)} | ${fmtSignedUnits(p.tomoUnits)} | **${fmtSignedUnits(p.residualUnits)}** | ${rg} | ${ap} |`
        );
      }
    }
    lines.push("");
  }
  return lines.join("\n");
}

async function copyText(text, label) {
  try {
    await navigator.clipboard.writeText(text);
    flashStatus(`${label}をコピー済`);
  } catch {
    flashStatus("クリップボード失敗", true);
  }
}

// ---------------------------------------------------------------------------
// Event Wiring (Illustrator / After Effects Keyboard & Pointer)
// ---------------------------------------------------------------------------
function bindEvents() {
  // Typeface switcher
  dom.btnMincho.addEventListener("click", async () => {
    if (state.typeface === "mincho") return;
    state.typeface = "mincho";
    await mountActiveSpecimen({ resetCaret: false });
    saveToLocalStorage();
    dom.stageCanvas.focus({ preventScroll: true });
  });
  dom.btnGothic.addEventListener("click", async () => {
    if (state.typeface === "gothic") return;
    state.typeface = "gothic";
    await mountActiveSpecimen({ resetCaret: false });
    saveToLocalStorage();
    dom.stageCanvas.focus({ preventScroll: true });
  });

  // Font size slider
  dom.sizeRange.addEventListener("input", async () => {
    state.fontSizePx = Number(dom.sizeRange.value) || 56;
    dom.sizeVal.textContent = `${state.fontSizePx}px`;
    await mountActiveSpecimen({ resetCaret: false });
    saveToLocalStorage();
  });

  // Polarity toggle
  dom.btnPolPaper.addEventListener("click", () => {
    state.polarity = "paper";
    renderControls();
    saveToLocalStorage();
    dom.stageCanvas.focus({ preventScroll: true });
  });
  dom.btnPolDark.addEventListener("click", () => {
    state.polarity = "darkroom";
    renderControls();
    saveToLocalStorage();
    dom.stageCanvas.focus({ preventScroll: true });
  });

  // Mode toggle buttons
  for (const [btn, mode] of [
    [dom.btnModeRaw, "raw"],
    [dom.btnModeEngine, "engine"],
    [dom.btnModeIdeal, "ideal"],
  ]) {
    btn.addEventListener("click", () => {
      state.baseMode = mode;
      state.flashMode = null;
      applyCurrentModeToStage();
      dom.stageCanvas.focus({ preventScroll: true });
    });
  }

  // Step config selects
  dom.selectFine.addEventListener("change", () => {
    state.stepConfig.fine = Number(dom.selectFine.value) || 10;
    renderControls();
    saveToLocalStorage();
    dom.stageCanvas.focus({ preventScroll: true });
  });
  dom.selectCoarse.addEventListener("change", () => {
    state.stepConfig.coarse = Number(dom.selectCoarse.value) || 50;
    renderControls();
    saveToLocalStorage();
    dom.stageCanvas.focus({ preventScroll: true });
  });

  // Toolbar buttons
  dom.btnSelectAll.addEventListener("click", () => {
    toggleSelectAllUnits();
    dom.stageCanvas.focus({ preventScroll: true });
  });
  dom.btnUndo.addEventListener("click", () => {
    performUndo();
    dom.stageCanvas.focus({ preventScroll: true });
  });
  dom.btnRedo.addEventListener("click", () => {
    performRedo();
    dom.stageCanvas.focus({ preventScroll: true });
  });
  dom.btnFromZero.addEventListener("click", () => {
    startFromZeroBaseline();
    dom.stageCanvas.focus({ preventScroll: true });
  });
  dom.btnResetSpecimen.addEventListener("click", () => {
    resetWholeSpecimen();
    dom.stageCanvas.focus({ preventScroll: true });
  });
  dom.btnApprove.addEventListener("click", () => {
    toggleApproveSpecimen();
    dom.stageCanvas.focus({ preventScroll: true });
  });

  // HUD nudge buttons
  dom.btnNudgeCMinus.addEventListener("click", () => {
    nudgeSelection(-state.stepConfig.coarse);
    dom.stageCanvas.focus({ preventScroll: true });
  });
  dom.btnNudgeFMinus.addEventListener("click", () => {
    nudgeSelection(-state.stepConfig.fine);
    dom.stageCanvas.focus({ preventScroll: true });
  });
  dom.btnNudgeFPlus.addEventListener("click", () => {
    nudgeSelection(state.stepConfig.fine);
    dom.stageCanvas.focus({ preventScroll: true });
  });
  dom.btnNudgeCPlus.addEventListener("click", () => {
    nudgeSelection(state.stepConfig.coarse);
    dom.stageCanvas.focus({ preventScroll: true });
  });
  dom.btnResetPair.addEventListener("click", () => {
    resetSelectionToEngine();
    dom.stageCanvas.focus({ preventScroll: true });
  });

  // Save & Copy buttons
  dom.btnSave.addEventListener("click", saveToServer);
  dom.btnCopyJson.addEventListener("click", () => copyText(JSON.stringify(buildExportPayload(), null, 2), "JSON"));
  dom.btnCopyMd.addEventListener("click", () => copyText(buildMarkdownSummary(), "Markdown"));

  // Per-specimen memo note
  dom.specimenNote.addEventListener("input", () => {
    const rec = ensureActiveRecord();
    rec.note = dom.specimenNote.value;
    saveToLocalStorage();
  });

  // Custom specimen form
  dom.customForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const raw = dom.customInput.value.trim();
    if (!raw) return;
    const id = `custom-${Date.now().toString(36)}`;
    state.customSpecimens.push({
      id,
      group: "custom",
      text: raw,
      defaultTypeface: state.typeface,
    });
    state.activeSpecimenId = id;
    dom.customInput.value = "";
    dom.customInput.blur();
    await mountActiveSpecimen({ resetCaret: true });
    saveToLocalStorage();
    dom.stageCanvas.focus({ preventScroll: true });
  });

  // Stage pointer click, drag-select, triple-click & hover caret
  dom.stageCanvas.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    if (getEffectiveViewMode() === "raw") {
      state.baseMode = "ideal";
      state.flashMode = null;
      applyCurrentModeToStage();
    }

    // Triple-click selects the entire line (Illustrator / Ae bonus)
    if (e.detail >= 3) {
      state.drag.active = false;
      selectAllUnits();
      dom.stageCanvas.focus({ preventScroll: true });
      return;
    }

    const edgeIdx = findNearestEdgeFromPointer(e.clientX, e.clientY);
    if (e.shiftKey) {
      setRangeSelection(state.selAnchor, edgeIdx);
      applySelectionVisuals();
      renderControls();
      renderHud();
      renderPairStrip();
      dom.stageCanvas.focus({ preventScroll: true });
      return;
    }

    state.drag = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      anchorEdge: edgeIdx,
      moved: false,
    };
    try {
      dom.stageCanvas.setPointerCapture(e.pointerId);
    } catch {
      // synthetic mouse events in headless tests may not have an active pointerId
    }

    const pairIdx = findNearestBoundaryFromPointer(e.clientX, e.clientY);
    if (pairIdx >= 0) {
      setCaretAtPair(pairIdx);
      applySelectionVisuals();
      renderControls();
      renderHud();
      renderPairStrip();
    }
    dom.stageCanvas.focus({ preventScroll: true });
  });

  dom.stageCanvas.addEventListener("pointermove", (e) => {
    if (state.drag.active) {
      const dist = Math.hypot(e.clientX - state.drag.startX, e.clientY - state.drag.startY);
      if (state.drag.moved || dist >= 5) {
        state.drag.moved = true;
        dom.hoverCaret.classList.remove("is-visible");
        const focusEdge = findNearestEdgeFromPointer(e.clientX, e.clientY);
        setRangeSelection(state.drag.anchorEdge, focusEdge);
        applySelectionVisuals();
        renderControls();
        renderHud();
        renderPairStrip();
      }
      return;
    }

    if (getEffectiveViewMode() === "raw") {
      dom.hoverCaret.classList.remove("is-visible");
      return;
    }
    const idx = findNearestBoundaryFromPointer(e.clientX, e.clientY);
    const b = state.live.boundaries[idx];
    if (b && (isRangeSelected() || idx !== state.activePair)) {
      dom.hoverCaret.style.left = `${b.x}px`;
      dom.hoverCaret.style.top = `${b.top}px`;
      dom.hoverCaret.style.height = `${b.height}px`;
      dom.hoverCaret.classList.add("is-visible");
    } else {
      dom.hoverCaret.classList.remove("is-visible");
    }
  });

  const finishDrag = (e) => {
    if (!state.drag.active) return;
    if (state.drag.pointerId != null) {
      try {
        dom.stageCanvas.releasePointerCapture(state.drag.pointerId);
      } catch {
        // ignore if not captured
      }
    }
    const wasMoved = state.drag.moved;
    state.drag.active = false;
    state.drag.pointerId = null;
    if (wasMoved && state.selAnchor === state.selFocus) {
      const pairIdx = findNearestBoundaryFromPointer(e.clientX, e.clientY);
      if (pairIdx >= 0) {
        setCaretAtPair(pairIdx);
        applySelectionVisuals();
        renderControls();
        renderHud();
        renderPairStrip();
      }
    }
  };

  dom.stageCanvas.addEventListener("pointerup", finishDrag);
  dom.stageCanvas.addEventListener("pointercancel", finishDrag);

  dom.stageCanvas.addEventListener("pointerleave", () => {
    if (!state.drag.active) {
      dom.hoverCaret.classList.remove("is-visible");
    }
  });

  // Global Illustrator / After Effects keyboard shortcuts
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (isTextInputFocused()) {
        document.activeElement.blur();
        dom.stageCanvas.focus({ preventScroll: true });
        return;
      }
      if (isRangeSelected()) {
        e.preventDefault();
        collapseSelection("focus");
        return;
      }
    }

    // Cmd+S / Ctrl+S works anywhere
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      saveToServer();
      return;
    }

    // Do not hijack typing inside custom text / note inputs
    if (isTextInputFocused()) return;

    // Cmd+A / Ctrl+A: Select entire headline for uniform tracking
    if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "a") {
      e.preventDefault();
      selectAllUnits();
      return;
    }

    // Undo / Redo: Cmd+Z / Shift+Cmd+Z / Ctrl+Z / Ctrl+Y
    if ((e.metaKey || e.ctrlKey) && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey) {
        e.preventDefault();
        performUndo();
        return;
      }
      if ((k === "z" && e.shiftKey) || k === "y") {
        e.preventDefault();
        performRedo();
        return;
      }
    }

    // Hold Space (ENGINE) / Shift+Space (BEFORE 素)
    if (e.code === "Space" && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      if (!e.repeat) {
        state.flashMode = e.shiftKey ? "raw" : "engine";
        applyCurrentModeToStage();
      }
      return;
    }

    // Illustrator / Ae Alt+ArrowLeft / Alt+ArrowRight (±fine or ±coarse with Shift)
    // Works for BOTH single caret (kerning) and range selection (uniform tracking)!
    if (e.altKey && !e.metaKey && !e.ctrlKey) {
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        const step = e.shiftKey ? state.stepConfig.coarse : state.stepConfig.fine;
        nudgeSelection(-step);
        return;
      }
      if (e.key === "ArrowRight") {
        e.preventDefault();
        const step = e.shiftKey ? state.stepConfig.coarse : state.stepConfig.fine;
        nudgeSelection(step);
        return;
      }
      if (e.code === "Digit0" || e.key === "0" || e.key === "º") {
        e.preventDefault();
        resetSelectionToEngine();
        return;
      }
    }

    // Shift+ArrowLeft / Shift+ArrowRight: extend or shrink range selection one unit at a time
    if (e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey) {
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        extendSelectionBy(-1);
        return;
      }
      if (e.key === "ArrowRight") {
        e.preventDefault();
        extendSelectionBy(1);
        return;
      }
    }

    // Plain ArrowLeft / ArrowRight: collapse range or move caret cleanly across pairs
    if (!e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        if (!collapseSelection("left")) moveCaret(-1);
        return;
      }
      if (e.key === "ArrowRight") {
        e.preventDefault();
        if (!collapseSelection("right")) moveCaret(1);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        switchSpecimenByDelta(-1);
        return;
      }
      if (e.key === "ArrowDown") {
        e.preventDefault();
        switchSpecimenByDelta(1);
        return;
      }
    }
  });

  window.addEventListener("keyup", (e) => {
    if (e.code === "Space" && state.flashMode !== null) {
      e.preventDefault();
      state.flashMode = null;
      applyCurrentModeToStage();
    }
  });

  window.addEventListener("blur", () => {
    if (state.flashMode !== null) {
      state.flashMode = null;
      applyCurrentModeToStage();
    }
  });

  window.addEventListener("resize", () => {
    recomputeBoundariesAndCaret();
  });
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
async function boot() {
  bindEvents();
  await warmLoadAllWebFonts();
  await restoreInitialState();
  renderControls();
  await mountActiveSpecimen({ resetCaret: true });
  dom.stageCanvas.focus({ preventScroll: true });
  window.__KERN_CALIBRATOR_READY__ = true;
}

boot().catch((err) => {
  console.error("Kerning Calibrator boot failed:", err);
  flashStatus(`起動エラー: ${err.message}`, true);
});
