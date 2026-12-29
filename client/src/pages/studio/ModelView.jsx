import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { SVGRenderer } from 'three/addons/renderers/SVGRenderer.js'
import { Minus, Plus, RotateCcw, Layers, Armchair } from 'lucide-react'

function construct(scene, plan, cutaway, furnished) {
  const unit = new THREE.BoxGeometry()
  const colors = new Map()
  const picks = []
  const { width, depth } = plan.plot
  const wallHeight = cutaway ? 1.16 : 2.8
  const step = cutaway ? 4.6 : 3
  for (const [index, floor] of plan.floors.entries()) {
    const level = new THREE.Group()
    level.position.set(-width / 2, index * step, depth / 2)
    scene.add(level)
    // Site x/y are east/north. Three's up axis is Y.
    const box = (x, y, z, w, d, h, color, roomId) => {
      if (Math.min(w, d, h) <= 0) return
      if (!colors.has(color)) colors.set(color, new THREE.MeshLambertMaterial({ color }))
      const mesh = new THREE.Mesh(unit, colors.get(color))
      mesh.position.set(x + w / 2, z + h / 2, -y - d / 2)
      mesh.scale.set(w, h, d)
      if (roomId) {
        mesh.userData.roomId = roomId
        mesh.userData.material = mesh.material
        picks.push(mesh)
      }
      mesh.castShadow = mesh.receiveShadow = true
      level.add(mesh)
      return mesh
    }
    const b = plan.building
    const rooms = plan.rooms.filter((r) => r.floorId === floor.id)
    const hall = b.x + rooms.find((r) => !r.side).width
    const wall = '#faf8f1',
      trim = '#405368',
      wood = '#b4815b',
      glass = '#89cce7'
    box(b.x - 0.13, b.y - 0.13, -0.2, b.width + 0.26, b.height + 0.26, 0.2, '#d9d4cc')
    box(hall, b.y, 0, 1.2, b.height, 0.018, '#e5d6c1')
    box(hall, b.y + b.height - 0.075, 0, 1.2, 0.15, wallHeight, wall)
    if (floor.id === 'floor-1') {
      box(hall, b.y - 0.075, 0, 0.15, 0.15, wallHeight, wall)
      box(hall + 1.05, b.y - 0.075, 0, 0.15, 0.15, wallHeight, wall)
      box(hall + 0.15, b.y - 0.075, 2.1, 0.9, 0.15, wallHeight - 2.1, wall)
      box(hall + 0.15, b.y, 0, 0.055, 0.9, Math.min(wallHeight, 2.1), wood)
      box(hall - 0.18, b.y - 0.98, -0.19, 1.56, 0.85, 0.14, '#8897a0')
      if (plan.requirements.parking) box(width - 3.8, 0.4, -0.2, 2.5, 5, 0.08, '#a9b6be')
    } else box(hall, b.y - 0.075, 0, 1.2, 0.15, wallHeight, wall)
    for (const r of rooms) {
      const x = r.x - floor.offsetX,
        { y, width: w, height: d, id } = r
      const outer = r.side ? x + w : x,
        inner = r.side ? x : x + w
      const mid = y + d / 2
      const wet = /Bathroom|Utility|Kitchen/.test(r.name)
      box(
        x + 0.065,
        y + 0.065,
        0,
        w - 0.13,
        d - 0.13,
        0.02,
        wet ? '#bcd4d4' : /Bedroom/.test(r.name) ? '#e8cda6' : '#f2e5cd',
        id,
      )
      box(x - 0.075, y - 0.075, 0, w + 0.15, 0.15, wallHeight, wall)
      if (Math.abs(y + d - b.y - b.height) < 0.001)
        box(x - 0.075, y + d - 0.075, 0, w + 0.15, 0.15, wallHeight, wall)
      for (const [line, gap] of [
        [outer, 0.6],
        [inner, 0.45],
      ]) {
        box(line - 0.075, y, 0, 0.15, d / 2 - gap, wallHeight, wall)
        box(line - 0.075, mid + gap, 0, 0.15, d / 2 - gap, wallHeight, wall)
        box(line - 0.075, mid - gap, 2.1, 0.15, gap * 2, wallHeight - 2.1, wall)
      }
      box(inner + (r.side ? 0 : -0.9), mid - 0.45, 0.02, 0.9, 0.045, Math.min(wallHeight, 2.08), wood, id)
      box(outer - 0.075, mid - 0.6, 0, 0.15, 1.2, 0.72, wall)
      const glazing = Math.min(wallHeight, 2.1) - 0.72
      box(outer - 0.02, mid - 0.6, 0.72, 0.04, 1.2, glazing, glass)
      for (const dy of [-0.6, 0, 0.57]) box(outer - 0.05, mid + dy, 0.72, 0.1, 0.03, glazing, trim)
      box(outer - 0.09, mid - 0.6, 0.7, 0.18, 1.2, 0.045, trim)
      if (r.name === 'Stairs') {
        for (let i = 0; i < 8; i++)
          for (const lane of [0, 1]) {
            box(
              (r.side ? x + w - 2.45 : x + 0.25) + lane * 1.25,
              y + 0.9 + i * 0.22,
              0.02,
              0.95,
              0.215,
              (lane ? 8 - i : i + 1) * 0.13,
              '#baa998',
              id,
            )
          }
      }
      if (!furnished) continue
      const parts = plan.furniture.filter((f) => f.roomId === id)
      for (const [i, f] of parts.entries()) {
        const fx = f.x - floor.offsetX,
          fy = f.y,
          fw = f.width,
          fd = f.depth
        const piece = (z, h, color) => box(fx, fy, z, fw, fd, h, color, id)
        if (/Bedroom/.test(r.name)) {
          if (i) {
            for (const dx of [0, fw / 2 + 0.02])
              box(fx + dx, fy, 0.49, fw / 2 - 0.02, fd, 0.13, '#fffdf8', id)
          } else {
            piece(0.02, 0.27, wood)
            piece(0.29, 0.2, '#faf7ee')
            box(fx, fy, 0.49, fw, fd * 0.62, 0.05, '#839fa8', id)
            box(fx, fy + fd - 0.08, 0.02, fw, 0.08, 0.8, wood, id)
          }
        } else if (/Living|Lounge/.test(r.name) && !i) {
          piece(0.02, 0.4, '#648a84')
          box(fx, fy + fd - 0.15, 0.42, fw, 0.15, 0.39, '#52746e', id)
          for (const side of [0, fw - 0.14]) box(fx + side, fy, 0.42, 0.14, fd, 0.18, '#648a84', id)
        } else if (wet) {
          const sink = i && /Kitchen/.test(r.name)
          if (!sink) {
            piece(0.02, 0.81, '#d1b89c')
            piece(0.83, 0.05, '#f8fafb')
          }
          if (i) {
            box(fx + 0.05, fy + 0.04, 0.88, fw - 0.1, fd - 0.08, 0.015, '#7597a6', id)
            box(fx + fw / 2, fy + fd - 0.05, 0.88, 0.04, 0.04, 0.22, trim, id)
            box(fx + fw / 2, fy + fd - 0.15, 1.1, 0.04, 0.14, 0.03, trim, id)
          }
        } else {
          piece(0.66, 0.08, wood)
          for (const dx of [0.07, fw - 0.12])
            for (const dy of [0.07, fd - 0.12]) box(fx + dx, fy + dy, 0, 0.05, 0.05, 0.67, trim, id)
        }
      }
    }
  }
  return {
    picks,
    step,
    dispose() {
      unit.dispose()
      colors.forEach((m) => m.dispose())
    },
  }
}

