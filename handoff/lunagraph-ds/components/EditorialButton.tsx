File: components/EditorialButton.tsx (59 lines total)
1	"use client";
2	import React, { useState } from "react";
3	
4	export interface EditorialButtonProps {
5	  variant?: "primary" | "secondary" | "jade";
6	  size?: "sm" | "md" | "lg";
7	  label?: string;
8	  copyText?: string;
9	  children?: React.ReactNode;
10	  className?: string;
11	  style?: React.CSSProperties;
12	}
13	
14	const VARIANT_CLASSES: Record<NonNullable<EditorialButtonProps["variant"]>, string> = {
15	  primary: "bg-ink text-paper border border-ink",
16	  secondary: "bg-transparent text-ink border border-hairline-strong",
17	  jade: "bg-jade-soft text-jade border border-jade",
18	};
19	
20	const SIZE_CLASSES: Record<NonNullable<EditorialButtonProps["size"]>, string> = {
21	  sm: "px-3.5 py-1.5 text-xs",
22	  md: "px-5 py-2.5 text-xs",
23	  lg: "px-7 py-3 text-sm",
24	};
25	
26	export function EditorialButton({
27	  variant = "primary",
28	  size = "md",
29	  label = "npx skills add ximanuki/jp-editorial-engine",
30	  copyText = "",
31	  children,
32	  className = "",
33	  style,
34	}: EditorialButtonProps) {
35	  const [copied, setCopied] = useState(false);
36	
37	  const handleClick = async () => {
38	    if (!copyText) return;
39	    try {
40	      await navigator.clipboard.writeText(copyText);
41	      setCopied(true);
42	      setTimeout(() => setCopied(false), 1600);
43	    } catch {}
44	  };
45	
46	  return (
47	    <button
48	      type="button"
49	      onClick={handleClick}
50	      className={`inline-flex items-center justify-center gap-2 rounded-none font-mono font-medium cursor-pointer transition-opacity hover:opacity-85 ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
51	      style={{ ...style }}
52	    >
53	      {copied ? "Copied" : children ?? label}
54	    </button>
55	  );
56	}
57	
58	export default EditorialButton;
59	