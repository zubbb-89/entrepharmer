import React, { useState, useEffect, createContext, useContext } from 'react'
import { BrowserRouter, Routes, Route, NavLink, useNavigate } from 'react-router-dom'
import {
  LayoutDashboard, Users, Target, BarChart2, Settings, Shield,
  Bell, ChevronDown, FlaskConical, Menu, ShieldCheck, UserCheck
} from 'lucide-react'
import { getNotifications, markNotificationRead, getReps } from './api/client.js'
import NotificationDrawer from './components/NotificationDrawer.jsx'
import CopilotChatWidget from './components/CopilotChatWidget.jsx'
import Dashboard from './pages/Dashboard.jsx'
import LeadCapture from './pages/LeadCapture.jsx'
import Pipeline from './pages/Pipeline.jsx'
import LeadDetail from './pages/LeadDetail.jsx'
import Representatives from './pages/Representatives.jsx'
import ScoringConfig from './pages/ScoringConfig.jsx'
import ComplianceAudit from './pages/ComplianceAudit.jsx'

// ── RBAC Context ─────────────────────────────────────────────────────────────
export const RBACContext = createContext({
  role: 'Sales Manager',
  repId: null,
  repName: '',
  setRole: () => {},
  setRepId: () => {},
  setRepName: () => {},
})
export const useRBAC = () => useContext(RBACContext)

const NAV_ITEMS = [
  { path: '/', label: 'Dashboard', icon: LayoutDashboard },
  { path: '/capture', label: 'Lead Capture', icon: Target },
  { path: '/pipeline', label: 'Pipeline', icon: BarChart2 },
  { path: '/representatives', label: 'Representatives', icon: Users },
  { path: '/scoring', label: 'Scoring Config', icon: Settings },
  { path: '/compliance', label: 'Compliance & Audit', icon: Shield },
]

