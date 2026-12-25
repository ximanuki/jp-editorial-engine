/**
 * web/core/presets.mjs — Agent-friendly medium presets & typographic rhythm descriptors.
 *
 * Orthogonal two-axis model:
 *   1. `strength` (0..1): how strongly pairwise 2D optical unevenness is equalized (never changes overall air alone).
 *   2. `trackingEm` (em): uniform air added via `--ed-tracking` on top of equalized pairs (works for tight LP headlines
 *      AND wide luxury/gallery/book/vertical aki-gumi without collapsing punctuation holes or hitting `maxOpenEm`).
 *
 * Line measure: `prose.measureIc` is the line length in full-width characters (CSS `ic`, the advance of 水).
 * `prose.measureCh` is kept for compatibility only: `ch` is the width of the Latin `0`, about half an ideograph,
 * so `42ch` set only ~21–23 Japanese characters. measureIc keeps each preset's intended count, capped at the
 * JLREQ guideline of 40 characters for horizontal body text.
 *
 * Line-break level (改行の4段): `prose.breakLevel` says how strictly body text may break, the way JLREQ itself is
 * applied strictly to books and only in part to the web and to UI (`core/break-levels.mjs`):
 *   - `char`   book, magazine — justified, breaks at character level, 字間 at most 四分 (0.25em)
 *   - `auto`   docs — justified, keeps words like `word` (without JS identical to `word`), switches only paragraphs
 *              whose widest non-final line opens past 0.18em to `char`
 *   - `word`   editorial, lp, luxury — justified, words kept, soft folds before particles and between number
 *              groups, a line may open by about 0.3em
 *   - `phrase` ui, slide, poster — left-aligned, breaks at phrase boundaries only
 * The stylesheet carries the same choice per `[data-ed-preset]`; the markup is identical at every level.
 *
 * Emphasis: `prose.emphasisDots` says whether `<em>` gets 圏点 in body text and leads. They stand in the leading, so
 * only the presets made for reading have them.
 *
 * Vertical figures: `prose.verticalFigures` says how a number of three or more digits stands in vertical text:
 * `upright` (全角で一字ずつ, the book standard) or `sideways` (横倒し). One- and two-digit numbers are always
 * 縦中横; a number joined by symbols (`10:30`, `¥12,800`) always lies sideways as one group.
 */

import {
  OPTICAL_STRENGTH_PRESETS,
  SPACING_TONE_PRESETS,
  resolveOpticalStrength,
  resolveSpacingTone,
  resolveTrackingEm,
  formatEmValue,
} from "./wao-tokens.mjs";
import { BREAK_LEVELS, DEFAULT_BREAK_LEVEL, resolveBreakLevel } from "./break-levels.mjs";

const freezePreset = (p) =>
  Object.freeze({
    ...p,
    media: Object.freeze([...p.media]),
    keywords: Object.freeze([...p.keywords]),
    heading: Object.freeze({ ...p.heading }),
    lead: Object.freeze({ ...p.lead }),
    prose: Object.freeze({
      ...p.prose,
      measureCh: Object.freeze([...p.prose.measureCh]),
      measureIc: Object.freeze([...p.prose.measureIc]),
    }),
    caps: Object.freeze({ ...p.caps }),
  });

