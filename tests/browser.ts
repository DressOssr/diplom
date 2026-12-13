import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { chromium, type Browser, type Page } from 'playwright'
import cards from './fixtures/cards.json' with { type: 'json' }
import { prefix } from '../src/domain/journal.ts'

const url = new URL('../dist/index.html', import.meta.url).href
let browser: Browser
before(async () => {
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'chrome', headless: true })
})
after(async () => { await browser?.close() })

function scenario(name: string, run: (page: Page) => Promise<void>, width = 1280) {
  test(name, async () => {
    const context = await browser.newContext({ offline: true, locale: 'uk-UA', viewport: { width, height: 900 } })
    const page = await context.newPage()
    const issues: string[] = []
    page.on('pageerror', err => issues.push(err.message))
    page.on('request', req => { if (/^https?:/.test(req.url())) issues.push(req.url()) })
    page.setDefaultTimeout(3000)
    try {
      await page.goto(url)
      assert.equal(await page.locator('#root h1').count(), 1, 'planner must render from the file without a server')
      await run(page)
      assert.deepEqual(issues, [])
    } finally { await context.close() }
  })
}

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name })
const path = (page: Page) => page.locator('#route-path').textContent()
const checkWidth = async (page: Page) => {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
}
scenario('offline example, class switch, save, copy and reopen from journal', async page => {
  assert.equal(await path(page), 'A → C → D → E')
  assert.equal(await page.locator('#score').textContent(), '8')
  assert.equal(await page.locator('#count').textContent(), '0')
  await page.getByRole('radio', { name: /Очищувач/ }).check()
  assert.equal(await page.locator('#hazard').textContent(), '8')
  assert.equal(await path(page), 'A → B → E')
  assert.equal(await page.locator('#score').textContent(), '4')
  await page.locator('#volume').fill('12,5')
  await page.locator('#packaging').fill('  Каністри  ')
  await page.locator('#calculate').click()
  assert.equal(await page.locator('#calculate').isDisabled(), true)
  assert.equal(await page.locator('#count').textContent(), '1')
  await page.locator('#volume').fill('15')
  await page.locator('#calculate').click()
  await page.reload()
  assert.equal(await page.locator('#volume').inputValue(), '15')
  await button(page, /Журнал/).click()
  assert.equal(await page.locator('#history tr').count(), 2)
  await page.getByLabel('Пошук у журналі').fill('12,5')
  assert.equal(await page.locator('#history tr').count(), 1)
  await page.locator('#history tr').filter({ hasText: '12,5' }).getByRole('button').click()
  assert.equal(await page.locator('#volume').inputValue(), '12,5')
  assert.equal(await page.locator('#packaging').inputValue(), 'Каністри')
  await button(page, /Нова заявка/).click()
  assert.equal(await page.locator('#volume').inputValue(), '')
  assert.equal(await page.locator('#count').textContent(), '2')
  await checkWidth(page)
})

scenario('zero volume is rejected and failed storage never reports a saved record', async page => {
  await page.locator('#volume').fill('0')
  await page.locator('#calculate').click()
  assert.match(await page.getByRole('alert').innerText(), /більший за нуль/)
  assert.equal(await page.locator('#score').textContent(), '–')
  assert.equal(await page.locator('#count').textContent(), '0')
  await page.locator('#volume').fill('100')
  await page.evaluate(() => {
    Storage.prototype.setItem = () => { throw new DOMException('Full', 'QuotaExceededError') }
  })
  await page.locator('#calculate').click()
  assert.match(await page.getByRole('alert').innerText(), /не вдалося/)
  assert.equal(await page.locator('#score').textContent(), '8')
  assert.equal(await page.locator('#count').textContent(), '0')
})

