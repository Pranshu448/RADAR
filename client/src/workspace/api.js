import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
export const supabase =
  url && key ? createClient(url, key, { auth: { flowType: 'pkce' } }) : null
const root =
  (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '') + '/v1/monitors'
async function request(path, method, body, signal) {
  const {
    data: { session },
  } = await supabase.auth.getSession()
  if (!session) throw new Error('Please sign in again.')
  const res = await fetch(root + path, {
    method,
    signal,
    headers: {
      Authorization: 'Bearer ' + session.access_token,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (!res.ok) {
    const detail = (await res.json().catch(() => ({}))).detail
    throw new Error(
      Array.isArray(detail)
        ? detail.map((e) => e.msg).join(', ')
        : detail || 'Request failed (' + res.status + ')',
    )
  }
  return res
}
export async function api(path = '', method = 'GET', body, signal) {
  const res = await request(path, method, body, signal)
  return res.status === 204 ? null : res.json()
}
export async function stream(id, run, signal, onEvent) {
  const res = await request(
    '/' + id + '/runs/' + run + '/stream',
    'GET',
    null,
    signal,
  )
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) throw new Error('Stream interrupted. Refresh to reconnect.')
      buffer += value
      const lines = buffer.split('\n')
      buffer = lines.pop()
      for (const line of lines) {
        if (!line.startsWith('data:')) continue
        const event = JSON.parse(line.slice(5))
        onEvent(event)
        if (event.type === 'decision_ready') return
      }
    }
  } finally {
    await reader.cancel()
  }
}
