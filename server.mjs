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
const sessionLifetime = 30 * 60 * 1000
const authWindow = 15 * 60 * 1000
const maxAuthAttempts = 5
const maxRequestBytes = 1_000_000
const sessions = new Map()
const failedAuth = new Map()
const metricDefaults = [
  { key: 'revenue', label: 'Ingresos', description: 'Total de ingresos del periodo', value: null },
  { key: 'expenses', label: 'Gastos operativos', description: 'Gastos del periodo', value: null },
  { key: 'profit', label: 'Utilidad neta', description: 'Resultado neto del periodo', value: null },
  { key: 'cashFlow', label: 'Flujo de caja', description: 'Variación neta de efectivo', value: null },
]

class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function emptyReport() {
  return {
    clientName: '',
    title: 'Reporte financiero',
    reportDate: new Date().toISOString().slice(0, 10),
    period: '',
    currency: '',
    executiveSummary: '',
    metrics: metricDefaults,
    trend: [],
    recommendation: '',
    conclusion: '',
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

function text(value, field, limit = 10000) {
  if (typeof value !== 'string' || value.length > limit) {
    throw new HttpError(400, `El campo "${field}" no es válido.`)
  }
  return value
}

function amount(value, field) {
  if (value === null) return null
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > 1e15) {
    throw new HttpError(400, `El valor de "${field}" no es válido.`)
  }
  return value
}

function normalizeReport(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(400, 'El formato del reporte no es válido.')
  }
  if (!Array.isArray(value.metrics) || value.metrics.length !== metricDefaults.length) {
    throw new HttpError(400, 'Los indicadores del reporte no son válidos.')
  }
  if (!Array.isArray(value.trend) || value.trend.length > 120) {
    throw new HttpError(400, 'Los periodos del reporte no son válidos.')
  }

  const metrics = metricDefaults.map((definition) => {
    const item = value.metrics.find((metric) => metric?.key === definition.key)
    if (!item) throw new HttpError(400, 'Falta un indicador del reporte.')
    return {
      key: definition.key,
      label: text(item.label, `metrics.${definition.key}.label`, 120),
      description: definition.description,
      value: amount(item.value, `metrics.${definition.key}.value`),
    }
  })

  const trend = value.trend.map((point) => {
    if (!point || typeof point !== 'object' || Array.isArray(point)) {
      throw new HttpError(400, 'Un periodo del reporte no es válido.')
    }
    const period = text(point.period, 'trend.period', 7)
    if (!/^\d{4}-\d{2}$/.test(period)) throw new HttpError(400, 'El formato de un periodo no es válido.')
    return {
      id: text(point.id, 'trend.id', 80),
      period,
      revenue: amount(point.revenue, 'trend.revenue'),
      cashFlow: amount(point.cashFlow, 'trend.cashFlow'),
    }
  })

  const currency = text(value.currency, 'currency', 3)
  if (currency && !['MXN', 'USD', 'COP', 'EUR', 'CLP'].includes(currency)) {
    throw new HttpError(400, 'La moneda seleccionada no es válida.')
  }

  return {
    clientName: text(value.clientName, 'clientName', 180),
    title: text(value.title, 'title', 180),
    reportDate: text(value.reportDate, 'reportDate', 10),
    period: text(value.period, 'period', 100),
    currency,
    executiveSummary: text(value.executiveSummary, 'executiveSummary'),
    metrics,
    trend,
    recommendation: text(value.recommendation, 'recommendation'),
    conclusion: text(value.conclusion, 'conclusion'),
  }
}

async function loadReport() {
  try {
    const contents = await readFile(reportFile, 'utf8')
    return normalizeReport(JSON.parse(contents))
  } catch (error) {
    if (error.code === 'ENOENT') return emptyReport()
    throw error
  }
}

async function saveReport(report) {
  await mkdir(dataDirectory, { recursive: true })
  const temporaryFile = path.join(dataDirectory, `report-${randomUUID()}.tmp`)
  await writeFile(temporaryFile, `${JSON.stringify(report, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
  await rename(temporaryFile, reportFile)
}

function isAuthConfigured() {
  return /^[a-f\d]{128}$/i.test(process.env.REPORT_PASSWORD_HASH || '')
    && (process.env.REPORT_PASSWORD_SALT || '').length >= 16
}

function isRateLimited(address) {
  const now = Date.now()
  const attempts = failedAuth.get(address)
  if (!attempts || now - attempts.startedAt >= authWindow) {
    failedAuth.set(address, { count: 0, startedAt: now })
    return false
  }
  return attempts.count >= maxAuthAttempts
}

function recordFailedAuth(address) {
  const now = Date.now()
  const attempts = failedAuth.get(address)
  if (!attempts || now - attempts.startedAt >= authWindow) {
    failedAuth.set(address, { count: 1, startedAt: now })
    return
  }
  attempts.count += 1
}

function hasSession(request) {
  const token = request.headers.authorization?.replace(/^Bearer\s+/i, '')
  if (!token) return false
  const expiresAt = sessions.get(token)
  if (!expiresAt || expiresAt <= Date.now()) {
    sessions.delete(token)
    return false
  }
  return true
}

async function handle(request, response) {
  const url = new URL(request.url, `http://${request.headers.host || 'localhost'}`)
  if (url.pathname === '/api/report' && request.method === 'GET') {
    respond(response, 200, await loadReport())
    return
  }

  if (url.pathname === '/api/auth' && request.method === 'POST') {
    if (!isAuthConfigured()) {
      respond(response, 503, { error: 'La contraseña del servidor aún no está configurada. Consulta las instrucciones del proyecto.' })
      return
    }
    const address = request.socket.remoteAddress || 'unknown'
    if (isRateLimited(address)) {
      respond(response, 429, { error: 'Se alcanzó el límite de intentos. Espera 15 minutos antes de volver a intentarlo.' })
      return
    }
    const body = await readJson(request)
    const password = typeof body?.password === 'string' ? body.password : ''
    const expected = Buffer.from(process.env.REPORT_PASSWORD_HASH, 'hex')
    const actual = await scrypt(password, process.env.REPORT_PASSWORD_SALT, 64)
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
      recordFailedAuth(address)
      respond(response, 401, { error: 'La contraseña no es correcta. Inténtalo de nuevo.' })
      return
    }
    failedAuth.delete(address)
    const token = randomBytes(32).toString('hex')
    sessions.set(token, Date.now() + sessionLifetime)
    respond(response, 200, { token, expiresIn: sessionLifetime })
    return
  }

  if (url.pathname === '/api/report' && request.method === 'PUT') {
    if (!hasSession(request)) {
      respond(response, 401, { error: 'La sesión de edición venció. Vuelve a autenticarte para guardar.' })
      return
    }
    const report = normalizeReport(await readJson(request))
    await saveReport(report)
    respond(response, 200, report)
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
  if (!isAuthConfigured()) console.warn('Configura REPORT_PASSWORD_SALT y REPORT_PASSWORD_HASH para habilitar la edición.')
})

for (const [token, expiresAt] of sessions) {
  if (expiresAt <= Date.now()) sessions.delete(token)
}
