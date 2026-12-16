import { createServer } from 'node:http'
import { randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'

const scrypt = promisify(scryptCallback)
const host = process.env.HOST || '127.0.0.1'
const port = Number(process.env.PORT || 3001)
const dataDirectory = path.join(process.cwd(), 'data')
const reportFile = path.join(dataDirectory, 'report.json')
const homyReportFile = path.join(dataDirectory, 'homy-report.json')
const sessions = new Map()
const failedAuth = new Map()
const sessionLifetime = 30 * 60 * 1000
const authWindow = 15 * 60 * 1000
const maxAuthAttempts = 5
const maxRequestBytes = 1_000_000
const baseKeys = [
  'R', 'C', 'prev', 'yearAgo', 'orders', 'mrrShare', 'conv', 'clients', 'cac', 'churn',
  'prom', 'pas', 'det', 'rec', 'inv', 'dso', 'dpo', 'fill', 'logist', 'personal',
  'admin', 'da', 'int', 'tax', 'capex', 'princ', 'grow', 'cash', 'debtCP', 'otherCP',
  'debtLP', 'fixed', 'compras', 'flete', 'merma',
]
const historyKeys = ['ventas', 'dso', 'churn', 'burn', 'cash']
const homySectionCount = 17
class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function respond(response, status, value) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  response.end(JSON.stringify(value))
}

async function readJson(request) {
  let size = 0
  const chunks = []
  for await (const chunk of request) {
    size += chunk.length
    if (size > maxRequestBytes) throw new HttpError(413, 'El contenido excede el tamaño permitido.')
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new HttpError(400, 'El contenido enviado no es JSON válido.')
  }
}

function object(value, name) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(400, `El campo "${name}" no es válido.`)
  }
  return value
}

function text(value, name, limit = 10000) {
  if (typeof value !== 'string' || value.length > limit || value.trim().length === 0) {
    throw new HttpError(400, `El campo "${name}" no es válido.`)
  }
  return value
}

function numeric(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > 1e15) {
    throw new HttpError(400, `El valor de "${name}" no es válido.`)
  }
  return value
}

function shareRows(value, name, count, columns) {
  if (!Array.isArray(value) || value.length !== count) {
    throw new HttpError(400, `Los datos de "${name}" no son válidos.`)
  }
  return value.map((row, index) => {
    if (!Array.isArray(row) || row.length !== columns.length) {
      throw new HttpError(400, `El elemento ${index + 1} de "${name}" no es válido.`)
    }
    return row.map((item, column) => {
      if (column === 0) return text(item, `${name}.${index}.name`, 120)
      const result = numeric(item, `${name}.${index}.${columns[column]}`)
      const minimum = columns[column] === 'margin' ? -100 : 0
      if (result < minimum || result > 100) {
        throw new HttpError(400, `El valor de "${name}.${index}.${columns[column]}" debe estar entre ${minimum} y 100.`)
      }
      return result
    })
  })
}

