File: components/BunkobonVerticalCard.tsx (144 lines total)
1	"use client";
2	import React, { useMemo } from "react";
3	
4	export interface BunkobonVerticalCardProps {
5	  mode?: "engine-tcy" | "raw-toppled";
6	  spreadHeightPx?: number;
7	  showRegistrationLines?: boolean;
8	  className?: string;
9	  style?: React.CSSProperties;
10	}
11	
12	function renderSegmented(text: string, tcy: boolean) {
13	  const tokens = tcy ? text.split(/(12|35|UI|AI)/g) : [text];
14	  const seg =
15	    typeof Intl !== "undefined" && typeof Intl.Segmenter === "function"
16	      ? new Intl.Segmenter("ja", { granularity: "word" })
17	      : null;
18	
19	  return tokens.map((tok, idx) => {
20	    if (tcy && /^(12|35|UI|AI)$/.test(tok)) {
21	      return (
22	        <span key={`t-${idx}`} className="ed-tcy">
23	          {tok}
24	        </span>
25	      );
26	    }
27	    if (!seg || !tcy) return <React.Fragment key={`r-${idx}`}>{tok}</React.Fragment>;
28	    const parts = Array.from(seg.segment(tok), (s) => s.segment);
29	    return (
30	      <React.Fragment key={`s-${idx}`}>
31	        {parts.map((p, j) => (
32	          <React.Fragment key={j}>
33	            {j > 0 ? <wbr /> : null}
34	            {p}
35	          </React.Fragment>
36	        ))}
37	      </React.Fragment>
38	    );
39	  });
40	}
41	
42	const V_P1 =
43	  "　画面の上で長い日本語を読むとき、私たちは無意識のうちに「視線の速度」を測っている。紙の文庫本や雑誌を開いた瞬間に感じる静けさは、紙質や装丁だけでなく、十数行にわたって天と地がぴたりと揃い、文字同士の距離が一定の呼吸を保っていることから生まれる。";
44	const V_P2 =
45	  "　かつて35ミリフィルムの字幕や映画のタイトルカードは、ほんの数秒のあいだに空間の空気を決めていた。現代のウェブでも、AIが瞬時に文章を生み出すようになった今だからこそ、読み手へ手渡す最後の一ミリに宿る組版の規律が、そのままプロダクトの信頼感へと直結する。";
46	const V_P3 =
47	  "　二〇二六年12月の設計記録として残しておきたいのは、装飾を増やすことではなく、余計な引っかかりを取り除くことだ。数字やUIのような二文字略語が自然に正立し、すべての行が静かに地へ落ちるとき、ようやく言葉そのものが立ち上がる。";
48	
49	export function BunkobonVerticalCard({
50	  mode = "engine-tcy",
51	  spreadHeightPx = 440,
52	  showRegistrationLines = true,
53	  className = "",
54	  style,
55	}: BunkobonVerticalCardProps) {
56	  const isEngine = mode === "engine-tcy";
57	  const p1 = useMemo(() => renderSegmented(V_P1, isEngine), [isEngine]);
58	  const p2 = useMemo(() => renderSegmented(V_P2, isEngine), [isEngine]);
59	  const p3 = useMemo(() => renderSegmented(V_P3, isEngine), [isEngine]);
60	
61	  return (
62	    <div
63	      className={`flex flex-col gap-5 border border-hairline p-8 ${
64	        isEngine ? "bg-stage border-t-2 border-t-jade" : "bg-paper-subtle"
65	      } ${className}`}
66	      style={{ ...style }}
67	    >
68	      <div className="flex items-baseline justify-between gap-3">
69	        <span className={`font-sans text-sm font-bold ${isEngine ? "text-ink" : "text-ink-secondary"}`}>
70	          {isEngine ? "jp-editorial-engine v3.0" : "素の vertical-rl"}
71	        </span>
72	        <span className={`font-mono text-xs ${isEngine ? "text-jade" : "text-fault"}`}>
73	          {isEngine ? "天地箱組み・2D垂直光学・自動縦中横" : "数字とUI/AIが横倒し・地端不揃い"}
74	        </span>
75	      </div>
76	
77	      <div className="relative flex justify-center py-6 overflow-x-auto" style={{ height: spreadHeightPx }}>
78	        {showRegistrationLines ? (
79	          <>
80	            <div className="pointer-events-none absolute inset-x-0 border-t border-jade" style={{ top: 24, opacity: 0.42 }} />
81	            <div className="pointer-events-none absolute inset-x-0 border-b border-jade" style={{ bottom: 24, opacity: 0.42 }} />
82	            <span className="pointer-events-none absolute left-0 font-mono text-xs text-jade" style={{ top: 2 }}>天</span>
83	            <span className="pointer-events-none absolute left-0 font-mono text-xs text-jade" style={{ bottom: 2 }}>地</span>
84	          </>
85	        ) : null}
86	
87	        <div
88	          className="ed-vertical h-full font-serif text-ink"
89	          style={{ writingMode: "vertical-rl", textOrientation: "mixed" }}
90	        >
91	          <p className="text-2xl font-semibold leading-snug" style={{ margin: "0 0 0 24px" }}>
92	            紙の呼吸を、スクリーンの上へ
93	          </p>
94	          <p className="text-sm font-medium text-ink-secondary leading-snug" style={{ margin: "0 0 0 24px" }}>
95	            {isEngine ? (
96	              <>
97	                二〇二六年<span className="ed-tcy">12</span>月・編集と<span className="ed-tcy">UI</span>をめぐる対話
98	              </>
99	            ) : (
100	              "二〇二六年12月・編集とUIをめぐる対話"
101	            )}
102	          </p>
103	
104	          <p
105	            className="text-sm text-justify"
106	            style={{
107	              margin: "0 0 0 12px",
108	              lineHeight: 1.9,
109	              wordBreak: isEngine ? "keep-all" : "normal",
110	              overflowWrap: "break-word",
111	            }}
112	          >
113	            {p1}
114	          </p>
115	          <p
116	            className="text-sm text-justify"
117	            style={{
118	              margin: "0 0 0 12px",
119	              lineHeight: 1.9,
120	              wordBreak: isEngine ? "keep-all" : "normal",
121	              overflowWrap: "break-word",
122	            }}
123	          >
124	            {p2}
125	          </p>
126	          <p
127	            className="text-sm text-justify"
128	            style={{
129	              margin: 0,
130	              lineHeight: 1.9,
131	              wordBreak: isEngine ? "keep-all" : "normal",
132	              overflowWrap: "break-word",
133	            }}
134	          >
135	            {p3}
136	          </p>
137	        </div>
138	      </div>
139	    </div>
140	  );
141	}
142	
143	export default BunkobonVerticalCard;
144	