import React, { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  BarChart2, TrendingUp, AlertTriangle, Users, Target, CheckCircle, RefreshCw, Loader2
} from 'lucide-react'
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell,
  PieChart, Pie, Legend, FunnelChart, Funnel, LabelList,
  RadarChart, PolarGrid, PolarAngleAxis, PolarRadiusAxis, Radar,
  LineChart, Line
} from 'recharts'
import { getAnalytics, getMLMetrics, getLeads } from '../api/client.js'
import { useRBAC } from '../App.jsx'

const KPI = ({ label, value, sub, icon: Icon, color }) => (
  <div className="bg-slate-800/60 border border-slate-700/50 rounded-xl p-4 flex items-start gap-3">
    <div className={`p-2 rounded-lg ${color}`}>
      <Icon size={18} className="text-white" />
    </div>
    <div className="min-w-0">
      <p className="text-xs text-slate-400">{label}</p>
      <p className="text-xl font-bold text-white truncate">{value}</p>
      {sub && <p className="text-xs text-slate-500 mt-0.5">{sub}</p>}
    </div>
  </div>
)

const STAGE_COLORS = {
  'New': '#64748b', 'Qualified': '#3B82F6', 'Proposal': '#8B5CF6',
  'Negotiation': '#F59E0B', 'Closed Won': '#10B981', 'Closed Lost': '#EF4444'
}
const SRC_COLORS = ['#0D9488', '#14B8A6', '#3B82F6', '#8B5CF6', '#F59E0B', '#EC4899']

