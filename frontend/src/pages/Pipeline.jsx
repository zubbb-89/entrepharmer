import React, { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search, Filter, LayoutList, Columns, AlertTriangle, Loader2, ChevronRight } from 'lucide-react'
import { getLeads } from '../api/client.js'
import { useRBAC } from '../App.jsx'

const STAGES = ['New', 'Qualified', 'Assigned', 'Proposal', 'Negotiation', 'Closed Won', 'Closed Lost']
const STAGE_COLORS = {
  New: 'border-slate-600', Qualified: 'border-blue-500', Assigned: 'border-teal-500', Proposal: 'border-purple-500',
  Negotiation: 'border-amber-500', 'Closed Won': 'border-green-500', 'Closed Lost': 'border-red-500/40',
}
const TIER_BADGE = {
  Hot: 'bg-red-500/20 text-red-400 border border-red-500/30',
  Warm: 'bg-amber-500/20 text-amber-400 border border-amber-500/30',
  Cold: 'bg-blue-500/20 text-blue-400 border border-blue-500/30',
}

function PriorityBadge({ tier }) {
  return <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${TIER_BADGE[tier] || ''}`}>{tier}</span>
}
function ConsentBadge({ status }) {
  const colors = {
    'Opted-In': 'bg-green-500/20 text-green-400',
    'Opted-Out': 'bg-red-500/20 text-red-400',
    'Pending': 'bg-slate-600/40 text-slate-400',
    'Transactional-Only': 'bg-amber-500/20 text-amber-400',
  }
  return <span className={`text-xs px-2 py-0.5 rounded-full ${colors[status] || ''}`}>{status}</span>
}

function LeadCard({ lead, onClick }) {
  const stalled = lead.days_in_stage >= 10 && !['Closed Won', 'Closed Lost'].includes(lead.stage)
  return (
    <div
      onClick={onClick}
      className={`bg-slate-800/80 border rounded-xl p-3 cursor-pointer hover:border-teal-600/50 transition-all ${stalled ? 'border-red-500/40' : 'border-slate-700/50'}`}
    >
      <div className="flex items-start justify-between gap-2 mb-2">
        <p className="text-sm font-semibold text-white leading-tight truncate">{lead.organization_name}</p>
        <PriorityBadge tier={lead.priority_tier} />
      </div>
      <p className="text-xs text-slate-400 truncate">{lead.contact_name} · {lead.contact_role}</p>
      <div className="flex items-center gap-2 mt-2 flex-wrap">
        <span className="text-xs text-teal-400">₹{lead.estimated_value_lakhs}L</span>
        <span className="text-xs text-slate-500">Score: {Math.round(lead.conversion_score)}</span>
        {stalled && <span className="text-xs bg-red-500/20 text-red-400 px-1.5 py-0.5 rounded-full border border-red-500/30">🚨 Stalled {lead.days_in_stage}d</span>}
        {lead.consent_status === 'Opted-Out' && (
          <span className="text-[11px] bg-red-500/20 text-red-300 px-1.5 py-0.5 rounded-full border border-red-500/30">
            🛡️ DPDP 90d Suppression
          </span>
        )}
      </div>
      {lead.assigned_rep_name && (
        <p className="text-xs text-slate-500 mt-1">👤 {lead.assigned_rep_name}</p>
      )}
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
      setLeads(res.data)
    } catch (e) { console.error(e) }
    finally { setLoading(false) }
  }

  useEffect(() => { load() }, [role, repId, filterStage, filterTier, filterConsent, stalledOnly])
  const handleSearch = () => load()

  const byStage = (stage) => leads.filter(l => l.stage === stage)
  const totalValue = leads.reduce((s, l) => s + (l.estimated_value_lakhs || 0), 0)
  const stalledCount = leads.filter(l => l.days_in_stage >= 10 && !['Closed Won', 'Closed Lost'].includes(l.stage)).length

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Pipeline</h1>
          <p className="text-sm text-slate-400">{leads.length} leads · ₹{totalValue.toFixed(1)}L · {stalledCount} stalled</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setView('table')} className={`p-2 rounded-lg transition-colors ${view === 'table' ? 'bg-teal-600 text-white' : 'bg-slate-800 text-slate-400 hover:text-white'}`}><LayoutList size={18} /></button>
          <button onClick={() => setView('kanban')} className={`p-2 rounded-lg transition-colors ${view === 'kanban' ? 'bg-teal-600 text-white' : 'bg-slate-800 text-slate-400 hover:text-white'}`}><Columns size={18} /></button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-2 items-center">
        <div className="flex items-center gap-2 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 flex-1 min-w-48">
          <Search size={14} className="text-slate-400" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && handleSearch()}
            placeholder="Search org, contact, therapeutic area…"
            className="bg-transparent text-sm text-slate-200 placeholder-slate-500 flex-1 focus:outline-none"
          />
        </div>
        {[
          { label: 'All Tiers', value: '', setter: setFilterTier, current: filterTier, opts: ['Hot', 'Warm', 'Cold'] },
          { label: 'All Stages', value: '', setter: setFilterStage, current: filterStage, opts: STAGES },
          { label: 'All Consent', value: '', setter: setFilterConsent, current: filterConsent, opts: ['Opted-In', 'Pending', 'Opted-Out', 'Transactional-Only'] },
        ].map(({ label, setter, current, opts }) => (
          <select key={label} value={current} onChange={e => setter(e.target.value)}
            className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-300 focus:outline-none focus:border-teal-500">
            <option value="">{label}</option>
            {opts.map(o => <option key={o} value={o}>{o}</option>)}
          </select>
        ))}
        <label className="flex items-center gap-2 text-sm text-slate-400 cursor-pointer">
          <input type="checkbox" checked={stalledOnly} onChange={e => setStalledOnly(e.target.checked)} className="accent-red-500" />
          <AlertTriangle size={14} className="text-red-400" /> Stalled Only
        </label>
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><Loader2 className="animate-spin text-teal-400" size={32} /></div>
      ) : view === 'table' ? (
        /* ── Table View ── */
        <div className="bg-slate-800/60 border border-slate-700/50 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-slate-700">
                <tr className="text-xs text-slate-400">
                  {['Organization', 'Contact', 'Territory', 'Stage', 'Score', 'Value (₹L)', 'Consent', 'Priority', 'Rep', ''].map(h => (
                    <th key={h} className="text-left py-3 px-4 font-medium">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {leads.map(l => {
                  const stalled = l.days_in_stage >= 10 && !['Closed Won', 'Closed Lost'].includes(l.stage)
                  return (
                    <tr
                      key={l.id}
                      onClick={() => navigate(`/leads/${l.id}`)}
                      className="border-b border-slate-800 hover:bg-slate-700/30 cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-4">
                        <div className="font-medium text-white">{l.organization_name}</div>
                        {stalled && <span className="text-xs text-red-400">🚨 {l.days_in_stage}d stalled</span>}
                      </td>
                      <td className="py-3 px-4 text-slate-400">{l.contact_name}</td>
                      <td className="py-3 px-4 text-slate-400">{l.territory}</td>
                      <td className="py-3 px-4 text-slate-300">{l.stage}</td>
                      <td className="py-3 px-4 font-semibold text-white">{Math.round(l.conversion_score)}</td>
                      <td className="py-3 px-4 text-teal-400">₹{l.estimated_value_lakhs}</td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <ConsentBadge status={l.consent_status} />
                          {l.consent_status === 'Opted-Out' && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-red-500/15 text-red-300 border border-red-500/30">
                              DPDP 90d
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4"><PriorityBadge tier={l.priority_tier} /></td>
                      <td className="py-3 px-4 text-xs text-slate-500">{l.assigned_rep_name || '—'}</td>
                      <td className="py-3 px-4"><ChevronRight size={14} className="text-slate-500" /></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* ── Kanban View ── */
        <div className="flex gap-4 overflow-x-auto pb-4">
          {STAGES.map(stage => {
            const stageLeads = byStage(stage)
            return (
              <div key={stage} className={`flex-shrink-0 w-64 bg-slate-800/60 border-t-2 ${STAGE_COLORS[stage]} rounded-xl overflow-hidden`}>
                <div className="p-3 border-b border-slate-700/50">
                  <span className="text-xs font-semibold text-slate-300">{stage}</span>
                  <span className="ml-2 text-xs bg-slate-700 text-slate-400 px-1.5 py-0.5 rounded-full">{stageLeads.length}</span>
                  <div className="text-xs text-slate-500 mt-0.5">₹{stageLeads.reduce((s, l) => s + l.estimated_value_lakhs, 0).toFixed(1)}L</div>
                </div>
                <div className="p-2 space-y-2 max-h-[calc(100vh-280px)] overflow-y-auto scrollbar-thin">
                  {stageLeads.map(l => (
                    <LeadCard key={l.id} lead={l} onClick={() => navigate(`/leads/${l.id}`)} />
                  ))}
                  {stageLeads.length === 0 && <p className="text-xs text-slate-600 p-2 text-center">No leads</p>}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