function Sidebar({ open, onClose }) {
  return (
    <>
      {/* Mobile overlay */}
      {open && (
        <div className="fixed inset-0 bg-black/60 z-20 lg:hidden" onClick={onClose} />
      )}
      <aside className={`
        no-print fixed top-0 left-0 h-full w-64 bg-slate-900 border-r border-slate-700/50 z-30
        flex flex-col transition-transform duration-300
        ${open ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}
      `}>
        {/* Logo */}
        <div className="p-5 border-b border-slate-700/50">
          <div className="flex items-center gap-2">
            <FlaskConical className="text-teal-500" size={24} />
            <div>
              <span className="text-lg font-bold text-white">EntrePharmer</span>
            </div>
          </div>
          <p className="text-xs text-slate-400 mt-1 leading-tight">Life Sciences &amp; Pharmaceutical AI Lead Platform</p>
        </div>

        {/* Nav */}
        <nav className="flex-1 overflow-y-auto py-4 px-2 space-y-1">
          {NAV_ITEMS.map(({ path, label, icon: Icon }) => (
            <NavLink
              key={path}
              to={path}
              end={path === '/'}
              onClick={onClose}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all
                ${isActive
                  ? 'bg-teal-600/20 text-teal-400 border border-teal-600/30'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800'
                }`
              }
            >
              <Icon size={18} />
              {label}
            </NavLink>
          ))}
        </nav>

        {/* Footer tag */}
        <div className="p-3 border-t border-slate-700/50">
          <p className="text-xs text-slate-500 leading-tight">v1.0.0 · Hackathon Prototype</p>
        </div>
      </aside>
    </>
  )
}

function TopBar({ onMenuClick }) {
  const { role, repId, repName, setRole, setRepId, setRepName } = useRBAC()
  const [showDrawer, setShowDrawer] = useState(false)
  const [notifications, setNotifications] = useState([])
  const [reps, setReps] = useState([])
  const [showRoleMenu, setShowRoleMenu] = useState(false)

  useEffect(() => {
    getNotifications().then(r => setNotifications(r.data)).catch(() => {})
    getReps().then(r => {
      const list = r.data || []
      setReps(list)
      if (repId && !repName) {
        const found = list.find(x => x.id === repId)
        if (found) setRepName(found.name)
      }
    }).catch(() => {})
  }, [])

  const refreshNotifications = () => {
    getNotifications().then(r => setNotifications(r.data)).catch(() => {})
  }

  const unread = notifications.filter(n => !n.is_read).length

  const handleRead = async (id) => {
    await markNotificationRead(id).catch(() => {})
    setNotifications(prev => prev.map(n => n.id === id ? { ...n, is_read: 1 } : n))
  }

  const handleRoleSwitch = (newRole) => {
    setRole(newRole)
    localStorage.setItem('ep_role', newRole)
    if (newRole === 'Sales Manager') {
      setRepId(null)
      setRepName('')
      localStorage.removeItem('ep_rep_id')
    }
    setShowRoleMenu(false)
  }

  const handleRepSelect = (rep) => {
    setRepId(rep.id)
    setRepName(rep.name)
    localStorage.setItem('ep_rep_id', rep.id)
    setShowRoleMenu(false)
  }

  return (
    <>
      <header className="no-print fixed top-0 left-0 lg:left-64 right-0 h-14 bg-slate-900/95 backdrop-blur border-b border-slate-700/50 z-10 flex items-center px-4 gap-4">
        <button onClick={onMenuClick} className="lg:hidden text-slate-400 hover:text-white">
          <Menu size={20} />
        </button>

        <div className="flex-1" />

        {/* RBAC Role Switcher */}
        <div className="relative">
          <button
            onClick={() => setShowRoleMenu(!showRoleMenu)}
            className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-sm text-slate-300 hover:border-teal-600 transition-colors"
          >
            <span className={`w-2 h-2 rounded-full ${role === 'Sales Manager' ? 'bg-teal-400' : 'bg-amber-400'}`} />
            {role === 'Sales Manager'
              ? <ShieldCheck size={15} className="text-teal-400" />
              : <UserCheck size={15} className="text-amber-400" />}
            <span>{role === 'Sales Manager' ? 'Sales Manager' : (repName || 'Select Rep')}</span>
            <ChevronDown size={14} />
          </button>

          {showRoleMenu && (
            <div className="absolute right-0 top-10 w-64 bg-slate-800 border border-slate-700 rounded-xl shadow-2xl z-50 overflow-hidden">
              <div className="p-2 space-y-1">
                <button
                  onClick={() => handleRoleSwitch('Sales Manager')}
                  className={`w-full text-left px-3 py-2 rounded-lg text-sm flex items-center gap-2 transition-colors
                    ${role === 'Sales Manager' ? 'bg-teal-600/20 text-teal-400' : 'text-slate-300 hover:bg-slate-700'}`}
                >
                  <ShieldCheck size={15} className="text-teal-400 flex-shrink-0" />
                  <span>Sales Manager <span className="text-xs text-slate-500">(Full access)</span></span>
                </button>
                <div className="border-t border-slate-700 my-1" />
                <p className="px-3 py-1 text-xs text-slate-500 uppercase tracking-wider">Sales Representatives</p>
                {reps.map(rep => (
                  <button
                    key={rep.id}
                    onClick={() => { handleRoleSwitch('Sales Representative'); handleRepSelect(rep) }}
                    className={`w-full text-left px-3 py-2 rounded-lg text-xs flex items-center gap-2 transition-colors
                      ${role === 'Sales Representative' && repId === rep.id ? 'bg-amber-600/20 text-amber-400' : 'text-slate-300 hover:bg-slate-700'}`}
                  >
                    <UserCheck size={13} className="text-slate-400 flex-shrink-0" />
                    <span className="truncate">{rep.name} <span className="text-slate-500">· {rep.territory}</span></span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Notification Bell */}
        <button
          onClick={() => { setShowRoleMenu(false); refreshNotifications(); setShowDrawer(true) }}
          className="relative p-2 text-slate-400 hover:text-white transition-colors"
        >
          <Bell size={20} />
          {unread > 0 && (
            <span className="absolute top-1 right-1 w-4 h-4 bg-red-500 rounded-full text-xs flex items-center justify-center text-white font-bold">
              {unread > 9 ? '9+' : unread}
            </span>
          )}
        </button>
      </header>

      <NotificationDrawer
        open={showDrawer}
        onClose={() => setShowDrawer(false)}
        notifications={notifications}
        onRead={handleRead}
      />
    </>
  )
}

function Layout({ children }) {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  return (
    <div className="min-h-screen flex flex-col">
      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <TopBar onMenuClick={() => setSidebarOpen(true)} />
      <main className="lg:ml-64 mt-14 flex-1 p-4 md:p-6 pb-24">
        {children}
      </main>
      {/* Persistent compliance footer */}
      <footer className="no-print fixed bottom-0 left-0 lg:left-64 right-0 bg-slate-950/95 border-t border-slate-800 px-4 py-2 z-10">
        <p className="text-center text-xs text-slate-500">
          EntrePharmer is a B2B commercial CRM prototype powered by synthetic data. It is not a medical tool and is not a substitute for clinical advice.
        </p>
      </footer>
    </div>
  )
}

export default function App() {
  const [role, setRole] = useState(() => localStorage.getItem('ep_role') || 'Sales Manager')
  const [repId, setRepId] = useState(() => {
    const id = localStorage.getItem('ep_rep_id')
    return id ? parseInt(id) : null
  })
  const [repName, setRepName] = useState('')

  return (
    <RBACContext.Provider value={{ role, repId, repName, setRole, setRepId, setRepName }}>
      <BrowserRouter>
        <Layout>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/capture" element={<LeadCapture />} />
            <Route path="/pipeline" element={<Pipeline />} />
            <Route path="/leads/:id" element={<LeadDetail />} />
            <Route path="/representatives" element={<Representatives />} />
            <Route path="/scoring" element={<ScoringConfig />} />
            <Route path="/compliance" element={<ComplianceAudit />} />
          </Routes>
        </Layout>
        <CopilotChatWidget />
      </BrowserRouter>
    </RBACContext.Provider>
  )
}
