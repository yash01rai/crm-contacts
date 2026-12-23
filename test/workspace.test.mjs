import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { after, test } from 'node:test'
import express from 'express'
import { chromium } from 'playwright'

// Serve built React and Express together on a random port. Never edit the demo database.
const directory = await mkdtemp(join(tmpdir(), 'crm-browser-'))
process.env.DATABASE_URL = 'file:' + join(directory, 'browser.db')
process.env.SEED_SET = 'core'
execFileSync(process.execPath, [process.env.npm_execpath, 'run', 'db:init', '-w', '@crm/api'])
const { app } = await import('../apps/api/dist/app.js')
const { database } = await import('../apps/api/dist/lib/database.js')
app.use(express.static('apps/web/dist'))
app.get('/{*path}', (_, response) => response.sendFile(resolve('apps/web/dist/index.html')))
const server = app.listen(0, '127.0.0.1')
await once(server, 'listening')
const root = 'http://127.0.0.1:' + server.address().port
let browser
after(async () => {
  await browser?.close()
  server.close()
  await database.$disconnect()
  await rm(directory, { recursive: true, force: true })
})
browser = await chromium.launch()

async function open(t, path) {
  const page = await browser.newPage()
  t.after(() => page.close())
  page.setDefaultTimeout(6000)
  await page.goto(root + path)
  return page
}

const button = (page, name) => page.getByRole('button', { name, exact: true })
const edit = page => button(page, 'Edit contact').click()
const save = page => button(page, 'Save changes').click()
const select = (page, name) => page.getByRole('combobox', { name, exact: true })
const choose = async (page, name, option) => {
  await select(page, name).click()
  await page.getByRole('option', { name: option, exact: true }).click()
}
const saved = page => page.getByText('Contact saved.', { exact: true }).waitFor()

test('duplicate email, failed save, retry, pending controls and filtered list refresh', async t => {
  const path = '/?company=Fieldwork+Studio&tagId=customer&q=Amara'
  const page = await open(t, path)
  await page.getByRole('link', { name: 'Amara Okafor' }).click()
  await edit(page)
  await page.fill('#company', 'River Office')
  await page.fill('#email', 'casey.morgan.3@example.com')
  await save(page)
  await page.locator('#email-error').waitFor()
  assert.equal(await page.inputValue('#company'), 'River Office')
  await page.fill('#email', 'amara@example.com')

  // Fail once before sending to the API. The unchanged draft must be resubmittable.
  const endpoint = '**/api/contacts/seed-contact-01'
  await page.route(endpoint, route => route.fulfill({ status: 500 }), { times: 1 })
  await save(page)
  await page.getByText(/Could not confirm the save/).waitFor()
  assert.equal(await page.inputValue('#email'), 'amara@example.com')
  let release
  const gate = new Promise(resolve => { release = resolve })
  await page.route(endpoint, async route => {
    await gate
    await route.continue()
  }, { times: 1 })
  await save(page)
  try {
    await page.getByText('Saving…').waitFor()
    assert.ok(await button(page, 'Save changes').isDisabled())
    assert.ok(await button(page, 'Cancel').isDisabled())
  } finally { release() }
  await saved(page)
  await page.getByText('River Office', { exact: true }).waitFor()
  await page.getByText('Contact updated', { exact: true }).waitFor()
  await button(page, 'Back to contacts').click()
  await page.waitForURL(root + path)
  await page.getByText(/No matching contacts/).waitFor()
  await select(page, 'Company').click()
  await page.getByRole('option', { name: 'River Office' }).waitFor()
})

test('two editors resolve overlapping writes and preserve independent edits', async t => {
  const path = '/contacts/seed-contact-02'
  const a = await open(t, path)
  const b = await open(t, path)
  await edit(a)
  await edit(b)
  await a.fill('#company', 'New office')
  await b.fill('#company', 'My office')
  await b.fill('#phone', '1234567890')
  await save(a)
  await saved(a)
  await save(b)
  await b.getByText(/Review the newer version/).waitFor()
  assert.equal(await b.inputValue('#company'), 'My office')
  assert.ok(await button(b, 'Apply to draft').isDisabled())
  await b.getByLabel(/Use latest/).check()
  await button(b, 'Apply to draft').click()
  assert.equal(await b.inputValue('#company'), 'New office')
  assert.equal(await b.inputValue('#phone'), '1234567890')
  await save(b)
  await saved(b)
  const current = await (await fetch(root + '/api' + path)).json()
  assert.equal(current.version, 3)
  assert.equal(current.company, 'New office')
  assert.equal(current.phone, '1234567890')
})

test('mobile tag toggle and recent activity survive reload and failed bulk assignment retries', async t => {
  const page = await open(t, '/contacts/seed-contact-09')
  await page.setViewportSize({ width: 375, height: 780 })
  await button(page, 'VIP').click()
  await page.getByText(/Tag added/).waitFor()
  await page.reload()
  await page.getByRole('button', { name: 'VIP', pressed: true }).click()
  await page.getByText(/Tag removed/).waitFor()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  await button(page, 'Back to contacts').click()
  await page.getByLabel('Select page').check()
  await choose(page, 'Tag to assign', 'VIP')
  await page.route('**/api/contacts/bulk-tags', route => route.fulfill({ status: 500 }), { times: 1 })
  await button(page, 'Assign to 5').click()
  await page.getByText(/Could not confirm VIP was added/).waitFor()
  await button(page, 'Assign to 5').click()
  await page.getByText('VIP added to 4 contacts. 1 already had it.').waitFor()
  assert.equal(await page.locator('.contact-cards .tags').getByText('VIP', { exact: true }).count(), 5)
})

