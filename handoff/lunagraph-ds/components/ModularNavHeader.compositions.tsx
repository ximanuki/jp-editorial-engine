File: components/ModularNavHeader.compositions.tsx (6 lines total)
1	import { ModularNavHeader } from "@/components/ModularNavHeader";
2	
3	export const ModularNavHeaderDefault = <ModularNavHeader activeScene="heading" polarity="darkroom" />;
4	export const ModularNavHeaderPaper = <ModularNavHeader activeScene="hakogumi" polarity="paper" />;
5	export const ModularNavHeaderCompact = <ModularNavHeader activeScene="heading" compact={true} />;
6	