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

export function createSandboxedGameDocument(source: string): string {
  const headOpen = /<head\b[^>]*>/i
  if (headOpen.test(source)) {
    return source.replace(headOpen, (head) => `${head}${sandboxMeta}${sandboxErrorHandler}`)
  }

  const htmlOpen = /<html\b[^>]*>/i
  if (htmlOpen.test(source)) {
    return source.replace(htmlOpen, (html) => `${html}<head>${sandboxMeta}${sandboxErrorHandler}</head>`)
  }

  return `<!doctype html><html><head>${sandboxMeta}${sandboxErrorHandler}</head><body>${source}</body></html>`
}