export default function ModelView({ plan, selected, onSelect, affected }) {
  const root = useRef(null),
    view = useRef(null)
  const [cutaway, setCutaway] = useState(true)
  const [furnished, setFurnished] = useState(true)
  useEffect(() => {
    const host = root.current
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('webgl2', { antialias: true, alpha: true })
    const renderer = context
      ? new THREE.WebGLRenderer({ canvas, context, antialias: true, alpha: true })
      : new SVGRenderer()
    if (context) {
      renderer.setPixelRatio(Math.min(2, window.devicePixelRatio))
      renderer.shadowMap.enabled = true
      renderer.shadowMap.type = THREE.PCFSoftShadowMap
    }
    host.append(renderer.domElement)
    const scene = new THREE.Scene()
    scene.add(new THREE.HemisphereLight(0xfffefa, 0xc5dbf4, 1.86))
    const light = new THREE.DirectionalLight(0xfff2df, 2.1)
    light.position.set(-24, 38, 16)
    light.castShadow = true
    const size = Math.max(plan.plot.width, plan.plot.depth)
    Object.assign(light.shadow.camera, { left: -size, right: size, top: size, bottom: -size, far: 140 })
    light.shadow.mapSize.set(1024, 1024)
    light.shadow.bias = -0.00035
    light.shadow.normalBias = 0.018
    scene.add(light)
    const model = construct(scene, plan, cutaway, furnished)
    const changed = new THREE.MeshLambertMaterial({ color: '#65cbb1' })
    const highlight = new THREE.MeshLambertMaterial({ color: '#559cff' })
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 500)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.minZoom = 0.55
    controls.maxZoom = 5
    controls.maxPolarAngle = Math.PI * 0.49
    const parkingDepth =
      plan.requirements.parking && plan.floors.some((f) => f.id === 'floor-1') ? plan.building.y - 0.4 : 0
    controls.target.set(
      0,
      ((plan.floors.length - 1) * model.step) / 2 + 0.6,
      (parkingDepth - plan.building.y + 1.2) / 2,
    )
    camera.position.copy(controls.target).add(new THREE.Vector3(30, 42, 44))
    controls.update()
    controls.saveState()
    const render = () => {
      renderer.render(scene, camera)
      if (!context) renderer.domElement.style.background = 'transparent'
    }
    const resize = () => {
      const w = host.clientWidth,
        h = host.clientHeight
      if (!w || !h) return
      const span = Math.hypot(plan.building.width, plan.building.height + parkingDepth) * 1.12
      const height = Math.max((span * h) / w, span * 0.78 + (plan.floors.length - 1) * model.step)
      Object.assign(camera, {
        left: (-height * w) / h / 2,
        right: (height * w) / h / 2,
        top: height / 2,
        bottom: -height / 2,
      })
      camera.updateProjectionMatrix()
      renderer.setSize(w, h)
      render()
    }
    const observer = new ResizeObserver(resize)
    observer.observe(host)
    controls.addEventListener('change', render)
    view.current = {
      select(id, affectedIds) {
        model.picks.forEach((m) => {
          m.material = m.userData.roomId === id ? highlight : affectedIds?.includes(m.userData.roomId) ? changed : m.userData.material
        })
        render()
      },
      zoom(factor) {
        camera.zoom = Math.min(5, Math.max(0.55, camera.zoom * factor))
        camera.updateProjectionMatrix()
        render()
      },
      reset() {
        controls.reset()
        render()
      },
    }
    let down
    function start(e) {
      down = [e.clientX, e.clientY]
    }
    function pick(e) {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return
      const b = host.getBoundingClientRect(),
        ray = new THREE.Raycaster()
      ray.setFromCamera(
        { x: (2 * (e.clientX - b.left)) / b.width - 1, y: 1 - (2 * (e.clientY - b.top)) / b.height },
        camera,
      )
      const hit = ray.intersectObjects(model.picks, false)[0]
      if (hit) onSelect(hit.object.userData.roomId)
    }
    host.addEventListener('pointerdown', start)
    host.addEventListener('pointerup', pick)
    resize()
    return () => {
      observer.disconnect()
      controls.dispose()
      host.removeEventListener('pointerdown', start)
      host.removeEventListener('pointerup', pick)
      model.dispose()
      highlight.dispose()
      changed.dispose()
      light.shadow.dispose()
      renderer.dispose?.()
      renderer.domElement.remove()
    }
  }, [plan, cutaway, furnished, onSelect])
  useEffect(() => {
    view.current.select(selected, affected)
  }, [selected, plan, cutaway, furnished, onSelect, affected])
  return (
    <div className="studio-model">
      <div
        ref={root}
        className="model-stage"
        aria-label="3D floor model. Drag to orbit and scroll to zoom."
      />
      <div className="model-tools glass">
        <button aria-label="Zoom out" onClick={() => view.current.zoom(0.8)}>
          <Minus />
        </button>
        <button aria-label="Zoom in" onClick={() => view.current.zoom(1.25)}>
          <Plus />
        </button>
        <button aria-label="Reset camera" onClick={() => view.current.reset()}>
          <RotateCcw />
        </button>
        <button
          aria-pressed={cutaway}
          title="Switch between cutaway and 2.8 m walls"
          onClick={() => setCutaway(!cutaway)}
        >
          <Layers />
          Cutaway
        </button>
        <button aria-label="Furniture" aria-pressed={furnished} onClick={() => setFurnished(!furnished)}>
          <Armchair />
        </button>
      </div>
    </div>
  )
}
