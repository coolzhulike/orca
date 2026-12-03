import { describe, expect, it } from 'vitest'
import { BOT_AGENTS } from '../../shared/bot-types'
import { botAgentChoices } from '../../shared/bots/bot-agent-choices'
import {
  getTuiAgentLaunchCommand,
  TUI_AGENT_CONFIG
} from '../../shared/agent-launch/catalog/tui-agent-config'
import { agentChatPermissionModes } from '../../shared/agent-launch/permissions/agent-chat-permission-support'
import { acpLaunchSpecFor } from '../acp/launch/acp-launch-registry'

describe('CoolzhuAgent Bot registration', () => {
  it('offers the installed CoolzhuAgent as a distinct native-chat Bot', () => {
    expect(BOT_AGENTS).toContain('coolzhu')
    expect(
      botAgentChoices(
        {
          state: 'settled',
          rows: [{ kind: 'chat', agent: 'coolzhu' }],
          detection: { detectedIds: ['coolzhu'] }
        },
        undefined,
        true
      )
    ).toEqual(['coolzhu'])
    expect(acpLaunchSpecFor('coolzhu')).toMatchObject({
      agent: 'coolzhu',
      command: 'coolzhu-orca-acp',
      ignoreAgentCommandSetting: true
    })
    expect(agentChatPermissionModes('coolzhu')?.modes).toEqual(['ask'])
    expect(getTuiAgentLaunchCommand(TUI_AGENT_CONFIG.coolzhu, 'win32')).toContain('read-only')
  })
})