test('browser Back protects a dirty draft and restores paginated search on confirmation', async t => {
  const page = await open(t, '/?q=415&sort=createdAt&order=desc')
  await button(page, 'Next').click()
  await page.waitForURL(/after=/)
  const path = page.url()
  await page.locator('tbody a').first().click()
  await edit(page)
  await page.fill('#firstName', 'Draft')
  const dialog = page.getByRole('dialog', { name: 'Discard unsaved changes?' })
  await page.goBack()
  // The safe action has focus, and Escape also keeps the draft.
  await dialog.getByRole('button', { name: 'Keep editing' }).and(page.locator(':focus')).waitFor()
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await page.waitForURL(/contacts\/seed-contact-/)
  assert.equal(await page.inputValue('#firstName'), 'Draft')
  await button(page, 'Back to contacts').click()
  await button(page, 'Discard changes').click()
  await page.waitForURL(path)
  assert.equal(await page.getByRole('searchbox').inputValue(), '415')
})

test('a lost response can be reconciled without writing the same change twice', async t => {
  const page = await open(t, '/contacts/seed-contact-07')
  await edit(page)
  await page.fill('#company', 'Confirmed office')
  await page.route('**/api/contacts/seed-contact-07', async route => {
    // Let Express commit, then drop only the response on the way back to the editor.
    const result = await route.fetch()
    assert.equal(result.status(), 200)
    await route.abort()
  }, { times: 1 })
  await save(page)
  await page.getByText(/Could not confirm the save/).waitFor()
  assert.equal(await page.inputValue('#company'), 'Confirmed office')
  await save(page)
  await button(page, 'Apply to draft').click()
  await button(page, 'Edit contact').waitFor()
  await page.getByText('Confirmed office', { exact: true }).waitFor()
  const history = await (await fetch(root + '/api/contacts/seed-contact-07/activity')).json()
  assert.equal(history.length, 1)
})

test('server field errors receive focus and a missing record leaves the draft readable', async t => {
  const page = await open(t, '/contacts/seed-contact-11')
  await edit(page)
  const endpoint = '**/api/contacts/seed-contact-11'
  await page.fill('#phone', '1234567890')
  await page.route(endpoint, route => route.fulfill({ status: 400, json: {
    code: 'VALIDATION_ERROR', message: 'Check phone.', fieldErrors: { phone: 'Unsupported extension.' },
  } }), { times: 1 })
  await save(page)
  await page.locator('#phone:focus').waitFor()
  assert.equal(await page.locator('#phone-error').textContent(), 'Unsupported extension.')
  await page.fill('#phone', '1234567891')
  await page.route(endpoint, route => route.fulfill({ status: 404, json: {
    code: 'CONTACT_NOT_FOUND', message: 'Contact not found.',
  } }), { times: 1 })
  await save(page)
  await page.getByText('Contact not found.').waitFor()
  assert.equal(await page.inputValue('#phone'), '1234567891')
  assert.ok(await button(page, 'Save changes').isDisabled())
})

test('a tag-only change elsewhere explains the conflict and keeps both edits', async t => {
  const path = '/contacts/seed-contact-10'
  const page = await open(t, path)
  await edit(page)
  await page.fill('#company', 'Tag office')
  for (const [method, tag] of [['DELETE', 'vip'], ['PUT', 'lead']]) {
    const response = await fetch(root + '/api' + path + '/tags/' + tag, { method })
    assert.equal(response.status, 200)
  }
  await save(page)
  const review = page.getByRole('region', { name: 'Review changes' })
  await review.getByText('Tags added: Lead.').waitFor()
  await review.getByText('Tags removed: VIP.').waitFor()
  await review.getByText(/None of the fields you can edit here changed/).waitFor()
  const assigned = page.getByRole('list', { name: 'Assigned tags' })
  assert.deepEqual(await assigned.getByRole('listitem').allTextContents(), ['Customer', 'Lead'])
  await button(page, 'Apply to draft').click()
  await save(page)
  await saved(page)
  const current = await (await fetch(root + '/api' + path)).json()
  assert.equal(current.company, 'Tag office')
  assert.deepEqual(current.tags.map(tag => tag.id), ['customer', 'lead'])
})

test('an unknown address offers a way back to the directory', async t => {
  const page = await open(t, '/does/not/exist')
  await page.getByRole('heading', { name: 'Page not found' }).waitFor()
  await page.getByRole('link', { name: 'Go to contacts' }).click()
  await page.getByRole('heading', { name: 'Contacts', exact: true }).waitFor()
})

test('Cancel confirms before discarding a draft and returns focus to Edit', async t => {
  const page = await open(t, '/contacts/seed-contact-12')
  await edit(page)
  await page.fill('#company', 'Draft office')
  await button(page, 'Cancel').click()
  await button(page, 'Keep editing').click()
  assert.equal(await page.inputValue('#company'), 'Draft office')
  await button(page, 'Cancel').click()
  await button(page, 'Discard changes').click()
  await button(page, 'Edit contact').and(page.locator(':focus')).waitFor()
  assert.equal(await page.getByText('Draft office').count(), 0)
})