export default function Dashboard() {
  const { role, repId } = useRBAC()
  const [analytics, setAnalytics] = useState(null)
  const [mlMetrics, setMlMetrics] = useState(null)
  const [loading, setLoading] = useState(true)
  const [checkingStalled, setCheckingStalled] = useState(false)
  const [stalledCount, setStalledCount] = useState(null)
  const navigate = useNavigate()

  const load = async () => {
    setLoading(true)
    try {
      const params = role === 'Sales Representative' && repId ? { rep_id: repId } : {}
      const [aRes, mlRes] = await Promise.all([getAnalytics(params), getMLMetrics()])
      setAnalytics(aRes.data)
      setMlMetrics(mlRes.data)
    } catch (e) {
      console.error(e)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [role, repId])

  const handleStalledCheck = async () => {
    setCheckingStalled(true)
    try {
      const params = { stalled_only: true, ...(role === 'Sales Representative' && repId ? { rep_id: repId } : {}) }
      const res = await getLeads(params)
      setStalledCount(res.data.length)
    } catch (e) { console.error(e) }
    finally { setCheckingStalled(false) }
  }

  if (loading) return (
    <div className="flex items-center justify-center h-64">
      <Loader2 className="animate-spin text-teal-400" size={36} />
    </div>
  )

  const kpis = analytics?.kpis || {}
  const funnel = analytics?.funnel || []
  const territories = analytics?.territories || []
  const repWorkload = analytics?.rep_workload || []
  const sources = analytics?.sources || []
  const stalled = analytics?.stalled_deals || []

  const qualifiedCount = funnel
    .filter(f => !['New', 'Closed Lost'].includes(f.stage))
    .reduce((s, f) => s + (f.count || 0), 0)
  const qualifiedRate = kpis.total_leads > 0 ? Math.round((qualifiedCount / kpis.total_leads) * 100) : 0

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Executive Dashboard</h1>
          <p className="text-sm text-slate-400">Life Sciences &amp; Pharma Pipeline Overview · {role}</p>
        </div>
        <button onClick={load} className="flex items-center gap-2 px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-slate-300 hover:border-teal-600 transition-colors">
          <RefreshCw size={14} />
          Refresh
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        <KPI label="Total Leads" value={kpis.total_leads || 0} sub={`${kpis.hot_leads || 0} Hot priority`} icon={Target} color="bg-teal-600" />
        <KPI label="Qualified Rate" value={`${qualifiedRate}%`} sub={`${qualifiedCount} active/won`} icon={CheckCircle} color="bg-emerald-600" />
        <KPI label="Pipeline Value" value={`₹${(kpis.pipeline_value_lakhs || 0).toLocaleString()}L`} sub="Expected INR value" icon={TrendingUp} color="bg-blue-600" />
        <KPI label="Conversion Forecast" value={`₹${(kpis.weighted_pipeline_lakhs || 0).toLocaleString()}L`} sub={`${kpis.conversion_rate || 0}% win rate`} icon={BarChart2} color="bg-purple-600" />
        <KPI label="Avg Assignment" value="< 2.4s" sub="6-factor AI match" icon={Users} color="bg-cyan-600" />
        <KPI label="Stalled Deals" value={kpis.stalled_deals_count || 0} sub="10+ days in stage" icon={AlertTriangle} color="bg-amber-600" />
      </div>

      {/* ML Model Badge */}
      {mlMetrics && (
        <div className="bg-slate-800/60 border border-teal-600/30 rounded-xl p-4 flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-teal-400 animate-pulse" />
            <span className="text-sm font-semibold text-teal-400">ML Model Active</span>
            <span className="text-xs text-slate-500">· {mlMetrics.model_type}</span>
          </div>
          {[
            ['Accuracy', `${(mlMetrics.accuracy * 100).toFixed(1)}%`],
            ['ROC-AUC', mlMetrics.roc_auc?.toFixed(3)],
            ['F1', mlMetrics.f1?.toFixed(3)],
            ['Holdout Split', `${mlMetrics.training_samples} train / ${mlMetrics.test_samples} test`],
          ].map(([k, v]) => (
            <div key={k} className="text-center">
              <p className="text-xs text-slate-400">{k}</p>
              <p className="text-sm font-bold text-white">{v}</p>
            </div>
          ))}
          <div className="ml-auto text-xs text-slate-500 italic">Trained on {mlMetrics.total_samples} synthetic pharma leads</div>
        </div>
      )}

      {/* Charts Row 1 */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Funnel */}
        <div className="bg-slate-800/60 border border-slate-700/50 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-slate-300 mb-4">Lead Funnel by Stage</h2>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={funnel}>
              <XAxis dataKey="stage" tick={{ fontSize: 11, fill: '#94a3b8' }} />
              <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} />
              <Tooltip contentStyle={{ background: '#1E293B', border: '1px solid #334155', borderRadius: 8 }} />
              <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                {funnel.map((entry, i) => (
                  <Cell key={i} fill={STAGE_COLORS[entry.stage] || '#64748b'} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Territory Performance */}
        <div className="bg-slate-800/60 border border-slate-700/50 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-slate-300 mb-4">Territory Performance (₹L)</h2>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={territories.slice(0, 8)} layout="vertical">
              <XAxis type="number" tick={{ fontSize: 10, fill: '#94a3b8' }} />
              <YAxis type="category" dataKey="territory" width={80} tick={{ fontSize: 10, fill: '#94a3b8' }} />
              <Tooltip contentStyle={{ background: '#1E293B', border: '1px solid #334155', borderRadius: 8 }}
                formatter={(v) => [`₹${v}L`, 'Pipeline Value']} />
              <Bar dataKey="value_lakhs" fill="#0D9488" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Charts Row 2 */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Rep Workload */}
        <div className="bg-slate-800/60 border border-slate-700/50 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-slate-300 mb-4">Rep Workload vs Capacity</h2>
          <div className="space-y-3 max-h-56 overflow-y-auto scrollbar-thin">
            {repWorkload.map(r => {
              const pct = r.utilization_pct
              const color = pct >= 90 ? 'bg-red-500' : pct >= 70 ? 'bg-amber-500' : 'bg-teal-500'
              return (
                <div key={r.id}>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-300">{r.name}</span>
                    <span className={pct >= 90 ? 'text-red-400' : 'text-slate-400'}>
                      {r.active_leads}/{r.max_capacity} · {pct}%
                    </span>
                  </div>
                  <div className="h-2 bg-slate-700 rounded-full overflow-hidden">
                    <div className={`h-full rounded-full transition-all ${color}`} style={{ width: `${Math.min(100, pct)}%` }} />
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        {/* Source Effectiveness */}
        <div className="bg-slate-800/60 border border-slate-700/50 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-slate-300 mb-4">Lead Source Effectiveness</h2>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={sources}>
              <XAxis dataKey="source_channel" tick={{ fontSize: 10, fill: '#94a3b8' }} />
              <YAxis tick={{ fontSize: 10, fill: '#94a3b8' }} />
              <Tooltip contentStyle={{ background: '#1E293B', border: '1px solid #334155', borderRadius: 8 }} />
              <Bar dataKey="avg_score" name="Avg Score" radius={[4, 4, 0, 0]}>
                {sources.map((_, i) => <Cell key={i} fill={SRC_COLORS[i % SRC_COLORS.length]} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Stalled Deals Check */}
      <div className="bg-slate-800/60 border border-amber-600/30 rounded-xl p-5">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold text-amber-400">🚨 Stalled Opportunities ({kpis.stalled_deals_count || 0} deals &ge;10 days)</h2>
          <button
            onClick={handleStalledCheck}
            disabled={checkingStalled}
            className="flex items-center gap-2 px-3 py-1.5 bg-amber-600 hover:bg-amber-500 text-white rounded-lg text-xs font-medium transition-colors disabled:opacity-50"
          >
            {checkingStalled ? <Loader2 size={12} className="animate-spin" /> : <AlertTriangle size={12} />}
            Run Stalled Opportunity Check
          </button>
        </div>
        {stalledCount !== null && (
          <p className="text-sm text-amber-300 mb-3">✓ Found {stalledCount} active stalled deals requiring follow-up</p>
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-slate-400 border-b border-slate-700">
                {['Organization', 'Territory', 'Stage', 'Days', 'Value (₹L)', 'Priority'].map(h => (
                  <th key={h} className="text-left py-2 pr-4">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {stalled.slice(0, 10).map(d => (
                <tr
                  key={d.id}
                  onClick={() => navigate(`/leads/${d.id}`)}
                  className="border-b border-slate-800 hover:bg-slate-700/30 cursor-pointer transition-colors"
                >
                  <td className="py-2 pr-4 font-medium text-white">{d.organization_name}</td>
                  <td className="py-2 pr-4 text-slate-400">{d.territory}</td>
                  <td className="py-2 pr-4 text-slate-400">{d.stage}</td>
                  <td className="py-2 pr-4 text-red-400 font-semibold">{d.days_in_stage}d</td>
                  <td className="py-2 pr-4 text-slate-300">₹{d.estimated_value_lakhs}</td>
                  <td className="py-2">
                    <span className={`px-2 py-0.5 rounded-full text-xs font-medium
                      ${d.priority_tier === 'Hot' ? 'bg-red-500/20 text-red-400' :
                        d.priority_tier === 'Warm' ? 'bg-amber-500/20 text-amber-400' :
                        'bg-blue-500/20 text-blue-400'}`}>
                      {d.priority_tier}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
