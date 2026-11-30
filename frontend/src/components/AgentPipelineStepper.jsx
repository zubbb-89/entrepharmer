import React from 'react'
import { CheckCircle2, Loader2, Circle, AlertTriangle, ArrowRight } from 'lucide-react'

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
    <div className="fade-up bg-surface border border-hairline rounded-md p-6 space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-3 pb-3 border-b border-hairline">
        <div>
          <p className="text-[11px] uppercase tracking-wider text-ink-muted">Live Pipeline Telemetry</p>
          <h2 className="font-display text-lg text-ink-primary">
            5-Stage AI Agent Execution Trace
          </h2>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <span className="tabular-nums-data text-ink-secondary">
            Total elapsed: <strong className="text-ink-primary">{totalMs} ms</strong>
          </span>
          {activeLead?.id && (
            <button
              onClick={() => onOpenLead(activeLead.id)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-pine hover:bg-pine-hover text-pine-fg rounded-sm font-medium transition-colors"
            >
              Open Lead 360 View <ArrowRight size={13} />
            </button>
          )}
        </div>
      </div>

      <div className="divide-y divide-hairline">
        {STEP_META.map((meta, idx) => {
          const st = stepsState[idx] || { status: 'pending', telemetry: '', ms: null }
          const isDone = st.status === 'done'
          const isRunning = st.status === 'running'
          const isWarn = st.status === 'warning'

          return (
            <div
              key={meta.id}
              className={`flex items-start gap-3.5 py-3 transition-opacity ${
                st.status === 'pending' ? 'opacity-50' : 'opacity-100'
              }`}
            >
              <div className="mt-0.5 flex-shrink-0">
                {isDone && <CheckCircle2 size={17} className="text-status-sage" />}
                {isRunning && <Loader2 size={17} className="text-pine animate-spin" />}
                {isWarn && <AlertTriangle size={17} className="text-clay" />}
                {st.status === 'pending' && <Circle size={17} className="text-ink-muted" />}
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-sm font-medium text-ink-primary">{meta.title}</span>
                  {st.ms !== null && st.ms !== undefined && (
                    <span className="text-xs tabular-nums-data text-ink-muted">
                      {st.ms} ms
                    </span>
                  )}
                </div>
                <p className="text-xs text-ink-muted mt-0.5">{meta.subtitle}</p>
                {st.telemetry && (
                  <p className={`text-xs mt-1.5 font-medium ${isWarn ? 'text-clay' : 'text-pine'}`}>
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
