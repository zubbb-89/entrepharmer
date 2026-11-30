import React, { useEffect, useState } from 'react'
import {
  Save, RotateCcw, RefreshCw, Loader2, CheckCircle2, AlertTriangle, ShieldAlert
} from 'lucide-react'
import { getScoringConfig, updateScoringConfig, getMLMetrics, retrainML } from '../api/client.js'
import { StatusDot } from '../components/EditorialUI.jsx'
import { useRBAC } from '../App.jsx'

const SCORING_LABELS = {
  ml_propensity: { label: 'ML Propensity Score', desc: 'Predicted conversion likelihood from scikit-learn model' },
  deal_value_fit: { label: 'Deal Value Fit', desc: 'Estimated deal value in INR Lakhs vs enterprise benchmark' },
  therapeutic_demand: { label: 'Therapeutic Demand', desc: 'Strategic priority across Oncology, Biologics, Diagnostics' },
  decision_maker_authority: { label: 'Decision Maker Authority', desc: 'Stakeholder seniority (C-Suite / Medical Director / HOD)' },
  engagement_urgency: { label: 'Engagement & Urgency', desc: 'Urgency cues, touchpoints & inquiry velocity' },
  segment_fit: { label: 'Segment Fit', desc: 'Commercial fit across Hospitals, Labs, Pharmacies, Distributors' },
  compliance_readiness: { label: 'Compliance Readiness', desc: 'Opted-In consent & verified B2B contact details' },
}

