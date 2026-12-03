#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { accessSync, constants, readFileSync, statSync } from 'node:fs'
import { delimiter, isAbsolute, join } from 'node:path'
import { createInterface } from 'node:readline'

if (process.argv[2] === '--version') {
  console.log('0.1.0')
  process.exit(0)
}

const sessions = new Map()
const MAX_BYTES = 1024 * 1024
const MAX_PROMPT = 24_000
const TIMEOUT_MS = 180_000
const WIN = process.platform === 'win32'
const send = (message) =>
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')

function executable() {
  const override = process.env.ORCA_COOLZHU_CLI
  const name = WIN ? 'coolzhu-cli.exe' : 'coolzhu-cli'
  const candidates = override
    ? [override]
    : (process.env.PATH ?? '')
        .split(delimiter)
        .filter(isAbsolute)
        .map((path) => join(path, name))
  for (const path of candidates) {
    if (!isAbsolute(path) || (WIN && !/\.exe$/iu.test(path))) continue
    try {
      accessSync(path, constants.X_OK)
      if (statSync(path).isFile()) return path
    } catch {
      // Continue without logging the user's paths.
    }
  }
  throw new Error(
    'CoolzhuAgent CLI not found. Install coolzhu-cli or set ORCA_COOLZHU_CLI to its absolute executable path.'
  )
}

function runPrompt(session, prompt) {
  const preamble = process.env.ORCA_COOLZHU_INSTRUCTIONS_FILE
  const instructions = preamble ? readFileSync(preamble, 'utf8') : ''
  const input = instructions ? `${instructions}\n\n---\n\n${prompt}` : prompt
  if (Buffer.byteLength(input) > MAX_PROMPT)
    throw new Error('CoolzhuAgent prompt exceeds the single-turn limit.')

  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !/^ORCA_/iu.test(name))
  )
  return new Promise((resolve, reject) => {
    const child = spawn(
      executable(),
      [
        '--legacy-runtime',
        '--permission-mode=read-only',
        '--allowed-tools=read_file,glob_search,grep_search',
        '--output-format=json',
        '-p',
        input
      ],
      {
        cwd: session.cwd,
        env,
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore']
      }
    )
    let reason
    const stop = (why) => {
      if (reason) return
      reason = why
      // Only our own child; the allowlist admits no shell/process tools.
      child.kill('SIGKILL')
    }
    session.stop = stop
    const timeout = setTimeout(() => stop('timeout'), TIMEOUT_MS)
    const chunks = []
    let size = 0
    child.stdout.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BYTES) stop('output')
      else chunks.push(chunk)
    })
    const clear = () => {
      clearTimeout(timeout)
      if (session.stop === stop) session.stop = undefined
    }
    child.once('error', () => {
      clear()
      reject(new Error('Unable to start CoolzhuAgent CLI. Check its executable and workspace.'))
    })
    child.once('close', (code) => {
      clear()
      if (reason === 'cancel') return resolve(null)
      if (reason === 'timeout') return reject(new Error('CoolzhuAgent timed out.'))
      if (reason === 'output') return reject(new Error('CoolzhuAgent exceeded its output limit.'))
      if (code !== 0)
        return reject(
          new Error('CoolzhuAgent failed. Check CLI configuration and authentication on the host.')
        )
      try {
        const result = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        if (typeof result.message !== 'string' || !result.message.trim()) throw new Error()
        resolve(result.message)
      } catch {
        reject(new Error('CoolzhuAgent did not return a usable JSON reply.'))
      }
    })
  })
}

async function handle(method, params) {
  switch (method) {
    case 'initialize':
      return {
        protocolVersion: 1,
        agentInfo: { name: 'coolzhu', title: 'CoolzhuAgent', version: '0.1.0' },
        agentCapabilities: {
          loadSession: false,
          promptCapabilities: { image: false, audio: false, embeddedContext: false }
        },
        authMethods: []
      }
    case 'session/new': {
      if (typeof params.cwd !== 'string' || !isAbsolute(params.cwd))
        throw new Error('An absolute workspace path is required.')
      executable()
      if (sessions.size >= 32) throw new Error('Too many CoolzhuAgent sessions.')
      const sessionId = randomUUID()
      sessions.set(sessionId, { cwd: params.cwd, stop: undefined })
      return { sessionId }
    }
    case 'session/prompt': {
      const { sessionId } = params
      const session = sessions.get(sessionId)
      if (!session || session.stop) throw new Error('Unknown or busy CoolzhuAgent session.')
      if (
        !Array.isArray(params.prompt) ||
        params.prompt.some((part) => part?.type !== 'text' || typeof part.text !== 'string')
      ) {
        throw new Error('CoolzhuAgent P0 accepts text only.')
      }
      const prompt = params.prompt.map((part) => part.text).join('\n')
      if (!prompt.trim()) throw new Error('CoolzhuAgent requires a nonempty prompt.')
      const reply = await runPrompt(session, prompt)
      if (reply === null) return { stopReason: 'cancelled' }
      send({
        method: 'session/update',
        params: {
          sessionId,
          update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: reply } }
        }
      })
      return { stopReason: 'end_turn' }
    }
    case 'session/cancel':
      sessions.get(params.sessionId)?.stop?.('cancel')
      return {}
    case 'session/close':
      sessions.get(params.sessionId)?.stop?.('cancel')
      sessions.delete(params.sessionId)
      return {}
    default:
      throw Object.assign(new Error('ACP method not supported.'), { rpcCode: -32601 })
  }
}

const lines = createInterface({ input: process.stdin, crlfDelay: Infinity })
lines.on('line', (line) => {
  let request
  try {
    if (Buffer.byteLength(line) > MAX_BYTES) throw new Error()
    request = JSON.parse(line)
  } catch {
    send({ id: null, error: { code: -32700, message: 'Invalid ACP frame.' } })
    return
  }
  if (!request || request.jsonrpc !== '2.0' || typeof request.method !== 'string') return
  const reply = Object.hasOwn(request, 'id')
  handle(request.method, request.params ?? {}).then(
    (result) => {
      if (reply) send({ id: request.id, result })
    },
    (error) => {
      if (reply)
        send({ id: request.id, error: { code: error.rpcCode ?? -32000, message: error.message } })
    }
  )
})
lines.on('close', () => {
  for (const session of sessions.values()) session.stop?.('cancel')
})
