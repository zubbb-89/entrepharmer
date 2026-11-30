import React, { useEffect, useState } from 'react'
import {
  Users, MapPin, Award, Briefcase, Loader2, CheckCircle, AlertTriangle, Edit3, Save, X, ShieldAlert, Scale
} from 'lucide-react'
import { getReps, updateRep, rebalanceReps } from '../api/client.js'
import { useRBAC } from '../App.jsx'

const AVAILABILITY_OPTIONS = ['Available', 'Busy', 'On Leave']

const STATUS_BADGE = {
  'Available': 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30',
  'Busy': 'bg-amber-500/20 text-amber-400 border border-amber-500/30',
  'On Leave': 'bg-red-500/20 text-red-400 border border-red-500/30',
}

export default function Representatives() {
  const { role } = useRBAC()
  const isManager = role === 'Sales Manager'

  const [reps, setReps] = useState([])
  const [loading, setLoading] = useState(true)
  const [filterTerritory, setFilterTerritory] = useState('')
  const [filterStatus, setFilterStatus] = useState('')
  const [editingId, setEditingId] = useState(null)
  const [editAvail, setEditAvail] = useState('Available')
  const [editCap, setEditCap] = useState(12)
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState(null)
  const [rebalancePreview, setRebalancePreview] = useState(null)
  const [rebalancing, setRebalancing] = useState(false)

  const load = async () => {
    setLoading(true)
    try {
      const res = await getReps()
      setReps(res.data || [])
    } catch (e) {
      setFeedback({ error: e.message })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  const startEdit = (rep) => {
    if (!isManager) {
      setFeedback({ error: 'RBAC Restricted: Only Sales Managers can modify representative capacity or availability.' })
      return
    }
    setEditingId(rep.id)
    setEditAvail(rep.availability_status)
    setEditCap(rep.max_capacity)
    setFeedback(null)
  }

  const saveEdit = async (repId) => {
    setSaving(true)
    setFeedback(null)
    try {
      const res = await updateRep(repId, {
        availability_status: editAvail,
        max_capacity: Math.max(1, parseInt(editCap, 10) || 10),
      })
      setReps(prev => prev.map(r => (r.id === repId ? res.data : r)))
      setEditingId(null)
      setFeedback({ success: `Updated ${res.data.name} (${res.data.availability_status}, capacity ${res.data.max_capacity}).` })
    } catch (e) {
      setFeedback({ error: e.message })
    } finally {
      setSaving(false)
    }
  }

  const handlePreviewRebalance = async () => {
    if (!isManager) {
      setFeedback({ error: 'RBAC Restricted: Only Sales Managers can rebalance territories.' })
      return
    }
    setRebalancing(true)
    setFeedback(null)
    try {
      const res = await rebalanceReps({ threshold_pct: 85, dry_run: true })
      setRebalancePreview(res.data)
      if (res.data.moves_count === 0) {
        setFeedback({ success: 'All territories are balanced (no overloaded reps > 85% with eligible moves).' })
      }
    } catch (e) {
      setFeedback({ error: e.message })
    } finally {
      setRebalancing(false)
    }
  }

  const handleApplyRebalance = async () => {
    setRebalancing(true)
    setFeedback(null)
    try {
      const res = await rebalanceReps({ threshold_pct: 85, dry_run: false })
      setRebalancePreview(null)
      await load()
      setFeedback({
        success: `Rebalanced ${res.data.moves_count} active lead(s) away from overloaded territories and logged audit events.`,
      })
    } catch (e) {
      setFeedback({ error: e.message })
    } finally {
      setRebalancing(false)
    }
  }

  const territories = [...new Set(reps.map(r => r.territory))]
  const filtered = reps.filter(r => {
    if (filterTerritory && r.territory !== filterTerritory) return false
    if (filterStatus && r.availability_status !== filterStatus) return false
    return true
  })

  const totalActive = reps.reduce((s, r) => s + (r.active_leads || 0), 0)
  const totalCapacity = reps.reduce((s, r) => s + (r.max_capacity || 0), 0)
  const availableCount = reps.filter(r => r.availability_status === 'Available').length

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="animate-spin text-teal-400" size={36} />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Sales Representatives</h1>
          <p className="text-sm text-slate-400">
            Territory coverage, therapeutic specialties, win rates &amp; live workload balancing
          </p>
        </div>
        {isManager ? (
          <button
            onClick={handlePreviewRebalance}
            disabled={rebalancing}
            className="flex items-center gap-2 px-4 py-2 bg-teal-600 hover:bg-teal-500 text-white rounded-xl text-xs font-semibold transition-colors disabled:opacity-50"
          >
            {rebalancing ? <Loader2 size={14} className="animate-spin" /> : <Scale size={14} />}
            Auto-Rebalance Overloaded Territories
          </button>
        ) : (
          <div className="flex items-center gap-2 px-3 py-1.5 bg-amber-500/10 border border-amber-500/30 rounded-lg text-xs text-amber-300">
            <ShieldAlert size={14} /> Read-Only Mode ({role})
          </div>
        )}
      </div>

      {/* Rebalance Preview Banner */}
      {rebalancePreview && rebalancePreview.moves_count > 0 && (
        <div className="bg-slate-900 border border-teal-500/40 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <h2 className="text-sm font-bold text-teal-300">
                Workload Rebalance Preview ({rebalancePreview.moves_count} move{rebalancePreview.moves_count > 1 ? 's' : ''} proposed)
              </h2>
              <p className="text-xs text-slate-400">
                Detected {rebalancePreview.overloaded_reps_count} rep(s) exceeding {rebalancePreview.threshold_pct}% capacity.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={handleApplyRebalance}
                disabled={rebalancing}
                className="px-3.5 py-1.5 bg-teal-600 hover:bg-teal-500 text-white rounded-lg text-xs font-semibold disabled:opacity-50"
              >
                {rebalancing ? 'Applying…' : 'Confirm & Apply Rebalance'}
              </button>
              <button
                onClick={() => setRebalancePreview(null)}
                className="px-3 py-1.5 bg-slate-700 hover:bg-slate-600 text-slate-300 rounded-lg text-xs"
              >
                Cancel
              </button>
            </div>
          </div>
          <div className="space-y-2">
            {rebalancePreview.moves.map(m => (
              <div key={m.lead_id} className="p-2.5 bg-slate-800 rounded-lg text-xs flex items-center justify-between flex-wrap gap-2">
                <div>
                  <span className="font-semibold text-white">{m.organization_name}</span>
                  <span className="text-slate-400 ml-2">({m.territory} · {m.therapeutic_area} · {m.stage})</span>
                </div>
                <div className="text-teal-300 font-medium">
                  {m.from_rep_name} ({m.from_utilization_pct}%) → {m.to_rep_name} ({m.to_utilization_pct}%)
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-slate-800/60 border border-slate-700/50 rounded-xl p-4">
          <p className="text-xs text-slate-400">Total Representatives</p>
          <p className="text-xl font-bold text-white mt-1">{reps.length}</p>
        </div>
        <div className="bg-slate-800/60 border border-slate-700/50 rounded-xl p-4">
          <p className="text-xs text-slate-400">Available Now</p>
          <p className="text-xl font-bold text-emerald-400 mt-1">{availableCount}</p>
        </div>
        <div className="bg-slate-800/60 border border-slate-700/50 rounded-xl p-4">
          <p className="text-xs text-slate-400">Assigned Workload</p>
          <p className="text-xl font-bold text-teal-400 mt-1">{totalActive} / {totalCapacity}</p>
        </div>
        <div className="bg-slate-800/60 border border-slate-700/50 rounded-xl p-4">
          <p className="text-xs text-slate-400">Avg Team Win Rate</p>
          <p className="text-xl font-bold text-white mt-1">
            {reps.length ? `${Math.round((reps.reduce((s, r) => s + (r.win_rate || 0), 0) / reps.length) * 100)}%` : '0%'}
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-3 items-center">
        <select
          value={filterTerritory}
          onChange={e => setFilterTerritory(e.target.value)}
          className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-300 focus:outline-none focus:border-teal-500"
        >
          <option value="">All Territories</option>
          {territories.map(t => <option key={t} value={t}>{t}</option>)}
        </select>
        <select
          value={filterStatus}
          onChange={e => setFilterStatus(e.target.value)}
          className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-300 focus:outline-none focus:border-teal-500"
        >
          <option value="">All Availability</option>
          {AVAILABILITY_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>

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

      {/* Rep Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filtered.map(rep => {
          const cap = Math.max(1, rep.max_capacity || 1)
          const utilPct = Math.round(((rep.active_leads || 0) / cap) * 100)
          const barColor = utilPct >= 90 ? 'bg-red-500' : utilPct >= 70 ? 'bg-amber-500' : 'bg-teal-500'
          const isEditing = editingId === rep.id

          return (
            <div key={rep.id} className="bg-slate-800/60 border border-slate-700/50 rounded-xl p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-base font-bold text-white">{rep.name}</h2>
                    <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${STATUS_BADGE[rep.availability_status] || 'bg-slate-700 text-slate-300'}`}>
                      {rep.availability_status}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">{rep.email}</p>
                  <p className="text-xs text-teal-400 mt-1 flex items-center gap-1">
                    <MapPin size={12} /> {rep.territory} · {rep.region} Region
                  </p>
                </div>

                <div className="text-right">
                  <div className="flex items-center gap-1 justify-end text-emerald-400 font-bold text-lg">
                    <Award size={16} />
                    <span>{Math.round((rep.win_rate || 0) * 100)}%</span>
                  </div>
                  <p className="text-xs text-slate-500">Win Rate</p>
                </div>
              </div>

              {/* Workload Bar */}
              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="text-slate-400 flex items-center gap-1">
                    <Briefcase size={12} /> Active Pipeline Workload
                  </span>
                  <span className={utilPct >= 90 ? 'text-red-400 font-semibold' : 'text-slate-300'}>
                    {rep.active_leads} / {rep.max_capacity} leads ({utilPct}%)
                  </span>
                </div>
                <div className="h-2.5 bg-slate-700 rounded-full overflow-hidden">
                  <div className={`h-full rounded-full transition-all ${barColor}`} style={{ width: `${Math.min(100, utilPct)}%` }} />
                </div>
              </div>

              {/* Specialties & Segments */}
              <div className="space-y-2">
                <div>
                  <p className="text-xs text-slate-500 mb-1">Therapeutic Specialties</p>
                  <div className="flex flex-wrap gap-1.5">
                    {(rep.therapeutic_specialties || []).map(sp => (
                      <span key={sp} className="text-xs px-2 py-0.5 rounded-md bg-teal-600/15 text-teal-300 border border-teal-600/30">
                        {sp}
                      </span>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="text-xs text-slate-500 mb-1">Segment Expertise</p>
                  <div className="flex flex-wrap gap-1.5">
                    {(rep.segment_expertise || []).map(seg => (
                      <span key={seg} className="text-xs px-2 py-0.5 rounded-md bg-slate-700 text-slate-300">
                        {seg}
                      </span>
                    ))}
                  </div>
                </div>
                {(rep.familiar_accounts || []).length > 0 && (
                  <p className="text-xs text-slate-400">
                    <span className="text-slate-500">Familiar Accounts: </span>
                    {rep.familiar_accounts.join(', ')}
                  </p>
                )}
              </div>

              {/* Manager Controls */}
              {isEditing ? (
                <div className="pt-3 border-t border-slate-700/50 flex flex-wrap items-center gap-2">
                  <select
                    value={editAvail}
                    onChange={e => setEditAvail(e.target.value)}
                    className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-teal-500"
                  >
                    {AVAILABILITY_OPTIONS.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                  </select>
                  <label className="text-xs text-slate-400 flex items-center gap-1.5">
                    Max Cap:
                    <input
                      type="number"
                      min="1"
                      max="50"
                      value={editCap}
                      onChange={e => setEditCap(e.target.value)}
                      className="w-16 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-teal-500"
                    />
                  </label>
                  <div className="ml-auto flex items-center gap-1.5">
                    <button
                      onClick={() => saveEdit(rep.id)}
                      disabled={saving}
                      className="flex items-center gap-1 px-2.5 py-1.5 bg-teal-600 hover:bg-teal-500 text-white rounded-lg text-xs font-medium disabled:opacity-50"
                    >
                      {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} Save
                    </button>
                    <button
                      onClick={() => setEditingId(null)}
                      className="p-1.5 bg-slate-700 hover:bg-slate-600 text-slate-300 rounded-lg"
                    >
                      <X size={12} />
                    </button>
                  </div>
                </div>
              ) : (
                isManager && (
                  <div className="pt-2 border-t border-slate-700/50 flex justify-end">
                    <button
                      onClick={() => startEdit(rep)}
                      className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-teal-400 transition-colors"
                    >
                      <Edit3 size={12} /> Adjust Availability / Capacity
                    </button>
                  </div>
                )
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
