"use client";
/**
 * client.mjs — Next.js App Router / React Client Hydrator (v3.0)
 *
 * Mount `<EditorialClientHydrator />` (alias: `<EditorialOpticalHydrator />`) once in `app/layout.tsx`
 * while keeping `<EditorialHeading>` and `<EditorialText>` as 0-JS Server Components:
 *   1. Runs universal Wao-konshoku font-pair calibration (`autoCalibrateWao`) if requested.
 *   2. Upgrades CJK `[data-ed-u]` heading spans using DOM-attached `<canvas>` HT Letterspacer polygons
 *      while keeping Latin words (`Official`, `Typography`) unbroken with native GPOS `kern` + `liga`.
 *   3. Watches SPA route transitions and dynamically inserted DOM (`observeMutations`, default `true`)
 *      so newly mounted `.ed-optical` headings and `.ed-prose` paragraphs hydrate automatically.
 *   4. Attaches a `ResizeObserver` (`observeProseHakogumi`) for crowding-safe mobile/PC/vertical Hakogumi.
 */
import { useEffect } from "react";
import { hydrateOpticalElements, fitProseParagraphs, observeProseHakogumi } from "./optical-kerning.mjs";
import { autoCalibrateWao } from "./wao-calibrate.mjs";

export { hydrateOpticalElements, fitProseParagraphs, observeProseHakogumi, autoCalibrateWao };

function nodeNeedsEditorialWork(node, fitProse) {
  if (!node || node.nodeType !== 1) return false;
  const el = /** @type {Element} */ (node);
  if (el.matches?.(".ed-optical:not([data-ed-hydrated])")) return true;
  if (el.querySelector?.(".ed-optical:not([data-ed-hydrated])")) return true;
  if (fitProse) {
    if (el.matches?.(".ed-prose, .ed-container")) return true;
    if (el.querySelector?.(".ed-prose, .ed-container p")) return true;
  }
  return false;
}

export function useEditorialClient({
  root,
  jpFont,
  latinFont,
  fontWeight = 400,
  fontSizePx,
  fitProse = true,
  observeMutations = true,
  allowReflow,
  hakogumiOptions,
} = {}) {
  const hakogumiKey = hakogumiOptions ? JSON.stringify(hakogumiOptions) : "";
  useEffect(() => {
    // `allowReflow` speaks for headings and body text alike; `hakogumiOptions.allowReflow` goes before it for body text
    const hakogumiOpts =
      allowReflow === undefined ? (hakogumiOptions ?? undefined) : { ...hakogumiOptions, allowReflow: hakogumiOptions?.allowReflow ?? allowReflow };
    let cancelled = false;
    let unobserveResize = null;
    let mutationObserver = null;
    let scheduledId = null;
    let running = false;
    let pendingAgain = false;
    const targetRoot = root ?? (typeof document !== "undefined" ? document : null);

    const scheduleRefresh = () => {
      if (cancelled || scheduledId !== null) return;
      const run = async () => {
        scheduledId = null;
        if (cancelled || !targetRoot) return;
        if (running) {
          pendingAgain = true;
          return;
        }
        running = true;
        try {
          await hydrateOpticalElements(targetRoot, { allowReflow });
          if (!cancelled && fitProse) {
            fitProseParagraphs(targetRoot, hakogumiOpts);
          }
        } finally {
          running = false;
          if (pendingAgain && !cancelled) {
            pendingAgain = false;
            scheduleRefresh();
          }
        }
      };
      if (typeof requestAnimationFrame === "function") {
        scheduledId = requestAnimationFrame(() => {
          void run();
        });
      } else {
        scheduledId = setTimeout(() => {
          void run();
        }, 16);
      }
    };

    (async () => {
      if (jpFont || latinFont) {
        await autoCalibrateWao({ jpFont, latinFont, fontWeight, fontSizePx });
      }
      if (cancelled || !targetRoot) return;
      await hydrateOpticalElements(targetRoot, { allowReflow });
      if (cancelled) return;
      if (fitProse) {
        unobserveResize = observeProseHakogumi(targetRoot, hakogumiOpts);
      }
      if (observeMutations && typeof MutationObserver === "function") {
        const obsTarget = targetRoot === document ? document.body || document.documentElement : targetRoot;
        if (obsTarget) {
          mutationObserver = new MutationObserver((mutations) => {
            for (const m of mutations) {
              if (m.type !== "childList" || !m.addedNodes.length) continue;
              for (const n of m.addedNodes) {
                if (nodeNeedsEditorialWork(n, fitProse)) {
                  scheduleRefresh();
                  return;
                }
              }
            }
          });
          mutationObserver.observe(obsTarget, { childList: true, subtree: true });
        }
      }
    })();

    return () => {
      cancelled = true;
      if (scheduledId !== null) {
        if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(scheduledId);
        else clearTimeout(scheduledId);
      }
      if (mutationObserver) mutationObserver.disconnect();
      if (unobserveResize) unobserveResize();
    };
  }, [root, jpFont, latinFont, fontWeight, fontSizePx, fitProse, observeMutations, allowReflow, hakogumiKey]);
}

export function EditorialOpticalHydrator(props = {}) {
  useEditorialClient(props);
  return null;
}

export const EditorialClientHydrator = EditorialOpticalHydrator;
