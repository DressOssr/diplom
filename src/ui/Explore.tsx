import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, ArrowRight, Ban, CircleHelp, GitFork, Pause, Play, RotateCcw, Waypoints, X } from 'lucide-react'
import { cases, replay, scenarioFor, segmentState, withState } from '../domain/explore.ts'
import { evaluate, vertex, type Route, type Segment, type Snapshot } from '../domain/routing.ts'
import { Dialog } from './Dialogs.tsx'
import { Network, number } from './Network.tsx'

const icons = { base: Waypoints, detour: GitFork, missing: CircleHelp, cut: Ban }

export function Scenarios({ network, change }: {
  network: readonly Segment[]
  change: (network: readonly Segment[]) => void
}) {
  const active = scenarioFor(network)
  return <div className="scenarios" role="group" aria-label="Сценарії мережі">
    {cases.map(({ label, id, network: next }) => {
      const Icon = icons[id]
      return <button key={id} type="button" aria-pressed={id === active?.id}
        onClick={() => { if (id !== active?.id) change(next) }}>
        <Icon size={15}/>{label}
      </button>
    })}
  </div>
}

export function SegmentPanel({ edge, hazard, update, close }: {
  edge: Segment
  hazard?: number
  update: (next: Segment) => void
  close: () => void
}) {
  const data = evaluate(edge)
  const key = edge.from + '–' + edge.to
  return <div className="segment-panel" role="group" aria-label={'Змінити ділянку ' + key}>
    <div className="row">
      <div className="segment-summary">
        <strong>{edge.from} → {edge.to}</strong>
        <span>{edge.km} км</span>
        <span>{edge.minutes} хв</span>
        <span>{edge.closed ? 'Закрито' : data ? 'Вага ' + number(data.weight) : 'Вага невідома'}</span>
        {!edge.closed && hazard && edge.blockedClass === hazard &&
          <span className="class-exclusion">Заборонено для класу {hazard}</span>}
      </div>
      <button className="icon-btn" type="button" aria-label="Закрити панель ділянки" onClick={close}><X size={17}/></button>
    </div>
    <div className="segment-controls">
      <select aria-label="Стан обраної ділянки" value={segmentState(edge)}
        onChange={event => update(withState(edge, event.target.value))}>
        <option value="open">Відкрита</option>
        <option value="closed">Закрита</option>
        <option value="unknown">Невідомі наслідки</option>
        {edge.requiresClassRule && <option value="permission">Невідомий допуск</option>}
      </select>
      <label className="severity">Наслідки
        <input type="range" min={0} max={Math.max(30, edge.severity ?? 0)} step={Number.isInteger(edge.severity) ? 1 : 'any'}
          value={edge.severity ?? 0} disabled={edge.closed || edge.severity === null}
          aria-label={'Наслідки ' + key} onChange={e => update({ ...edge, severity: Math.round(e.target.valueAsNumber) })}/>
        <b>{edge.severity === null ? '?' : number(edge.severity)}</b>
      </label>
    </div>
  </div>
}

type WalkProps = {
  edges: Snapshot
  route: Route | null
  label: string
  reason: string
  close: () => void
}

export function Walkthrough({ edges, route, label, reason, close }: WalkProps) {
  const steps = useMemo(() => replay(edges), [edges])
  const [index, setIndex] = useState(0)
  const [playing, setPlaying] = useState(false)
  const last = index === steps.length - 1
  const step = steps[index]
  const end = last && step.vertex === 'E'
  const frame = {
    current: step.vertex, visited: steps.slice(0, index).map(s => s.vertex),
    improved: step.updates.map(u => u.edge),
  }

  useEffect(() => {
    if (!playing || last) return
    const timer = window.setTimeout(() => {
      setIndex(index + 1)
      if (index + 2 === steps.length) setPlaying(false)
    }, 1900)
    return () => window.clearTimeout(timer)
  }, [index, last, playing, steps.length])

  function goTo(i: number) {
    setPlaying(false)
    setIndex(i)
  }

  return <Dialog wide title="Кроки Дейкстри" close={close}>
    <div className="step-track" role="group" aria-label="Порядок опрацювання вершин">
      <span>Крок {index + 1} з {steps.length}</span>
      {steps.map((s, i) => <button key={s.vertex} className={i < index ? 'past' : ''}
        aria-label={'Крок ' + (i + 1) + ', вершина ' + s.vertex} aria-current={i === index ? 'step' : undefined}
        onClick={() => goTo(i)}>{s.vertex}</button>)}
    </div>
    <Network edges={edges} label={label} route={end ? route : null} frame={frame}/>
    <div aria-live="polite" aria-atomic="true">
      <div className="step-labels" aria-label="Найменша відома сума ваг від A">
        {vertex.options.map(v => {
          const value = step.labelsAfter[v]
          return <div key={v} className={step.vertex === v ? 'current' : frame.visited.includes(v) ? 'past' : ''}>
            <span>{v}</span><b>{value === undefined ? '∞' : number(value)}</b>
          </div>
        })}
      </div>
      <div className="step-detail">
        {end && route ? <><strong>{route.nodes.join(' → ')} · W = {number(step.distance)}</strong>
          <p>Вершина E має найменшу мітку серед тих, що залишились. Пошук завершено.</p></> :
          last ? <><strong>Перевірені ділянки не ведуть до E</strong><p>{reason}</p></> :
          <>
            <strong>Вершина {step.vertex} · сума ваг від A дорівнює {number(step.distance)}</strong>
            <div className="updates">
              {step.updates.map(({ edge, old, value }) =>
                <span key={edge}>Мітка {edge[1]} <b>{old === null ? '∞' : number(old)} → {number(value)}</b></span>)}
              {!step.updates.length && <span>Мітки сусідніх вершин не змінилися.</span>}
            </div>
          </>}
      </div>
    </div>
    {steps.length > 1 && <div className="walk-buttons">
      <button className="plain" disabled={index === 0} onClick={() => goTo(index - 1)}><ArrowLeft size={17}/>Назад</button>
      <button className="primary" onClick={() => last ? goTo(0) : setPlaying(!playing)}>
        {last ? <><RotateCcw size={16}/>Спочатку</> : playing ? <><Pause size={16}/>Пауза</> : <><Play size={16}/>Відтворити</>}
      </button>
      <button className="plain" disabled={last} onClick={() => goTo(index + 1)}>Далі<ArrowRight size={17}/></button>
    </div>}
  </Dialog>
}
