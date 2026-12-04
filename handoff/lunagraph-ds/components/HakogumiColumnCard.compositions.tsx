File: components/HakogumiColumnCard.compositions.tsx (12 lines total)
1	import { HakogumiColumnCard } from "@/components/HakogumiColumnCard";
2	
3	export const HakogumiColumnCardDefault = <HakogumiColumnCard mode="engine" columnWidthPx={420} />;
4	
5	export const HakogumiColumnCardThreeWay = (
6	  <div className="flex gap-6">
7	    <HakogumiColumnCard mode="raw-fracture" columnWidthPx={380} />
8	    <HakogumiColumnCard mode="bunsetsu-stretch" columnWidthPx={380} />
9	    <HakogumiColumnCard mode="engine" columnWidthPx={380} />
10	  </div>
11	);
12	