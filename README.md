# Veyra Engine

Veyra Engine is a browser-first game development editor prototype built with React,
TypeScript, Three.js, Rapier WASM, and a PWA shell.

## Run locally

```powershell
npm install
npm run dev
```

Open the URL shown by Vite. The editor includes:

- A scene hierarchy and object selection
- An inspector with editable object names and a script component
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

`dist/` is a fully static PWA. It has no Node.js server requirement and can be
hosted on GitHub Pages, Netlify, Cloudflare Pages, Firebase Hosting, or any static
web server:

```powershell
npm run build
npm run serve
```

For Firebase Hosting:

```powershell
firebase deploy --only hosting
```

The Firebase configuration remains optional; static builds work locally without
Firebase credentials.

## Create and play a game

Choose **File > New project**, then use **GameObject** to add a player, collectibles,
sprites, lights, cameras, and empty objects. Select an object to edit its name,
transform, color, and visibility in the Inspector. Drag objects in Scene view with
the Move, Rotate, or Scale tool; the numeric transform fields are also editable.
Set the game title, timer, and collection goal in Game Settings. The visible
collectible count must meet the goal before Play mode can start.

Use **WASD** or the arrow keys to move the player. Collect the required objects
before the timer expires. The default project is Signal Scout, but new projects
can be authored, saved locally, reopened, and exported independently.

### Player scripts

Select the **Player Controller** object to edit its script. Scripts use JavaScript
class syntax and run in a Web Worker; **Compile Script** validates and applies
the changes. The supported API is `Input.axis("Horizontal")`,
`Input.axis("Vertical")`, and `this.move(horizontal, vertical, deltaTime)`.
Define `update(deltaTime)` and set a numeric `speed` property. TypeScript-only
syntax, modules, and a general-purpose engine API are not supported yet.

### Local AI helper

Open **AI Helper** and choose **Download and load model** to install the local
SmolLM2 360M quantized model. Its weights are about 205 MB and require roughly
580 MB of GPU memory. The browser needs WebGPU and a secure context (HTTPS or
localhost). Model files are stored in the browser Cache API for reuse; browser
storage quotas and eviction policies still apply. The app asks the browser to
preserve site storage when loading the model.

The model and its WebGPU runtime are downloaded from Hugging Face and GitHub on
first use. Prompts, project context, and generated responses stay in the browser
and are not sent to an AI service. The helper can answer coding questions and
propose edits to game settings, sprites, object names/transforms/colors/roles,
and the player script. It only changes a project after you review and approve
the proposed actions. Script proposals are checked by the existing isolated
script compiler before they are applied. This small model is less capable than
cloud coding assistants and may need a more specific prompt.

## Export

Choose **Export HTML5** in the status bar to download a ZIP containing the
standalone game. Host its files on GitHub Pages, Netlify, Cloudflare Pages, or
any static web host. The exported runtime supports the authored title, timer,
player, sprite decorations, collectible positions/colors, and player movement
speed. It does not execute editor scripts or include full scene physics.

## Firebase

Copy `.env.example` to `.env.local` and fill every `VITE_FIREBASE_*` value from
Firebase Console > Project settings > General > Your apps > Web app. Firebase web
configuration values are public and belong in environment variables; never add a
Firebase Admin private key or service-account JSON to this repository.

Enable:

- Authentication > Sign-in method > Anonymous
- Firestore Database
- Storage

The app keeps projects in IndexedDB first and synchronizes signed-in projects to
Firestore. Asset uploads use Firebase Storage under the project and user path.
Firebase Analytics is initialized when the browser supports it.
Without Firebase configuration, Veyra remains fully usable as a local editor.

Deployment rules are included in `firestore.rules` and `storage.rules`. Deploy
them with the Firebase CLI after selecting your project.
