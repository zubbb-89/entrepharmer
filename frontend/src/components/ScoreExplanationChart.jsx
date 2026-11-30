import React from 'react'
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell } from 'recharts'

const FACTOR_LABELS = {
  ml_propensity: 'ML Propensity',
  deal_value_fit: 'Deal Value',
  therapeutic_demand: 'Therapeutic Demand',
  decision_maker_authority: 'Decision Maker',
  engagement_urgency: 'Engagement & Urgency',
  segment_fit: 'Segment Fit',
  compliance_readiness: 'Compliance',
}

const COLOR_MAP = [
  '#0D9488', '#14B8A6', '#2DD4BF', '#06B6D4', '#3B82F6', '#8B5CF6', '#EC4899'
]

export default function ScoreExplanationChart({ breakdown, score, tier }) {
  if (!breakdown || Object.keys(breakdown).length === 0) {
    return <p className="text-slate-500 text-sm">No XAI data available.</p>
  }

  const data = Object.entries(breakdown).map(([key, val], i) => ({
    name: FACTOR_LABELS[key] || key,
    contribution: Math.round(val.contribution * 10) / 10,
    rawScore: val.raw_score,
    weight: Math.round(val.weight * 100),
    reason: val.reason,
    color: COLOR_MAP[i % COLOR_MAP.length],
  })).sort((a, b) => b.contribution - a.contribution)

  const tierColor = tier === 'Hot' ? 'text-red-400' : tier === 'Warm' ? 'text-amber-400' : 'text-blue-400'
  const tierBg = tier === 'Hot' ? 'bg-red-500/10 border-red-500/30' : tier === 'Warm' ? 'bg-amber-500/10 border-amber-500/30' : 'bg-blue-500/10 border-blue-500/30'

  return (
    <div className="space-y-4">
      <div className={`flex items-center gap-3 p-3 rounded-xl border ${tierBg}`}>
        <div>
          <span className="text-2xl font-bold text-white">{score}</span>
          <span className="text-slate-400 text-sm">/100</span>
        </div>
        <div>
          <span className={`text-sm font-semibold ${tierColor}`}>{tier} Priority</span>
          <p className="text-xs text-slate-500">AI Conversion Score</p>
        </div>
      </div>

      <ResponsiveContainer width="100%" height={200}>
        <BarChart data={data} layout="vertical" margin={{ left: 10, right: 20, top: 5, bottom: 5 }}>
          <XAxis type="number" domain={[0, 30]} tick={{ fontSize: 10, fill: '#94a3b8' }} />
          <YAxis type="category" dataKey="name" width={120} tick={{ fontSize: 10, fill: '#94a3b8' }} />
          <Tooltip
            contentStyle={{ background: '#1E293B', border: '1px solid #334155', borderRadius: 8 }}
            labelStyle={{ color: '#e2e8f0', fontWeight: 600 }}
            formatter={(value, name, props) => [
              `${value} pts (${props.payload.weight}% weight)`,
              'Contribution'
            ]}
          />
          <Bar dataKey="contribution" radius={[0, 4, 4, 0]}>
            {data.map((entry, index) => (
              <Cell key={index} fill={entry.color} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>

      <div className="space-y-2">
        {data.map((d, i) => (
          <div key={i} className="flex items-start gap-2 text-xs">
            <span style={{ background: d.color }} className="w-2 h-2 rounded-full mt-1 flex-shrink-0" />
            <span className="text-slate-400">{d.reason}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
