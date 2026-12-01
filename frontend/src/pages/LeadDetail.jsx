import React, { useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import {
  ArrowLeft, Loader2, UserCheck, ShieldOff, ShieldCheck, AlertTriangle,
  Mail, RefreshCw, Sparkles, Printer, X
} from 'lucide-react'
import {
  getLead, updateLead, getRepRecommendations, assignRep,
  getCopilotSummary, getCopilotBrief, getCopilotNBA, getCopilotEmail,
  scanComplianceText, requestReconsent
} from '../api/client.js'
import ScoreExplanationChart from '../components/ScoreExplanationChart.jsx'
import { StatusDot } from '../components/EditorialUI.jsx'
import { useRBAC } from '../App.jsx'

const CONSENTS = ['Opted-In', 'Pending', 'Opted-Out', 'Transactional-Only']
const STAGES = ['New', 'Qualified', 'Assigned', 'Proposal', 'Negotiation', 'Closed Won', 'Closed Lost']

const SAMPLE_VIOLATION_COPY =
  'Dear Doctor, our oncology therapy is 100% safe with zero side effects and offers a guaranteed cure. Unlike Herceptin which is inferior, our product comes with 20 free sample packs and a ₹2,500 gift voucher for your clinic team!'

function DetailRow({ label, value }) {
  return (
    <div className="py-2.5 flex items-baseline justify-between gap-4 text-sm">
      <span className="text-xs text-ink-muted">{label}</span>
      <span className="text-ink-primary text-right font-medium">{value || '—'}</span>
    </div>
  )
}

function HighlightedText({ text, flagged }) {
  if (!text) return null
  if (!flagged || flagged.length === 0) {
    return <p className="text-xs text-ink-secondary whitespace-pre-line">{text}</p>
  }
  const sorted = [...flagged].sort((a, b) => a.start - b.start)
  const parts = []
  let cursor = 0
  sorted.forEach((f, idx) => {
    if (f.start < cursor) return
    if (f.start > cursor) parts.push(<span key={`t-${idx}`}>{text.slice(cursor, f.start)}</span>)
    const cls =
      f.severity === 'Violation'
        ? 'bg-clay-soft text-status-brick border-b border-clay px-1 rounded-xs'
        : 'bg-subtle text-status-amber border-b border-status-amber px-1 rounded-xs'
    parts.push(<mark key={`m-${idx}`} className={cls} title={f.category}>{text.slice(f.start, f.end)}</mark>)
    cursor = f.end
  })
  if (cursor < text.length) parts.push(<span key="tail">{text.slice(cursor)}</span>)
  return <p className="text-xs text-ink-primary whitespace-pre-line leading-relaxed">{parts}</p>
}

function CopilotSection({ leadId, type, label }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState(null)

  const fetchers = {
    summary: () => getCopilotSummary(leadId),
    brief: () => getCopilotBrief(leadId),
    nba: () => getCopilotNBA(leadId),
  }

  const run = async () => {
    setLoading(true)
    setErr(null)
    try {
      const r = await fetchers[type]()
      setData(r.data)
    } catch (e) {
      setErr(e.message)
    } finally {
      setLoading(false)
    }
  }

  const content = data ? data.summary || data.brief || data.next_best_action : null

  return (
    <div className="bg-surface border border-hairline rounded-md p-5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-display text-base text-ink-primary">{label}</h3>
        <button
          onClick={run}
          disabled={loading}
          className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-sm border border-hairline bg-canvas hover:border-pine text-pine font-medium transition-colors disabled:opacity-50"
        >
          {loading ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
          {loading ? 'Generating…' : 'Generate'}
        </button>
      </div>
      {err && <p className="text-xs text-status-brick">{err}</p>}
      {content && (
        <div className="text-sm text-ink-secondary whitespace-pre-line leading-relaxed pt-2 border-t border-hairline">
          {content}
          {data?.ai_provider && <span className="block text-[11px] text-ink-muted mt-2">Source: {data.ai_provider}</span>}
        </div>
      )}
      {!data && !loading && !err && (
        <p className="text-xs text-ink-muted">Click Generate to prepare {label.toLowerCase()}.</p>
      )}
    </div>
  )
}

function EmailSection({ lead }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [draftSubject, setDraftSubject] = useState('')
  const [draftBody, setDraftBody] = useState('')
  const [scanResult, setScanResult] = useState(null)
  const [scanning, setScanning] = useState(false)
  const [fixing, setFixing] = useState(false)

  const consent = lead?.consent_status
  const isLocked = consent !== 'Opted-In'

  const generate = async () => {
    setLoading(true)
    try {
      const r = await getCopilotEmail(lead.id, {
        purpose: 'Product Introduction & Discovery',
        tone: 'Professional & Consultative',
      })
      setData(r.data)
      if (!r.data.blocked) {
        setDraftSubject(r.data.subject || '')
        setDraftBody(r.data.body || '')
        setScanResult(r.data.ucpmp_scan || null)
      }
    } catch (e) {
      setData({ blocked: true, compliance_reason: e.message })
    } finally {
      setLoading(false)
    }
  }

  const runScan = async (autoFix = false) => {
    const textToScan = draftBody || lead?.inquiry_notes || ''
    if (!textToScan.trim()) return
    autoFix ? setFixing(true) : setScanning(true)
    try {
      const r = await scanComplianceText({ text: textToScan, lead_id: lead.id, auto_fix: autoFix })
      if (autoFix && r.data.fixed_text) {
        setDraftBody(r.data.fixed_text)
        setScanResult(r.data.re_scan || r.data)
      } else {
        setScanResult(r.data)
      }
    } catch { }
    finally {
      setScanning(false)
      setFixing(false)
    }
  }

  const loadViolationSample = () => {
    setDraftSubject(`Special Commercial Offer — ${lead.organization_name}`)
    setDraftBody(SAMPLE_VIOLATION_COPY)
    setScanResult(null)
  }

  const scanTone =
    scanResult?.status === 'Pass' ? 'sage' : scanResult?.status === 'Warning' ? 'amber' : 'brick'

  return (
    <div className="bg-surface border border-hairline rounded-md p-5 space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h3 className="font-display text-base text-ink-primary">
          Personalized Email Draft &amp; UCPMP 2024/2025 Scanner
        </h3>
        <div className="flex items-center gap-2">
          <button
            onClick={loadViolationSample}
            className="text-xs px-2.5 py-1.5 rounded-sm border border-hairline bg-canvas hover:border-strong text-ink-secondary transition-colors"
          >
            Test UCPMP Violation
          </button>
          <button
            onClick={generate}
            disabled={loading}
            className="inline-flex items-center gap-1.5 text-xs bg-pine hover:bg-pine-hover text-pine-fg rounded-sm px-3 py-1.5 font-medium transition-colors disabled:opacity-50"
          >
            {loading ? <Loader2 size={12} className="animate-spin" /> : <Mail size={12} />}
            {loading ? 'Generating…' : 'Draft Email'}
          </button>
        </div>
      </div>

      {isLocked && (
        <div className="flex items-start gap-2.5 p-3.5 bg-clay-soft border border-clay/35 rounded-sm text-xs text-status-brick">
          <ShieldOff size={15} className="flex-shrink-0 mt-0.5" />
          <p>
            <strong>Compliance Lock:</strong> Promotional email drafting is blocked because consent status is{' '}
            <strong>{consent}</strong>
            {consent === 'Opted-Out' && lead.suppression_until
              ? ` (DPDP 90-Day Suppression active until ${lead.suppression_until.slice(0, 10)})`
              : ''}
            . Only Opted-In leads may receive promotional outreach.
          </p>
        </div>
      )}

      {data?.blocked && (
        <div className="p-3 bg-clay-soft/60 border border-clay/30 rounded-sm text-xs text-status-brick">
          <strong>Blocked by Compliance Guardrail:</strong> {data.compliance_reason}
        </div>
      )}

      <div className="space-y-3 pt-2 border-t border-hairline">
        {draftSubject && (
          <input
            value={draftSubject}
            onChange={e => setDraftSubject(e.target.value)}
            placeholder="Email subject…"
            className="w-full bg-canvas border border-strong rounded-xs px-3 py-2 text-xs text-ink-primary focus:outline-none focus:border-pine"
          />
        )}
        <textarea
          value={draftBody}
          onChange={e => setDraftBody(e.target.value)}
          placeholder="Draft or paste outreach text to scan against Indian UCPMP 2024/2025 promotional rules…"
          className="w-full h-28 bg-canvas border border-strong rounded-xs px-3 py-2 text-xs text-ink-primary placeholder-ink-muted focus:outline-none focus:border-pine resize-none"
        />
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => runScan(false)}
            disabled={scanning || !draftBody.trim()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-surface border border-strong hover:border-pine text-ink-primary rounded-sm text-xs font-medium disabled:opacity-40 transition-colors"
          >
            {scanning ? <Loader2 size={12} className="animate-spin" /> : <ShieldCheck size={12} className="text-pine" />}
            Scan UCPMP 2024/2025
          </button>
          {scanResult && scanResult.status !== 'Pass' && (
            <button
              onClick={() => runScan(true)}
              disabled={fixing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-clay text-white rounded-sm text-xs font-medium disabled:opacity-40 transition-colors"
            >
              {fixing ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
              Rewrite Compliantly
            </button>
          )}
          {data && !data.blocked && <span className="ml-auto text-xs text-ink-muted">Source: {data.ai_provider}</span>}
        </div>
      </div>

      {scanResult && (
        <div className="bg-canvas border border-hairline rounded-sm p-4 space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <StatusDot
              tone={scanTone}
              label={`UCPMP ${scanResult.status} · Score ${scanResult.score}/100`}
            />
            <span className="text-xs text-ink-secondary">{scanResult.summary}</span>
          </div>

          {scanResult.flagged_phrases?.length > 0 && (
            <>
              <div className="p-3 bg-surface rounded-xs border border-hairline">
                <p className="text-[11px] text-ink-muted uppercase tracking-wider mb-1">Highlighted Copy</p>
                <HighlightedText text={draftBody} flagged={scanResult.flagged_phrases} />
              </div>
              <div className="divide-y divide-hairline border-t border-hairline">
                {scanResult.flagged_phrases.map((f, i) => (
                  <div key={i} className="py-2 text-xs">
                    <p className="font-medium text-status-brick">
                      [{f.severity}] “{f.phrase}” <span className="text-ink-muted font-normal">— {f.category}</span>
                    </p>
                    <p className="text-ink-secondary mt-0.5">Remediation: {f.remediation}</p>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}

export default function LeadDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { role } = useRBAC()
  const [lead, setLead] = useState(null)
  const [recs, setRecs] = useState([])
  const [excludedOnLeave, setExcludedOnLeave] = useState([])
  const [loading, setLoading] = useState(true)
  const [recsLoading, setRecsLoading] = useState(false)
  const [assigning, setAssigning] = useState(false)
  const [assignFeedback, setAssignFeedback] = useState(null)
  const [consentUpdating, setConsentUpdating] = useState(false)
  const [complianceFeedback, setComplianceFeedback] = useState(null)
  const [activeTab, setActiveTab] = useState('overview')

  const [dossierOpen, setDossierOpen] = useState(false)
  const [dossierLoading, setDossierLoading] = useState(false)
  const [dossierData, setDossierData] = useState(null)

  const load = async () => {
    setLoading(true)
    try {
      const r = await getLead(id)
      setLead(r.data)
    } catch {
      navigate('/pipeline')
    } finally {
      setLoading(false)
    }
  }

  const loadRecs = async () => {
    setRecsLoading(true)
    try {
      const r = await getRepRecommendations(id)
      setRecs(r.data.recommendations || [])
      setExcludedOnLeave(r.data.excluded_on_leave_reps || [])
    } catch { }
    finally {
      setRecsLoading(false)
    }
  }

  useEffect(() => { load() }, [id])
  useEffect(() => { if (lead) loadRecs() }, [lead?.id])

  const handleAssign = async (rep) => {
    setAssigning(true)
    setAssignFeedback(null)
    try {
      await assignRep(id, { rep_id: rep.rep_id, rationale: rep.rationale })
      await Promise.all([load(), loadRecs()])
      setAssignFeedback({ success: `Assigned ${lead?.organization_name} to ${rep.name}.` })
    } catch (e) {
      setAssignFeedback({ error: e.message })
    } finally { setAssigning(false) }
  }

  const handleConsentChange = async (newConsent) => {
    setConsentUpdating(true)
    setComplianceFeedback(null)
    try {
      const r = await updateLead(id, { consent_status: newConsent })
      setLead(r.data)
      if (newConsent === 'Opted-Out') {
        setComplianceFeedback({
          info: `DPDP Act 90-Day Suppression activated until ${(r.data.suppression_until || '').slice(0, 10)}.`,
        })
      }
    } catch (e) {
      setComplianceFeedback({ error: e.message })
    } finally {
      setConsentUpdating(false)
    }
  }

  const handleRequestReconsent = async () => {
    setComplianceFeedback(null)
    try {
      const r = await requestReconsent(id)
      if (r.data.blocked) {
        setComplianceFeedback({ error: r.data.reason })
      } else {
        setComplianceFeedback({ info: r.data.message })
      }
    } catch (e) {
      setComplianceFeedback({ error: e.message })
    }
  }

  const handleStageChange = async (newStage) => {
    try {
      const r = await updateLead(id, { stage: newStage, days_in_stage: 1 })
      setLead(r.data)
    } catch { }
  }

  const openDealDossier = async () => {
    setDossierOpen(true)
    setDossierLoading(true)
    try {
      const [sumRes, briefRes, nbaRes, scanRes] = await Promise.all([
        getCopilotSummary(id),
        getCopilotBrief(id),
        getCopilotNBA(id),
        scanComplianceText({ text: lead.inquiry_notes || lead.organization_name, lead_id: lead.id }),
      ])
      setDossierData({
        summary: sumRes.data.summary,
        brief: briefRes.data.brief,
        nba: nbaRes.data.next_best_action,
        ucpmp: scanRes.data,
      })
    } catch { }
    finally { setDossierLoading(false) }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="animate-spin text-pine" size={28} />
      </div>
    )
  }
  if (!lead) return null

  const TABS = [
    { id: 'overview', label: 'Overview' },
    { id: 'scoring', label: 'XAI Score' },
    { id: 'assignment', label: 'Rep Match' },
    { id: 'copilot', label: 'Copilot & UCPMP' },
  ]
  const isDpdpSuppressed = lead.consent_status === 'Opted-Out'
  const tierTone = lead.priority_tier === 'Hot' ? 'brick' : lead.priority_tier === 'Warm' ? 'amber' : 'neutral'

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Header */}
      <header className="no-print fade-up flex flex-col md:flex-row md:items-start justify-between gap-4 pb-5 border-b border-hairline">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <button
            onClick={() => navigate('/pipeline')}
            aria-label="Back to Pipeline"
            className="p-2 text-ink-secondary hover:text-ink-primary bg-surface border border-hairline rounded-sm flex-shrink-0"
          >
            <ArrowLeft size={16} />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-3 flex-wrap">
              <h1 className="font-display text-2xl md:text-3xl text-ink-primary">{lead.organization_name}</h1>
              {isDpdpSuppressed && (
                <StatusDot tone="brick" label="DPDP 90-Day Suppression Active" />
              )}
            </div>
            <p className="text-sm text-ink-secondary mt-0.5">
              {lead.contact_name} · {lead.contact_role} · {lead.territory}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4 flex-shrink-0">
          <button
            onClick={openDealDossier}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-surface hover:bg-subtle border border-strong rounded-sm text-xs font-medium text-ink-primary transition-colors"
          >
            <Printer size={13} /> Export Executive Deal Brief (PDF/Print)
          </button>
          <div className="text-right tabular-nums-data">
            <div className="font-display text-2xl text-ink-primary">
              {Math.round(lead.conversion_score)}<span className="text-xs text-ink-muted font-sans">/100</span>
            </div>
            <StatusDot tone={tierTone} label={lead.priority_tier} />
          </div>
        </div>
      </header>

      {/* On-Leave Owner Alert */}
      {lead.assigned_rep_status === 'On Leave' && (
        <div className="no-print fade-up flex items-center justify-between flex-wrap gap-3 p-3.5 bg-clay-soft border border-clay/35 rounded-sm text-xs text-status-brick">
          <div className="flex items-center gap-2">
            <AlertTriangle size={15} className="flex-shrink-0" />
            <span>
              <strong>Owner On Leave:</strong> {lead.assigned_rep_name} is currently On Leave. Reassign this {lead.priority_tier} opportunity to an active specialist.
            </span>
          </div>
          {role !== 'Sales Representative' && recs[0] && (
            <button
              onClick={() => handleAssign(recs[0])}
              disabled={assigning}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-pine hover:bg-pine-hover text-pine-fg rounded-xs font-medium disabled:opacity-50"
            >
              {assigning ? <Loader2 size={12} className="animate-spin" /> : <UserCheck size={12} />}
              Reassign to {recs[0].name} ({recs[0].match_score}%)
            </button>
          )}
        </div>
      )}

      {/* Editorial Underline Tabs */}
      <div className="no-print flex gap-6 border-b border-hairline">
        {TABS.map(t => (
          <button
            key={t.id}
            onClick={() => setActiveTab(t.id)}
            className={`pb-3 text-sm border-b-2 transition-colors -mb-px ${
              activeTab === t.id
                ? 'border-pine text-ink-primary font-medium'
                : 'border-transparent text-ink-muted hover:text-ink-primary'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Overview */}
      {activeTab === 'overview' && (
        <div className="no-print fade-up grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-surface border border-hairline rounded-md p-6">
            <h2 className="font-display text-lg text-ink-primary mb-3">Contact &amp; Organization</h2>
            <div className="divide-y divide-hairline">
              <DetailRow label="Organization" value={lead.organization_name} />
              <DetailRow label="Therapeutic Area" value={lead.therapeutic_area} />
              <DetailRow label="Territory" value={`${lead.territory} (${lead.region})`} />
              <DetailRow label="Email" value={lead.email} />
              <DetailRow label="Phone" value={lead.phone} />
              <DetailRow label="Segment" value={`${lead.segment} · ${lead.org_size_beds} beds`} />
            </div>
          </div>

          <div className="bg-surface border border-hairline rounded-md p-6 space-y-4">
            <h2 className="font-display text-lg text-ink-primary">Commercial &amp; Consent</h2>
            <div className="divide-y divide-hairline tabular-nums-data">
              <div className="py-2.5 flex items-center justify-between gap-2 text-sm">
                <span className="text-xs text-ink-muted">Stage ({lead.days_in_stage} days)</span>
                <select
                  value={lead.stage}
                  onChange={e => handleStageChange(e.target.value)}
                  className="bg-canvas border border-strong rounded-xs px-2.5 py-1 text-xs text-ink-primary focus:outline-none focus:border-pine"
                >
                  {STAGES.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
              <DetailRow label="Pipeline Value" value={`₹${lead.estimated_value_lakhs} Lakhs`} />
              <DetailRow label="Source" value={lead.source_channel} />
              <DetailRow label="ML Probability" value={`${(lead.ml_probability * 100).toFixed(1)}%`} />
              <DetailRow label="Assigned Owner" value={lead.assigned_rep_name || 'Unassigned'} />
            </div>

            <div className="pt-3 border-t border-hairline space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs text-ink-muted">
                  Consent Registry {consentUpdating && <Loader2 size={10} className="inline animate-spin ml-1" />}
                </span>
                <button
                  onClick={handleRequestReconsent}
                  className="text-xs text-pine hover:underline font-medium"
                >
                  Request Re-Consent
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {CONSENTS.map(c => (
                  <button
                    key={c}
                    onClick={() => handleConsentChange(c)}
                    className={`text-xs px-2.5 py-1 rounded-xs border transition-colors ${
                      lead.consent_status === c
                        ? 'bg-pine border-pine text-pine-fg font-medium'
                        : 'bg-canvas border-hairline text-ink-secondary hover:border-strong'
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
              {isDpdpSuppressed && lead.suppression_until && (
                <p className="text-xs text-status-brick">
                  DPDP 90-Day Suppression active until <strong>{lead.suppression_until.slice(0, 10)}</strong>.
                </p>
              )}
              {complianceFeedback?.error && (
                <div className="flex items-center gap-1.5 p-2.5 rounded-xs bg-clay-soft border border-clay/30 text-xs text-status-brick">
                  <AlertTriangle size={13} className="flex-shrink-0" /> {complianceFeedback.error}
                </div>
              )}
              {complianceFeedback?.info && (
                <div className="p-2.5 rounded-xs bg-subtle border border-hairline text-xs text-ink-secondary">
                  {complianceFeedback.info}
                </div>
              )}
            </div>
          </div>

          {lead.inquiry_notes && (
            <div className="md:col-span-2 border-t border-hairline pt-4">
              <p className="text-xs uppercase tracking-wider text-ink-muted mb-1.5">Inquiry Notes</p>
              <p className="text-sm text-ink-secondary leading-relaxed whitespace-pre-line">{lead.inquiry_notes}</p>
            </div>
          )}
          {lead.assignment_rationale && (
            <div className="md:col-span-2 bg-pine-soft/50 border border-pine/20 rounded-sm p-4">
              <p className="text-xs font-medium text-pine mb-1">Assignment Rationale</p>
              <p className="text-sm text-ink-secondary">{lead.assignment_rationale}</p>
            </div>
          )}
        </div>
      )}

      {/* XAI Scoring */}
      {activeTab === 'scoring' && (
        <div className="no-print fade-up bg-surface border border-hairline rounded-md p-6">
          <h2 className="font-display text-lg text-ink-primary mb-4">Explainable AI — 7-Factor Breakdown</h2>
          <ScoreExplanationChart
            breakdown={lead.score_breakdown}
            score={Math.round(lead.conversion_score)}
            tier={lead.priority_tier}
          />
        </div>
      )}

      {/* Rep Assignment */}
      {activeTab === 'assignment' && (
        <div className="no-print fade-up space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg text-ink-primary">Top 3 Smart Rep Recommendations</h2>
            <button
              onClick={loadRecs}
              disabled={recsLoading}
              className="inline-flex items-center gap-1.5 text-xs bg-surface border border-hairline hover:border-strong text-ink-secondary rounded-sm px-3 py-1.5"
            >
              <RefreshCw size={12} className={recsLoading ? 'animate-spin' : ''} /> Refresh
            </button>
          </div>
          {excludedOnLeave.length > 0 && (
            <div className="p-3 bg-subtle border border-hairline rounded-sm text-xs text-ink-secondary">
              <strong>On Leave Exclusion Applied:</strong> Excluded{' '}
              {excludedOnLeave.map(r => `${r.name} (${r.territory})`).join(', ')} from matching.
            </div>
          )}
          {assignFeedback?.error && (
            <div className="p-3 bg-clay-soft border border-clay/30 rounded-sm text-xs text-status-brick">
              {assignFeedback.error}
            </div>
          )}
          {assignFeedback?.success && (
            <div className="p-3 bg-pine-soft border border-pine/30 rounded-sm text-xs text-pine">
              {assignFeedback.success}
            </div>
          )}
          {recsLoading ? (
            <div className="flex justify-center py-8"><Loader2 className="animate-spin text-pine" size={24} /></div>
          ) : (
            recs.map((rec, i) => {
              const isAssigned = lead.assigned_rep_id === rec.rep_id
              const util = Math.round((rec.active_leads / rec.max_capacity) * 100)
              return (
                <div
                  key={rec.rep_id}
                  className={`bg-surface border rounded-md p-5 space-y-4 ${
                    isAssigned ? 'border-pine' : 'border-hairline'
                  }`}
                >
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <span className="text-xs text-ink-muted tabular-nums-data">#{i + 1}</span>
                        <h3 className="font-display text-base text-ink-primary">{rec.name}</h3>
                        {isAssigned && <StatusDot tone="sage" label="Currently Assigned" />}
                      </div>
                      <p className="text-xs text-ink-secondary mt-1 tabular-nums-data">
                        {rec.territory} · {rec.availability_status} · {rec.active_leads}/{rec.max_capacity} leads ({util}%) · {Math.round(rec.win_rate * 100)}% win rate
                      </p>
                    </div>
                    <div className="text-right tabular-nums-data">
                      <span className="font-display text-2xl text-pine">{rec.match_score}%</span>
                      <p className="text-[11px] text-ink-muted">match</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 pt-2 border-t border-hairline tabular-nums-data">
                    {Object.entries(rec.factors).map(([key, f]) => (
                      <div key={key} className="bg-canvas border border-hairline rounded-xs p-2 text-center">
                        <p className="text-xs font-semibold text-ink-primary">{Math.round(f.raw_score)}</p>
                        <p className="text-[11px] text-ink-muted leading-tight capitalize">{key.replace(/_/g, ' ')}</p>
                      </div>
                    ))}
                  </div>

                  <p className="text-xs text-ink-secondary italic">{rec.rationale}</p>

                  {role !== 'Sales Representative' && (
                    <div className="flex justify-end">
                      <button
                        onClick={() => handleAssign(rec)}
                        disabled={assigning || isAssigned}
                        className={`inline-flex items-center gap-2 px-4 py-2 rounded-sm text-xs font-medium transition-colors ${
                          isAssigned
                            ? 'bg-subtle text-ink-muted border border-hairline cursor-default'
                            : 'bg-pine hover:bg-pine-hover text-pine-fg disabled:opacity-50'
                        }`}
                      >
                        {assigning ? <Loader2 size={13} className="animate-spin" /> : <UserCheck size={13} />}
                        {isAssigned ? 'Assigned Owner' : 'Assign Representative'}
                      </button>
                    </div>
                  )}
                </div>
              )
            })
          )}
        </div>
      )}

      {/* Copilot */}
      {activeTab === 'copilot' && (
        <div className="no-print fade-up space-y-5">
          <CopilotSection leadId={id} type="summary" label="Lead Summary & Qualification Brief" />
          <CopilotSection leadId={id} type="brief" label="Pre-Call Meeting Brief" />
          <CopilotSection leadId={id} type="nba" label="Next Best Action" />
          <EmailSection lead={lead} />
        </div>
      )}

      {/* Print / PDF Executive Deal Brief Modal */}
      {dossierOpen && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="print-only-sheet bg-white text-[#17221D] rounded-md max-w-3xl w-full p-6 md:p-8 space-y-5 shadow-soft max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between border-b border-[#E3DDD2] pb-4">
              <div>
                <p className="text-xs font-medium uppercase tracking-wider text-[#1B4332]">
                  EntrePharmer · Executive Deal Dossier
                </p>
                <h2 className="font-display text-2xl text-[#17221D] mt-0.5">{lead.organization_name}</h2>
                <p className="text-sm text-[#48564E]">
                  {lead.contact_name} ({lead.contact_role}) · {lead.territory} ({lead.region}) · {lead.segment}
                </p>
              </div>
              <div className="no-print flex items-center gap-2">
                <button
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#1B4332] hover:bg-[#133124] text-white rounded-sm text-xs font-medium"
                >
                  <Printer size={13} /> Print / Save PDF
                </button>
                <button onClick={() => setDossierOpen(false)} aria-label="Close brief" className="p-2 text-[#6B7870] hover:text-[#17221D]">
                  <X size={18} />
                </button>
              </div>
            </div>

            {dossierLoading ? (
              <div className="flex items-center justify-center py-12 text-[#1B4332] gap-2 text-sm">
                <Loader2 size={18} className="animate-spin" /> Compiling Executive Deal Brief…
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs tabular-nums-data">
                  <div className="bg-[#FAF8F4] border border-[#E3DDD2] rounded-sm p-3">
                    <p className="text-[#6B7870]">AI Score</p>
                    <p className="font-display text-lg text-[#17221D] mt-0.5">{Math.round(lead.conversion_score)}/100 ({lead.priority_tier})</p>
                  </div>
                  <div className="bg-[#FAF8F4] border border-[#E3DDD2] rounded-sm p-3">
                    <p className="text-[#6B7870]">Deal Value</p>
                    <p className="font-display text-lg text-[#17221D] mt-0.5">₹{lead.estimated_value_lakhs} Lakhs</p>
                  </div>
                  <div className="bg-[#FAF8F4] border border-[#E3DDD2] rounded-sm p-3">
                    <p className="text-[#6B7870]">Stage &amp; Portfolio</p>
                    <p className="font-medium text-[#17221D] mt-1">{lead.stage} · {lead.therapeutic_area}</p>
                  </div>
                  <div className="bg-[#FAF8F4] border border-[#E3DDD2] rounded-sm p-3">
                    <p className="text-[#6B7870]">Compliance</p>
                    <p className="font-medium text-[#17221D] mt-1">{lead.consent_status} · UCPMP {dossierData?.ucpmp?.status || 'Pass'}</p>
                  </div>
                </div>

                <div>
                  <h3 className="text-xs font-medium uppercase tracking-wider text-[#6B7870] mb-2">Explainable AI Score Breakdown</h3>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs tabular-nums-data">
                    {Object.entries(lead.score_breakdown || {}).map(([k, v]) => (
                      <div key={k} className="border border-[#E3DDD2] rounded-xs p-2">
                        <p className="font-medium text-[#17221D] capitalize">{k.replace(/_/g, ' ')}</p>
                        <p className="text-[#1B4332] font-semibold">{(v.contribution || 0).toFixed(1)} pts ({Math.round((v.weight || 0) * 100)}% wt)</p>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <h3 className="text-xs font-medium uppercase tracking-wider text-[#6B7870] mb-1">Rep Assignment &amp; Rationale</h3>
                  <p className="text-sm text-[#17221D]">
                    <strong>Assigned:</strong> {lead.assigned_rep_name || recs[0]?.name || 'Pending'} — {lead.assignment_rationale || recs[0]?.rationale}
                  </p>
                </div>

                {dossierData?.summary && (
                  <div>
                    <h3 className="text-xs font-medium uppercase tracking-wider text-[#6B7870] mb-1">AI Lead Summary</h3>
                    <p className="text-xs text-[#48564E] whitespace-pre-line leading-relaxed">{dossierData.summary}</p>
                  </div>
                )}

                {dossierData?.brief && (
                  <div>
                    <h3 className="text-xs font-medium uppercase tracking-wider text-[#6B7870] mb-1">Pre-Call Meeting Brief</h3>
                    <p className="text-xs text-[#48564E] whitespace-pre-line leading-relaxed">{dossierData.brief}</p>
                  </div>
                )}

                {dossierData?.nba && (
                  <div>
                    <h3 className="text-xs font-medium uppercase tracking-wider text-[#6B7870] mb-1">Next Best Action</h3>
                    <p className="text-xs text-[#48564E] whitespace-pre-line leading-relaxed">{dossierData.nba}</p>
                  </div>
                )}

                <p className="text-[11px] text-[#6B7870] border-t border-[#E3DDD2] pt-3">
                  EntrePharmer is a B2B commercial CRM prototype powered by synthetic data. It is not a medical tool and is not a substitute for clinical advice.
                </p>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
