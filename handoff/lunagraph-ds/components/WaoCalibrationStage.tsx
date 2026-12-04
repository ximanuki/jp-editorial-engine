File: components/WaoCalibrationStage.tsx (85 lines total)
1	"use client";
2	import React from "react";
3	
4	export interface WaoCalibrationStageProps {
5	  jpPrefix?: string;
6	  latinPhrase?: string;
7	  jpSuffix?: string;
8	  scalePct?: number;
9	  baselineShiftEm?: number;
10	  showCalipers?: boolean;
11	  className?: string;
12	  style?: React.CSSProperties;
13	}
14	
15	export function WaoCalibrationStage({
16	  jpPrefix = "生成AI時代の",
17	  latinPhrase = "Editorial Design",
18	  jpSuffix = "と品質基準",
19	  scalePct = 109,
20	  baselineShiftEm = 0.012,
21	  showCalipers = true,
22	  className = "",
23	  style,
24	}: WaoCalibrationStageProps) {
25	  const scale = (scalePct / 100).toFixed(3);
26	
27	  return (
28	    <div className={`grid grid-cols-1 border border-hairline bg-stage ${className}`} style={{ ...style }}>
29	      {/* Before: Uncalibrated */}
30	      <div className="flex flex-col gap-5 border-b border-hairline bg-paper-subtle px-10 py-8">
31	        <div className="flex items-center justify-between font-mono text-xs text-ink-muted">
32	          <span>BEFORE · 未較正（ブラウザ既定 100% / 0.000em）</span>
33	          <span className="text-fault">欧文が小さくベースラインが沈む</span>
34	        </div>
35	        <div className="relative py-4">
36	          {showCalipers ? (
37	            <>
38	              <div className="pointer-events-none absolute inset-x-0 border-t border-dashed border-hairline-strong" style={{ top: 20 }} />
39	              <div className="pointer-events-none absolute inset-x-0 border-b border-dashed border-hairline-strong" style={{ bottom: 20 }} />
40	            </>
41	          ) : null}
42	          <p className="m-0 font-serif font-semibold text-ink-secondary whitespace-nowrap" style={{ fontSize: 46, lineHeight: 1.3 }}>
43	            <span>{jpPrefix}</span>
44	            <span>{latinPhrase}</span>
45	            <span>{jpSuffix}</span>
46	          </p>
47	        </div>
48	      </div>
49	
50	      {/* After: Auto-Calibrated */}
51	      <div className="flex flex-col gap-5 bg-stage px-10 py-8">
52	        <div className="flex items-center justify-between font-mono text-xs">
53	          <span className="text-ink">AFTER · 自動和欧較正（Newsreader {scalePct}% / +{baselineShiftEm.toFixed(3)}em）</span>
54	          <span className="text-jade">視覚重心・キャップハイト一致</span>
55	        </div>
56	        <div className="relative py-4">
57	          {showCalipers ? (
58	            <>
59	              <div className="pointer-events-none absolute inset-x-0 border-t border-jade" style={{ top: 20, opacity: 0.45 }} />
60	              <div className="pointer-events-none absolute inset-x-0 border-b border-jade" style={{ bottom: 20, opacity: 0.45 }} />
61	            </>
62	          ) : null}
63	          <p className="m-0 font-serif font-semibold text-ink whitespace-nowrap" style={{ fontSize: 46, lineHeight: 1.3 }}>
64	            <span>{jpPrefix}</span>
65	            <span
66	              className="inline-block"
67	              style={{
68	                fontSize: `${scale}em`,
69	                verticalAlign: `${baselineShiftEm}em`,
70	                marginInline: "0.09em",
71	                fontKerning: "normal",
72	              }}
73	            >
74	              {latinPhrase}
75	            </span>
76	            <span>{jpSuffix}</span>
77	          </p>
78	        </div>
79	      </div>
80	    </div>
81	  );
82	}
83	
84	export default WaoCalibrationStage;
85	