export const MEDIUM_PRESETS = Object.freeze({
  ui: freezePreset({
    id: "ui",
    label: "UI / SaaS",
    labelJa: "UI・管理画面",
    summary: "Compact, crisp scannability for dashboards, product UI, tables, and dense navigation.",
    media: ["SaaS dashboard", "web app", "admin console", "settings", "mobile UI"],
    keywords: ["ui", "saas", "app", "dashboard", "admin", "console", "tool", "管理画面", "アプリ", "ダッシュボード", "業務"],
    tone: "neutral",
    writingMode: "horizontal",
    heading: { strength: 0.85, trackingEm: 0, lineHeight: 1.28 },
    lead: { trackingEm: 0.005, lineHeight: 1.6 },
    prose: { trackingEm: 0.005, lineHeight: 1.65, breakLevel: "phrase", emphasisDots: false, verticalFigures: "sideways", justify: false, measureCh: [28, 42], measureIc: [28, 40] },
    caps: { trackingRatio: 0.35 },
    minTailChars: 3,
    tcy: true,
    hanging: false,
    fontPairingHint: "Modern grotesque / geometric JP sans (LINE Seed JP, Noto Sans JP, Hiragino Sans, Inter)",
  }),
  lp: freezePreset({
    id: "lp",
    label: "Product LP",
    labelJa: "プロダクトLP",
    summary: "Tight, high-impact hero headlines paired with balanced, justified marketing copy.",
    media: ["product landing page", "startup homepage", "campaign hero", "launch site"],
    keywords: ["lp", "landing", "landing page", "startup", "product", "hero", "marketing", "campaign", "ランディングページ", "ランディング", "プロダクト", "スタートアップ", "採用"],
    tone: "neutral",
    writingMode: "horizontal",
    heading: { strength: 1.0, trackingEm: -0.01, lineHeight: 1.16 },
    lead: { trackingEm: 0.015, lineHeight: 1.7 },
    prose: { trackingEm: 0.015, lineHeight: 1.78, breakLevel: "word", emphasisDots: false, verticalFigures: "sideways", justify: true, measureCh: [30, 40], measureIc: [30, 40] },
    caps: { trackingRatio: 0.4 },
    minTailChars: 4,
    tcy: true,
    hanging: false,
    fontPairingHint: "Bold sans or crisp serif display + neutral sans body",
  }),
  editorial: freezePreset({
    id: "editorial",
    label: "Web Editorial",
    labelJa: "記事・メディア",
    summary: "Balanced rhythm for articles, blogs, newsrooms, case studies, and owned media.",
    media: ["blog", "article", "owned media", "newsroom", "case study", "newsletter"],
    keywords: ["editorial", "article", "blog", "media", "news", "journal", "case study", "note", "記事", "ブログ", "メディア", "ニュース", "コラム"],
    tone: "neutral",
    writingMode: "horizontal",
    heading: { strength: 0.8, trackingEm: 0.01, lineHeight: 1.3 },
    lead: { trackingEm: 0.018, lineHeight: 1.78 },
    prose: { trackingEm: 0.018, lineHeight: 1.85, breakLevel: "word", emphasisDots: true, verticalFigures: "sideways", justify: true, measureCh: [32, 42], measureIc: [32, 40] },
    caps: { trackingRatio: 0.45 },
    minTailChars: 4,
    tcy: true,
    hanging: false,
    fontPairingHint: "Serif heading + serif or humanist sans body (Shippori Mincho, Newsreader, AXIS Std)",
  }),
  book: freezePreset({
    id: "book",
    label: "Book / Essay",
    labelJa: "書籍・エッセイ",
    summary: "Gentle equalization with generous breathing room for long-form reading, novels, and vertical-rl spreads.",
    media: ["book", "novel", "long-form essay", "literary journal", "bunkobon", "vertical-rl"],
    keywords: ["book", "novel", "essay", "literary", "reading", "bunko", "vertical", "書籍", "小説", "文庫", "エッセイ", "文芸", "長文", "縦書き", "縦組み", "ゆったり"],
    tone: "airy",
    writingMode: "either",
    heading: { strength: 0.55, trackingEm: 0.035, lineHeight: 1.42 },
    lead: { trackingEm: 0.028, lineHeight: 1.88 },
    prose: { trackingEm: 0.028, lineHeight: 1.95, breakLevel: "char", emphasisDots: true, verticalFigures: "upright", justify: true, measureCh: [32, 40], measureIc: [32, 40] },
    caps: { trackingRatio: 0.45 },
    minTailChars: 4,
    tcy: true,
    hanging: true,
    fontPairingHint: "Classic Mincho paired with Old-Style serif (A1 Mincho, Shippori Mincho, Garamond)",
  }),
  magazine: freezePreset({
    id: "magazine",
    label: "Magazine",
    labelJa: "雑誌・カルチャー",
    summary: "Poised, airy editorial tension suited for interviews, features, and multi-column spreads.",
    media: ["magazine", "interview", "culture feature", "lookbook", "multi-column spread"],
    keywords: ["magazine", "interview", "culture", "feature", "fashion", "lifestyle", "lookbook", "雑誌", "ファッション誌", "ファッション", "インタビュー", "カルチャー", "特集", "ライフスタイル", "暮らし", "カフェ"],
    tone: "airy",
    writingMode: "either",
    heading: { strength: 0.9, trackingEm: 0.045, lineHeight: 1.24 },
    lead: { trackingEm: 0.025, lineHeight: 1.78 },
    prose: { trackingEm: 0.02, lineHeight: 1.82, breakLevel: "char", emphasisDots: true, verticalFigures: "upright", justify: true, measureCh: [22, 34], measureIc: [22, 34] },
    caps: { trackingRatio: 0.45 },
    minTailChars: 4,
    tcy: true,
    hanging: true,
    fontPairingHint: "High-contrast serif display + narrow-measure sans or mincho body",
  }),
  luxury: freezePreset({
    id: "luxury",
    label: "Luxury / Gallery",
    labelJa: "美術館・旅館",
    summary: "Wide, serene aki-gumi (+0.14em) where pairwise unevenness is eliminated first so every gap breathes equally.",
    media: ["museum", "gallery", "ryokan", "hotel", "architecture", "luxury brand", "craft"],
    keywords: ["luxury", "museum", "gallery", "hotel", "ryokan", "architecture", "craft", "tea", "wine", "spa", "美術館", "企画展", "ギャラリー", "旅館", "ホテル", "建築", "高級", "ハイブランド", "和風", "伝統", "工芸", "静謐", "静か", "ゆとり"],
    tone: "spacious",
    writingMode: "either",
    heading: { strength: 0.9, trackingEm: 0.14, lineHeight: 1.45 },
    lead: { trackingEm: 0.06, lineHeight: 1.95 },
    prose: { trackingEm: 0.045, lineHeight: 2.05, breakLevel: "word", emphasisDots: true, verticalFigures: "sideways", justify: true, measureCh: [24, 36], measureIc: [24, 36] },
    caps: { trackingRatio: 0.55 },
    minTailChars: 5,
    tcy: true,
    hanging: true,
    fontPairingHint: "Light-to-medium Mincho + classical serif or wide-tracked uppercase sans",
  }),
  poster: freezePreset({
    id: "poster",
    label: "Poster / Title",
    labelJa: "展示ポスター",
    summary: "Monumental display aki-gumi (+0.18em) for exhibitions, film titles, key visuals, and poetic statements.",
    media: ["exhibition poster", "film title card", "key visual", "book cover", "poetic statement"],
    keywords: ["poster", "exhibition", "cinema", "film", "movie", "title", "cover", "poem", "kv", "ポスター", "展示", "映画", "タイトル", "装丁", "表紙", "詩", "キービジュアル"],
    tone: "monumental",
    writingMode: "either",
    heading: { strength: 1.0, trackingEm: 0.18, lineHeight: 1.18 },
    lead: { trackingEm: 0.08, lineHeight: 1.72 },
    prose: { trackingEm: 0.03, lineHeight: 1.75, breakLevel: "phrase", emphasisDots: false, verticalFigures: "sideways", justify: false, measureCh: [20, 32], measureIc: [20, 32] },
    caps: { trackingRatio: 0.6 },
    minTailChars: 4,
    tcy: true,
    hanging: false,
    fontPairingHint: "Expressive display Mincho or geometric bold sans at >= 40px",
  }),
  docs: freezePreset({
    id: "docs",
    label: "Docs / Whitepaper",
    labelJa: "技術文書・白書PDF",
    summary: "Calm, low-fatigue precision for API docs, technical specs, proposals, and A4 print whitepapers.",
    media: ["documentation", "API reference", "whitepaper", "proposal", "A4 PDF report", "manual"],
    keywords: ["docs", "doc", "documentation", "api", "spec", "whitepaper", "report", "pdf", "proposal", "manual", "paper", "技術", "ドキュメント", "仕様書", "白書", "報告書", "提案書", "マニュアル", "論文"],
    tone: "neutral",
    writingMode: "horizontal",
    heading: { strength: 0.7, trackingEm: 0.005, lineHeight: 1.34 },
    lead: { trackingEm: 0.012, lineHeight: 1.7 },
    prose: { trackingEm: 0.012, lineHeight: 1.76, breakLevel: "auto", emphasisDots: false, verticalFigures: "upright", justify: true, measureCh: [38, 48], measureIc: [36, 40] },
    caps: { trackingRatio: 0.35 },
    minTailChars: 4,
    tcy: true,
    hanging: false,
    fontPairingHint: "High-legibility sans or serif + monospace code face (AXIS Std, BIZ UDPGothic, Geist Mono)",
  }),
  slide: freezePreset({
    id: "slide",
    label: "Slide / Social Card",
    labelJa: "スライド・SNS図解",
    summary: "Punchy, instantly readable short-measure typography for pitch decks, keynotes, X cards, and OG images.",
    media: ["presentation slide", "pitch deck", "keynote", "X visual card", "social graphic", "OG image"],
    keywords: ["slide", "deck", "pitch", "keynote", "presentation", "sns", "social", "twitter", "card", "og", "thumbnail", "スライド", "プレゼン", "資料", "図解", "サムネイル", "カード", "投稿"],
    tone: "neutral",
    writingMode: "horizontal",
    heading: { strength: 1.0, trackingEm: 0.02, lineHeight: 1.22 },
    lead: { trackingEm: 0.02, lineHeight: 1.55 },
    prose: { trackingEm: 0.015, lineHeight: 1.6, breakLevel: "phrase", emphasisDots: false, verticalFigures: "sideways", justify: false, measureCh: [18, 30], measureIc: [18, 30] },
    caps: { trackingRatio: 0.45 },
    minTailChars: 4,
    tcy: true,
    hanging: false,
    fontPairingHint: "High-x-height sans or strong Mincho + tabular monospace for figures",
  }),
});

