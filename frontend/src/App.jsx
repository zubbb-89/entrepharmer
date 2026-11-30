import React, { useState, useEffect, createContext, useContext } from 'react'
import { BrowserRouter, Routes, Route, NavLink } from 'react-router-dom'
import {
  LayoutDashboard, Users, Target, BarChart2, Settings, Shield,
  Bell, ChevronDown, Menu, ShieldCheck, UserCheck, MessageSquare, Sun, Moon
} from 'lucide-react'
import { getNotifications, markNotificationRead, getReps } from './api/client.js'
import { BrandMark } from './components/EditorialUI.jsx'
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

function Sidebar({ open, onClose, onOpenAsk }) {
  return (
    <>
      {open && (
        <div className="no-print fixed inset-0 bg-black/30 z-30 lg:hidden" onClick={onClose} />
      )}
      <aside
        className={`no-print fixed top-0 left-0 h-full w-64 bg-surface border-r border-hairline z-40 flex flex-col transition-transform duration-300 ${
          open ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        {/* Custom Editorial Brand Mark */}
        <div className="px-5 py-5 border-b border-hairline">
          <div className="flex items-center gap-2.5">
            <BrandMark size={30} />
            <span className="font-display text-xl font-medium text-ink-primary tracking-tight">
              EntrePharmer
            </span>
          </div>
          <p className="text-xs text-ink-muted mt-2 leading-snug">
            Life Sciences &amp; Pharmaceutical AI Lead Platform
          </p>
        </div>

        {/* Navigation */}
        <nav aria-label="Main navigation" className="flex-1 overflow-y-auto py-5 px-3 space-y-1">
          {NAV_ITEMS.map(({ path, label, icon: Icon }) => (
            <NavLink
              key={path}
              to={path}
              end={path === '/'}
              onClick={onClose}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-sm text-sm transition-colors ${
                  isActive
                    ? 'bg-subtle text-ink-primary font-medium border-l-2 border-pine'
                    : 'text-ink-secondary hover:text-ink-primary hover:bg-subtle/60'
                }`
              }
            >
              <Icon size={17} strokeWidth={1.75} className="flex-shrink-0" />
              <span>{label}</span>
            </NavLink>
          ))}

          {/* Quiet "Ask" Entry replacing floating chat bubble */}
          <div className="pt-4 mt-4 border-t border-hairline">
            <button
              onClick={() => {
                onClose()
                onOpenAsk()
              }}
              className="w-full flex items-center justify-between px-3 py-2.5 rounded-sm text-sm text-ink-secondary hover:text-ink-primary hover:bg-subtle/70 border border-hairline bg-canvas/70 transition-colors"
            >
              <span className="flex items-center gap-2.5">
                <MessageSquare size={16} strokeWidth={1.75} className="text-pine" />
                <span className="font-medium">Ask Copilot</span>
              </span>
              <span className="text-[11px] text-ink-muted">Pipeline Q&amp;A</span>
            </button>
          </div>
        </nav>

        <div className="px-5 py-3.5 border-t border-hairline">
          <p className="text-[11px] text-ink-muted">Editorial Clinic Edition · v1.1</p>
        </div>
      </aside>
    </>
  )
}

