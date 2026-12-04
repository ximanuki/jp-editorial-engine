File: components/TelemetryMetric.tsx (29 lines total)
1	import React from "react";
2	
3	export interface TelemetryMetricProps {
4	  tone?: "default" | "jade" | "quiet";
5	  label?: string;
6	  value?: string;
7	  className?: string;
8	  style?: React.CSSProperties;
9	}
10	
11	export function TelemetryMetric({
12	  tone = "default",
13	  label = "HTLS 2D",
14	  value = "1.4 ms",
15	  className = "",
16	  style,
17	}: TelemetryMetricProps) {
18	  const valueColor =
19	    tone === "jade" ? "text-jade" : tone === "quiet" ? "text-ink-secondary" : "text-ink";
20	  return (
21	    <div className={`inline-flex items-baseline gap-2 text-xs ${className}`} style={{ ...style }}>
22	      <span className="font-sans text-ink-muted">{label}</span>
23	      <span className={`font-mono font-medium ${valueColor}`}>{value}</span>
24	    </div>
25	  );
26	}
27	
28	export default TelemetryMetric;
29	