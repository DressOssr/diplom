import { useState } from 'react'
import { ArrowUpRight, History, Search } from 'lucide-react'
import type { Card } from '../domain/journal.ts'
import { number } from './Network.tsx'

const date = new Intl.DateTimeFormat('uk-UA', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })

export function Journal({ records, open }: { records: Card[]; open: (card: Card) => void }) {
  const [filter, setFilter] = useState('')
  const visible = records.filter(r =>
    [r.cargoName, r.hazardClass, number(r.volume), r.packaging, r.route?.nodes.join(''), r.graphVersion]
      .join(' ').toLowerCase().includes(filter.trim().toLowerCase()))
  return <section className="card journal">
    <div className="journal-head row"><h2>Збережені заявки <span>{records.length}</span></h2>
      <label className="search"><Search size={17}/><input aria-label="Пошук у журналі" placeholder="Пошук у журналі" value={filter}
        onChange={e => setFilter(e.target.value)}/></label>
    </div>
    {visible.length ? <table>
      <thead><tr><th>Вантаж</th><th>Партія</th><th>Маршрут</th><th>Оцінка W</th><th>Збережено</th><th/></tr></thead>
      <tbody id="history">{visible.map(r =>
        <tr key={r.id}>
          <td><button onClick={() => open(r)} aria-label={'Відкрити заявку «' + r.cargoName + '»'}>{r.cargoName}</button>
            <small>Клас {r.hazardClass}</small></td>
          <td>{number(r.volume)} л<small>{r.packaging}</small></td>
          <td>{r.route?.nodes.join(' → ') ?? 'Шляху немає'}<small>{r.graphVersion}</small></td>
          <td><span className="mobile-only">W = </span>{r.route ? number(r.route.score) : '–'}</td>
          <td>{date.format(new Date(r.createdAt))}</td>
          <td><ArrowUpRight size={19}/></td>
        </tr>)}</tbody>
    </table> : <div className="empty">
      <History size={36}/>
      <h3>{records.length ? 'Збігів немає' : 'Журнал порожній'}</h3>
      <p>{records.length ? 'Змініть запит для пошуку.' : 'Збережіть заявку на вкладці «Планування».'}</p>
    </div>}
  </section>
}