function TopBar({ onMenuClick, darkMode, onToggleDark, onOpenAsk }) {
  const { role, repId, repName, setRole, setRepId, setRepName } = useRBAC()
  const [showDrawer, setShowDrawer] = useState(false)
  const [notifications, setNotifications] = useState([])
  const [reps, setReps] = useState([])
  const [showRoleMenu, setShowRoleMenu] = useState(false)

  useEffect(() => {
    getNotifications().then(r => setNotifications(r.data)).catch(() => {})
    getReps()
      .then(r => {
        const list = r.data || []
        setReps(list)
        if (repId && !repName) {
          const found = list.find(x => x.id === repId)
          if (found) setRepName(found.name)
        }
      })
      .catch(() => {})
  }, [])

  const refreshNotifications = () => {
    getNotifications().then(r => setNotifications(r.data)).catch(() => {})
  }

  const unread = notifications.filter(n => !n.is_read).length

  const handleRead = async (id) => {
    await markNotificationRead(id).catch(() => {})
    setNotifications(prev => prev.map(n => (n.id === id ? { ...n, is_read: 1 } : n)))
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
      <header className="no-print fixed top-0 left-0 lg:left-64 right-0 h-14 bg-canvas/95 backdrop-blur border-b border-hairline z-20 flex items-center px-4 md:px-8 gap-3">
        <button
          onClick={onMenuClick}
          aria-label="Open navigation menu"
          className="lg:hidden p-1.5 rounded-sm text-ink-secondary hover:text-ink-primary hover:bg-subtle"
        >
          <Menu size={20} />
        </button>

        <div className="flex-1" />

        {/* Mobile quiet Ask button */}
        <button
          onClick={onOpenAsk}
          className="lg:hidden flex items-center gap-1.5 px-2.5 py-1.5 rounded-sm border border-hairline bg-surface text-xs font-medium text-ink-secondary hover:text-ink-primary"
        >
          <MessageSquare size={14} className="text-pine" /> Ask
        </button>

        {/* RBAC Role Switcher */}
        <div className="relative">
          <button
            onClick={() => setShowRoleMenu(!showRoleMenu)}
            className="flex items-center gap-2 px-3 py-1.5 rounded-sm bg-surface border border-hairline text-xs md:text-sm text-ink-primary hover:border-strong transition-colors"
          >
            {role === 'Sales Manager' ? (
              <ShieldCheck size={15} className="text-pine" />
            ) : (
              <UserCheck size={15} className="text-clay" />
            )}
            <span>{role === 'Sales Manager' ? 'Sales Manager' : repName || 'Select Rep'}</span>
            <ChevronDown size={14} className="text-ink-muted" />
          </button>

          {showRoleMenu && (
            <div className="absolute right-0 top-10 w-64 bg-surface border border-hairline rounded-md shadow-soft z-50 overflow-hidden">
              <div className="p-1.5 space-y-0.5">
                <button
                  onClick={() => handleRoleSwitch('Sales Manager')}
                  className={`w-full text-left px-3 py-2 rounded-sm text-sm flex items-center gap-2 transition-colors ${
                    role === 'Sales Manager'
                      ? 'bg-pine-soft text-pine font-medium'
                      : 'text-ink-secondary hover:bg-subtle hover:text-ink-primary'
                  }`}
                >
                  <ShieldCheck size={15} className="flex-shrink-0" />
                  <span>
                    Sales Manager <span className="text-xs text-ink-muted">(Full access)</span>
                  </span>
                </button>
                <div className="border-t border-hairline my-1" />
                <p className="px-3 py-1 text-[11px] text-ink-muted uppercase tracking-wider">
                  Sales Representatives
                </p>
                <div className="max-h-64 overflow-y-auto scrollbar-thin">
                  {reps.map(rep => (
                    <button
                      key={rep.id}
                      onClick={() => {
                        handleRoleSwitch('Sales Representative')
                        handleRepSelect(rep)
                      }}
                      className={`w-full text-left px-3 py-2 rounded-sm text-xs flex items-center gap-2 transition-colors ${
                        role === 'Sales Representative' && repId === rep.id
                          ? 'bg-clay-soft text-clay font-medium'
                          : 'text-ink-secondary hover:bg-subtle hover:text-ink-primary'
                      }`}
                    >
                      <UserCheck size={13} className="flex-shrink-0" />
                      <span className="truncate">
                        {rep.name} <span className="text-ink-muted">· {rep.territory}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Optional Deep Green-Black Dark Mode Toggle */}
        <button
          onClick={onToggleDark}
          aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
          title={darkMode ? 'Light Clinic Theme' : 'Deep Forest Dark Theme'}
          className="p-2 rounded-sm border border-hairline bg-surface text-ink-secondary hover:text-ink-primary hover:border-strong transition-colors"
        >
          {darkMode ? <Sun size={16} /> : <Moon size={16} />}
        </button>

        {/* Notification Bell */}
        <button
          onClick={() => {
            setShowRoleMenu(false)
            refreshNotifications()
            setShowDrawer(true)
          }}
          aria-label="Open notifications"
          className="relative p-2 rounded-sm border border-hairline bg-surface text-ink-secondary hover:text-ink-primary hover:border-strong transition-colors"
        >
          <Bell size={16} />
          {unread > 0 && (
            <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 bg-clay rounded-full text-[10px] flex items-center justify-center text-white font-medium tabular-nums-data">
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

function Layout({ children, darkMode, onToggleDark, askOpen, setAskOpen }) {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  return (
    <div className="min-h-screen flex flex-col relative z-10">
      <Sidebar
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        onOpenAsk={() => setAskOpen(true)}
      />
      <TopBar
        onMenuClick={() => setSidebarOpen(true)}
        darkMode={darkMode}
        onToggleDark={onToggleDark}
        onOpenAsk={() => setAskOpen(true)}
      />
      <main className="lg:ml-64 mt-14 flex-1 px-4 sm:px-6 md:px-10 pt-8 pb-24">
        <div className="max-w-[1320px] mx-auto">{children}</div>
      </main>
      <footer className="no-print fixed bottom-0 left-0 lg:left-64 right-0 bg-canvas border-t border-hairline px-4 py-2.5 z-10">
        <p className="text-center text-xs text-ink-muted">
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
    return id ? parseInt(id, 10) : null
  })
  const [repName, setRepName] = useState('')
  const [askOpen, setAskOpen] = useState(false)
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem('ep_theme') === 'dark')

  useEffect(() => {
    const root = document.documentElement
    if (darkMode) {
      root.classList.add('dark')
      localStorage.setItem('ep_theme', 'dark')
    } else {
      root.classList.remove('dark')
      localStorage.setItem('ep_theme', 'light')
    }
  }, [darkMode])

  return (
    <RBACContext.Provider value={{ role, repId, repName, setRole, setRepId, setRepName }}>
      <BrowserRouter>
        <Layout
          darkMode={darkMode}
          onToggleDark={() => setDarkMode(d => !d)}
          askOpen={askOpen}
          setAskOpen={setAskOpen}
        >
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
        <CopilotChatWidget open={askOpen} onClose={() => setAskOpen(false)} />
      </BrowserRouter>
    </RBACContext.Provider>
  )
}