test('dropdowns work from the keyboard and leave the value alone on Escape', async t => {
  const page = await open(t, '/')
  const sort = select(page, 'Sort by')
  const active = () => page.evaluate(() =>
    document.getElementById(document.activeElement.getAttribute('aria-activedescendant'))?.textContent)
  await sort.focus()
  await page.keyboard.press('ArrowDown')
  assert.equal(await sort.getAttribute('aria-expanded'), 'true')
  assert.equal(await active(), 'Name A–Z')
  await page.keyboard.press('End')
  assert.equal(await active(), 'Oldest first')
  await page.keyboard.press('Escape')
  assert.equal(await sort.getAttribute('aria-expanded'), 'false')
  assert.equal(await sort.textContent(), 'Name A–Z')
  assert.equal(page.url(), root + '/')

  // Typing finds an option by its first letters, then Enter commits it to the URL.
  await page.keyboard.type('new')
  assert.equal(await active(), 'Newest first')
  await page.keyboard.press('Enter')
  await page.waitForURL(/sort=createdAt&order=desc/)
  await sort.getByText('Newest first', { exact: true }).waitFor()

  // Space opens and selects even straight after typing, yet still continues a longer name.
  await sort.press(' ')
  await page.getByRole('option', { name: 'Newest first', selected: true }).waitFor()
  await page.keyboard.type('o ')
  await sort.getByText('Oldest first', { exact: true }).waitFor()
  await page.keyboard.type('name z')
  assert.equal(await active(), 'Name Z–A')
  await page.getByRole('heading', { name: 'Contacts', exact: true }).click()
  await page.getByRole('listbox').waitFor({ state: 'hidden' })
})

test('long values and dropdown menus fit phone and desktop sizes', async t => {
  const url = root + '/api/contacts/seed-contact-16'
  const { version } = await (await fetch(url)).json()
  const response = await fetch(url, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ version, changes: {
      lastName: 'Featherstonehaugh-Montgomery',
      email: 'a.very.long.address.without.spaces@regional-planning.example.com',
      company: 'International Consortium for Sustainable Architecture and Regional Planning',
    } }),
  })
  assert.equal(response.status, 200)
  const page = await open(t, '/')
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
  for (const width of [320, 375, 820, 1280]) {
    await page.setViewportSize({ width, height: 700 })
    const card = await page.getByRole('region', { name: 'Contact directory' }).boundingBox()
    const next = await button(page, 'Next').boundingBox()
    assert.ok(next.x + next.width < card.x + card.width, `Next is fully visible at ${width}px`)
    for (const name of ['Company', 'Tag', 'Sort by', 'Rows per page']) {
      await select(page, name).click()
      const box = await page.getByRole('listbox').boundingBox()
      assert.ok(box.x >= 0 && box.x + box.width <= width, `${name} fits ${width}px`)
      assert.ok(box.y >= 0 && box.y + box.height <= 700, `${name} is fully visible at ${width}px`)
      assert.ok(await fits(), `${name} doesn't widen the page at ${width}px`)
      await page.keyboard.press('Escape')
    }
  }
  await page.goto(root + '/contacts/seed-contact-16')
  await button(page, 'Edit contact').waitFor()
  for (const width of [320, 375, 820, 1280]) {
    await page.setViewportSize({ width, height: 700 })
    assert.ok(await fits(), `Contact page fits ${width}px`)
  }
})

test('keyboard focus stays put while pages, tags and bulk changes load', async t => {
  const page = await open(t, '/')
  const focused = locator => locator.and(page.locator(':focus')).waitFor()
  const press = async name => {
    await button(page, name).focus()
    await page.keyboard.press('Enter')
  }
  // Hold a request open, press the control twice, and check focus before and after the response.
  async function pressTwice(name, url, done, { busyName = name, next = button(page, name) } = {}) {
    let release, sent = 0
    const gate = new Promise(resolve => { release = resolve })
    await page.route(url, async route => {
      sent++
      await gate
      await route.continue()
    })
    try {
      await press(name)
      await page.locator('button:focus[aria-disabled="true"]').waitFor()
      await page.keyboard.press('Enter')
      await focused(button(page, busyName))
    } finally { release() }
    await done.waitFor()
    await focused(next)
    assert.equal(sent, 1, `${name} sends one request`)
    await page.unroute(url)
  }

  await page.getByText('1–5 of 18 contacts').waitFor()
  await pressTwice('Next', '**/api/contacts?*', page.getByText('6–10 of 18 contacts'))
  // Previous turns off on the first page and still keeps its place.
  await pressTwice('Previous', '**/api/contacts?*', page.getByText('1–5 of 18 contacts'))
  assert.ok(await button(page, 'Previous').isDisabled())

  // The bulk controls disappear after assigning, so focus moves to the checkbox beside them.
  await page.getByLabel('Select page').check()
  await choose(page, 'Tag to assign', 'VIP')
  await pressTwice('Assign to 5', '**/api/contacts/bulk-tags', page.getByText(/^VIP added to \d/),
    { busyName: 'Assigning…', next: page.getByLabel('Select page') })

  // Clear all, First page and Try again also disappear, so focus moves to the heading.
  const heading = page.getByRole('heading', { name: 'Contacts', exact: true })
  await choose(page, 'Tag', 'Customer')
  await press('Clear all')
  await focused(heading)
  await page.goto(root + '/?after=broken')
  await press('First page')
  await focused(heading)
  await page.route('**/api/contacts?*', route => route.fulfill({ status: 500 }))
  await page.goto(root + '/?q=Leah')
  await button(page, 'Try again').waitFor()
  await page.unroute('**/api/contacts?*')
  await press('Try again')
  await focused(heading)

  await page.goto(root + '/contacts/seed-contact-13')
  await page.getByText('Select a tag to add or remove it immediately.').waitFor()
  await pressTwice('Prospect', '**/api/contacts/seed-contact-13/tags/*', page.getByText('Tags updated.'))
})

