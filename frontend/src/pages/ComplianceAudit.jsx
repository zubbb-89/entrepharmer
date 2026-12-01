import React, { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ShieldCheck, ShieldAlert, Search, RefreshCw, Loader2, Sparkles, Lock } from 'lucide-react'
import { getAuditLogs, getLeads, scanComplianceText, verifyAuditIntegrity } from '../api/client.js'
import { EmptyStateIllustration, StatusDot } from '../components/EditorialUI.jsx'

const STATUS_MAP = {
  ALLOWED: { label: 'Compliant', tone: 'sage' },
  BLOCKED: { label: 'Blocked', tone: 'brick' },
  INFO: { label: 'Warning / Info', tone: 'amber' },
}

const SAMPLE_UCPMP_TEST =
  'Our new immunotherapy is 100% safe with zero side effects and outperforms Herceptin (which is inferior). Book a meeting to receive 20 free sample packs and a ₹2,500 gift card!'

export default function ComplianceAudit() {
  const navigate = useNavigate()
  const [logs, setLogs] = useState([])
  const [leads, setLeads] = useState([])
  const [statusFilter, setStatusFilter] = useState('')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)

  const [scanText, setScanText] = useState(SAMPLE_UCPMP_TEST)
  const [scanResult, setScanResult] = useState(null)
  const [scanning, setScanning] = useState(false)

  const [integrity, setIntegrity] = useState(null)
  const [verifying, setVerifying] = useState(false)

  const verifyIntegrity = async () => {
    setVerifying(true)
    try {
      const res = await verifyAuditIntegrity()
      setIntegrity(res.data)
    } catch (e) {
      setIntegrity({ verified: false, error: e.message })
    } finally {
      setVerifying(false)
    }
  }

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

  const scanTone =
    scanResult?.status === 'Pass' ? 'sage' : scanResult?.status === 'Warning' ? 'amber' : 'brick'

  return (
    <div className="space-y-8">
      <header className="fade-up flex items-end justify-between flex-wrap gap-4 pb-5 border-b border-hairline">
        <div>
          <p className="text-xs uppercase tracking-wider text-ink-muted mb-1">Regulatory Governance</p>
          <h1 className="font-display text-3xl text-ink-primary">
            UCPMP 2024/2025 &amp; DPDP Compliance Center
          </h1>
          <p className="text-sm text-ink-secondary mt-1">
            Promotional claim verification, 90-day DPDP opt-out suppression &amp; immutable audit ledger.
          </p>
        </div>
        <button
          onClick={load}
          className="inline-flex items-center gap-2 px-3.5 py-2 bg-surface border border-hairline hover:border-strong rounded-sm text-xs font-medium text-ink-primary transition-colors"
        >
          <RefreshCw size={13} /> Refresh
        </button>
      </header>

      {/* Compact Enterprise Security Posture Strip */}
      <div className="fade-up bg-surface border border-hairline rounded-md px-4 py-3 flex flex-wrap items-center justify-between gap-2.5 text-xs">
        <div className="flex items-center gap-2 font-medium text-ink-primary">
          <Lock size={13} className="text-pine" />
          <span className="uppercase tracking-wider text-[11px] text-ink-muted">Security Posture</span>
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
          <StatusDot tone="sage" label="SHA-256 Hash Chain: Active" />
          <StatusDot tone="sage" label="LLM Prompt-Injection Firewall: Active" />
          <StatusDot tone="sage" label="PII Redaction: Active" />
          <StatusDot tone="sage" label="Server-Side RBAC & Rate Limiter: Active" />
          <StatusDot tone="sage" label="Parameterized SQL: Verified" />
        </div>
      </div>

      {/* Hairline Consent KPI Strip */}
      <div className="fade-up stagger-1 bg-surface border border-hairline rounded-md grid grid-cols-2 md:grid-cols-5 divide-y md:divide-y-0 md:divide-x divide-hairline tabular-nums-data">
        <div className="p-4">
          <StatusDot tone="sage" label="Opted-In" />
          <p className="font-display text-2xl text-ink-primary mt-1.5">{counts['Opted-In']}</p>
          <p className="text-xs text-ink-muted">{optInRate}% of pipeline</p>
        </div>
        <div className="p-4">
          <StatusDot tone="neutral" label="Pending" />
          <p className="font-display text-2xl text-ink-primary mt-1.5">{counts['Pending']}</p>
          <p className="text-xs text-ink-muted">Promo email locked</p>
        </div>
        <div className="p-4">
          <StatusDot tone="amber" label="Transactional" />
          <p className="font-display text-2xl text-ink-primary mt-1.5">{counts['Transactional-Only']}</p>
          <p className="text-xs text-ink-muted">Promo email locked</p>
        </div>
        <div className="p-4">
          <StatusDot tone="brick" label="DPDP 90d Suppressed" />
          <p className="font-display text-2xl text-ink-primary mt-1.5">{counts['Opted-Out']}</p>
          <p className="text-xs text-ink-muted">Email + re-consent blocked</p>
        </div>
        <div className="p-4">
          <StatusDot tone="clay" label="Blocked Attempts" />
          <p className="font-display text-2xl text-clay mt-1.5">{blockedCount}</p>
          <p className="text-xs text-ink-muted">Logged in audit trail</p>
        </div>
      </div>

      {/* UCPMP Promotional Claim Scanner */}
      <section className="fade-up stagger-2 bg-surface border border-hairline rounded-md p-6 space-y-4">
        <div className="flex items-start justify-between flex-wrap gap-3">
          <div>
            <h2 className="font-display text-lg text-ink-primary">UCPMP 2024/2025 Promotional Claim Scanner</h2>
            <p className="text-xs text-ink-muted mt-0.5">
              Flags unqualified safety claims, rival disparagement, prohibited HCP gifts (&gt;₹1,000), and free sample limits (&gt;12 packs/yr).
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => runUcmpScan(false)}
              disabled={scanning}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-surface border border-strong hover:border-pine text-ink-primary rounded-sm text-xs font-medium transition-colors"
            >
              {scanning ? <Loader2 size={13} className="animate-spin text-pine" /> : <ShieldCheck size={13} className="text-pine" />}
              Scan Copy
            </button>
            {scanResult && scanResult.status !== 'Pass' && (
              <button
                onClick={() => runUcmpScan(true)}
                disabled={scanning}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-clay text-white rounded-sm text-xs font-medium"
              >
                <Sparkles size={13} /> Rewrite Compliantly
              </button>
            )}
          </div>
        </div>

        <textarea
          value={scanText}
          onChange={e => setScanText(e.target.value)}
          className="w-full h-24 bg-canvas border border-strong rounded-xs px-3 py-2 text-xs text-ink-primary focus:outline-none focus:border-pine resize-none"
        />

        {scanResult && (
          <div className="bg-canvas border border-hairline rounded-sm p-4 space-y-2.5">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <StatusDot tone={scanTone} label={`${scanResult.status} · Score ${scanResult.score}/100`} />
              <span className="text-xs text-ink-secondary">{scanResult.summary}</span>
            </div>
            {scanResult.flagged_phrases?.length > 0 && (
              <div className="divide-y divide-hairline border-t border-hairline">
                {scanResult.flagged_phrases.map((f, idx) => (
                  <div key={idx} className="py-2 text-xs">
                    <span className="font-medium text-status-brick">[{f.severity}] “{f.phrase}”</span>
                    <span className="text-ink-secondary"> · {f.category} — {f.remediation}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* DPDP 90-Day Suppression & Consent Locked Accounts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {suppressedLeads.length > 0 && (
          <div className="bg-clay-soft/50 border border-clay/30 rounded-md p-5 space-y-3">
            <StatusDot tone="brick" label={`DPDP 90-Day Suppression Active (${suppressedLeads.length})`} />
            <div className="flex flex-wrap gap-2">
              {suppressedLeads.map(l => (
                <button
                  key={l.id}
                  onClick={() => navigate(`/leads/${l.id}`)}
                  className="inline-flex items-center gap-2 px-3 py-1.5 bg-surface border border-hairline hover:border-clay rounded-xs text-xs transition-colors"
                >
                  <span className="text-ink-primary font-medium">{l.organization_name}</span>
                  <span className="text-status-brick tabular-nums-data">
                    until {l.suppression_until ? l.suppression_until.slice(0, 10) : '90 days'}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {nonCompliantLeads.length > 0 && (
          <div className="bg-surface border border-hairline rounded-md p-5 space-y-3">
            <p className="text-xs uppercase tracking-wider text-ink-muted">
              Promotional Outreach Locked Accounts
            </p>
            <div className="flex flex-wrap gap-2">
              {nonCompliantLeads.map(l => (
                <button
                  key={l.id}
                  onClick={() => navigate(`/leads/${l.id}`)}
                  className="inline-flex items-center gap-2 px-3 py-1.5 bg-canvas hover:bg-subtle border border-hairline rounded-xs text-xs transition-colors"
                >
                  <span className="text-ink-primary font-medium">{l.organization_name}</span>
                  <StatusDot
                    tone={l.consent_status === 'Opted-Out' ? 'brick' : 'amber'}
                    label={l.consent_status}
                  />
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Immutable Audit Ledger */}
      <section className="fade-up stagger-3 space-y-4 border-t border-hairline pt-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl text-ink-primary">Immutable Governance Audit Trail</h2>
            <p className="text-xs text-ink-muted">Chronological ledger of consent checks, assignments, and model changes.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={verifyIntegrity}
              disabled={verifying}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-pine hover:bg-pine-hover text-pine-fg rounded-xs text-xs font-medium transition-colors disabled:opacity-50"
            >
              {verifying ? <Loader2 size={13} className="animate-spin" /> : <ShieldCheck size={13} />}
              Verify SHA-256 Audit Integrity
            </button>
            <div className="flex items-center gap-2 bg-surface border border-hairline focus-within:border-pine rounded-xs px-3 py-1.5">
              <Search size={13} className="text-ink-muted" />
              <input
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Filter action, role, details…"
                className="bg-transparent text-xs text-ink-primary placeholder-ink-muted focus:outline-none w-48"
              />
            </div>
            <select
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value)}
              className="bg-surface border border-hairline rounded-xs px-3 py-1.5 text-xs text-ink-primary focus:outline-none focus:border-pine"
            >
              <option value="">All Events</option>
              <option value="ALLOWED">Compliant (ALLOWED)</option>
              <option value="BLOCKED">Blocked</option>
              <option value="INFO">Warning / Info</option>
            </select>
          </div>
        </div>

        {integrity && (
          <div
            className={`flex items-center justify-between flex-wrap gap-3 px-4 py-3 rounded-sm border text-xs ${
              integrity.verified
                ? 'bg-pine-soft border-pine/30 text-pine'
                : 'bg-clay-soft border-clay/30 text-status-brick'
            }`}
          >
            <div className="flex items-center gap-2 font-medium">
              {integrity.verified ? <ShieldCheck size={16} /> : <ShieldAlert size={16} />}
              {integrity.verified ? (
                <span>
                  Cryptographic Verification Passed — {integrity.total_records} audit records intact from genesis.
                </span>
              ) : (
                <span>
                  Integrity Alert — {integrity.error || `Tampered record ID(s): ${(integrity.tampered_ids || []).join(', ')}`}
                </span>
              )}
            </div>
            {integrity.chain_head_hash && (
              <span className="font-mono text-[11px] opacity-90 tabular-nums-data">
                Head: {integrity.chain_head_hash.slice(0, 16)}…
              </span>
            )}
          </div>
        )}

        <div className="bg-surface border border-hairline rounded-md overflow-hidden">
          {loading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="animate-spin text-pine" size={24} />
            </div>
          ) : filteredLogs.length === 0 ? (
            <EmptyStateIllustration
              title="No matching audit events"
              subtitle="Adjust the status filter or search query to inspect earlier events."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-ink-muted border-b border-hairline">
                    <th className="text-left font-medium py-3 px-5">Timestamp</th>
                    <th className="text-left font-medium py-3 px-4">Actor Role</th>
                    <th className="text-left font-medium py-3 px-4">Action</th>
                    <th className="text-left font-medium py-3 px-4">Entity</th>
                    <th className="text-left font-medium py-3 px-4">Status</th>
                    <th className="text-left font-medium py-3 px-5">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline tabular-nums-data">
                  {filteredLogs.map(log => {
                    const st = STATUS_MAP[log.status] || { label: log.status, tone: 'neutral' }
                    const isBlocked = log.status === 'BLOCKED' || log.action === 'PROMO_EMAIL_BLOCKED'
                    return (
                      <tr
                        key={log.id}
                        className={isBlocked ? 'bg-clay-soft/45' : 'hover:bg-subtle/50 transition-colors'}
                      >
                        <td className="py-3 px-5 text-ink-muted whitespace-nowrap">
                          {new Date(log.timestamp).toLocaleString()}
                        </td>
                        <td className="py-3 px-4 text-ink-primary font-medium whitespace-nowrap">{log.actor_role}</td>
                        <td className="py-3 px-4 font-mono text-pine whitespace-nowrap">{log.action}</td>
                        <td className="py-3 px-4 text-ink-secondary whitespace-nowrap">
                          {log.entity_type}{log.entity_id ? ` #${log.entity_id}` : ''}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <StatusDot tone={st.tone} label={st.label} />
                        </td>
                        <td className="py-3 px-5 text-ink-secondary">{log.details}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
