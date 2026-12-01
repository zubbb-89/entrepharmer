import React, { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Search, LayoutList, Columns, Loader2, ChevronRight, UserCheck, CheckCircle2, AlertTriangle
} from 'lucide-react'
import { getLeads, autoAssignPriorityLeads } from '../api/client.js'
import { useRBAC } from '../App.jsx'
import { EmptyStateIllustration, StatusDot } from '../components/EditorialUI.jsx'

const STAGES = ['New', 'Qualified', 'Assigned', 'Proposal', 'Negotiation', 'Closed Won', 'Closed Lost']

const TIER_TONE = {
  Hot: 'brick',
  Warm: 'amber',
  Cold: 'neutral',
}

const CONSENT_TONE = {
  'Opted-In': 'sage',
  'Opted-Out': 'brick',
  'Pending': 'amber',
  'Transactional-Only': 'neutral',
}

function LeadCard({ lead, onClick }) {
  const stalled = lead.days_in_stage >= 10 && !['Closed Won', 'Closed Lost'].includes(lead.stage)
  return (
    <div
      onClick={onClick}
      className={`hover-lift bg-surface border rounded-sm p-3.5 cursor-pointer ${
        stalled ? 'border-clay/50' : 'border-hairline hover:border-strong'
      }`}
    >
      <div className="flex items-start justify-between gap-2 mb-1.5">
        <p className="font-display text-sm text-ink-primary leading-snug line-clamp-2">
          {lead.organization_name}
        </p>
      </div>
      <p className="text-xs text-ink-secondary truncate">
        {lead.contact_name} · {lead.territory}
      </p>
      <div className="flex items-center justify-between gap-2 mt-3 pt-2.5 border-t border-hairline text-xs tabular-nums-data">
        <StatusDot tone={TIER_TONE[lead.priority_tier] || 'neutral'} label={`${lead.priority_tier} · ${Math.round(lead.conversion_score)}`} />
        <span className="font-medium text-pine">₹{lead.estimated_value_lakhs}L</span>
      </div>
      <div className="flex items-center justify-between mt-2 text-[11px] text-ink-muted">
        <span className={lead.assigned_rep_status === 'On Leave' || !lead.assigned_rep_name ? 'text-status-brick font-medium' : ''}>
          {lead.assigned_rep_name ? `${lead.assigned_rep_name}${lead.assigned_rep_status === 'On Leave' ? ' (On Leave)' : ''}` : 'Unassigned'}
        </span>
        {stalled && <span className="text-clay font-medium">Stalled {lead.days_in_stage}d</span>}
        {!stalled && lead.consent_status === 'Opted-Out' && <span className="text-status-brick">DPDP 90d</span>}
      </div>
    </div>
  )
}

