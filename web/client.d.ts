import type { WaoHarmonyResult } from "./wao-calibrate.js";
import type { HakogumiFitOptions } from "./optical-kerning.js";

export type { HakogumiFitOptions };

export declare function hydrateOpticalElements(root?: ParentNode | null, opts?: { allowReflow?: boolean }): Promise<number>;
export declare function fitProseParagraphs(root?: ParentNode | null, options?: HakogumiFitOptions): number;
export declare function observeProseHakogumi(root?: ParentNode | null, options?: HakogumiFitOptions): () => void;
export declare function autoCalibrateWao(options?: {
  target?: HTMLElement;
  jpFont?: string;
  latinFont?: string;
  fontWeight?: number;
  fontSizePx?: number;
}): Promise<WaoHarmonyResult | null>;

export interface EditorialClientOptions {
  root?: ParentNode | null;
  jpFont?: string;
  latinFont?: string;
  fontWeight?: number;
  /** Rendered px size used to match variable-font `opsz` during WAO calibration. */
  fontSizePx?: number;
  /** Enable responsive Hakogumi micro-fitting (`ResizeObserver`, default: `true`). */
  fitProse?: boolean;
  /** Watch SPA route transitions and dynamically added `.ed-optical` / `.ed-prose` nodes (default: `true`). */
  observeMutations?: boolean;
  /** Optional Hakogumi fitter options forwarded to `fitProseParagraphs` and `observeProseHakogumi`. */
  hakogumiOptions?: HakogumiFitOptions;
}

export declare function useEditorialClient(options?: EditorialClientOptions): void;
export declare function EditorialOpticalHydrator(props?: EditorialClientOptions): null;
export declare const EditorialClientHydrator: typeof EditorialOpticalHydrator;
