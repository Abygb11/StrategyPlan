import { createHmac, timingSafeEqual, scrypt as scryptCallback } from 'node:crypto'
import { promisify } from 'node:util'
import { get, put } from '@vercel/blob'

const scrypt = promisify(scryptCallback)
const reportPath = 'homy-report.json'
const sessionLifetime = 30 * 60 * 1000
const sectionCount = 17

function send(res, status, value) {
  res.status(status).setHeader('Cache-Control', 'no-store')
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.end(JSON.stringify(value))
}

function error(message, status = 400) {
  const result = new Error(message)
  result.status = status
  return result
}

function validateReport(value) {
  if (!value || !Array.isArray(value.sections) || value.sections.length !== sectionCount) {
    throw error('Las secciones del reporte HOMY no son válidas.')
  }
  return {
    sections: value.sections.map((section, index) => {
      if (!section || typeof section !== 'object' || Array.isArray(section)
        || !Array.isArray(section.interpretation) || section.interpretation.length > 30
        || (section.implication !== null && typeof section.implication !== 'string')) {
        throw error(`La sección ${index + 1} no es válida.`)
      }
      const field = (value, name, limit) => {
        if (typeof value !== 'string' || !value.trim() || value.length > limit) throw error(`El campo ${name} no es válido.`)
        return value
      }
      return {
        title: field(section.title, `sections.${index}.title`, 180),
        question: field(section.question, `sections.${index}.question`, 2000),
        interpretation: section.interpretation.map((item, paragraph) => field(item, `sections.${index}.interpretation.${paragraph}`, 4000)),
        implication: section.implication === null ? null : section.implication.length > 4000 ? (() => { throw error(`La implicación de la sección ${index + 1} es demasiado larga.`) })() : section.implication,
      }
    }),
  }
}

async function readBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 1_000_000) throw error('El contenido excede el tamaño permitido.', 413)
    chunks.push(chunk)
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) }
  catch { throw error('El contenido enviado no es JSON válido.') }
}

function sign(payload) {
  return createHmac('sha256', process.env.REPORT_SESSION_SECRET).update(payload).digest('base64url')
}

function issueSession() {
  const payload = Buffer.from(JSON.stringify({ exp: Date.now() + sessionLifetime })).toString('base64url')
  return `${payload}.${sign(payload)}`
}

function validSession(req) {
  const [payload, signature] = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').split('.')
  if (!payload || !signature || !process.env.REPORT_SESSION_SECRET) return false
  const expected = Buffer.from(sign(payload))
  const actual = Buffer.from(signature)
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return false
  try { return JSON.parse(Buffer.from(payload, 'base64url').toString()).exp > Date.now() }
  catch { return false }
}

async function readSavedReport() {
  const blob = await get(reportPath, { access: 'private' })
  if (!blob) return null
  return validateReport(JSON.parse(await new Response(blob.stream).text()))
}

export default async function handler(req, res) {
  try {
    const pathname = new URL(req.url, 'https://vercel.invalid').pathname
    if (pathname === '/api/homy-report' && req.method === 'GET') {
      send(res, 200, await readSavedReport())
      return
    }
    if (pathname === '/api/auth' && req.method === 'POST') {
      if (!/^[a-f\d]{128}$/i.test(process.env.REPORT_PASSWORD_HASH || '')
        || (process.env.REPORT_PASSWORD_SALT || '').length < 16
        || (process.env.REPORT_SESSION_SECRET || '').length < 32) {
        send(res, 503, { error: 'Falta configurar REPORT_PASSWORD_HASH, REPORT_PASSWORD_SALT y REPORT_SESSION_SECRET en Vercel.' })
        return
      }
      const { password = '' } = await readBody(req)
      const expected = Buffer.from(process.env.REPORT_PASSWORD_HASH, 'hex')
      const actual = await scrypt(typeof password === 'string' ? password : '', process.env.REPORT_PASSWORD_SALT, 64)
      if (password.length > 1024 || expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
        send(res, 401, { error: 'La contraseña no es correcta. Inténtalo de nuevo.' })
        return
      }
      send(res, 200, { token: issueSession(), expiresIn: sessionLifetime })
      return
    }
    if (pathname === '/api/auth' && req.method === 'DELETE') {
      if (!validSession(req)) { send(res, 401, { error: 'La sesión de edición ya venció.' }); return }
      send(res, 200, { ok: true })
      return
    }
    if (pathname === '/api/homy-report' && req.method === 'PUT') {
      if (!validSession(req)) { send(res, 401, { error: 'La sesión de edición venció. Vuelve a autenticarte para guardar.' }); return }
      const config = validateReport(await readBody(req))
      await put(reportPath, JSON.stringify(config), { access: 'private', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json' })
      send(res, 200, config)
      return
    }
    send(res, 404, { error: 'La ruta solicitada no existe.' })
  } catch (cause) {
    console.error('Error en API de HOMY:', cause)
    send(res, cause.status || 500, { error: cause.status ? cause.message : 'Ocurrió un error interno en el servidor.' })
  }
}
