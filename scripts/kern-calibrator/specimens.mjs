/**
 * Preloaded specimen playlist for TOMO's kerning calibration studio.
 * Every specimen can be calibrated independently in both `mincho` and `gothic`.
 */

export const SPECIMEN_GROUPS = [
  { id: "flagged", label: "指摘 4 文言" },
  { id: "demo", label: "デモ見出し" },
  { id: "stress", label: "ストレス検証 12 文言" },
  { id: "custom", label: "自由入力" },
];

export const DEFAULT_SPECIMENS = [
  // 指摘 4 文言
  { id: "flag-01", group: "flagged", text: "生成AI時代のEditorial Designと品質基準", defaultTypeface: "mincho" },
  { id: "flag-02", group: "flagged", text: "空間オーディオとAcoustic Craftの現在地", defaultTypeface: "mincho" },
  { id: "flag-03", group: "flagged", text: "次世代のDesign Systemをチームに根づかせる", defaultTypeface: "mincho" },
  { id: "flag-04", group: "flagged", text: "10年後のスタンダードを、東京からつくる。", defaultTypeface: "mincho" },

  // デモ見出し
  { id: "demo-01", group: "demo", text: "思考を止めない、新しいワークスペース。", defaultTypeface: "gothic" },
  { id: "demo-02", group: "demo", text: "画面のノイズを削ぎ落とし、書くことだけに集中する。", defaultTypeface: "mincho" },

  // ストレス検証 12 文言
  { id: "stress-01", group: "stress", text: "「余白」とデザイン", defaultTypeface: "mincho" },
  { id: "stress-02", group: "stress", text: "を、東京から。次の", defaultTypeface: "mincho" },
  { id: "stress-03", group: "stress", text: "ソン・ツシ・ンダ", defaultTypeface: "mincho" },
  { id: "stress-04", group: "stress", text: "スタンダード", defaultTypeface: "mincho" },
  { id: "stress-05", group: "stress", text: "Next.js 15で構築する", defaultTypeface: "mincho" },
  { id: "stress-06", group: "stress", text: "UI設計とUX", defaultTypeface: "mincho" },
  { id: "stress-07", group: "stress", text: "ちょっと待って", defaultTypeface: "mincho" },
  { id: "stress-08", group: "stress", text: "トリミング（切り抜き）", defaultTypeface: "mincho" },
  { id: "stress-09", group: "stress", text: "2026年12月、開催決定！", defaultTypeface: "mincho" },
  { id: "stress-10", group: "stress", text: "フォント・タイポグラフィ", defaultTypeface: "mincho" },
  { id: "stress-11", group: "stress", text: "しっかり、じっくり。", defaultTypeface: "mincho" },
  { id: "stress-12", group: "stress", text: "東京TOKYOタワー", defaultTypeface: "mincho" },
];

export const TYPEFACES = {
  mincho: {
    id: "mincho",
    label: "Shippori Mincho × Newsreader",
    shortLabel: "明朝 · Shippori × Newsreader",
    jpFont: "Shippori Mincho",
    latinFont: "Newsreader",
    fontFamilyCss: '"Newsreader", "Shippori Mincho", serif',
    fontWeight: 600,
  },
  gothic: {
    id: "gothic",
    label: "LINE Seed JP",
    shortLabel: "ゴシック · LINE Seed JP",
    jpFont: "LINE Seed JP",
    latinFont: "LINE Seed JP",
    fontFamilyCss: '"LINE Seed JP", -apple-system, BlinkMacSystemFont, sans-serif',
    fontWeight: 700,
  },
};
