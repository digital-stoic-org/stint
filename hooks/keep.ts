import type { On, PluginOptions, SessionMessage } from 'claude-code'

import { isInjected } from './prompts.ts'

// keep (stint): the last messages before a /pit stay visible after its /clear, as transcript lines the model never reads.

// ---------- setting (userConfig `keep`) ----------

export const KEEP_KEY = 'stint.keep'
export const KEEP_DEFAULT = 2
const KEEP_MAX = 10
let keep = KEEP_DEFAULT
export const keepSetting = () => keep
export function setKeep(value: unknown) {
  const n = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : value
  keep = typeof n === 'number' && Number.isInteger(n) ? Math.min(Math.max(n, 0), KEEP_MAX) : KEEP_DEFAULT
}

// Read from the options at load, then kept by the config.set hook; an unknown value reads as the default.
export function registerKeepSetting(on: On, userOptions: PluginOptions) {
  setKeep(userOptions.keep)
  on('config.set', { key: KEEP_KEY }, async ($, e, next) => {
    const result = await next(e)
    if ('deny' in result && result.deny !== undefined) return result
    setKeep(e.value)
    return result
  }).catch(($, e, next) => next(e))
}

// ---------- the messages ----------

// Rows a pit reads back, then more when they hold too few messages: tool calls and their results sit between a prompt and its answer.
export const KEEP_LOOKBACK = [200, 2000] as const
// The terminal draws the first 2000 characters of a transcript line.
const KEEP_CHARS = 2000

export type Kept = { role: 'user' | 'assistant'; text: string }

// Rows the host writes as the user's that the user did not type: slash commands, `!` shell, task notifications, an interruption, the summary a compaction leaves.
const synthetic = (text: string) =>
  /^<[a-z][a-z-]*>/.test(text) || text.startsWith('[Request interrupted') || text.startsWith('This session is being continued from a previous conversation')

// The last `n` messages: a prompt of the user (text, no tool result) or an answer of the agent (text no tool call follows before the next prompt).
// The host gives one row per content block, so the text an agent writes before a tool call is a row of its own: narration, not an answer.
// The notes stint injected and the rows the host wrote for the user are not messages.
export function keptMessages(rows: readonly SessionMessage[], n: number): Kept[] {
  if (n <= 0) return []
  const said: Kept[] = []
  // Read from the end: whether a tool call comes later in the same turn is known when its text row is reached.
  let toolLater = false
  for (let i = rows.length - 1; i >= 0 && said.length < n; i--) {
    const r = rows[i]!
    const text = r.text.trim()
    if (r.role === 'assistant') {
      if (r.toolUses.length > 0) toolLater = true
      else if (text !== '' && !toolLater && !isInjected(text)) said.push({ role: 'assistant', text: r.text.slice(0, KEEP_CHARS) })
    } else if (!r.toolResults?.length) {
      // Any user row but a tool result starts a turn, a slash command or a notification too: a tool call after it is not this answer's.
      toolLater = false
      if (text !== '' && !synthetic(text) && !isInjected(text)) said.push({ role: 'user', text: r.text.slice(0, KEEP_CHARS) })
    }
  }
  return said.reverse()
}

// One transcript line, cut to what the terminal draws, the cut marked.
export function keptLine(m: Kept): string {
  const head = `${m.role === 'user' ? 'you' : 'agent'}: `
  const room = KEEP_CHARS - head.length
  return head + (m.text.length > room ? `${m.text.slice(0, room - 1)}…` : m.text)
}
