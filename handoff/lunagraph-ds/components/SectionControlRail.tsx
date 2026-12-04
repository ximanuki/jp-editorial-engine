File: components/SectionControlRail.tsx (203 lines total)
1	"use client";
2	import React, { useState } from "react";
3	
4	export interface SectionControlRailProps {
5	  preset?: "heading" | "wao" | "hakogumi" | "vertical";
6	  valuePct?: number;
7	  columnPx?: number;
8	  spreadHeightPx?: number;
9	  className?: string;
10	  style?: React.CSSProperties;
11	}
12	
13	export function SectionControlRail({
14	  preset = "heading",
15	  valuePct = 100,
16	  columnPx = 420,
17	  spreadHeightPx = 440,
18	  className = "",
19	  style,
20	}: SectionControlRailProps) {
21	  const [opt, setOpt] = useState(valuePct);
22	  const [wao, setWao] = useState(109);
23	  const [col, setCol] = useState(columnPx);
24	  const [vh, setVh] = useState(spreadHeightPx);
25	  const [activeScene, setActiveScene] = useState(0);
26	  const [spacerOn, setSpacerOn] = useState(true);
27	  const [tcyOn, setTcyOn] = useState(true);
28	
29	  if (preset === "wao") {
30	    return (
31	      <div
32	        className={`flex flex-wrap items-center justify-between gap-6 border border-hairline bg-well px-5 py-3 text-xs text-ink ${className}`}
33	        style={{ ...style }}
34	      >
35	        <div className="flex items-center gap-4">
36	          <span className="font-mono text-ink-muted">WAO CALIBRATION</span>
37	          <span className="font-sans text-ink-secondary">Shippori Mincho × Newsreader</span>
38	          <span className="inline-flex items-center gap-1.5 border border-jade bg-jade-soft px-2.5 py-0.5 font-mono text-jade">
39	            <span className="inline-block bg-jade" style={{ width: 5, height: 5 }} />
40	            <span>Auto 108.5%</span>
41	          </span>
42	        </div>
43	
44	        <div className="flex items-center gap-6 font-mono">
45	          <label className="flex items-center gap-3 text-ink-secondary">
46	            <span>欧文スケール</span>
47	            <input
48	              type="range"
49	              min={95}
50	              max={118}
51	              value={wao}
52	              onChange={(e) => setWao(Number(e.target.value))}
53	              className="cursor-pointer"
54	              style={{ width: 120, accentColor: "#36a58d" }}
55	            />
56	            <span className="text-ink">{wao}%</span>
57	          </label>
58	          <span className="text-ink-muted">Baseline +0.012em</span>
59	        </div>
60	      </div>
61	    );
62	  }
63	
64	  if (preset === "hakogumi") {
65	    const stops = [
66	      { label: "Mobile 340", px: 340 },
67	      { label: "Tablet 460", px: 460 },
68	      { label: "Desktop 620", px: 620 },
69	    ];
70	    return (
71	      <div
72	        className={`flex flex-wrap items-center justify-between gap-6 border border-hairline bg-well px-5 py-3 text-xs text-ink ${className}`}
73	        style={{ ...style }}
74	      >
75	        <div className="flex items-center gap-3">
76	          <span className="font-mono text-ink-muted">COLUMN WIDTH</span>
77	          <div className="flex items-center gap-1.5">
78	            {stops.map((s) => (
79	              <button
80	                key={s.px}
81	                type="button"
82	                onClick={() => setCol(s.px)}
83	                className={`px-2.5 py-1 border font-mono cursor-pointer transition-colors ${
84	                  Math.abs(col - s.px) < 12
85	                    ? "border-jade bg-jade-soft text-jade"
86	                    : "border-hairline bg-stage text-ink-secondary hover:text-ink"
87	                }`}
88	              >
89	                {s.label}
90	              </button>
91	            ))}
92	          </div>
93	        </div>
94	
95	        <div className="flex items-center gap-4 font-mono">
96	          <input
97	            type="range"
98	            min={300}
99	            max={680}
100	            step={4}
101	            value={col}
102	            onChange={(e) => setCol(Number(e.target.value))}
103	            className="cursor-pointer"
104	            style={{ width: 180, accentColor: "#36a58d" }}
105	          />
106	          <span className="text-ink font-medium" style={{ minWidth: 46 }}>{col}px</span>
107	        </div>
108	      </div>
109	    );
110	  }
111	
112	  if (preset === "vertical") {
113	    return (
114	      <div
115	        className={`flex flex-wrap items-center justify-between gap-6 border border-hairline bg-well px-5 py-3 text-xs text-ink ${className}`}
116	        style={{ ...style }}
117	      >
118	        <div className="flex items-center gap-4">
119	          <span className="font-mono text-ink-muted">VERTICAL SPREAD</span>
120	          <button
121	            type="button"
122	            onClick={() => setTcyOn((v) => !v)}
123	            className={`px-2.5 py-1 border font-sans cursor-pointer ${
124	              tcyOn ? "border-jade bg-jade-soft text-jade" : "border-hairline bg-stage text-ink-secondary"
125	            }`}
126	          >
127	            自動縦中横: {tcyOn ? "ON" : "OFF"}
128	          </button>
129	          <span className="text-ink-secondary">天地見当線: ON</span>
130	        </div>
131	
132	        <div className="flex items-center gap-4 font-mono">
133	          <span className="text-ink-secondary">行長</span>
134	          <input
135	            type="range"
136	            min={340}
137	            max={520}
138	            step={10}
139	            value={vh}
140	            onChange={(e) => setVh(Number(e.target.value))}
141	            className="cursor-pointer"
142	            style={{ width: 140, accentColor: "#36a58d" }}
143	          />
144	          <span className="text-ink">{vh}px</span>
145	        </div>
146	      </div>
147	    );
148	  }
149	
150	  const scenes = ["プロダクトLP", "ブランド・採用", "カンファレンス", "ライフスタイル"];
151	  return (
152	    <div
153	      className={`flex flex-wrap items-center justify-between gap-6 border border-hairline bg-well px-5 py-3 text-xs text-ink ${className}`}
154	      style={{ ...style }}
155	    >
156	      <div className="flex flex-wrap items-center gap-2">
157	        <span className="font-mono text-ink-muted mr-2">ANTHOLOGY</span>
158	        {scenes.map((label, idx) => (
159	          <button
160	            key={label}
161	            type="button"
162	            onClick={() => setActiveScene(idx)}
163	            className={`px-2.5 py-1 border font-sans cursor-pointer transition-colors ${
164	              activeScene === idx
165	                ? "border-ink bg-ink text-paper font-medium"
166	                : "border-hairline bg-stage text-ink-secondary hover:text-ink"
167	            }`}
168	          >
169	            {label}
170	          </button>
171	        ))}
172	      </div>
173	
174	      <div className="flex items-center gap-5 font-mono">
175	        <button
176	          type="button"
177	          onClick={() => setSpacerOn((v) => !v)}
178	          className={`px-2.5 py-1 border font-sans cursor-pointer ${
179	            spacerOn ? "border-jade bg-jade-soft text-jade" : "border-hairline bg-stage text-ink-secondary"
180	          }`}
181	        >
182	          込物可視化: {spacerOn ? "ON" : "OFF"}
183	        </button>
184	        <label className="flex items-center gap-2.5 text-ink-secondary">
185	          <span>光学強度</span>
186	          <input
187	            type="range"
188	            min={0}
189	            max={100}
190	            value={opt}
191	            onChange={(e) => setOpt(Number(e.target.value))}
192	            className="cursor-pointer"
193	            style={{ width: 110, accentColor: "#36a58d" }}
194	          />
195	          <span className="text-ink">{opt}%</span>
196	        </label>
197	      </div>
198	    </div>
199	  );
200	}
201	
202	export default SectionControlRail;
203	