test('disabled controls ignore hover and show a not-allowed cursor', async t => {
  const page = await open(t, '/')
  const style = locator => locator.evaluate(node => {
    const { backgroundColor, borderColor, boxShadow, color, cursor } = getComputedStyle(node)
    return { backgroundColor, borderColor, boxShadow, color, cursor }
  })
  const unchangedOnHover = async locator => {
    assert.ok(await locator.isDisabled())
    await page.mouse.move(0, 0)
    const before = await style(locator)
    // Playwright waits for enabled controls by default, so force the pointer onto this one.
    await locator.hover({ force: true })
    assert.deepEqual(await style(locator), before)
    assert.equal(before.cursor, 'not-allowed')
  }
  await page.getByText('1–5 of 18 contacts').waitFor()
  await unchangedOnHover(button(page, 'Previous'))
  await page.getByLabel('Select page').check()
  await unchangedOnHover(button(page, 'Assign to 5'))

  // Hold a write open to inspect the controls it locks.
  let release
  const gate = new Promise(resolve => { release = resolve })
  await page.route('**/api/contacts/bulk-tags', async route => {
    await gate
    await route.fulfill({ status: 500 })
  }, { times: 1 })
  await choose(page, 'Tag to assign', 'VIP')
  await button(page, 'Assign to 5').click()
  try {
    await page.getByText('Assigning…').waitFor()
    await unchangedOnHover(select(page, 'Tag to assign'))
    await unchangedOnHover(page.getByLabel('Select page'))
  } finally { release() }

  await page.goto(root + '/contacts/seed-contact-13')
  await edit(page)
  await unchangedOnHover(button(page, 'Save changes'))
  await button(page, 'Cancel').click()
  const held = new Promise(resolve => { release = resolve })
  await page.route('**/tags/*', async route => {
    await held
    await route.fulfill({ status: 500 })
  }, { times: 1 })
  await button(page, 'VIP').click()
  try {
    await page.getByText('Updating tags…').waitFor()
    await unchangedOnHover(button(page, 'Lead'))
  } finally { release() }
})

test('the pager shows the current page through navigation, reload and a new page size', async t => {
  const page = await open(t, '/')
  const at = async (range, number) => {
    await page.getByText(`${range} of 18 contacts`, { exact: true }).waitFor()
    await page.getByText(number, { exact: true }).waitFor()
  }
  await at('1–5', 'Page 1 of 4')
  await button(page, 'Next').click()
  await at('6–10', 'Page 2 of 4')
  await page.reload()
  await at('6–10', 'Page 2 of 4')
  await button(page, 'Next').click()
  await at('11–15', 'Page 3 of 4')
  await button(page, 'Next').click()
  await at('16–18', 'Page 4 of 4')
  assert.ok(await button(page, 'Next').isDisabled())
  await button(page, 'Previous').click()
  await at('11–15', 'Page 3 of 4')
  await page.goBack()
  await at('16–18', 'Page 4 of 4')
  await choose(page, 'Rows per page', '10')
  await at('1–10', 'Page 1 of 2')
  await page.getByRole('searchbox').fill('no such contact')
  await page.getByText('0 contacts', { exact: true }).waitFor()
  assert.equal(await page.getByText(/^Page \d/).count(), 0)
})

