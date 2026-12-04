File: components/WaoCalibrationStage.compositions.tsx (24 lines total)
1	import { WaoCalibrationStage } from "@/components/WaoCalibrationStage";
2	
3	export const WaoCalibrationStageDefault = (
4	  <WaoCalibrationStage
5	    jpPrefix="生成AI時代の"
6	    latinPhrase="Editorial Design"
7	    jpSuffix="と品質基準"
8	    scalePct={109}
9	    baselineShiftEm={0.012}
10	    showCalipers={true}
11	  />
12	);
13	
14	export const WaoCalibrationStageProduct = (
15	  <WaoCalibrationStage
16	    jpPrefix="次世代の"
17	    latinPhrase="Design System"
18	    jpSuffix="を標準化する"
19	    scalePct={109}
20	    baselineShiftEm={0.012}
21	    showCalipers={true}
22	  />
23	);
24	