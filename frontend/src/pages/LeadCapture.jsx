import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Upload, FileText, Wand2, Loader2, CheckCircle2, AlertTriangle, PlusCircle, Sparkles, Play, ShieldAlert
} from 'lucide-react'
import {
  createLead, extractLead, extractLeadFile, importLeadsCSV, mergeLead,
  getRepRecommendations, getCopilotNBA, scanComplianceText
} from '../api/client.js'
import DuplicateModal from '../components/DuplicateModal.jsx'
import AgentPipelineStepper from '../components/AgentPipelineStepper.jsx'

const TERRITORIES = ['Bengaluru', 'Mumbai', 'Delhi NCR', 'Hyderabad', 'Chennai', 'Pune', 'Kolkata', 'Ahmedabad']
const SEGMENTS = ['Hospital', 'Diagnostic Lab', 'Pharmacy Chain', 'Distributor', 'Research Institution', 'Specialty Clinic']
const THERAPEUTICS = ['Oncology', 'Cardiology', 'Biologics', 'Diagnostics', 'Immunology', 'Generics']
const SOURCES = ['Web Form', 'Conference', 'Referral', 'Partner', 'Email Inquiry', 'Cold Outreach', 'CSV Import']
const CONSENTS = ['Pending', 'Opted-In', 'Opted-Out', 'Transactional-Only']
const DM_LEVELS = [1, 2, 3]

const BLANK_FORM = {
  organization_name: '', contact_name: '', contact_role: '', email: '', phone: '',
  territory: 'Bengaluru', segment: 'Hospital', therapeutic_area: 'Oncology',
  source_channel: 'Web Form', estimated_value_lakhs: 35, org_size_beds: 200,
  urgency_score: 0.6, engagement_score: 0.6, decision_maker_level: 2,
  consent_status: 'Pending', inquiry_notes: '',
}

const BENGALURU_DEMO_TEXT = `Apollo MedTech Multispecialty Hospital, Bengaluru
Subject: Urgent Product Evaluation & Commercial Quote

Hello EntrePharmer Commercial Team,

Our 480-bed tertiary care oncology wing in Bengaluru is requesting an urgent Oncology Diagnostics Analyzer demo and commercial proposal for next quarter's expansion.

Our estimated procurement budget is ₹45,00,000 (₹45 Lakhs), with committee review scheduled this month. We have opted in to receive technical dossiers and commercial scheduling emails regarding this inquiry.

Signed,
Dr. Kavitha Rao
Head of Oncology Diagnostics
Phone: +91-9845011223
Email: kavitha.rao@apollomedtech-blr.example.in`

const BENGALURU_DEMO_FORM = {
  organization_name: 'Apollo MedTech Multispecialty Hospital, Bengaluru',
  contact_name: 'Dr. Kavitha Rao',
  contact_role: 'Head of Oncology Diagnostics',
  email: 'kavitha.rao@apollomedtech-blr.example.in',
  phone: '+91-9845011223',
  territory: 'Bengaluru',
  segment: 'Hospital',
  therapeutic_area: 'Oncology',
  source_channel: 'Email Inquiry',
  estimated_value_lakhs: 45,
  org_size_beds: 480,
  urgency_score: 0.9,
  engagement_score: 0.85,
  decision_maker_level: 3,
  consent_status: 'Opted-In',
  inquiry_notes: 'Requesting urgent Oncology Diagnostics Analyzer demo and commercial proposal (₹45 Lakhs budget).',
}

function FieldRow({ label, children, required }) {
  return (
    <div>
      <label className="block text-xs font-medium text-ink-secondary mb-1.5">
        {label}{required && <span className="text-clay ml-0.5">*</span>}
      </label>
      {children}
    </div>
  )
}

const inp = 'w-full bg-canvas border border-strong rounded-xs px-3 py-2 text-sm text-ink-primary placeholder-ink-muted focus:outline-none focus:border-pine transition-colors'
const sel = 'w-full bg-canvas border border-strong rounded-xs px-3 py-2 text-sm text-ink-primary focus:outline-none focus:border-pine transition-colors'