test('pinned rows stay in view and Next starts the new page from its first contact', async t => {
  const page = await open(t, '/?limit=10')
  const home = page.getByRole('link', { name: 'CRM Workspace home' })
  const pages = number => page.getByText(`Page ${number} of 2`, { exact: true }).waitFor()
  const box = locator => locator.filter({ visible: true }).first().boundingBox()
  const scrollTo = y => page.evaluate(y => scrollTo({ top: y, behavior: 'instant' }), y)
  for (const [width, height] of [[1280, 560], [820, 700], [375, 667]]) {
    const size = `at ${width}px`
    await page.setViewportSize({ width, height })
    await pages(1)
    await scrollTo(300)
    const header = await box(home)
    assert.ok(header.y >= 0 && header.y < 10, `The header is pinned ${size}`)
    const next = await box(button(page, 'Next'))
    assert.ok(next.y > height - 80 && next.y + next.height <= height, `Next is pinned ${size}`)
    if (width === 1280) {
      const column = await box(page.getByRole('columnheader', { name: 'Name' }))
      assert.ok(Math.abs(column.y - 56) <= 1, 'Column names sit under the header')
    }

    await scrollTo(100_000)
    await button(page, 'Next').click()
    await pages(2)
    const first = await box(page.locator('.contact-name'))
    assert.ok(first.y > 56 && first.y < 200, `The first contact is on screen ${size}`)
    await scrollTo(0)
    await button(page, 'Previous').click()
    await pages(1)
    assert.equal(await page.evaluate(() => scrollY), 0, `Paging from the top does not scroll ${size}`)
  }

  // On a phone, the tag bar takes the header's place instead of stacking below it.
  await scrollTo(400)
  await page.getByRole('list', { name: 'Contacts' }).getByRole('checkbox').nth(2).check()
  await scrollTo(400)
  assert.ok((await box(page.getByRole('checkbox', { name: 'Select page' }))).y < 48)
  assert.ok((await home.boundingBox()).y < 0)

  // A short screen keeps its height for contacts.
  await page.setViewportSize({ width: 740, height: 360 })
  await scrollTo(400)
  assert.ok((await home.boundingBox()).y < 0)
})

test('the logo returns to a fresh first page and warns before losing edits', async t => {
  const page = await open(t, '/?q=ca&sort=createdAt&limit=10')
  const home = page.getByRole('link', { name: 'CRM Workspace home' })
  const search = page.getByRole('searchbox')
  await page.getByRole('link', { name: 'Casey Morgan' }).first().waitFor()
  await search.fill('unfinished')
  await home.click()
  await page.getByText('1–5 of 18 contacts', { exact: true }).waitFor()
  assert.equal(page.url(), root + '/')
  assert.equal(await search.inputValue(), '')

  await page.goto(root + '/contacts/seed-contact-15')
  await edit(page)
  await page.fill('#company', 'Unsaved office')
  const warning = page.waitForEvent('dialog')
  const pressed = home.click({ noWaitAfter: true })
  const dialog = await warning
  assert.equal(dialog.type(), 'beforeunload')
  await dialog.dismiss()
  await pressed
  assert.equal(await page.inputValue('#company'), 'Unsaved office')
})

test('the sorted column tells screen readers its direction', async t => {
  const page = await open(t, '/')
  const header = (name, sort) => page.locator(`th[aria-sort="${sort}"]`).getByText(name, { exact: true }).waitFor()
  await header('Name', 'ascending')
  await choose(page, 'Sort by', 'Name Z–A')
  await header('Name', 'descending')
  await choose(page, 'Sort by', 'Newest first')
  await header('Created', 'descending')
  assert.equal(await page.locator('th[aria-sort]').count(), 1)
  await choose(page, 'Sort by', 'Oldest first')
  await header('Created', 'ascending')
})

test('the contact page loads on demand and recovers when its code cannot be fetched', async t => {
  const page = await open(t, '/')
  const pageCode = /ContactDetailsPage-[^/]+\.js$/
  const requests = []
  page.on('request', request => { if (pageCode.test(request.url())) requests.push(request) })
  await page.reload()
  await page.getByText('1–5 of 18 contacts').waitFor()
  assert.equal(requests.length, 0)

  let release
  const gate = new Promise(resolve => { release = resolve })
  await page.route(pageCode, async route => {
    await gate
    await route.abort()
  }, { times: 1 })
  await page.getByRole('link', { name: 'Anika Shah' }).click()
  try {
    await page.getByText('Loading contact…').waitFor()
  } finally { release() }
  await page.getByRole('heading', { name: 'This page could not load' }).waitFor()
  assert.equal(page.url(), root + '/contacts/seed-contact-02')
  await button(page, 'Try again').click()
  await page.getByRole('heading', { name: 'Anika Shah' }).waitFor()
  await button(page, 'Back to contacts').click()
  await page.getByText('1–5 of 18 contacts').waitFor()
})

const search = page => page.getByRole('searchbox', { name: 'Search contacts' })
const names = page => page.locator('tbody th').allInnerTexts()
const listTerm = request => {
  const url = new URL(request.url())
  return url.pathname === '/api/contacts' ? url.searchParams.get('q') : null
}

test('fast typing sends one search after the pause and adds one history entry', async t => {
  const page = await open(t, '/')
  await page.getByText('1–5 of 18 contacts').waitFor()
  const terms = []
  page.on('request', request => { if (listTerm(request)) terms.push(listTerm(request)) })
  // Drive the page's clock by hand so a slow machine cannot stretch the gaps between keys.
  await page.clock.install()
  await page.clock.pauseAt(Date.now() + 60_000)
  for (const letter of 'casey') {
    await search(page).press(letter)
    await page.clock.runFor(200)
  }
  await page.clock.runFor(99)
  assert.equal(page.url(), root + '/')
  assert.deepEqual(terms, [])
  await page.clock.runFor(1)
  await page.clock.resume()
  await page.waitForURL(root + '/?q=casey')
  await page.getByText('1–2 of 2 contacts').waitFor()
  assert.deepEqual(terms, ['casey'])
  await page.goBack()
  await page.waitForURL(root + '/')
  assert.equal(await search(page).inputValue(), '')
})