export default function Pipeline() {
  const { role, repId } = useRBAC()
  const navigate = useNavigate()
  const [leads, setLeads] = useState([])
  const [loading, setLoading] = useState(true)
  const [view, setView] = useState('table')
  const [search, setSearch] = useState('')
  const [filterTier, setFilterTier] = useState('')
  const [filterStage, setFilterStage] = useState('')
  const [filterConsent, setFilterConsent] = useState('')
  const [stalledOnly, setStalledOnly] = useState(false)
  const [autoAssigning, setAutoAssigning] = useState(false)
  const [dispatchNotice, setDispatchNotice] = useState(null)

  const load = async () => {
    setLoading(true)
    try {
      const params = {
        ...(role === 'Sales Representative' && repId ? { rep_id: repId } : {}),
        ...(filterStage ? { stage: filterStage } : {}),
        ...(filterTier ? { priority_tier: filterTier } : {}),
        ...(filterConsent ? { consent_status: filterConsent } : {}),
        ...(stalledOnly ? { stalled_only: true } : {}),
        ...(search ? { search } : {}),
      }
      const res = await getLeads(params)
      setLeads(res.data || [])
    } catch (e) { console.error(e) }
    finally { setLoading(false) }
  }

  useEffect(() => { load() }, [role, repId, filterStage, filterTier, filterConsent, stalledOnly])

  const handleAutoAssignHot = async () => {
    setAutoAssigning(true)
    setDispatchNotice(null)
    try {
      const res = await autoAssignPriorityLeads({ priority_tiers: ['Hot'], dry_run: false })
      await load()
      if (res.data.assigned_count === 0) {
        setDispatchNotice({
          success: 'All open high-priority (Hot) leads are already assigned to active representatives.',
        })
      } else {
        const names = res.data.assignments.map(a => `${a.organization_name} -> ${a.to_rep_name}`).join('; ')
        setDispatchNotice({
          success: `Assigned ${res.data.assigned_count} high-priority lead(s) to suitable active reps: ${names}`,
        })
      }
    } catch (e) {
      setDispatchNotice({ error: e.message })
    } finally {
      setAutoAssigning(false)
    }
  }

  const byStage = (stage) => leads.filter(l => l.stage === stage)
  const totalValue = leads.reduce((s, l) => s + (l.estimated_value_lakhs || 0), 0)
  const stalledCount = leads.filter(l => l.days_in_stage >= 10 && !['Closed Won', 'Closed Lost'].includes(l.stage)).length
  const unassignedHotCount = leads.filter(
    l => !l.assigned_rep_id && l.priority_tier === 'Hot' && !['Closed Won', 'Closed Lost'].includes(l.stage)
  ).length

  return (
    <div className="space-y-6">
      {/* Header */}
      <header className="fade-up flex items-end justify-between flex-wrap gap-4 pb-5 border-b border-hairline">
        <div>
          <p className="text-xs uppercase tracking-wider text-ink-muted mb-1">Active Commercial Book</p>
          <h1 className="font-display text-3xl text-ink-primary">Opportunity Pipeline</h1>
          <p className="text-sm text-ink-secondary mt-1 tabular-nums-data">
            {leads.length} opportunities · ₹{totalValue.toFixed(1)}L total value · {stalledCount} stalled 10+ days
          </p>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          {role === 'Sales Manager' && (
            <button
              onClick={handleAutoAssignHot}
              disabled={autoAssigning}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-pine hover:bg-pine-hover text-pine-fg rounded-sm text-xs font-medium transition-colors disabled:opacity-50"
            >
              {autoAssigning ? <Loader2 size={13} className="animate-spin" /> : <UserCheck size={13} />}
              Auto-Assign Hot Leads{unassignedHotCount > 0 ? ` (${unassignedHotCount})` : ''}
            </button>
          )}
          <div className="flex items-center gap-1 border border-hairline bg-surface rounded-sm p-1">
            <button
              onClick={() => setView('table')}
              aria-label="Table view"
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xs text-xs font-medium transition-colors ${
                view === 'table' ? 'bg-pine text-pine-fg' : 'text-ink-secondary hover:text-ink-primary'
              }`}
            >
              <LayoutList size={14} /> Table
            </button>
            <button
              onClick={() => setView('kanban')}
              aria-label="Kanban view"
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xs text-xs font-medium transition-colors ${
                view === 'kanban' ? 'bg-pine text-pine-fg' : 'text-ink-secondary hover:text-ink-primary'
              }`}
            >
              <Columns size={14} /> Stages
            </button>
          </div>
        </div>
      </header>

      {dispatchNotice?.error && (
        <div className="flex items-center gap-2 p-3 bg-clay-soft border border-clay/30 rounded-sm text-status-brick text-xs">
          <AlertTriangle size={14} /> {dispatchNotice.error}
        </div>
      )}
      {dispatchNotice?.success && (
        <div className="flex items-center gap-2 p-3 bg-pine-soft border border-pine/30 rounded-sm text-pine text-xs">
          <CheckCircle2 size={14} /> {dispatchNotice.success}
        </div>
      )}

      {/* Filters */}
      <div className="fade-up stagger-1 flex flex-wrap gap-2.5 items-center">
        <div className="flex items-center gap-2 bg-surface border border-hairline focus-within:border-pine rounded-xs px-3 py-2 flex-1 min-w-[220px]">
          <Search size={14} className="text-ink-muted" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && load()}
            placeholder="Search organization, contact, therapeutic area… (Enter)"
            className="bg-transparent text-sm text-ink-primary placeholder-ink-muted flex-1 focus:outline-none"
          />
        </div>
        {[
          { label: 'All Priorities', setter: setFilterTier, current: filterTier, opts: ['Hot', 'Warm', 'Cold'] },
          { label: 'All Stages', setter: setFilterStage, current: filterStage, opts: STAGES },
          { label: 'All Consent', setter: setFilterConsent, current: filterConsent, opts: ['Opted-In', 'Pending', 'Opted-Out', 'Transactional-Only'] },
        ].map(({ label, setter, current, opts }) => (
          <select
            key={label}
            value={current}
            onChange={e => setter(e.target.value)}
            className="bg-surface border border-hairline rounded-xs px-3 py-2 text-xs text-ink-primary focus:outline-none focus:border-pine"
          >
            <option value="">{label}</option>
            {opts.map(o => <option key={o} value={o}>{o}</option>)}
          </select>
        ))}
        <label className="inline-flex items-center gap-2 text-xs text-ink-secondary px-2 py-1.5 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={stalledOnly}
            onChange={e => setStalledOnly(e.target.checked)}
            className="accent-clay"
          />
          <span>Stalled only (&ge; 10d)</span>
        </label>
      </div>

      {loading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="animate-spin text-pine" size={28} />
        </div>
      ) : leads.length === 0 ? (
        <div className="bg-surface border border-hairline rounded-md">
          <EmptyStateIllustration
            title="No matching opportunities"
            subtitle="Try clearing one of the stage, priority, or consent filters."
          />
        </div>
      ) : view === 'table' ? (
        <div className="fade-up stagger-2 bg-surface border border-hairline rounded-md overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b border-hairline text-xs text-ink-muted">
                  <th className="text-left font-medium py-3.5 px-5">Organization</th>
                  <th className="text-left font-medium py-3.5 px-4">Contact</th>
                  <th className="text-left font-medium py-3.5 px-4">Territory</th>
                  <th className="text-left font-medium py-3.5 px-4">Stage</th>
                  <th className="text-right font-medium py-3.5 px-4">Score</th>
                  <th className="text-right font-medium py-3.5 px-4">Value</th>
                  <th className="text-left font-medium py-3.5 px-4">Consent</th>
                  <th className="text-left font-medium py-3.5 px-4">Priority</th>
                  <th className="text-left font-medium py-3.5 px-4">Owner</th>
                  <th className="py-3.5 px-4" />
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline tabular-nums-data">
                {leads.map(l => {
                  const stalled = l.days_in_stage >= 10 && !['Closed Won', 'Closed Lost'].includes(l.stage)
                  return (
                    <tr
                      key={l.id}
                      onClick={() => navigate(`/leads/${l.id}`)}
                      className="group hover:bg-subtle/60 cursor-pointer transition-colors"
                    >
                      <td className="py-3.5 px-5">
                        <span className="font-medium text-ink-primary group-hover:underline">
                          {l.organization_name}
                        </span>
                        {stalled && (
                          <span className="block text-[11px] text-clay mt-0.5">
                            Stalled {l.days_in_stage}d in stage
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-ink-secondary">{l.contact_name}</td>
                      <td className="py-3.5 px-4 text-ink-secondary">{l.territory}</td>
                      <td className="py-3.5 px-4 text-ink-primary">{l.stage}</td>
                      <td className="py-3.5 px-4 text-right font-medium text-ink-primary">
                        {Math.round(l.conversion_score)}
                      </td>
                      <td className="py-3.5 px-4 text-right text-pine font-medium">
                        ₹{l.estimated_value_lakhs}L
                      </td>
                      <td className="py-3.5 px-4">
                        <StatusDot
                          tone={CONSENT_TONE[l.consent_status] || 'neutral'}
                          label={l.consent_status === 'Opted-Out' ? 'Opted-Out · 90d' : l.consent_status}
                        />
                      </td>
                      <td className="py-3.5 px-4">
                        <StatusDot tone={TIER_TONE[l.priority_tier] || 'neutral'} label={l.priority_tier} />
                      </td>
                      <td className={`py-3.5 px-4 text-xs ${l.assigned_rep_status === 'On Leave' || !l.assigned_rep_name ? 'text-status-brick font-medium' : 'text-ink-muted'}`}>
                        {l.assigned_rep_name ? `${l.assigned_rep_name}${l.assigned_rep_status === 'On Leave' ? ' (On Leave)' : ''}` : 'Unassigned'}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <ChevronRight size={14} className="text-ink-muted inline" />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="fade-up stagger-2 flex gap-4 overflow-x-auto pb-4 scroll-snap-row">
          {STAGES.map(stage => {
            const stageLeads = byStage(stage)
            const stageVal = stageLeads.reduce((s, l) => s + (l.estimated_value_lakhs || 0), 0)
            return (
              <div
                key={stage}
                className="flex-shrink-0 w-64 bg-subtle/40 border border-hairline rounded-md flex flex-col"
              >
                <div className="px-4 py-3 border-b border-hairline flex items-baseline justify-between">
                  <span className="font-display text-sm text-ink-primary">{stage}</span>
                  <span className="text-xs text-ink-muted tabular-nums-data">
                    {stageLeads.length} · ₹{stageVal.toFixed(0)}L
                  </span>
                </div>
                <div className="p-2.5 space-y-2.5 max-h-[calc(100vh-300px)] overflow-y-auto scrollbar-thin">
                  {stageLeads.map(l => (
                    <LeadCard key={l.id} lead={l} onClick={() => navigate(`/leads/${l.id}`)} />
                  ))}
                  {stageLeads.length === 0 && (
                    <p className="text-xs text-ink-muted py-6 text-center">No leads in {stage}</p>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
