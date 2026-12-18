'use client'

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { type RodaAIBusinessContext } from '@/lib/rodaai-business'

interface Message {
  role: 'user' | 'assistant'
  content: string
  timestamp: string
  toolsUsed?: Array<{ name: string }>
  error?: boolean
}

interface ConversationItem {
  id: string
  title: string | null
  updated_at: string | null
}

export interface RodaAIPanelProps {
  context: RodaAIBusinessContext
}

const TOOL_LABEL: Record<string, string> = {
  get_client_profile: 'perfil',
  get_active_routines: 'rutina',
  get_workout_history: 'entrenamientos',
  search_clients: 'clientes',
  get_client_alerts: 'alertas',
  analyze_injury_notes: 'notas',
  detect_routine_conflicts: 'conflictos',
  detect_limitation_from_sessions: 'lesiones',
  suggest_exercise_replacement: 'alternativas',
  confirm_exercise_replacement: 'rutina actualizada',
  suggest_exercise_restrictions: 'restricciones',
  get_packages_status: 'paquetes',
  get_technique_summary: 'técnica',
  get_body_measurements: 'medidas',
}

const GRADIENT = 'linear-gradient(135deg, #1B8BA8, #3DD9B0)'

// ─── Formato ligero: **negrita** y listas "- " (sin HTML: seguro ante cualquier texto) ───
function renderInline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') && part.length > 4 ? <strong key={i}>{part.slice(2, -2)}</strong> : <Fragment key={i}>{part}</Fragment>
  )
}

function RichText({ text }: { text: string }) {
  const blocks: ReactNode[] = []
  let list: string[] = []
  const flush = () => {
    if (!list.length) return
    blocks.push(
      <ul key={`ul${blocks.length}`} style={{ margin: '4px 0', paddingLeft: 18, listStyleType: 'disc' }}>
        {list.map((li, i) => (
          <li key={i} style={{ margin: '2px 0' }}>{renderInline(li)}</li>
        ))}
      </ul>
    )
    list = []
  }
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd()
    const m = line.match(/^\s*(?:[-•*]|\d+[.)])\s+(.*)$/)
    if (m) {
      list.push(m[1])
      continue
    }
    flush()
    if (!line.trim()) blocks.push(<div key={`sp${blocks.length}`} style={{ height: 6 }} />)
    else blocks.push(<div key={`p${blocks.length}`}>{renderInline(line.replace(/^#+\s*/, ''))}</div>)
  }
  flush()
  return <>{blocks}</>
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })
}

function formatDay(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  const today = new Date()
  if (d.toDateString() === today.toDateString()) return formatTime(iso)
  return d.toLocaleDateString('es-CO', { day: 'numeric', month: 'short' })
}

