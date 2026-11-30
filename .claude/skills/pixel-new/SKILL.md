---
name: pixel-new
description: Start a new pixel-art piece with Squarel — asks for purpose and subject, creates the canvas and offers AI drafts or a blank canvas. Use when the user says "/pixel-new" or asks to start a new sprite/avatar/print/bead design.
---

Follow the `pixel-art` skill.

If a project is active (server instructions, or `project_info`), read its brief and defaults first. Purpose, size and palette usually come from there: `art_create` fills them in when you leave them out, so only ask for what neither the brief, the defaults nor the user's words settle (often just the subject).

1. Work out from the user's words and the project's defaults; pick sensible values for what they left open and say them in one line (ask only when the subject itself is unknown):
   - **purpose**: game, print, digital or craft;
   - **subject**;
   - **size**: from the purpose table;
   - **palette**: preset, colors, or auto.
2. `art_create` with a short readable name.
3. If they described a subject:
   1. `generate_image` with `variants: 4` and `quality: "free"`.
   2. Show the sheet and pick the best number yourself; say which, and that the others can still be added (`accept_variant` with another number).
   3. `accept_variant`.
   4. `canvas_view`.
   5. If `generate_image` fails with `UNAVAILABLE` (no AI provider), tell the user and stop. Do not write your own generator or push pixels from scripts. Offer a free Cloudflare token (Squarel Art Launcher → Cấu hình), `photo_to_pixel`, `draw_pixels` or `open_in_editor`.
4. Otherwise show the empty canvas and offer `draw_pixels` or `open_in_editor` (Aseprite).
5. End by suggesting the next useful step: outline, palette tweak, animation, or export.