export const MEDIUM_PRESET_NAMES = Object.freeze(Object.keys(MEDIUM_PRESETS));

/**
 * Look up a medium preset by name (case-insensitive). Returns `null` when unknown.
 */
export function getMediumPreset(name) {
  if (typeof name !== "string") return null;
  const key = name.trim().toLowerCase();
  if (!key) return null;
  return Object.prototype.hasOwnProperty.call(MEDIUM_PRESETS, key) ? MEDIUM_PRESETS[key] : null;
}

/**
 * Return all medium presets in canonical order for agent inspection / UI menus.
 */
export function listMediumPresets() {
  return MEDIUM_PRESET_NAMES.map((k) => MEDIUM_PRESETS[k]);
}

/**
 * Resolve a medium preset combined with explicit per-call overrides (`strength`, `tracking`, `tone`, `minTailChars`, `tcy`,
 * `breakLevel`, `verticalFigures`, `direction`).
 * Explicit overrides always win over preset defaults.
 */
export function resolveMediumPreset(name, overrides = {}) {
  const base = getMediumPreset(name);
  const strength =
    overrides.strength !== undefined && overrides.strength !== null
      ? resolveOpticalStrength(overrides.strength, base ? base.heading.strength : 1)
      : base
        ? base.heading.strength
        : undefined;
  const trackingEm =
    overrides.tracking !== undefined && overrides.tracking !== null
      ? resolveTrackingEm(overrides.tracking, 0)
      : base
        ? base.heading.trackingEm
        : 0;
  const tone =
    overrides.tone !== undefined && overrides.tone !== null
      ? overrides.tone
      : "neutral";
  const toneEm = resolveSpacingTone(tone, 0);
  const minTailChars =
    typeof overrides.minTailChars === "number" && Number.isFinite(overrides.minTailChars)
      ? overrides.minTailChars
      : base
        ? base.minTailChars
        : undefined;
  const tcy =
    typeof overrides.tcy === "boolean"
      ? overrides.tcy
      : base
        ? base.tcy
        : true;
  const breakLevel = resolveBreakLevel(overrides.breakLevel, base ? base.prose.breakLevel : DEFAULT_BREAK_LEVEL);
  return {
    preset: base,
    presetId: base ? base.id : null,
    strength,
    trackingEm,
    leadTrackingEm: base ? base.lead.trackingEm : 0,
    proseTrackingEm: base ? base.prose.trackingEm : 0,
    tone,
    toneEm,
    minTailChars,
    tcy,
    hanging: typeof overrides.hanging === "boolean" ? overrides.hanging : Boolean(base?.hanging),
    justify: typeof overrides.justify === "boolean" ? overrides.justify : base ? base.prose.justify : true,
    breakLevel,
    maxStretchEm: BREAK_LEVELS[breakLevel].maxStretchEm,
    charOverEm: BREAK_LEVELS[breakLevel].charOverEm,
    verticalFigures:
      overrides.verticalFigures === "upright" || overrides.verticalFigures === "sideways"
        ? overrides.verticalFigures
        : base
          ? base.prose.verticalFigures
          : "sideways",
    direction: overrides.direction || "horizontal",
  };
}