export function RodaAIPanel({ context }: RodaAIPanelProps) {
  const pathname = usePathname()
  const [isOpen, setIsOpen] = useState(false)
  // En el celular el panel ocupa toda la pantalla (una ventana de 320×480 no cabe bien).
  const [isMobile, setIsMobile] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)')
    const update = () => setIsMobile(mq.matches)
    update()
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [])
  const [hasUnread, setHasUnread] = useState(false)
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [status, setStatus] = useState('')
  const [conversationId, setConversationId] = useState<string>()
  const [view, setView] = useState<'chat' | 'history'>('chat')
  const [history, setHistory] = useState<ConversationItem[] | null>(null)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const [isRecording, setIsRecording] = useState(false)
  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const audioChunksRef = useRef<Blob[]>([])
  const restoredRef = useRef(false)
  const storageKey = `rodaai:conv:${context.userId}`

  // Cliente que se está viendo (ficha /clientes/[id]) para que RodaAI sepa de quién se habla.
  const pageClientId = useMemo(() => pathname?.match(/^\/clientes\/([0-9a-f-]{36})/i)?.[1] ?? null, [pathname])

  const suggestions = useMemo(() => {
    if (context.userRole === 'client') return ['¿Qué me toca entrenar hoy?', '¿Cómo voy con mis medidas?', '¿Cómo me fue en técnica?']
    if (pageClientId) return ['¿Cómo va este cliente?', '¿Cómo le fue en técnica?', '¿Cómo van sus medidas?']
    return ['¿Quién necesita atención?', '¿Qué paquetes vencen pronto?', '¿Hay alertas de técnica?']
  }, [context.userRole, pageClientId])

  const scrollToBottom = () => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  useEffect(() => {
    if (isOpen && view === 'chat') scrollToBottom()
  }, [messages, isOpen, view, status])

  const loadConversation = useCallback(async (id: string) => {
    try {
      const res = await fetch(`/api/gym/rodaai/conversations/${id}`)
      if (!res.ok) throw new Error()
      const data = (await res.json()) as { messages: Array<Message & { timestamp: string | null }> }
      setMessages(data.messages.map((m) => ({ ...m, timestamp: m.timestamp ?? new Date().toISOString() })))
      setConversationId(id)
      try { localStorage.setItem(storageKey, id) } catch { /* sin almacenamiento */ }
    } catch {
      try { localStorage.removeItem(storageKey) } catch { /* sin almacenamiento */ }
    }
  }, [storageKey])

  // Al abrir por primera vez, retoma la última conversación (no se pierde al recargar).
  useEffect(() => {
    if (!isOpen || restoredRef.current) return
    restoredRef.current = true
    let saved: string | null = null
    try { saved = localStorage.getItem(storageKey) } catch { /* sin almacenamiento */ }
    if (saved && !messages.length) loadConversation(saved)
  }, [isOpen, storageKey, loadConversation, messages.length])

  const newConversation = () => {
    setMessages([])
    setConversationId(undefined)
    setView('chat')
    try { localStorage.removeItem(storageKey) } catch { /* sin almacenamiento */ }
  }

  const openHistory = async () => {
    setView('history')
    setHistory(null)
    try {
      const res = await fetch('/api/gym/rodaai/conversations')
      const data = (await res.json()) as { conversations?: ConversationItem[] }
      setHistory(data.conversations ?? [])
    } catch {
      setHistory([])
    }
  }

  const deleteConversation = async (id: string) => {
    if (!window.confirm('¿Borrar esta conversación?')) return
    await fetch(`/api/gym/rodaai/conversations/${id}`, { method: 'DELETE' }).catch(() => null)
    setHistory((h) => h?.filter((c) => c.id !== id) ?? h)
    if (id === conversationId) newConversation()
  }

  const sendMessage = useCallback(
    async (text: string) => {
      if (!text.trim() || loading) return
      const now = new Date().toISOString()
      setView('chat')
      setMessages((prev) => [...prev, { role: 'user', content: text, timestamp: now }, { role: 'assistant', content: '', timestamp: now }])
      setInput('')
      setLoading(true)
      setStatus('Pensando…')

      const patchLast = (fn: (m: Message) => Message) =>
        setMessages((prev) => {
          const next = [...prev]
          next[next.length - 1] = fn(next[next.length - 1])
          return next
        })

      try {
        const response = await fetch('/api/gym/rodaai/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: text, conversationId, page: { path: pathname, clientId: pageClientId } }),
        })
        if (!response.ok || !response.body) {
          const errData = (await response.json().catch(() => ({}))) as { error?: string }
          throw new Error(errData.error ?? 'No pude conectar con RodaAI')
        }

        // Lectura del stream (Server-Sent Events)
        const reader = response.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ''
        let finished = false
        while (!finished) {
          const { value, done } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          const events = buffer.split('\n\n')
          buffer = events.pop() ?? ''
          for (const ev of events) {
            const line = ev.split('\n').find((l) => l.startsWith('data: '))
            if (!line) continue
            const data = JSON.parse(line.slice(6)) as { type: string; text?: string; conversationId?: string; toolsUsed?: Array<{ name: string }>; error?: string }
            if (data.type === 'start' && data.conversationId) {
              setConversationId(data.conversationId)
              try { localStorage.setItem(storageKey, data.conversationId) } catch { /* sin almacenamiento */ }
            } else if (data.type === 'status' && data.text) {
              setStatus(data.text)
            } else if (data.type === 'delta' && data.text) {
              setStatus('')
              patchLast((m) => ({ ...m, content: m.content + data.text }))
            } else if (data.type === 'done') {
              patchLast((m) => ({ ...m, toolsUsed: data.toolsUsed, timestamp: new Date().toISOString() }))
              finished = true
            } else if (data.type === 'error') {
              throw new Error(data.error ?? 'Error')
            }
          }
        }
        if (!isOpen) setHasUnread(true)
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Error desconocido'
        patchLast((m) => ({ ...m, content: m.content ? `${m.content}\n\n${message}` : message, error: true }))
      } finally {
        setLoading(false)
        setStatus('')
      }
    },
    [loading, conversationId, isOpen, pathname, pageClientId, storageKey]
  )

  useEffect(() => {
    const handler = (e: Event) => {
      const customEvent = e as CustomEvent<{ message: string }>
      setIsOpen(true)
      setHasUnread(false)
      sendMessage(customEvent.detail.message)
    }
    window.addEventListener('rodaai:open-with-message', handler)
    return () => window.removeEventListener('rodaai:open-with-message', handler)
  }, [sendMessage])

  const handleStartRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const recorder = new MediaRecorder(stream)
      audioChunksRef.current = []
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data)
      }
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop())
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' })
        const fd = new FormData()
        fd.append('audio', blob, recorder.mimeType?.includes('mp4') ? 'recording.mp4' : 'recording.webm')
        try {
          const res = await fetch('/api/gym/rodaai/transcribe', { method: 'POST', body: fd })
          if (res.ok) {
            const data = await res.json()
            if (data.text) setInput(data.text)
          }
        } catch (err) {
          console.error('[RodaAI] Transcription error:', err)
        }
        setIsRecording(false)
      }
      mediaRecorderRef.current = recorder
      recorder.start()
      setIsRecording(true)
    } catch (err) {
      console.error('[RodaAI] Microphone error:', err)
    }
  }

  const handleSendMessage = (e: React.FormEvent) => {
    e.preventDefault()
    sendMessage(input)
  }

  const avatar = (size: number) => (
    <div style={{ width: size, height: size, borderRadius: '50%', background: GRADIENT, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
      <span style={{ fontSize: size / 2 }}>✨</span>
    </div>
  )

  const headerBtn = { background: 'rgba(255,255,255,0.1)', border: 'none', color: 'white', borderRadius: 8, height: 30, padding: '0 10px', fontSize: 12, cursor: 'pointer' } as const

  if (!isOpen) {
    return (
      <button
        onClick={() => {
          setIsOpen(true)
          setHasUnread(false)
        }}
        aria-label="Abrir RodaAI"
        style={{
          position: 'fixed',
          bottom: isMobile ? 16 : 24,
          right: isMobile ? 16 : 24,
          width: 56,
          height: 56,
          borderRadius: '50%',
          background: GRADIENT,
          border: 'none',
          boxShadow: '0 2px 8px rgba(15,39,48,0.25)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
          zIndex: 50,
        }}
      >
        <span style={{ fontSize: 24 }}>✨</span>
        {hasUnread && (
          <span style={{ position: 'absolute', top: -2, right: -2, width: 14, height: 14, borderRadius: '50%', background: '#E24B4A', border: '2px solid white' }} />
        )}
      </button>
    )
  }

  const lastIdx = messages.length - 1

  return (
    <aside
      style={{
        position: 'fixed',
        ...(isMobile ? { inset: 0, width: '100%', height: '100dvh', borderRadius: 0 } : { bottom: 24, right: 24, width: 380, height: 560, maxHeight: 'calc(100vh - 48px)', borderRadius: 12 }),
        overflow: 'hidden',
        border: '0.5px solid #e5e5e5',
        boxShadow: '0 4px 16px rgba(15,39,48,0.16)',
        display: 'flex',
        flexDirection: 'column',
        background: 'white',
        zIndex: 50,
      }}
    >
      <div style={{ background: 'linear-gradient(135deg, #0F2730 0%, #143842 100%)', padding: '12px 14px', display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
        {avatar(32)}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ color: 'white', fontSize: 14, fontWeight: 600 }}>RodaAI</div>
          <div style={{ color: '#9FE1CB', fontSize: 11, display: 'flex', alignItems: 'center', gap: 5 }}>
            <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#3DD9B0', display: 'inline-block' }} />
            {context.userRole === 'trainer' ? 'Asistente del entrenador' : 'Tu asistente de entrenamiento'}
          </div>
        </div>
        <button type="button" onClick={view === 'history' ? () => setView('chat') : openHistory} style={headerBtn} aria-label="Historial">
          {view === 'history' ? 'Chat' : 'Historial'}
        </button>
        <button type="button" onClick={newConversation} style={headerBtn} aria-label="Nueva conversación" title="Nueva conversación">
          ＋
        </button>
        <button type="button" onClick={() => setIsOpen(false)} aria-label="Cerrar RodaAI" style={{ ...headerBtn, background: 'transparent', fontSize: 18, padding: '0 6px' }}>
          ✕
        </button>
      </div>

      {view === 'history' ? (
        <div style={{ flex: 1, overflowY: 'auto', background: '#fafafa', padding: 12 }}>
          {history === null && <div style={{ fontSize: 13, color: '#666', textAlign: 'center', padding: 20 }}>Cargando…</div>}
          {history?.length === 0 && <div style={{ fontSize: 13, color: '#666', textAlign: 'center', padding: 20 }}>Aún no tienes conversaciones.</div>}
          {history?.map((c) => (
            <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
              <button
                type="button"
                onClick={() => {
                  setView('chat')
                  loadConversation(c.id)
                }}
                style={{
                  flex: 1,
                  minWidth: 0,
                  textAlign: 'left',
                  background: c.id === conversationId ? '#E6F6F1' : 'white',
                  border: '0.5px solid #e5e5e5',
                  borderRadius: 10,
                  padding: '10px 12px',
                  cursor: 'pointer',
                  color: '#111',
                }}
              >
                <div style={{ fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.title || 'Conversación'}</div>
                <div style={{ fontSize: 11, color: '#888', marginTop: 2 }}>{formatDay(c.updated_at)}</div>
              </button>
              <button type="button" onClick={() => deleteConversation(c.id)} aria-label="Borrar conversación" style={{ border: 'none', background: 'transparent', color: '#999', fontSize: 16, cursor: 'pointer', padding: 8 }}>
                🗑
              </button>
            </div>
          ))}
        </div>
      ) : (
        <div style={{ flex: 1, padding: '14px 12px', display: 'flex', flexDirection: 'column', gap: 10, background: '#fafafa', overflowY: 'auto' }}>
          {messages.length === 0 && (
            <div style={{ textAlign: 'center', padding: '20px 8px 4px' }}>
              <div style={{ margin: '0 auto 10px', width: 40 }}>{avatar(40)}</div>
              <div style={{ fontSize: 13, color: '#666', marginBottom: 12 }}>
                {context.userRole === 'trainer'
                  ? 'Pregúntame por tus clientes, rutinas, paquetes, técnica o alertas'
                  : 'Pregúntame por tu entrenamiento, tus medidas y tu técnica'}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, justifyContent: 'center' }}>
                {suggestions.map((s) => (
                  <button
                    key={s}
                    onClick={() => sendMessage(s)}
                    style={{ fontSize: 12, padding: '6px 12px', borderRadius: 999, border: '0.5px solid #ccc', background: 'white', cursor: 'pointer', color: '#111' }}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg, i) => {
            const streamingEmpty = loading && i === lastIdx && msg.role === 'assistant' && !msg.content
            if (streamingEmpty) return null
            return (
              <div
                key={i}
                style={{ alignSelf: msg.role === 'user' ? 'flex-end' : 'flex-start', maxWidth: '88%', display: 'flex', gap: 8, flexDirection: msg.role === 'user' ? 'row-reverse' : 'row' }}
              >
                {msg.role === 'assistant' && <div style={{ marginTop: 2 }}>{avatar(24)}</div>}
                <div
                  style={{
                    background: msg.role === 'user' ? '#1B8BA8' : msg.error ? '#FDECEC' : 'white',
                    color: msg.role === 'user' ? 'white' : msg.error ? '#9B1C1C' : '#111',
                    padding: '8px 12px',
                    borderRadius: msg.role === 'user' ? '16px 16px 3px 16px' : '3px 16px 16px 16px',
                    fontSize: 13,
                    lineHeight: 1.55,
                    boxShadow: msg.role === 'user' ? '0 1px 2px rgba(0,0,0,0.08)' : '0 1px 2px rgba(0,0,0,0.04)',
                    overflowWrap: 'anywhere',
                  }}
                >
                  {msg.role === 'assistant' ? <RichText text={msg.content} /> : msg.content}
                  {msg.role === 'assistant' && !!msg.toolsUsed?.length && (
                    <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, borderTop: '0.5px solid #eee', paddingTop: 6 }}>
                      <span style={{ fontSize: 11, color: '#999' }}>
                        Consultó: {[...new Set(msg.toolsUsed.map((t) => TOOL_LABEL[t.name] ?? t.name))].join(', ')}
                      </span>
                      <span style={{ fontSize: 11, color: '#999' }}>{formatTime(msg.timestamp)}</span>
                    </div>
                  )}
                </div>
              </div>
            )
          })}

          {loading && (status || !messages[lastIdx]?.content) && (
            <div style={{ alignSelf: 'flex-start', display: 'flex', gap: 8, alignItems: 'center' }}>
              {avatar(24)}
              <div style={{ background: 'white', padding: '8px 12px', borderRadius: '3px 16px 16px 16px', fontSize: 12, color: '#666', boxShadow: '0 1px 2px rgba(0,0,0,0.04)', display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="animate-pulse" style={{ width: 6, height: 6, borderRadius: '50%', background: '#3DD9B0', display: 'inline-block' }} />
                {status || 'Pensando…'}
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>
      )}

      <form onSubmit={handleSendMessage} style={{ padding: '10px 12px', paddingBottom: isMobile ? 'max(10px, env(safe-area-inset-bottom))' : 10, background: 'white', borderTop: '0.5px solid #eee', display: 'flex', gap: 8, flexShrink: 0 }}>
        <button
          type="button"
          onClick={isRecording ? () => mediaRecorderRef.current?.stop() : handleStartRecording}
          aria-label={isRecording ? 'Detener grabación' : 'Grabar audio'}
          disabled={loading}
          style={{ width: 38, height: 38, padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: isRecording ? '#E24B4A' : '#f0f0f0', border: 'none', borderRadius: 12, cursor: 'pointer', flexShrink: 0 }}
        >
          <span style={{ fontSize: 16 }}>{isRecording ? '⏹' : '🎤'}</span>
        </button>
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={isRecording ? 'Grabando…' : 'Pregúntale a RodaAI…'}
          disabled={loading || isRecording}
          enterKeyHint="send"
          style={{ flex: 1, minWidth: 0, fontSize: 16, padding: '8px 10px', borderRadius: 8, border: `0.5px solid ${isRecording ? '#E24B4A' : '#ccc'}`, outline: 'none', color: '#111', background: 'white' }}
        />
        <button
          type="submit"
          disabled={loading || !input.trim() || isRecording}
          aria-label="Enviar"
          style={{ width: 38, height: 38, padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: input.trim() && !isRecording ? '#1B8BA8' : '#e0e0e0', border: 'none', borderRadius: 12, cursor: input.trim() && !isRecording ? 'pointer' : 'default', flexShrink: 0 }}
        >
          <span style={{ fontSize: 16, color: input.trim() && !isRecording ? 'white' : '#999' }}>➤</span>
        </button>
      </form>
    </aside>
  )
}
