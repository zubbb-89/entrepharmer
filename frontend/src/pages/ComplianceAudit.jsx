import React, { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Shield, ShieldCheck, ShieldOff, Clock, Search, RefreshCw, Loader2, AlertTriangle
} from 'lucide-react'
import { getAuditLogs, getLeads } from '../api/client.js'

const STATUS_STYLE = {
  ALLOWED: { label: 'COMPLIANT', cls: 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' },
  BLOCKED: { label: 'BLOCKED', cls: 'bg-red-500/20 text-red-400 border border-red-500/30' },
  INFO: { label: 'WARNING / INFO', cls: 'bg-amber-500/20 text-amber-400 border border-amber-500/30' },
}

export default function ComplianceAudit() {
  const navigate = useNavigate()
  const [logs, setLogs] = useState([])
  const [leads, setLeads] = useState([])
  const [statusFilter, setStatusFilter] = useState('')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)

  const load = async () => {
    setLoading(true)
    try {
      const [logRes, leadRes] = await Promise.all([
        getAuditLogs({ ...(statusFilter ? { status: statusFilter } : {}), limit: 200 }),
        getLeads(),
      ])
      setLogs(logRes.data || [])
      setLeads(leadRes.data || [])
    } catch (e) {
      console.error(e)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [statusFilter])

  const counts = {
    'Opted-In': leads.filter(l => l.consent_status === 'Opted-In').length,
    'Pending': leads.filter(l => l.consent_status === 'Pending').length,
    'Opted-Out': leads.filter(l => l.consent_status === 'Opted-Out').length,
    'Transactional-Only': leads.filter(l => l.consent_status === 'Transactional-Only').length,
  }
  const optInRate = leads.length ? Math.round((counts['Opted-In'] / leads.length) * 100) : 0
  const blockedCount = logs.filter(l => l.status === 'BLOCKED').length

  const filteredLogs = logs.filter(log => {
    if (!search.trim()) return true
    const q = search.toLowerCase()
    return (
      (log.action || '').toLowerCase().includes(q) ||
      (log.actor_role || '').toLowerCase().includes(q) ||
      (log.details || '').toLowerCase().includes(q)
    )
  })

  const nonCompliantLeads = leads.filter(l => l.consent_status !== 'Opted-In').slice(0, 8)

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Shield size={24} className="text-teal-400" /> Compliance Registry &amp; Immutable Audit Trail
          </h1>
          <p className="text-sm text-slate-400">
            DPDP/Commercial B2B outreach consent tracking &amp; automated promotional lock enforcement
          </p>
        </div>
        <button
          onClick={load}
          className="flex items-center gap-2 px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-slate-300 hover:border-teal-600 transition-colors"
        >
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      {/* Consent Registry KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        <div className="bg-slate-800/60 border border-emerald-500/30 rounded-xl p-4">
          <div className="flex items-center gap-2 text-emerald-400 text-xs font-medium">
            <ShieldCheck size={14} /> Opted-In
          </div>
          <p className="text-2xl font-bold text-white mt-1">{counts['Opted-In']}</p>
          <p className="text-xs text-slate-500">{optInRate}% of pipeline</p>
        </div>
        <div className="bg-slate-800/60 border border-slate-700/50 rounded-xl p-4">
          <div className="flex items-center gap-2 text-slate-400 text-xs font-medium">
            <Clock size={14} /> Pending
          </div>
          <p className="text-2xl font-bold text-white mt-1">{counts['Pending']}</p>
          <p className="text-xs text-slate-500">Promo email locked</p>
        </div>
        <div className="bg-slate-800/60 border border-amber-500/30 rounded-xl p-4">
          <div className="flex items-center gap-2 text-amber-400 text-xs font-medium">
            <AlertTriangle size={14} /> Transactional-Only
          </div>
          <p className="text-2xl font-bold text-white mt-1">{counts['Transactional-Only']}</p>
          <p className="text-xs text-slate-500">Promo email locked</p>
        </div>
        <div className="bg-slate-800/60 border border-red-500/30 rounded-xl p-4">
          <div className="flex items-center gap-2 text-red-400 text-xs font-medium">
            <ShieldOff size={14} /> Opted-Out
          </div>
          <p className="text-2xl font-bold text-white mt-1">{counts['Opted-Out']}</p>
          <p className="text-xs text-slate-500">Strictly suppressed</p>
        </div>
        <div className="bg-slate-800/60 border border-red-500/40 rounded-xl p-4">
          <div className="flex items-center gap-2 text-red-300 text-xs font-medium">
            <Shield size={14} /> Blocked Attempts
          </div>
          <p className="text-2xl font-bold text-red-400 mt-1">{blockedCount}</p>
          <p className="text-xs text-slate-500">Logged in audit trail</p>
        </div>
      </div>

      {/* Consent-Locked Leads Quick View */}
      {nonCompliantLeads.length > 0 && (
        <div className="bg-slate-800/60 border border-slate-700/50 rounded-xl p-4">
          <h2 className="text-sm font-semibold text-slate-300 mb-3">
            Promotional Outreach Locked Accounts (Click to manage consent)
          </h2>
          <div className="flex flex-wrap gap-2">
            {nonCompliantLeads.map(l => (
              <button
                key={l.id}
                onClick={() => navigate(`/leads/${l.id}`)}
                className="flex items-center gap-2 px-3 py-1.5 bg-slate-900/70 hover:bg-slate-700 border border-slate-700 rounded-lg text-xs transition-colors"
              >
                <span className="text-slate-200 font-medium">{l.organization_name}</span>
                <span className={`px-1.5 py-0.5 rounded text-[11px] ${
                  l.consent_status === 'Opted-Out' ? 'bg-red-500/20 text-red-400' : 'bg-amber-500/20 text-amber-400'
                }`}>
                  {l.consent_status}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Audit Logs Section */}
      <div className="bg-slate-800/60 border border-slate-700/50 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-white">Immutable Governance Audit Trail</h2>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5">
              <Search size={14} className="text-slate-400" />
              <input
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Filter action, role, details…"
                className="bg-transparent text-xs text-slate-200 placeholder-slate-500 focus:outline-none w-48"
              />
            </div>
            <select
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value)}
              className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-300 focus:outline-none focus:border-teal-500"
            >
              <option value="">All Events</option>
              <option value="ALLOWED">COMPLIANT (ALLOWED)</option>
              <option value="BLOCKED">BLOCKED</option>
              <option value="INFO">WARNING / INFO</option>
            </select>
          </div>
        </div>

        {loading ? (
          <div className="flex justify-center py-12">
            <Loader2 className="animate-spin text-teal-400" size={28} />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-slate-400 border-b border-slate-700">
                  <th className="text-left py-2.5 pr-4">Timestamp</th>
                  <th className="text-left py-2.5 pr-4">Actor Role</th>
                  <th className="text-left py-2.5 pr-4">Action</th>
                  <th className="text-left py-2.5 pr-4">Entity</th>
                  <th className="text-left py-2.5 pr-4">Status</th>
                  <th className="text-left py-2.5">Details</th>
                </tr>
              </thead>
              <tbody>
                {filteredLogs.map(log => {
                  const st = STATUS_STYLE[log.status] || { label: log.status, cls: 'bg-slate-700 text-slate-300' }
                  const isBlocked = log.status === 'BLOCKED' || log.action === 'PROMO_EMAIL_BLOCKED'
                  return (
                    <tr
                      key={log.id}
                      className={`border-b border-slate-800 ${isBlocked ? 'bg-red-500/10' : 'hover:bg-slate-700/20'}`}
                    >
                      <td className="py-2.5 pr-4 text-slate-400 whitespace-nowrap">
                        {new Date(log.timestamp).toLocaleString()}
                      </td>
                      <td className="py-2.5 pr-4 text-slate-300 font-medium whitespace-nowrap">{log.actor_role}</td>
                      <td className="py-2.5 pr-4 font-mono text-teal-300 whitespace-nowrap">{log.action}</td>
                      <td className="py-2.5 pr-4 text-slate-400 whitespace-nowrap">
                        {log.entity_type}{log.entity_id ? ` #${log.entity_id}` : ''}
                      </td>
                      <td className="py-2.5 pr-4 whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded-full font-semibold ${st.cls}`}>
                          {st.label}
                        </span>
                      </td>
                      <td className="py-2.5 text-slate-300">{log.details}</td>
                    </tr>
                  )
                })}
                {filteredLogs.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      No audit log entries match your filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
