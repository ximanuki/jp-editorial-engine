File: components/OpticalDeltaChip.compositions.tsx (6 lines total)
1	import { OpticalDeltaChip } from "@/components/OpticalDeltaChip";
2	
3	export const OpticalDeltaChipDefault = <OpticalDeltaChip polarity="open" glyph="の" delta="+0.044em" />;
4	export const OpticalDeltaChipTight = <OpticalDeltaChip polarity="tight" glyph="っ" delta="-0.052em" />;
5	export const OpticalDeltaChipLocked = <OpticalDeltaChip polarity="locked" glyph="GPOS" delta="0.000em" />;
6	