test('a pause while typing keeps the space and any later letters', async t => {
  const page = await open(t, '/')
  await page.getByText('1–5 of 18 contacts').waitFor()
  await search(page).pressSequentially('Casey ')
  // The search runs during the pause and must leave the unfinished text alone.
  await page.waitForURL(root + '/?q=Casey')
  await page.getByText('1–2 of 2 contacts').waitFor()
  assert.equal(await search(page).inputValue(), 'Casey ')
  await search(page).pressSequentially('Morgan')
  await page.waitForURL(root + '/?q=Casey+Morgan')
  assert.equal(await search(page).inputValue(), 'Casey Morgan')
  await page.getByText('1–2 of 2 contacts').waitFor()
  // Back still restores the earlier search.
  await page.goBack()
  await page.waitForURL(root + '/?q=Casey')
  assert.equal(await search(page).inputValue(), 'Casey')
})

// Hold the first search open while a second one finishes.
async function overtake(page) {
  await page.getByText('1–5 of 18 contacts').waitFor()
  let release
  const gate = new Promise(resolve => { release = resolve })
  await page.route('**/api/contacts?q=casey*', async route => {
    await gate
    await route.continue()
  }, { times: 1 })
  const started = page.waitForRequest(request => listTerm(request) === 'casey')
  await search(page).fill('casey')
  await search(page).press('Enter')
  const first = await started
  await search(page).fill('leah')
  await search(page).press('Enter')
  await page.getByText('1–1 of 1 contact', { exact: true }).waitFor()
  return { first, release }
}

test('a newer search cancels the one it replaces', async t => {
  const page = await open(t, '/')
  const canceled = page.waitForEvent('requestfailed', request => listTerm(request) === 'casey')
  const { release } = await overtake(page)
  try {
    assert.equal((await canceled).failure().errorText, 'net::ERR_ABORTED')
  } finally { release() }
  assert.match((await names(page)).join(), /Leah Nguyen/)
})

test('a late response never replaces the results of a newer search', async t => {
  const page = await open(t, '/')
  // Ignore cancellation so the older response really does arrive last.
  await page.evaluate(() => {
    const send = window.fetch
    window.fetch = (url, options) => send(url, { ...options, signal: undefined })
  })
  const { first, release } = await overtake(page)
  release()
  await (await first.response()).finished()
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
  assert.equal(await search(page).inputValue(), 'leah')
  assert.equal(page.url(), root + '/?q=leah')
  assert.match((await names(page)).join(), /^\s*LN\s*Leah Nguyen\s*$/)
})

test('a shared link opens with the same search, filters, sort and page size', async t => {
  const page = await open(t, '/?q=ca&company=Northline+Health&tagId=prospect&sort=createdAt&order=desc&limit=10')
  await page.getByText('1–1 of 1 contact', { exact: true }).waitFor()
  assert.equal(await search(page).inputValue(), 'ca')
  for (const [name, value] of [
    ['Company', 'Northline Health'], ['Tag', 'Prospect'], ['Sort by', 'Newest first'], ['Rows per page', '10'],
  ]) await select(page, name).getByText(value, { exact: true }).waitFor()
  assert.match((await names(page)).join(), /Casey Morgan/)
})

test('an invalid link falls back to defaults and a bad cursor offers the first page', async t => {
  const page = await open(t, '/?q=c&sort=salary&order=sideways&limit=7')
  await page.getByText('1–5 of 18 contacts').waitFor()
  await page.getByRole('alert').getByText('Enter at least 2 characters.').waitFor()
  assert.equal(await search(page).inputValue(), 'c')
  await select(page, 'Sort by').getByText('Name A–Z', { exact: true }).waitFor()
  await select(page, 'Rows per page').getByText('5', { exact: true }).waitFor()
  await page.goto(root + '/?after=not-a-cursor')
  await button(page, 'First page').click()
  await page.waitForURL(root + '/')
  await page.getByText('1–5 of 18 contacts').waitFor()
})

test('Back and Forward restore the search text, controls and results together', async t => {
  const page = await open(t, '/')
  const shows = async (text, sort, range) => {
    await page.getByText(range, { exact: true }).waitFor()
    await select(page, 'Sort by').getByText(sort, { exact: true }).waitFor()
    assert.equal(await search(page).inputValue(), text)
  }
  await shows('', 'Name A–Z', '1–5 of 18 contacts')
  await search(page).fill('casey')
  await shows('casey', 'Name A–Z', '1–2 of 2 contacts')
  await choose(page, 'Sort by', 'Newest first')
  await shows('casey', 'Newest first', '1–2 of 2 contacts')
  await search(page).fill('leah')
  await shows('leah', 'Newest first', '1–1 of 1 contact')
  // One character is never applied, so Back must drop it rather than leave it in the field.
  await search(page).fill('x')
  await page.goBack()
  await shows('casey', 'Newest first', '1–2 of 2 contacts')
  await page.goBack()
  await shows('casey', 'Name A–Z', '1–2 of 2 contacts')
  await page.goBack()
  await shows('', 'Name A–Z', '1–5 of 18 contacts')
  await page.goForward()
  await shows('casey', 'Name A–Z', '1–2 of 2 contacts')
})