scenario('editing C–D recalculates the result and stores this snapshot with the new request', async page => {
  await button(page, /Стан мережі/).click()
  await page.getByLabel('Наслідки C–D').fill('30')
  await button(page, /Застосувати/).click()
  assert.equal(await path(page), 'A → B → D → E')
  assert.equal(await page.locator('#score').textContent(), '9')
  await page.locator('#calculate').click()
  await page.reload()
  assert.equal(await path(page), 'A → B → D → E')
  await button(page, /Деталі розрахунку/).click()
  assert.match(await page.getByRole('dialog').innerText(), /2 \+ 4 \+ 3 = 9/)
  await page.keyboard.press('Escape')
  await button(page, /Стан мережі/).click()
  await button(page, /Відновити G1/).click()
  await button(page, /Застосувати/).click()
  assert.equal(await path(page), 'A → C → D → E')
  assert.equal(await page.locator('#count').textContent(), '1')
})

scenario('distinguishes missing data from a cut and adapts to a phone', async page => {
  await checkWidth(page)
  const weights = await page.locator('#network text').evaluateAll(nodes =>
    nodes.filter(n => n.textContent === '2').map(n => n.getBoundingClientRect().height))
  assert.ok(weights.length && Math.min(...weights) >= 12, 'weight labels must stay legible on a phone')
  await button(page, /Стан мережі/).click()
  await checkWidth(page)
  await page.getByLabel('Стан A–B').selectOption('closed')
  await page.getByLabel('Стан A–C').selectOption('unknown')
  await button(page, /Застосувати/).click()
  assert.match(await page.locator('#decision').innerText(), /Уточніть.*A–C/)
  assert.equal(await page.locator('#calculate').isDisabled(), true)
  await button(page, /Стан мережі/).click()
  await page.getByLabel('Стан A–C').selectOption('closed')
  await button(page, /Застосувати/).click()
  assert.match(await path(page) ?? '', /шляху немає/)
  await checkWidth(page)
  await page.locator('#calculate').click()
  await button(page, /Журнал/).click()
  await checkWidth(page)
}, 375)

scenario('a new request uses the currently selected catalog item and the guide explains G1', async page => {
  await button(page, /Довідка/).click()
  assert.match(await page.getByRole('dialog').innerText(), /A → B → D → E/)
  await button(page, 'Закрити').click()
  await button(page, /Нова заявка/).click()
  await page.locator('#calculate').click()
  assert.match(await page.getByRole('alert').innerText(), /Оберіть вантаж/)
  await page.getByRole('radio', { name: /Фарба/ }).check()
  await page.locator('#volume').fill('70')
  await page.locator('#packaging').fill('Бочки')
  await page.locator('#calculate').click()
  assert.equal(await path(page), 'A → C → D → E')
  await button(page, /Стан мережі/).click()
  await page.getByLabel('Стан B–E').selectOption('permission')
  await button(page, /Застосувати/).click()
  await page.getByRole('radio', { name: /Очищувач/ }).check()
  assert.equal(await path(page), 'A → C → D → E')
  assert.match(await page.locator('#decision').innerText(), /уточнення/)
  await checkWidth(page)
}, 768)

scenario('opens older cards, warns about corrupt entries and preserves the original bytes', async page => {
  const keys = await page.evaluate(({ cards, prefix }) => {
    for (const card of cards) localStorage.setItem(prefix + card.id, JSON.stringify(card))
    localStorage.setItem(prefix + 'broken', '{')
    return Object.entries(localStorage)
  }, { cards, prefix })
  await page.reload()
  assert.equal(await page.locator('#count').textContent(), '3')
  assert.match(await page.getByRole('alert').innerText(), /Частину записів/)
  await button(page, /Журнал/).click()
  await page.locator('#history tr').last().getByRole('button').click()
  assert.equal(await path(page), 'A → C → D → E')
  assert.match(await page.locator('#decision').textContent() ?? '', /не записано/)
  assert.match(await page.locator('#network').getAttribute('aria-label') ?? '', /без знімка/)
  assert.deepEqual(await page.evaluate(() => Object.entries(localStorage)), keys)
})
