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
  await page.locator('option', { hasText: 'River Office' }).waitFor({ state: 'attached' })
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
  await page.getByLabel('Tag to assign').selectOption('vip')
  await page.route('**/api/contacts/bulk-tags', route => route.fulfill({ status: 500 }), { times: 1 })
  await button(page, 'Assign to 5').click()
  await page.getByText(/Could not confirm assignment/).waitFor()
  await button(page, 'Assign to 5').click()
  await page.getByText(/Added to 4. Already assigned to 1/).waitFor()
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
  page.once('dialog', dialog => dialog.dismiss())
  await page.goBack()
  await page.waitForURL(/contacts\/seed-contact-/)
  assert.equal(await page.inputValue('#firstName'), 'Draft')
  page.once('dialog', dialog => dialog.accept())
  await button(page, 'Back to contacts').click()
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
