import React, { useEffect, useState } from 'react'
import {
  Settings, Sliders, Save, RotateCcw, RefreshCw, Loader2, CheckCircle, AlertTriangle, ShieldAlert, Cpu
} from 'lucide-react'
import { getScoringConfig, updateScoringConfig, getMLMetrics, retrainML } from '../api/client.js'
import { useRBAC } from '../App.jsx'

const SCORING_LABELS = {
  ml_propensity: { label: 'ML Propensity Score', desc: 'Predicted conversion probability from scikit-learn model' },
  deal_value_fit: { label: 'Deal Value Fit', desc: 'Estimated deal size in INR Lakhs vs segment benchmark' },
  therapeutic_demand: { label: 'Therapeutic Demand', desc: 'Strategic priority of Oncology, Biologics, Diagnostics, etc.' },
  decision_maker_authority: { label: 'Decision Maker Authority', desc: 'Seniority of contact (C-Suite / Medical Director / HOD)' },
  engagement_urgency: { label: 'Engagement & Urgency', desc: 'Urgency signals, touchpoints & inquiry responsiveness' },
  segment_fit: { label: 'Segment Fit', desc: 'Commercial fit across Hospitals, Labs, Pharmacies, Distributors' },
  compliance_readiness: { label: 'Compliance Readiness', desc: 'Opted-In consent & verified B2B contact details' },
}

const ASSIGNMENT_LABELS = {
  territory_proximity: { label: 'Territory & Proximity', desc: 'Exact city or regional hub match' },
  therapeutic_specialty: { label: 'Therapeutic Specialty', desc: 'Alignment with rep therapeutic focus' },
  segment_expertise: { label: 'Segment Expertise', desc: 'Track record in Hospitals, Labs, or Chains' },
  workload_headroom: { label: 'Workload Headroom', desc: 'Open capacity vs max lead threshold & availability' },
  prior_relationship: { label: 'Prior Account Relationship', desc: 'Existing familiarity with organization' },
  win_rate: { label: 'Historical Win Rate', desc: 'Past conversion performance' },
}

const DEFAULT_SCORING = {
  ml_propensity: 0.30,
  deal_value_fit: 0.15,
  therapeutic_demand: 0.15,
  decision_maker_authority: 0.12,
  engagement_urgency: 0.12,
  segment_fit: 0.08,
  compliance_readiness: 0.08,
}

const DEFAULT_ASSIGNMENT = {
  territory_proximity: 0.25,
  therapeutic_specialty: 0.25,
  segment_expertise: 0.15,
  workload_headroom: 0.15,
  prior_relationship: 0.10,
  win_rate: 0.10,
}

function WeightSection({ title, subtitle, weights, labels, disabled, onChange, onNormalize }) {
  const total = Object.values(weights).reduce((s, v) => s + Number(v || 0), 0)
  const totalPct = Math.round(total * 100)
  const isBalanced = Math.abs(total - 1.0) <= 0.02

  return (
    <div className="bg-slate-800/60 border border-slate-700/50 rounded-xl p-5 space-y-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <Sliders size={16} className="text-teal-400" /> {title}
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">{subtitle}</p>
        </div>
        <div className="flex items-center gap-2">
          <span className={`text-xs px-2.5 py-1 rounded-full font-semibold ${isBalanced ? 'bg-emerald-500/20 text-emerald-400' : 'bg-amber-500/20 text-amber-400'}`}>
            Sum: {totalPct}%
          </span>
          {!disabled && !isBalanced && (
            <button
              onClick={onNormalize}
              className="text-xs px-2.5 py-1 rounded-lg bg-slate-700 hover:bg-slate-600 text-teal-300 transition-colors"
            >
              Normalize to 100%
            </button>
          )}
        </div>
      </div>

      <div className="space-y-3">
        {Object.entries(weights).map(([key, val]) => {
          const meta = labels[key] || { label: key.replace(/_/g, ' '), desc: '' }
          return (
            <div key={key} className="bg-slate-900/50 border border-slate-700/40 rounded-lg p-3">
              <div className="flex items-center justify-between text-sm mb-1">
                <span className="font-medium text-slate-200">{meta.label}</span>
                <span className="text-teal-400 font-bold">{Math.round(Number(val) * 100)}%</span>
              </div>
              {meta.desc && <p className="text-xs text-slate-500 mb-2">{meta.desc}</p>}
              <input
                type="range"
                min="0"
                max="0.6"
                step="0.01"
                disabled={disabled}
                value={val}
                onChange={e => onChange(key, parseFloat(e.target.value))}
                className="w-full accent-teal-500 disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
              />
            </div>
          )
        })}
      </div>
    </div>
  )
}

