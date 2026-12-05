# Veyra Engine

Veyra Engine is a browser-first game development editor prototype built with React,
TypeScript, Three.js, Rapier WASM, and a PWA shell.

## Run locally

```powershell
npm install
npm run dev
```

Open the URL shown by Vite. The editor includes:

- A project Hub on startup with local and private Firebase projects
- New 2D code-first projects and perspective 3D scene projects
- A header Back link to the parent site's `../index.html`
- A file-based script workspace with JavaScript/Python modules and legacy full-HTML editing
- Imports for arbitrary project assets and editable JavaScript, Python, C, C#, and C++ source files
- A scene hierarchy and object selection
- Per-object JavaScript behaviors, plus the legacy player controller script
- A WebGL viewport rendered with Three.js
- WASM physics from Rapier
- Play, pause, resume, restart, win, and lose states
- IndexedDB project saving
- A service-worker/PWA offline shell
- Standalone HTML5 ZIP export

## Build

```powershell
npm run build
npm run preview
```

The production output is written to `dist/`.

## Static deployment

`dist/` is a fully static PWA. Its relative asset and service-worker URLs allow it
to run at `/engine/`, including `veyra.prattipati.org/engine/` and
`lakeside-academy.gitlab.io/engine/`. Deploy the contents of `dist/` at that path
on either host.

GitLab Pages is configured through `.gitlab-ci.yml`. Push to the repository's
default branch and GitLab CI will run `npm ci`, build the app, and publish `dist/`.
The project must have GitLab CI/CD runners enabled. The source project does not
need a server at runtime; Firebase-backed sign-in and publishing remain optional.

```powershell
npm run build
npm run serve
```

For a local production preview, open `http://localhost:4173/`.
Vite development mode remains available at the root URL.

For Firebase Authentication, add `veyra.prattipati.org` and
`lakeside-academy.gitlab.io` to Authentication > Settings > Authorized domains.

For Firebase Hosting:

```powershell
firebase deploy --only hosting
```

### Embed a published game

Publish a game from the editor, then copy its iframe embed code from the publish
dialog. The generated `src` retains the `/engine/` deployment path and opens the
game in a minimal, full-frame view.

The Firebase configuration remains optional; static builds work locally without
Firebase credentials.

## Code a game

Choose **New 2D Game** in the Hub to open a file-based JavaScript project. Edit
`src/main.js`, add modules with **+**, choose an entry module with the arrow button,
and run the project with **Translate & Run**. Rename files in the path field; select
another file to edit it or delete it from the file list. Files are stored with the
project and included in project JSON exports.

JavaScript modules support relative named imports and exports, for example
`import { movePlayer } from "./player.js";` and `export function movePlayer(...)`.
The entry module exports `setup`, `update`, or `draw`. Python projects use separate
`.py` files and named imports such as `from .helpers import clamp`; functions in
helper files are importable by name. C, C#, and C++ projects also have separate
source files, which the restricted translator combines into one game module.

Use **Import any file** in the Project asset panel to add any file type to a project.
Assets are saved locally, included in project JSON and HTML5 ZIP exports, and
synchronized to Firebase Storage when a signed-in project is saved. Use
**Import source** to add `.js`/`.mjs`, `.py`, `.c`, `.cs`, `.cc`/`.cpp`/`.cxx`,
and `.h`/`.hpp` files as editable modules; their names and contents are preserved.

Veyra does not impose a genre, player, timer, or collection goal. The preview runs
in a sandboxed iframe; network requests and external scripts are blocked. Existing
projects can still use the **JavaScript / HTML** mode to edit a complete HTML
document. Canvas, WebGL, and WebAssembly APIs are available in that legacy mode.

For a constrained canvas workflow, choose **Python**, **C**, **C#**, **C++**, or
**Block coding** from the language selector. These are small in-browser
translators, not full language compilers. Script files use the supported syntax:
Python supports function definitions, assignments, `if`/`elif`/`else`, `while`,
and relative named imports; C-family input supports typed functions and variables,
calls, `if`/`else`, and `while`/`for` blocks. Their game entry functions use the
provided `game` API (`clear`, `rect`, `circle`, `text`, `keyDown`, and `log`) and
supported `Math` functions. Pointers, arbitrary APIs, arrays, and external
dependencies are not supported. The editor displays generated TypeScript and runs
its JavaScript output in a sandboxed canvas preview. Block coding generates an
`update` loop from screen-clear, shape, text, and key-conditional blocks. Saves,
exports, and Firebase publishing include a playable HTML snapshot.

