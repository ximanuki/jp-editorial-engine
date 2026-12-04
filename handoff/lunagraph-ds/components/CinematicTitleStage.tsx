File: components/CinematicTitleStage.tsx (86 lines total)
1	"use client";
2	import React, { useState } from "react";
3	
4	export interface CinematicTitleStageProps {
5	  kicker?: string;
6	  headline?: string;
7	  subline?: string;
8	  typeface?: "serif" | "sans";
9	  settled?: boolean;
10	  className?: string;
11	  style?: React.CSSProperties;
12	}
13	
14	export function CinematicTitleStage({
15	  kicker = "PROLOGUE · 35MM OPTICAL TYPESETTING",
16	  headline = "思考を止めない、新しいワークスペース。",
17	  subline = "文字の輪郭から白い面積を計測し、見出しの呼吸・和欧較正・箱組み・縦組みまでを自動で整える。",
18	  typeface = "sans",
19	  settled = true,
20	  className = "",
21	  style,
22	}: CinematicTitleStageProps) {
23	  const [isSettled, setIsSettled] = useState(settled);
24	
25	  return (
26	    <section
27	      className={`relative flex flex-col justify-between bg-paper text-ink border border-hairline px-14 py-14 ${className}`}
28	      style={{ minHeight: 420, ...style }}
29	    >
30	      {/* Subtle 35mm film-frame corner registration marks */}
31	      <span className="pointer-events-none absolute top-4 left-4 border-t border-l border-hairline-strong" style={{ width: 12, height: 12 }} />
32	      <span className="pointer-events-none absolute top-4 right-4 border-t border-r border-hairline-strong" style={{ width: 12, height: 12 }} />
33	      <span className="pointer-events-none absolute bottom-4 left-4 border-b border-l border-hairline-strong" style={{ width: 12, height: 12 }} />
34	      <span className="pointer-events-none absolute bottom-4 right-4 border-b border-r border-hairline-strong" style={{ width: 12, height: 12 }} />
35	
36	      {/* Top Slate */}
37	      <div className="flex items-center justify-between font-mono text-xs text-ink-muted">
38	        <div className="flex items-center gap-3">
39	          <span className="inline-block bg-jade" style={{ width: 18, height: 1 }} />
40	          <span>{kicker}</span>
41	        </div>
42	        <button
43	          type="button"
44	          onClick={() => setIsSettled((v) => !v)}
45	          className="border border-hairline bg-stage px-3 py-1 text-ink-secondary hover:text-ink cursor-pointer"
46	        >
47	          {isSettled ? "状態: 2D光学解決済み (切替)" : "状態: 素のベタ組み (切替)"}
48	        </button>
49	      </div>
50	
51	      {/* Monumental Quiet Centerpiece — zero sliders, zero loud slabs */}
52	      <div className="relative my-10 py-6">
53	        <div
54	          className="pointer-events-none absolute inset-x-0 bottom-4 border-b border-jade"
55	          style={{ opacity: isSettled ? 0.55 : 0.15 }}
56	        />
57	        <h1
58	          className={`m-0 text-ink transition-all ${
59	            typeface === "serif" ? "font-serif font-semibold" : "font-sans font-bold"
60	          }`}
61	          style={{
62	            fontSize: 54,
63	            lineHeight: 1.28,
64	            letterSpacing: isSettled ? "-0.018em" : "0.02em",
65	          }}
66	        >
67	          {headline}
68	        </h1>
69	      </div>
70	
71	      {/* Bottom Quiet Caption & Scroll Cue */}
72	      <div className="flex items-end justify-between gap-8 border-t border-hairline pt-5">
73	        <p className="m-0 font-sans text-sm text-ink-secondary leading-relaxed" style={{ maxWidth: 560 }}>
74	          {subline}
75	        </p>
76	        <div className="flex items-center gap-4 font-mono text-xs text-ink-muted shrink-0">
77	          <span>ZERO LOOKUP TABLE</span>
78	          <span className="text-jade">SCROLL ↓</span>
79	        </div>
80	      </div>
81	    </section>
82	  );
83	}
84	
85	export default CinematicTitleStage;
86	