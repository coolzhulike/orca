import { join } from 'node:path'
import { GENERIC_ACP_DIALECT } from '../acp/acp-dialects/acp-dialect'
import { directoryAccountBinding } from '../acp/launch/acp-account-binding'
import type { AcpLaunchSpec } from '../acp/launch/acp-launch-contract'

export const COOLZHU_LAUNCH_SPEC: AcpLaunchSpec = {
  agent: 'coolzhu',
  command: 'coolzhu-orca-acp',
  ignoreAgentCommandSetting: true,
  args: () => [],
  userLaunchArgs: () => [],
  env: {},
  dialect: GENERIC_ACP_DIALECT,
  account: directoryAccountBinding('HOME', (homePath) => homePath),
  installDirectories: ({ homePath }) => [join(homePath, '.local', 'bin')],
  loginCommand: [],
  modelDiscovery: { kind: 'unavailable', reason: 'CoolzhuAgent uses its own CLI configuration.' },
  instructions: {
    eachStart: true,
    launch: async ({ file }) => ({ env: { ORCA_COOLZHU_INSTRUCTIONS_FILE: await file() } })
  },
  botToolsOff: 'CoolzhuAgent P0 runs a read-only CLI turn; Orca Bot tools are not injected.'
}