export default function ScoringConfig() {
  const { role } = useRBAC()
  const isManager = role === 'Sales Manager'

  const [scoringWeights, setScoringWeights] = useState(DEFAULT_SCORING)
  const [assignmentWeights, setAssignmentWeights] = useState(DEFAULT_ASSIGNMENT)
  const [dupThreshold, setDupThreshold] = useState(75)
  const [updatedAt, setUpdatedAt] = useState('')
  const [mlMetrics, setMlMetrics] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [retraining, setRetraining] = useState(false)
  const [feedback, setFeedback] = useState(null)

  const load = async () => {
    setLoading(true)
    try {
      const [cfgRes, mlRes] = await Promise.all([getScoringConfig(), getMLMetrics()])
      setScoringWeights(cfgRes.data.scoring_weights || DEFAULT_SCORING)
      setAssignmentWeights(cfgRes.data.assignment_weights || DEFAULT_ASSIGNMENT)
      setDupThreshold(cfgRes.data.duplicate_threshold ?? 75)
      setUpdatedAt(cfgRes.data.updated_at || '')
      setMlMetrics(mlRes.data)
    } catch (e) {
      setFeedback({ error: e.message })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  const normalizeMap = (map) => {
    const entries = Object.entries(map)
    const sum = entries.reduce((s, [, v]) => s + Number(v || 0), 0) || 1
    const normalized = {}
    entries.forEach(([k, v]) => {
      normalized[k] = Math.round((Number(v || 0) / sum) * 100) / 100
    })
    return normalized
  }

  const handleSave = async () => {
    if (!isManager) {
      setFeedback({ error: 'RBAC Restricted: Sales Representatives cannot modify scoring configuration.' })
      return
    }
    setSaving(true)
    setFeedback(null)
    try {
      const res = await updateScoringConfig({
        scoring_weights: scoringWeights,
        assignment_weights: assignmentWeights,
        duplicate_threshold: parseInt(dupThreshold, 10),
      })
      setFeedback({
        success: `Configuration saved! Rescored ${res.data.rescored_leads} active leads across the pipeline.`,
      })
      setUpdatedAt(new Date().toISOString())
    } catch (e) {
      setFeedback({ error: e.message })
    } finally {
      setSaving(false)
    }
  }

  const handleReset = () => {
    if (!isManager) return
    setScoringWeights({ ...DEFAULT_SCORING })
    setAssignmentWeights({ ...DEFAULT_ASSIGNMENT })
    setDupThreshold(75)
    setFeedback(null)
  }

  const handleRetrain = async () => {
    if (!isManager) {
      setFeedback({ error: 'RBAC Restricted: Only Sales Managers can retrain the ML scoring model.' })
      return
    }
    setRetraining(true)
    setFeedback(null)
    try {
      const res = await retrainML()
      setMlMetrics(res.data.metrics)
      setFeedback({
        success: `ML model retrained (${(res.data.metrics.accuracy * 100).toFixed(1)}% accuracy) and rescored ${res.data.rescored_leads} leads.`,
      })
    } catch (e) {
      setFeedback({ error: e.message })
    } finally {
      setRetraining(false)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="animate-spin text-teal-400" size={36} />
      </div>
    )
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Settings size={24} className="text-teal-400" /> Scoring &amp; Assignment Configuration
          </h1>
          <p className="text-sm text-slate-400">
            Tune live Explainable AI qualification weights, 6-factor rep matching weights &amp; deduplication sensitivity
          </p>
        </div>
        {updatedAt && (
          <span className="text-xs text-slate-500">Last updated: {new Date(updatedAt).toLocaleString()}</span>
        )}
      </div>

      {!isManager && (
        <div className="flex items-center gap-3 p-4 bg-amber-500/10 border border-amber-500/30 rounded-xl text-amber-300 text-sm">
          <ShieldAlert size={18} className="flex-shrink-0" />
          <div>
            <strong>RBAC Permission Restricted:</strong> You are viewing as <strong>{role}</strong>. Weight tuning, lead rescoring, and ML model retraining are restricted to <strong>Sales Manager</strong>.
          </div>
        </div>
      )}

      {feedback?.error && (
        <div className="flex items-center gap-2 p-3 bg-red-500/10 border border-red-500/30 rounded-lg text-red-400 text-sm">
          <AlertTriangle size={16} /> {feedback.error}
        </div>
      )}
      {feedback?.success && (
        <div className="flex items-center gap-2 p-3 bg-teal-500/10 border border-teal-500/30 rounded-lg text-teal-400 text-sm">
          <CheckCircle size={16} /> {feedback.success}
        </div>
      )}

      {/* Sliders Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <WeightSection
          title="7-Parameter Lead Qualification Weights"
          subtitle="Controls how AI conversion scores (0–100) are weighted"
          weights={scoringWeights}
          labels={SCORING_LABELS}
          disabled={!isManager}
          onChange={(k, v) => setScoringWeights(prev => ({ ...prev, [k]: v }))}
          onNormalize={() => setScoringWeights(normalizeMap(scoringWeights))}
        />

        <div className="space-y-6">
          <WeightSection
            title="6-Factor Smart Rep Assignment Weights"
            subtitle="Controls Top-3 Sales Rep matching and workload balancing"
            weights={assignmentWeights}
            labels={ASSIGNMENT_LABELS}
            disabled={!isManager}
            onChange={(k, v) => setAssignmentWeights(prev => ({ ...prev, [k]: v }))}
            onNormalize={() => setAssignmentWeights(normalizeMap(assignmentWeights))}
          />

          {/* Duplicate Threshold */}
          <div className="bg-slate-800/60 border border-slate-700/50 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-white">Fuzzy Deduplication Threshold</h2>
                <p className="text-xs text-slate-400">Minimum RapidFuzz similarity % required to flag duplicate leads</p>
              </div>
              <span className="text-lg font-bold text-teal-400">{dupThreshold}%</span>
            </div>
            <input
              type="range"
              min="50"
              max="100"
              step="1"
              disabled={!isManager}
              value={dupThreshold}
              onChange={e => setDupThreshold(parseInt(e.target.value, 10))}
              className="w-full accent-teal-500 disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
            />
          </div>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="flex flex-wrap items-center gap-3">
        <button
          onClick={handleSave}
          disabled={!isManager || saving}
          className="flex items-center gap-2 px-5 py-3 bg-teal-600 hover:bg-teal-500 text-white rounded-xl font-semibold text-sm transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
          {saving ? 'Saving & Rescoring…' : 'Save Weights & Recalculate All Leads'}
        </button>

        <button
          onClick={handleReset}
          disabled={!isManager}
          className="flex items-center gap-2 px-4 py-3 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 rounded-xl text-sm font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <RotateCcw size={16} /> Reset Defaults
        </button>
      </div>

      {/* ML Engine Diagnostics */}
      {mlMetrics && (
        <div className="bg-slate-800/60 border border-slate-700/50 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div>
              <h2 className="text-base font-semibold text-white flex items-center gap-2">
                <Cpu size={18} className="text-teal-400" /> Scikit-Learn Conversion Model Telemetry
              </h2>
              <p className="text-xs text-slate-400">{mlMetrics.model_type} · {mlMetrics.total_samples} historical records</p>
            </div>
            <button
              onClick={handleRetrain}
              disabled={!isManager || retraining}
              className="flex items-center gap-2 px-3.5 py-2 bg-slate-700 hover:bg-slate-600 text-teal-300 border border-teal-600/30 rounded-lg text-xs font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {retraining ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
              {retraining ? 'Retraining…' : 'Retrain ML Model'}
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {[
              ['Accuracy', `${(mlMetrics.accuracy * 100).toFixed(1)}%`],
              ['ROC-AUC', mlMetrics.roc_auc?.toFixed(3)],
              ['Precision', mlMetrics.precision?.toFixed(3)],
              ['Recall', mlMetrics.recall?.toFixed(3)],
              ['F1 Score', mlMetrics.f1?.toFixed(3)],
            ].map(([label, val]) => (
              <div key={label} className="bg-slate-900/50 rounded-lg p-3 text-center border border-slate-700/40">
                <p className="text-xs text-slate-400">{label}</p>
                <p className="text-base font-bold text-white mt-0.5">{val}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
