File: components/ModularNavHeader.tsx (90 lines total)
1	"use client";
2	import React, { useState } from "react";
3	
4	export interface ModularNavHeaderProps {
5	  activeScene?: "heading" | "wao" | "hakogumi" | "vertical";
6	  polarity?: "darkroom" | "paper";
7	  compact?: boolean;
8	  className?: string;
9	  style?: React.CSSProperties;
10	}
11	
12	const SCENES: Array<{ key: NonNullable<ModularNavHeaderProps["activeScene"]>; num: string; label: string }> = [
13	  { key: "heading", num: "01", label: "見出し光学" },
14	  { key: "wao", num: "02", label: "和欧較正" },
15	  { key: "hakogumi", num: "03", label: "箱組み" },
16	  { key: "vertical", num: "04", label: "縦組み" },
17	];
18	
19	export function ModularNavHeader({
20	  activeScene = "heading",
21	  polarity = "darkroom",
22	  compact = false,
23	  className = "",
24	  style,
25	}: ModularNavHeaderProps) {
26	  const [scene, setScene] = useState(activeScene);
27	
28	  if (compact) {
29	    return (
30	      <header
31	        className={`flex items-stretch justify-between border-b border-hairline bg-paper text-ink ${className}`}
32	        style={{ height: 48, ...style }}
33	      >
34	        <div className="flex items-center gap-2.5 px-4 font-sans text-xs font-bold tracking-tight">
35	          <span className="inline-block bg-jade" style={{ width: 6, height: 6 }} />
36	          <span>jp-editorial-engine</span>
37	        </div>
38	        <div className="flex items-center gap-3 px-4 border-l border-hairline font-mono text-xs text-ink-secondary">
39	          <span>HTLS 2D</span>
40	        </div>
41	      </header>
42	    );
43	  }
44	
45	  return (
46	    <header
47	      className={`grid border-b border-hairline bg-paper text-ink ${className}`}
48	      style={{ gridTemplateColumns: "2fr 1fr 1fr 1fr 1fr 1.5fr", height: 60, ...style }}
49	    >
50	      <div className="flex items-center gap-3 px-7 border-r border-hairline">
51	        <span className="inline-block bg-jade" style={{ width: 6, height: 6 }} />
52	        <span className="font-sans text-sm font-bold tracking-tight text-ink">
53	          jp-editorial-engine
54	        </span>
55	        <span className="font-mono text-xs text-ink-muted">v3.0</span>
56	      </div>
57	
58	      {SCENES.map((s) => {
59	        const isActive = scene === s.key;
60	        return (
61	          <button
62	            key={s.key}
63	            type="button"
64	            onClick={() => setScene(s.key)}
65	            className={`relative flex items-center justify-center gap-2 border-r border-hairline cursor-pointer transition-colors ${
66	              isActive ? "bg-stage text-ink" : "bg-transparent text-ink-secondary hover:bg-paper-subtle hover:text-ink"
67	            }`}
68	          >
69	            {isActive ? (
70	              <span className="pointer-events-none absolute inset-x-0 top-0 bg-jade" style={{ height: 2 }} />
71	            ) : null}
72	            <span className="font-mono text-xs text-ink-muted">{s.num}</span>
73	            <span className="font-sans text-xs font-medium">{s.label}</span>
74	          </button>
75	        );
76	      })}
77	
78	      <div className="flex items-center justify-between gap-3 px-6 font-mono text-xs text-ink-secondary whitespace-nowrap">
79	        <span>{polarity === "paper" ? "Silver Paper" : "Darkroom"}</span>
80	        <span className="inline-flex items-center gap-2 text-ink">
81	          <span className="inline-block bg-jade" style={{ width: 5, height: 5 }} />
82	          <span>HTLS 2D</span>
83	        </span>
84	      </div>
85	    </header>
86	  );
87	}
88	
89	export default ModularNavHeader;
90	