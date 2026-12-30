import { useEffect, useState } from 'react'
import {
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
} from 'framer-motion'
import { Check, RefreshCw } from 'lucide-react'

export function SyncButton({ loading, success, onClick }) {
  const angle = useMotionValue(0)
  const reduced = useReducedMotion()
  const [checked, setChecked] = useState(false)
  useEffect(() => {
    let rotation,
      timer,
      cancelled = false
    async function run() {
      if (loading) {
        if (!reduced)
          rotation = animate(angle, angle.get() + 360, {
            duration: 0.82,
            ease: 'linear',
            repeat: Infinity,
          })
        return
      }
      const remaining = (360 - (angle.get() % 360)) % 360
      if (!reduced && remaining) {
        rotation = animate(angle, angle.get() + remaining, {
          duration: Math.min(0.22, remaining / 400),
          ease: [0.3, 0.2, 0.2, 1],
        })
        await rotation
        if (cancelled) return
      }
      angle.set(0)
      if (success) {
        setChecked(true)
        timer = setTimeout(() => setChecked(false), 900)
      }
    }
    run()
    return () => {
      cancelled = true
      rotation?.stop()
      clearTimeout(timer)
    }
  }, [angle, loading, reduced, success])
  return (
    <button
      className="syncButton"
      aria-label="Refresh"
      title="Refresh"
      disabled={loading}
      onClick={() => {
        setChecked(false)
        onClick()
      }}
    >
      <motion.span style={{ rotate: angle }} className="syncIcon">
        <RefreshCw />
      </motion.span>
      <span className="syncCheck" data-visible={checked && success}>
        <Check />
      </span>
    </button>
  )
}
