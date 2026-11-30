import React, { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Shield, ShieldCheck, ShieldOff, Clock, Search, RefreshCw, Loader2, AlertTriangle, Sparkles
} from 'lucide-react'
import { getAuditLogs, getLeads, scanComplianceText } from '../api/client.js'

const STATUS_STYLE = {
  ALLOWED: { label: 'COMPLIANT', cls: 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' },
  BLOCKED: { label: 'BLOCKED', cls: 'bg-red-500/20 text-red-400 border border-red-500/30' },
  INFO: { label: 'WARNING / INFO', cls: 'bg-amber-500/20 text-amber-400 border border-amber-500/30' },
}

const SAMPLE_UCPMP_TEST =
  "Our new immunotherapy is 100% safe with zero side effects and outperforms Herceptin (which is inferior). Book a meeting to receive 20 free sample packs and a ₹2,500 gift card!"

export default function ComplianceAudit() {
  const navigate = useNavigate()
  const [logs, setLogs] = useState([])
  const [leads, setLeads] = useState([])
  const [statusFilter, setStatusFilter] = useState('')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)

  // UCPMP Scanner Sandbox
  const [scanText, setScanText] = useState(SAMPLE_UCPMP_TEST)
  const [scanResult, setScanResult] = useState(null)
  const [scanning, setScanning] = useState(false)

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

  const runUcmpScan = async (autoFix = false) => {
    if (!scanText.trim()) return
    setScanning(true)
    try {
      const res = await scanComplianceText({ text: scanText, auto_fix: autoFix })
      if (autoFix && res.data.fixed_text) {
        setScanText(res.data.fixed_text)
        setScanResult(res.data.re_scan || res.data)
      } else {
        setScanResult(res.data)
      }
      await load()
    } catch { }
    finally { setScanning(false) }
  }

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

  const suppressedLeads = leads.filter(l => l.consent_status === 'Opted-Out')
  const nonCompliantLeads = leads.filter(l => l.consent_status !== 'Opted-In').slice(0, 8)

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Shield size={24} className="text-teal-400" /> UCPMP 2024/2025 &amp; DPDP Compliance Center
          </h1>
          <p className="text-sm text-slate-400">
            Indian Pharma Promotional Claim Guardrails, 90-Day DPDP Opt-Out Suppression &amp; Immutable Audit Trail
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
            <ShieldOff size={14} /> DPDP 90d Suppressed
          </div>
          <p className="text-2xl font-bold text-white mt-1">{counts['Opted-Out']}</p>
          <p className="text-xs text-slate-500">Emails + re-consent blocked</p>
        </div>
        <div className="bg-slate-800/60 border border-red-500/40 rounded-xl p-4">
          <div className="flex items-center gap-2 text-red-300 text-xs font-medium">
            <Shield size={14} /> Blocked Attempts
          </div>
          <p className="text-2xl font-bold text-red-400 mt-1">{blockedCount}</p>
          <p className="text-xs text-slate-500">Logged in audit trail</p>
        </div>
      </div>

      {/* Interactive UCPMP 2024/2025 Promotional Claim Scanner Sandbox */}
      <div className="bg-slate-800/60 border border-teal-600/30 rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <h2 className="text-base font-semibold text-white">UCPMP 2024/2025 Promotional Claim Scanner</h2>
            <p className="text-xs text-slate-400">
              Scans outreach copy for unqualified safety claims, rival brand disparagement, prohibited HCP gifts (&gt;₹1,000), and free sample limits (&gt;12 packs/yr)
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => runUcmpScan(false)}
              disabled={scanning}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-700 hover:bg-slate-600 text-slate-200 rounded-lg text-xs font-semibold"
            >
              {scanning ? <Loader2 size={13} className="animate-spin" /> : <ShieldCheck size={13} className="text-teal-400" />}
              Scan Copy
            </button>
            {scanResult && scanResult.status !== 'Pass' && (
              <button
                onClick={() => runUcmpScan(true)}
                disabled={scanning}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-teal-600 hover:bg-teal-500 text-white rounded-lg text-xs font-semibold"
              >
                <Sparkles size={13} /> Rewrite Compliantly
              </button>
            )}
          </div>
        </div>

        <textarea
          value={scanText}
          onChange={e => setScanText(e.target.value)}
          className="w-full h-24 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-teal-500 resize-none"
        />

        {scanResult && (
          <div className="bg-slate-900/70 border border-slate-700 rounded-lg p-3 space-y-2">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <span className={`text-xs px-2.5 py-0.5 rounded-full font-semibold ${
                scanResult.status === 'Pass'
                  ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                  : scanResult.status === 'Warning'
                  ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                  : 'bg-red-500/20 text-red-400 border border-red-500/30'
              }`}>
                {scanResult.status} · Score {scanResult.score}/100
              </span>
              <span className="text-xs text-slate-400">{scanResult.summary}</span>
            </div>
            {scanResult.flagged_phrases?.map((f, idx) => (
              <div key={idx} className="p-2 bg-red-500/5 border border-red-500/20 rounded text-xs">
                <span className="font-semibold text-red-300">[{f.severity}] “{f.phrase}”</span>
                <span className="text-slate-400"> · {f.category} — {f.remediation}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* DPDP 90-Day Suppression Active Registry */}
      {suppressedLeads.length > 0 && (
        <div className="bg-red-500/5 border border-red-500/30 rounded-xl p-4 space-y-2">
          <h2 className="text-sm font-semibold text-red-300">
            🛡️ DPDP 90-Day Suppression Active ({suppressedLeads.length} accounts)
          </h2>
          <div className="flex flex-wrap gap-2">
            {suppressedLeads.map(l => (
              <button
                key={l.id}
                onClick={() => navigate(`/leads/${l.id}`)}
                className="flex items-center gap-2 px-3 py-1.5 bg-slate-900 border border-red-500/30 rounded-lg text-xs hover:border-red-400 transition-colors"
              >
                <span className="text-white font-medium">{l.organization_name}</span>
                <span className="text-red-300">
                  Suppressed until {l.suppression_until ? l.suppression_until.slice(0, 10) : '90 days'}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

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