function normalizeConfig(value) {
  object(value, 'reporte')
  const metadata = object(value.metadata, 'metadata')
  const base = object(value.base, 'base')
  const history = object(value.history, 'history')
  const copy = object(value.copy, 'copy')
  if (!Array.isArray(value.panels) || value.panels.length !== 9) {
    throw new HttpError(400, 'Las secciones del reporte no son válidas.')
  }
  if (!Array.isArray(value.products) || value.products.length !== 8) {
    throw new HttpError(400, 'Los productos del reporte no son válidos.')
  }
  if (!Array.isArray(value.channels) || value.channels.length !== 4) {
    throw new HttpError(400, 'Los canales del reporte no son válidos.')
  }

  const normalizedBase = {}
  for (const key of baseKeys) normalizedBase[key] = numeric(base[key], `base.${key}`)
  for (const key of ['R', 'C', 'prev', 'yearAgo', 'orders', 'clients', 'cac']) {
    if (normalizedBase[key] <= 0) throw new HttpError(400, `El valor de "base.${key}" debe ser mayor que cero.`)
  }
  for (const key of ['mrrShare', 'tax']) {
    if (normalizedBase[key] < 0 || normalizedBase[key] > 1) {
      throw new HttpError(400, `El valor de "base.${key}" debe estar entre 0 y 1.`)
    }
  }
  for (const key of ['dso', 'dpo']) {
    if (normalizedBase[key] < 0) throw new HttpError(400, `El valor de "base.${key}" no puede ser negativo.`)
  }
  const normalizedHistory = {}
  for (const key of historyKeys) {
    if (!Array.isArray(history[key]) || history[key].length !== 12) {
      throw new HttpError(400, `La serie "${key}" debe tener 12 valores.`)
    }
    normalizedHistory[key] = history[key].map((value, index) => numeric(value, `history.${key}.${index}`))
  }

  return {
    metadata: {
      clientName: text(metadata.clientName, 'metadata.clientName', 180),
      title: text(metadata.title, 'metadata.title', 180),
      reportDate: text(metadata.reportDate, 'metadata.reportDate', 80),
      meetingDate: text(metadata.meetingDate, 'metadata.meetingDate', 80),
      period: text(metadata.period, 'metadata.period', 100),
    },
    panels: value.panels.map((label, index) => text(label, `panels.${index}`, 120)),
    base: normalizedBase,
    history: normalizedHistory,
    products: value.products.map((item, index) => {
      if (!Array.isArray(item) || item.length !== 3) throw new HttpError(400, `El producto ${index + 1} no es válido.`)
      const share = numeric(item[1], `products.${index}.share`)
      const margin = numeric(item[2], `products.${index}.margin`)
      if (share < 0 || share > 100 || margin < -100 || margin > 100) throw new HttpError(400, `Los valores del producto ${index + 1} deben estar en sus rangos permitidos.`)
      return [text(item[0], `products.${index}.name`, 120), share, margin]
    }),
    channels: value.channels.map((item, index) => {
      if (!Array.isArray(item) || item.length !== 3) throw new HttpError(400, `El canal ${index + 1} no es válido.`)
      const share = numeric(item[1], `channels.${index}.share`)
      const margin = numeric(item[2], `channels.${index}.margin`)
      if (share < 0 || share > 100 || margin < -100 || margin > 100) throw new HttpError(400, `Los valores del canal ${index + 1} deben estar en sus rangos permitidos.`)
      return [text(item[0], `channels.${index}.name`, 120), share, margin]
    }),
    topClients: shareRows(value.topClients, 'topClients', 3, ['name', 'share']),
    debtSources: shareRows(value.debtSources, 'debtSources', 3, ['name', 'share']),
    copy: {
      quote: text(copy.quote, 'copy.quote'),
      summary: text(copy.summary, 'copy.summary'),
      recommendation: text(copy.recommendation, 'copy.recommendation'),
      conclusion: text(copy.conclusion, 'copy.conclusion'),
    },
  }
}

function optionalText(value, name, limit) {
  if (typeof value !== 'string' || value.length > limit) {
    throw new HttpError(400, `El campo "${name}" no es válido.`)
  }
  return value
}

function normalizeHomyReport(value) {
  object(value, 'reporte')
  if (!Array.isArray(value.sections) || value.sections.length !== homySectionCount) {
    throw new HttpError(400, 'Las secciones del reporte HOMY no son válidas.')
  }
  return {
    header: {
      brand: value.header?.brand === undefined ? 'Dashboard HOMY' : text(value.header.brand, 'header.brand', 120),
      eyebrow: value.header?.eyebrow === undefined ? 'Informe · Dashboard en Databricks' : text(value.header.eyebrow, 'header.eyebrow', 180),
      title: value.header?.title === undefined ? 'Informe del Dashboard HOMY' : text(value.header.title, 'header.title', 180),
      description: value.header?.description === undefined ? 'Lectura sección por sección del diagnóstico operativo de HOMY: dónde se pierde la demanda, cuánto dinero y tiempo representa y qué recomienda Syderal.' : text(value.header.description, 'header.description', 2000),
    },
    sections: value.sections.map((section, index) => {
      object(section, `sections.${index}`)
      if (!Array.isArray(section.interpretation) || section.interpretation.length > 30) {
        throw new HttpError(400, `La interpretación de la sección ${index + 1} no es válida.`)
      }
      if (section.implication !== null && typeof section.implication !== 'string') {
        throw new HttpError(400, `La implicación de la sección ${index + 1} no es válida.`)
      }
      return {
        title: text(section.title, `sections.${index}.title`, 180),
        question: text(section.question, `sections.${index}.question`, 2000),
        interpretation: section.interpretation.map((paragraph, paragraphIndex) =>
          text(paragraph, `sections.${index}.interpretation.${paragraphIndex}`, 4000)),
        implication: section.implication === null
          ? null
          : optionalText(section.implication, `sections.${index}.implication`, 4000),
      }
    }),
  }
}

function authConfigured() {
  return /^[a-f\d]{128}$/i.test(process.env.REPORT_PASSWORD_HASH || '')
    && (process.env.REPORT_PASSWORD_SALT || '').length >= 16
}