The **Scene** and **Game** tabs remain available for optional visual editing with
Three.js and Rapier WASM. Add sprites, lights, cameras, and other objects from
**GameObject**; edit their names, transforms, colors, and visibility in the
Inspector. A timer or collection goal can be enabled there if you want one; set
either value to `0` to disable it. Projects and their code can be saved locally,
reopened, and exported independently.

Choose **New 3D Game** in the Hub to start a scene-based project with a perspective
camera. Add cubes, spheres, and cylinders from **GameObject**; orbit the Scene view
with the right mouse button (or Alt-drag), and zoom with the mouse wheel. In Play
mode, WASD or arrow keys fly relative to the camera, Space ascends, Shift descends,
right-drag looks around, and the mouse wheel adjusts the camera distance.

### Object behaviors

Select any scene object and add a behavior in **Object Behaviour**. Behaviors run
in isolated Web Workers and receive `update(deltaTime)` each frame. Change
`this.position`, `this.rotation`, or `this.scale` using their `x`, `y`, and `z`
properties. `Input.axis("Horizontal")` and `Input.axis("Vertical")` read WASD or
arrow keys, and `Input.axis("Altitude")` reads Space/Shift in 3D. For example:

```js
class Spinner extends Script {
  update(deltaTime) {
    this.rotation.z += deltaTime;
  }
}
```

The separate **Player Controller** script remains supported for movement scripts
that extend `Script` and call `this.move(horizontal, vertical, deltaTime)`.
Both script types are plain JavaScript, not TypeScript or ES modules.

### Local AI helper

Open **AI Helper** to use a local Qwen2.5 Instruct 3B model by default. Veyra
checks the WebGPU adapter and may recommend Qwen3 4B or 8B on recognized higher-end
GPUs; you can also choose a model manually. WebLLM estimates about 2.5 GB, 3.4 GB,
and 5.7 GB of GPU memory for those options. Browsers do not reveal exact VRAM, so
automatic recommendations are estimates, not guarantees. The browser needs WebGPU
and a secure context (HTTPS or localhost). Model files are stored in the browser
Cache API for reuse; browser storage quotas and eviction policies still apply. The
app asks the browser to preserve site storage when loading a model.

The model and its WebGPU runtime are downloaded from Hugging Face and GitHub on
first use. Prompts, project context, and generated responses stay in the browser
and are not sent to an AI service. The helper can answer coding questions and
propose edits to game settings, sprites, object names/transforms/colors/roles,
and the player script. It only changes a project after you review and approve
the proposed actions. Script proposals are checked by the existing isolated
script compiler before they are applied. Larger model choices need more GPU memory
and browser storage; even the largest local option may be less capable than a
cloud coding assistant.

## Export

Choose **Export HTML5** in the status bar to download a ZIP containing the
standalone game. Legacy HTML projects export the authored document directly;
file-based script projects compile to a playable HTML snapshot, and scene-based
projects export the built-in HTML5 runtime. Host the ZIP contents on
GitHub Pages, Netlify, Cloudflare Pages, or any static web host.
Object behaviors are currently previewed in the editor and are not included in the
scene-based standalone runtime; use the full-game Code tab to export custom game logic.

## Firebase

Copy `.env.example` to `.env.local` and fill every `VITE_FIREBASE_*` value from
Firebase Console > Project settings > General > Your apps > Web app. Firebase web
configuration values are public and belong in environment variables; never add a
Firebase Admin private key or service-account JSON to this repository.

Enable:

- Authentication > Sign-in method > Anonymous
- Authentication > Sign-in method > Email/Password
- Firestore Database
- Storage

The Hub uses the Firebase Auth UID as the project owner and lists only cloud games
whose `ownerId` matches the signed-in account. Sign in or create an email/password
account to see its games across devices. Guest projects can be linked to an
email/password account from the Hub without changing their owner UID; projects
from a different account are not transferred automatically. The app keeps projects
in IndexedDB first and synchronizes projects to Firestore when signed in.
Use **Publish** in the editor to save privately and upload a public game snapshot;
the generated `?play=<project-id>` link opens a playable view without sign-in.
Publishing exposes the current project data and code to anyone with the link.
Asset uploads use Firebase Storage under the project and user path.
Firebase Analytics is initialized when the browser supports it.
Without Firebase configuration, Veyra remains fully usable as a local editor.

Deployment rules are included in `firestore.rules` and `storage.rules`. The rules
keep private project documents owner-only while allowing reads of published game
metadata and published snapshots. Deploy these rules with the Firebase CLI after
selecting your project:

```powershell
firebase deploy --only firestore:rules,storage
```

Also, this engine is used for stuff in Veyra like admin abuse on wednesdays to add stuff like games to the static homepage. But this can also be used for stuff that aren't games