/**
 * Lightweight zero-dependency medium preset recommender for AI agents given a natural-language Japanese/English brief.
 */
export function recommendMediumPreset(query = "") {
  const q = String(query || "").trim().toLowerCase();
  if (!q) {
    return {
      preset: MEDIUM_PRESETS.editorial,
      score: 0,
      matchedKeywords: [],
      reason: "Default balanced preset for general Japanese/Latin reading.",
    };
  }
  const direct = getMediumPreset(q);
  if (direct) {
    return {
      preset: direct,
      score: 100,
      matchedKeywords: [direct.id],
      reason: `Exact preset match: ${direct.id} (${direct.label}).`,
    };
  }
  // Higher specificity breaks ties in favor of expressive/dedicated media over generic fallbacks.
  const TIE_PRIORITY = {
    luxury: 9,
    poster: 8,
    slide: 7,
    magazine: 6,
    book: 5,
    docs: 4,
    lp: 3,
    ui: 2,
    editorial: 1,
  };
  let best = MEDIUM_PRESETS.editorial;
  let bestScore = 0;
  let bestMatchLen = 0;
  let bestMatches = [];
  for (const preset of listMediumPresets()) {
    const matches = [];
    let score = 0;
    let matchLen = 0;
    const sortedKeywords = [...preset.keywords].sort((a, b) => b.length - a.length);
    for (const kw of sortedKeywords) {
      const low = kw.toLowerCase();
      // Skip shorter keyword already contained in a longer matched keyword for this preset to avoid double-counting.
      const matched = /^[a-z0-9 ]+$/.test(low)
        ? (low.length <= 2
            ? new RegExp(`(?:^|[^a-z0-9])${low}(?:$|[^a-z0-9])`).test(q)
            : q.includes(low))
        : q.includes(low);
      if (matched && !matches.some((m) => m.toLowerCase().includes(low))) {
        matches.push(kw);
        const weight = low.length >= 6 ? 4 : low.length >= 4 || /[^\x00-\x7F]/.test(low) ? 3 : 2;
        score += weight;
        matchLen += low.length;
      }
    }
    const isBetter =
      score > bestScore ||
      (score === bestScore && score > 0 && (
        matchLen > bestMatchLen ||
        (matchLen === bestMatchLen && (TIE_PRIORITY[preset.id] || 0) > (TIE_PRIORITY[best.id] || 0))
      ));
    if (isBetter) {
      best = preset;
      bestScore = score;
      bestMatchLen = matchLen;
      bestMatches = matches;
    }
  }
  return {
    preset: best,
    score: bestScore,
    matchedKeywords: bestMatches,
    reason:
      bestScore > 0
        ? `Matched ${bestMatches.join(", ")} -> ${best.id} (${best.labelJa}: heading strength ${best.heading.strength}, tracking ${formatEmValue(best.heading.trackingEm)}).`
        : "No specific medium keyword matched; fell back to balanced `editorial` preset.",
  };
}

