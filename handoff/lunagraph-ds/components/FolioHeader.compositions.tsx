File: components/FolioHeader.compositions.tsx (15 lines total)
1	import { FolioHeader } from "@/components/FolioHeader";
2	
3	export const FolioHeaderDefault = (
4	  <FolioHeader
5	    scene="SCENE 01"
6	    title="見出しの2D光学カーニング"
7	    description="文字ごとの白い面積を実ピクセルから計測し、かな・促音・長音のムラを均します。"
8	    layout="split"
9	  />
10	);
11	
12	export const FolioHeaderMinimal = (
13	  <FolioHeader scene="SCENE 04" title="縦組みの天地揃えと縦中横" layout="minimal" typeface="serif" />
14	);
15	