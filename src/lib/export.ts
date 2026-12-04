import JSZip from 'jszip'
import type { VeyraProject } from '../types'

async function downloadZip(zip: JSZip, fileName: string) {
  const blob = await zip.generateAsync({ type: 'blob' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

async function createStandaloneGameZip(project?: VeyraProject): Promise<JSZip> {
  const zip = new JSZip()
  const title = project?.title ?? project?.name ?? 'Signal Scout'
  for (const asset of project?.assets ?? []) {
    if (!asset.dataUrl) throw new Error(`Asset "${asset.name}" is missing its file data`)
    const response = await fetch(asset.dataUrl)
    if (!response.ok) throw new Error(`Could not read asset "${asset.name}"`)
    const safeName = asset.name.replace(/[\\/]/g, '-').replace(/\.\./g, '-')
    const safeId = asset.id.replace(/[^a-zA-Z0-9_-]/g, '-')
    zip.file(`assets/${safeId}-${safeName}`, await response.blob())
  }
  if (project && typeof project.gameCode === 'string') {
    zip.file('index.html', project.gameCode)
    zip.file('game-data/project.json', JSON.stringify(project, null, 2))
    zip.file('README.txt', `${title} standalone HTML5 game. Host index.html on any static web server.`)
    return zip
  }

  const duration = project?.duration ?? 45
  const goalCount = project?.goalCount ?? 5
  const visibleSprites = (project?.objects ?? [])
    .filter((object) => object.kind === 'Sprite' && object.visible)
  const player = visibleSprites.find((object) => object.role === 'player') ?? visibleSprites[0]
  const collectibles = visibleSprites
    .filter((object) => object.role === 'collectible')
    .slice(0, goalCount > 0 ? goalCount : undefined)
  const exportedCollectibles = collectibles.length
    ? collectibles
    : goalCount > 0 ? visibleSprites.filter((object) => object.role !== 'player').slice(0, goalCount) : []
  const positions = exportedCollectibles.map((object) => ({
    x: Math.round(480 + object.position[0] * 60),
    y: Math.round(270 - object.position[1] * 54),
    color: object.color ?? '#f7e04b',
    imageData: object.imageData,
  }))
  const playerPosition = player?.position ?? [0, 0, 0]
  const playerColor = player?.color ?? '#19d3f0'
  const speed = Number(project?.script.match(/\bspeed\s*=\s*(\d+(?:\.\d+)?)/)?.[1] ?? 7)
  const decorations = visibleSprites
    .filter((object) => object.id !== player?.id && object.role !== 'collectible')
    .map((object) => ({
      x: Math.round(480 + object.position[0] * 60),
      y: Math.round(270 - object.position[1] * 54),
      color: object.color ?? '#7a5cf0',
      imageData: object.imageData,
    }))

  if (project && exportedCollectibles.length < goalCount) {
    throw new Error(`Goal requires ${goalCount} collectibles, but the scene has ${exportedCollectibles.length}`)
  }

  const html = `<!doctype html>
<html lang="en"><head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${title.replace(/[<>&]/g, '')}</title><link rel="stylesheet" href="game.css"/></head>
<body><main id="game"><header><span>${title.replace(/[<>&]/g, '').toUpperCase()}</span><span id="score">${goalCount > 0 ? `0 / ${exportedCollectibles.length}` : ''}</span></header>
<canvas id="canvas" width="960" height="540"></canvas><div id="screen"><h1>${title.replace(/[<>&]/g, '')}</h1><button id="start">Start run</button></div></main>
<script src="game.js"></script></body></html>`

  const css = `:root{font-family:Inter,system-ui,sans-serif;background:#080b12;color:#eef7ff}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:radial-gradient(circle at 50% 20%,#1b2442,#080b12 70%)}
#game{position:relative;width:min(96vw,960px);border:1px solid #33415f;border-radius:14px;overflow:hidden;box-shadow:0 24px 80px #0008}
header{height:48px;display:flex;align-items:center;justify-content:space-between;padding:0 18px;background:#11182a;border-bottom:1px solid #33415f;font-weight:800;letter-spacing:.08em}
canvas{display:block;width:100%;aspect-ratio:16/9;background:#10162a}
#screen{position:absolute;inset:48px 0 0;display:grid;place-content:center;text-align:center;gap:18px;background:#080b12a8;backdrop-filter:blur(4px)}
#screen.hidden{display:none}h1{margin:0;font-size:clamp(38px,8vw,74px);text-transform:uppercase;letter-spacing:-.05em;color:#f7e04b;text-shadow:0 6px #c74c55}
button{border:0;border-radius:8px;padding:12px 22px;background:#19d3f0;color:#07111a;font-weight:900;text-transform:uppercase;cursor:pointer}`

  const js = `(function(){const c=document.querySelector('#canvas'),x=c.getContext('2d'),screen=document.querySelector('#screen'),score=document.querySelector('#score'),start=document.querySelector('#start');
const config={duration:${duration},speed:${Number.isFinite(speed) ? speed : 7},goal:${goalCount > 0 ? exportedCollectibles.length : 0},player:{x:${Math.round(480 + playerPosition[0] * 60)},y:${Math.round(270 - playerPosition[1] * 54)},color:${JSON.stringify(playerColor)},imageData:${JSON.stringify(player?.imageData ?? '')}},crystals:${JSON.stringify(positions)},decorations:${JSON.stringify(decorations)}};
let player={x:config.player.x,y:config.player.y,r:18,vx:0,vy:0},keys={},crystals=[],count=0,time=config.duration,running=false,last=performance.now();
const images=new Map();function imageFor(data){if(!data)return null;if(!images.has(data)){const image=new Image();image.src=data;images.set(data,image)}return images.get(data)}
function reset(){player={x:config.player.x,y:config.player.y,r:18,vx:0,vy:0};crystals=config.crystals.map(q=>({...q,r:10,spin:Math.random()*6}));count=0;time=config.duration;score.textContent=config.goal>0?'0 / '+config.goal:''}
reset();addEventListener('keydown',e=>keys[e.key.toLowerCase()]=true);addEventListener('keyup',e=>keys[e.key.toLowerCase()]=false);
function loop(now){const dt=Math.min((now-last)/1000,.033);last=now;if(running){if(config.duration>0)time-=dt;const force=900*dt*(config.speed/7);if(keys.w||keys.arrowup)player.vy-=force;if(keys.s||keys.arrowdown)player.vy+=force;if(keys.a||keys.arrowleft)player.vx-=force;if(keys.d||keys.arrowright)player.vx+=force;player.vx*=.94;player.vy*=.94;player.x+=player.vx*dt;player.y+=player.vy*dt;player.x=Math.max(20,Math.min(940,player.x));player.y=Math.max(20,Math.min(520,player.y));crystals=crystals.filter(q=>{if(Math.hypot(player.x-q.x,player.y-q.y)<28){count++;score.textContent=count+' / '+config.goal;return false}return true});if(config.goal>0&&count>=config.goal){running=false;screen.classList.remove('hidden');screen.querySelector('h1').textContent='Objective complete';start.textContent='Play again'}if(config.duration>0&&time<=0){running=false;screen.classList.remove('hidden');screen.querySelector('h1').textContent='Time expired';start.textContent='Try again'}}
x.fillStyle='#10162a';x.fillRect(0,0,c.width,c.height);x.fillStyle='#253057';for(let i=0;i<c.width;i+=48)x.fillRect(i,0,1,c.height);for(let i=0;i<c.height;i+=48)x.fillRect(0,i,c.width,1);
config.decorations.forEach(q=>{const image=imageFor(q.imageData);if(image&&image.complete)x.drawImage(image,q.x-27,q.y-27,54,54);else{x.fillStyle=q.color;x.fillRect(q.x-20,q.y-20,40,40)}});
crystals.forEach(q=>{x.save();x.translate(q.x,q.y);x.rotate(now/800+q.spin);const image=imageFor(q.imageData);if(image&&image.complete)x.drawImage(image,-q.r,-q.r,q.r*2,q.r*2);else{x.fillStyle=q.color||'#f7e04b';x.fillRect(-q.r,-q.r,q.r*2,q.r*2)}x.restore()});const playerImage=imageFor(config.player.imageData);if(playerImage&&playerImage.complete)x.drawImage(playerImage,player.x-player.r,player.y-player.r,player.r*2,player.r*2);else{x.fillStyle=config.player.color||'#19d3f0';x.beginPath();x.arc(player.x,player.y,player.r,0,Math.PI*2);x.fill();x.fillStyle='#f037a5';x.beginPath();x.arc(player.x+7,player.y-7,5,0,Math.PI*2);x.fill()}if(config.duration>0){x.fillStyle='#eef7ff';x.font='700 18px system-ui';x.fillText('TIME '+Math.max(0,time).toFixed(1),18,32)}requestAnimationFrame(loop)}requestAnimationFrame(loop);
start.onclick=()=>{reset();running=true;screen.classList.add('hidden')}})();`

  zip.file('index.html', html)
  zip.file('game.css', css)
  zip.file('game.js', js)
  if (project) {
    zip.file('game-data/project.json', JSON.stringify(project, null, 2))
  }
  zip.file('README.txt', `${title} standalone HTML5 export. Host these files on any static web server.`)

  return zip
}

function getExportFileName(title: string, suffix: string): string {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'veyra-game'
  return `${slug}-${suffix}.zip`
}

export async function downloadStandaloneGame(project?: VeyraProject) {
  const zip = await createStandaloneGameZip(project)
  await downloadZip(zip, getExportFileName(project?.title ?? project?.name ?? 'Signal Scout', 'html5'))
}

export async function downloadElectronProject(project?: VeyraProject) {
  const title = project?.title ?? project?.name ?? 'Veyra Game'
  const productName = title.replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').trim() || 'Veyra Game'
  const packageName = getExportFileName(title, 'electron').replace(/\.zip$/, '')
  const appIdSuffix = packageName.replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'game'
  const gameZip = await createStandaloneGameZip(project)
  const zip = new JSZip()

  await Promise.all(Object.values(gameZip.files).map(async (file) => {
    if (file.dir) return
    zip.file(`game/${file.name}`, await file.async('uint8array'))
  }))

  zip.file('package.json', JSON.stringify({
    name: packageName,
    version: '1.0.0',
    description: `${productName} desktop game`,
    main: 'main.cjs',
    scripts: {
      start: 'electron .',
      'dist:win': 'electron-builder --win nsis',
      'dist:mac': 'electron-builder --mac dmg zip',
    },
    devDependencies: {
      electron: '^39.0.0',
      'electron-builder': '^26.0.12',
    },
    build: {
      appId: `org.veyra.game.${appIdSuffix.replace(/-/g, '.')}`,
      productName,
      directories: { output: 'release' },
      files: ['main.cjs', 'game/**/*'],
      asar: true,
      artifactName: '${productName}-${version}-${os}-${arch}.${ext}',
      win: { target: ['nsis'] },
      nsis: { oneClick: false, allowToChangeInstallationDirectory: true },
      mac: { target: ['dmg', 'zip'], category: 'public.app-category.games' },
    },
  }, null, 2))

  zip.file('main.cjs', `const { app, BrowserWindow, net, protocol } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

protocol.registerSchemesAsPrivileged([{
  scheme: 'veyra',
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
}]);

function createWindow() {
  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    backgroundColor: '#080b12',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  const gameRoot = path.resolve(__dirname, 'game');

  window.removeMenu();
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('veyra://game/')) event.preventDefault();
  });

  protocol.handle('veyra', (request) => {
    const url = new URL(request.url);
    if (url.hostname !== 'game') return new Response('Not found', { status: 404 });
    const requestedPath = decodeURIComponent(url.pathname || '/index.html');
    const filePath = path.resolve(gameRoot, '.' + requestedPath);
    const relativePath = path.relative(gameRoot, filePath);
    if (!relativePath || relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
      if (relativePath !== '') return new Response('Not found', { status: 404 });
    }
    return net.fetch(pathToFileURL(filePath).toString());
  });

  void window.loadURL('veyra://game/index.html');
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
`)
  zip.file('README.txt', `${productName} Electron export

This bundle contains the game files and opens them locally through Electron. The game itself does not need a web server or internet connection.

Requirements: Node.js and npm.

1. Extract this ZIP.
2. Open a terminal in the extracted folder and run: npm install
3. Run npm start to test the desktop app.
4. On Windows, run npm run dist:win to create a Windows installer in release/.
5. On macOS, run npm run dist:mac to create a DMG and ZIP in release/.

Build each installer on its target operating system. macOS signing and notarization are not configured, so macOS may require approval before opening the app.
`)

  await downloadZip(zip, getExportFileName(title, 'electron'))
}
