# Shokunin Studio

The combined Studio application from 0.3.0 is distributed under GNU AGPL version 3.
See studio/src/ARTEX-LICENSE.txt. The original Shokunin files retain their MIT
notice in studio/src/Shokunin-LICENSE.txt. Font licenses are in studio/src/fonts.

studio/src/art-layout.js adapts pushMap and computeLayout from BaaRai/ARTEX,
web/src/components/exploration-graph.tsx, under AGPL-3.0. On 2026-12-19 we
converted the TypeScript layout helpers to JavaScript and parameterized spacing.
Upstream source at https://github.com/BaaRai/ARTEX/blob/main/web/src/components/exploration-graph.tsx

Download the corresponding source and licenses from Settings. To rebuild with
Python 3.11 or later run `python3 studio/build.py` and `python3 install.py --build`.

Studio 0.4.0 (2026-12-19) also ports collapseDigestGraph in studio/src/art-layout.js
and adapts task ordering and pinning in studio/src/task.js from
https://github.com/BaaRai/ARTEX/blob/main/web/src/app/(main)/function/tasks/page.tsx
The task session navigation in studio/src/sessions.js follows the segment and
worker grouping in ARTEX's function/tasks/detail/_tabs/sessions-tab.tsx.
The text-only review queue, archive, provider bridge and SVG presentation use
Studio's own implementation. No ARTEX runner or exploitation tools are bundled.
