import { Radar } from 'lucide-react'
import './Brand.css'

export default function Brand() {
  return (
    <a className="brand radar-brand" href="/">
      <Radar size={30} strokeWidth={1.75} aria-hidden="true" /> RADAR
    </a>
  )
}
