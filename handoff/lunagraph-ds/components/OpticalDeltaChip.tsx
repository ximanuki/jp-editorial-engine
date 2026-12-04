File: components/OpticalDeltaChip.tsx (37 lines total)
1	import React from "react";
2	
3	export interface OpticalDeltaChipProps {
4	  polarity?: "open" | "tight" | "locked";
5	  glyph?: string;
6	  delta?: string;
7	  className?: string;
8	  style?: React.CSSProperties;
9	}
10	
11	export function OpticalDeltaChip({
12	  polarity = "open",
13	  glyph = "、",
14	  delta = "-0.052em",
15	  className = "",
16	  style,
17	}: OpticalDeltaChipProps) {
18	  const toneClass =
19	    polarity === "open"
20	      ? "border-jade text-jade bg-jade-soft"
21	      : polarity === "tight"
22	      ? "border-hairline-strong text-ink bg-well"
23	      : "border-hairline text-ink-muted bg-paper-subtle";
24	
25	  return (
26	    <div
27	      className={`inline-flex items-center gap-2 rounded-none border px-2.5 py-1 font-mono text-xs ${toneClass} ${className}`}
28	      style={{ ...style }}
29	    >
30	      <span className="font-sans text-ink">{glyph}</span>
31	      <span>{delta}</span>
32	    </div>
33	  );
34	}
35	
36	export default OpticalDeltaChip;
37	