const ASSIGNMENT_LABELS = {
  territory_proximity: { label: 'Territory & Proximity', desc: 'Exact city hub or regional alignment' },
  therapeutic_specialty: { label: 'Therapeutic Specialty', desc: 'Alignment with rep therapeutic focus' },
  segment_expertise: { label: 'Segment Expertise', desc: 'Experience in Hospitals, Labs, or Chains' },
  workload_headroom: { label: 'Workload Headroom', desc: 'Available capacity vs maximum threshold' },
  prior_relationship: { label: 'Prior Account Relationship', desc: 'Existing familiarity with organization' },
  win_rate: { label: 'Historical Win Rate', desc: 'Past conversion benchmark' },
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
    <section className="bg-surface border border-hairline rounded-md p-6 space-y-5">
      <div className="flex items-start justify-between gap-3 flex-wrap pb-4 border-b border-hairline">
        <div>
          <h2 className="font-display text-lg text-ink-primary">{title}</h2>
          <p className="text-xs text-ink-muted mt-0.5">{subtitle}</p>
        </div>
        <div className="flex items-center gap-2.5 tabular-nums-data">
          <StatusDot tone={isBalanced ? 'sage' : 'amber'} label={`Sum ${totalPct}%`} />
          {!disabled && !isBalanced && (
            <button
              onClick={onNormalize}
              className="text-xs px-2.5 py-1 rounded-xs bg-canvas border border-hairline hover:border-pine text-pine font-medium"
            >
              Normalize to 100%
            </button>
          )}
        </div>
      </div>

      <div className="divide-y divide-hairline">
        {Object.entries(weights).map(([key, val]) => {
          const meta = labels[key] || { label: key.replace(/_/g, ' '), desc: '' }
          return (
            <div key={key} className="py-3.5 first:pt-0 last:pb-0">
              <div className="flex items-center justify-between text-sm mb-0.5">
                <span className="font-medium text-ink-primary">{meta.label}</span>
                <span className="text-pine font-semibold tabular-nums-data">
                  {Math.round(Number(val) * 100)}%
                </span>
              </div>
              {meta.desc && <p className="text-xs text-ink-muted mb-2">{meta.desc}</p>}
              <input
                type="range"
                min="0"
                max="0.6"
                step="0.01"
                disabled={disabled}
                value={val}
                onChange={e => onChange(key, parseFloat(e.target.value))}
                className="w-full accent-pine disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed"
              />
            </div>
          )
        })}
      </div>
    </section>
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
        success: `Configuration saved and rescored ${res.data.rescored_leads} active leads across the pipeline.`,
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
        <Loader2 className="animate-spin text-pine" size={28} />
      </div>
    )
  }

  return (
    <div className="max-w-5xl mx-auto space-y-8">
      <header className="fade-up flex items-end justify-between flex-wrap gap-3 pb-5 border-b border-hairline">
        <div>
          <p className="text-xs uppercase tracking-wider text-ink-muted mb-1">Model Governance</p>
          <h1 className="font-display text-3xl text-ink-primary">Scoring &amp; Assignment Configuration</h1>
          <p className="text-sm text-ink-secondary mt-1">
            Adjust 7-factor qualification weights, 6-factor rep matching weights &amp; deduplication sensitivity.
          </p>
        </div>
        {updatedAt && (
          <span className="text-xs text-ink-muted tabular-nums-data">
            Updated {new Date(updatedAt).toLocaleString()}
          </span>
        )}
      </header>

      {!isManager && (
        <div className="flex items-center gap-3 p-4 bg-clay-soft border border-clay/30 rounded-sm text-status-brick text-sm">
          <ShieldAlert size={17} className="flex-shrink-0" />
          <div>
            <strong>RBAC Restricted:</strong> Viewing as <strong>{role}</strong>. Weight tuning and model retraining require <strong>Sales Manager</strong> access.
          </div>
        </div>
      )}

      {feedback?.error && (
        <div className="flex items-center gap-2 p-3.5 bg-clay-soft border border-clay/30 rounded-sm text-status-brick text-sm">
          <AlertTriangle size={16} /> {feedback.error}
        </div>
      )}
      {feedback?.success && (
        <div className="flex items-center gap-2 p-3.5 bg-pine-soft border border-pine/30 rounded-sm text-pine text-sm">
          <CheckCircle2 size={16} /> {feedback.success}
        </div>
      )}

      <div className="fade-up stagger-1 grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <WeightSection
          title="7-Parameter Qualification Weights"
          subtitle="Controls how AI conversion scores (0–100) are weighted"
          weights={scoringWeights}
          labels={SCORING_LABELS}
          disabled={!isManager}
          onChange={(k, v) => setScoringWeights(prev => ({ ...prev, [k]: v }))}
          onNormalize={() => setScoringWeights(normalizeMap(scoringWeights))}
        />

        <div className="space-y-6">
          <WeightSection
            title="6-Factor Smart Rep Weights"
            subtitle="Controls Top-3 matching & workload balancing"
            weights={assignmentWeights}
            labels={ASSIGNMENT_LABELS}
            disabled={!isManager}
            onChange={(k, v) => setAssignmentWeights(prev => ({ ...prev, [k]: v }))}
            onNormalize={() => setAssignmentWeights(normalizeMap(assignmentWeights))}
          />

          <div className="bg-surface border border-hairline rounded-md p-6 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-base text-ink-primary">Fuzzy Deduplication Threshold</h2>
                <p className="text-xs text-ink-muted">Minimum RapidFuzz similarity % before flagging duplicate leads</p>
              </div>
              <span className="font-display text-xl text-pine tabular-nums-data">{dupThreshold}%</span>
            </div>
            <input
              type="range"
              min="50"
              max="100"
              step="1"
              disabled={!isManager}
              value={dupThreshold}
              onChange={e => setDupThreshold(parseInt(e.target.value, 10))}
              className="w-full accent-pine disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed"
            />
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          onClick={handleSave}
          disabled={!isManager || saving}
          className="inline-flex items-center gap-2 px-5 py-2.5 bg-pine hover:bg-pine-hover text-pine-fg rounded-sm font-medium text-sm transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
          {saving ? 'Saving & Rescoring…' : 'Save Weights & Recalculate All Leads'}
        </button>

        <button
          onClick={handleReset}
          disabled={!isManager}
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-surface hover:bg-subtle border border-hairline hover:border-strong text-ink-secondary rounded-sm text-sm font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <RotateCcw size={14} /> Reset Defaults
        </button>
      </div>

      {mlMetrics && (
        <section className="fade-up stagger-2 border-t border-hairline pt-6 space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div>
              <h2 className="font-display text-lg text-ink-primary">Scikit-Learn Conversion Model Telemetry</h2>
              <p className="text-xs text-ink-muted tabular-nums-data">
                {mlMetrics.model_type} · {mlMetrics.training_samples} train / {mlMetrics.test_samples} test ({mlMetrics.total_samples} total rows)
              </p>
            </div>
            <button
              onClick={handleRetrain}
              disabled={!isManager || retraining}
              className="inline-flex items-center gap-2 px-3.5 py-2 bg-surface hover:bg-subtle text-pine border border-hairline hover:border-pine rounded-sm text-xs font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {retraining ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
              {retraining ? 'Retraining…' : 'Retrain ML Model'}
            </button>
          </div>

          <div className="bg-surface border border-hairline rounded-md grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-hairline tabular-nums-data">
            {[
              ['Accuracy', `${(mlMetrics.accuracy * 100).toFixed(1)}%`],
              ['ROC-AUC', mlMetrics.roc_auc?.toFixed(3)],
              ['Precision', mlMetrics.precision?.toFixed(3)],
              ['Recall', mlMetrics.recall?.toFixed(3)],
              ['F1 Score', mlMetrics.f1?.toFixed(3)],
            ].map(([label, val]) => (
              <div key={label} className="p-4 text-center">
                <p className="text-xs text-ink-muted">{label}</p>
                <p className="font-display text-xl text-ink-primary mt-1">{val}</p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
