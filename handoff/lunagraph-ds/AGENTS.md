File: AGENTS.md (19 lines total)
1	# jp-editorial-engine Design System Rules (Darkroom & Silver Gelatin)
2	
3	## Achromatic 10-step grey scale + <= 2% Mineral Jade
4	Build spatial depth exclusively through the 10-step achromatic tonal ladder (`--tone-950` through `--tone-050`) and semantic surface tokens (`bg-paper`, `bg-paper-subtle`, `bg-stage`, `bg-well`). Reserve `jade` (`#36a58d` dark / `#1b6b5a` light) strictly for optical registration lines, spacer slices, and active indicators. Never use full-bleed colored hero banners.
5	
6	## Two-pillar typography + strict mono
7	- `font-serif` (`"Newsreader", "Shippori Mincho", serif`): cinematic title cards, Wao calibration specimens, and long-form vertical spreads.
8	- `font-sans` (`"LINE Seed JP", sans-serif`): practical product LP headlines, UI controls, and multi-paragraph Hakogumi prose.
9	- `font-mono` (`"JetBrains Mono", monospace`): strictly for scene slates (`SCENE 01`), numeric units (`em`, `ms`, `px`), and CLI commands.
10	
11	## Colocated SectionControlRail per section
12	Never place detached sliders in the opening hero. Every interactive control belongs in a quiet single-line `SectionControlRail` attached directly to the specimen it mutates.
13	
14	## Practical multi-genre anthology & substantial prose volume
15	Avoid self-referential typography clichés or tiny 2-sentence blurbs. Use realistic product LP, tech-article, and web-magazine copy: 380–420 chars (2 paragraphs) for Hakogumi and 450–500 chars (3 paragraphs, 15+ columns) for Vertical spreads.
16	
17	## Self-contained components & merged root props
18	Every component under `components/*.tsx` must import only `react` or sibling `./<Component>`, merge `className` and `style` on its root, and pair with a static `*.compositions.tsx` sidecar.
19	