export function createPlayerScriptWorker(source: string): Promise<Worker> {
  const className = source.match(/class\s+([A-Za-z_$][\w$]*)\s+extends\s+Script/)?.[1]
  if (!className) {
    return Promise.reject(new Error('Script must declare a class that extends Script'))
  }

  const workerSource = `
    for (const name of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'importScripts', 'Worker', 'indexedDB', 'caches']) {
      try { self[name] = undefined; } catch {}
    }
    let axes = { Horizontal: 0, Vertical: 0 };
    const Input = { axis: (name) => axes[name] || 0 };
    class Script {
      move(horizontal, vertical, deltaTime) {
        const dt = Number.isFinite(deltaTime) ? deltaTime : 0;
        const speed = Number.isFinite(Number(this.speed)) ? Number(this.speed) : 0;
        this._movement = { x: horizontal * speed * dt, y: vertical * speed * dt };
      }
    }
    let player;
    try {
      ${source}
      player = new ${className}();
      if (typeof player.update !== 'function') throw new Error('Script class must define update(deltaTime)');
      self.postMessage({ type: 'ready' });
    } catch (error) {
      self.postMessage({ type: 'error', message: String(error) });
    }
    self.onmessage = (event) => {
      if (!player) return;
      try {
        axes = event.data.axes;
        player._movement = { x: 0, y: 0 };
        player.update(event.data.deltaTime);
        self.postMessage({ type: 'frame', movement: player._movement });
      } catch (error) {
        self.postMessage({ type: 'error', message: String(error) });
        player = undefined;
      }
    };
  `

  const blobUrl = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }))
  const worker = new Worker(blobUrl)

  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      worker.terminate()
      URL.revokeObjectURL(blobUrl)
      reject(new Error('Script initialization timed out'))
    }, 1000)

    worker.onmessage = (event: MessageEvent<{ type: string; message?: string }>) => {
      if (event.data.type === 'ready') {
        window.clearTimeout(timeout)
        URL.revokeObjectURL(blobUrl)
        resolve(worker)
      } else if (event.data.type === 'error') {
        window.clearTimeout(timeout)
        worker.terminate()
        URL.revokeObjectURL(blobUrl)
        reject(new Error(event.data.message ?? 'Script initialization failed'))
      }
    }
    worker.onerror = (event) => {
      window.clearTimeout(timeout)
      worker.terminate()
      URL.revokeObjectURL(blobUrl)
      reject(new Error(event.message || 'Script failed to compile'))
    }
  })
}
