import React from 'react'
import { GitMerge, Plus, X } from 'lucide-react'
import { StatusDot } from './EditorialUI.jsx'

export default function DuplicateModal({
  open,
  onClose,
  matchedLead,
  incomingLead,
  similarityScore,
  matchReason,
  onMerge,
  onCreate,
}) {
  if (!open || !matchedLead) return null

  const tierTone =
    matchedLead.priority_tier === 'Hot'
      ? 'brick'
      : matchedLead.priority_tier === 'Warm'
      ? 'amber'
      : 'neutral'

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="dup-modal-title"
        className="bg-surface border border-hairline rounded-md shadow-soft max-w-2xl w-full overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-start justify-between px-6 py-5 border-b border-hairline bg-clay-soft/60">
          <div>
            <StatusDot tone="brick" label="Duplicate verification" />
            <h2 id="dup-modal-title" className="font-display text-xl text-ink-primary mt-1">
              Potential Duplicate Detected
            </h2>
            <p className="text-xs text-ink-secondary mt-1 tabular-nums-data">
              {matchReason} · <strong className="text-clay">{similarityScore}%</strong> similarity
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close duplicate modal"
            className="p-1.5 rounded-sm text-ink-muted hover:text-ink-primary hover:bg-subtle"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body: Side-by-side comparison */}
        <div className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-6 divide-y sm:divide-y-0 sm:divide-x divide-hairline">
          <div className="space-y-2.5">
            <p className="text-xs uppercase tracking-wider text-ink-muted">Existing Record</p>
            <p className="font-display text-base text-ink-primary">{matchedLead.organization_name}</p>
            <p className="text-sm text-ink-secondary">
              {matchedLead.contact_name} · {matchedLead.contact_role}
            </p>
            <p className="text-xs text-ink-muted">{matchedLead.email || 'No email on file'}</p>
            <p className="text-xs text-ink-muted">
              {matchedLead.territory} · {matchedLead.segment}
            </p>
            <div className="flex items-center gap-4 pt-2 text-xs tabular-nums-data">
              <StatusDot tone={tierTone} label={matchedLead.priority_tier} />
              <span className="text-ink-secondary">Score {Math.round(matchedLead.conversion_score)}</span>
              <span className="text-ink-muted">
                {matchedLead.stage} ({matchedLead.days_in_stage}d)
              </span>
            </div>
          </div>

          <div className="pt-4 sm:pt-0 sm:pl-6 space-y-2.5">
            <p className="text-xs uppercase tracking-wider text-pine">Incoming Inquiry</p>
            <p className="font-display text-base text-ink-primary">{incomingLead?.organization_name}</p>
            <p className="text-sm text-ink-secondary">
              {incomingLead?.contact_name} · {incomingLead?.contact_role}
            </p>
            <p className="text-xs text-ink-muted">{incomingLead?.email || 'No email supplied'}</p>
            <p className="text-xs text-ink-muted">
              {incomingLead?.territory} · {incomingLead?.segment}
            </p>
            <p className="text-xs text-ink-muted pt-2 italic">
              {incomingLead?.inquiry_notes?.slice(0, 120) || 'No additional inquiry notes.'}
            </p>
          </div>
        </div>

        {/* Actions */}
        <div className="flex flex-col sm:flex-row gap-3 px-6 py-4 border-t border-hairline bg-canvas/60">
          <button
            onClick={onMerge}
            className="flex-1 inline-flex items-center justify-center gap-2 bg-pine hover:bg-pine-hover text-pine-fg rounded-sm px-4 py-2.5 text-sm font-medium transition-colors"
          >
            <GitMerge size={15} />
            Merge &amp; Enrich Existing Lead
          </button>
          <button
            onClick={onCreate}
            className="flex-1 inline-flex items-center justify-center gap-2 bg-surface hover:bg-subtle border border-strong text-ink-primary rounded-sm px-4 py-2.5 text-sm font-medium transition-colors"
          >
            <Plus size={15} />
            Create Separate Lead
          </button>
        </div>
      </div>
    </div>
  )
}
