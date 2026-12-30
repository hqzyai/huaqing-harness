/** Employee Web links keep the original tab's conversation and draft in place. */
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { parseFileAddress, sessionFileAddress } from '@deepseek-ai/dsh-util-workspace-path'

/**
 * Carry a file to the current Web entry without sending its path to the gateway.
 * @param address - resolved Session file resource.
 * @param line - optional first line to reveal.
 * @returns the new tab's same-origin URL without any login query.
 */
export function fileTabUrl(address: string, line?: number): string {
  const url = new URL(location.href)
  const params = new URLSearchParams({ 'chat-file': address })
  if (line !== undefined) params.set('line', String(line))
  url.search = ''
  url.hash = params.toString()
  return url.href
}

/**
 * Accept only canonical Session files, never arbitrary Sidebar destinations.
 * @param hash - fragment of the incoming Web entry.
 * @returns the file to reveal after its Session mounts, if any.
 */
export function fileTabTarget(hash: string): { sessionId: SessionId; address: string; line?: number } | undefined {
  const params = new URLSearchParams(hash.slice(1))
  const address = params.get('chat-file')
  if (!address) return
  const file = parseFileAddress(address)
  if (file?.scope !== 'session' || !file.path || /[\u0000-\u001f\u007f]/u.test(file.sessionId + file.path)
    || sessionFileAddress(file.sessionId, file.path) !== address) return
  const target = { sessionId: brandString<SessionId>(file.sessionId), address }
  const line = Number(params.get('line'))
  return Number.isSafeInteger(line) && line > 0 ? { ...target, line } : target
}
