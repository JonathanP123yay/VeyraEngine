import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import type { RunState } from '../types'

type Props = {
  runState: RunState
  onCollect: (count: number) => void
  onTime: (time: number) => void
  onEnd: (state: 'Won' | 'Lost') => void
  restartKey: number
}

export default function GameViewport({ runState, onCollect, onTime, onEnd, restartKey }: Props) {
  const mountRef = useRef<HTMLDivElement>(null)
  const stateRef = useRef(runState)

  useEffect(() => { stateRef.current = runState }, [runState])

  useEffect(() => {
    let disposed = false
    let frame = 0
    let world: RAPIER.World | null = null
    let renderer: THREE.WebGLRenderer | null = null
    let playerBody: RAPIER.RigidBody | null = null

    async function start() {
      await RAPIER.init()
      if (disposed || !mountRef.current) return

      const mount = mountRef.current
      const scene = new THREE.Scene()
      scene.background = new THREE.Color('#10162a')
      scene.fog = new THREE.Fog('#10162a', 16, 28)

      const camera = new THREE.OrthographicCamera(-8, 8, 4.5, -4.5, 0.1, 100)
      camera.position.set(0, 2, 16)
      camera.lookAt(0, 0, 0)

      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
      renderer.setSize(mount.clientWidth, mount.clientHeight)
      mount.appendChild(renderer.domElement)

      const grid = new THREE.GridHelper(16, 16, '#253057', '#253057')
      grid.position.y = -4.35
      grid.rotation.x = Math.PI / 2
      scene.add(grid)

      const ambient = new THREE.HemisphereLight('#f8fbff', '#253057', 2.2)
      scene.add(ambient)
      const key = new THREE.DirectionalLight('#f7e04b', 2.4)
      key.position.set(-4, 8, 8)
      scene.add(key)

      world = new RAPIER.World({ x: 0.0, y: 0.0, z: 0.0 })
      const floor = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -4.1, 0))
      world.createCollider(RAPIER.ColliderDesc.cuboid(8, 0.25, 1), floor)

      const floorMesh = new THREE.Mesh(
        new THREE.BoxGeometry(16, 0.5, 1),
        new THREE.MeshStandardMaterial({ color: '#253057', roughness: 0.78 }),
      )
      floorMesh.position.set(0, -4.1, 0)
      scene.add(floorMesh)

      const playerMesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.9, 0.9, 0.9),
        new THREE.MeshStandardMaterial({ color: '#19d3f0', roughness: 0.35, metalness: 0.08 }),
      )
      scene.add(playerMesh)
      const player = world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(0, 0, 0)
          .setLinearDamping(0.9),
      )
      world.createCollider(RAPIER.ColliderDesc.cuboid(0.45, 0.45, 0.45).setRestitution(0.15), player)
      playerBody = player

      const crystalPositions = [
        [-5.8, 1.6], [-3.2, -1.8], [0.4, 2.4], [3.7, -1.2], [6.0, 1.8],
      ]
      const crystals: { body: RAPIER.RigidBody; mesh: THREE.Mesh }[] = []
      for (const [x, y] of crystalPositions) {
        const crystalBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x, y, 0))
        world.createCollider(RAPIER.ColliderDesc.cuboid(0.42, 0.42, 0.42), crystalBody)
        const crystal = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.48, 0),
          new THREE.MeshStandardMaterial({
            color: '#f7e04b',
            emissive: '#b79432',
            emissiveIntensity: 0.45,
            roughness: 0.28,
          }),
        )
        crystal.position.set(x, y, 0)
        scene.add(crystal)
        crystals.push({ body: crystalBody, mesh: crystal })
      }

      const keys = new Set<string>()
      const keyDown = (event: KeyboardEvent) => keys.add(event.key.toLowerCase())
      const keyUp = (event: KeyboardEvent) => keys.delete(event.key.toLowerCase())
      window.addEventListener('keydown', keyDown)
      window.addEventListener('keyup', keyUp)

      let collected = 0
      let remaining = 45
      let hudTimer = 0
      let spin = 0

      function resetRun() {
        collected = 0
        remaining = 45
        onCollect(0)
        onTime(45)
        playerBody?.setTranslation({ x: 0, y: 0, z: 0 }, true)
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
          const speed = 7
          let vx = 0
          let vy = 0
          if (keys.has('a') || keys.has('arrowleft')) vx -= speed
          if (keys.has('d') || keys.has('arrowright')) vx += speed
          if (keys.has('w') || keys.has('arrowup')) vy += speed
          if (keys.has('s') || keys.has('arrowdown')) vy -= speed
          if (vx !== 0 || vy !== 0) {
            const position = playerBody.translation()
            const x = Math.max(-7.2, Math.min(7.2, position.x + vx * delta))
            const y = Math.max(-3.5, Math.min(3.5, position.y + vy * delta))
            playerBody.setTranslation({ x, y, z: 0 }, true)
          }

          remaining -= delta
          hudTimer += delta
          if (hudTimer > 0.1) {
            onTime(Math.max(0, remaining))
            hudTimer = 0
          }

          if (remaining <= 0) {
            onEnd('Lost')
          }

          const position = playerBody.translation()
          for (const item of crystals) {
            if (!item.mesh.visible) continue
            const crystalPosition = item.body.translation()
            if (Math.hypot(position.x - crystalPosition.x, position.y - crystalPosition.y) < 0.85) {
              item.mesh.visible = false
              collected += 1
              onCollect(collected)
              if (collected >= crystals.length) onEnd('Won')
            }
          }
        }

        spin += delta
        const position = playerBody?.translation()
        if (position) {
          playerMesh.position.set(position.x, position.y, position.z)
          playerMesh.rotation.y = spin * 0.8
        }
        for (const item of crystals) {
          if (item.mesh.visible) {
            item.mesh.rotation.y += delta * 1.8
            item.mesh.position.y += Math.sin(spin * 2 + item.mesh.position.x) * delta * 0.08
          }
        }
        renderer?.render(scene, camera)
      }
      animate()

      const resize = () => {
        if (!renderer || !mount) return
        renderer.setSize(mount.clientWidth, mount.clientHeight)
      }
      window.addEventListener('resize', resize)

      ;(mount as HTMLDivElement & { __veyraCleanup?: () => void }).__veyraCleanup = () => {
        window.removeEventListener('resize', resize)
        window.removeEventListener('keydown', keyDown)
        window.removeEventListener('keyup', keyUp)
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
      world?.free()
    }
  }, [restartKey, onCollect, onTime, onEnd])

  return <div className="game-viewport" ref={mountRef} aria-label="Game viewport" />
}