/**
 * Emit copy-pasteable CSS custom properties for a medium preset (usable standalone or scoped to a selector).
 */
export function formatPresetCss(name, options = {}) {
  const preset = getMediumPreset(name) || MEDIUM_PRESETS.editorial;
  const selector = typeof options === "string" ? options : options.selector || `[data-ed-preset="${preset.id}"]`;
  const headingTrack =
    typeof options === "object" && options.tracking !== undefined
      ? resolveTrackingEm(options.tracking, preset.heading.trackingEm)
      : preset.heading.trackingEm;
  const proseTrack =
    typeof options === "object" && options.proseTracking !== undefined
      ? resolveTrackingEm(options.proseTracking, preset.prose.trackingEm)
      : preset.prose.trackingEm;
  const leadTrack =
    typeof options === "object" && options.leadTracking !== undefined
      ? resolveTrackingEm(options.leadTracking, preset.lead.trackingEm)
      : preset.lead.trackingEm;
  const levelId = resolveBreakLevel(typeof options === "object" ? options.breakLevel : undefined, preset.prose.breakLevel);
  return [
    `${selector} {`,
    `  --ed-heading-tracking: ${formatEmValue(headingTrack)};`,
    `  --ed-lead-tracking: ${formatEmValue(leadTrack)};`,
    `  --ed-prose-tracking: ${formatEmValue(proseTrack)};`,
    `  --ed-heading-line-height: ${preset.heading.lineHeight};`,
    `  --ed-lead-line-height: ${preset.lead.lineHeight};`,
    `  --ed-prose-line-height: ${preset.prose.lineHeight};`,
    `  --ed-measure-min: ${preset.prose.measureIc[0]}ic;`,
    `  --ed-measure-max: ${preset.prose.measureIc[1]}ic;`,
    `  --ed-caps-tracking-ratio: ${preset.caps.trackingRatio};`,
    `  --ed-em-auto: ${preset.prose.emphasisDots ? "filled sesame" : "none"};`,
    ...formatBreakLevelCss(levelId),
    `}`,
  ].join("\n");
}

