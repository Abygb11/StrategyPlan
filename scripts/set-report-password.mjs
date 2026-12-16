import { randomBytes, scrypt as scryptCallback } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { emitKeypressEvents } from 'node:readline'
import { promisify } from 'node:util'

const scrypt = promisify(scryptCallback)
const input = process.stdin
emitKeypressEvents(input)

function readPassword(prompt) {
  if (!input.isTTY || typeof input.setRawMode !== 'function') {
    throw new Error('Ejecuta este comando en una terminal interactiva para proteger la contraseña.')
  }
  process.stdout.write(prompt)
  input.setRawMode(true)
  input.resume()
  return new Promise((resolve, reject) => {
    let value = ''
    const onKey = (character, key) => {
      if (key?.ctrl && key.name === 'c') {
        input.off('keypress', onKey)
        input.setRawMode(false)
        input.pause()
        reject(new Error('Configuración cancelada.'))
      } else if (key?.name === 'return' || key?.name === 'enter') {
        input.off('keypress', onKey)
        input.setRawMode(false)
        input.pause()
        process.stdout.write('\n')
        resolve(value)
      } else if (key?.name === 'backspace') {
        if (value.length) {
          value = value.slice(0, -1)
          process.stdout.write('\b \b')
        }
      } else if (character && !key?.ctrl && !key?.meta) {
        value += character
        process.stdout.write('*')
      }
    }
    input.on('keypress', onKey)
  })
}

const password = await readPassword('Nueva contraseña (mínimo 12 caracteres): ')
if (password.length < 12) throw new Error('La contraseña debe tener al menos 12 caracteres.')
const confirmation = await readPassword('Confirma la contraseña: ')
if (password !== confirmation) throw new Error('Las contraseñas no coinciden.')

const salt = randomBytes(32).toString('hex')
const hash = (await scrypt(password, salt, 64)).toString('hex')
const sessionSecret = randomBytes(32).toString('hex')
const envPath = new URL('../.env', import.meta.url)
let lines = []
try {
  lines = (await readFile(envPath, 'utf8')).split(/\r?\n/).filter(Boolean)
} catch (error) {
  if (error.code !== 'ENOENT') throw error
}
for (const [key, value] of [
  ['REPORT_PASSWORD_SALT', salt],
  ['REPORT_PASSWORD_HASH', hash],
  ['REPORT_SESSION_SECRET', sessionSecret],
]) {
  const index = lines.findIndex(line => line.startsWith(`${key}=`))
  const line = `${key}=${value}`
  if (index === -1) lines.push(line)
  else lines[index] = line
}
await writeFile(envPath, `${lines.join('\n')}\n`, { encoding: 'utf8', mode: 0o600 })
process.stdout.write('Contraseña configurada en .env. El secreto no se muestra ni se guarda en el frontend.\n')
