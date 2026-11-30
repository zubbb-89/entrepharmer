import React from 'react'
import { Bell, X, CheckCheck, AlertTriangle, Shield, UserCheck } from 'lucide-react'

const categoryIcon = {
  assignment: <UserCheck size={16} className="text-teal-400" />,
  compliance: <Shield size={16} className="text-red-400" />,
  stalled: <AlertTriangle size={16} className="text-amber-400" />,
  system: <Bell size={16} className="text-slate-400" />,
}

export default function NotificationDrawer({ open, onClose, notifications, onRead }) {
  const unread = notifications.filter(n => !n.is_read)
  const all = [...notifications].sort((a, b) => b.id - a.id)

  return (
    <>
      {open && <div className="fixed inset-0 z-40" onClick={onClose} />}
      <aside className={`
        fixed top-14 right-0 h-[calc(100vh-56px)] w-80 bg-slate-900 border-l border-slate-700/50 z-50
        flex flex-col transition-transform duration-300 shadow-2xl
        ${open ? 'translate-x-0' : 'translate-x-full'}
      `}>
        <div className="flex items-center justify-between p-4 border-b border-slate-700/50">
          <div className="flex items-center gap-2">
            <Bell size={18} className="text-teal-400" />
            <span className="font-semibold text-white text-sm">Notifications</span>
            {unread.length > 0 && (
              <span className="bg-red-500 text-white text-xs rounded-full px-1.5 py-0.5 font-bold">
                {unread.length}
              </span>
            )}
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white">
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto scrollbar-thin">
          {all.length === 0 ? (
            <div className="p-6 text-center text-slate-500 text-sm">No notifications</div>
          ) : (
            all.map(n => (
              <div
                key={n.id}
                className={`p-4 border-b border-slate-800 ${!n.is_read ? 'bg-slate-800/50' : ''}`}
              >
                <div className="flex items-start gap-2">
                  <div className="mt-0.5">{categoryIcon[n.category] || categoryIcon.system}</div>
                  <div className="flex-1 min-w-0">
                    <p className={`text-sm font-medium ${!n.is_read ? 'text-white' : 'text-slate-400'}`}>
                      {n.title}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5 line-clamp-2">{n.message}</p>
                    <p className="text-xs text-slate-600 mt-1">{new Date(n.created_at).toLocaleString()}</p>
                  </div>
                  {!n.is_read && (
                    <button
                      onClick={() => onRead(n.id)}
                      className="text-teal-500 hover:text-teal-400 flex-shrink-0"
                      title="Mark as read"
                    >
                      <CheckCheck size={14} />
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </aside>
    </>
  )
}