async function readSavedReport() {
  try {
    return normalizeConfig(JSON.parse(await readFile(reportFile, 'utf8')))
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

async function readSavedHomyReport() {
  try {
    return normalizeHomyReport(JSON.parse(await readFile(homyReportFile, 'utf8')))
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

async function saveReport(config) {
  await mkdir(dataDirectory, { recursive: true })
  const tempFile = path.join(dataDirectory, `report-${randomUUID()}.tmp`)
  await writeFile(tempFile, `${JSON.stringify(config, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
  await rename(tempFile, reportFile)
}

async function saveHomyReport(config) {
  await mkdir(dataDirectory, { recursive: true })
  const tempFile = path.join(dataDirectory, `homy-report-${randomUUID()}.tmp`)
  await writeFile(tempFile, `${JSON.stringify(config, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
  await rename(tempFile, homyReportFile)
}

function rateLimited(address) {
  const attempt = failedAuth.get(address)
  if (!attempt || Date.now() - attempt.startedAt >= authWindow) {
    failedAuth.set(address, { startedAt: Date.now(), count: 0 })
    return false
  }
  return attempt.count >= maxAuthAttempts
}

function failedAttempt(address) {
  const attempt = failedAuth.get(address)
  if (!attempt || Date.now() - attempt.startedAt >= authWindow) {
    failedAuth.set(address, { startedAt: Date.now(), count: 1 })
  } else {
    attempt.count += 1
  }
}

function authorized(request) {
  const token = request.headers.authorization?.replace(/^Bearer\s+/i, '')
  if (!token) return false
  const expiry = sessions.get(token)
  if (!expiry || expiry <= Date.now()) {
    sessions.delete(token)
    return false
  }
  return true
}

async function handle(request, response) {
  const url = new URL(request.url, `http://${request.headers.host || 'localhost'}`)
  if (url.pathname === '/api/report' && request.method === 'GET') {
    respond(response, 200, await readSavedReport())
    return
  }

  if (url.pathname === '/api/homy-report' && request.method === 'GET') {
    respond(response, 200, await readSavedHomyReport())
    return
  }

  if (url.pathname === '/api/auth' && request.method === 'POST') {
    if (!authConfigured()) {
      respond(response, 503, { error: 'La contraseña del servidor aún no está configurada. Consulta las instrucciones del proyecto.' })
      return
    }
    const address = request.socket.remoteAddress || 'unknown'
    if (rateLimited(address)) {
      respond(response, 429, { error: 'Se alcanzó el límite de intentos. Espera 15 minutos antes de volver a intentarlo.' })
      return
    }
    const body = await readJson(request)
    const password = typeof body?.password === 'string' ? body.password : ''
    if (password.length > 1024) {
      failedAttempt(address)
      respond(response, 401, { error: 'La contraseña no es correcta. Inténtalo de nuevo.' })
      return
    }
    const expected = Buffer.from(process.env.REPORT_PASSWORD_HASH, 'hex')
    const actual = await scrypt(password, process.env.REPORT_PASSWORD_SALT, 64)
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
      failedAttempt(address)
      respond(response, 401, { error: 'La contraseña no es correcta. Inténtalo de nuevo.' })
      return
    }
    failedAuth.delete(address)
    const token = randomBytes(32).toString('hex')
    sessions.set(token, Date.now() + sessionLifetime)
    respond(response, 200, { token, expiresIn: sessionLifetime })
    return
  }

  if (url.pathname === '/api/auth' && request.method === 'DELETE') {
    const token = request.headers.authorization?.replace(/^Bearer\s+/i, '')
    if (!token || !authorized(request)) {
      respond(response, 401, { error: 'La sesión de edición ya venció.' })
      return
    }
    sessions.delete(token)
    respond(response, 200, { ok: true })
    return
  }

  if (url.pathname === '/api/report' && request.method === 'PUT') {
    if (!authorized(request)) {
      respond(response, 401, { error: 'La sesión de edición venció. Vuelve a autenticarte para guardar.' })
      return
    }
    const config = normalizeConfig(await readJson(request))
    await saveReport(config)
    respond(response, 200, config)
    return
  }

  if (url.pathname === '/api/homy-report' && request.method === 'PUT') {
    if (!authorized(request)) {
      respond(response, 401, { error: 'La sesión de edición venció. Vuelve a autenticarte para guardar.' })
      return
    }
    const config = normalizeHomyReport(await readJson(request))
    await saveHomyReport(config)
    respond(response, 200, config)
    return
  }

  respond(response, 404, { error: 'La ruta solicitada no existe.' })
}

const server = createServer((request, response) => {
  handle(request, response).catch((error) => {
    const status = error instanceof HttpError ? error.status : 500
    if (status === 500) console.error('Error al procesar la solicitud:', error)
    if (!response.headersSent) respond(response, status, { error: status === 500 ? 'Ocurrió un error interno en el servidor.' : error.message })
    else response.destroy()
  })
})

server.listen(port, host, () => {
  console.log(`API de reportes disponible en http://${host}:${port}`)
  if (!authConfigured()) console.warn('Configura REPORT_PASSWORD_SALT y REPORT_PASSWORD_HASH para habilitar la edición.')
})

setInterval(() => {
  const now = Date.now()
  for (const [token, expiry] of sessions) if (expiry <= now) sessions.delete(token)
  for (const [address, attempt] of failedAuth) if (now - attempt.startedAt >= authWindow) failedAuth.delete(address)
}, 60_000).unref()
