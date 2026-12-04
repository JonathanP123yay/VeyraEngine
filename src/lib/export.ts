import JSZip from 'jszip'
import type { VeyraProject } from '../types'

export async function downloadStandaloneGame(project?: VeyraProject) {
  const zip = new JSZip()
  const title = project?.title ?? project?.name ?? 'Signal Scout'
  const duration = project?.duration ?? 45
  const goalCount = project?.goalCount ?? 5
  const player = project?.objects.find((object) => object.role === 'player') ??
    project?.objects.find((object) => object.kind === 'Sprite')
  const collectibles = (project?.objects ?? [])
    .filter((object) => object.kind === 'Sprite' && object.role === 'collectible')
    .slice(0, goalCount)
  const exportedCollectibles = collectibles.length
    ? collectibles
    : (project?.objects ?? []).filter((object) => object.kind === 'Sprite').slice(1, goalCount + 1)
  const positions = exportedCollectibles.map((object) => ({
    x: Math.round(480 + object.position[0] * 60),
    y: Math.round(270 - object.position[1] * 54),
    color: object.color ?? '#f7e04b',
  }))
  const playerPosition = player?.position ?? [0, 0, 0]
  const playerColor = player?.color ?? '#19d3f0'

  const html = `<!doctype html>
<html lang="en"><head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${title.replace(/[<>&]/g, '')}</title><link rel="stylesheet" href="game.css"/></head>
<body><main id="game"><header><span>${title.replace(/[<>&]/g, '').toUpperCase()}</span><span id="score">0 / ${exportedCollectibles.length}</span></header>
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
const config={duration:${duration},goal:${exportedCollectibles.length},player:{x:${Math.round(480 + playerPosition[0] * 60)},y:${Math.round(270 - playerPosition[1] * 54)},color:${JSON.stringify(playerColor)}},crystals:${JSON.stringify(positions)}};
let player={x:config.player.x,y:config.player.y,r:18,vx:0,vy:0},keys={},crystals=[],count=0,time=config.duration,running=false,last=performance.now();
function reset(){player={x:config.player.x,y:config.player.y,r:18,vx:0,vy:0};crystals=config.crystals.map(q=>({...q,r:10,spin:Math.random()*6}));count=0;time=config.duration;score.textContent='0 / '+config.goal}
reset();addEventListener('keydown',e=>keys[e.key.toLowerCase()]=true);addEventListener('keyup',e=>keys[e.key.toLowerCase()]=false);
function loop(now){const dt=Math.min((now-last)/1000,.033);last=now;if(running){time-=dt;if(keys.w||keys.arrowup)player.vy-=900*dt;if(keys.s||keys.arrowdown)player.vy+=900*dt;if(keys.a||keys.arrowleft)player.vx-=900*dt;if(keys.d||keys.arrowright)player.vx+=900*dt;player.vx*=.94;player.vy*=.94;player.x+=player.vx*dt;player.y+=player.vy*dt;player.x=Math.max(20,Math.min(940,player.x));player.y=Math.max(20,Math.min(520,player.y));crystals=crystals.filter(q=>{if(Math.hypot(player.x-q.x,player.y-q.y)<28){count++;score.textContent=count+' / '+config.goal;return false}return true});if(count===config.goal){running=false;screen.classList.remove('hidden');screen.querySelector('h1').textContent='Objective complete';start.textContent='Play again'}if(time<=0){running=false;screen.classList.remove('hidden');screen.querySelector('h1').textContent='Time expired';start.textContent='Try again'}}
x.fillStyle='#10162a';x.fillRect(0,0,c.width,c.height);x.fillStyle='#253057';for(let i=0;i<c.width;i+=48)x.fillRect(i,0,1,c.height);for(let i=0;i<c.height;i+=48)x.fillRect(0,i,c.width,1);
crystals.forEach(q=>{x.save();x.translate(q.x,q.y);x.rotate(now/800+q.spin);x.fillStyle=q.color||'#f7e04b';x.fillRect(-q.r,-q.r,q.r*2,q.r*2);x.restore()});x.fillStyle=config.player.color||'#19d3f0';x.beginPath();x.arc(player.x,player.y,player.r,0,Math.PI*2);x.fill();x.fillStyle='#f037a5';x.beginPath();x.arc(player.x+7,player.y-7,5,0,Math.PI*2);x.fill();x.fillStyle='#eef7ff';x.font='700 18px system-ui';x.fillText('TIME '+Math.max(0,time).toFixed(1),18,32);requestAnimationFrame(loop)}requestAnimationFrame(loop);
start.onclick=()=>{reset();running=true;screen.classList.add('hidden')}})();`

  zip.file('index.html', html)
  zip.file('game.css', css)
  zip.file('game.js', js)
  if (project) {
    zip.file('game-data/project.json', JSON.stringify(project, null, 2))
  }
  zip.file('README.txt', 'Signal Scout standalone HTML5 export. Host these files on any static web server.')

  const blob = await zip.generateAsync({ type: 'blob' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'signal-scout-html5.zip'
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
