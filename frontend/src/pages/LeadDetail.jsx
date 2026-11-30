import React, { useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import {
  ArrowLeft, Loader2, UserCheck, Shield, ShieldOff, AlertTriangle,
  Mail, Phone, MapPin, Building2, Stethoscope, RefreshCw, Bot
} from 'lucide-react'
import {
  getLead, updateLead, getRepRecommendations, assignRep,
  getCopilotSummary, getCopilotBrief, getCopilotNBA, getCopilotEmail
} from '../api/client.js'
import ScoreExplanationChart from '../components/ScoreExplanationChart.jsx'
import { useRBAC } from '../App.jsx'

const CONSENTS = ['Opted-In', 'Pending', 'Opted-Out', 'Transactional-Only']
const STAGES = ['New', 'Qualified', 'Assigned', 'Proposal', 'Negotiation', 'Closed Won', 'Closed Lost']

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

function CopilotSection({ leadId, type, label, children }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState(null)

  const fetchers = {
    summary: () => getCopilotSummary(leadId),
    brief: () => getCopilotBrief(leadId),
    nba: () => getCopilotNBA(leadId),
  }

  const fetch = async () => {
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
        <button onClick={fetch} disabled={loading}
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
  const { role } = useRBAC()
  const consent = lead?.consent_status
  const isLocked = consent !== 'Opted-In'

  const generate = async () => {
    setLoading(true)
    try {
      const r = await getCopilotEmail(lead.id, { purpose: 'Product Introduction & Discovery', tone: 'Professional & Consultative' })
      setData(r.data)
    } catch (e) { setData({ blocked: true, compliance_reason: e.message }) }
    finally { setLoading(false) }
  }

  return (
    <div className="bg-slate-800/60 border border-slate-700/50 rounded-xl p-4">
      <div className="flex items-center justify-between mb-3">
        <span className="text-sm font-semibold text-slate-300">📧 Personalized Email Draft</span>
        <button onClick={generate} disabled={loading}
          className="flex items-center gap-1.5 text-xs bg-teal-600/20 hover:bg-teal-600/40 text-teal-400 border border-teal-600/30 rounded-lg px-2.5 py-1 transition-colors disabled:opacity-50">
          {loading ? <Loader2 size={12} className="animate-spin" /> : <Mail size={12} />}
          {loading ? 'Generating…' : 'Draft Email'}
        </button>
      </div>

      {/* Hard compliance lock banner */}
      {isLocked && (
        <div className="flex items-center gap-2 p-3 bg-red-500/10 border border-red-500/30 rounded-lg mb-3">
          <ShieldOff size={16} className="text-red-400 flex-shrink-0" />
          <p className="text-xs text-red-300">
            <strong>COMPLIANCE LOCK:</strong> Promotional email drafts are blocked — consent status is <strong>{consent}</strong>. Only <strong>Opted-In</strong> leads may receive promotional emails.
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
      {data && !data.blocked && (
        <div className="space-y-2 text-sm">
          <div className="bg-slate-700/50 rounded-lg p-3">
            <p className="text-xs text-slate-400 mb-1">Subject</p>
            <p className="text-slate-200 font-medium">{data.subject}</p>
          </div>
          <div className="bg-slate-700/50 rounded-lg p-3">
            <p className="text-xs text-slate-400 mb-1">Body</p>
            <p className="text-slate-300 whitespace-pre-line leading-relaxed text-xs">{data.body}</p>
          </div>
          <span className="text-xs text-slate-500">via {data.ai_provider}</span>
        </div>
      )}
      {!data && !loading && <p className="text-xs text-slate-500">Click Draft Email to generate a personalized B2B email.</p>}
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
  const [activeTab, setActiveTab] = useState('overview')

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
    try {
      const r = await updateLead(id, { consent_status: newConsent })
      setLead(r.data)
    } catch { }
    finally { setConsentUpdating(false) }
  }

  const handleStageChange = async (newStage) => {
    try {
      const r = await updateLead(id, { stage: newStage, days_in_stage: 1 })
      setLead(r.data)
    } catch { }
  }

  if (loading) return (
    <div className="flex items-center justify-center h-64"><Loader2 className="animate-spin text-teal-400" size={36} /></div>
  )
  if (!lead) return null

  const TABS = ['overview', 'scoring', 'assignment', 'copilot']
  const TIER_COLORS = { Hot: 'text-red-400 bg-red-500/10 border-red-500/30', Warm: 'text-amber-400 bg-amber-500/10 border-amber-500/30', Cold: 'text-blue-400 bg-blue-500/10 border-blue-500/30' }

  return (
    <div className="max-w-5xl mx-auto space-y-4">
      {/* Header */}
      <div className="flex items-start gap-3">
        <button onClick={() => navigate('/pipeline')} className="p-2 text-slate-400 hover:text-white bg-slate-800 rounded-lg">
          <ArrowLeft size={18} />
        </button>
        <div className="flex-1">
          <h1 className="text-xl font-bold text-white">{lead.organization_name}</h1>
          <p className="text-sm text-slate-400">{lead.contact_name} · {lead.contact_role}</p>
        </div>
        <div className="flex items-center gap-2">
          <span className={`text-sm font-semibold px-3 py-1.5 rounded-xl border ${TIER_COLORS[lead.priority_tier]}`}>
            {lead.priority_tier}
          </span>
          <span className="text-2xl font-bold text-white">{Math.round(lead.conversion_score)}<span className="text-sm text-slate-400">/100</span></span>
        </div>
      </div>

      {/* Tab nav */}
      <div className="flex gap-1 bg-slate-800 rounded-xl p-1">
        {TABS.map(t => (
          <button key={t} onClick={() => setActiveTab(t)}
            className={`flex-1 py-2 text-sm font-medium rounded-lg capitalize transition-all ${activeTab === t ? 'bg-teal-600 text-white' : 'text-slate-400 hover:text-white'}`}>
            {t === 'scoring' ? '🎯 XAI Score' : t === 'assignment' ? '👤 Rep Match' : t === 'copilot' ? '🤖 Copilot' : '📋 Overview'}
          </button>
        ))}
      </div>

      {/* Overview */}
      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-slate-800/60 border border-slate-700/50 rounded-xl p-4 space-y-3">
            <h2 className="text-sm font-semibold text-slate-300">Contact & Organization</h2>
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
            <div className="mt-3 pt-3 border-t border-slate-700">
              <p className="text-xs text-slate-400 mb-2">Consent Status {consentUpdating && <Loader2 size={10} className="inline animate-spin ml-1" />}</p>
              <div className="flex flex-wrap gap-1.5">
                {CONSENTS.map(c => (
                  <button key={c} onClick={() => handleConsentChange(c)}
                    className={`text-xs px-2.5 py-1 rounded-lg border transition-all ${lead.consent_status === c ? 'bg-teal-600 border-teal-500 text-white' : 'border-slate-600 text-slate-400 hover:border-teal-600'}`}>
                    {c}
                  </button>
                ))}
              </div>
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
        <div className="bg-slate-800/60 border border-slate-700/50 rounded-xl p-5">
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
        <div className="space-y-4">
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
        <div className="space-y-4">
          <CopilotSection leadId={id} type="summary" label="📋 Lead Summary & Qualification Brief" />
          <CopilotSection leadId={id} type="brief" label="🗓 Pre-Call Meeting Brief" />
          <CopilotSection leadId={id} type="nba" label="🎯 Next Best Action" />
          <EmailSection lead={lead} />
        </div>
      )}
    </div>
  )
}
