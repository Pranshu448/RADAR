import '@fontsource/readex-pro/latin-200.css'
import Scope from './workspace/Scope.jsx'

export default function MobileRadar() {
  return (
    <div className="mobile-orbit">
      <Scope />
      <div className="orbit-labels">
        {['Capture.', 'Distill.', 'Deliver.'].map((word, index) => (
          <span key={word} className="orbit-anchor" style={{ '--angle': index * 120 + 'deg' }}>
            <span className="orbit-word">{word}</span>
          </span>
        ))}
      </div>
    </div>
  )
}
