import type { ProjectDimension } from '../types'

export type ScriptTransform = {
  position: [number, number, number]
  rotation: [number, number, number]
  scale: [number, number, number]
}

export type MovementBasis = {
  right: { x: number; y: number; z: number }
  forward: { x: number; y: number; z: number }
}

export function createPlayerScriptWorker(source: string, dimension: ProjectDimension = '2D'): Promise<Worker> {
  const className = source.match(/class\s+([A-Za-z_$][\w$]*)\s+extends\s+Script/)?.[1]
  if (!className) {
    return Promise.reject(new Error('Script must declare a class that extends Script'))
  }

  const workerSource = `
    for (const name of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'importScripts', 'Worker', 'indexedDB', 'caches']) {
      try { self[name] = undefined; } catch {}
    }
    const is3D = ${JSON.stringify(dimension === '3D')};
    let axes = { Horizontal: 0, Vertical: 0, Altitude: 0 };
    let movementBasis = {
      right: { x: 1, y: 0, z: 0 },
      forward: { x: 0, y: 0, z: -1 },
    };
    const Input = { axis: (name) => axes[name] || 0 };
    class Script {
      move(horizontal, vertical, deltaTime) {
        const dt = Number.isFinite(deltaTime) ? deltaTime : 0;
        const speed = Number.isFinite(Number(this.speed)) ? Number(this.speed) : 0;
        if (!is3D) {
          this._movement = { x: horizontal * speed * dt, y: vertical * speed * dt, z: 0 };
          return;
        }
        const movement = {
          x: movementBasis.right.x * horizontal + movementBasis.forward.x * vertical,
          y: movementBasis.right.y * horizontal + movementBasis.forward.y * vertical + axes.Altitude,
          z: movementBasis.right.z * horizontal + movementBasis.forward.z * vertical,
        };
        const magnitude = Math.hypot(movement.x, movement.y, movement.z);
        const scale = magnitude > 1 ? 1 / magnitude : 1;
        this._movement = {
          x: movement.x * scale * speed * dt,
          y: movement.y * scale * speed * dt,
          z: movement.z * scale * speed * dt,
        };
      }
    }
    let player;
    try {
      eval(${JSON.stringify(source)} + '\\nplayer = new ${className}();');
      if (typeof player.update !== 'function') throw new Error('Script class must define update(deltaTime)');
      self.postMessage({ type: 'ready' });
    } catch (error) {
      self.postMessage({ type: 'error', message: String(error) });
    }
    self.onmessage = (event) => {
      if (!player) return;
      try {
        axes = event.data.axes;
        movementBasis = event.data.movementBasis;
        player._movement = { x: 0, y: 0, z: 0 };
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

export function createObjectScriptWorker(
  source: string,
  initialTransform: ScriptTransform,
  dimension: ProjectDimension = '2D',
): Promise<Worker> {
  const className = source.match(/class\s+([A-Za-z_$][\w$]*)\s+extends\s+Script/)?.[1]
  if (!className) {
    return Promise.reject(new Error('Behavior must declare a class that extends Script'))
  }

  const workerSource = `
    for (const name of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'importScripts', 'Worker', 'indexedDB', 'caches']) {
      try { self[name] = undefined; } catch {}
    }
    const is3D = ${JSON.stringify(dimension === '3D')};
    let axes = { Horizontal: 0, Vertical: 0, Altitude: 0 };
    let movementBasis = {
      right: { x: 1, y: 0, z: 0 },
      forward: { x: 0, y: 0, z: -1 },
    };
    const Input = { axis: (name) => axes[name] || 0 };
    const initialTransform = ${JSON.stringify(initialTransform)};
    class Script {
      constructor() {
        this.position = { x: initialTransform.position[0], y: initialTransform.position[1], z: initialTransform.position[2] };
        this.rotation = { x: initialTransform.rotation[0], y: initialTransform.rotation[1], z: initialTransform.rotation[2] };
        this.scale = { x: initialTransform.scale[0], y: initialTransform.scale[1], z: initialTransform.scale[2] };
      }
      move(horizontal, vertical, deltaTime) {
        const dt = Number.isFinite(deltaTime) ? deltaTime : 0;
        const speed = Number.isFinite(Number(this.speed)) ? Number(this.speed) : 0;
        if (!is3D) {
          this.position.x += horizontal * speed * dt;
          this.position.y += vertical * speed * dt;
          return;
        }
        const movement = {
          x: movementBasis.right.x * horizontal + movementBasis.forward.x * vertical,
          y: movementBasis.right.y * horizontal + movementBasis.forward.y * vertical + axes.Altitude,
          z: movementBasis.right.z * horizontal + movementBasis.forward.z * vertical,
        };
        const magnitude = Math.hypot(movement.x, movement.y, movement.z);
        const scale = magnitude > 1 ? 1 / magnitude : 1;
        this.position.x += movement.x * scale * speed * dt;
        this.position.y += movement.y * scale * speed * dt;
        this.position.z += movement.z * scale * speed * dt;
      }
    }
    let behavior;
    try {
      eval(${JSON.stringify(source)} + '\\nbehavior = new ${className}();');
      if (typeof behavior.update !== 'function') throw new Error('Behavior class must define update(deltaTime)');
      self.postMessage({ type: 'ready' });
    } catch (error) {
      self.postMessage({ type: 'error', message: String(error) });
    }
    self.onmessage = (event) => {
      if (!behavior) return;
      try {
        axes = event.data.axes;
        movementBasis = event.data.movementBasis;
        behavior.update(event.data.deltaTime);
        const vector = (value) => [value.x, value.y, value.z];
        self.postMessage({
          type: 'frame',
          transform: {
            position: vector(behavior.position),
            rotation: vector(behavior.rotation),
            scale: vector(behavior.scale),
          },
        });
      } catch (error) {
        self.postMessage({ type: 'error', message: String(error) });
        behavior = undefined;
      }
    };
  `

  const blobUrl = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }))
  const worker = new Worker(blobUrl)

  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      worker.terminate()
      URL.revokeObjectURL(blobUrl)
      reject(new Error('Behavior initialization timed out'))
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
        reject(new Error(event.data.message ?? 'Behavior initialization failed'))
      }
    }
    worker.onerror = (event) => {
      window.clearTimeout(timeout)
      worker.terminate()
      URL.revokeObjectURL(blobUrl)
      reject(new Error(event.message || 'Behavior failed to compile'))
    }
  })
}
