import axios from 'axios'

const BASE_URL = import.meta.env.VITE_API_URL || (import.meta.env.DEV ? 'http://127.0.0.1:8000' : '')

const client = axios.create({
  baseURL: BASE_URL,
  timeout: 30000,
})

// Role header interceptor
client.interceptors.request.use((config) => {
  const role = localStorage.getItem('ep_role') || 'Sales Manager'
  const repId = localStorage.getItem('ep_rep_id') || ''
  config.headers['X-User-Role'] = role
  if (repId) config.headers['x-rep-id'] = repId
  return config
})

client.interceptors.response.use(
  (res) => res,
  (err) => {
    const msg = err?.response?.data?.detail || err?.message || 'An unexpected error occurred.'
    console.error('[EntrePharmer API Error]', msg, err?.config?.url)
    return Promise.reject(new Error(msg))
  }
)

// ── Leads ──────────────────────────────────────────────────────────────────
export const getLeads = (params = {}) => client.get('/api/leads', { params })
export const getLead = (id) => client.get(`/api/leads/${id}`)
export const createLead = (data) => client.post('/api/leads', data)
export const updateLead = (id, data) => client.patch(`/api/leads/${id}`, data)
export const extractLead = (data) => client.post('/api/leads/extract', data)
export const extractLeadFile = (formData) => client.post('/api/leads/extract', formData, {
  headers: { 'Content-Type': 'multipart/form-data' }
})
export const importLeadsCSV = (formData) => client.post('/api/leads/import-csv', formData, {
  headers: { 'Content-Type': 'multipart/form-data' }
})
export const mergeLead = (id, data) => client.post(`/api/leads/${id}/merge`, data)

// ── Rep Assignment ──────────────────────────────────────────────────────────
export const getRepRecommendations = (leadId) => client.get(`/api/leads/${leadId}/recommendations`)
export const assignRep = (leadId, data) => client.post(`/api/leads/${leadId}/assign`, data)
export const autoAssignPriorityLeads = (data = { priority_tiers: ['Hot'], dry_run: false }) =>
  client.post('/api/leads/auto-assign-priority', data)

// ── GenAI Copilot ───────────────────────────────────────────────────────────
export const getCopilotSummary = (leadId) => client.post(`/api/leads/${leadId}/copilot/summary`)
export const getCopilotBrief = (leadId) => client.post(`/api/leads/${leadId}/copilot/brief`)
export const getCopilotNBA = (leadId) => client.post(`/api/leads/${leadId}/copilot/nba`)
export const getCopilotEmail = (leadId, data) => client.post(`/api/leads/${leadId}/copilot/email`, data)
export const chatWithCopilot = (data) => client.post('/api/copilot/chat', data)

// ── Reps ───────────────────────────────────────────────────────────────────
export const getReps = () => client.get('/api/reps')
export const updateRep = (id, data) => client.patch(`/api/reps/${id}`, data)
export const rebalanceReps = (data = { threshold_pct: 85, dry_run: false }) => client.post('/api/reps/rebalance', data)
export const handleRepsOnLeave = (data = { rep_ids: [], reassign_tiers: ['Hot', 'Warm', 'Cold'], assign_unassigned_priority_tiers: ['Hot'], dry_run: false }) =>
  client.post('/api/reps/handle-leave', data)

// ── Compliance (UCPMP + DPDP + SHA-256 Integrity) ────────────────────────────
export const scanComplianceText = (data) => client.post('/api/compliance/scan-text', data)
export const requestReconsent = (leadId) => client.post(`/api/leads/${leadId}/request-reconsent`)
export const verifyAuditIntegrity = () => client.get('/api/compliance/verify-integrity')

// ── ML ─────────────────────────────────────────────────────────────────────
export const getMLMetrics = () => client.get('/api/ml/metrics')
export const retrainML = () => client.post('/api/ml/retrain')

// ── Config ─────────────────────────────────────────────────────────────────
export const getScoringConfig = () => client.get('/api/config/scoring')
export const updateScoringConfig = (data) => client.put('/api/config/scoring', data)

// ── Analytics ──────────────────────────────────────────────────────────────
export const getAnalytics = (params = {}) => client.get('/api/analytics/overview', { params })

// ── Notifications ──────────────────────────────────────────────────────────
export const getNotifications = () => client.get('/api/notifications')
export const markNotificationRead = (id) => client.post(`/api/notifications/${id}/read`)

// ── Audit Logs ─────────────────────────────────────────────────────────────
export const getAuditLogs = (params = {}) => client.get('/api/audit-logs', { params })

export default client
