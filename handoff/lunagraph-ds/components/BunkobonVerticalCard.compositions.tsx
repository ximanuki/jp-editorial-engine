File: components/BunkobonVerticalCard.compositions.tsx (13 lines total)
1	import { BunkobonVerticalCard } from "@/components/BunkobonVerticalCard";
2	
3	export const BunkobonVerticalCardDefault = (
4	  <BunkobonVerticalCard mode="engine-tcy" spreadHeightPx={440} showRegistrationLines={true} />
5	);
6	
7	export const BunkobonVerticalCardComparison = (
8	  <div className="grid grid-cols-2 gap-6">
9	    <BunkobonVerticalCard mode="raw-toppled" spreadHeightPx={440} showRegistrationLines={true} />
10	    <BunkobonVerticalCard mode="engine-tcy" spreadHeightPx={440} showRegistrationLines={true} />
11	  </div>
12	);
13	