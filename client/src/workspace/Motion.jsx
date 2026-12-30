import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { ChevronDown, Check, LoaderCircle, Play, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

export function Fold({
  label,
  children,
  initial = false,
  className = 'fold',
  after = false,
}) {
  const [open, setOpen] = useState(initial)
  const reduced = useReducedMotion()
  const control = (
    <button
      type="button"
      className={className}
      aria-expanded={open}
      onClick={() => setOpen(!open)}
    >
      {open && after ? 'Show less' : label}
      <ChevronDown className="arrow" />
    </button>
  )
  return (
    <>
      {!after && control}
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            className="overflow-hidden"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: reduced ? 0 : 0.2 }}
          >
            {children}
          </motion.div>
        )}
      </AnimatePresence>
      {after && control}
    </>
  )
}

function Timer() {
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    const start = performance.now()
    const timer = setInterval(() => setElapsed(performance.now() - start), 100)
    return () => clearInterval(timer)
  }, [])
  return <span className="mono">{(elapsed / 1000).toFixed(1)}s</span>
}

export function RunButton({ busy, outcome, reconnect, ...props }) {
  const reduced = useReducedMotion()
  const state = busy
    ? 'Checking…'
    : outcome || (reconnect ? 'Reconnect' : 'Run check')
  const Icon = busy
    ? LoaderCircle
    : outcome === 'Done'
      ? Check
      : outcome === 'Failed'
        ? X
        : Play
  return (
    <motion.button layout={!reduced} className="primary execute" {...props}>
      <motion.span
        key={state}
        initial={reduced ? false : { opacity: 0, y: 3 }}
        animate={{ opacity: 1, y: 0 }}
        className="flex items-center gap-2"
      >
        <Icon className={busy ? 'spin' : ''} />
        {state}
        {busy && <Timer />}
      </motion.span>
    </motion.button>
  )
}

export function Grid() {
  const light = useRef(null)
  const reduced = useReducedMotion()
  useEffect(() => {
    if (reduced) return
    const el = light.current
    let frame
    function move(e) {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        el.style.transform =
          'translate3d(' +
          (e.clientX - 400) +
          'px,' +
          (e.clientY - 400) +
          'px,0)'
        el.style.opacity = 1
      })
    }
    function hide() {
      cancelAnimationFrame(frame)
      el.style.opacity = 0
    }
    window.addEventListener('pointermove', move)
    document.documentElement.addEventListener('pointerleave', hide)
    return () => {
      hide()
      window.removeEventListener('pointermove', move)
      document.documentElement.removeEventListener('pointerleave', hide)
    }
  }, [reduced])
  return (
    <div
      aria-hidden="true"
      className="matrix pointer-events-none fixed inset-0 overflow-hidden"
    >
      <div ref={light} />
    </div>
  )
}
