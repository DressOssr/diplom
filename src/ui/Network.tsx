import { useSyncExternalStore } from 'react'
import { vertex, type Vertex, type Snapshot, type Route } from '../domain/routing.ts'

export const number = (n: number) => n.toLocaleString('uk-UA', { maximumFractionDigits: 12 })
type Positions = Record<Vertex, [number, number]>
const desktop: Positions = {
  A: [72, 131], B: [245, 50], C: [245, 196], D: [455, 137], E: [648, 112],
}
const phone: Positions = {
  A: [42, 139], B: [147, 42], C: [147, 203], D: [263, 140], E: [378, 93],
}
const smallScreen = window.matchMedia('(max-width: 550px)')
function subscribe(notify: () => void) {
  smallScreen.addEventListener('change', notify)
  return () => smallScreen.removeEventListener('change', notify)
}

function geometry(from: Vertex, to: Vertex, points: Positions) {
  const [x, y] = points[from], [x2, y2] = points[to]
  // Keep the long C–E arc below D and attach the arrow on its final tangent.
  if (from === 'C' && to === 'E') {
    if (points === phone) return { line: 'M169 209 Q318 265 366 121', x: 289, y: 215 }
    return { line: 'M267 201 Q499 258 626 134', x: 467, y: 212 }
  }
  const theta = Math.atan2(y2 - y, x2 - x)
  return {
    line: 'M' + (x + 23 * Math.cos(theta)) + ' ' + (y + 23 * Math.sin(theta)) +
      'L' + (x2 - 28 * Math.cos(theta)) + ' ' + (y2 - 28 * Math.sin(theta)),
    x: (x + x2) / 2, y: (y + y2) / 2,
  }
}

const colors = { active: '#058367', normal: '#91a4b4', closed: '#da624c' }

export function Network({ edges, route, label }: { edges: Snapshot; route: Route | null; label: string }) {
  const compact = useSyncExternalStore(subscribe, () => smallScreen.matches)
  const points = compact ? phone : desktop
  const segments = edges.map(e => {
    const active = route?.nodes.some((v, i) => v === e.from && route.nodes[i+1] === e.to &&
      route.weights[i] === e.weight && e.access === true && e.complete)
    const style = active ? 'active' : !e.access || !e.complete ? 'closed' : 'normal'
    return { ...e, geometry: geometry(e.from, e.to, points), style, active,
      text: e.complete && e.weight !== null ? number(e.weight) : '?' } as const
  })
  const description = segments.map(s => s.from + '–' + s.to + ' ' + s.text +
    (s.style === 'closed' ? ' виключено' : '')).join(', ')
  return <div className="network">
    <svg id="network" viewBox={compact ? '0 0 420 252' : '0 0 720 253'} role="img"
      aria-label={label + '. Ваги ділянок ' + description + (route ? '. Обрано ' + route.nodes.join(' → ') : '')}>
      <defs>
        {Object.entries(colors).map(([name, color]) =>
          <marker key={name} id={name} markerWidth="12" markerHeight="12" refX="10" refY="6"
            markerUnits="userSpaceOnUse" orient="auto" viewBox="0 0 12 12">
            <path d="M0 0 12 6 0 12 2.5 6Z" fill={color}/>
          </marker>)}
      </defs>
      {segments.map(({ from, to, geometry, style, active }) =>
        <path key={from + to} d={geometry.line} stroke={colors[style]} strokeWidth={active ? 4.5 : 2.3}
          fill="none" strokeDasharray={style === 'closed' ? '7 6' : undefined}
          markerEnd={'url(#' + style + ')'} strokeLinecap="round"/>)}
      {segments.map(({ from, to, geometry: { x,y }, style, text }) => {
        const color = colors[style]
        const width = Math.max(29, text.length * 9 + 12)
        return <g key={from+to} transform={'translate(' + x + ' ' + y + ')'}>
          <rect x={-width/2} y="-13" width={width} height="26" rx="9" stroke={style === 'normal' ? '#cfdae1' : color}
            fill={style === 'closed' ? '#fff4f1' : style === 'active' ? '#e5f8ee' : 'white'} strokeWidth="1.3"/>
          <text y="5" textAnchor="middle" fill={style === 'normal' ? '#51697a' : style === 'active' ? '#03644e' : '#b6402d'}
            fontWeight="800" fontSize="15">{text}</text>
        </g>
      })}
      {vertex.options.map(v => {
        const [x,y] = points[v]
        const selected = route?.nodes.includes(v)
        const isEnd = v === 'A' || v === 'E'
        return <g key={v} transform={'translate(' + x + ' ' + y + ')'}>
          {isEnd && <circle r="29" fill={selected ? '#087e64' : '#859cae'} opacity=".13"/>}
          <circle r="21" fill={selected ? '#087960' : '#fff'} stroke={selected ? '#087960' : '#889eae'} strokeWidth="2"/>
          <text textAnchor="middle" fontSize="18" fontWeight="800" y="6.5" fill={selected ? 'white' : '#435565'}>{v}</text>
          {isEnd && <text y={compact && v === 'E' ? -37 : 49} fontSize="14" fontWeight="700" fill="#51706b" textAnchor="middle">{v === 'A' ? 'Старт' : 'Фініш'}</text>}
        </g>
      })}
    </svg>
    <div className="legend">
      <span><i className="line active"/>Обраний шлях</span>
      <span><i className="line"/>Інша ділянка</span>
      <span><i className="line blocked"/>Виключено</span>
    </div>
  </div>
}
