import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { isRenderableObject } from '../types'
import type { ProjectDimension, RunState, SceneObject } from '../types'
import { createObjectScriptWorker, createPlayerScriptWorker, type MovementBasis, type ScriptTransform } from '../lib/script-runtime'

type Props = {
  runState: RunState
  onCollect: (count: number) => void
  onTime: (time: number) => void
  onEnd: (state: 'Won' | 'Lost') => void
  onScriptError: (message: string) => void
  restartKey: number
  objects: SceneObject[]
  dimension: ProjectDimension
  duration: number
  goalCount: number
  script: string
  selectedId: string
  viewMode: 'Scene' | 'Game'
  activeTool: 'Move' | 'Rotate' | 'Scale'
  onSelect: (id: string) => void
  onTransform: (id: string, patch: Partial<Pick<SceneObject, 'position' | 'rotation' | 'scale'>>) => void
  showGrid: boolean
}

export default function GameViewport({
  runState, onCollect, onTime, onEnd, onScriptError, restartKey, objects, dimension, duration, goalCount,
  script, selectedId, viewMode, activeTool, onSelect, onTransform, showGrid,
}: Props) {
  const mountRef = useRef<HTMLDivElement>(null)
  const stateRef = useRef(runState)
  const selectedRef = useRef(selectedId)

  useEffect(() => { stateRef.current = runState }, [runState])
  useEffect(() => { selectedRef.current = selectedId }, [selectedId])

  useEffect(() => {
    let disposed = false
    let frame = 0
    let world: RAPIER.World | null = null
    let renderer: THREE.WebGLRenderer | null = null
    let playerBody: RAPIER.RigidBody | null = null
    let scriptWorker: Worker | null = null
    const behaviorWorkers = new Map<string, { worker: Worker; pending: boolean; timeout: number; name: string }>()
    let scriptStepPending = false
    let scriptMovement: { x: number; y: number; z: number } | null = null
    let scriptStepTimeout = 0
    let runEnded = false

    async function start() {
      await RAPIER.init()
      if (disposed || !mountRef.current) return

      const mount = mountRef.current
      const scene = new THREE.Scene()
      scene.background = null
      scene.fog = null

      const initialAspect = mount.clientWidth / Math.max(1, mount.clientHeight)
      const camera: THREE.Camera = dimension === '3D'
        ? new THREE.PerspectiveCamera(55, initialAspect, 0.1, 500)
        : new THREE.OrthographicCamera(-4.5 * initialAspect, 4.5 * initialAspect, 4.5, -4.5, 0.1, 100)
      const cameraTarget = new THREE.Vector3()
      let orbitTheta = 0
      let orbitPhi = 1
      let orbitRadius = 18
      const updateOrbitCamera = () => {
        if (!(camera instanceof THREE.PerspectiveCamera)) return
        camera.position.set(
          cameraTarget.x + orbitRadius * Math.sin(orbitPhi) * Math.sin(orbitTheta),
          cameraTarget.y + orbitRadius * Math.cos(orbitPhi),
          cameraTarget.z + orbitRadius * Math.sin(orbitPhi) * Math.cos(orbitTheta),
        )
        camera.lookAt(cameraTarget)
      }
      if (camera instanceof THREE.PerspectiveCamera) {
        const cameraObject = objects.find((object) => object.kind === 'Camera' && object.visible)
        const cameraPosition = cameraObject?.position ?? [0, 3, 10]
        const cameraOffset = new THREE.Vector3(...cameraPosition).sub(cameraTarget)
        orbitRadius = Math.max(4, cameraOffset.length())
        orbitPhi = Math.acos(THREE.MathUtils.clamp(cameraOffset.y / orbitRadius, -1, 1))
        orbitTheta = Math.atan2(cameraOffset.x, cameraOffset.z)
        updateOrbitCamera()
      } else {
        camera.position.set(0, 2, 16)
        camera.lookAt(0, 0, 0)
      }

      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
      renderer.setClearColor(0x000000, 0)
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
      renderer.setSize(mount.clientWidth, mount.clientHeight)
      mount.appendChild(renderer.domElement)

      const grid = new THREE.GridHelper(16, 16, '#253057', '#253057')
      grid.position.y = dimension === '3D' ? -4.1 : -4.35
      if (dimension !== '3D') grid.rotation.x = Math.PI / 2
      scene.add(grid)

      const ambient = new THREE.HemisphereLight('#f8fbff', '#253057', 2.2)
      scene.add(ambient)
      const key = new THREE.DirectionalLight('#f7e04b', 2.4)
      key.position.set(-4, 8, 8)
      scene.add(key)

      world = new RAPIER.World({ x: 0.0, y: 0.0, z: 0.0 })
      const floor = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -4.1, 0))
      const floorDepth = dimension === '3D' ? 16 : 1
      world.createCollider(RAPIER.ColliderDesc.cuboid(8, 0.25, floorDepth / 2), floor)

      const floorMesh = new THREE.Mesh(
        new THREE.BoxGeometry(16, 0.5, floorDepth),
        new THREE.MeshStandardMaterial({ color: '#253057', roughness: 0.78 }),
      )
      floorMesh.position.set(0, -4.1, 0)
      scene.add(floorMesh)

      const createRenderableMesh = (object: SceneObject, fallbackColor: string): THREE.Object3D => {
        if (object.imageData && object.kind === 'Sprite') {
          return new THREE.Sprite(new THREE.SpriteMaterial({
            map: new THREE.TextureLoader().load(object.imageData),
            color: object.color ?? fallbackColor,
          }))
        }
        const geometry = object.kind === 'Sphere'
          ? new THREE.SphereGeometry(0.5, 24, 16)
          : object.kind === 'Cylinder'
            ? new THREE.CylinderGeometry(0.5, 0.5, 1, 20)
            : new THREE.BoxGeometry(0.9, 0.9, 0.9)
        return new THREE.Mesh(
          geometry,
          new THREE.MeshStandardMaterial({
            color: object.color ?? fallbackColor,
            roughness: 0.4,
            metalness: dimension === '3D' ? 0.08 : 0,
          }),
        )
      }
      const playerObject = objects.find((object) =>
        isRenderableObject(object) && object.role === 'player' && object.visible) ??
        (dimension === '3D'
          ? undefined
          : objects.find((object) => isRenderableObject(object) && object.role !== 'collectible' && object.visible))
      const playerStart = playerObject?.position ?? [0, 0, 0]
      const playerMesh: THREE.Object3D = playerObject
        ? createRenderableMesh(playerObject, '#19d3f0')
        : new THREE.Mesh(
          new THREE.BoxGeometry(0.9, 0.9, 0.9),
          new THREE.MeshStandardMaterial({ color: '#19d3f0', roughness: 0.35, metalness: 0.08 }),
        )
      if (playerObject) playerMesh.userData.objectId = playerObject.id
      playerMesh.rotation.set(...(playerObject?.rotation ?? [0, 0, 0]))
      const playerScale: [number, number, number] = playerObject?.scale ?? [1, 1, 1]
      const spriteScale = playerObject?.imageData ? 0.9 : 1
      playerMesh.scale.set(
        spriteScale * playerScale[0],
        spriteScale * playerScale[1],
        playerScale[2],
      )
      scene.add(playerMesh)
      const objectMeshes = new Map<string, THREE.Object3D>()
      const objectBodies = new Map<string, RAPIER.RigidBody>()
      if (playerObject) objectMeshes.set(playerObject.id, playerMesh)
      for (const object of objects) {
        if (object.id === playerObject?.id || object.role === 'collectible' || object.kind === 'Script' || !object.visible) continue
        let mesh: THREE.Object3D
        if (isRenderableObject(object)) {
          mesh = createRenderableMesh(object, '#7a5cf0')
        } else if (object.kind === 'Light') {
          mesh = new THREE.PointLight(object.color ?? '#f7e04b', 18, 8)
          mesh.add(new THREE.Mesh(
            new THREE.SphereGeometry(0.18, 16, 12),
            new THREE.MeshBasicMaterial({ color: object.color ?? '#f7e04b' }),
          ))
        } else if (object.kind === 'Camera') {
          mesh = new THREE.Mesh(
            new THREE.ConeGeometry(0.35, 0.7, 4),
            new THREE.MeshBasicMaterial({ color: '#b7c8df', wireframe: true }),
          )
        } else {
          mesh = new THREE.Mesh(
            new THREE.SphereGeometry(0.28, 12, 8),
            new THREE.MeshStandardMaterial({ color: object.color ?? '#f037a5', wireframe: true }),
          )
        }
        mesh.position.set(...object.position)
        mesh.rotation.set(...(object.rotation ?? [0, 0, 0]))
        mesh.scale.set(...(object.scale ?? [1, 1, 1]))
        mesh.visible = viewMode === 'Scene' && object.visible
        mesh.userData.objectId = object.id
        scene.add(mesh)
        objectMeshes.set(object.id, mesh)
      }
      const player = world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(playerStart[0], playerStart[1], playerStart[2])
          .setLinearDamping(0.9),
      )
      world.createCollider(RAPIER.ColliderDesc.cuboid(0.45, 0.45, 0.45).setRestitution(0.15), player)
      playerBody = player
      if (playerObject) objectBodies.set(playerObject.id, player)

      const collectibleObjects = objects
        .filter((object) => isRenderableObject(object) && object.role === 'collectible' && object.visible)
        .slice(0, goalCount > 0 ? goalCount : undefined)
      const crystals: { body: RAPIER.RigidBody; mesh: THREE.Mesh; scripted: boolean }[] = []
      for (let index = 0; index < collectibleObjects.length; index += 1) {
        const object = collectibleObjects[index]
        const [x, y, z] = object.position
        const crystalBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x, y, z))
        world.createCollider(RAPIER.ColliderDesc.cuboid(0.42, 0.42, 0.42), crystalBody)
        objectBodies.set(object.id, crystalBody)
        const crystal = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.48, 0),
          new THREE.MeshStandardMaterial({
            color: object.color ?? '#f7e04b',
            emissive: '#b79432',
            emissiveIntensity: 0.45,
            roughness: 0.28,
          }),
        )
        crystal.position.set(x, y, z)
        scene.add(crystal)
        crystal.userData.objectId = object.id
        objectMeshes.set(object.id, crystal)
        crystals.push({ body: crystalBody, mesh: crystal, scripted: Boolean(object.behavior?.trim()) })
      }

      for (const objectMesh of objectMeshes.values()) {
        const selection = new THREE.BoxHelper(objectMesh, '#19d3f0')
        scene.add(selection)
        objectMesh.userData.selectionHelper = selection
      }

      const raycaster = new THREE.Raycaster()
      const pointer = new THREE.Vector2()
      const dragPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0)
      const dragPoint = new THREE.Vector3()
      let dragging: { id: string; mesh: THREE.Object3D } | undefined
      let orbiting = false
      const pointerDown = (event: PointerEvent) => {
        if (!renderer) return
        if (dimension === '3D' && stateRef.current === 'Running' && event.button === 2) {
          orbiting = true
          event.preventDefault()
          return
        }
        if (viewMode !== 'Scene' || stateRef.current !== 'Title') return
        if (dimension === '3D' && (event.button === 2 || event.altKey)) {
          orbiting = true
          event.preventDefault()
          return
        }
        const bounds = renderer.domElement.getBoundingClientRect()
        pointer.set(
          ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
          -((event.clientY - bounds.top) / bounds.height) * 2 + 1,
        )
        raycaster.setFromCamera(pointer, camera)
        const hit = raycaster.intersectObjects([...objectMeshes.values()], true)[0]
        if (!hit) return
        let target: THREE.Object3D | null = hit.object
        while (target && !target.userData.objectId) target = target.parent
        const id = target?.userData.objectId as string | undefined
        const mesh = id ? objectMeshes.get(id) : undefined
        if (id && mesh) {
          onSelect(id)
          const cameraDirection = new THREE.Vector3()
          camera.getWorldDirection(cameraDirection)
          dragPlane.setFromNormalAndCoplanarPoint(cameraDirection, mesh.position)
          dragging = { id, mesh }
        }
      }
      const pointerMove = (event: PointerEvent) => {
        if (orbiting && camera instanceof THREE.PerspectiveCamera) {
          orbitTheta -= event.movementX * 0.006
          orbitPhi = Math.max(0.15, Math.min(Math.PI - 0.15, orbitPhi + event.movementY * 0.006))
          updateOrbitCamera()
          return
        }
        if (!dragging || !renderer) return
        const bounds = renderer.domElement.getBoundingClientRect()
        pointer.set(
          ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
          -((event.clientY - bounds.top) / bounds.height) * 2 + 1,
        )
        raycaster.setFromCamera(pointer, camera)
        if (raycaster.ray.intersectPlane(dragPlane, dragPoint)) {
          if (activeTool === 'Move') {
            dragging.mesh.position.set(dragPoint.x, dragPoint.y, dragging.mesh.position.z)
          } else if (activeTool === 'Rotate') {
            dragging.mesh.rotation.z += event.movementX * 0.01
          } else {
            const factor = Math.max(0.1, 1 - event.movementY * 0.01)
            dragging.mesh.scale.multiplyScalar(factor)
          }
        }
      }
      const pointerUp = () => {
        orbiting = false
        if (dragging) {
          onTransform(dragging.id, {
            position: [dragging.mesh.position.x, dragging.mesh.position.y, dragging.mesh.position.z],
            rotation: [dragging.mesh.rotation.x, dragging.mesh.rotation.y, dragging.mesh.rotation.z],
            scale: [dragging.mesh.scale.x, dragging.mesh.scale.y, dragging.mesh.scale.z],
          })
          dragging = undefined
        }
      }
      const wheel = (event: WheelEvent) => {
        if (dimension !== '3D' || !(camera instanceof THREE.PerspectiveCamera)) return
        orbitRadius = Math.max(4, Math.min(60, orbitRadius + event.deltaY * 0.01))
        updateOrbitCamera()
      }
      const preventContextMenu = (event: MouseEvent) => event.preventDefault()
      renderer.domElement.addEventListener('pointerdown', pointerDown)
      renderer.domElement.addEventListener('contextmenu', preventContextMenu)
      renderer.domElement.addEventListener('wheel', wheel, { passive: true })
      window.addEventListener('pointermove', pointerMove)
      window.addEventListener('pointerup', pointerUp)

      const keys = new Set<string>()
      const keyDown = (event: KeyboardEvent) => {
        const key = event.key.toLowerCase()
        keys.add(key)
        if (dimension === '3D' && stateRef.current === 'Running' &&
          [' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) {
          event.preventDefault()
        }
      }
      const keyUp = (event: KeyboardEvent) => keys.delete(event.key.toLowerCase())
      const readAxes = () => ({
        Horizontal: Number(keys.has('d') || keys.has('arrowright')) - Number(keys.has('a') || keys.has('arrowleft')),
        Vertical: Number(keys.has('w') || keys.has('arrowup')) - Number(keys.has('s') || keys.has('arrowdown')),
        Altitude: Number(keys.has(' ')) - Number(keys.has('shift')),
      })
      const readMovementBasis = (): MovementBasis => {
        const forward = camera.getWorldDirection(new THREE.Vector3()).normalize()
        const right = new THREE.Vector3().crossVectors(forward, camera.up).normalize()
        return {
          right: { x: right.x, y: right.y, z: right.z },
          forward: { x: forward.x, y: forward.y, z: forward.z },
        }
      }
      window.addEventListener('keydown', keyDown)
      window.addEventListener('keyup', keyUp)

      if (!playerObject?.behavior?.trim()) {
        createPlayerScriptWorker(script, dimension).then((worker) => {
          if (disposed) {
            worker.terminate()
            return
          }
          scriptWorker = worker
          worker.onmessage = (event: MessageEvent<{ type: string; message?: string; movement?: { x: number; y: number; z: number } }>) => {
            window.clearTimeout(scriptStepTimeout)
            scriptStepPending = false
            if (event.data.type === 'frame' && event.data.movement) {
              scriptMovement = event.data.movement
            } else if (event.data.type === 'error') {
              scriptWorker?.terminate()
              scriptWorker = null
              onScriptError(event.data.message ?? 'Script runtime error')
            }
          }
          worker.onerror = (event) => {
            scriptWorker?.terminate()
            scriptWorker = null
            window.clearTimeout(scriptStepTimeout)
            onScriptError(event.message || 'Script worker failed')
          }
        }).catch((error: unknown) => {
          if (!disposed) onScriptError(error instanceof Error ? error.message : 'Script worker failed')
        })
      }

      const isFiniteVector = (vector: unknown): vector is [number, number, number] =>
        Array.isArray(vector) && vector.length === 3 &&
        vector.every((value) => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 10000)
      for (const object of objects) {
        if (!object.visible || object.kind === 'Script' || !object.behavior?.trim()) continue
        const transform: ScriptTransform = {
          position: object.position,
          rotation: object.rotation ?? [0, 0, 0],
          scale: object.scale ?? [1, 1, 1],
        }
        createObjectScriptWorker(object.behavior, transform, dimension).then((worker) => {
          if (disposed) {
            worker.terminate()
            return
          }
          const behavior = { worker, pending: false, timeout: 0, name: object.name }
          behaviorWorkers.set(object.id, behavior)
          worker.onmessage = (event: MessageEvent<{ type: string; message?: string; transform?: ScriptTransform }>) => {
            window.clearTimeout(behavior.timeout)
            behavior.pending = false
            if (event.data.type === 'error') {
              worker.terminate()
              behaviorWorkers.delete(object.id)
              onScriptError(`${object.name}: ${event.data.message ?? 'Behavior runtime error'}`)
              return
            }
            const next = event.data.transform
            if (event.data.type !== 'frame' || !next ||
              !isFiniteVector(next.position) || !isFiniteVector(next.rotation) || !isFiniteVector(next.scale)) {
              worker.terminate()
              behaviorWorkers.delete(object.id)
              onScriptError(`${object.name}: behavior returned an invalid transform`)
              return
            }
            const mesh = objectMeshes.get(object.id)
            if (!mesh) return
            mesh.position.set(...next.position)
            mesh.rotation.set(...next.rotation)
            mesh.scale.set(...next.scale)
            objectBodies.get(object.id)?.setTranslation(
              { x: next.position[0], y: next.position[1], z: next.position[2] },
              true,
            )
          }
          worker.onerror = (event) => {
            window.clearTimeout(behavior.timeout)
            worker.terminate()
            behaviorWorkers.delete(object.id)
            onScriptError(`${object.name}: ${event.message || 'behavior worker failed'}`)
          }
        }).catch((error: unknown) => {
          if (!disposed) {
            onScriptError(`${object.name}: ${error instanceof Error ? error.message : 'behavior failed to compile'}`)
          }
        })
      }

      let collected = 0
      let remaining = duration
      const playableCollectibles = crystals.length
      const targetCount = Math.min(goalCount, playableCollectibles)
      let hudTimer = 0
      let spin = 0

      function resetRun() {
        collected = 0
        remaining = duration
        runEnded = false
        onCollect(0)
        onTime(duration)
        playerBody?.setTranslation({ x: playerStart[0], y: playerStart[1], z: playerStart[2] }, true)
        playerBody?.setLinvel({ x: 0, y: 0, z: 0 }, true)
        for (const item of crystals) {
          item.mesh.visible = true
        }
      }

      resetRun()

      const clock = new THREE.Clock()
      const animate = () => {
        if (disposed) return
        const delta = Math.min(clock.getDelta(), 0.033)
        frame = requestAnimationFrame(animate)

        if (stateRef.current === 'Running' && playerBody) {
          const axes = readAxes()
          const movementBasis = readMovementBasis()
          if (scriptMovement) {
            const position = playerBody.translation()
            const x = Math.max(-7.2, Math.min(7.2, position.x + scriptMovement.x))
            const y = dimension === '3D'
              ? Math.max(-3.5, Math.min(7.2, position.y + scriptMovement.y))
              : Math.max(-3.5, Math.min(3.5, position.y + scriptMovement.y))
            const z = dimension === '3D'
              ? Math.max(-7.2, Math.min(7.2, position.z + (scriptMovement.z ?? 0)))
              : 0
            playerBody.setTranslation({ x, y, z }, true)
            scriptMovement = null
          }
          if (scriptWorker && !scriptStepPending) {
            scriptStepPending = true
            scriptWorker.postMessage({
              axes,
              movementBasis,
              deltaTime: delta,
            })
            scriptStepTimeout = window.setTimeout(() => {
              if (!scriptStepPending) return
              scriptWorker?.terminate()
              scriptWorker = null
              scriptStepPending = false
              onScriptError('Script update timed out and was stopped')
            }, 250)
          }

          for (const [id, behavior] of behaviorWorkers) {
            if (behavior.pending) continue
            behavior.pending = true
            behavior.timeout = window.setTimeout(() => {
              if (!behavior.pending) return
              behavior.worker.terminate()
              behaviorWorkers.delete(id)
              onScriptError(`${behavior.name}: behavior update timed out and was stopped`)
            }, 250)
            behavior.worker.postMessage({ axes, movementBasis, deltaTime: delta })
          }

          if (duration > 0) {
            remaining -= delta
            hudTimer += delta
            if (hudTimer > 0.1) {
              onTime(Math.max(0, remaining))
              hudTimer = 0
            }
          }

          if (duration > 0 && remaining <= 0 && !runEnded) {
            runEnded = true
            onEnd('Lost')
          }

          const position = playerBody.translation()
          for (const item of crystals) {
            if (!item.mesh.visible) continue
            const crystalPosition = item.body.translation()
            const distance = dimension === '3D'
              ? Math.hypot(position.x - crystalPosition.x, position.y - crystalPosition.y, position.z - crystalPosition.z)
              : Math.hypot(position.x - crystalPosition.x, position.y - crystalPosition.y)
            if (distance < 0.85) {
              item.mesh.visible = false
              collected += 1
              onCollect(collected)
              if (targetCount > 0 && collected >= targetCount && !runEnded) {
                runEnded = true
                onEnd('Won')
              }
            }
          }
        }

        spin += delta
        const position = playerBody?.translation()
        if (position && stateRef.current === 'Running') {
          playerMesh.position.set(position.x, position.y, position.z)
          if (!playerObject?.behavior?.trim()) playerMesh.rotation.y = spin * 0.8
          if (dimension === '3D' && camera instanceof THREE.PerspectiveCamera) {
            cameraTarget.set(position.x, position.y, position.z)
            updateOrbitCamera()
          }
        } else if (position && stateRef.current === 'Title') {
          playerMesh.position.set(position.x, position.y, position.z)
        }
        playerMesh.visible = Boolean(playerObject?.visible) &&
          (viewMode === 'Scene' || stateRef.current !== 'Title')
        for (const [id, mesh] of objectMeshes) {
          const object = objects.find((entry) => entry.id === id)
          if (!object) continue
          if (mesh.userData.selectionHelper) {
            const helper = mesh.userData.selectionHelper as THREE.BoxHelper
            helper.update()
            helper.visible = viewMode === 'Scene' && id === selectedRef.current
          }
          if (object.role === 'collectible' || id === playerObject?.id) continue
          mesh.visible = object.visible &&
            (viewMode === 'Scene' || (stateRef.current === 'Running' && object.kind !== 'Camera'))
        }
        grid.visible = viewMode === 'Scene' && showGrid
        for (const item of crystals) {
          if (!item.mesh.visible || item.scripted) continue
          item.mesh.rotation.y += delta * 1.8
          item.mesh.position.y += Math.sin(spin * 2 + item.mesh.position.x) * delta * 0.08
        }
        renderer?.render(scene, camera)
      }
      animate()

      const resize = () => {
        if (!renderer || !mount) return
        const width = Math.max(1, mount.clientWidth)
        const height = Math.max(1, mount.clientHeight)
        const aspect = width / height
        renderer.setSize(width, height)
        if (camera instanceof THREE.PerspectiveCamera) {
          camera.aspect = aspect
          camera.updateProjectionMatrix()
        } else if (camera instanceof THREE.OrthographicCamera) {
          camera.left = -4.5 * aspect
          camera.right = 4.5 * aspect
          camera.updateProjectionMatrix()
        }
      }
      const resizeObserver = new ResizeObserver(resize)
      resizeObserver.observe(mount)
      window.addEventListener('resize', resize)

      ;(mount as HTMLDivElement & { __veyraCleanup?: () => void }).__veyraCleanup = () => {
        resizeObserver.disconnect()
        window.removeEventListener('resize', resize)
        window.removeEventListener('keydown', keyDown)
        window.removeEventListener('keyup', keyUp)
        renderer?.domElement.removeEventListener('pointerdown', pointerDown)
        renderer?.domElement.removeEventListener('contextmenu', preventContextMenu)
        renderer?.domElement.removeEventListener('wheel', wheel)
        window.removeEventListener('pointermove', pointerMove)
        window.removeEventListener('pointerup', pointerUp)
        window.clearTimeout(scriptStepTimeout)
        for (const behavior of behaviorWorkers.values()) {
          window.clearTimeout(behavior.timeout)
          behavior.worker.terminate()
        }
      }
    }

    start()

    return () => {
      disposed = true
      cancelAnimationFrame(frame)
      const mount = mountRef.current
      const cleanup = mount as (HTMLDivElement & { __veyraCleanup?: () => void }) | null
      cleanup?.__veyraCleanup?.()
      if (renderer) {
        renderer.dispose()
        renderer.domElement.remove()
      }
      scriptWorker?.terminate()
      world?.free()
    }
  }, [restartKey, onCollect, onTime, onEnd, onScriptError, objects, dimension, duration, goalCount, script, viewMode, activeTool, onSelect, onTransform, showGrid])

  return (
    <div className="game-viewport" ref={mountRef} aria-label="Game viewport">
      {dimension === '3D' && runState === 'Running' && (
        <div className="flight-controls" aria-label="3D flight controls">
          WASD / arrows: fly · Space: ascend · Shift: descend · Right-drag: look
        </div>
      )}
    </div>
  )
}