test('losing the connection shows an error, and reconnecting loads the page', async t => {
  const page = await open(t, '/')
  await page.getByText('1–5 of 18 contacts').waitFor()
  await page.context().setOffline(true)
  await button(page, 'Next').click()
  await page.getByRole('alert').getByText('Could not load contacts.').waitFor()
  await page.context().setOffline(false)
  await page.getByText('6–10 of 18 contacts').waitFor()
  assert.equal(await page.getByRole('alert').count(), 0)

  // Visit one contact first so the page's code is loaded and only its data is missing.
  await page.locator('tbody a').first().click()
  await button(page, 'Edit contact').waitFor()
  await button(page, 'Back to contacts').click()
  const link = page.locator('tbody a').nth(1)
  const name = (await link.innerText()).split('\n').at(-1).trim()
  await page.context().setOffline(true)
  await link.click()
  await page.getByRole('alert').getByText('Could not load this contact.').waitFor()
  await page.context().setOffline(false)
  await page.getByRole('heading', { name }).waitFor()
})

test('contact dates and activity show the same local day', async t => {
  const context = await browser.newContext({ locale: 'en-US', timezoneId: 'Asia/Kolkata' })
  t.after(() => context.close())
  const page = await context.newPage()
  page.setDefaultTimeout(6000)
  // Late evening in UTC is already the next morning in India.
  const time = '2026-03-10T20:54:00.000Z'
  const contact = await (await fetch(root + '/api/contacts/seed-contact-14')).json()
  await page.route('**/api/contacts/seed-contact-14', route => route.fulfill({ json: { ...contact, updatedAt: time } }))
  await page.route('**/api/contacts/seed-contact-14/activity', route => route.fulfill({ json: [
    { id: 'event', contactId: contact.id, type: 'CONTACT_UPDATED', tagName: null, createdAt: time },
  ] }))
  await page.goto(root + '/contacts/seed-contact-14')
  const shown = page.locator(`time[datetime="${time}"]`)
  await shown.nth(1).waitFor()
  const texts = await shown.allInnerTexts()
  assert.equal(texts.length, 2)
  for (const text of texts) assert.match(text, /^Mar 11, 2026/)
})

test('closing the tab warns only while edits are unsaved', async t => {
  // Closing a page from open() ends its whole browser context, which skips the warning.
  const context = await browser.newContext()
  t.after(() => context.close())
  const page = await context.newPage()
  page.setDefaultTimeout(6000)
  await page.goto(root + '/contacts/seed-contact-15')
  await edit(page)
  await page.fill('#company', 'Unsaved office')
  const warning = page.waitForEvent('dialog')
  await page.close({ runBeforeUnload: true })
  const dialog = await warning
  assert.equal(dialog.type(), 'beforeunload')
  await dialog.dismiss()
  assert.equal(await page.inputValue('#company'), 'Unsaved office')

  await button(page, 'Cancel').click()
  await button(page, 'Discard changes').click()
  await button(page, 'Edit contact').waitFor()
  // With nothing to lose, the tab closes without asking.
  const outcome = Promise.race([
    page.waitForEvent('close').then(() => 'closed'),
    page.waitForEvent('dialog').then(async late => { await late.dismiss(); return 'warned' }, () => 'closed'),
  ])
  await page.close({ runBeforeUnload: true })
  assert.equal(await outcome, 'closed')
})

// Pause a request until the test lets it finish.
async function hold(page, url, respond = route => route.continue()) {
  let release
  const gate = new Promise(resolve => { release = resolve })
  await page.route(url, async route => {
    await gate
    await respond(route)
  }, { times: 1 })
  return release
}
const scrollTo = (page, y) => page.evaluate(y => window.scrollTo({ top: y, behavior: 'instant' }), y)
const scrolled = (page, y) => page.waitForFunction(y => Math.abs(scrollY - y) <= 1, y)

test('the bulk tag result stays in view while scrolled and after a page change', async t => {
  const page = await open(t, '/?limit=10')
  const inView = async locator => {
    await locator.waitFor()
    const { y, height } = await locator.boundingBox()
    assert.ok(y >= 0 && y + height <= page.viewportSize().height, `The result is on screen, not at ${y}px`)
  }
  const dismiss = button(page, 'Dismiss message')
  for (const [width, height] of [[1280, 500], [375, 667]]) {
    await page.setViewportSize({ width, height })
    await page.getByText('1–10 of 18 contacts').waitFor()
    const last = page.getByRole('checkbox', { name: /^Select (?!page)/ }).last()
    await last.check()
    await choose(page, 'Tag to assign', 'Lead')
    assert.ok(await page.evaluate(() => scrollY) > 0)
    await button(page, 'Assign to 1').click()
    await inView(page.getByText(/^Lead added to \d contact/))
    const { y } = await last.boundingBox()
    await dismiss.click()
    await dismiss.waitFor({ state: 'hidden' })
    assert.ok(Math.abs((await last.boundingBox()).y - y) <= 1, 'Dismissing does not move the contacts')
  }

  // Leave the page while the request runs. Its result, good or bad, still arrives.
  for (const [respond, result] of [
    [undefined, /^Lead added to/],
    [route => route.fulfill({ status: 500 }), /^Could not confirm Lead was added/],
  ]) {
    await page.goto(root + '/?limit=10')
    await page.getByLabel('Select page').check()
    await choose(page, 'Tag to assign', 'Lead')
    const release = await hold(page, '**/api/contacts/bulk-tags', respond)
    await button(page, 'Assign to 10').click()
    await button(page, 'Next').click()
    await page.getByText('Adding Lead…').waitFor()
    release()
    await inView(page.getByText(result))
    // Once shown, it leaves with the page.
    await button(page, 'Previous').click()
    await page.getByText('1–10 of 18 contacts').waitFor()
    assert.equal(await page.getByText(result).count(), 0)
  }

  // A search without matches has no tag bar, but still reports the result.
  await page.getByLabel('Select page').check()
  await choose(page, 'Tag to assign', 'Lead')
  const release = await hold(page, '**/api/contacts/bulk-tags')
  await button(page, 'Assign to 10').click()
  await search(page).fill('no such contact')
  await page.getByText('No contacts match this search.').waitFor()
  release()
  await page.getByText(/^Lead added to/).waitFor()
})

