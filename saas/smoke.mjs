import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

// Only runs against a local test server with external providers disabled.
const origin = process.env.TEST_ORIGIN || 'http://localhost:3000'
const server = process.env.TEST_API || 'http://127.0.0.1:4000'
for (const host of [origin, server]) {
  if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(host).hostname)) {
    throw new Error('Tests require a local server.')
  }
}

function student(name) {
  let cookie = ''
  const credentials = { email: randomUUID() + '@example.org', password: randomUUID() }
  async function send(path, method = 'GET', body, status = 200, site = origin) {
    const res = await fetch(server + '/api' + path, {
      method, redirect: 'error',
      headers: { Origin: site, Cookie: cookie, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    })
    const data = await res.json()
    assert.equal(res.status, status, method + ' ' + path + ' returned ' + res.status + ' ' + (data.message || ''))
    if (path === '/auth/login' || path === '/auth/register') {
      const session = res.headers.get('set-cookie')
      if (status < 300) {
        assert.match(session, /HttpOnly/i)
        assert.match(session, /SameSite=Lax/i)
        cookie = session.split(';')[0]
      }
    }
    return data
  }
  return {
    send,
    register: () => send('/auth/register', 'POST', { name, ...credentials }, 201),
    login: () => send('/auth/login', 'POST', credentials),
    delete: () => send('/me', 'DELETE', {password: credentials.password})
  }
}

test('two new accounts have isolated data and revocable sessions', async () => {
  const a = student('Rory'), b = student('Jules')
  assert.equal((await a.send('/health')).ok, true)
  for (const path of ['/applications','/me','/export','/discover','/features','/integrations']) {
    await a.send(path, 'GET', undefined, 401)
  }
  assert.equal((await a.register()).plan, 'free')
  await b.register()
  const profile = { skills: ['TypeScript', 'PostgreSQL'], locations: ['Paris'], months: 5 }
  await a.send('/me', 'PATCH', profile, 403, 'https://other.example')
  await a.send('/me', 'PATCH', {plan: 'premium'}, 400)
  await a.send('/me', 'PATCH', profile)
  assert.deepEqual((await b.send('/me')).profile.skills, [])
  const job = { company:'Demo Studio', role:'Backend internship', contact:'hiring@example.org' }
  const created = await a.send('/applications', 'POST', job, 201)
  const path = '/applications/' + created.id
  assert.deepEqual(await b.send('/applications'), [])
  await b.send(path, 'GET', undefined, 404)
  await b.send(path, 'PATCH', {stage:'Applied'}, 404)
  await b.send(path, 'DELETE', {}, 404)
  const draft = {applicationId:created.id,kind:'Cover letter',language:'fr',ai:false}
  await b.send('/draft', 'POST', draft, 404)
  const letter = await a.send('/draft', 'POST', draft, 201)
  assert.match(letter.text, /Rory/)
  assert.match(letter.text, /Demo Studio/)
  assert.equal(letter.ai, false)
  const cv = await a.send('/cv','POST',{text:'Education\nComputer Science\nSkills\nReact and Docker'},201)
  assert.ok(cv.skills.includes('Docker'))
  assert.deepEqual((await a.send('/me')).profile.skills, profile.skills, 'import needs review')
  await a.send(path, 'PATCH', { stage:'Applied', drafts:{ 'cover-fr':letter.text }, followUp:'2027-01-03' })
  const myData = await a.send('/export')
  assert.equal(myData.applications[0].drafts['cover-fr'], letter.text)
  assert.doesNotMatch(JSON.stringify(myData), /passwordHash|gmailToken|stripeCustomerId|digest/)
  assert.deepEqual((await b.send('/export')).applications, [])
  await a.send('/auth/logout', 'POST', {})
  await a.send('/me', 'GET', undefined, 401)
  await a.login()
  assert.equal((await a.send(path)).stage, 'Applied')
  await a.delete()
  await a.send('/me','GET',undefined,401)
  assert.equal((await b.send('/me')).profile.name, 'Jules')
  await b.delete()
})
