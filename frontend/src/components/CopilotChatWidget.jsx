import React, { useState, useRef, useEffect } from 'react'
import { MessageCircle, X, Send, Bot, Loader2 } from 'lucide-react'
import { chatWithCopilot } from '../api/client.js'
import { useRBAC } from '../App.jsx'

export default function CopilotChatWidget() {
  const { role, repId } = useRBAC()
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState([
    { id: 0, role: 'assistant', text: '👋 Hi! I\'m the **Pipeline Copilot**. Ask me about your leads, stalled deals, rep capacity, or pipeline health.' }
  ])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const bottomRef = useRef(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const send = async () => {
    const q = input.trim()
    if (!q || loading) return
    setInput('')
    setMessages(prev => [...prev, { id: Date.now(), role: 'user', text: q }])
    setLoading(true)
    try {
      const res = await chatWithCopilot({ question: q, role, rep_id: repId || undefined })
      const data = res.data
      setMessages(prev => [...prev, {
        id: Date.now() + 1,
        role: 'assistant',
        text: data.answer,
        provider: data.ai_provider,
        metrics: data.metrics_snapshot,
      }])
    } catch (e) {
      setMessages(prev => [...prev, { id: Date.now() + 1, role: 'assistant', text: `⚠️ ${e.message}` }])
    } finally {
      setLoading(false)
    }
  }

  return (
    <>
      {/* FAB */}
      <button
        onClick={() => setOpen(!open)}
        className="no-print fixed bottom-14 right-5 z-50 w-14 h-14 rounded-full bg-teal-600 shadow-lg flex items-center justify-center text-white hover:bg-teal-500 transition-all"
        title="Ask Pipeline Copilot"
      >
        {open ? <X size={22} /> : <MessageCircle size={22} />}
      </button>

      {/* Drawer */}
      {open && (
        <div className="fixed bottom-32 right-5 w-80 h-[480px] bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl z-50 flex flex-col overflow-hidden">
          <div className="flex items-center gap-2 p-3 border-b border-slate-700/50 bg-teal-600/10">
            <Bot size={18} className="text-teal-400" />
            <span className="text-sm font-semibold text-white">Pipeline Copilot</span>
            <span className="ml-auto text-xs text-slate-500 italic">{role}</span>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-3 scrollbar-thin">
            {messages.map(msg => (
              <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[85%] rounded-xl px-3 py-2 text-sm leading-relaxed
                  ${msg.role === 'user'
                    ? 'bg-teal-600 text-white'
                    : 'bg-slate-800 text-slate-200'
                  }`}
                >
                  {msg.text}
                  {msg.provider && (
                    <span className="block text-xs mt-1 text-slate-500">via {msg.provider}</span>
                  )}
                </div>
              </div>
            ))}
            {loading && (
              <div className="flex justify-start">
                <div className="bg-slate-800 rounded-xl px-3 py-2">
                  <Loader2 size={16} className="text-teal-400 animate-spin" />
                </div>
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          <div className="p-3 border-t border-slate-700/50">
            <div className="flex gap-2">
              <input
                value={input}
                onChange={e => setInput(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && send()}
                placeholder="Ask about pipeline, leads, reps…"
                className="flex-1 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-200 placeholder-slate-500 focus:outline-none focus:border-teal-500"
              />
              <button
                onClick={send}
                disabled={loading || !input.trim()}
                className="p-2 bg-teal-600 rounded-lg text-white disabled:opacity-40 hover:bg-teal-500 transition-colors"
              >
                <Send size={16} />
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
