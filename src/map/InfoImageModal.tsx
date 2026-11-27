import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { MapInfoImage } from '../types'

const MIN_ZOOM = 1
const MAX_ZOOM = 6
const WHEEL_ZOOM_FACTOR = 1.08
const DOUBLE_CLICK_ZOOM_STEPS = [2.5, 4, 6]

type View = { scale: number; x: number; y: number }

function clampScale(value: number) {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value))
}

function clampPan(view: View, width: number, height: number): View {
  if (view.scale <= 1) return { scale: 1, x: 0, y: 0 }

  const scaledW = width * view.scale
  const scaledH = height * view.scale
  const minX = Math.min(0, width - scaledW)
  const minY = Math.min(0, height - scaledH)

  return {
    scale: view.scale,
    x: Math.min(0, Math.max(minX, view.x)),
    y: Math.min(0, Math.max(minY, view.y)),
  }
}

function zoomAtPoint(view: View, nextScale: number, pointX: number, pointY: number, width: number, height: number): View {
  const scale = clampScale(nextScale)
  if (scale === view.scale) return view
  if (scale <= 1) return { scale: 1, x: 0, y: 0 }

  // Keep the image point under the cursor fixed while scaling.
  const imageX = (pointX - view.x) / view.scale
  const imageY = (pointY - view.y) / view.scale
  return clampPan({ scale, x: pointX - imageX * scale, y: pointY - imageY * scale }, width, height)
}

export function InfoImageModal(props: { image: MapInfoImage; onClose: () => void }) {
  const [view, setView] = useState<View>({ scale: 1, x: 0, y: 0 })
  const [dragging, setDragging] = useState(false)
  const viewportRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef(view)
  const sizeRef = useRef({ width: 0, height: 0 })
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; originX: number; originY: number } | null>(null)

  viewRef.current = view

  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport) return

    const updateSize = () => {
      sizeRef.current = { width: viewport.clientWidth, height: viewport.clientHeight }
      setView((current) => clampPan(current, sizeRef.current.width, sizeRef.current.height))
    }
    updateSize()

    const observer = new ResizeObserver(updateSize)
    observer.observe(viewport)

    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const rect = viewport.getBoundingClientRect()
      const pointX = event.clientX - rect.left
      const pointY = event.clientY - rect.top
      const { width, height } = sizeRef.current
      const current = viewRef.current

      // Pinch (ctrl/meta) or intentional zoom gestures scale toward the cursor.
      // Plain two-finger/mouse wheel pans when already zoomed.
      if (event.ctrlKey || event.metaKey) {
        const factor = event.deltaY > 0 ? 1 / WHEEL_ZOOM_FACTOR : WHEEL_ZOOM_FACTOR
        const next = zoomAtPoint(current, current.scale * factor, pointX, pointY, width, height)
        viewRef.current = next
        setView(next)
        return
      }

      if (current.scale <= 1) return
      const next = clampPan(
        { ...current, x: current.x - event.deltaX, y: current.y - event.deltaY },
        width,
        height,
      )
      viewRef.current = next
      setView(next)
    }

    viewport.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      observer.disconnect()
      viewport.removeEventListener('wheel', onWheel)
    }
  }, [])

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || viewRef.current.scale <= 1) return
    const viewport = viewportRef.current
    if (!viewport) return
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: viewRef.current.x,
      originY: viewRef.current.y,
    }
    viewport.setPointerCapture(event.pointerId)
    setDragging(true)
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const { width, height } = sizeRef.current
    const next = clampPan(
      {
        scale: viewRef.current.scale,
        x: drag.originX + (event.clientX - drag.startX),
        y: drag.originY + (event.clientY - drag.startY),
      },
      width,
      height,
    )
    viewRef.current = next
    setView(next)
  }

  function endDrag(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    dragRef.current = null
    setDragging(false)
    try {
      viewportRef.current?.releasePointerCapture(event.pointerId)
    } catch {
      // Pointer may already be released.
    }
  }

  function onDoubleClick(event: ReactPointerEvent<HTMLDivElement>) {
    const viewport = viewportRef.current
    if (!viewport) return
    const rect = viewport.getBoundingClientRect()
    const pointX = event.clientX - rect.left
    const pointY = event.clientY - rect.top
    const { width, height } = sizeRef.current
    const current = viewRef.current
    const nextStep = DOUBLE_CLICK_ZOOM_STEPS.find((step) => step > current.scale + 0.05)
    const nextScale = nextStep ?? 1
    const next = zoomAtPoint(current, nextScale, pointX, pointY, width, height)
    viewRef.current = next
    setView(next)
  }

  const canPan = view.scale > 1

  return (
    <div
      className="info-image-modal"
      role="dialog"
      aria-modal="true"
      aria-label={props.image.title}
      onClick={props.onClose}
    >
      <div className="info-image-panel" onClick={(event) => event.stopPropagation()}>
        <div className="info-image-header">
          <div>
            <h2>{props.image.title}</h2>
            <p className="info-image-hint">
              Double-click or pinch / Ctrl+scroll to zoom · drag or two-finger scroll to pan
            </p>
          </div>
          <button type="button" onClick={props.onClose}>
            Close
          </button>
        </div>
        <div
          className={`info-image-body${canPan ? ' pannable' : ''}${dragging ? ' dragging' : ''}`}
          ref={viewportRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onDoubleClick={onDoubleClick}
        >
          <img
            src={props.image.src}
            alt={props.image.title}
            draggable={false}
            style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
          />
        </div>
      </div>
    </div>
  )
}
