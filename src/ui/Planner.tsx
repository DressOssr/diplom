import { useRef, useState } from 'react'
import { AlertCircle, ArrowUpRight, Check, ChevronDown, Clock3, Info, LockKeyhole, MousePointerClick, Play,
  Route as RouteIcon, Save, Scale, ShieldCheck, SlidersHorizontal } from 'lucide-react'
import { approach, catalog, draftSchema, isDefault, type Card, type Draft } from '../domain/journal.ts'
import { calculate, graph, type Route, type Segment } from '../domain/routing.ts'
import { scoreOn } from '../domain/explore.ts'
import { CargoArt } from './Artwork.tsx'
import { Network, number } from './Network.tsx'
import { Scenarios, SegmentPanel, Walkthrough } from './Explore.tsx'

export type Entry = {
  draft: Draft
  network: readonly Segment[]
  original?: Card
  mode: 'example' | 'new' | 'copy' | 'saved'
}
const states = { example: 'Приклад', new: 'Чернетка', copy: 'Чернетка', saved: 'Збережено' }

type Props = {
  entry: Entry
  update: (patch: Partial<Draft>, network?: readonly Segment[]) => void
  save: () => void
  error: string
  editGraph: () => void
  details: (route: Route) => void
}

export function Planner({ entry, update, save, error, editGraph, details }: Props) {
  const packaging = useRef<HTMLInputElement>(null)
  const [picked, setPicked] = useState<string>()
  const [walk, setWalk] = useState(false)
  const { draft, network, original, mode } = entry
  const cargo = catalog.find(c => c.id === draft.cargoId)
  const oldItem = original && (original.cargoName !== cargo?.name || original.hazardClass !== cargo?.hazardClass)
  const hazard = original?.hazardClass ?? cargo?.hazardClass
  const incomplete = !original && !draftSchema.safeParse(draft).success
  const view = !original && cargo ? calculate(network, cargo.hazardClass) : null
  const reference = original && !original.graphSnapshot
  const editable = !original || !!original.network
  const selected = editable ? network.find(e => e.from + e.to === picked) : undefined
  const baseline = editable && !isDefault(network) && !incomplete && cargo && !oldItem
    ? calculate(graph, cargo.hazardClass).route : null
  const graphLabel = original?.graphVersion ?? (isDefault(network) ? 'G1' : 'G1 зі змінами')
  const label = reference ? 'Довідкова схема G1, картка без знімка' : 'Граф ' + graphLabel
  const edges = original?.graphSnapshot ?? view?.graphSnapshot ??
    calculate(reference ? graph : network, 8).graphSnapshot.map(edge => ({ ...edge, access: true }))
  const route = incomplete ? null : original?.route ?? view?.route ?? null
  const previousScore = baseline && route && baseline.nodes.join('') !== route.nodes.join('')
    ? scoreOn(baseline.nodes, edges) : undefined
  const clarify = !incomplete && view?.status === 'clarify'
  const title = incomplete && cargo ? 'Заповніть заявку' : route ? route.nodes.join(' → ') : clarify ? 'Потрібні дані' :
    hazard ? 'Допустимого шляху немає' : 'Оберіть вантаж'
  function explain() {
    if (!hazard) return 'Виберіть вантаж, щоб перевірити допуск на ділянках мережі.'
    if (incomplete) return 'Для розрахунку введіть об’єм і тип пакування.'
    if (!route && editable && network.every(edge => edge.from !== 'A' || edge.closed)) {
      return 'Ділянки A–B та A–C закрито. З вершини A немає виїзду.'
    }
    if (original) return route ? approach(original) : 'У збереженій заявці немає підтвердженого шляху з A до E.'
    return view?.message || approach({ hazardClass: hazard, graphSnapshot: edges })
  }
  const reason = explain()
  const stats = [
    { name: 'Відстань', value: route?.km, unit: 'км', Icon: RouteIcon, id: 'km' },
    { name: 'Тривалість', value: route?.minutes, unit: 'хв', Icon: Clock3, id: 'minutes' },
    { name: 'Ризик', value: route?.risk, unit: '', Icon: ShieldCheck, id: 'risk' },
    { name: 'Оцінка W', value: route?.score, unit: '', Icon: Scale, id: 'score' },
  ]
  return <div className="workspace">
    <form className="card request" noValidate onSubmit={e => { e.preventDefault(); if (!original && !clarify) save() }}>
      <div className="row">
        <h2>Параметри заявки</h2>
        <span className={'state ' + mode}>{states[mode]}</span>
      </div>
      <fieldset>
        <legend>Вантаж</legend>
        <div className="choices">
          {catalog.map(item => {
            const checked = !oldItem && draft.cargoId === item.id
            return <label key={item.id} className={'choice' + (checked ? ' selected' : '')}>
              <input type="radio" name="cargo" value={item.id} checked={checked} onChange={() => update({ cargoId: item.id })}/>
              <span className="tick">{checked && <Check size={12} strokeWidth={3.5}/>}</span>
              <CargoArt paint={item.id === 'F-01'}/>
              <span>{item.name}</span>
            </label>
          })}
        </div>
      </fieldset>
      {oldItem && <p className="archived">В архіві збережено «{original.cargoName}».</p>}
      <div className="hazard">
        <span>Клас небезпеки</span>
        <span className="class-tag"><b id="hazard">{hazard ?? '–'}</b></span>
        <small><LockKeyhole size={13}/>{original ? 'З картки' : 'З довідника'}</small>
      </div>
      <label className="field" htmlFor="volume">Об’єм партії
        <span className="input-wrap">
          <input id="volume" type="text" inputMode="decimal" autoComplete="off" placeholder="Наприклад, 100" required
            value={draft.volume} onChange={event => update({ volume: event.target.value })}/>
          <span className="unit">л</span>
        </span>
      </label>
      <div className="field">
        <label htmlFor="packaging">Тип пакування</label>
        <span className="input-wrap">
          <input id="packaging" ref={packaging} type="text" autoComplete="off" placeholder="Наприклад, каністри" required
            list="packaging-types" value={draft.packaging} onChange={event => update({ packaging: event.target.value })}/>
          <datalist id="packaging-types">
            {['Каністри', 'Бочки', 'Контейнери'].map(name => <option key={name}>{name}</option>)}
          </datalist>
          <button type="button" className="options" aria-label="Підказки пакування" onClick={() => {
            packaging.current?.focus()
            packaging.current?.showPicker?.()
          }}><ChevronDown size={18}/></button>
        </span>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary submit" id="calculate" type="submit" disabled={!!original || clarify}>
        {original ? <Check size={19}/> : <Save size={18}/>}
        {original ? 'Заявку збережено' : mode === 'copy' ? 'Зберегти як нову заявку' : 'Зберегти заявку'}
      </button>
    </form>

    <section className="card route" aria-labelledby="graph-title">
      <div className="row graph-head">
        <h2 id="graph-title">Схема маршруту <span className="tag">{reference ? 'G1' : graphLabel}</span></h2>
        <div className="graph-tools">
          {!reference && <button className="plain walk" type="button" onClick={() => setWalk(true)} disabled={incomplete}>
            <Play size={15} fill="currentColor"/>Кроки Дейкстри
          </button>}
          <button className="plain control" type="button" onClick={() => { setPicked(undefined); editGraph() }}>
            <SlidersHorizontal size={16}/>Стан мережі
          </button>
        </div>
      </div>
      {reference && <p className="archived">{label}</p>}
      {editable && <Scenarios network={network} change={next => { setPicked(undefined); update({}, next) }}/>}
      <Network edges={edges} route={reference ? null : route} label={label} selectedEdge={picked}
        closed={editable ? network.filter(edge => edge.closed) : []}
        pick={editable ? key => setPicked(picked === key ? undefined : key) : undefined}/>
      {selected && <SegmentPanel edge={selected} hazard={hazard} close={() => setPicked(undefined)}
        update={next => update({}, network.map(e => e === selected ? next : e))}/>}
      {editable && !selected && <div className="edit-hint">
        <MousePointerClick size={15}/>Натисніть на ділянку, щоб змінити її параметри
      </div>}
      {walk && <Walkthrough edges={edges} route={route} label={label} reason={reason} close={() => setWalk(false)}/>}
      <div className="result" aria-live="polite">
        <div className="row route-summary">
          <strong id="route-path" className={route ? 'path' : 'unavailable'}>{title}</strong>
          {route && <button className="plain" type="button" onClick={() => details(route)}>Деталі розрахунку<ArrowUpRight size={17}/></button>}
        </div>
        {baseline && <div id="difference">
          На базовій G1 <b>{baseline.nodes.join(' → ')}</b> · W = {number(baseline.score)}
          {route && <span> · ΔW = {route.score > baseline.score ? '+' : ''}{number(route.score - baseline.score)}</span>}
          {previousScore !== undefined && <span>. За нових умов цей шлях має <b>W = {number(previousScore)}</b>.</span>}
        </div>}
        <dl className="stats">
          {stats.map(({ name, Icon, value, unit, id }) =>
            <div key={id}><dt><Icon size={16}/>{name}</dt>
              <dd><b id={id}>{value === undefined ? '–' : number(value)}</b> {unit}</dd>
            </div>)}
        </dl>
        <div className={'decision' + (hazard && !route ? ' attention' : '')}>
          {hazard && !route ? <AlertCircle size={17}/> : <Info size={17}/>}
          <span id="decision">{reason}{route && <> Сума ваг <b>{route.weights.map(number).join(' + ')} = {number(route.score)}</b>.</>}</span>
        </div>
      </div>
    </section>
  </div>
}
