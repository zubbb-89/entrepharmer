import React, { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { RefreshCw, Loader2, ChevronLeft, ChevronRight, ArrowUpRight } from 'lucide-react'
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell, LabelList, CartesianGrid
} from 'recharts'
import { getAnalytics, getMLMetrics, getLeads } from '../api/client.js'
import { useRBAC } from '../App.jsx'
import {
  HandUnderline, EmptyStateIllustration, StatusDot, useCountUp
} from '../components/EditorialUI.jsx'

function CountNumber({ value, prefix = '', suffix = '', decimals = 0 }) {
  const animated = useCountUp(value)
  const formatted = decimals > 0
    ? animated.toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
    : Math.round(animated).toLocaleString('en-IN')
  return <span className="tabular-nums-data">{prefix}{formatted}{suffix}</span>
}

export default function Dashboard() {
  const { role, repId } = useRBAC()
  const [analytics, setAnalytics] = useState(null)
  const [mlMetrics, setMlMetrics] = useState(null)
  const [hotLeads, setHotLeads] = useState([])
  const [loading, setLoading] = useState(true)
  const [checkingStalled, setCheckingStalled] = useState(false)
  const [stalledNotice, setStalledNotice] = useState(null)
  const navigate = useNavigate()

  const carouselRef = useRef(null)
  const dragState = useRef({ active: false, startX: 0, scrollLeft: 0, moved: false })

  const load = async () => {
    setLoading(true)
    try {
      const baseParams = role === 'Sales Representative' && repId ? { rep_id: repId } : {}
      const [aRes, mlRes, hotRes] = await Promise.all([
        getAnalytics(baseParams),
        getMLMetrics(),
        getLeads({ ...baseParams, priority_tier: 'Hot' }),
      ])
      setAnalytics(aRes.data)
      setMlMetrics(mlRes.data)
      setHotLeads((hotRes.data || []).filter(l => !['Closed Won', 'Closed Lost'].includes(l.stage)).slice(0, 10))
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
      setStalledNotice(res.data.length)
    } catch (e) {
      console.error(e)
    } finally {
      setCheckingStalled(false)
    }
  }

  const scrollHot = (dir) => {
    if (!carouselRef.current) return
    carouselRef.current.scrollBy({ left: dir * 320, behavior: 'smooth' })
  }

  const onDragStart = (e) => {
    if (!carouselRef.current) return
    dragState.current = {
      active: true,
      startX: e.pageX - carouselRef.current.offsetLeft,
      scrollLeft: carouselRef.current.scrollLeft,
      moved: false,
    }
  }
  const onDragMove = (e) => {
    if (!dragState.current.active || !carouselRef.current) return
    const x = e.pageX - carouselRef.current.offsetLeft
    if (Math.abs(x - dragState.current.startX) > 6) dragState.current.moved = true
    carouselRef.current.scrollLeft = dragState.current.scrollLeft - (x - dragState.current.startX)
  }
  const onDragEnd = () => {
    dragState.current.active = false
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="animate-spin text-pine" size={28} />
      </div>
    )
  }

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

  const tooltipStyle = {
    backgroundColor: 'var(--bg-surface)',
    border: '1px solid var(--border-hairline)',
    borderRadius: '6px',
    color: 'var(--text-primary)',
    fontSize: '12px',
    boxShadow: 'var(--shadow-soft)',
  }

  return (
    <div className="space-y-10">
      {/* Editorial Header */}
      <header className="fade-up flex items-end justify-between flex-wrap gap-4 pb-6 border-b border-hairline">
        <div>
          <p className="text-xs uppercase tracking-wider text-ink-muted mb-1">
            Commercial Intelligence · {role}
          </p>
          <h1 className="font-display text-3xl md:text-4xl font-normal text-ink-primary">
            Pipeline Overview
          </h1>
          <HandUnderline className="mt-1" />
          <p className="text-sm text-ink-secondary mt-2">
            A calm read on open B2B hospital, lab &amp; distributor demand across territories.
          </p>
        </div>
        <button
          onClick={load}
          className="inline-flex items-center gap-2 px-3.5 py-2 bg-surface border border-hairline hover:border-strong rounded-sm text-xs font-medium text-ink-primary transition-colors"
        >
          <RefreshCw size={13} /> Refresh figures
        </button>
      </header>

      {/* Asymmetric Editorial KPI Strip */}
      <section className="fade-up stagger-1 grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Hero Value Sheet */}
        <div className="lg:col-span-5 bg-surface border border-hairline rounded-md p-6 flex flex-col justify-between">
          <div className="grid grid-cols-2 gap-6 divide-x divide-hairline">
            <div>
              <p className="text-xs text-ink-muted uppercase tracking-wider">Expected Pipeline</p>
              <p className="font-display text-3xl md:text-4xl text-ink-primary mt-2">
                <CountNumber value={kpis.pipeline_value_lakhs || 0} prefix="₹" suffix="L" />
              </p>
              <p className="text-xs text-ink-secondary mt-1.5">Total active &amp; closed book</p>
            </div>
            <div className="pl-6">
              <p className="text-xs text-ink-muted uppercase tracking-wider">Weighted Forecast</p>
              <p className="font-display text-3xl md:text-4xl text-pine mt-2">
                <CountNumber value={kpis.weighted_pipeline_lakhs || 0} prefix="₹" suffix="L" decimals={1} />
              </p>
              <p className="text-xs text-ink-secondary mt-1.5 tabular-nums-data">
                {kpis.conversion_rate || 0}% historical win rate
              </p>
            </div>
          </div>

          {mlMetrics && (
            <div className="mt-6 pt-4 border-t border-hairline flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-ink-secondary tabular-nums-data">
              <StatusDot tone="sage" label="Calibration Model Ready" />
              <span>Accuracy {(mlMetrics.accuracy * 100).toFixed(1)}%</span>
              <span>ROC-AUC {mlMetrics.roc_auc?.toFixed(3)}</span>
              <span>F1 {mlMetrics.f1?.toFixed(3)}</span>
              <span className="text-ink-muted">
                {mlMetrics.training_samples} train / {mlMetrics.test_samples} test
              </span>
            </div>
          )}
        </div>

        {/* Hairline-divided Secondary Metrics */}
        <div className="lg:col-span-7 bg-surface border border-hairline rounded-md grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-hairline">
          <div className="p-5 flex flex-col justify-between">
            <p className="text-xs text-ink-muted">Total Leads</p>
            <div>
              <p className="font-display text-3xl text-ink-primary mt-2">
                <CountNumber value={kpis.total_leads || 0} />
              </p>
              <p className="text-xs text-ink-secondary mt-1 tabular-nums-data">
                {kpis.hot_leads || 0} high priority
              </p>
            </div>
          </div>
          <div className="p-5 flex flex-col justify-between">
            <p className="text-xs text-ink-muted">Qualified Rate</p>
            <div>
              <p className="font-display text-3xl text-ink-primary mt-2">
                <CountNumber value={qualifiedRate} suffix="%" />
              </p>
              <p className="text-xs text-ink-secondary mt-1 tabular-nums-data">
                {qualifiedCount} active or won
              </p>
            </div>
          </div>
          <div className="p-5 flex flex-col justify-between">
            <p className="text-xs text-ink-muted">Avg Assignment</p>
            <div>
              <p className="font-display text-3xl text-ink-primary mt-2">&lt; 2.4s</p>
              <p className="text-xs text-ink-secondary mt-1">6-factor AI routing</p>
            </div>
          </div>
          <div className="p-5 flex flex-col justify-between">
            <p className="text-xs text-ink-muted">Stalled &ge; 10d</p>
            <div>
              <p className={`font-display text-3xl mt-2 ${(kpis.stalled_deals_count || 0) > 0 ? 'text-clay' : 'text-ink-primary'}`}>
                <CountNumber value={kpis.stalled_deals_count || 0} />
              </p>
              <p className="text-xs text-ink-secondary mt-1">
                {(kpis.stalled_deals_count || 0) > 0 ? 'Need follow-up' : 'All moving smoothly'}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Carousel #1: Hot leads to follow up today */}
      <section className="fade-up stagger-2 space-y-4">
        <div className="flex items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-xl text-ink-primary">Hot leads to follow up today</h2>
            <p className="text-xs text-ink-muted mt-0.5">
              Active accounts scoring 75+ sorted by conversion propensity.
            </p>
          </div>
          {hotLeads.length > 0 && (
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => scrollHot(-1)}
                aria-label="Previous hot leads"
                className="p-1.5 rounded-sm border border-hairline bg-surface text-ink-secondary hover:text-ink-primary hover:border-strong transition-colors"
              >
                <ChevronLeft size={16} />
              </button>
              <button
                onClick={() => scrollHot(1)}
                aria-label="Next hot leads"
                className="p-1.5 rounded-sm border border-hairline bg-surface text-ink-secondary hover:text-ink-primary hover:border-strong transition-colors"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          )}
        </div>

        {hotLeads.length === 0 ? (
          <div className="bg-surface border border-hairline rounded-md">
            <EmptyStateIllustration
              title="No urgent hot leads in this view"
              subtitle="Capture a new inquiry or adjust territory filters to review open demand."
            />
          </div>
        ) : (
          <div
            ref={carouselRef}
            tabIndex={0}
            aria-label="Hot leads carousel"
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') scrollHot(1)
              if (e.key === 'ArrowLeft') scrollHot(-1)
            }}
            onMouseDown={onDragStart}
            onMouseMove={onDragMove}
            onMouseUp={onDragEnd}
            onMouseLeave={onDragEnd}
            className="scroll-snap-row flex gap-4 overflow-x-auto pb-3 cursor-grab active:cursor-grabbing select-none"
          >
            {hotLeads.map((lead) => (
              <button
                key={lead.id}
                type="button"
                onClick={() => {
                  if (!dragState.current.moved) navigate(`/leads/${lead.id}`)
                }}
                className="scroll-snap-item hover-lift text-left flex-shrink-0 w-[278px] sm:w-[300px] bg-surface border border-hairline hover:border-strong rounded-md p-5 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <StatusDot tone="brick" label={`Score ${Math.round(lead.conversion_score)}`} />
                    <span className="text-xs font-medium text-pine tabular-nums-data">
                      ₹{lead.estimated_value_lakhs}L
                    </span>
                  </div>
                  <p className="font-display text-base text-ink-primary leading-snug line-clamp-2">
                    {lead.organization_name}
                  </p>
                  <p className="text-xs text-ink-secondary mt-1 truncate">
                    {lead.contact_name} · {lead.contact_role}
                  </p>
                  <p className={`text-[11px] mt-1.5 truncate ${
                    !lead.assigned_rep_name || lead.assigned_rep_status === 'On Leave'
                      ? 'text-status-brick font-medium'
                      : 'text-ink-muted'
                  }`}>
                    Owner: {lead.assigned_rep_name ? `${lead.assigned_rep_name}${lead.assigned_rep_status === 'On Leave' ? ' (On Leave)' : ''}` : 'Unassigned'}
                  </p>
                </div>

                <div className="pt-3 border-t border-hairline flex items-center justify-between text-xs text-ink-muted">
                  <span>{lead.territory} · {lead.therapeutic_area}</span>
                  <span className="inline-flex items-center gap-0.5 text-pine font-medium">
                    Open <ArrowUpRight size={12} />
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Editorial Visualizations (Asymmetric, 1–2 hues + clay alert, direct labels, no legends) */}
      <section className="fade-up stagger-3 grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Funnel (7 cols) */}
        <div className="lg:col-span-7 border-t border-hairline pt-5">
          <div className="flex items-baseline justify-between mb-4">
            <h2 className="font-display text-lg text-ink-primary">Lead funnel by stage</h2>
            <span className="text-xs text-ink-muted">Count across pipeline stages</span>
          </div>
          <div className="bg-surface border border-hairline rounded-md p-5">
            <ResponsiveContainer width="100%" height={235}>
              <BarChart data={funnel} margin={{ top: 20, right: 8, left: -16, bottom: 4 }}>
                <CartesianGrid stroke="var(--chart-grid)" vertical={false} strokeDasharray="2 4" />
                <XAxis
                  dataKey="stage"
                  axisLine={{ stroke: 'var(--border-hairline)' }}
                  tickLine={false}
                  tick={{ fontSize: 11, fill: 'var(--text-secondary)' }}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
                />
                <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'var(--bg-subtle)', opacity: 0.5 }} />
                <Bar dataKey="count" radius={[4, 4, 0, 0]} maxBarSize={44}>
                  <LabelList dataKey="count" position="top" style={{ fill: 'var(--text-secondary)', fontSize: 11, fontWeight: 500 }} />
                  {funnel.map((entry, i) => (
                    <Cell
                      key={i}
                      fill={entry.stage === 'Closed Lost' ? 'var(--chart-alert)' : 'var(--chart-primary)'}
                      fillOpacity={entry.stage === 'Closed Won' ? 1 : 0.85}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Territory Value (5 cols) */}
        <div className="lg:col-span-5 border-t border-hairline pt-5">
          <div className="flex items-baseline justify-between mb-4">
            <h2 className="font-display text-lg text-ink-primary">Territory demand</h2>
            <span className="text-xs text-ink-muted">₹ Lakhs by hub</span>
          </div>
          <div className="bg-surface border border-hairline rounded-md p-5">
            <ResponsiveContainer width="100%" height={235}>
              <BarChart data={territories.slice(0, 7)} layout="vertical" margin={{ top: 4, right: 38, left: 6, bottom: 4 }}>
                <XAxis type="number" hide />
                <YAxis
                  type="category"
                  dataKey="territory"
                  width={78}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 11, fill: 'var(--text-secondary)' }}
                />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(v) => [`₹${v}L`, 'Pipeline']}
                  cursor={{ fill: 'var(--bg-subtle)', opacity: 0.5 }}
                />
                <Bar dataKey="value_lakhs" fill="var(--chart-secondary)" radius={[0, 4, 4, 0]} barSize={16}>
                  <LabelList
                    dataKey="value_lakhs"
                    position="right"
                    formatter={(v) => `₹${v}L`}
                    style={{ fill: 'var(--text-secondary)', fontSize: 11 }}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      <section className="fade-up stagger-4 grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Rep Workload vs Capacity (5 cols) */}
        <div className="lg:col-span-5 border-t border-hairline pt-5">
          <div className="flex items-baseline justify-between mb-4">
            <h2 className="font-display text-lg text-ink-primary">Rep workload vs capacity</h2>
            <span className="text-xs text-ink-muted">Active / max load</span>
          </div>
          <div className="bg-surface border border-hairline rounded-md p-5 space-y-3.5 max-h-[268px] overflow-y-auto scrollbar-thin">
            {repWorkload.map(r => {
              const pct = r.utilization_pct
              const isLeave = r.availability_status === 'On Leave'
              const overloaded = pct >= 85 || isLeave
              return (
                <div key={r.id}>
                  <div className="flex justify-between text-xs mb-1.5 gap-2">
                    <span className="text-ink-primary font-medium truncate">
                      {r.name}
                      {isLeave && <span className="ml-1.5 text-[11px] text-status-brick font-medium">· On Leave</span>}
                    </span>
                    <span className={`tabular-nums-data flex-shrink-0 ${overloaded ? 'text-clay font-medium' : 'text-ink-muted'}`}>
                      {r.active_leads}/{r.max_capacity} · {pct}%
                    </span>
                  </div>
                  <div className="h-1.5 bg-subtle rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full bar-grow ${overloaded ? 'bg-clay' : 'bg-pine'}`}
                      style={{ width: `${Math.min(100, pct)}%` }}
                    />
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        {/* Source Effectiveness (7 cols) */}
        <div className="lg:col-span-7 border-t border-hairline pt-5">
          <div className="flex items-baseline justify-between mb-4">
            <h2 className="font-display text-lg text-ink-primary">Channel quality</h2>
            <span className="text-xs text-ink-muted">Average AI conversion score by source</span>
          </div>
          <div className="bg-surface border border-hairline rounded-md p-5">
            <ResponsiveContainer width="100%" height={235}>
              <BarChart data={sources} margin={{ top: 20, right: 8, left: -16, bottom: 4 }}>
                <CartesianGrid stroke="var(--chart-grid)" vertical={false} strokeDasharray="2 4" />
                <XAxis
                  dataKey="source_channel"
                  axisLine={{ stroke: 'var(--border-hairline)' }}
                  tickLine={false}
                  tick={{ fontSize: 11, fill: 'var(--text-secondary)' }}
                />
                <YAxis
                  domain={[0, 100]}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
                />
                <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'var(--bg-subtle)', opacity: 0.5 }} />
                <Bar dataKey="avg_score" name="Avg Score" fill="var(--chart-secondary)" radius={[4, 4, 0, 0]} maxBarSize={44}>
                  <LabelList dataKey="avg_score" position="top" style={{ fill: 'var(--text-secondary)', fontSize: 11, fontWeight: 500 }} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      {/* Stalled Deals Check (Conversational Empty State or Calm Clay Table) */}
      <section className="fade-up stagger-5 border-t border-hairline pt-6 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h2 className="font-display text-xl text-ink-primary">
              {stalled.length > 0
                ? `${stalled.length} opportunities waiting 10+ days`
                : 'Nothing stalled this week.'}
            </h2>
            <p className="text-xs text-ink-muted mt-0.5">
              Active non-closed deals exceeding the 10-day stage benchmark.
            </p>
          </div>
          <button
            onClick={handleStalledCheck}
            disabled={checkingStalled}
            className="inline-flex items-center gap-2 px-3.5 py-2 bg-surface border border-strong hover:border-pine text-ink-primary rounded-sm text-xs font-medium transition-colors disabled:opacity-50"
          >
            {checkingStalled && <Loader2 size={12} className="animate-spin text-pine" />}
            Run Stalled Opportunity Check
          </button>
        </div>

        {stalledNotice !== null && (
          <p className="text-xs text-pine font-medium">
            Checked live pipeline: {stalledNotice === 0 ? 'Nothing stalled right now.' : `Found ${stalledNotice} active stalled deals requiring follow-up.`}
          </p>
        )}

        {stalled.length === 0 ? (
          <div className="bg-surface border border-hairline rounded-md">
            <EmptyStateIllustration
              title="Nothing stalled this week."
              subtitle="Every active opportunity has progressed within the last 10 days."
            />
          </div>
        ) : (
          <div className="bg-surface border border-hairline rounded-md overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-hairline text-xs text-ink-muted">
                    <th className="text-left font-medium py-3 px-5">Organization</th>
                    <th className="text-left font-medium py-3 px-4">Territory</th>
                    <th className="text-left font-medium py-3 px-4">Stage</th>
                    <th className="text-right font-medium py-3 px-4">Days in stage</th>
                    <th className="text-right font-medium py-3 px-4">Value</th>
                    <th className="text-left font-medium py-3 px-5">Priority</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline tabular-nums-data">
                  {stalled.slice(0, 10).map(d => {
                    const tone = d.priority_tier === 'Hot' ? 'brick' : d.priority_tier === 'Warm' ? 'amber' : 'neutral'
                    return (
                      <tr
                        key={d.id}
                        onClick={() => navigate(`/leads/${d.id}`)}
                        className="hover:bg-subtle/60 cursor-pointer transition-colors"
                      >
                        <td className="py-3 px-5 font-medium text-ink-primary">{d.organization_name}</td>
                        <td className="py-3 px-4 text-ink-secondary">{d.territory}</td>
                        <td className="py-3 px-4 text-ink-secondary">{d.stage}</td>
                        <td className="py-3 px-4 text-right text-clay font-medium">{d.days_in_stage}d</td>
                        <td className="py-3 px-4 text-right text-ink-primary">₹{d.estimated_value_lakhs}L</td>
                        <td className="py-3 px-5"><StatusDot tone={tone} label={d.priority_tier} /></td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  )
}
