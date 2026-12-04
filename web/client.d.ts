import type { WaoHarmonyResult } from "./wao-calibrate.js";

export declare function hydrateOpticalElements(root?: ParentNode | null): Promise<number>;
export declare function fitProseParagraphs(root?: ParentNode | null): number;
export declare function observeProseHakogumi(root?: ParentNode | null): () => void;
export declare function autoCalibrateWao(options?: {
  target?: HTMLElement;
  jpFont?: string;
  latinFont?: string;
  fontWeight?: number;
}): Promise<WaoHarmonyResult | null>;

export interface EditorialClientOptions {
  root?: ParentNode | null;
  jpFont?: string;
  latinFont?: string;
  fontWeight?: number;
  fitProse?: boolean;
}

export declare function useEditorialClient(options?: EditorialClientOptions): void;
export declare function EditorialOpticalHydrator(props?: EditorialClientOptions): null;
export declare const EditorialClientHydrator: typeof EditorialOpticalHydrator;
