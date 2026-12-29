export default function Scope() {
  return (
    <svg className="scope" viewBox="0 0 480 480" aria-hidden="true">
      <defs>
        <radialGradient id="halo">
          <stop stopColor="#9672ff" stopOpacity=".32" />
          <stop offset="1" stopColor="#744cf2" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="sweep" x1="1" y1="0" x2=".28" y2=".9">
          <stop stopColor="#c8b1ff" stopOpacity=".8" />
          <stop offset="1" stopColor="#764af3" stopOpacity="0" />
        </linearGradient>
        <filter id="shine">
          <feGaussianBlur stdDeviation="6" />
        </filter>
      </defs>
      <circle cx="240" cy="240" r="240" fill="url(#halo)" />
      <g stroke="#b8a4ff" fill="none">
        {[40, 80, 120, 160, 200].map((r) => (
          <circle key={r} cx="240" cy="240" r={r} opacity=".23" />
        ))}
        {Array.from({ length: 12 }, (_, i) => (
          <path
            key={i}
            d="M240 240V36"
            opacity=".14"
            transform={'rotate(' + i * 30 + ' 240 240)'}
          />
        ))}
        <circle
          cx="240"
          cy="240"
          r="209"
          strokeDasharray="1 6.295"
          strokeWidth="7"
          opacity=".45"
        />
        <circle
          cx="240"
          cy="240"
          r="217"
          strokeDasharray="2 54.81"
          strokeWidth="12"
          opacity=".7"
        />
      </g>
      <g className="sweep">
        <path d="M240 240L127 75A200 200 0 0 1 399 119Z" fill="url(#sweep)" />
        <path d="M240 240L399 119" stroke="#ddd0ff" strokeWidth="2" />
      </g>
      {[
        [240, 240],
        [143, 182],
        [295, 115],
        [344, 281],
        [190, 360],
      ].map(([x, y], i) => (
        <g key={x} fill={i === 2 ? '#6dfadd' : '#c6a9ff'}>
          <circle cx={x} cy={y} r="11" filter="url(#shine)" />
          <circle cx={x} cy={y} r="5" />
          <circle
            cx={x}
            cy={y}
            r="12"
            fill="none"
            stroke="currentColor"
            opacity=".35"
          />
        </g>
      ))}
    </svg>
  )
}
