import './Scope.css'
import { motion, useReducedMotion } from 'framer-motion'

const nodes = [
  { x: 143, y: 182 },
  { x: 295, y: 115, alert: true },
  { x: 344, y: 281 },
  { x: 190, y: 360 },
]

export default function Scope() {
  const reduced = useReducedMotion()
  return (
    <motion.div
      className="scope"
      aria-hidden="true"
      initial={reduced ? false : { opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.5, ease: [0.2, 0.8, 0.2, 1] }}
    >
      <svg viewBox="0 0 480 480" fill="none" stroke="rgba(165,200,255,.09)">
        {[40, 80, 120, 160, 200].map((r) => (
          <circle
            key={r}
            cx="240"
            cy="240"
            r={r}
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {Array.from({ length: 12 }, (_, i) => (
          <path
            key={i}
            d="M240 240V40"
            vectorEffect="non-scaling-stroke"
            transform={'rotate(' + i * 30 + ' 240 240)'}
          />
        ))}
        <circle
          cx="240"
          cy="240"
          r="209"
          stroke="rgba(196,181,253,.18)"
          strokeDasharray="1 6.295"
          strokeWidth="7"
        />
        <circle
          cx="240"
          cy="240"
          r="217"
          stroke="rgba(255,255,255,.32)"
          strokeDasharray="2 54.81"
          strokeWidth="12"
        />
      </svg>
      <div className="sweep" />
      {nodes.map(({ x, y, alert }) => {
        // Clockwise from twelve o'clock. Start each ping in its previous cycle.
        const turns = Math.atan2(x - 240, 240 - y) / (2 * Math.PI)
        return (
          <span
            key={x}
            className={alert ? 'blip alertNode' : 'blip'}
            style={{
              left: (x / 480) * 100 + '%',
              top: (y / 480) * 100 + '%',
              '--phase': turns > 0 ? turns - 1 : turns,
            }}
          />
        )
      })}
      <span className="hub" />
    </motion.div>
  )
}
