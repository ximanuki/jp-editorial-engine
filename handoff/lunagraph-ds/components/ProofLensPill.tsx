File: components/ProofLensPill.tsx (45 lines total)
1	"use client";
2	import React from "react";
3	
4	export interface ProofLensPillProps {
5	  variant?: "idle" | "active" | "jade";
6	  size?: "sm" | "md";
7	  dot?: boolean;
8	  label?: string;
9	  className?: string;
10	  style?: React.CSSProperties;
11	}
12	
13	const VARIANT_CLASSES: Record<NonNullable<ProofLensPillProps["variant"]>, string> = {
14	  idle: "bg-transparent text-ink-secondary border border-hairline",
15	  active: "bg-ink text-paper border border-ink",
16	  jade: "bg-jade-soft text-jade border border-jade",
17	};
18	
19	const SIZE_CLASSES: Record<NonNullable<ProofLensPillProps["size"]>, string> = {
20	  sm: "px-3 py-1 text-xs",
21	  md: "px-4 py-1.5 text-xs",
22	};
23	
24	export function ProofLensPill({
25	  variant = "idle",
26	  size = "md",
27	  dot = false,
28	  label = "込物スライス可視化",
29	  className = "",
30	  style,
31	}: ProofLensPillProps) {
32	  return (
33	    <button
34	      type="button"
35	      className={`inline-flex items-center gap-2 rounded-none font-sans whitespace-nowrap ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
36	      style={{ ...style }}
37	    >
38	      {dot ? <span className="inline-block bg-jade" style={{ width: 5, height: 5 }} /> : null}
39	      <span>{label}</span>
40	    </button>
41	  );
42	}
43	
44	export default ProofLensPill;
45	