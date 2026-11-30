import React from 'react'
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, LabelList } from 'recharts'
import { StatusDot } from './EditorialUI.jsx'

const FACTOR_LABELS = {
  ml_propensity: 'ML Propensity',
  deal_value_fit: 'Deal Value Fit',
  therapeutic_demand: 'Therapeutic Demand',
  decision_maker_authority: 'Decision Maker',
  engagement_urgency: 'Engagement & Urgency',
  segment_fit: 'Segment Fit',
  compliance_readiness: 'Compliance Readiness',
}

export default function ScoreExplanationChart({ breakdown, score, tier }) {
  if (!breakdown || Object.keys(breakdown).length === 0) {
    return <p className="text-ink-muted text-sm">No explainability breakdown available yet.</p>
  }

  const data = Object.entries(breakdown)
    .map(([key, val]) => ({
      name: FACTOR_LABELS[key] || key,
      contribution: Math.round(val.contribution * 10) / 10,
      weight: Math.round(val.weight * 100),
      reason: val.reason,
    }))
    .sort((a, b) => b.contribution - a.contribution)

  const tierTone = tier === 'Hot' ? 'brick' : tier === 'Warm' ? 'amber' : 'neutral'

  return (
    <div className="space-y-6">
      <div className="flex items-baseline justify-between flex-wrap gap-3 pb-4 border-b border-hairline">
        <div className="flex items-baseline gap-2">
          <span className="font-display text-4xl text-ink-primary tabular-nums-data">{score}</span>
          <span className="text-sm text-ink-muted">/ 100 composite score</span>
        </div>
        <StatusDot tone={tierTone} label={`${tier} Priority Tier`} />
      </div>

      {/* Single-hue Pine chart with direct score contribution labels */}
      <ResponsiveContainer width="100%" height={230}>
        <BarChart data={data} layout="vertical" margin={{ left: 10, right: 42, top: 4, bottom: 4 }}>
          <XAxis type="number" domain={[0, 35]} hide />
          <YAxis
            type="category"
            dataKey="name"
            width={140}
            axisLine={false}
            tickLine={false}
            tick={{ fontSize: 12, fill: 'var(--text-secondary)' }}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-hairline)',
              borderRadius: '6px',
              color: 'var(--text-primary)',
              fontSize: '12px',
            }}
            formatter={(value, _name, props) => [
              `+${value} pts (${props.payload.weight}% weight)`,
              'Contribution',
            ]}
          />
          <Bar dataKey="contribution" fill="var(--chart-primary)" radius={[0, 4, 4, 0]} barSize={16}>
            <LabelList
              dataKey="contribution"
              position="right"
              formatter={(v) => `+${v}`}
              style={{ fill: 'var(--text-secondary)', fontSize: 11, fontWeight: 500 }}
            />
          </Bar>
        </BarChart>
      </ResponsiveContainer>

      <div className="divide-y divide-hairline border-t border-hairline">
        {data.map((d, i) => (
          <div key={i} className="py-2.5 flex items-baseline justify-between gap-4 text-xs">
            <span className="text-ink-secondary">{d.reason}</span>
            <span className="tabular-nums-data text-ink-muted flex-shrink-0">
              +{d.contribution} pts · {d.weight}% wt
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}
