File: components/EditorialButton.compositions.tsx (13 lines total)
1	import { EditorialButton } from "@/components/EditorialButton";
2	
3	export const EditorialButtonDefault = (
4	  <EditorialButton
5	    variant="primary"
6	    size="md"
7	    label="npx skills add ximanuki/jp-editorial-engine"
8	    copyText="npx skills add ximanuki/jp-editorial-engine"
9	  />
10	);
11	export const EditorialButtonSecondary = <EditorialButton variant="secondary" size="md" label="GitHub Repository" />;
12	export const EditorialButtonJade = <EditorialButton variant="jade" size="md" label="Replay Optical Settle" />;
13	