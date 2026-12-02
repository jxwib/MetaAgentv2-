import { useEffect, useRef, useState, useCallback } from 'react'

export async function api<T = any>(path: string, opts: RequestInit = {}): Promise<T> {
  const res = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...opts })
  if (!res.ok) throw new Error((await res.text()) || res.statusText)
  return res.json()
}
export const post = <T = any>(path: string, body?: any) => api<T>(path, { method: 'POST', body: body ? JSON.stringify(body) : undefined })
export const put = <T = any>(path: string, body?: any) => api<T>(path, { method: 'PUT', body: JSON.stringify(body) })
export const patch = <T = any>(path: string, body?: any) => api<T>(path, { method: 'PATCH', body: JSON.stringify(body) })

type Listener = (ev: any) => void
const listeners = new Set<Listener>()
let socket: WebSocket | null = null
let connected = false
const statusListeners = new Set<(c: boolean) => void>()

function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws'
  socket = new WebSocket(`${proto}://${location.host}/ws`)
  socket.onopen = () => { connected = true; statusListeners.forEach(l => l(true)) }
  socket.onclose = () => { connected = false; statusListeners.forEach(l => l(false)); setTimeout(connect, 1500) }
  socket.onmessage = (m) => { try { const ev = JSON.parse(m.data); listeners.forEach(l => l(ev)) } catch { /* ignore */ } }
}
connect()

export function useLive(handler: Listener) {
  const ref = useRef(handler)
  ref.current = handler
  useEffect(() => {
    const l: Listener = (ev) => ref.current(ev)
    listeners.add(l)
    return () => { listeners.delete(l) }
  }, [])
}

export function useSocketStatus() {
  const [c, setC] = useState(connected)
  useEffect(() => { statusListeners.add(setC); return () => { statusListeners.delete(setC) } }, [])
  return c
}

/** Fetch + auto refresh on live events (debounced). */
export function useResource<T = any>(path: string | null, filter?: (ev: any) => boolean) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const timer = useRef<any>(null)
  const load = useCallback(() => {
    if (!path) return
    api<T>(path).then(d => { setData(d); setError(null) }).catch(e => setError(String(e.message || e)))
  }, [path])
  useEffect(() => { load() }, [load])
  useLive((ev) => {
    if (filter && !filter(ev)) return
    clearTimeout(timer.current)
    timer.current = setTimeout(load, 250)
  })
  return { data, error, reload: load, setData }
}

export const pct = (v: number | null | undefined, d = 1) => v == null ? '—' : `${(v * 100).toFixed(d)}%`
export const num = (v: number | null | undefined, d = 2) => v == null ? '—' : Number(v).toFixed(d)
export const parseTime = (iso: string) => new Date(/[zZ]|[+-]\d\d:\d\d$/.test(iso) ? iso : iso + 'Z')
export const ago = (iso?: string | null) => {
  if (!iso) return '—'
  const s = (Date.now() - parseTime(iso).getTime()) / 1000
  if (s < 60) return `${Math.max(1, Math.floor(s))}s ago`
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return parseTime(iso).toLocaleDateString()
}
