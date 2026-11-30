import React from 'react'
import { GitMerge, Plus, X } from 'lucide-react'

export default function DuplicateModal({ open, onClose, matchedLead, incomingLead, similarityScore, matchReason, onMerge, onCreate }) {
  if (!open || !matchedLead) return null

  return (
    <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-amber-500/40 rounded-2xl shadow-2xl max-w-2xl w-full overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between p-5 border-b border-slate-700 bg-amber-500/10">
          <div>
            <h2 className="text-lg font-bold text-amber-400">⚠️ Potential Duplicate Detected</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {matchReason} · <strong className="text-amber-300">{similarityScore}%</strong> similarity
            </p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white">
            <X size={20} />
          </button>
        </div>

        {/* Body: Side-by-side */}
        <div className="p-5 grid grid-cols-2 gap-4">
          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Existing Lead</h3>
            <div className="bg-slate-800 rounded-xl p-3 space-y-1.5 text-sm">
              <p className="font-semibold text-white">{matchedLead.organization_name}</p>
              <p className="text-slate-400">{matchedLead.contact_name} · {matchedLead.contact_role}</p>
              <p className="text-slate-500">{matchedLead.email}</p>
              <p className="text-slate-500">{matchedLead.territory} · {matchedLead.segment}</p>
              <div className="flex gap-2 mt-2">
                <span className={`text-xs px-2 py-0.5 rounded-full font-medium
                  ${matchedLead.priority_tier === 'Hot' ? 'bg-red-500/20 text-red-400' :
                    matchedLead.priority_tier === 'Warm' ? 'bg-amber-500/20 text-amber-400' :
                    'bg-blue-500/20 text-blue-400'}`}>
                  {matchedLead.priority_tier}
                </span>
                <span className="text-xs px-2 py-0.5 bg-slate-700 rounded-full text-slate-300">
                  Score: {Math.round(matchedLead.conversion_score)}
                </span>
              </div>
              <p className="text-xs text-slate-500">Stage: {matchedLead.stage} · {matchedLead.days_in_stage}d</p>
            </div>
          </div>

          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Incoming Inquiry</h3>
            <div className="bg-slate-800 rounded-xl p-3 space-y-1.5 text-sm border border-teal-600/30">
              <p className="font-semibold text-white">{incomingLead?.organization_name}</p>
              <p className="text-slate-400">{incomingLead?.contact_name} · {incomingLead?.contact_role}</p>
              <p className="text-slate-500">{incomingLead?.email || '—'}</p>
              <p className="text-slate-500">{incomingLead?.territory} · {incomingLead?.segment}</p>
              <p className="text-xs text-slate-500 mt-2 italic">{incomingLead?.inquiry_notes?.slice(0, 100) || 'No notes'}</p>
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="flex gap-3 p-5 border-t border-slate-700">
          <button
            onClick={onMerge}
            className="flex-1 flex items-center justify-center gap-2 bg-teal-600 hover:bg-teal-500 text-white rounded-xl px-4 py-3 text-sm font-semibold transition-colors"
          >
            <GitMerge size={16} />
            Merge &amp; Enrich Existing Lead
          </button>
          <button
            onClick={onCreate}
            className="flex-1 flex items-center justify-center gap-2 bg-slate-700 hover:bg-slate-600 text-slate-200 rounded-xl px-4 py-3 text-sm font-semibold transition-colors"
          >
            <Plus size={16} />
            Create Separate Lead
          </button>
        </div>
      </div>
    </div>
  )
}
