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

### Verification

- `npm run build` passed, including TypeScript checks and the static Vite/PWA build.
- Browser verification confirmed the WebGL/Rapier WASM viewport, script compilation,
  keyboard movement, collection win, timeout loss, and export action.
- The production bundle still triggers Vite's existing large-chunk warning. Firebase
  live service operations were not tested because no project credentials were supplied.
