import React, { useState, useRef, useEffect } from 'react'
import { X, Send, Loader2, Sparkles, ShieldAlert } from 'lucide-react'
import { chatWithCopilot } from '../api/client.js'
import { useRBAC } from '../App.jsx'

export default function CopilotChatWidget({ open, onClose }) {
  const { role, repId } = useRBAC()
  const [messages, setMessages] = useState([
    {
      id: 0,
      role: 'assistant',
      text: 'Ask about open pipeline value, stalled accounts, rep capacity, or compliance readiness.',
    },
  ])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const bottomRef = useRef(null)

  useEffect(() => {
    if (open) bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, open])

  const send = async (overrideText) => {
    const q = (overrideText ?? input).trim()
    if (!q || loading) return
    if (!overrideText) setInput('')
    setMessages(prev => [...prev, { id: Date.now(), role: 'user', text: q }])
    setLoading(true)
    try {
      const res = await chatWithCopilot({ question: q, role, rep_id: repId || undefined })
      const data = res.data
      setMessages(prev => [
        ...prev,
        {
          id: Date.now() + 1,
          role: 'assistant',
          text: data.answer,
          provider: data.ai_provider,
          securityBlocked: Boolean(data.blocked || data.security_blocked),
        },
      ])
    } catch (e) {
      setMessages(prev => [
        ...prev,
        { id: Date.now() + 1, role: 'assistant', text: e.message, securityBlocked: true },
      ])
    } finally {
      setLoading(false)
    }
  }

  const quickPrompts = [
    'Which deals are stalled right now?',
    'Show top hot leads to prioritize',
    'How is rep capacity looking?',
  ]

  return (
    <>
      {open && <div className="no-print fixed inset-0 bg-black/20 z-40" onClick={onClose} />}
      <aside
        aria-label="Ask EntrePharmer Copilot"
        className={`no-print fixed top-0 right-0 h-full w-full sm:w-96 bg-surface border-l border-hairline z-50 flex flex-col transition-transform duration-300 shadow-soft ${
          open ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-hairline">
          <div className="flex items-center gap-2.5">
            <Sparkles size={16} className="text-pine" />
            <div>
              <h2 className="font-display text-base font-medium text-ink-primary">Ask Copilot</h2>
              <p className="text-xs text-ink-muted">{role} context</p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close Ask panel"
            className="p-1.5 rounded-sm text-ink-muted hover:text-ink-primary hover:bg-subtle transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3 scrollbar-thin">
          <div className="flex flex-wrap gap-1.5 pb-2 border-b border-hairline">
            {quickPrompts.map(q => (
              <button
                key={q}
                onClick={() => send(q)}
                className="text-xs px-2.5 py-1 rounded-xs border border-hairline bg-canvas text-ink-secondary hover:border-strong hover:text-ink-primary transition-colors"
              >
                {q}
              </button>
            ))}
          </div>

          {messages.map(msg => (
            <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[88%] rounded-sm px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-line ${
                  msg.role === 'user'
                    ? 'bg-pine text-pine-fg'
                    : msg.securityBlocked
                    ? 'bg-clay-soft text-status-brick border border-clay/40'
                    : 'bg-subtle text-ink-primary border border-hairline'
                }`}
              >
                {msg.securityBlocked && (
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider mb-1 text-status-brick">
                    <ShieldAlert size={13} /> Security Firewall
                  </span>
                )}
                <div>{msg.text}</div>
                {msg.provider && (
                  <span className={`block text-[11px] mt-1.5 ${msg.securityBlocked ? 'text-status-brick/80' : 'text-ink-muted'}`}>
                    Source: {msg.provider}
                  </span>
                )}
              </div>
            </div>
          ))}
          {loading && (
            <div className="flex justify-start">
              <div className="bg-subtle border border-hairline rounded-sm px-3.5 py-2.5">
                <Loader2 size={15} className="text-pine animate-spin" />
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        <div className="p-4 border-t border-hairline bg-canvas/60">
          <div className="flex gap-2">
            <input
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && send()}
              placeholder="Ask about pipeline, stalled deals, reps…"
              className="flex-1 bg-surface border border-strong rounded-xs px-3 py-2 text-sm text-ink-primary placeholder-ink-muted focus:outline-none focus:border-pine"
            />
            <button
              onClick={() => send()}
              disabled={loading || !input.trim()}
              aria-label="Send question"
              className="px-3 py-2 bg-pine hover:bg-pine-hover rounded-xs text-pine-fg disabled:opacity-40 transition-colors"
            >
              <Send size={15} />
            </button>
          </div>
        </div>
      </aside>
    </>
  )
}
