"use client";
/**
 * client.mjs — Next.js App Router / React Client Pixel-Physics Hydrator
 *
 * Drop `<EditorialOpticalHydrator />` once inside `app/layout.tsx` (while keeping `<EditorialHeading>`
 * and `<EditorialText>` as 0-JS Server Components!). After `document.fonts.ready`, it calibrates
 * Wao-konshoku metrics and upgrades all `.ed-optical` headings using real `<canvas>` 2D pixel contours.
 */
import { useEffect } from "react";
import { hydrateOpticalElements, fitProseParagraphs, observeProseHakogumi } from "./optical-kerning.mjs";
import { autoCalibrateWao } from "./wao-calibrate.mjs";

export { hydrateOpticalElements, fitProseParagraphs, observeProseHakogumi, autoCalibrateWao };

export function EditorialOpticalHydrator({ jpFont, latinFont, fontWeight = 400, fitProse = true } = {}) {
  useEffect(() => {
    let cancelled = false;
    let unobserve = null;
    (async () => {
      if (jpFont || latinFont) {
        await autoCalibrateWao({ jpFont, latinFont, fontWeight });
      }
      if (!cancelled) {
        await hydrateOpticalElements(document);
        if (fitProse) {
          unobserve = observeProseHakogumi(document);
        }
      }
    })();
    return () => {
      cancelled = true;
      if (unobserve) unobserve();
    };
  }, [jpFont, latinFont, fontWeight, fitProse]);

  return null;
}
