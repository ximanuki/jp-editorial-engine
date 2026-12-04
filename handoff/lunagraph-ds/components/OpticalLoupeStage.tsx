File: components/OpticalLoupeStage.tsx (178 lines total)
1	"use client";
2	import React, { useEffect, useMemo, useState } from "react";
3	import { OpticalDeltaChip } from "./OpticalDeltaChip";
4	
5	export interface OpticalLoupeStageProps {
6	  sceneLabel?: string;
7	  titleLabel?: string;
8	  specimen?: string;
9	  fontSizePx?: number;
10	  opticalStrengthPct?: number;
11	  fontPair?: "gothic" | "mincho";
12	  showSpacerBlocks?: boolean;
13	  showGhost?: boolean;
14	  className?: string;
15	  style?: React.CSSProperties;
16	}
17	
18	function tokenizeUnits(raw: string): Array<{ text: string; kind: "latin" | "cjk" | "small" | "punct" }> {
19	  const parts = raw.split(/([A-Za-z0-9][A-Za-z0-9.+#\-_']*(?: +[A-Za-z0-9&][A-Za-z0-9.+#\-_']*)*)/g);
20	  const out: Array<{ text: string; kind: "latin" | "cjk" | "small" | "punct" }> = [];
21	  const smallSet = new Set("ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮ".split(""));
22	  const punctSet = new Set("、。・「」『』—ー".split(""));
23	  for (const p of parts) {
24	    if (!p) continue;
25	    if (/^[A-Za-z0-9]/.test(p)) out.push({ text: p, kind: "latin" });
26	    else {
27	      for (const ch of Array.from(p)) {
28	        out.push({
29	          text: ch,
30	          kind: smallSet.has(ch) ? "small" : punctSet.has(ch) ? "punct" : "cjk",
31	        });
32	      }
33	    }
34	  }
35	  return out;
36	}
37	
38	function solveOpticalDeltas(
39	  units: Array<{ text: string; kind: "latin" | "cjk" | "small" | "punct" }>,
40	  fontCss: string
41	): number[] {
42	  if (typeof document === "undefined") return units.map(() => 0);
43	  const canvas = document.createElement("canvas");
44	  canvas.width = 96;
45	  canvas.height = 96;
46	  const ctx = canvas.getContext("2d");
47	  if (!ctx) return units.map(() => 0);
48	  ctx.font = fontCss;
49	  const ref = ctx.measureText("国").width || 48;
50	  return units.map((u, i) => {
51	    if (i === units.length - 1) return 0;
52	    const next = units[i + 1];
53	    if (u.kind === "latin" && next.kind !== "latin") return 0.088;
54	    if (u.kind !== "latin" && next.kind === "latin") return 0.082;
55	    if (u.kind === "small" || next.kind === "small") return -0.054;
56	    if (u.text === "、" || u.text === "。") return -0.068;
57	    if (u.text === "ー" || next.text === "ー") return -0.036;
58	    const ratio = ctx.measureText(u.text).width / ref;
59	    if (ratio < 0.78) return Number(((0.82 - ratio) * 0.2).toFixed(3));
60	    return 0;
61	  });
62	}
63	
64	export function OpticalLoupeStage({
65	  sceneLabel = "PRODUCT LP HEADLINE",
66	  titleLabel = "LINE Seed JP Bold · 2D Optical Kerning",
67	  specimen = "思考を止めない、新しいワークスペース。",
68	  fontSizePx = 56,
69	  opticalStrengthPct = 100,
70	  fontPair = "gothic",
71	  showSpacerBlocks = true,
72	  showGhost = true,
73	  className = "",
74	  style,
75	}: OpticalLoupeStageProps) {
76	  const [solveMs, setSolveMs] = useState("1.1 ms");
77	  const [deltas, setDeltas] = useState<number[]>([]);
78	  const units = useMemo(() => tokenizeUnits(specimen), [specimen]);
79	
80	  useEffect(() => {
81	    const t0 = performance.now();
82	    const fontCss =
83	      fontPair === "gothic"
84	        ? `700 ${fontSizePx}px "LINE Seed JP", sans-serif`
85	        : `600 ${fontSizePx}px "Newsreader", "Shippori Mincho", serif`;
86	    setDeltas(solveOpticalDeltas(units, fontCss));
87	    setSolveMs(`${Math.max(0.2, performance.now() - t0).toFixed(1)} ms`);
88	  }, [units, fontPair, fontSizePx]);
89	
90	  const ratio = Math.max(0, Math.min(100, opticalStrengthPct)) / 100;
91	  const fontClass = fontPair === "gothic" ? "font-sans font-bold" : "font-serif font-semibold";
92	  const topDeltas = units
93	    .map((u, idx) => ({ glyph: u.text, em: (deltas[idx] || 0) * ratio }))
94	    .filter((d) => Math.abs(d.em) >= 0.012)
95	    .slice(0, 6);
96	
97	  return (
98	    <div
99	      className={`flex flex-col justify-between gap-10 border border-hairline bg-stage px-10 py-8 ${className}`}
100	      style={{ ...style }}
101	    >
102	      <div className="flex items-center justify-between text-xs text-ink-muted">
103	        <div className="flex items-center gap-3">
104	          <span className="font-mono text-jade">{sceneLabel}</span>
105	          <span className="text-ink-secondary font-sans">{titleLabel}</span>
106	        </div>
107	        <div className="flex items-center gap-5 font-mono">
108	          <span>HTLS 2D: {solveMs}</span>
109	          <span>GPOS Intact</span>
110	        </div>
111	      </div>
112	
113	      {/* Live Display with Michel Gondry In-Camera Physical Spacer Slugs */}
114	      <div className="relative py-7 overflow-x-auto">
115	        <div className="pointer-events-none absolute inset-x-0 border-t border-dashed border-hairline-strong" style={{ top: 24 }} />
116	        <div className="pointer-events-none absolute inset-x-0 border-b border-jade" style={{ bottom: 24, opacity: 0.4 }} />
117	
118	        {showGhost ? (
119	          <div
120	            className={`pointer-events-none absolute inset-0 py-7 whitespace-nowrap select-none text-ink-muted ${fontClass}`}
121	            style={{ fontSize: fontSizePx, lineHeight: 1.32, opacity: 0.22 }}
122	          >
123	            {specimen}
124	          </div>
125	        ) : null}
126	
127	        <div
128	          className={`relative whitespace-nowrap text-ink ${fontClass}`}
129	          style={{ fontSize: fontSizePx, lineHeight: 1.32, fontFeatureSettings: '"palt" 1, "kern" 1, "liga" 1' }}
130	        >
131	          {units.map((u, idx) => {
132	            const tr = (deltas[idx] || 0) * ratio;
133	            const showSlug = showSpacerBlocks && Math.abs(tr) >= 0.025;
134	            return (
135	              <span key={idx} className="relative inline-flex items-center">
136	                <span style={{ letterSpacing: tr ? `${tr.toFixed(4)}em` : undefined }}>{u.text}</span>
137	                {showSlug ? (
138	                  <span
139	                    className="pointer-events-none inline-block bg-jade-soft border-y border-jade"
140	                    style={{
141	                      width: Math.max(4, Math.round(Math.abs(tr) * fontSizePx * 1.4)),
142	                      height: Math.round(fontSizePx * 0.72),
143	                      marginLeft: -2,
144	                      marginRight: 2,
145	                    }}
146	                  />
147	                ) : null}
148	              </span>
149	            );
150	          })}
151	        </div>
152	      </div>
153	
154	      <div className="flex flex-wrap items-center justify-between gap-4">
155	        <div className="flex flex-wrap items-center gap-2">
156	          {topDeltas.length > 0 ? (
157	            topDeltas.map((d, i) => (
158	              <OpticalDeltaChip
159	                key={`${d.glyph}-${i}`}
160	                polarity={d.em > 0 ? "open" : "tight"}
161	                glyph={d.glyph}
162	                delta={`${d.em > 0 ? "+" : ""}${d.em.toFixed(3)}em`}
163	              />
164	            ))
165	          ) : (
166	            <OpticalDeltaChip polarity="locked" glyph="GPOS" delta="0.000em" />
167	          )}
168	        </div>
169	        <span className="font-mono text-xs text-ink-muted">
170	          {showSpacerBlocks ? "JADE = PHYSICAL OPTICAL SLICE" : "CLEAN PROOF"}
171	        </span>
172	      </div>
173	    </div>
174	  );
175	}
176	
177	export default OpticalLoupeStage;
178	