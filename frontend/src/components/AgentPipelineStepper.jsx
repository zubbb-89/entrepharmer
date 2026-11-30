import React from 'react'
import { CheckCircle2, Loader2, Circle, AlertTriangle, ArrowRight, Cpu, Clock } from 'lucide-react'

const STEP_META = [
  { id: 1, title: '1. Omnichannel Capture', subtitle: 'Schema validation & payload normalization' },
  { id: 2, title: '2. AI Enrichment & RapidFuzz Dedup', subtitle: 'Fuzzy organization/contact & email matching' },
  { id: 3, title: '3. ML + XAI Scoring', subtitle: 'Scikit-learn propensity + 7-factor breakdown' },
  { id: 4, title: '4. 6-Factor Smart Rep Match', subtitle: 'Territory, specialty & workload headroom ranking' },
  { id: 5, title: '5. UCPMP/DPDP Compliance & NBA', subtitle: 'Indian regulatory guardrails & Next Best Action' },
]

export default function AgentPipelineStepper({ stepsState, activeLead, onOpenLead }) {
  if (!stepsState || stepsState.length === 0) return null

  const totalMs = stepsState.reduce((s, st) => s + (st.ms || 0), 0)

  return (
    <div className="bg-slate-900/90 border border-teal-500/40 rounded-2xl p-5 space-y-4 shadow-xl">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <Cpu size={18} className="text-teal-400" />
          <h2 className="text-sm font-bold text-white uppercase tracking-wider">
            Live 5-Stage AI Agent Execution Trace
          </h2>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <span className="flex items-center gap-1 text-teal-400 font-mono">
            <Clock size={12} /> Total: {totalMs} ms
          </span>
          {activeLead?.id && (
            <button
              onClick={() => onOpenLead(activeLead.id)}
              className="flex items-center gap-1 px-3 py-1.5 bg-teal-600 hover:bg-teal-500 text-white rounded-lg font-semibold transition-colors"
            >
              Open Lead 360 View <ArrowRight size={13} />
            </button>
          )}
        </div>
      </div>

      <div className="space-y-2.5">
        {STEP_META.map((meta, idx) => {
          const st = stepsState[idx] || { status: 'pending', telemetry: '', ms: null }
          const isDone = st.status === 'done'
          const isRunning = st.status === 'running'
          const isWarn = st.status === 'warning'

          return (
            <div
              key={meta.id}
              className={`flex items-start gap-3 p-3 rounded-xl border transition-all ${
                isDone
                  ? 'bg-emerald-500/5 border-emerald-500/30'
                  : isRunning
                  ? 'bg-teal-500/10 border-teal-500/50'
                  : isWarn
                  ? 'bg-amber-500/10 border-amber-500/40'
                  : 'bg-slate-800/40 border-slate-700/40 opacity-60'
              }`}
            >
              <div className="mt-0.5 flex-shrink-0">
                {isDone && <CheckCircle2 size={18} className="text-emerald-400" />}
                {isRunning && <Loader2 size={18} className="text-teal-400 animate-spin" />}
                {isWarn && <AlertTriangle size={18} className="text-amber-400" />}
                {st.status === 'pending' && <Circle size={18} className="text-slate-600" />}
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-sm font-semibold text-white">{meta.title}</span>
                  {st.ms !== null && st.ms !== undefined && (
                    <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-800 text-teal-300 border border-slate-700">
                      {st.ms} ms
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-400">{meta.subtitle}</p>
                {st.telemetry && (
                  <p className={`text-xs mt-1.5 font-medium ${isWarn ? 'text-amber-300' : 'text-teal-300'}`}>
                    {st.telemetry}
                  </p>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
