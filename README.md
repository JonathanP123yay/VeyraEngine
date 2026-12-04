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

## Play the demo

Use WASD or the arrow keys to move the cyan Signal Scout. Collect all five yellow
crystals before the 45-second timer reaches zero. Restart from the win or lose
screen without leaving Play mode.

## Export

Choose **Export HTML5** in the status bar to download `signal-scout-html5.zip`.
The ZIP contains a self-contained static game that can be hosted on GitHub Pages,
Netlify, Cloudflare Pages, or any static web host.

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
Without Firebase configuration, Veyra remains fully usable as a local editor.

Deployment rules are included in `firestore.rules` and `storage.rules`. Deploy
them with the Firebase CLI after selecting your project.
