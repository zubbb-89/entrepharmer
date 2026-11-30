import React, { useEffect, useRef, useState } from 'react'
import {
  Loader2, CheckCircle2, AlertTriangle, Edit3, Save, X, ShieldAlert, Scale,
  ChevronLeft, ChevronRight
} from 'lucide-react'
import { getReps, updateRep, rebalanceReps } from '../api/client.js'
import { useRBAC } from '../App.jsx'
import { EmptyStateIllustration, StatusDot } from '../components/EditorialUI.jsx'

const AVAILABILITY_OPTIONS = ['Available', 'Busy', 'On Leave']

const STATUS_TONE = {
  'Available': 'sage',
  'Busy': 'amber',
  'On Leave': 'brick',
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

  const carouselRef = useRef(null)
  const dragState = useRef({ active: false, startX: 0, scrollLeft: 0 })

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

  const scrollTrack = (dir) => {
    if (!carouselRef.current) return
    carouselRef.current.scrollBy({ left: dir * 360, behavior: 'smooth' })
  }

  const onDragStart = (e) => {
    if (!carouselRef.current) return
    dragState.current = {
      active: true,
      startX: e.pageX - carouselRef.current.offsetLeft,
      scrollLeft: carouselRef.current.scrollLeft,
    }
  }
  const onDragMove = (e) => {
    if (!dragState.current.active || !carouselRef.current) return
    const x = e.pageX - carouselRef.current.offsetLeft
    carouselRef.current.scrollLeft = dragState.current.scrollLeft - (x - dragState.current.startX)
  }
  const onDragEnd = () => { dragState.current.active = false }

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
        setFeedback({ success: 'All territories are balanced — no rep exceeds 85% capacity with eligible moves.' })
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
        success: `Rebalanced ${res.data.moves_count} active lead(s) to available specialists and recorded audit logs.`,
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
  const avgWin = reps.length
    ? Math.round((reps.reduce((s, r) => s + (r.win_rate || 0), 0) / reps.length) * 100)
    : 0

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="animate-spin text-pine" size={28} />
      </div>
    )
  }

  return (
    <div className="space-y-8">
      {/* Header */}
      <header className="fade-up flex items-end justify-between flex-wrap gap-4 pb-5 border-b border-hairline">
        <div>
          <p className="text-xs uppercase tracking-wider text-ink-muted mb-1">Field Commercial Team</p>
          <h1 className="font-display text-3xl text-ink-primary">Representatives</h1>
          <p className="text-sm text-ink-secondary mt-1">
            Territory coverage, therapeutic depth, historical win rates &amp; live capacity balancing.
          </p>
        </div>

        {isManager ? (
          <button
            onClick={handlePreviewRebalance}
            disabled={rebalancing}
            className="inline-flex items-center gap-2 px-4 py-2 bg-pine hover:bg-pine-hover text-pine-fg rounded-sm text-xs font-medium transition-colors disabled:opacity-50"
          >
            {rebalancing ? <Loader2 size={14} className="animate-spin" /> : <Scale size={14} />}
            Auto-Rebalance Overloaded Reps
          </button>
        ) : (
          <div className="inline-flex items-center gap-2 px-3 py-1.5 bg-clay-soft border border-clay/30 rounded-sm text-xs text-status-brick">
            <ShieldAlert size={14} /> Read-Only Mode ({role})
          </div>
        )}
      </header>

      {/* Rebalance Preview */}
      {rebalancePreview && rebalancePreview.moves_count > 0 && (
        <div className="fade-up bg-surface border border-pine/40 rounded-md p-5 space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div>
              <h2 className="font-display text-lg text-ink-primary">
                Workload Rebalance Preview ({rebalancePreview.moves_count} move{rebalancePreview.moves_count > 1 ? 's' : ''})
              </h2>
              <p className="text-xs text-ink-secondary">
                Detected {rebalancePreview.overloaded_reps_count} representative(s) above {rebalancePreview.threshold_pct}% load.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={handleApplyRebalance}
                disabled={rebalancing}
                className="px-4 py-2 bg-pine hover:bg-pine-hover text-pine-fg rounded-sm text-xs font-medium disabled:opacity-50"
              >
                {rebalancing ? 'Applying…' : 'Confirm & Apply Rebalance'}
              </button>
              <button
                onClick={() => setRebalancePreview(null)}
                className="px-3 py-2 bg-canvas border border-hairline hover:border-strong text-ink-secondary rounded-sm text-xs"
              >
                Cancel
              </button>
            </div>
          </div>
          <div className="divide-y divide-hairline border-t border-hairline tabular-nums-data">
            {rebalancePreview.moves.map(m => (
              <div key={m.lead_id} className="py-2.5 text-xs flex items-center justify-between flex-wrap gap-2">
                <div>
                  <span className="font-medium text-ink-primary">{m.organization_name}</span>
                  <span className="text-ink-muted ml-2">({m.territory} · {m.therapeutic_area} · {m.stage})</span>
                </div>
                <div className="text-pine font-medium">
                  {m.from_rep_name} ({m.from_utilization_pct}%) → {m.to_rep_name} ({m.to_utilization_pct}%)
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Hairline Summary Strip */}
      <div className="fade-up stagger-1 bg-surface border border-hairline rounded-md grid grid-cols-2 md:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-hairline tabular-nums-data">
        <div className="p-4">
          <p className="text-xs text-ink-muted">Total Representatives</p>
          <p className="font-display text-2xl text-ink-primary mt-1">{reps.length}</p>
        </div>
        <div className="p-4">
          <p className="text-xs text-ink-muted">Available Now</p>
          <p className="font-display text-2xl text-status-sage mt-1">{availableCount}</p>
        </div>
        <div className="p-4">
          <p className="text-xs text-ink-muted">Assigned Workload</p>
          <p className="font-display text-2xl text-pine mt-1">{totalActive} / {totalCapacity}</p>
        </div>
        <div className="p-4">
          <p className="text-xs text-ink-muted">Avg Team Win Rate</p>
          <p className="font-display text-2xl text-ink-primary mt-1">{avgWin}%</p>
        </div>
      </div>

      {/* Filters + Carousel Controls */}
      <div className="fade-up stagger-2 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2.5 items-center">
          <select
            value={filterTerritory}
            onChange={e => setFilterTerritory(e.target.value)}
            className="bg-surface border border-hairline rounded-xs px-3 py-2 text-xs text-ink-primary focus:outline-none focus:border-pine"
          >
            <option value="">All Territories</option>
            {territories.map(t => <option key={t} value={t}>{t}</option>)}
          </select>
          <select
            value={filterStatus}
            onChange={e => setFilterStatus(e.target.value)}
            className="bg-surface border border-hairline rounded-xs px-3 py-2 text-xs text-ink-primary focus:outline-none focus:border-pine"
          >
            <option value="">All Availability</option>
            {AVAILABILITY_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs text-ink-muted tabular-nums-data mr-1">
            {filtered.length} rep{filtered.length === 1 ? '' : 's'} · Swipe or use arrows
          </span>
          <button
            onClick={() => scrollTrack(-1)}
            aria-label="Previous representatives"
            className="p-1.5 rounded-sm border border-hairline bg-surface text-ink-secondary hover:text-ink-primary hover:border-strong transition-colors"
          >
            <ChevronLeft size={16} />
          </button>
          <button
            onClick={() => scrollTrack(1)}
            aria-label="Next representatives"
            className="p-1.5 rounded-sm border border-hairline bg-surface text-ink-secondary hover:text-ink-primary hover:border-strong transition-colors"
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>

      {feedback?.error && (
        <div className="flex items-center gap-2 p-3 bg-clay-soft border border-clay/30 rounded-sm text-status-brick text-xs">
          <AlertTriangle size={15} /> {feedback.error}
        </div>
      )}
      {feedback?.success && (
        <div className="flex items-center gap-2 p-3 bg-pine-soft border border-pine/30 rounded-sm text-pine text-xs">
          <CheckCircle2 size={15} /> {feedback.success}
        </div>
      )}

      {/* Carousel #2: Horizontal Rep Cards with Arrows, Drag, Swipe & Keyboard Support */}
      {filtered.length === 0 ? (
        <div className="bg-surface border border-hairline rounded-md">
          <EmptyStateIllustration
            title="No representatives match those filters"
            subtitle="Clear territory or availability filters to view the full team."
          />
        </div>
      ) : (
        <div
          ref={carouselRef}
          tabIndex={0}
          aria-label="Representatives carousel"
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') scrollTrack(1)
            if (e.key === 'ArrowLeft') scrollTrack(-1)
          }}
          onMouseDown={onDragStart}
          onMouseMove={onDragMove}
          onMouseUp={onDragEnd}
          onMouseLeave={onDragEnd}
          className="fade-up stagger-3 scroll-snap-row flex gap-5 overflow-x-auto pb-4 cursor-grab active:cursor-grabbing select-none"
        >
          {filtered.map(rep => {
            const cap = Math.max(1, rep.max_capacity || 1)
            const utilPct = Math.round(((rep.active_leads || 0) / cap) * 100)
            const overloaded = utilPct >= 85
            const isEditing = editingId === rep.id

            return (
              <article
                key={rep.id}
                className="scroll-snap-item hover-lift flex-shrink-0 w-[310px] sm:w-[348px] bg-surface border border-hairline rounded-md p-6 flex flex-col justify-between gap-5"
              >
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <StatusDot
                        tone={STATUS_TONE[rep.availability_status] || 'neutral'}
                        label={rep.availability_status}
                      />
                      <h2 className="font-display text-lg text-ink-primary mt-1.5 truncate">{rep.name}</h2>
                      <p className="text-xs text-ink-muted truncate">{rep.territory} · {rep.region} Region</p>
                      <p className="text-[11px] text-ink-muted truncate mt-0.5">{rep.email}</p>
                    </div>
                    <div className="text-right tabular-nums-data flex-shrink-0">
                      <p className="font-display text-2xl text-pine">{Math.round((rep.win_rate || 0) * 100)}%</p>
                      <p className="text-[11px] text-ink-muted">win rate</p>
                    </div>
                  </div>

                  {/* Workload bar */}
                  <div>
                    <div className="flex justify-between text-xs mb-1.5 tabular-nums-data">
                      <span className="text-ink-secondary">Active workload</span>
                      <span className={overloaded ? 'text-clay font-medium' : 'text-ink-primary'}>
                        {rep.active_leads} / {rep.max_capacity} ({utilPct}%)
                      </span>
                    </div>
                    <div className="h-1.5 bg-subtle rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full bar-grow ${overloaded ? 'bg-clay' : 'bg-pine'}`}
                        style={{ width: `${Math.min(100, utilPct)}%` }}
                      />
                    </div>
                  </div>

                  {/* Specialties & Segments (Monochrome hairline tags) */}
                  <div className="space-y-2.5 pt-2 border-t border-hairline">
                    <div>
                      <p className="text-[11px] uppercase tracking-wider text-ink-muted mb-1.5">Therapeutic Focus</p>
                      <div className="flex flex-wrap gap-1.5">
                        {(rep.therapeutic_specialties || []).map(sp => (
                          <span key={sp} className="text-xs px-2 py-0.5 rounded-xs bg-canvas border border-hairline text-ink-primary">
                            {sp}
                          </span>
                        ))}
                      </div>
                    </div>
                    <div>
                      <p className="text-[11px] uppercase tracking-wider text-ink-muted mb-1.5">Segment Coverage</p>
                      <div className="flex flex-wrap gap-1.5">
                        {(rep.segment_expertise || []).map(seg => (
                          <span key={seg} className="text-xs px-2 py-0.5 rounded-xs bg-subtle text-ink-secondary">
                            {seg}
                          </span>
                        ))}
                      </div>
                    </div>
                    {(rep.familiar_accounts || []).length > 0 && (
                      <p className="text-xs text-ink-muted leading-relaxed">
                        <span className="text-ink-secondary font-medium">Accounts: </span>
                        {rep.familiar_accounts.join(', ')}
                      </p>
                    )}
                  </div>
                </div>

                {isEditing ? (
                  <div className="pt-3 border-t border-hairline flex flex-wrap items-center gap-2">
                    <select
                      value={editAvail}
                      onChange={e => setEditAvail(e.target.value)}
                      className="bg-canvas border border-strong rounded-xs px-2 py-1 text-xs text-ink-primary focus:outline-none focus:border-pine"
                    >
                      {AVAILABILITY_OPTIONS.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                    </select>
                    <label className="text-xs text-ink-secondary flex items-center gap-1 tabular-nums-data">
                      Cap:
                      <input
                        type="number"
                        min="1"
                        max="50"
                        value={editCap}
                        onChange={e => setEditCap(e.target.value)}
                        className="w-14 bg-canvas border border-strong rounded-xs px-2 py-1 text-xs text-ink-primary focus:outline-none focus:border-pine"
                      />
                    </label>
                    <div className="ml-auto flex items-center gap-1">
                      <button
                        onClick={() => saveEdit(rep.id)}
                        disabled={saving}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-pine hover:bg-pine-hover text-pine-fg rounded-xs text-xs font-medium disabled:opacity-50"
                      >
                        {saving ? <Loader2 size={11} className="animate-spin" /> : <Save size={11} />} Save
                      </button>
                      <button
                        onClick={() => setEditingId(null)}
                        aria-label="Cancel edit"
                        className="p-1 bg-subtle text-ink-secondary rounded-xs"
                      >
                        <X size={12} />
                      </button>
                    </div>
                  </div>
                ) : (
                  isManager && (
                    <div className="pt-3 border-t border-hairline flex justify-end">
                      <button
                        onClick={() => startEdit(rep)}
                        className="inline-flex items-center gap-1.5 text-xs text-ink-secondary hover:text-pine transition-colors"
                      >
                        <Edit3 size={12} /> Adjust Availability / Capacity
                      </button>
                    </div>
                  )
                )}
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}
