import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'

const site = 'http://localhost:3000'
for (const width of [1400, 390]) {
  test('student workflow at ' + width + 'px', {timeout: 75000}, async t => {
    const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH || undefined})
    t.after(() => browser.close())
    const page = await browser.newPage({viewport: {width, height: 920}})
    const button = name => page.getByRole('button', {name, exact:true})
    const errors = []
    const password = randomUUID()
    page.on('pageerror', e => errors.push(e.message))
    page.setDefaultTimeout(10000)
    await page.goto(site, {waitUntil:'networkidle'})
    await button('Move Orbit to Applied').click()
    await page.getByText('Orbit moved to Applied.').waitFor()
    await button('Create free account').click()
    await page.locator('[name=name]').fill('Rory Demo')
    await page.locator('[name=email]').fill(randomUUID() + '@example.org')
    await page.locator('[name=password]').fill(password)
    await button('Create account').click()
    await button('Skip for now').click()
    await button('Add application').click()
    await page.getByLabel('Company', {exact:true}).fill('Orbit')
    await page.getByLabel('Role', {exact:true}).fill('Backend engineer')
    await page.getByLabel('Recruiter or contact details').fill('careers@example.org')
    await page.getByLabel('Next follow-up').fill('2028-04-04')
    await button('Save application').click()
    const download = page.waitForEvent('download')
    await button('Export calendar').click()
    const ics = await readFile(await (await download).path(), 'utf8')
    assert.match(ics, /DTSTART;VALUE=DATE:20280404/)
    assert.match(ics, /CLASS:PRIVATE/)
    await button('View board').click()
    await button('Contacts').click()
    await page.getByRole('heading', {name:'careers@example.org'}).waitFor()
    await button('Contacts').click()
    const updated = page.waitForResponse(r => r.url().includes('/api/applications/') && r.request().method() === 'PATCH')
    await page.getByLabel('Stage at Orbit').selectOption('Applied')
    assert.equal((await updated).status(),200)
    await button('Documents for Orbit').click()
    await button('Create from template').click()
    await button('Save draft').click()
    await page.getByText('Saved', {exact:true}).first().waitFor()
    await page.reload({waitUntil:'networkidle'})
    await button('View board').click()
    assert.equal(await page.getByLabel('Stage at Orbit').inputValue(), 'Applied')
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    const removed = await page.request.delete(site + '/api/me', {headers:{Origin:site}, data:{password}})
    assert.equal(removed.status(),200)
    assert.deepEqual(errors, [])
  })
}
