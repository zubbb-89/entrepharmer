import React, { useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import {
  ArrowLeft, Loader2, UserCheck, Shield, ShieldOff, ShieldCheck, AlertTriangle,
  Mail, Phone, MapPin, Building2, Stethoscope, RefreshCw, Bot, Sparkles, Printer, X
} from 'lucide-react'
import {
  getLead, updateLead, getRepRecommendations, assignRep,
  getCopilotSummary, getCopilotBrief, getCopilotNBA, getCopilotEmail,
  scanComplianceText, requestReconsent
} from '../api/client.js'
import ScoreExplanationChart from '../components/ScoreExplanationChart.jsx'
import { useRBAC } from '../App.jsx'

const CONSENTS = ['Opted-In', 'Pending', 'Opted-Out', 'Transactional-Only']
const STAGES = ['New', 'Qualified', 'Assigned', 'Proposal', 'Negotiation', 'Closed Won', 'Closed Lost']

const SAMPLE_VIOLATION_COPY =
  "Dear Doctor, our oncology therapy is 100% safe with zero side effects and offers a guaranteed cure. Unlike Herceptin which is inferior, our product comes with 20 free sample packs and a ₹2,500 gift voucher for your clinic team!"

function InfoRow({ icon: Icon, label, value }) {
  return (
    <div className="flex items-start gap-2 text-sm">
      <Icon size={15} className="text-slate-500 mt-0.5 flex-shrink-0" />
      <div>
        <span className="text-slate-400 text-xs">{label}: </span>
        <span className="text-slate-200">{value || '—'}</span>
      </div>
    </div>
  )
}

function HighlightedText({ text, flagged }) {
  if (!text) return null
  if (!flagged || flagged.length === 0) {
    return <p className="text-xs text-slate-300 whitespace-pre-line">{text}</p>
  }
  const sorted = [...flagged].sort((a, b) => a.start - b.start)
  const parts = []
  let cursor = 0
  sorted.forEach((f, idx) => {
    if (f.start < cursor) return
    if (f.start > cursor) parts.push(<span key={`t-${idx}`}>{text.slice(cursor, f.start)}</span>)
    const cls = f.severity === 'Violation'
      ? 'bg-red-500/30 text-red-200 border-b border-red-400 px-1 rounded'
      : 'bg-amber-500/30 text-amber-200 border-b border-amber-400 px-1 rounded'
    parts.push(<mark key={`m-${idx}`} className={cls} title={f.category}>{text.slice(f.start, f.end)}</mark>)
    cursor = f.end
  })
  if (cursor < text.length) parts.push(<span key="tail">{text.slice(cursor)}</span>)
  return <p className="text-xs text-slate-200 whitespace-pre-line leading-relaxed">{parts}</p>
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
    setLoading(true); setErr(null)
    try { const r = await fetchers[type](); setData(r.data) }
    catch (e) { setErr(e.message) }
    finally { setLoading(false) }
  }

  const content = data ? (data.summary || data.brief || data.next_best_action) : null

  return (
    <div className="bg-slate-800/60 border border-slate-700/50 rounded-xl p-4">
      <div className="flex items-center justify-between mb-3">
        <span className="text-sm font-semibold text-slate-300">{label}</span>
        <button onClick={run} disabled={loading}
          className="flex items-center gap-1.5 text-xs bg-teal-600/20 hover:bg-teal-600/40 text-teal-400 border border-teal-600/30 rounded-lg px-2.5 py-1 transition-colors disabled:opacity-50">
          {loading ? <Loader2 size={12} className="animate-spin" /> : <Bot size={12} />}
          {loading ? 'Generating…' : 'Generate'}
        </button>
      </div>
      {err && <p className="text-xs text-red-400">{err}</p>}
      {content && (
        <div className="text-sm text-slate-300 whitespace-pre-line leading-relaxed">
          {content}
          {data?.ai_provider && <span className="block text-xs text-slate-500 mt-2">via {data.ai_provider}</span>}
        </div>
      )}
      {!data && !loading && !err && <p className="text-xs text-slate-500">Click Generate to get AI-powered {label.toLowerCase()}.</p>}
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
      const r = await getCopilotEmail(lead.id, { purpose: 'Product Introduction & Discovery', tone: 'Professional & Consultative' })
      setData(r.data)
      if (!r.data.blocked) {
        setDraftSubject(r.data.subject || '')
        setDraftBody(r.data.body || '')
        setScanResult(r.data.ucpmp_scan || null)
      }
    } catch (e) { setData({ blocked: true, compliance_reason: e.message }) }
    finally { setLoading(false) }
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

  const scanBadge = scanResult?.status === 'Pass'
    ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
    : scanResult?.status === 'Warning'
    ? 'bg-amber-500/20 text-amber-400 border-amber-500/30'
    : 'bg-red-500/20 text-red-400 border-red-500/30'

  return (
    <div className="bg-slate-800/60 border border-slate-700/50 rounded-xl p-4 space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <span className="text-sm font-semibold text-slate-300">📧 Personalized Email Draft &amp; UCPMP 2024/2025 Scanner</span>
        <div className="flex items-center gap-2">
          <button onClick={loadViolationSample}
            className="text-xs px-2.5 py-1 rounded-lg bg-slate-700 hover:bg-slate-600 text-amber-300 transition-colors">
            Test UCPMP Violation
          </button>
          <button onClick={generate} disabled={loading}
            className="flex items-center gap-1.5 text-xs bg-teal-600/20 hover:bg-teal-600/40 text-teal-400 border border-teal-600/30 rounded-lg px-2.5 py-1 transition-colors disabled:opacity-50">
            {loading ? <Loader2 size={12} className="animate-spin" /> : <Mail size={12} />}
            {loading ? 'Generating…' : 'Draft Email'}
          </button>
        </div>
      </div>

      {/* Hard compliance lock banner */}
      {isLocked && (
        <div className="flex items-center gap-2 p-3 bg-red-500/10 border border-red-500/30 rounded-lg">
          <ShieldOff size={16} className="text-red-400 flex-shrink-0" />
          <p className="text-xs text-red-300">
            <strong>COMPLIANCE LOCK:</strong> Promotional email drafts are blocked — consent status is <strong>{consent}</strong>
            {consent === 'Opted-Out' && lead.suppression_until ? ` (DPDP 90-Day Suppression active until ${lead.suppression_until.slice(0, 10)})` : ''}.
            Only <strong>Opted-In</strong> leads may receive promotional emails.
          </p>
        </div>
      )}

      {data?.blocked && (
        <div className="flex items-start gap-2 p-3 bg-red-500/10 border border-red-500/30 rounded-lg">
          <Shield size={16} className="text-red-400 mt-0.5" />
          <div>
            <p className="text-xs font-semibold text-red-400">Email Blocked by Compliance Engine</p>
            <p className="text-xs text-slate-400 mt-0.5">{data.compliance_reason}</p>
          </div>
        </div>
      )}

      {/* Editable Outreach & Live UCPMP Claim Scanner */}
      <div className="space-y-2.5 pt-2 border-t border-slate-700/50">
        {draftSubject && (
          <input
            value={draftSubject}
            onChange={e => setDraftSubject(e.target.value)}
            placeholder="Email subject…"
            className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-teal-500"
          />
        )}
        <textarea
          value={draftBody}
          onChange={e => setDraftBody(e.target.value)}
          placeholder="Draft or paste outreach email / promotional note to scan against Indian UCPMP 2024/2025 rules…"
          className="w-full h-28 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-teal-500 resize-none"
        />
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => runScan(false)}
            disabled={scanning || !draftBody.trim()}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-700 hover:bg-slate-600 text-slate-200 rounded-lg text-xs font-semibold disabled:opacity-40 transition-colors"
          >
            {scanning ? <Loader2 size={12} className="animate-spin" /> : <ShieldCheck size={12} className="text-teal-400" />}
            Scan UCPMP 2024/2025
          </button>
          {scanResult && scanResult.status !== 'Pass' && (
            <button
              onClick={() => runScan(true)}
              disabled={fixing}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-teal-600 hover:bg-teal-500 text-white rounded-lg text-xs font-semibold disabled:opacity-40 transition-colors"
            >
              {fixing ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
              Rewrite Compliantly
            </button>
          )}
          {data && !data.blocked && <span className="ml-auto text-xs text-slate-500">via {data.ai_provider}</span>}
        </div>
      </div>

      {scanResult && (
        <div className="bg-slate-900/70 border border-slate-700 rounded-xl p-3.5 space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <span className={`text-xs px-2.5 py-1 rounded-full border font-semibold ${scanBadge}`}>
              UCPMP Status: {scanResult.status} ({scanResult.score}/100)
            </span>
            <span className="text-xs text-slate-400">{scanResult.summary}</span>
          </div>

          {scanResult.flagged_phrases?.length > 0 && (
            <>
              <div className="p-2.5 bg-slate-800/80 rounded-lg border border-slate-700">
                <p className="text-[11px] text-slate-400 mb-1 uppercase tracking-wider">Highlighted Copy</p>
                <HighlightedText text={draftBody} flagged={scanResult.flagged_phrases} />
              </div>
              <div className="space-y-1.5">
                {scanResult.flagged_phrases.map((f, i) => (
                  <div key={i} className="p-2 rounded-lg bg-red-500/5 border border-red-500/20 text-xs">
                    <div className="flex items-center gap-2 font-semibold text-red-300">
                      <span>[{f.severity}]</span>
                      <span>“{f.phrase}”</span>
                      <span className="text-slate-400 font-normal">— {f.category}</span>
                    </div>
                    <p className="text-slate-400 mt-0.5">Remediation: {f.remediation}</p>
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
  const [loading, setLoading] = useState(true)
  const [recsLoading, setRecsLoading] = useState(false)
  const [assigning, setAssigning] = useState(false)
  const [consentUpdating, setConsentUpdating] = useState(false)
  const [complianceFeedback, setComplianceFeedback] = useState(null)
  const [activeTab, setActiveTab] = useState('overview')

  // Executive Deal Dossier Export Modal
  const [dossierOpen, setDossierOpen] = useState(false)
  const [dossierLoading, setDossierLoading] = useState(false)
  const [dossierData, setDossierData] = useState(null)

  const load = async () => {
    setLoading(true)
    try {
      const r = await getLead(id)
      setLead(r.data)
    } catch { navigate('/pipeline') }
    finally { setLoading(false) }
  }

  const loadRecs = async () => {
    setRecsLoading(true)
    try {
      const r = await getRepRecommendations(id)
      setRecs(r.data.recommendations || [])
    } catch { }
    finally { setRecsLoading(false) }
  }

  useEffect(() => { load() }, [id])
  useEffect(() => { if (lead) loadRecs() }, [lead?.id])

  const handleAssign = async (rep) => {
    setAssigning(true)
    try {
      await assignRep(id, { rep_id: rep.rep_id, rationale: rep.rationale })
      await Promise.all([load(), loadRecs()])
    } catch { }
    finally { setAssigning(false) }
  }

  const handleConsentChange = async (newConsent) => {
    setConsentUpdating(true)
    setComplianceFeedback(null)
    try {
      const r = await updateLead(id, { consent_status: newConsent })
      setLead(r.data)
      if (newConsent === 'Opted-Out') {
        setComplianceFeedback({ info: `DPDP Act 90-Day Suppression activated until ${(r.data.suppression_until || '').slice(0, 10)}.` })
      }
    } catch (e) {
      setComplianceFeedback({ error: e.message })
    } finally { setConsentUpdating(false) }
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

  if (loading) return (
    <div className="flex items-center justify-center h-64"><Loader2 className="animate-spin text-teal-400" size={36} /></div>
  )
  if (!lead) return null

  const TABS = ['overview', 'scoring', 'assignment', 'copilot']
  const TIER_COLORS = { Hot: 'text-red-400 bg-red-500/10 border-red-500/30', Warm: 'text-amber-400 bg-amber-500/10 border-amber-500/30', Cold: 'text-blue-400 bg-blue-500/10 border-blue-500/30' }
  const isDpdpSuppressed = lead.consent_status === 'Opted-Out'

  return (
    <div className="max-w-5xl mx-auto space-y-4">
      {/* Header */}
      <div className="no-print flex items-start justify-between flex-wrap gap-3">
        <div className="flex items-start gap-3">
          <button onClick={() => navigate('/pipeline')} className="p-2 text-slate-400 hover:text-white bg-slate-800 rounded-lg">
            <ArrowLeft size={18} />
          </button>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl font-bold text-white">{lead.organization_name}</h1>
              {isDpdpSuppressed && (
                <span className="text-xs px-2.5 py-0.5 rounded-full bg-red-500/20 text-red-300 border border-red-500/40 font-semibold">
                  🛡️ DPDP 90-Day Suppression Active
                </span>
              )}
            </div>
            <p className="text-sm text-slate-400">{lead.contact_name} · {lead.contact_role}</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={openDealDossier}
            className="flex items-center gap-1.5 px-3 py-2 bg-slate-800 hover:bg-slate-700 border border-teal-500/40 rounded-xl text-xs font-semibold text-teal-300 transition-colors"
          >
            <Printer size={14} /> Export Executive Deal Brief (PDF/Print)
          </button>
          <span className={`text-sm font-semibold px-3 py-1.5 rounded-xl border ${TIER_COLORS[lead.priority_tier]}`}>
            {lead.priority_tier}
          </span>
          <span className="text-2xl font-bold text-white">{Math.round(lead.conversion_score)}<span className="text-sm text-slate-400">/100</span></span>
        </div>
      </div>

      {/* Tab nav */}
      <div className="no-print flex gap-1 bg-slate-800 rounded-xl p-1">
        {TABS.map(t => (
          <button key={t} onClick={() => setActiveTab(t)}
            className={`flex-1 py-2 text-sm font-medium rounded-lg capitalize transition-all ${activeTab === t ? 'bg-teal-600 text-white' : 'text-slate-400 hover:text-white'}`}>
            {t === 'scoring' ? '🎯 XAI Score' : t === 'assignment' ? '👤 Rep Match' : t === 'copilot' ? '🤖 Copilot' : '📋 Overview'}
          </button>
        ))}
      </div>

      {/* Overview */}
      {activeTab === 'overview' && (
        <div className="no-print grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-slate-800/60 border border-slate-700/50 rounded-xl p-4 space-y-3">
            <h2 className="text-sm font-semibold text-slate-300">Contact &amp; Organization</h2>
            <InfoRow icon={Building2} label="Org" value={lead.organization_name} />
            <InfoRow icon={Stethoscope} label="Therapeutic Area" value={lead.therapeutic_area} />
            <InfoRow icon={MapPin} label="Territory" value={`${lead.territory} (${lead.region})`} />
            <InfoRow icon={Mail} label="Email" value={lead.email} />
            <InfoRow icon={Phone} label="Phone" value={lead.phone} />
            <InfoRow icon={Building2} label="Segment" value={`${lead.segment} · ${lead.org_size_beds} beds`} />
          </div>
          <div className="bg-slate-800/60 border border-slate-700/50 rounded-xl p-4 space-y-3">
            <h2 className="text-sm font-semibold text-slate-300">Commercial Details</h2>
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className="text-slate-400 text-xs">Stage ({lead.days_in_stage} days):</span>
              <select
                value={lead.stage}
                onChange={e => handleStageChange(e.target.value)}
                className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1 text-xs text-slate-200 focus:outline-none focus:border-teal-500"
              >
                {STAGES.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <InfoRow icon={Building2} label="Pipeline Value" value={`₹${lead.estimated_value_lakhs}L`} />
            <InfoRow icon={Building2} label="Source" value={lead.source_channel} />
            <InfoRow icon={Building2} label="ML Probability" value={`${(lead.ml_probability * 100).toFixed(1)}%`} />
            <InfoRow icon={UserCheck} label="Assigned Rep" value={lead.assigned_rep_name || 'Unassigned'} />
            <div className="mt-3 pt-3 border-t border-slate-700 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-slate-400">
                  Consent Status {consentUpdating && <Loader2 size={10} className="inline animate-spin ml-1" />}
                </p>
                <button
                  onClick={handleRequestReconsent}
                  className="text-[11px] px-2 py-0.5 rounded bg-slate-700 hover:bg-slate-600 text-slate-300"
                >
                  Request Re-Consent
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {CONSENTS.map(c => (
                  <button key={c} onClick={() => handleConsentChange(c)}
                    className={`text-xs px-2.5 py-1 rounded-lg border transition-all ${lead.consent_status === c ? 'bg-teal-600 border-teal-500 text-white' : 'border-slate-600 text-slate-400 hover:border-teal-600'}`}>
                    {c}
                  </button>
                ))}
              </div>
              {isDpdpSuppressed && lead.suppression_until && (
                <p className="text-xs text-red-400">
                  DPDP 90-Day Suppression active until <strong>{lead.suppression_until.slice(0, 10)}</strong>.
                </p>
              )}
              {complianceFeedback?.error && (
                <div className="flex items-center gap-1.5 p-2 rounded bg-red-500/10 border border-red-500/30 text-xs text-red-300">
                  <AlertTriangle size={13} className="flex-shrink-0" /> {complianceFeedback.error}
                </div>
              )}
              {complianceFeedback?.info && (
                <div className="p-2 rounded bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300">
                  {complianceFeedback.info}
                </div>
              )}
            </div>
          </div>
          {lead.inquiry_notes && (
            <div className="md:col-span-2 bg-slate-800/60 border border-slate-700/50 rounded-xl p-4">
              <h2 className="text-sm font-semibold text-slate-300 mb-2">Inquiry Notes</h2>
              <p className="text-sm text-slate-400 leading-relaxed whitespace-pre-line">{lead.inquiry_notes}</p>
            </div>
          )}
          {lead.assignment_rationale && (
            <div className="md:col-span-2 bg-teal-600/5 border border-teal-600/20 rounded-xl p-4">
              <h2 className="text-xs font-semibold text-teal-400 mb-1">Assignment Rationale</h2>
              <p className="text-sm text-slate-400">{lead.assignment_rationale}</p>
            </div>
          )}
        </div>
      )}

      {/* XAI Scoring */}
      {activeTab === 'scoring' && (
        <div className="no-print bg-slate-800/60 border border-slate-700/50 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-slate-300 mb-4">Explainable AI — 7-Factor Scoring Breakdown</h2>
          <ScoreExplanationChart
            breakdown={lead.score_breakdown}
            score={Math.round(lead.conversion_score)}
            tier={lead.priority_tier}
          />
        </div>
      )}

      {/* Rep Assignment */}
      {activeTab === 'assignment' && (
        <div className="no-print space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-300">Top 3 Smart Rep Recommendations</h2>
            <button onClick={loadRecs} disabled={recsLoading}
              className="flex items-center gap-1.5 text-xs bg-slate-700 text-slate-300 rounded-lg px-2.5 py-1.5 hover:bg-slate-600 transition-colors">
              <RefreshCw size={12} className={recsLoading ? 'animate-spin' : ''} /> Refresh
            </button>
          </div>
          {recsLoading ? (
            <div className="flex justify-center py-8"><Loader2 className="animate-spin text-teal-400" size={28} /></div>
          ) : (
            recs.map((rec, i) => {
              const isAssigned = lead.assigned_rep_id === rec.rep_id
              const util = Math.round((rec.active_leads / rec.max_capacity) * 100)
              return (
                <div key={rec.rep_id} className={`bg-slate-800/60 border rounded-xl p-4 ${isAssigned ? 'border-teal-600/50' : 'border-slate-700/50'}`}>
                  <div className="flex items-start justify-between gap-3 mb-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs bg-slate-700 text-slate-300 rounded-full px-2 py-0.5">#{i + 1}</span>
                        <span className="font-semibold text-white text-sm">{rec.name}</span>
                        {isAssigned && <span className="text-xs bg-teal-600/20 text-teal-400 border border-teal-600/30 px-2 py-0.5 rounded-full">✓ Assigned</span>}
                      </div>
                      <p className="text-xs text-slate-400 mt-0.5">{rec.territory} · {rec.availability_status} · {rec.active_leads}/{rec.max_capacity} leads ({util}%)</p>
                    </div>
                    <div className="text-right">
                      <span className="text-xl font-bold text-teal-400">{rec.match_score}%</span>
                      <p className="text-xs text-slate-500">match</p>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2 mb-3">
                    {Object.entries(rec.factors).map(([key, f]) => (
                      <div key={key} className="bg-slate-700/50 rounded-lg p-2 text-center">
                        <p className="text-xs font-bold text-white">{Math.round(f.raw_score)}</p>
                        <p className="text-xs text-slate-500 leading-tight">{key.replace(/_/g, ' ')}</p>
                      </div>
                    ))}
                  </div>
                  <p className="text-xs text-slate-400 mb-3 italic">{rec.rationale}</p>
                  {role !== 'Sales Representative' && (
                    <button
                      onClick={() => handleAssign(rec)}
                      disabled={assigning || isAssigned}
                      className={`w-full flex items-center justify-center gap-2 py-2.5 rounded-lg text-sm font-semibold transition-all
                        ${isAssigned ? 'bg-teal-600/20 text-teal-400 border border-teal-600/30 cursor-default' : 'bg-teal-600 hover:bg-teal-500 text-white disabled:opacity-50'}`}
                    >
                      {assigning ? <Loader2 size={14} className="animate-spin" /> : <UserCheck size={14} />}
                      {isAssigned ? 'Currently Assigned' : 'Assign This Rep'}
                    </button>
                  )}
                </div>
              )
            })
          )}
        </div>
      )}

      {/* Copilot */}
      {activeTab === 'copilot' && (
        <div className="no-print space-y-4">
          <CopilotSection leadId={id} type="summary" label="📋 Lead Summary & Qualification Brief" />
          <CopilotSection leadId={id} type="brief" label="🗓 Pre-Call Meeting Brief" />
          <CopilotSection leadId={id} type="nba" label="🎯 Next Best Action" />
          <EmailSection lead={lead} />
        </div>
      )}

      {/* Executive Deal Dossier Export Modal (Print / Save as PDF) */}
      {dossierOpen && (
        <div className="fixed inset-0 bg-black/75 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="print-only-sheet bg-white text-slate-900 rounded-2xl max-w-3xl w-full p-6 md:p-8 space-y-5 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between border-b border-slate-200 pb-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-teal-700">EntrePharmer · Executive Deal Dossier</p>
                <h2 className="text-2xl font-bold text-slate-900 mt-0.5">{lead.organization_name}</h2>
                <p className="text-sm text-slate-600">
                  {lead.contact_name} ({lead.contact_role}) · {lead.territory} ({lead.region}) · {lead.segment}
                </p>
              </div>
              <div className="no-print flex items-center gap-2">
                <button
                  onClick={() => window.print()}
                  className="flex items-center gap-1.5 px-3 py-2 bg-teal-600 hover:bg-teal-500 text-white rounded-lg text-xs font-semibold"
                >
                  <Printer size={14} /> Print / Save PDF
                </button>
                <button onClick={() => setDossierOpen(false)} className="p-2 text-slate-500 hover:text-slate-900">
                  <X size={18} />
                </button>
              </div>
            </div>

            {dossierLoading ? (
              <div className="flex items-center justify-center py-12 text-teal-700 gap-2">
                <Loader2 size={20} className="animate-spin" /> Compiling AI Executive Deal Brief…
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                  <div className="bg-slate-100 rounded-lg p-3">
                    <p className="text-slate-500">AI Conversion Score</p>
                    <p className="text-lg font-bold text-slate-900">{Math.round(lead.conversion_score)}/100 ({lead.priority_tier})</p>
                  </div>
                  <div className="bg-slate-100 rounded-lg p-3">
                    <p className="text-slate-500">Deal Value</p>
                    <p className="text-lg font-bold text-slate-900">₹{lead.estimated_value_lakhs} Lakhs</p>
                  </div>
                  <div className="bg-slate-100 rounded-lg p-3">
                    <p className="text-slate-500">Stage &amp; Portfolio</p>
                    <p className="text-sm font-bold text-slate-900">{lead.stage} · {lead.therapeutic_area}</p>
                  </div>
                  <div className="bg-slate-100 rounded-lg p-3">
                    <p className="text-slate-500">Compliance Status</p>
                    <p className="text-sm font-bold text-slate-900">
                      {lead.consent_status} · UCPMP {dossierData?.ucpmp?.status || 'Pass'}
                    </p>
                  </div>
                </div>

                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">Explainable AI Score Breakdown</h3>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs">
                    {Object.entries(lead.score_breakdown || {}).map(([k, v]) => (
                      <div key={k} className="border border-slate-200 rounded-lg p-2">
                        <p className="font-semibold text-slate-800 capitalize">{k.replace(/_/g, ' ')}</p>
                        <p className="text-teal-700 font-bold">{(v.contribution || 0).toFixed(1)} pts ({Math.round((v.weight || 0) * 100)}% wt)</p>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">Rep Assignment &amp; Rationale</h3>
                  <p className="text-sm text-slate-800">
                    <strong>Assigned:</strong> {lead.assigned_rep_name || recs[0]?.name || 'Pending'} — {lead.assignment_rationale || recs[0]?.rationale}
                  </p>
                </div>

                {dossierData?.summary && (
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">AI Lead Summary</h3>
                    <p className="text-xs text-slate-700 whitespace-pre-line leading-relaxed">{dossierData.summary}</p>
                  </div>
                )}

                {dossierData?.brief && (
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">Pre-Call Meeting Brief</h3>
                    <p className="text-xs text-slate-700 whitespace-pre-line leading-relaxed">{dossierData.brief}</p>
                  </div>
                )}

                {dossierData?.nba && (
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">Next Best Action</h3>
                    <p className="text-xs text-slate-700 whitespace-pre-line leading-relaxed">{dossierData.nba}</p>
                  </div>
                )}

                <p className="text-[11px] text-slate-500 border-t border-slate-200 pt-3">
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
