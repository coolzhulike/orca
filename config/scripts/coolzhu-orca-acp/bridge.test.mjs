import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { once } from 'node:events'

const bridge = fileURLToPath(new URL('./bridge.mjs', import.meta.url))
const fixture = `#!/usr/bin/env node
const args = process.argv.slice(2)
const input = args.at(-1)
if (input.includes('WAIT_FOR_CANCEL')) setInterval(() => {}, 1000)
else if (input.includes('RETURN_FAILURE')) process.exitCode = 2
else if (input.includes('BAD_JSON')) console.log('not-json')
else console.log(JSON.stringify({ message: JSON.stringify({ args, cwd: process.cwd(), orca: process.env.ORCA_TEST_PRIVATE }) }))
`

async function launch(t, missing = false) {
  const workspace = await mkdtemp(join(tmpdir(), 'orca-coolzhu-'))
  const cli = join(workspace, 'fake-coolzhu')
  const notes = join(workspace, 'instructions')
  if (!missing) {
    await writeFile(cli, fixture)
    await chmod(cli, 0o755)
  }
  await writeFile(notes, 'You are coolzhu in the group.')
  const child = spawn(process.execPath, [bridge], {
    cwd: dirname(bridge),
    stdio: ['pipe', 'pipe', 'inherit'],
    env: {
      ...process.env,
      ORCA_COOLZHU_CLI: cli,
      ORCA_COOLZHU_INSTRUCTIONS_FILE: notes,
      ORCA_TEST_PRIVATE: 'internal'
    }
  })
  const lines = createInterface({ input: child.stdout })
  const pending = new Map()
  const events = []
  lines.on('line', (line) => {
    const event = JSON.parse(line)
    if (event.id !== undefined) {
      pending.get(event.id)?.(event)
      pending.delete(event.id)
    } else events.push(event)
  })
  const closed = once(child, 'close')
  t.after(async () => {
    child.stdin.end()
    await closed
    assert.equal(pending.size, 0)
    await rm(workspace, { recursive: true, force: true })
  })
  let id = 0
  const send = (message) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')
  const call = (method, params = {}) =>
    new Promise((resolve) => {
      const requestId = ++id
      pending.set(requestId, resolve)
      send({ method, params, id: requestId })
    })
  const { result } = await call('initialize', { protocolVersion: 1 })
  assert.equal(result.agentInfo.name, 'coolzhu')
  assert.equal(result.agentCapabilities.loadSession, false)
  const opened = await call('session/new', { cwd: workspace, mcpServers: [] })
  const sessionId = opened.result?.sessionId
  const prompt = (text) => call('session/prompt', { sessionId, prompt: [{ type: 'text', text }] })
  return { call, send, events, workspace, opened, sessionId, prompt }
}

const skip =
  process.platform === 'win32'
    ? 'POSIX executable fixture; Windows acceptance uses the real CLI'
    : false
const options = { skip, timeout: 10000 }
test(
  'returns a standalone CoolzhuAgent reply in the requested workspace with read-only arguments',
  options,
  async (t) => {
    const { events, prompt, sessionId, workspace } = await launch(t)
    const text = 'Literal prompt\n--help & echo not-a-command'
    assert.deepEqual((await prompt(text)).result, { stopReason: 'end_turn' })
    assert.equal(events[0].params.sessionId, sessionId)
    assert.equal(events[0].params.update.sessionUpdate, 'agent_message_chunk')
    const reply = JSON.parse(events[0].params.update.content.text)
    assert.equal(reply.cwd, workspace)
    assert.equal(reply.orca, undefined)
    assert.deepEqual(reply.args, [
      '--legacy-runtime',
      '--permission-mode=read-only',
      '--allowed-tools=read_file,glob_search,grep_search',
      '--output-format=json',
      '-p',
      'You are coolzhu in the group.\n\n---\n\n' + text
    ])
  }
)
test(
  'cancels the running child, emits no fake result, and accepts a later turn',
  options,
  async (t) => {
    const { events, prompt, sessionId, send } = await launch(t)
    const active = prompt('WAIT_FOR_CANCEL')
    send({ method: 'session/cancel', params: { sessionId } })
    assert.deepEqual((await active).result, { stopReason: 'cancelled' })
    assert.equal(events.length, 0)
    assert.deepEqual((await prompt('Retry')).result, { stopReason: 'end_turn' })
  }
)
test(
  'returns explicit failure for invalid output and for a nonzero CLI exit',
  options,
  async (t) => {
    const { events, prompt } = await launch(t)
    assert.match((await prompt('BAD_JSON')).error.message, /JSON reply/)
    assert.match((await prompt('RETURN_FAILURE')).error.message, /CLI configuration/)
    assert.equal(events.length, 0)
  }
)
test('refuses session creation when the configured executable is missing', options, async (t) => {
  const { opened } = await launch(t, true)
  assert.match(opened.error.message, /CLI not found/)
})
