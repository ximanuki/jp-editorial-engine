"use client";
/**
 * client.mjs — Next.js App Router / React Client Hydrator (v3.0)
 *
 * Mount `<EditorialOpticalHydrator />` once in `app/layout.tsx` while keeping `<EditorialHeading>`
 * and `<EditorialText>` as 0-JS Server Components:
 *   1. Runs universal Wao-konshoku font-pair calibration (`autoCalibrateWao`) if requested.
 *   2. Upgrades CJK `[data-ed-u]` heading spans using DOM-attached `<canvas>` HT Letterspacer polygons
 *      while keeping Latin words (`Official`, `Typography`) unbroken with native GPOS `kern` + `liga`.
 *   3. Attaches a `ResizeObserver` (`observeProseHakogumi`) for crowding-safe mobile/PC Hakogumi micro-fitting.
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
