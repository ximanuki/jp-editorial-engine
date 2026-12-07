#!/usr/bin/env node
/**
 * demo/build.mjs — Zero-dependency static site builder for the jp-editorial-engine Live Demo.
 * Copies the engine ESM modules (including `web/core/`), stylesheet, OGP card, and demo page into `demo/dist/`.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.dirname(__dirname);
const DIST_DIR = path.join(__dirname, "dist");

fs.rmSync(DIST_DIR, { recursive: true, force: true });
fs.mkdirSync(path.join(DIST_DIR, "web", "core"), { recursive: true });
fs.mkdirSync(path.join(DIST_DIR, "assets"), { recursive: true });

for (const file of ["editorial.mjs", "optical-kerning.mjs", "wao-calibrate.mjs"]) {
  fs.copyFileSync(path.join(REPO_ROOT, "web", file), path.join(DIST_DIR, "web", file));
}

const coreDir = path.join(REPO_ROOT, "web", "core");
if (fs.existsSync(coreDir)) {
  for (const entry of fs.readdirSync(coreDir)) {
    if (entry.endsWith(".mjs")) {
      fs.copyFileSync(path.join(coreDir, entry), path.join(DIST_DIR, "web", "core", entry));
    }
  }
}

fs.copyFileSync(
  path.join(REPO_ROOT, "assets", "editorial-web.css"),
  path.join(DIST_DIR, "assets", "editorial-web.css")
);

fs.copyFileSync(
  path.join(REPO_ROOT, "assets", "og-image.png"),
  path.join(DIST_DIR, "assets", "og-image.png")
);

fs.copyFileSync(path.join(__dirname, "index.html"), path.join(DIST_DIR, "index.html"));

console.log(`Built live demo into ${DIST_DIR}`);
