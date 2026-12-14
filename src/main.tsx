import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { BookOpen, CircleHelp, HardDrive, Plus, Waypoints } from 'lucide-react'
import { catalog, draftSchema, makeRecord, prefix, readJournal, version, type Card, type Draft } from './domain/journal.ts'
import { graph, type Route } from './domain/routing.ts'
import { Mark } from './ui/Artwork.tsx'
import { Breakdown, Dialog, Editor, Guide } from './ui/Dialogs.tsx'
import { Journal } from './ui/Journal.tsx'
import { Planner, type Entry } from './ui/Planner.tsx'
import './styles.css'
import './explore.css'

const example: Entry = { draft: { cargoId: 'F-01', volume: '100', packaging: 'Каністри' }, network: graph, mode: 'example' }
function openCard(card: Card): Entry {
  return {
    original: card, network: card.network ?? graph, mode: 'saved',
    draft: { cargoId: card.cargoId, volume: String(card.volume).replace('.', ','), packaging: card.packaging },
  }
}

function App() {
  const [history, setHistory] = useState(readJournal)
  const [entry, setEntry] = useState<Entry>(() => history.records.length ? openCard(history.records[0]) : example)
  const [journal, setJournal] = useState(false)
  const [session, setSession] = useState(0)
  const [popup, setPopup] = useState<'help' | 'network' | Route | null>(null)
  const [error, setError] = useState('')
  const close = () => setPopup(null)

  useEffect(() => {
    const refresh = (e: StorageEvent) => {
      if (!e.key || e.key.startsWith(prefix)) setHistory(readJournal())
    }
    window.addEventListener('storage', refresh)
    return () => window.removeEventListener('storage', refresh)
  }, [])

  function show(next: Entry) {
    setSession(s => s + 1)
    setError('')
    setEntry(next)
    setJournal(false)
    window.scrollTo(0, 0)
  }

  function change(patch: Partial<Draft>, network = entry.network) {
    const draft = { ...entry.draft, ...patch }
    if (!catalog.some(item => item.id === draft.cargoId)) draft.cargoId = ''
    setEntry({ draft, network, mode: entry.mode === 'saved' || entry.mode === 'copy' ? 'copy' : 'new' })
    setError('')
  }

  function save() {
    const checked = draftSchema.safeParse(entry.draft)
    if (!checked.success) {
      setError(checked.error.issues[0].message)
      return
    }
    try {
      const record = makeRecord(entry.draft, entry.network)
      if (!record) return
      localStorage.setItem(prefix + record.id, JSON.stringify(record))
      setHistory(readJournal())
      setEntry(openCard(record))
      setError('')
    } catch {
      setError('Зберегти заявку в цьому браузері не вдалося. Результат доступний на екрані.')
    }
  }

  return <>
    <header className="appbar">
      <div className="wrap bar">
        <div className="brand"><Mark/>Диспетчерська</div>
        <nav aria-label="Робоча область">
          <button type="button" aria-current={!journal ? 'page' : undefined} onClick={() => setJournal(false)}>
            <Waypoints size={18}/>Планування
          </button>
          <button type="button" aria-current={journal ? 'page' : undefined} onClick={() => setJournal(true)}>
            <BookOpen size={18}/>Журнал<span id="count">{history.records.length}</span>
          </button>
        </nav>
        <button className="help" type="button" onClick={() => setPopup('help')} aria-label="Довідка">
          <CircleHelp size={18}/><span>Довідка</span>
        </button>
      </div>
    </header>
    <main className="wrap">
      <div className="heading row">
        <h1>{journal ? 'Журнал заявок' : 'Планування маршруту'}</h1>
        <button className="secondary" type="button" onClick={() =>
          show({ draft: { cargoId: '', packaging: '', volume: '' }, network: graph, mode: 'new' })}>
          <Plus size={19}/>Нова заявка
        </button>
      </div>
      {history.warning && <p className="warning" role="alert">{history.warning}</p>}
      {journal
        ? <Journal records={history.records} open={card => show(openCard(card))}/>
        : <Planner key={session} entry={entry} update={change} save={save} error={error}
            editGraph={() => setPopup('network')} details={setPopup}/>}
    </main>
    <footer className="wrap row">
      <span><HardDrive size={16}/>Заявки зберігаються у цьому браузері</span>
      <span>Навчальна модель G1 <i/> v{version}</span>
    </footer>
    {popup === 'help' && <Dialog title="Як працює модель" close={close}><Guide/></Dialog>}
    {popup === 'network' && <Dialog title="Стан мережі" close={close}>
      <Editor network={entry.network} archived={!!entry.original && !entry.original.network}
        apply={next => { change({}, next); close() }}/>
    </Dialog>}
    {popup && typeof popup === 'object' && <Dialog title="Деталі розрахунку" close={close}>
      <Breakdown route={popup} network={entry.original ? entry.original.network : entry.network}/>
    </Dialog>}
  </>
}

createRoot(document.getElementById('root')!).render(<StrictMode><App/></StrictMode>)
