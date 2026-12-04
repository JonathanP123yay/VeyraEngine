# Changelog

## Functional editor milestone

- Added project creation, object creation, editing, scene manipulation, image import,
  local project open/save, and JSON import/export so creators can build a scene instead
  of being limited to the Signal Scout demo.
- Added isolated Web Worker script validation and runtime execution. Scripts use the
  documented `Script`, `Input.axis`, `this.move`, and `update(deltaTime)` API; this
  gives player movement a usable control loop without implying full TypeScript support.
- Migrated older role-less scenes by treating their first sprite as the player and
  later sprites as collectibles, preserving the earlier sample's playability.
- Made Play mode and standalone export reject collection goals that cannot be met,
  rather than allowing a broken run or an immediate false win.
- Made standalone export use the authored project title, player, sprite art, scene
  positions, collectible colors, timer, and script speed.
- Updated the README with the authoring workflow and current scripting/export limits.

## Code-first game authoring

- Made new projects start blank in a full HTML/CSS/JavaScript game workspace with an
  isolated, no-network preview and a static export path that does not impose a genre,
  timer, or collection objective.
- Added optional per-object JavaScript behaviors that update transforms from input in
  isolated Web Workers, while keeping existing player scripts and saved projects
  compatible.
- Kept scripted player and collectible transforms synchronized with physics, rejected
  collection runs without a visible player, and made long Inspector content scrollable.
- Improved the full-game editor with tab indentation and sandboxed WebGL, WebAssembly,
  pointer-lock, fullscreen, and runtime error reporting.
- Made scene timers and collection goals optional by allowing either setting to be zero.

## Local AI helper

- Defaulted the on-device assistant to Qwen2.5 Instruct 3B, with adapter-based
  recommendations for Qwen3 4B and 8B on higher-capability GPUs, plus manual model
  selection. Models use WebLLM's quantized WebGPU builds and per-model browser caching.
- Kept the assistant opt-in: the runtime and selected model load only when requested,
  run in a worker, and use the browser Cache API rather than sending prompts or project
  data to a hosted AI service.
- Added chat-based advice and validated proposals for scene, settings, and player-script
  edits. All changes require explicit review; edits are applied atomically and invalid
  goals or scripts are rejected.
- Added model progress/status, cache detection, unload, and cache removal controls.
- Excluded the large AI runtime chunks from PWA precaching and cached those chunks on
  demand, preserving the small initial install while allowing subsequent offline use.

### Verification

- `npm run build` passed, including TypeScript checks and the static Vite/PWA build.
- Browser verification confirmed the WebGL/Rapier WASM viewport, script compilation,
  keyboard movement, collection win, timeout loss, and export action.
- Browser verification confirmed the local model can generate and apply a reviewed
  title edit; the test also surfaced an unrelated proposed object move, which was
  reverted before reloading and confirming the sample state was restored.
- The production bundle still triggers Vite's existing large-chunk warning. Firebase
  live service operations were not tested because no project credentials were supplied.