test('editing during your own tag change saves without a conflict', async t => {
  const path = '/contacts/seed-contact-17'
  const page = await open(t, path)
  const release = await hold(page, '**/seed-contact-17/tags/*')
  await page.getByRole('button', { name: 'VIP', pressed: false }).click()
  await edit(page)
  await page.fill('#company', 'Quick office')
  await page.getByText('Updating tags…').waitFor()
  assert.ok(await button(page, 'Save changes').isDisabled())
  // Enter in a field must wait as well.
  await page.press('#company', 'Enter')
  release()
  await page.getByText('Updating tags…').waitFor({ state: 'hidden' })
  assert.equal(await page.getByText(/changed elsewhere/).count(), 0)
  assert.equal(await page.inputValue('#company'), 'Quick office')
  await save(page)
  await saved(page)
  const current = await (await fetch(root + '/api' + path)).json()
  assert.equal(current.company, 'Quick office')
  assert.ok(current.tags.some(tag => tag.id === 'vip'))
})

test('another person editing during your tag change still needs a review, shown as a warning', async t => {
  const path = '/contacts/seed-contact-18'
  const page = await open(t, path)
  const background = locator => locator.evaluate(node => getComputedStyle(node).backgroundColor)
  const release = await hold(page, '**/seed-contact-18/tags/*')
  await button(page, 'VIP').click()
  await edit(page)
  await page.fill('#company', 'My office')
  const { version } = await (await fetch(root + '/api' + path)).json()
  const other = await fetch(root + '/api' + path, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ version, changes: { company: 'Their office' } }),
  })
  assert.equal(other.status, 200)
  release()
  const notice = page.getByText(/changed elsewhere/)
  await notice.waitFor()
  const warning = await background(notice)
  await save(page)
  await page.getByLabel('Keep mine — My office').check()
  await page.getByLabel('Use latest — Their office').waitFor()
  await button(page, 'Apply to draft').click()
  await save(page)
  await saved(page)
  assert.notEqual(warning, await background(page.getByText('Contact saved.')))
})

test('the list keeps its scroll position after discarding edits, and new pages start at the top', async t => {
  const page = await open(t, '/?limit=10')
  await page.setViewportSize({ width: 375, height: 667 })
  await page.getByText('1–10 of 18 contacts').waitFor()
  const link = page.getByRole('list', { name: 'Contacts' }).getByRole('link').nth(4)
  for (const leave of [() => button(page, 'Back to contacts').click(), () => page.goBack()]) {
    // Place the link mid-screen so that pressing it does not scroll the page first.
    await link.evaluate(node => node.scrollIntoView({ block: 'center', behavior: 'instant' }))
    const position = await page.evaluate(() => scrollY)
    assert.ok(position > 300)
    await link.click()
    await button(page, 'Edit contact').waitFor()
    await scrolled(page, 0)
    await edit(page)
    await page.fill('#company', 'Unsaved office')
    await leave()
    await button(page, 'Discard changes').click()
    await page.getByText('1–10 of 18 contacts').waitFor()
    await scrolled(page, position)
  }

  // A reload keeps the position too, even while contacts are still loading.
  await scrollTo(page, 700)
  const release = await hold(page, '**/api/contacts?*')
  await page.reload()
  await page.getByText('Loading contacts…').waitFor()
  release()
  await page.getByText('1–10 of 18 contacts').waitFor()
  await scrolled(page, 700)

  // Filtering keeps the position. The logo opens a new page, even after leaving one part way down.
  await scrollTo(page, 150)
  await select(page, 'Sort by').click()
  const position = await page.evaluate(() => scrollY)
  assert.ok(position > 0)
  await page.keyboard.type('name z')
  await page.keyboard.press('Enter')
  await page.waitForURL(/order=desc/)
  await page.getByText('1–10 of 18 contacts').waitFor()
  await scrolled(page, position)
  await page.goto(root + '/')
  await page.getByText('1–5 of 18 contacts').waitFor()
  await scrollTo(page, 300)
  await page.getByRole('link', { name: 'CRM Workspace home' }).click()
  await page.waitForFunction(() => scrollY === 0)
  await page.getByText('1–5 of 18 contacts').waitFor()
  assert.equal(await page.evaluate(() => scrollY), 0)
})
