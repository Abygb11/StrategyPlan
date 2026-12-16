import assert from 'node:assert/strict'
import { createServer } from 'node:net'
import { scryptSync, randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const serverPath = fileURLToPath(new URL('../server.mjs', import.meta.url))
const password = 'correct horse battery staple'
const salt = randomBytes(32).toString('hex')
const passwordHash = scryptSync(password, salt, 64).toString('hex')

function fixture() {
  const keys = ['R', 'C', 'prev', 'yearAgo', 'orders', 'mrrShare', 'conv', 'clients', 'cac', 'churn', 'prom', 'pas', 'det', 'rec', 'inv', 'dso', 'dpo', 'fill', 'logist', 'personal', 'admin', 'da', 'int', 'tax', 'capex', 'princ', 'grow', 'cash', 'debtCP', 'otherCP', 'debtLP', 'fixed', 'compras', 'flete', 'merma']
  return {
    metadata: { clientName: 'Cliente de prueba', title: 'Reporte de prueba', reportDate: '30/11/2026', meetingDate: '12/11/2026', period: 'Noviembre 2026' },
    panels: Array.from({ length: 9 }, (_, index) => `Sección ${index + 1}`),
    base: Object.fromEntries(keys.map(key => [key, 1])),
    history: Object.fromEntries(['ventas', 'dso', 'churn', 'burn', 'cash'].map(key => [key, Array(12).fill(1)])),
    products: Array.from({ length: 8 }, (_, index) => [`Producto ${index + 1}`, 10, 5]),
    channels: Array.from({ length: 4 }, (_, index) => [`Canal ${index + 1}`, 25, 10]),
    topClients: [['Cliente 1', 17], ['Cliente 2', 12], ['Cliente 3', 9]],
    debtSources: [['Banco A', 62], ['Banco B', 24], ['Arrendadora', 14]],
    copy: { quote: 'Pregunta', summary: 'Resumen', recommendation: 'Recomendación', conclusion: 'Conclusión' },
  }
}

test('report API autentica, valida y conserva cambios', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'syderal-report-test-'))
  const portServer = createServer()
  await new Promise(resolve => portServer.listen(0, '127.0.0.1', resolve))
  const { port } = portServer.address()
  await new Promise(resolve => portServer.close(resolve))

  const child = spawn(process.execPath, [serverPath], {
    cwd: directory,
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), REPORT_PASSWORD_SALT: salt, REPORT_PASSWORD_HASH: passwordHash },
    stdio: 'ignore',
  })
  t.after(async () => {
    if (child.exitCode === null) {
      await new Promise(resolve => {
        child.once('exit', resolve)
        child.kill()
      })
    }
    await rm(directory, { recursive: true, force: true })
  })

  const origin = `http://127.0.0.1:${port}`
  let ready = false
  for (let attempt = 0; attempt < 40; attempt++) {
    try {
      const response = await fetch(`${origin}/api/report`)
      if (response.ok) { ready = true; break }
    } catch {}
    await delay(50)
  }
  assert.equal(ready, true, 'API debe iniciar dentro del tiempo esperado')

  const initial = await fetch(`${origin}/api/report`)
  assert.equal(await initial.json(), null)
  const initialHomy = await fetch(`${origin}/api/homy-report`)
  assert.equal(await initialHomy.json(), null)

  const wrongPassword = await fetch(`${origin}/api/auth`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: 'incorrecta' }),
  })
  assert.equal(wrongPassword.status, 401)

  const unauthorized = await fetch(`${origin}/api/report`, { method: 'PUT', body: '{}' })
  assert.equal(unauthorized.status, 401)
  const unauthorizedHomy = await fetch(`${origin}/api/homy-report`, { method: 'PUT', body: '{}' })
  assert.equal(unauthorizedHomy.status, 401)

  const authResponse = await fetch(`${origin}/api/auth`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  })
  assert.equal(authResponse.status, 200)
  const { token } = await authResponse.json()

  const report = fixture()
  const saved = await fetch(`${origin}/api/report`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(report),
  })
  assert.equal(saved.status, 200)
  assert.deepEqual(await saved.json(), report)

  const homyReport = {
    sections: Array.from({ length: 17 }, (_, index) => ({
      title: `Sección ${index + 1}`,
      question: `Pregunta ${index + 1}`,
      interpretation: [`Interpretación ${index + 1}`],
      implication: index === 0 ? null : `Implicación ${index + 1}`,
    })),
  }
  const savedHomy = await fetch(`${origin}/api/homy-report`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(homyReport),
  })
  assert.equal(savedHomy.status, 200)
  assert.deepEqual(await savedHomy.json(), homyReport)

  const invalidHomy = await fetch(`${origin}/api/homy-report`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...homyReport, sections: [{ ...homyReport.sections[0], title: ' ' }, ...homyReport.sections.slice(1)] }),
  })
  assert.equal(invalidHomy.status, 400)

  const invalid = await fetch(`${origin}/api/report`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...report, topClients: [['Invalido', 101], ...report.topClients.slice(1)] }),
  })
  assert.equal(invalid.status, 400)

  const invalidModel = await fetch(`${origin}/api/report`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...report, base: { ...report.base, orders: 0 } }),
  })
  assert.equal(invalidModel.status, 400)

  const persisted = await fetch(`${origin}/api/report`)
  assert.deepEqual(await persisted.json(), report)
  const persistedHomy = await fetch(`${origin}/api/homy-report`)
  assert.deepEqual(await persistedHomy.json(), homyReport)

  const loggedOut = await fetch(`${origin}/api/auth`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  })
  assert.equal(loggedOut.status, 200)

  const revokedToken = await fetch(`${origin}/api/report`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(report),
  })
  assert.equal(revokedToken.status, 401)
})
