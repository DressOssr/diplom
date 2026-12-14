import { useEffect, useRef, useState, type ReactNode } from 'react'
import { RotateCcw, X } from 'lucide-react'
import { evaluate, graph, type Route, type Segment } from '../domain/routing.ts'
import { number } from './Network.tsx'
import { segmentState, withState } from '../domain/explore.ts'
import notices from '../../THIRD_PARTY_NOTICES.txt?raw'

export function Dialog({ title, children, close, wide }: { title: string; children: ReactNode; close: () => void; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = ref.current!
    element.showModal()
    return () => element.close()
  }, [])
  return <dialog className={wide ? 'wide' : undefined} ref={ref} aria-labelledby="modal-title" onCancel={close}
    onClick={e => { if (e.target === e.currentTarget) close() }}>
    <div className="dialog-content">
      <div className="row">
        <h2 id="modal-title">{title}</h2>
        <button className="icon-btn" type="button" onClick={close} aria-label="Закрити"><X size={21}/></button>
      </div>
      {children}
    </div>
  </dialog>
}

function editRows(network: readonly Segment[]) {
  return network.map((edge, i) => ({
    edge,
    status: segmentState(edge),
    severity: String(edge.severity ?? graph[i].severity),
  }))
}

export function Editor({ network, archived, apply }: {
  network: readonly Segment[]; archived: boolean; apply: (next: Segment[]) => void
}) {
  const [rows, setRows] = useState(() => editRows(network))
  const change = (index: number, patch: { severity?: string; status?: string }) =>
    setRows(data => data.map((r, i) => i === index ? { ...r, ...patch } : r))
  return <form onSubmit={event => {
    event.preventDefault()
    const result = rows.map(({ edge, severity, status }) =>
      withState({ ...edge, severity: severity === '' ? edge.severity : Number(severity) }, status))
    apply(result)
  }}>
    <p className="intro">{archived && 'Архівна картка залишиться без змін. Нова заявка почнеться з G1. '}
      Змініть доступність ділянок або оцінку наслідків у балах. Для B–E діє обмеження за класом вантажу.</p>
    <div className="edit-grid labels"><span>Ділянка</span><span>Стан</span><span>Наслідки</span></div>
    {rows.map(({ edge, severity, status }, i) => {
      const key = edge.from + '–' + edge.to
      return <div key={key} className="edit-grid">
        <strong>{edge.from} → {edge.to}</strong>
        <select aria-label={'Стан ' + key} value={status} onChange={event => change(i, { status: event.target.value })}>
          <option value="open">Відкрита</option>
          <option value="closed">Закрита</option>
          <option value="unknown">Невідомі наслідки</option>
          {edge.requiresClassRule && <option value="permission">Невідомий допуск</option>}
        </select>
        <input aria-label={'Наслідки ' + key} type="number" step="any" min={0} required
          disabled={status === 'closed' || status === 'unknown'} value={status === 'unknown' ? '' : severity}
          onChange={event => change(i, { severity: event.target.value })}/>
      </div>
    })}
    <div className="row dialog-actions">
      <button className="plain" type="button" onClick={() => setRows(editRows(graph))}><RotateCcw size={16}/>Відновити G1</button>
      <button className="primary" type="submit">Застосувати</button>
    </div>
  </form>
}

export function Breakdown({ route, network }: { route: Route; network?: readonly Segment[] }) {
  return <div className="details">
    <p className="intro">{network ? 'Алгоритм Дейкстри порівнює суми ваг на дозволених ділянках із повними даними.'
      : 'Показано збережені ваги. Первинних даних ділянок у цій картці немає.'}</p>
    <table>
      <thead><tr><th>Ділянка</th>{network && <><th>Км</th><th>Хв</th><th>Ризик</th></>}<th>Вага</th></tr></thead>
      <tbody>{route.weights.map((weight, i) => {
        const [from, to] = route.nodes.slice(i, i + 2)
        const edge = network?.find(e => e.from === from && e.to === to)
        const data = edge && evaluate(edge)
        return <tr key={from + to}><td>{from} → {to}</td>
          {network && <><td>{data?.km}</td><td>{data?.minutes}</td><td>{data && number(data.risk)}</td></>}
          <td>{number(weight)}</td></tr>
      })}</tbody>
    </table>
    <p className="formula">W = {route.weights.map(number).join(' + ')} = {number(route.score)}</p>
    {network && <>
      <h3>Вага однієї ділянки</h3>
      <p>0,3 × (відстань / 10) + 0,2 × (час / 10) + 0,5 × (ризик / 0,001)</p>
      <p>Відстань задається в кілометрах, час у хвилинах. Модельний ризик дорівнює оцінці наслідків, помноженій на 0,001.</p>
    </>}
  </div>
}

export function Guide() {
  return <div className="details">
    <h3>Дві контрольні заявки</h3>
    <p>Для фарби Ф-01 класу 3 проїзд B–E виключено. У базовій мережі алгоритм обирає A → C → D → E з оцінкою 8. Для очищувача О-02 класу 8 доступний шлях A → B → E з оцінкою 4.</p>
    <h3>Покроковий пошук</h3>
    <p>Натисніть «Кроки Дейкстри». Програвач показує найменшу відому суму ваг від A до кожної вершини. Знак ∞ означає, що шлях до вершини ще не знайдено. Щоб перейти до певного кроку, виберіть його літеру.</p>
    <h3>Як перевірити об’їзд</h3>
    <p>Оберіть фарбу на базовій G1. Натисніть на вагу C–D та пересуньте повзунок наслідків з 3 на 30. Оцінка старого шляху зросте до 21,5. Тепер шлях A → B → D → E з оцінкою 9 має найменшу суму ваг.</p>
    <p>Кнопки сценаріїв змінюють стан мережі для поточної заявки. «Об’їзд» закриває B–E та D–E. «Брак даних» закриває A–B і прибирає оцінку наслідків A–C. «Розрив мережі» закриває обидва виїзди з A. «Базова G1» скидає зміни.</p>
    <h3>Як читати схему</h3>
    <p>Стрілки показують напрямок руху, числа на них позначають вагу. Знак питання означає, що обчислити вагу поки неможливо. Щоб відкрити закриту ділянку, натисніть на позначку × і змініть її стан. Об’єм і пакування описують партію та не впливають на допуск у G1.</p>
    <h3>Де зберігаються заявки</h3>
    <p>Журнал доступний за тією самою адресою у цьому профілі браузера. Зміни збереженої картки створюють копію. Очищення даних браузера може видалити журнал.</p>
    <p>Усі приклади навчальні. Модель не призначена для планування реальних рейсів.</p>
    <details><summary>Ліцензії бібліотек і шрифту</summary><pre>{notices}</pre></details>
  </div>
}
