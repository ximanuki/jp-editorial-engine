File: components/OpticalLoupeStage.compositions.tsx (38 lines total)
1	import { OpticalLoupeStage } from "@/components/OpticalLoupeStage";
2	
3	export const OpticalLoupeStageLineSeed = (
4	  <OpticalLoupeStage
5	    sceneLabel="PRODUCT LP"
6	    titleLabel="LINE Seed JP Bold · 2D Optical Kerning"
7	    specimen="思考を止めない、新しいワークスペース。"
8	    fontSizePx={52}
9	    fontPair="gothic"
10	    showSpacerBlocks={true}
11	    showGhost={true}
12	  />
13	);
14	
15	export const OpticalLoupeStageLifestyle = (
16	  <OpticalLoupeStage
17	    sceneLabel="LIFESTYLE & EC"
18	    titleLabel="LINE Seed JP Bold · Small Kana & Punctuation"
19	    specimen="毎日の食卓に、ちょうどいい器と道具。"
20	    fontSizePx={52}
21	    fontPair="gothic"
22	    showSpacerBlocks={true}
23	    showGhost={false}
24	  />
25	);
26	
27	export const OpticalLoupeStageSerif = (
28	  <OpticalLoupeStage
29	    sceneLabel="BRAND STATEMENT"
30	    titleLabel="Shippori Mincho × Newsreader"
31	    specimen="10年後のスタンダードを、東京からつくる。"
32	    fontSizePx={52}
33	    fontPair="mincho"
34	    showSpacerBlocks={true}
35	    showGhost={true}
36	  />
37	);
38	