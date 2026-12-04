File: components/HakogumiColumnCard.tsx (121 lines total)
1	"use client";
2	import React, { useMemo } from "react";
3	
4	export interface HakogumiColumnCardProps {
5	  mode?: "engine" | "raw-fracture" | "bunsetsu-stretch";
6	  columnWidthPx?: number;
7	  className?: string;
8	  style?: React.CSSProperties;
9	}
10	
11	const PARA_1 =
12	  "プロダクトの信頼性は、機能の多さだけでなく画面上のテキストがどれだけストレスなく読めるかによって左右されます。とくにスマートフォンからデスクトップまで幅が連続的に変化するレスポンシブ環境では、デザインシステムやコンポーネントの設計と同じ粒度で、日本語の改行位置と字間の規律を定義しておく必要があります。";
13	
14	const PARA_2 =
15	  "Next.js 15やTypeScriptで構築された現代のWebアプリケーションにおいて、見出しの光学カーニングと本文の箱組みを自動化すれば、レイアウトシフトを起こさずにどの画面幅でも端正な読書体験を維持できます。";
16	
17	function segmentMinimalWords(text: string): string[] {
18	  if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
19	    const seg = new Intl.Segmenter("ja", { granularity: "word" });
20	    return Array.from(seg.segment(text), (s) => s.segment);
21	  }
22	  return [text];
23	}
24	
25	export function HakogumiColumnCard({
26	  mode = "engine",
27	  columnWidthPx = 420,
28	  className = "",
29	  style,
30	}: HakogumiColumnCardProps) {
31	  const isEngine = mode === "engine";
32	  const seg1 = useMemo(() => segmentMinimalWords(PARA_1), []);
33	  const seg2 = useMemo(() => segmentMinimalWords(PARA_2), []);
34	
35	  const title =
36	    mode === "raw-fracture"
37	      ? "素のベタ組み"
38	      : mode === "bunsetsu-stretch"
39	      ? "文節改行単体"
40	      : "jp-editorial-engine v3.0";
41	  const diag =
42	    mode === "raw-fracture"
43	      ? "語中分断あり"
44	      : mode === "bunsetsu-stretch"
45	      ? "狭幅で字間間延び"
46	      : "語中分断 0 / canvas 0回";
47	  const note =
48	    mode === "raw-fracture"
49	      ? "右端は揃いますが、レスポンシブ環境・デザインシステム等の複合語が行末で切断されます。"
50	      : mode === "bunsetsu-stretch"
51	      ? "長い文節が一塊で次行へ送られ、狭幅では特定行の文字間隔が不自然に広がります。"
52	      : "複合語を守りつつ最小語境界で折り返し、微細追い込みで14行前後を端正な箱に収めます。";
53	
54	  return (
55	    <div
56	      className={`flex flex-col gap-4 border border-hairline bg-stage p-7 ${
57	        isEngine ? "border-t-2 border-t-jade" : ""
58	      } ${className}`}
59	      style={{ width: columnWidthPx, maxWidth: "100%", ...style }}
60	    >
61	      <div className="flex items-baseline justify-between gap-2">
62	        <span className="font-sans text-sm font-bold text-ink">{title}</span>
63	        <span className={`font-mono text-xs ${isEngine ? "text-jade" : "text-fault"}`}>{diag}</span>
64	      </div>
65	
66	      <div className="border-y border-hairline py-5 font-sans text-sm text-ink flex flex-col gap-4" style={{ lineHeight: 1.9 }}>
67	        {mode === "raw-fracture" ? (
68	          <>
69	            <p className="m-0 text-justify" style={{ wordBreak: "normal" }}>
70	              プロダクトの信頼性は、機能の多さだけでなく画面上のテキストがどれだけストレスなく読めるかによって左右されます。とくにスマートフォンからデスクトップまで幅が連続的に変化する
71	              <span className="bg-fault-soft underline decoration-fault">レスポンシブ環</span>
72	              <br />
73	              <span className="bg-fault-soft underline decoration-fault">境</span>
74	              では、
75	              <span className="bg-fault-soft underline decoration-fault">デザインシス</span>
76	              <br />
77	              <span className="bg-fault-soft underline decoration-fault">テム</span>
78	              やコンポーネントの設計と同じ粒度で、日本語の改行位置と字間の規律を定義しておく必要があります。
79	            </p>
80	            <p className="m-0 text-justify" style={{ wordBreak: "normal" }}>
81	              Next.js 15やTypeScriptで構築された現代のWeb
82	              <span className="bg-fault-soft underline decoration-fault">アプリケーショ</span>
83	              <br />
84	              <span className="bg-fault-soft underline decoration-fault">ン</span>
85	              において、見出しの光学カーニングと本文の箱組みを自動化すれば、レイアウトシフトを起こさずにどの画面幅でも端正な読書体験を維持できます。
86	            </p>
87	          </>
88	        ) : mode === "bunsetsu-stretch" ? (
89	          <>
90	            <p className="m-0 text-justify" style={{ letterSpacing: "0.085em" }}>{PARA_1}</p>
91	            <p className="m-0 text-justify" style={{ letterSpacing: "0.075em" }}>{PARA_2}</p>
92	          </>
93	        ) : (
94	          <>
95	            <p className="m-0 ed-prose text-justify" style={{ wordBreak: "keep-all", overflowWrap: "break-word" }}>
96	              {seg1.map((s, i) => (
97	                <React.Fragment key={i}>
98	                  {i > 0 ? <wbr /> : null}
99	                  {s}
100	                </React.Fragment>
101	              ))}
102	            </p>
103	            <p className="m-0 ed-prose text-justify" style={{ wordBreak: "keep-all", overflowWrap: "break-word" }}>
104	              {seg2.map((s, i) => (
105	                <React.Fragment key={i}>
106	                  {i > 0 ? <wbr /> : null}
107	                  {s}
108	                </React.Fragment>
109	              ))}
110	            </p>
111	          </>
112	        )}
113	      </div>
114	
115	      <p className="m-0 font-sans text-xs text-ink-secondary leading-relaxed">{note}</p>
116	    </div>
117	  );
118	}
119	
120	export default HakogumiColumnCard;
121	