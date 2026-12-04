File: components/SpecimenInput.tsx (40 lines total)
1	"use client";
2	import React, { useState } from "react";
3	
4	export interface SpecimenInputProps {
5	  value?: string;
6	  placeholder?: string;
7	  state?: "default" | "focused";
8	  className?: string;
9	  style?: React.CSSProperties;
10	}
11	
12	export function SpecimenInput({
13	  value = "思考を止めない、新しいワークスペース。",
14	  placeholder = "任意の見出しを入力して光学補正を検証",
15	  state = "default",
16	  className = "",
17	  style,
18	}: SpecimenInputProps) {
19	  const [text, setText] = useState(value);
20	  return (
21	    <div
22	      className={`flex items-center gap-3 border-b pb-2.5 ${
23	        state === "focused" ? "border-jade" : "border-hairline-strong"
24	      } ${className}`}
25	      style={{ ...style }}
26	    >
27	      <span className="font-mono text-xs text-ink-muted shrink-0">INPUT</span>
28	      <input
29	        type="text"
30	        value={text}
31	        placeholder={placeholder}
32	        onChange={(e) => setText(e.target.value)}
33	        className="w-full bg-transparent font-sans text-sm text-ink outline-none"
34	      />
35	    </div>
36	  );
37	}
38	
39	export default SpecimenInput;
40	