const sandboxPolicy = "default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; worker-src blob:"
const sandboxMeta = `<meta http-equiv="Content-Security-Policy" content="${sandboxPolicy}">`
const sandboxErrorHandler = `<script>
  window.addEventListener('error', (event) => {
    parent.postMessage({ type: 'veyra-game-error', message: event.message || 'Game script failed' }, '*');
  });
  window.addEventListener('unhandledrejection', (event) => {
    parent.postMessage({ type: 'veyra-game-error', message: String(event.reason) }, '*');
  });
</script>`

export const blankGameCode = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>My Game</title>
  <style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:transparent}canvas{display:block;width:100%;height:100%;background:transparent}</style>
</head>
<body>
  <canvas id="game"></canvas>
  <script>
    const canvas = document.querySelector("#game");
    const context = canvas.getContext("2d");
    let previousTime = 0;

    function resize() {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    }

    function update(deltaTime) {
      // Add your game rules here.
    }

    function draw() {
      context.clearRect(0, 0, canvas.width, canvas.height);
      // Draw your game here.
    }

    function frame(time) {
      const deltaTime = Math.min((time - previousTime) / 1000, 0.05);
      previousTime = time;
      update(deltaTime);
      draw();
      requestAnimationFrame(frame);
    }

    window.addEventListener("resize", resize);
    resize();
    requestAnimationFrame(frame);
  </script>
</body>
</html>`

export function createGameScriptDocument(javascript: string): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Veyra Game</title>
  <style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:transparent}canvas{display:block;width:100%;height:100%;background:transparent}</style>
</head>
<body>
  <canvas id="game"></canvas>
  <script>
    const canvas = document.querySelector("#game");
    const context = canvas.getContext("2d");
    const keys = new Set();
    const game = {
      width: 0,
      height: 0,
      clear(color) {
        context.fillStyle = color;
        context.fillRect(0, 0, canvas.width, canvas.height);
      },
      rect(x, y, width, height, color) {
        context.fillStyle = color;
        context.fillRect(x, y, width, height);
      },
      circle(x, y, radius, color) {
        context.fillStyle = color;
        context.beginPath();
        context.arc(x, y, radius, 0, Math.PI * 2);
        context.fill();
      },
      text(value, x, y, color, size = 20) {
        context.fillStyle = color;
        context.font = size + "px sans-serif";
        context.fillText(value, x, y);
      },
      keyDown(key) {
        return keys.has(String(key).toLowerCase());
      },
      log(...values) {
        console.log(...values);
      }
    };
    function resize() {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
      game.width = canvas.width;
      game.height = canvas.height;
    }
    window.addEventListener("keydown", event => keys.add(event.key.toLowerCase()));
    window.addEventListener("keyup", event => keys.delete(event.key.toLowerCase()));
    window.addEventListener("blur", () => keys.clear());
    window.addEventListener("resize", resize);
    resize();
    ${javascript}
    if (typeof setup === "function") setup(game);
    let previousTime = performance.now();
    function frame(now) {
      const deltaTime = Math.min((now - previousTime) / 1000, 0.05);
      previousTime = now;
      if (typeof update === "function") update(game, deltaTime);
      if (typeof draw === "function") draw(game);
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  </script>
</body>
</html>`
}

export function createSandboxedGameDocument(source: string): string {
  const transparentGameSurface = '<style data-veyra-transparent-surface>html,body{background:transparent!important}</style>'
  const headOpen = /<head\b[^>]*>/i
  if (headOpen.test(source)) {
    return source.replace(headOpen, (head) => `${head}${transparentGameSurface}${sandboxMeta}${sandboxErrorHandler}`)
  }

  const htmlOpen = /<html\b[^>]*>/i
  if (htmlOpen.test(source)) {
    return source.replace(htmlOpen, (html) => `${html}<head>${transparentGameSurface}${sandboxMeta}${sandboxErrorHandler}</head>`)
  }

  return `<!doctype html><html><head>${transparentGameSurface}${sandboxMeta}${sandboxErrorHandler}</head><body>${source}</body></html>`
}
