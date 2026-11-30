import React from 'react'
import { X, CheckCheck } from 'lucide-react'
import { EmptyStateIllustration, StatusDot } from './EditorialUI.jsx'

const categoryTone = {
  assignment: { tone: 'pine', label: 'Assignment' },
  compliance: { tone: 'brick', label: 'Compliance' },
  stalled: { tone: 'amber', label: 'Stalled deal' },
  system: { tone: 'neutral', label: 'System' },
}

export default function NotificationDrawer({ open, onClose, notifications, onRead }) {
  const unread = notifications.filter(n => !n.is_read)
  const all = [...notifications].sort((a, b) => b.id - a.id)

  return (
    <>
      {open && <div className="no-print fixed inset-0 bg-black/20 z-40" onClick={onClose} />}
      <aside
        aria-label="Notifications"
        className={`no-print fixed top-0 right-0 h-full w-full sm:w-88 bg-surface border-l border-hairline z-50 flex flex-col transition-transform duration-300 shadow-soft ${
          open ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-hairline">
          <div className="flex items-center gap-2.5">
            <h2 className="font-display text-base font-medium text-ink-primary">Updates &amp; Alerts</h2>
            {unread.length > 0 && (
              <span className="text-xs tabular-nums-data text-clay font-medium">
                {unread.length} unread
              </span>
            )}
          </div>
          <button
            onClick={onClose}
            aria-label="Close notifications"
            className="p-1.5 rounded-sm text-ink-muted hover:text-ink-primary hover:bg-subtle transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto scrollbar-thin divide-y divide-hairline">
          {all.length === 0 ? (
            <EmptyStateIllustration title="All caught up" subtitle="No new pipeline or compliance notifications." />
          ) : (
            all.map(n => {
              const cat = categoryTone[n.category] || categoryTone.system
              return (
                <div
                  key={n.id}
                  className={`px-5 py-3.5 transition-colors ${!n.is_read ? 'bg-subtle/60' : 'bg-surface'}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <StatusDot tone={cat.tone} label={cat.label} />
                    {!n.is_read && (
                      <button
                        onClick={() => onRead(n.id)}
                        className="inline-flex items-center gap-1 text-[11px] text-pine hover:underline flex-shrink-0"
                        title="Mark as read"
                      >
                        <CheckCheck size={13} /> Mark read
                      </button>
                    )}
                  </div>
                  <p className={`text-sm mt-1 ${!n.is_read ? 'font-medium text-ink-primary' : 'text-ink-secondary'}`}>
                    {n.title}
                  </p>
                  <p className="text-xs text-ink-muted mt-0.5 leading-relaxed">{n.message}</p>
                  <p className="text-[11px] text-ink-muted tabular-nums-data mt-1.5">
                    {new Date(n.created_at).toLocaleString()}
                  </p>
                </div>
              )
            })
          )}
        </div>
      </aside>
    </>
  )
}