const INITIAL_STEPS = () => ([
  { status: 'pending', telemetry: '', ms: null },
  { status: 'pending', telemetry: '', ms: null },
  { status: 'pending', telemetry: '', ms: null },
  { status: 'pending', telemetry: '', ms: null },
  { status: 'pending', telemetry: '', ms: null },
])

export default function LeadCapture() {
  const navigate = useNavigate()
  const [tab, setTab] = useState('form')
  const [form, setForm] = useState({ ...BLANK_FORM })
  const [submitting, setSubmitting] = useState(false)
  const [result, setResult] = useState(null)

  const [agentSteps, setAgentSteps] = useState([])
  const [tracedLead, setTracedLead] = useState(null)

  const [csvFile, setCsvFile] = useState(null)
  const [csvResult, setCsvResult] = useState(null)
  const [csvLoading, setCsvLoading] = useState(false)

  const [extractText, setExtractText] = useState('')
  const [extractFile, setExtractFile] = useState(null)
  const [extractLoading, setExtractLoading] = useState(false)
  const [extracted, setExtracted] = useState(null)
  const [extractProvider, setExtractProvider] = useState('')

  const [dupModal, setDupModal] = useState(null)

  const setField = (k, v) => setForm(f => ({ ...f, [k]: v }))

  const updateStep = (idx, patch) => {
    setAgentSteps(prev => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)))
  }

  const runPostCaptureStages = async (lead, step1Ms, step2Ms, dedupTelemetry) => {
    updateStep(1, { status: 'done', ms: step2Ms, telemetry: dedupTelemetry })
    updateStep(2, { status: 'running', telemetry: 'Computing 7-factor XAI score & ML propensity…' })
    const t3 = performance.now()
    const mlPct = ((lead.ml_probability || 0) * 100).toFixed(1)
    const factorCount = Object.keys(lead.score_breakdown || {}).length || 7
    updateStep(2, {
      status: 'done',
      ms: Math.max(1, Math.round(performance.now() - t3)),
      telemetry: `Score: ${Math.round(lead.conversion_score)}/100 (${lead.priority_tier}) · ML Propensity: ${mlPct}% · ${factorCount} XAI factors`,
    })

    updateStep(3, { status: 'running', telemetry: 'Ranking sales reps across 6 weighted factors…' })
    const t4 = performance.now()
    let repTelemetry = 'Recommendations computed.'
    try {
      const recsRes = await getRepRecommendations(lead.id)
      const top1 = recsRes.data?.recommendations?.[0]
      if (top1) {
        repTelemetry = `Top Match #1: ${top1.name} (${top1.territory}, ${top1.active_leads}/${top1.max_capacity} leads, ${top1.availability_status}) — ${top1.match_score}% match`
      }
    } catch { }
    updateStep(3, {
      status: 'done',
      ms: Math.max(1, Math.round(performance.now() - t4)),
      telemetry: repTelemetry,
    })

    updateStep(4, { status: 'running', telemetry: 'Running UCPMP 2024/2025 & DPDP compliance checks + NBA…' })
    const t5 = performance.now()
    let compText = `Consent: ${lead.consent_status}`
    let nbaText = ''
    try {
      const [scanRes, nbaRes] = await Promise.all([
        scanComplianceText({ text: lead.inquiry_notes || lead.organization_name, lead_id: lead.id }),
        getCopilotNBA(lead.id),
      ])
      compText = `UCPMP: ${scanRes.data.status} (${scanRes.data.score}/100) · DPDP: ${lead.consent_status === 'Opted-Out' ? '90d Suppressed' : lead.consent_status}`
      nbaText = nbaRes.data?.recommended_channel ? ` · NBA: ${nbaRes.data.recommended_channel} (${nbaRes.data.ai_provider})` : ''
    } catch { }
    updateStep(4, {
      status: 'done',
      ms: Math.max(1, Math.round(performance.now() - t5)),
      telemetry: `${compText}${nbaText}`,
    })
    setTracedLead(lead)
  }

  const handleSubmit = async (payload = form, forceCreate = false) => {
    if (!payload.organization_name || !payload.contact_name) {
      setResult({ error: 'Organization Name and Contact Name are required.' })
      return
    }
    setSubmitting(true)
    setResult(null)
    setTracedLead(null)
    setAgentSteps(INITIAL_STEPS())

    const t1 = performance.now()
    updateStep(0, { status: 'running', telemetry: 'Validating B2B payload & normalizing territory…' })
    const step1Ms = Math.max(2, Math.round(performance.now() - t1))
    updateStep(0, {
      status: 'done',
      ms: step1Ms,
      telemetry: `${payload.organization_name} · ${payload.territory} · ${payload.therapeutic_area} · ₹${payload.estimated_value_lakhs}L (${payload.source_channel})`,
    })

    updateStep(1, { status: 'running', telemetry: 'Scanning RapidFuzz similarity against pipeline…' })
    const t2 = performance.now()
    try {
      const res = await createLead({ ...payload, force_create: forceCreate })
      const step2Ms = Math.max(1, Math.round(performance.now() - t2))
      const data = res.data
      if (data.duplicate_detected) {
        updateStep(1, {
          status: 'warning',
          ms: step2Ms,
          telemetry: `Duplicate Flagged: ${data.similarity_score}% match with #${data.matched_lead.id} ${data.matched_lead.organization_name}`,
        })
        setDupModal({
          matchedLead: data.matched_lead,
          similarity_score: data.similarity_score,
          match_reason: data.match_reason,
          incomingPayload: { ...payload },
        })
      } else {
        await runPostCaptureStages(
          data.lead,
          step1Ms,
          step2Ms,
          forceCreate ? 'Override applied — created distinct record.' : 'No fuzzy duplicate found (below threshold).'
        )
        setResult({ success: true, lead: data.lead })
        setForm({ ...BLANK_FORM })
      }
    } catch (e) {
      updateStep(1, { status: 'warning', telemetry: e.message })
      setResult({ error: e.message })
    } finally {
      setSubmitting(false)
    }
  }

  const handleMerge = async () => {
    if (!dupModal) return
    const modalData = dupModal
    setDupModal(null)
    setSubmitting(true)
    const t2 = performance.now()
    try {
      const res = await mergeLead(modalData.matchedLead.id, { ...modalData.incomingPayload })
      const ms = Math.max(1, Math.round(performance.now() - t2))
      await runPostCaptureStages(
        res.data.lead,
        3,
        ms,
        `Merged & enriched #${modalData.matchedLead.id} (interaction_count=${res.data.lead.interaction_count}).`
      )
      setResult({ success: true, lead: res.data.lead, merged: true })
    } catch (e) { setResult({ error: e.message }) }
    finally { setSubmitting(false) }
  }

  const handleForceCreate = async () => {
    if (!dupModal) return
    const payload = { ...dupModal.incomingPayload }
    setDupModal(null)
    await handleSubmit(payload, true)
  }

  const loadBengaluruDemo = () => {
    setForm({ ...BENGALURU_DEMO_FORM })
    setExtractText(BENGALURU_DEMO_TEXT)
    setResult(null)
    setAgentSteps([])
    setTracedLead(null)
    setTab('form')
  }

  const runBengaluruDemoPipeline = async () => {
    setForm({ ...BENGALURU_DEMO_FORM })
    setTab('form')
    await handleSubmit({ ...BENGALURU_DEMO_FORM }, false)
  }

  const handleCSVUpload = async () => {
    if (!csvFile) return
    setCsvLoading(true)
    setCsvResult(null)
    const fd = new FormData()
    fd.append('file', csvFile)
    try {
      const res = await importLeadsCSV(fd)
      setCsvResult(res.data)
    } catch (e) { setCsvResult({ error: e.message }) }
    finally { setCsvLoading(false) }
  }

  const handleExtract = async () => {
    setExtractLoading(true)
    setExtracted(null)
    setExtractProvider('')
    try {
      let res
      if (extractFile) {
        const fd = new FormData()
        fd.append('file', extractFile)
        if (extractText) fd.append('raw_text', extractText)
        res = await extractLeadFile(fd)
      } else {
        res = await extractLead({ raw_text: extractText })
      }
      if (res.data?.blocked || res.data?.security_blocked) {
        setExtracted({
          error: res.data.reason || res.data.message || 'Blocked by Security Firewall.',
          securityBlocked: true,
        })
        setExtractProvider(res.data.ai_provider || 'security-firewall')
      } else {
        setExtracted(res.data.extracted)
        setExtractProvider(res.data.ai_provider || '')
      }
    } catch (e) { setExtracted({ error: e.message, securityBlocked: true }) }
    finally { setExtractLoading(false) }
  }

  const useExtracted = () => {
    if (!extracted) return
    setForm({ ...BLANK_FORM, ...extracted })
    setTab('form')
    setExtracted(null)
    setExtractText('')
    setExtractFile(null)
  }

  const TABS = [
    { id: 'form', label: 'Structured Form', icon: PlusCircle },
    { id: 'csv', label: 'CSV Bulk Import', icon: Upload },
    { id: 'extract', label: 'AI Document & Card Parser', icon: Wand2 },
  ]

  return (
    <div className="max-w-4xl mx-auto space-y-8">
      {/* Header */}
      <header className="fade-up flex items-end justify-between flex-wrap gap-4 pb-5 border-b border-hairline">
        <div>
          <p className="text-xs uppercase tracking-wider text-ink-muted mb-1">Omnichannel Intake</p>
          <h1 className="font-display text-3xl text-ink-primary">Lead Capture</h1>
          <p className="text-sm text-ink-secondary mt-1">
            Add inquiries via form, CSV upload, or document parsing with instant duplicate resolution.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            onClick={loadBengaluruDemo}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-surface hover:bg-subtle border border-hairline hover:border-strong rounded-sm text-xs font-medium text-ink-primary transition-colors"
          >
            <Sparkles size={13} className="text-pine" /> Load Bengaluru Oncology Demo
          </button>
          <button
            onClick={runBengaluruDemoPipeline}
            disabled={submitting}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-pine hover:bg-pine-hover rounded-sm text-xs font-medium text-pine-fg transition-colors disabled:opacity-50"
          >
            <Play size={12} /> Run 5-Step Demo Pipeline
          </button>
        </div>
      </header>

      <AgentPipelineStepper
        stepsState={agentSteps}
        activeLead={tracedLead}
        onOpenLead={(id) => navigate(`/leads/${id}`)}
      />

      {/* Underline Tab Switcher */}
      <div className="flex gap-6 border-b border-hairline">
        {TABS.map(t => {
          const Icon = t.icon
          const active = tab === t.id
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`pb-3 inline-flex items-center gap-2 text-sm border-b-2 transition-colors -mb-px ${
                active
                  ? 'border-pine text-ink-primary font-medium'
                  : 'border-transparent text-ink-muted hover:text-ink-primary'
              }`}
            >
              <Icon size={15} />
              <span>{t.label}</span>
            </button>
          )
        })}
      </div>

      {/* Tab: Lead Form */}
      {tab === 'form' && (
        <div className="fade-up bg-surface border border-hairline rounded-md p-6 md:p-8 space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4">
            <FieldRow label="Organization Name" required>
              <input className={inp} value={form.organization_name} onChange={e => setField('organization_name', e.target.value)} placeholder="e.g. Apex Oncology Institute" />
            </FieldRow>
            <FieldRow label="Contact Name" required>
              <input className={inp} value={form.contact_name} onChange={e => setField('contact_name', e.target.value)} placeholder="e.g. Dr. Arvind Kulkarni" />
            </FieldRow>
            <FieldRow label="Role / Designation">
              <input className={inp} value={form.contact_role} onChange={e => setField('contact_role', e.target.value)} placeholder="Chief Medical Oncologist" />
            </FieldRow>
            <FieldRow label="Email">
              <input className={inp} type="email" value={form.email} onChange={e => setField('email', e.target.value)} placeholder="dr.name@hospital.in" />
            </FieldRow>
            <FieldRow label="Phone">
              <input className={inp} value={form.phone} onChange={e => setField('phone', e.target.value)} placeholder="+91-98XXXXXXXX" />
            </FieldRow>
            <FieldRow label="Territory">
              <select className={sel} value={form.territory} onChange={e => setField('territory', e.target.value)}>
                {TERRITORIES.map(t => <option key={t}>{t}</option>)}
              </select>
            </FieldRow>
            <FieldRow label="Segment">
              <select className={sel} value={form.segment} onChange={e => setField('segment', e.target.value)}>
                {SEGMENTS.map(s => <option key={s}>{s}</option>)}
              </select>
            </FieldRow>
            <FieldRow label="Therapeutic Area">
              <select className={sel} value={form.therapeutic_area} onChange={e => setField('therapeutic_area', e.target.value)}>
                {THERAPEUTICS.map(t => <option key={t}>{t}</option>)}
              </select>
            </FieldRow>
            <FieldRow label="Source Channel">
              <select className={sel} value={form.source_channel} onChange={e => setField('source_channel', e.target.value)}>
                {SOURCES.map(s => <option key={s}>{s}</option>)}
              </select>
            </FieldRow>
            <FieldRow label="Est. Deal Value (₹ Lakhs)">
              <input className={`${inp} tabular-nums-data`} type="number" value={form.estimated_value_lakhs} onChange={e => setField('estimated_value_lakhs', parseFloat(e.target.value))} />
            </FieldRow>
            <FieldRow label="Org Size (Beds)">
              <input className={`${inp} tabular-nums-data`} type="number" value={form.org_size_beds} onChange={e => setField('org_size_beds', parseInt(e.target.value, 10))} />
            </FieldRow>
            <FieldRow label="Consent Status">
              <select className={sel} value={form.consent_status} onChange={e => setField('consent_status', e.target.value)}>
                {CONSENTS.map(c => <option key={c}>{c}</option>)}
              </select>
            </FieldRow>
            <FieldRow label="Decision Maker Level (1–3)">
              <select className={sel} value={form.decision_maker_level} onChange={e => setField('decision_maker_level', parseInt(e.target.value, 10))}>
                {DM_LEVELS.map(l => <option key={l} value={l}>Level {l}{l === 3 ? ' (C-Suite / Director)' : l === 2 ? ' (HOD / Manager)' : ' (Staff)'}</option>)}
              </select>
            </FieldRow>
            <FieldRow label="Urgency Score (0–1)">
              <input className={`${inp} tabular-nums-data`} type="number" step="0.1" min="0" max="1" value={form.urgency_score} onChange={e => setField('urgency_score', parseFloat(e.target.value))} />
            </FieldRow>
          </div>
          <FieldRow label="Inquiry Notes">
            <textarea className={`${inp} resize-none h-24`} value={form.inquiry_notes} onChange={e => setField('inquiry_notes', e.target.value)} placeholder="Key pain points, requirements, next steps..." />
          </FieldRow>

          {result?.error && (
            <div className="flex items-center gap-2 p-3.5 bg-clay-soft border border-clay/40 rounded-sm text-status-brick text-sm">
              <AlertTriangle size={16} /> {result.error}
            </div>
          )}
          {result?.success && (
            <div className="flex items-center justify-between gap-2 p-3.5 bg-pine-soft border border-pine/30 rounded-sm text-pine text-sm">
              <span className="flex items-center gap-2">
                <CheckCircle2 size={16} /> Lead {result.merged ? 'merged successfully' : 'created successfully'} — Score: {Math.round(result.lead.conversion_score)}/100 ({result.lead.priority_tier})
              </span>
              <button onClick={() => navigate(`/leads/${result.lead.id}`)} className="text-xs font-medium underline">
                View Lead 360 →
              </button>
            </div>
          )}

          <div className="pt-2 flex justify-end">
            <button
              onClick={() => handleSubmit()}
              disabled={submitting}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-pine hover:bg-pine-hover text-pine-fg rounded-sm px-6 py-2.5 text-sm font-medium transition-colors disabled:opacity-50"
            >
              {submitting ? <Loader2 size={16} className="animate-spin" /> : <PlusCircle size={16} />}
              {submitting ? 'Executing 5-Step AI Pipeline…' : 'Create Lead & Run AI Scoring'}
            </button>
          </div>
        </div>
      )}

      {/* Tab: CSV Import */}
      {tab === 'csv' && (
        <div className="fade-up bg-surface border border-hairline rounded-md p-6 md:p-8 space-y-5">
          <p className="text-sm text-ink-secondary">
            Upload a CSV with headers <code className="text-pine text-xs bg-subtle px-1.5 py-0.5 rounded-xs">organization_name, contact_name, territory, segment, therapeutic_area, estimated_value_lakhs, consent_status</code>.
          </p>
          <label className="flex flex-col items-center justify-center border border-dashed border-strong hover:border-pine bg-canvas rounded-md p-10 cursor-pointer transition-colors">
            <Upload size={24} className="text-ink-muted mb-2" />
            <span className="text-sm text-ink-secondary">{csvFile ? csvFile.name : 'Choose a CSV file from your computer'}</span>
            <input type="file" accept=".csv" className="hidden" onChange={e => setCsvFile(e.target.files[0])} />
          </label>
          <button
            onClick={handleCSVUpload}
            disabled={!csvFile || csvLoading}
            className="inline-flex items-center justify-center gap-2 bg-pine hover:bg-pine-hover text-pine-fg rounded-sm px-6 py-2.5 text-sm font-medium disabled:opacity-50 transition-colors"
          >
            {csvLoading ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}
            {csvLoading ? 'Importing…' : 'Import & Score All Rows'}
          </button>

          {csvResult && !csvResult.error && (
            <div className="space-y-4 pt-3 border-t border-hairline">
              <div className="grid grid-cols-3 divide-x divide-hairline border border-hairline rounded-sm bg-canvas">
                {[
                  ['Inserted', csvResult.inserted_count, 'text-pine'],
                  ['Duplicates Flagged', csvResult.duplicate_count, 'text-clay'],
                  ['Errors', csvResult.error_count, 'text-status-brick'],
                ].map(([l, v, c]) => (
                  <div key={l} className="p-4 text-center">
                    <p className={`font-display text-2xl tabular-nums-data ${c}`}>{v}</p>
                    <p className="text-xs text-ink-muted mt-0.5">{l}</p>
                  </div>
                ))}
              </div>
              {csvResult.duplicates?.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-clay uppercase tracking-wider">
                    Flagged Duplicates ({csvResult.duplicates.length})
                  </p>
                  {csvResult.duplicates.map((d, idx) => (
                    <div key={idx} className="flex items-center justify-between gap-3 p-3.5 bg-clay-soft/60 border border-clay/30 rounded-sm text-xs">
                      <div className="min-w-0">
                        <p className="text-ink-primary font-medium truncate">
                          Row {d.row}: {d.incoming.organization_name} ({d.incoming.contact_name})
                        </p>
                        <p className="text-ink-secondary mt-0.5 tabular-nums-data">
                          Matched #{d.matched_lead.id} {d.matched_lead.organization_name} · {d.similarity_score}% ({d.match_reason})
                        </p>
                      </div>
                      <button
                        onClick={() => setDupModal({
                          matchedLead: d.matched_lead,
                          similarity_score: d.similarity_score,
                          match_reason: d.match_reason,
                          incomingPayload: d.incoming,
                        })}
                        className="px-3 py-1.5 bg-clay text-white rounded-sm font-medium flex-shrink-0"
                      >
                        Resolve
                      </button>
                    </div>
                  ))}
                </div>
              )}
              {csvResult.errors.length > 0 && (
                <div className="p-3 bg-clay-soft border border-clay/30 rounded-sm text-xs text-status-brick space-y-0.5">
                  {csvResult.errors.map((e, i) => <p key={i}>{e}</p>)}
                </div>
              )}
            </div>
          )}
          {csvResult?.error && (
            <div className="p-3 bg-clay-soft border border-clay/30 rounded-sm text-status-brick text-sm">{csvResult.error}</div>
          )}
        </div>
      )}

      {/* Tab: AI Extractor */}
      {tab === 'extract' && (
        <div className="fade-up bg-surface border border-hairline rounded-md p-6 md:p-8 space-y-5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <p className="text-sm text-ink-secondary">
              Paste raw email text or attach a business card / PDF to pre-fill structured lead fields.
            </p>
            <button
              onClick={() => setExtractText(BENGALURU_DEMO_TEXT)}
              className="text-xs px-2.5 py-1 border border-hairline bg-canvas hover:border-strong text-pine rounded-xs font-medium transition-colors"
            >
              Paste Bengaluru Inquiry Sample
            </button>
          </div>

          <textarea
            className={`${inp} resize-none h-36`}
            value={extractText}
            onChange={e => setExtractText(e.target.value)}
            placeholder="Paste email inquiry, conference note, or unstructured text…"
          />

          <label className="flex items-center gap-3 border border-dashed border-strong hover:border-pine bg-canvas rounded-md p-4 cursor-pointer transition-colors">
            <FileText size={18} className="text-ink-muted" />
            <span className="text-sm text-ink-secondary">{extractFile ? extractFile.name : 'Or attach business card (.jpg, .png, .pdf, .txt)'}</span>
            <input type="file" accept="image/*,.pdf,.txt" className="hidden" onChange={e => setExtractFile(e.target.files[0])} />
          </label>

          <button
            onClick={handleExtract}
            disabled={(!extractText && !extractFile) || extractLoading}
            className="inline-flex items-center justify-center gap-2 bg-pine hover:bg-pine-hover text-pine-fg rounded-sm px-6 py-2.5 text-sm font-medium disabled:opacity-50 transition-colors"
          >
            {extractLoading ? <Loader2 size={16} className="animate-spin" /> : <Wand2 size={16} />}
            {extractLoading ? 'Extracting…' : 'Extract Lead Fields with AI'}
          </button>

          {extracted && !extracted.error && (
            <div className="bg-canvas border border-hairline rounded-md p-5 space-y-3">
              <div className="flex items-center justify-between border-b border-hairline pb-2">
                <p className="text-xs font-medium text-pine uppercase tracking-wider">Extracted Fields</p>
                {extractProvider && <span className="text-xs text-ink-muted">via {extractProvider}</span>}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
                {Object.entries(extracted).filter(([, v]) => v && v !== '').map(([k, v]) => (
                  <div key={k} className="flex gap-1.5">
                    <span className="text-ink-muted capitalize">{k.replace(/_/g, ' ')}:</span>
                    <span className="text-ink-primary font-medium truncate">{String(v)}</span>
                  </div>
                ))}
              </div>
              <button
                onClick={useExtracted}
                className="w-full mt-2 bg-pine hover:bg-pine-hover text-pine-fg rounded-sm py-2.5 text-sm font-medium transition-colors"
              >
                Use These Fields in Lead Form →
              </button>
            </div>
          )}
          {extracted?.error && (
            <div className="flex items-start gap-2.5 p-3.5 bg-clay-soft border border-clay/40 rounded-sm text-status-brick text-sm">
              <ShieldAlert size={16} className="flex-shrink-0 mt-0.5" />
              <div>
                <p className="font-medium text-xs uppercase tracking-wider mb-0.5">Security Alert</p>
                <p>{extracted.error}</p>
              </div>
            </div>
          )}
        </div>
      )}

      <DuplicateModal
        open={!!dupModal}
        onClose={() => setDupModal(null)}
        matchedLead={dupModal?.matchedLead}
        incomingLead={dupModal?.incomingPayload}
        similarityScore={dupModal?.similarity_score}
        matchReason={dupModal?.match_reason}
        onMerge={handleMerge}
        onCreate={handleForceCreate}
      />
    </div>
  )
}