/**
 * The custom properties a line-break level sets (the declarations `editorial-web.css` carries per preset and per
 * `[data-ed-break]`), one per line.
 */
export function formatBreakLevelCss(level) {
  const lv = BREAK_LEVELS[resolveBreakLevel(level)];
  const lines = [
    `  --ed-word-break: ${lv.wordBreak};`,
    `  --ed-break-glue: ${lv.id === "char" ? "normal" : "nowrap"};`,
    `  --ed-break-soft: ${lv.softBreaks ? "inline" : "none"};`,
    `  --ed-break-link: ${lv.linkBreaks ? "inline" : "none"};`,
    `  --ed-break-split: ${lv.id === "phrase" ? "nowrap" : "normal"};`,
  ];
  if (lv.maxStretchEm !== null) lines.push(`  --ed-stretch-max: ${lv.maxStretchEm}em;`);
  lines.push(`  --ed-char-over: ${lv.charOverEm !== null ? `${lv.charOverEm}em` : "none"};`);
  return lines;
}

export {
  BREAK_LEVELS,
  DEFAULT_BREAK_LEVEL,
  resolveBreakLevel,
  OPTICAL_STRENGTH_PRESETS,
  SPACING_TONE_PRESETS,
  resolveOpticalStrength,
  resolveSpacingTone,
  resolveTrackingEm,
  formatEmValue,
};
