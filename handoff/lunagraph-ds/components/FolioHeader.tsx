File: components/FolioHeader.tsx (72 lines total)
1	import React from "react";
2	
3	export interface FolioHeaderProps {
4	  scene?: string;
5	  title?: string;
6	  description?: string;
7	  typeface?: "serif" | "sans";
8	  layout?: "split" | "stacked" | "minimal";
9	  className?: string;
10	  style?: React.CSSProperties;
11	}
12	
13	export function FolioHeader({
14	  scene = "SCENE 01",
15	  title = "見出しの2D光学カーニング",
16	  description = "文字ごとの白い面積を実ピクセルから計測し、かな・促音・長音のムラを均します。",
17	  typeface = "serif",
18	  layout = "split",
19	  className = "",
20	  style,
21	}: FolioHeaderProps) {
22	  const headingFont = typeface === "sans" ? "font-sans font-bold" : "font-serif font-semibold";
23	
24	  if (layout === "minimal") {
25	    return (
26	      <div className={`flex flex-col gap-3 ${className}`} style={{ ...style }}>
27	        <div className="flex items-center gap-3 font-mono text-xs tracking-widest text-ink-muted">
28	          <span className="inline-block bg-jade" style={{ width: 16, height: 1 }} />
29	          <span>{scene}</span>
30	        </div>
31	        <h2 className={`m-0 text-3xl text-ink leading-tight ${headingFont}`}>{title}</h2>
32	      </div>
33	    );
34	  }
35	
36	  if (layout === "stacked") {
37	    return (
38	      <div className={`flex flex-col gap-3 ${className}`} style={{ ...style }}>
39	        <div className="flex items-center gap-3 font-mono text-xs tracking-widest text-ink-muted">
40	          <span className="inline-block bg-jade" style={{ width: 16, height: 1 }} />
41	          <span>{scene}</span>
42	        </div>
43	        <h2 className={`m-0 text-3xl text-ink leading-tight ${headingFont}`}>{title}</h2>
44	        {description ? (
45	          <p className="m-0 font-sans text-sm text-ink-secondary leading-relaxed" style={{ maxWidth: 620 }}>
46	            {description}
47	          </p>
48	        ) : null}
49	      </div>
50	    );
51	  }
52	
53	  return (
54	    <div className={`flex items-end justify-between gap-12 ${className}`} style={{ ...style }}>
55	      <div className="flex flex-col gap-3">
56	        <div className="flex items-center gap-3 font-mono text-xs tracking-widest text-ink-muted">
57	          <span className="inline-block bg-jade" style={{ width: 16, height: 1 }} />
58	          <span>{scene}</span>
59	        </div>
60	        <h2 className={`m-0 text-3xl text-ink leading-tight ${headingFont}`}>{title}</h2>
61	      </div>
62	      {description ? (
63	        <p className="m-0 font-sans text-sm text-ink-secondary leading-relaxed" style={{ maxWidth: 480 }}>
64	          {description}
65	        </p>
66	      ) : null}
67	    </div>
68	  );
69	}
70	
71	export default FolioHeader;
72	