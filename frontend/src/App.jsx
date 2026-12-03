import { useCallback, useEffect, useRef, useState } from 'react'
import {
  createOfflineEncryptionContext,
  deleteOfflineDraft,
  hasOfflineDraft,
  loadOfflineDraft,
  listOfflineDraftsForUser,
  saveOfflineDraft,
} from './offlineDrafts'
import './App.css'

const API_BASE_URL = `${window.location.protocol}//${window.location.hostname}:8000/api`
const LAST_USERNAME_STORAGE_KEY = 'nsdmap-last-username'

const navigation = [
  'Dashboard',
  'Surveys',
  'Questionnaires',
  'Geography',
  'Sampling Frame',
  'Field Operations',
  'Data Collection',
  'Households',
  'Respondents',
  'Validation',
  'Data Cleaning',
  'Analysis',
  'Reports',
  'Users',
  'Settings',
]

const surveyRows = [
  ['Household Socio-Economic Survey 2025', 'Household', '01 May 2025', '30 Jun 2025', 'Active'],
  ['ICT Access and Usage Survey', 'ICT', '10 Apr 2025', '31 May 2025', 'Active'],
  ['Agricultural Practices Survey', 'Agriculture', '20 Mar 2025', '20 Apr 2025', 'Completed'],
  ['Education Statistics Survey 2025', 'Education', '01 Feb 2025', '28 Feb 2025', 'Completed'],
  ['Health Facility Assessment Survey', 'Health', '15 Jan 2025', '15 Feb 2025', 'Completed'],
]

const questionTypes = [
  'Text (Short)',
  'Text (Long)',
  'Number',
  'Single Choice',
  'Multiple Choice',
  'Date',
  'Yes / No',
  'Dropdown',
]

function MetricCard({ label, value, note }) {
  return (
    <article className="metric-card">
      <p>{label}</p>
      <strong>{value}</strong>
      <span>{note}</span>
    </article>
  )
}

function Dashboard() {
  const [dashboardData, setDashboardData] = useState({
    surveys: [],
    households: [],
    respondents: [],
    interviews: [],
    qualityScore: null,
  })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false

    async function loadDashboardData() {
      setLoading(true)
      setError('')

      try {
        const endpoints = ['surveys', 'households', 'respondents', 'interviews']
        const [collections, validationData] = await Promise.all([
          Promise.all(endpoints.map(async (endpoint) => {
          const response = await fetch(`${API_BASE_URL}/${endpoint}/`, {
            credentials: 'include',
            headers: { Accept: 'application/json' },
          })
          const data = await response.json()

          if (!response.ok) {
            throw new Error(data.detail || `Could not load ${endpoint} (HTTP ${response.status}).`)
          }
          if (!Array.isArray(data)) {
            throw new Error(`The ${endpoint} endpoint returned an unexpected response.`)
          }
          return data
          })),
          apiRequest(`${API_BASE_URL}/validation/issues/`),
        ])

        if (!cancelled) {
          setDashboardData({
            surveys: collections[0],
            households: collections[1],
            respondents: collections[2],
            interviews: collections[3],
            qualityScore: validationData.summary?.quality_score ?? 100,
          })
        }
      } catch (requestError) {
        if (!cancelled) setError(requestError.message)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    loadDashboardData()
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  const { surveys, households, respondents, interviews } = dashboardData
  const activeSurveyCount = surveys.filter((survey) => survey.status === 'active').length
  const completedInterviewCount = interviews.filter((interview) => interview.status === 'completed').length
  const inProgressInterviewCount = interviews.filter((interview) => interview.status === 'in_progress').length
  const surveyStatuses = [
    { key: 'draft', label: 'Draft' },
    { key: 'active', label: 'Active' },
    { key: 'completed', label: 'Completed' },
    { key: 'archived', label: 'Archived' },
  ].map((status) => ({
    ...status,
    count: surveys.filter((survey) => survey.status === status.key).length,
  }))
  const largestStatusCount = Math.max(1, ...surveyStatuses.map((status) => status.count))
  const respondentSexCounts = {
    female: respondents.filter((respondent) => respondent.sex === 'female').length,
    male: respondents.filter((respondent) => respondent.sex === 'male').length,
    other: respondents.filter((respondent) => respondent.sex === 'other').length,
    notReported: respondents.filter((respondent) => respondent.sex === 'not_reported').length,
  }
  const interviewStatuses = [
    { key: 'completed', label: 'Completed' },
    { key: 'in_progress', label: 'In progress' },
    { key: 'not_started', label: 'Not started' },
  ].map((status) => ({
    ...status,
    count: interviews.filter((interview) => interview.status === status.key).length,
  }))

  function formatDate(value) {
    if (!value) return 'Not set'
    const [year, month, day] = value.split('-')
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
    return `${day} ${monthNames[Number(month) - 1]} ${year}`
  }

  function formatStatus(value) {
    return value
      ? value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
      : 'Unknown'
  }

  const metrics = [
    { label: 'Total Surveys', value: loading ? '…' : surveys.length, note: `${activeSurveyCount} active` },
    { label: 'Total Households', value: loading ? '…' : households.length, note: 'All recorded households' },
    { label: 'Total Respondents', value: loading ? '…' : respondents.length, note: 'All recorded respondents' },
    {
      label: 'Completed Interviews',
      value: loading ? '…' : completedInterviewCount,
      note: `${inProgressInterviewCount} in progress`,
    },
    { label: 'Data Quality Score', value: loading ? '…' : `${dashboardData.qualityScore ?? 100}%`, note: 'Based on current validation checks' },
  ]

  return (
    <>
      <section className="metric-grid" aria-label="Survey summary">
        {metrics.map((metric) => (
          <MetricCard key={metric.label} {...metric} />
        ))}
      </section>

      {error && (
        <p role="alert" style={{ color: '#a33b36', fontSize: '13px' }}>
          Could not load dashboard data: {error}
        </p>
      )}

      <section className="dashboard-grid">
        <article className="panel district-panel">
          <h3>Surveys by Status</h3>
          <div className="bar-chart">
            {surveyStatuses.map((status) => (
              <div className="bar-column" key={status.key}>
                <div className="bar-track">
                  <div
                    className="bar"
                    style={{
                      height: status.count
                        ? `${Math.max(8, (status.count / largestStatusCount) * 100)}%`
                        : '0%',
                    }}
                  />
                </div>
                <span>{status.label} ({status.count})</span>
              </div>
            ))}
          </div>
        </article>

        <article className="panel">
          <h3>Gender Distribution</h3>
          {respondents.length === 0 ? (
            <p className="empty-state">No respondent records yet.</p>
          ) : (
            <ul className="legend">
              <li>Female <strong>{respondentSexCounts.female}</strong></li>
              <li>Male <strong>{respondentSexCounts.male}</strong></li>
              <li>Other <strong>{respondentSexCounts.other}</strong></li>
              <li>Not reported <strong>{respondentSexCounts.notReported}</strong></li>
            </ul>
          )}
        </article>

        <article className="panel">
          <h3>Interviews by Status</h3>
          {interviews.length === 0 ? (
            <p className="empty-state">No interviews recorded yet.</p>
          ) : (
            <ul className="legend">
              {interviewStatuses.map((status) => (
                <li key={status.key}>{status.label} <strong>{status.count}</strong></li>
              ))}
            </ul>
          )}
        </article>

        <article className="panel">
          <h3>Urban / Rural</h3>
          <p className="empty-state">Household settlement type will appear here when collected.</p>
        </article>

        <article className="panel recent-surveys">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
            <h3>Recent Surveys</h3>
            <button
              className="text-button"
              type="button"
              onClick={() => setReloadKey((current) => current + 1)}
              disabled={loading}
            >
              Refresh
            </button>
          </div>

          <div className="table-scroll">
            <table>
              <thead>
                <tr><th>Survey Name</th><th>Start Date</th><th>Status</th></tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan="3" className="empty-state">Loading dashboard data...</td></tr>
                ) : surveys.length === 0 ? (
                  <tr><td colSpan="3" className="empty-state">No surveys yet.</td></tr>
                ) : (
                  [...surveys]
                    .sort((a, b) => (b.start_date || '').localeCompare(a.start_date || ''))
                    .slice(0, 5)
                    .map((survey) => (
                      <tr key={survey.id}>
                        <td>{survey.name}</td>
                        <td>{formatDate(survey.start_date)}</td>
                        <td>
                          <span className={`status-badge ${survey.status}`}>
                            {formatStatus(survey.status)}
                          </span>
                        </td>
                      </tr>
                    ))
                )}
              </tbody>
            </table>
          </div>
        </article>

        <article className="panel activity-panel">
          <h3>Recent Activities</h3>
          <p className="empty-state">Activity history will appear here when activity tracking is connected.</p>
        </article>
      </section>
    </>
  )
}
function SurveyManagement() {
  const [search, setSearch] = useState('')
  const [surveys, setSurveys] = useState([])
  const [organizations, setOrganizations] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [selectedDetails, setSelectedDetails] = useState(null)
  const [form, setForm] = useState({
    name: '',
    organization: '',
    survey_type: 'household',
    description: '',
    start_date: '',
    end_date: '',
    status: 'draft',
  })

  function getCsrfToken() {
    const cookie = document.cookie.split('; ').find((item) => item.startsWith('csrftoken='))
    return cookie ? decodeURIComponent(cookie.slice('csrftoken='.length)) : ''
  }

  function formatLabel(value) {
    return value ? value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()) : '—'
  }

  function formatDate(value) {
    if (!value) return '—'
    const [year, month, day] = value.split('-')
    return `${day} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(month) - 1]} ${year}`
  }

  async function loadSurveys() {
    try {
      const [surveyResponse, organizationResponse] = await Promise.all([
        fetch(`${API_BASE_URL}/surveys/`, {
          credentials: 'include',
          headers: { Accept: 'application/json' },
        }),
        fetch(`${API_BASE_URL}/organizations/`, {
          credentials: 'include',
          headers: { Accept: 'application/json' },
        }),
      ])
      const [data, organizationData] = await Promise.all([
        surveyResponse.json(),
        organizationResponse.json(),
      ])
      if (!surveyResponse.ok) {
        throw new Error(data.detail || `Could not load surveys (HTTP ${surveyResponse.status}).`)
      }
      if (!organizationResponse.ok) {
        throw new Error(organizationData.detail || `Could not load organizations (HTTP ${organizationResponse.status}).`)
      }
      setOrganizations(organizationData)
      setSurveys(data.map((survey) => ({
        ...survey,
        typeLabel: formatLabel(survey.survey_type),
        statusLabel: formatLabel(survey.status),
        startDateLabel: formatDate(survey.start_date),
        endDateLabel: formatDate(survey.end_date),
      })))
    } catch (requestError) {
      setError(`${requestError.message} Check that Django is running and that CORS is configured.`)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadSurveys()
  }, [])

  function updateForm(event) {
    const { name, value } = event.target
    setForm((current) => ({ ...current, [name]: value }))
  }

  function openNewSurveyForm() {
    setEditingId(null)
    const defaultOrganization = organizations.find((organization) => organization.can_create_surveys)
    setForm({
      name: '',
      organization: String(defaultOrganization?.id || ''),
      survey_type: 'household',
      description: '',
      start_date: '',
      end_date: '',
      status: 'draft',
    })
    setShowForm(true)
    setMessage('')
  }

  function openEditSurveyForm(survey) {
    setEditingId(survey.id)
    setForm({
      name: survey.name,
      organization: String(survey.organization),
      survey_type: survey.survey_type,
      description: survey.description || '',
      start_date: survey.start_date || '',
      end_date: survey.end_date || '',
      status: survey.status,
    })
    setShowForm(true)
    setMessage('')
  }

  async function saveSurvey(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setMessage('')
    const method = editingId ? 'PATCH' : 'POST'
    const { organization, ...surveyFields } = form

    try {
      const response = await fetch(
        editingId ? `${API_BASE_URL}/surveys/${editingId}/` : `${API_BASE_URL}/surveys/`,
        {
          method,
          credentials: 'include',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'X-CSRFToken': getCsrfToken(),
          },
          body: JSON.stringify({
            ...surveyFields,
            ...(!editingId && organization ? { organization } : {}),
            start_date: form.start_date || null,
            end_date: form.end_date || null,
          }),
        },
      )
      const data = await response.json()
      if (!response.ok) {
        throw new Error(data.detail || JSON.stringify(data))
      }
      setShowForm(false)
      setEditingId(null)
      setMessage(method === 'POST' ? 'Survey created successfully.' : 'Survey updated successfully.')
      setLoading(true)
      await loadSurveys()
    } catch (requestError) {
      setError(`${requestError.message} Sign in to Django at http://localhost:8000/admin/ and try again.`)
    } finally {
      setSaving(false)
    }
  }

  async function deleteSurvey(survey) {
    if (!window.confirm(`Delete “${survey.name}”?`)) return
    setError('')
    setMessage('')
    try {
      const response = await fetch(`${API_BASE_URL}/surveys/${survey.id}/`, {
        method: 'DELETE',
        credentials: 'include',
        headers: { 'X-CSRFToken': getCsrfToken() },
      })
      if (!response.ok) {
        const data = await response.json()
        throw new Error(data.detail || `Could not delete survey (HTTP ${response.status}).`)
      }
      setMessage('Survey deleted successfully.')
      setSelectedDetails(null)
      setLoading(true)
      await loadSurveys()
    } catch (requestError) {
      setError(`${requestError.message} Sign in to Django at http://localhost:8000/admin/ and try again.`)
    }
  }

  const visibleSurveys = surveys.filter((survey) =>
    `${survey.name} ${survey.typeLabel} ${survey.statusLabel} ${survey.description}`
      .toLowerCase()
      .includes(search.toLowerCase()),
  )

  return (
    <section className="panel survey-management">
      <div className="survey-toolbar">
        <input
          type="search"
          placeholder="Search surveys..."
          aria-label="Search surveys"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        {organizations.some((organization) => organization.can_create_surveys) && (
          <button className="primary-button" type="button" onClick={openNewSurveyForm}>
            + New Survey
          </button>
        )}
      </div>

      {error && <p role="alert" style={{ margin: '0 0 12px', color: '#a33b36', fontSize: '12px' }}>{error}</p>}
      {message && <p role="status" style={{ margin: '0 0 12px', color: '#36714a', fontSize: '12px' }}>{message}</p>}

      {showForm && (
        <form onSubmit={saveSurvey} className="panel" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px', marginBottom: '16px', padding: '16px', background: '#f8fafb' }}>
          <label style={{ display: 'grid', gap: '6px', color: '#526169', fontSize: '12px' }}>
            Survey name
            <input name="name" required maxLength="200" value={form.name} onChange={updateForm} />
          </label>
          {!editingId && organizations.filter((organization) => organization.can_create_surveys).length > 1 && (
            <label style={{ display: 'grid', gap: '6px', color: '#526169', fontSize: '12px' }}>
              Organization
              <select name="organization" required value={form.organization} onChange={updateForm}>
                {organizations.filter((organization) => organization.can_create_surveys).map((organization) => (
                  <option key={organization.id} value={organization.id}>{organization.name}</option>
                ))}
              </select>
            </label>
          )}
          <label style={{ display: 'grid', gap: '6px', color: '#526169', fontSize: '12px' }}>
            Type
            <select name="survey_type" value={form.survey_type} onChange={updateForm}>
              <option value="household">Household</option><option value="ict">ICT</option>
              <option value="agriculture">Agriculture</option><option value="education">Education</option>
              <option value="health">Health</option><option value="other">Other</option>
            </select>
          </label>
          <label style={{ display: 'grid', gap: '6px', color: '#526169', fontSize: '12px' }}>
            Start date
            <input name="start_date" type="date" value={form.start_date} onChange={updateForm} />
          </label>
          <label style={{ display: 'grid', gap: '6px', color: '#526169', fontSize: '12px' }}>
            End date
            <input name="end_date" type="date" value={form.end_date} onChange={updateForm} />
          </label>
          <label style={{ display: 'grid', gap: '6px', color: '#526169', fontSize: '12px' }}>
            Status
            <select name="status" value={form.status} onChange={updateForm}>
              <option value="draft">Draft</option><option value="active">Active</option>
              <option value="completed">Completed</option><option value="archived">Archived</option>
            </select>
          </label>
          <label style={{ display: 'grid', gap: '6px', color: '#526169', fontSize: '12px', gridColumn: '1 / -1' }}>
            Description
            <textarea name="description" rows="3" value={form.description} onChange={updateForm} />
          </label>
          <div style={{ display: 'flex', gap: '8px', gridColumn: '1 / -1' }}>
            <button className="primary-button" type="submit" disabled={saving}>
              {saving ? 'Saving...' : editingId ? 'Save Changes' : 'Create Survey'}
            </button>
            <button className="secondary-button" type="button" onClick={() => setShowForm(false)}>Cancel</button>
          </div>
        </form>
      )}

      <div className="table-scroll">
        <table>
          <thead>
            <tr><th>Survey Code</th><th>Survey Name</th><th>Type</th><th>Start Date</th><th>End Date</th><th>Status</th><th>Actions</th></tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan="7" className="empty-state">Loading surveys...</td></tr>
            ) : visibleSurveys.map((survey) => (
              <tr key={survey.id}>
                <td><code>{survey.code}</code></td>
                <td>{survey.name}</td>
                <td>{survey.typeLabel}</td>
                <td>{survey.startDateLabel}</td>
                <td>{survey.endDateLabel}</td>
                <td><span className={`status-badge ${survey.status}`}>{survey.statusLabel}</span></td>
                <td className="row-actions">
                  <button type="button" aria-label={`Edit ${survey.name}`} onClick={() => openEditSurveyForm(survey)}>✎</button>
                  <button type="button" aria-label={`View ${survey.name}`} onClick={() => setSelectedDetails(survey)}>◉</button>
                  <button type="button" aria-label={`Delete ${survey.name}`} onClick={() => deleteSurvey(survey)}>⌫</button>
                </td>
              </tr>
            ))}
            {!loading && visibleSurveys.length === 0 && (
              <tr><td colSpan="7" className="empty-state">{search ? 'No matching surveys found.' : 'No surveys yet. Create the first one.'}</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="table-footer">
        <span>Showing {visibleSurveys.length} of {surveys.length} surveys</span>
        <button className="text-button" type="button" onClick={loadSurveys}>Refresh</button>
      </div>

      {selectedDetails && (
        <div className="panel" style={{ marginTop: '16px', padding: '16px', background: '#f8fafb' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px' }}>
            <h3 style={{ margin: 0 }}>{selectedDetails.name}</h3>
            <button className="secondary-button" type="button" onClick={() => setSelectedDetails(null)}>Close</button>
          </div>
          <p style={{ marginTop: '10px', color: '#526169', fontSize: '12px' }}>
            Survey code: <code>{selectedDetails.code}</code>
          </p>
          <p style={{ marginTop: '10px', color: '#526169', fontSize: '12px' }}>
            {selectedDetails.description || 'No description provided.'}
          </p>
        </div>
      )}
    </section>
  )
}

const starterQuestionnaireQuestions = [
  { label: 'District', type: 'Dropdown', required: true, options: ['Central', 'Eastern', 'Northern', 'Western'] },
  { label: 'Parish', type: 'Dropdown', required: true, options: [] },
  { label: 'Village / EA', type: 'Text (Short)', required: true, options: [] },
  { label: 'Name of Household Head', type: 'Text (Short)', required: true, options: [] },
  { label: 'Sex', type: 'Single Choice', required: true, options: ['Male', 'Female'] },
]

function makeSection(title, questions = [], description = '') {
  return { clientKey: `section-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, title, description, questions }
}

function makeQuestionKey() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (character) => {
    const random = Math.floor(Math.random() * 16)
    return (character === 'x' ? random : (random & 0x3) | 0x8).toString(16)
  })
}

function starterQuestionnaireSections() {
  return [makeSection('Household Information', starterQuestionnaireQuestions.map((question) => ({
    question_key: makeQuestionKey(),
    min_value: '',
    max_value: '',
    min_length: '',
    max_length: '',
    min_selections: '',
    max_selections: '',
    ...question,
    options: [...question.options],
  })))]
}

function readLocalQuestionnaire(surveyName) {
  try {
    const saved = localStorage.getItem(`nsdmap:questionnaire:${surveyName}`)
    if (!saved) return starterQuestionnaireQuestions

    const parsed = JSON.parse(saved)
    return Array.isArray(parsed) ? parsed : starterQuestionnaireQuestions
  } catch {
    return starterQuestionnaireQuestions
  }
}

const questionTypeToApi = {
  'Text (Short)': 'short_text',
  'Text (Long)': 'long_text',
  Number: 'number',
  'Single Choice': 'single_choice',
  'Multiple Choice': 'multiple_choice',
  Date: 'date',
  'Yes / No': 'yes_no',
  Dropdown: 'dropdown',
}

const questionTypeFromApi = Object.fromEntries(
  Object.entries(questionTypeToApi).map(([label, value]) => [value, label]),
)

function sectionsFromQuestionnaire(questionnaire, surveyName = '') {
  if (!questionnaire?.sections?.length) {
    const legacyQuestions = readLocalQuestionnaire(surveyName)
    return [makeSection('Household Information', legacyQuestions.map((question) => ({
      question_key: question.question_key || makeQuestionKey(),
      min_value: '',
      max_value: '',
      min_length: '',
      max_length: '',
      min_selections: '',
      max_selections: '',
      ...question,
      options: [...(question.options || [])],
    })))]
  }
  return questionnaire.sections.map((section) => makeSection(
    section.title,
    (section.questions || []).map((question) => ({
      question_key: question.question_key,
      label: question.label,
      type: questionTypeFromApi[question.question_type] || 'Text (Short)',
      required: question.required,
      min_value: question.min_value ?? '',
      max_value: question.max_value ?? '',
      min_length: question.min_length ?? '',
      max_length: question.max_length ?? '',
      min_selections: question.min_selections ?? '',
      max_selections: question.max_selections ?? '',
      display_source_key: question.display_source_key || '',
      display_operator: question.display_operator || '',
      display_value: question.display_value == null ? '' : String(question.display_value),
      options: (question.options || []).map((option) => option.label),
    })),
    section.description || '',
  ))
}

function getCsrfToken() {
  const cookie = document.cookie.split('; ').find((item) => item.startsWith('csrftoken='))
  return cookie ? decodeURIComponent(cookie.slice('csrftoken='.length)) : ''
}

async function apiRequest(url, { method = 'GET', body } = {}) {
  const headers = { Accept: 'application/json' }
  const options = { method, credentials: 'include', headers }

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
    headers['X-CSRFToken'] = getCsrfToken()
    options.body = JSON.stringify(body)
  }

  const response = await fetch(url, options)
  const data = response.status === 204 ? null : await response.json().catch(() => null)

  if (!response.ok) {
    const error = new Error(data?.detail || (data ? JSON.stringify(data) : `Request failed (HTTP ${response.status}).`))
    error.status = response.status
    throw error
  }

  return data
}
function QuestionnaireBuilder() {
  const [surveys, setSurveys] = useState([])
  const [questionnaires, setQuestionnaires] = useState([])
  const [selectedSurvey, setSelectedSurvey] = useState('')
  const [loadingSurveys, setLoadingSurveys] = useState(true)
  const [saving, setSaving] = useState(false)
  const [surveyError, setSurveyError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [activeTab, setActiveTab] = useState('Structure')
  const [selectedQuestion, setSelectedQuestion] = useState(0)
  const [selectedSection, setSelectedSection] = useState(0)
  const [sections, setSections] = useState(starterQuestionnaireSections)
  const [saveMessage, setSaveMessage] = useState('')

  useEffect(() => {
    let cancelled = false

    async function loadBuilderData() {
      setLoadingSurveys(true)
      setSurveyError('')

      try {
        const [surveyData, questionnaireData] = await Promise.all([
          apiRequest(`${API_BASE_URL}/surveys/`),
          apiRequest(`${API_BASE_URL}/questionnaires/`),
        ])

        if (!Array.isArray(surveyData) || !Array.isArray(questionnaireData)) {
          throw new Error('The API returned an unexpected response.')
        }
        if (cancelled) return

        setSurveys(surveyData)
        setQuestionnaires(questionnaireData)

        const firstSurvey = surveyData[0]
        if (firstSurvey) {
          setSelectedSurvey(firstSurvey.name)
          const existing = questionnaireData.find(
            (item) => String(item.survey) === String(firstSurvey.id),
          )
          setSections(sectionsFromQuestionnaire(existing, firstSurvey.name))
        } else {
          setSelectedSurvey('')
          setSections(starterQuestionnaireSections())
        }
      } catch (error) {
        if (!cancelled) {
          setSurveyError(error.message)
          setSelectedSurvey('')
          setSections(starterQuestionnaireSections())
        }
      } finally {
        if (!cancelled) setLoadingSurveys(false)
      }
    }

    loadBuilderData()
    return () => {
      cancelled = true
    }
  }, [])

  const currentSection = sections[selectedSection]
  const questions = currentSection?.questions || []
  const currentQuestion = questions[selectedQuestion]
  const selectedSurveyRecord = surveys.find((survey) => survey.name === selectedSurvey)
  const existingQuestionnaire = questionnaires.find(
    (item) => String(item.survey) === String(selectedSurveyRecord?.id),
  )
  const orderedQuestions = sections.flatMap((section) => section.questions)
  const currentQuestionPosition = currentQuestion
    ? orderedQuestions.findIndex((question) => question.question_key === currentQuestion.question_key)
    : -1
  const conditionSources = orderedQuestions.slice(0, currentQuestionPosition)
  const selectedConditionSource = conditionSources.find(
    (question) => question.question_key === currentQuestion?.display_source_key,
  )

  function setDisplaySource(questionKey) {
    updateQuestion('display_source_key', questionKey)
    updateQuestion('display_operator', questionKey ? 'equals' : '')
    updateQuestion('display_value', '')
  }

  function setDisplayOperator(operator) {
    updateQuestion('display_operator', operator)
    if (['is_empty', 'is_not_empty', ''].includes(operator)) {
      updateQuestion('display_value', '')
    }
  }

  function addQuestion(type) {
    const newQuestion = {
      question_key: makeQuestionKey(),
      label: `New ${type} question`,
      type,
      required: false,
      min_value: '',
      max_value: '',
      min_length: '',
      max_length: '',
      min_selections: '',
      max_selections: '',
      options: type === 'Single Choice' || type === 'Multiple Choice' || type === 'Dropdown'
        ? ['Option 1', 'Option 2']
        : [],
    }

    setSections((current) => current.map((section, index) => index === selectedSection
      ? { ...section, questions: [...section.questions, newQuestion] }
      : section))
    setSelectedQuestion(questions.length)
    setSaveMessage('')
    setSaveError('')
  }

  function updateQuestion(field, value) {
    setSections((current) => current.map((section, sectionIndex) => sectionIndex === selectedSection
      ? { ...section, questions: section.questions.map((question, index) => index === selectedQuestion
        ? { ...question, [field]: value }
        : question) }
      : section))
    setSaveMessage('')
    setSaveError('')
  }

  function changeQuestionType(type) {
    setSections((current) => current.map((section, sectionIndex) => sectionIndex === selectedSection
      ? {
          ...section,
          questions: section.questions.map((question, index) => index === selectedQuestion
            ? {
                ...question,
                type,
                min_value: '',
                max_value: '',
                min_length: '',
                max_length: '',
                min_selections: '',
                max_selections: '',
              }
            : question),
        }
      : section))
    setSaveMessage('')
    setSaveError('')
  }

  function updateOption(optionIndex, value) {
    const updatedOptions = [...currentQuestion.options]
    updatedOptions[optionIndex] = value
    updateQuestion('options', updatedOptions)
  }

  function addOption() {
    updateQuestion('options', [...currentQuestion.options, `Option ${currentQuestion.options.length + 1}`])
  }

  function updateSection(field, value) {
    setSections((current) => current.map((section, index) => index === selectedSection
      ? { ...section, [field]: value }
      : section))
    setSaveMessage('')
    setSaveError('')
  }

  function addSection() {
    const next = [...sections, makeSection(`Section ${sections.length + 1}`)]
    setSections(next)
    setSelectedSection(next.length - 1)
    setSelectedQuestion(0)
    setSaveMessage('')
    setSaveError('')
  }

  function moveSection(index, direction) {
    const target = index + direction
    if (target < 0 || target >= sections.length) return
    setSections((current) => {
      const next = [...current]
      ;[next[index], next[target]] = [next[target], next[index]]
      return next
    })
    if (selectedSection === index) setSelectedSection(target)
    else if (selectedSection === target) setSelectedSection(index)
  }

  function deleteSection(index) {
    if (sections.length <= 1) {
      setSaveError('A questionnaire must keep at least one section.')
      return
    }
    const next = sections.filter((_, sectionIndex) => sectionIndex !== index)
    setSections(next)
    setSelectedSection(Math.min(selectedSection >= index ? selectedSection - 1 : selectedSection, next.length - 1))
    setSelectedQuestion(0)
    setSaveMessage('')
    setSaveError('')
  }

  function moveQuestion(index, direction) {
    const target = index + direction
    if (target < 0 || target >= questions.length) return
    setSections((current) => current.map((section, sectionIndex) => {
      if (sectionIndex !== selectedSection) return section
      const next = [...section.questions]
      ;[next[index], next[target]] = [next[target], next[index]]
      return { ...section, questions: next }
    }))
    if (selectedQuestion === index) setSelectedQuestion(target)
    else if (selectedQuestion === target) setSelectedQuestion(index)
    setSaveMessage('')
  }

  function moveQuestionToSection(targetIndex) {
    if (targetIndex === selectedSection || !currentQuestion) return
    setSections((current) => current.map((section, index) => {
      if (index === selectedSection) return { ...section, questions: section.questions.filter((_, questionIndex) => questionIndex !== selectedQuestion) }
      if (index === targetIndex) return { ...section, questions: [...section.questions, currentQuestion] }
      return section
    }))
    setSelectedSection(targetIndex)
    setSelectedQuestion(sections[targetIndex].questions.length)
    setSaveMessage('')
  }

  function deleteQuestion() {
    if (!currentQuestion) return
    setSections((current) => current.map((section, index) => index === selectedSection
      ? { ...section, questions: section.questions.filter((_, questionIndex) => questionIndex !== selectedQuestion) }
      : section))
    setSelectedQuestion(Math.max(0, selectedQuestion - 1))
    setSaveMessage('')
    setSaveError('')
  }

  function changeSurvey(surveyName) {
    const survey = surveys.find((item) => item.name === surveyName)
    const questionnaire = questionnaires.find(
      (item) => String(item.survey) === String(survey?.id),
    )

    setSelectedSurvey(surveyName)
    setSections(sectionsFromQuestionnaire(questionnaire, surveyName))
    setSelectedSection(0)
    setSelectedQuestion(0)
    setSaveMessage('')
    setSaveError('')
  }

  async function saveQuestionnaire(targetStatus = 'draft') {
    if (!selectedSurveyRecord) {
      setSaveError('Select a survey before saving its questionnaire.')
      return
    }

    setSaving(true)
    setSaveError('')
    setSaveMessage('')

    const cleanedSections = sections.map((section) => ({
      ...section,
      title: section.title.trim(),
      description: section.description.trim(),
      questions: section.questions.map((question) => ({ ...question, label: question.label.trim() })),
    }))
    const allQuestions = cleanedSections.flatMap((section) => section.questions)
    if (cleanedSections.some((section) => !section.title)) {
      setSaveError('Every section needs a title.')
      setSaving(false)
      return
    }
    if (targetStatus === 'published' && (cleanedSections.some((section) => section.questions.length === 0) || allQuestions.some((question) => !question.label))) {
      setSaveError('To publish, give every section a question and every question a label.')
      setSaving(false)
      return
    }
    if (allQuestions.some((question) => ['Single Choice', 'Multiple Choice', 'Dropdown'].includes(question.type) && !(question.options || []).some((option) => String(option).trim()))) {
      setSaveError('Each choice or dropdown question needs at least one option.')
      setSaving(false)
      return
    }
    if (allQuestions.some((question) => (
      question.display_source_key
      && !['is_empty', 'is_not_empty'].includes(question.display_operator)
      && !String(question.display_value ?? '').trim()
    ))) {
      setSaveError('Each display condition needs a comparison value.')
      setSaving(false)
      return
    }

    const payload = {
      survey: selectedSurveyRecord.id,
      title: selectedSurveyRecord.name,
      description: '',
      status: targetStatus,
      sections: cleanedSections.map((section, sectionIndex) => ({
          title: section.title,
          description: section.description,
          order: sectionIndex,
          questions: section.questions.map((question, questionIndex) => {
            const sourceQuestion = allQuestions.find(
              (candidate) => candidate.question_key === question.display_source_key,
            )
            const conditionValue = !question.display_operator
              || ['is_empty', 'is_not_empty'].includes(question.display_operator)
              || question.display_value === ''
              ? null
              : sourceQuestion?.type === 'Number'
                ? Number(question.display_value)
                : sourceQuestion?.type === 'Yes / No'
                  ? question.display_value === 'true'
                  : question.display_value
            return {
              question_key: question.question_key || makeQuestionKey(),
              label: question.label.trim(),
              question_type: questionTypeToApi[question.type] || 'short_text',
              required: question.required,
              order: questionIndex,
              min_value: question.type === 'Number' && question.min_value !== ''
                ? Number(question.min_value)
                : null,
              max_value: question.type === 'Number' && question.max_value !== ''
                ? Number(question.max_value)
                : null,
              min_length: ['Text (Short)', 'Text (Long)'].includes(question.type)
                && question.min_length !== ''
                ? Number(question.min_length)
                : null,
              max_length: ['Text (Short)', 'Text (Long)'].includes(question.type)
                && question.max_length !== ''
                ? Number(question.max_length)
                : null,
              min_selections: question.type === 'Multiple Choice'
                && question.min_selections !== ''
                ? Number(question.min_selections)
                : null,
              max_selections: question.type === 'Multiple Choice'
                && question.max_selections !== ''
                ? Number(question.max_selections)
                : null,
              display_source_key: question.display_source_key || null,
              display_operator: question.display_operator || '',
              display_value: conditionValue,
              options: (question.options || []).map((option, optionIndex) => {
                const label = String(option).trim() || `Option ${optionIndex + 1}`
                return { label, value: label, order: optionIndex }
              }),
            }
          }),
        })),
    }

    try {
      localStorage.setItem(`nsdmap:questionnaire:${selectedSurvey}`, JSON.stringify(sections))

      const createVersion = existingQuestionnaire
        && existingQuestionnaire.status !== 'draft'
      const updateExisting = existingQuestionnaire && !createVersion
      const url = createVersion
        ? `${API_BASE_URL}/questionnaires/${existingQuestionnaire.id}/create-version/`
        : updateExisting
          ? `${API_BASE_URL}/questionnaires/${existingQuestionnaire.id}/`
        : `${API_BASE_URL}/questionnaires/`
      const saved = await apiRequest(url, {
        method: updateExisting ? 'PATCH' : 'POST',
        body: payload,
      })

      setQuestionnaires((current) => {
        const found = current.some((item) => item.id === saved.id)
        const updated = found
          ? current.map((item) => (item.id === saved.id ? saved : item))
          : [...current, saved]
        return updated.sort((left, right) => new Date(right.created_at) - new Date(left.created_at))
      })
      setSections(sectionsFromQuestionnaire(saved, selectedSurvey))
      setSaveMessage(targetStatus === 'published' ? 'Questionnaire published and ready for data collection.' : 'Questionnaire draft saved to the database.')
      return saved
    } catch (error) {
      setSaveError(`${error.message} Your draft remains saved in this browser.`)
      return null
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="questionnaire-builder">
      <div className="builder-toolbar">
        <div className="builder-tabs" role="tablist" aria-label="Builder view">
          {['Structure', 'Preview', 'Settings'].map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={activeTab === tab}
              className={activeTab === tab ? 'selected' : ''}
              onClick={() => setActiveTab(tab)}
            >
              {tab}
            </button>
          ))}
        </div>

        <select
          aria-label="Select survey"
          value={selectedSurvey}
          disabled={loadingSurveys || surveys.length === 0}
          onChange={(event) => changeSurvey(event.target.value)}
        >
          <option value="">
            {loadingSurveys ? 'Loading surveys...' : 'Select a survey'}
          </option>
          {surveys.map((survey) => (
            <option key={survey.id} value={survey.name}>{survey.name}</option>
          ))}
        </select>

        {selectedSurveyRecord && (
          <span className="questionnaire-version">
            Version {existingQuestionnaire?.version_number || 1}
            {existingQuestionnaire ? ` · ${existingQuestionnaire.status}` : ' · unsaved'}
          </span>
        )}
        <button className="secondary-button" type="button" onClick={() => saveQuestionnaire('draft')} disabled={!selectedSurveyRecord || loadingSurveys || saving}>
          {saving ? 'Saving...' : 'Save Draft'}
        </button>
        <button className="primary-button" type="button" onClick={() => saveQuestionnaire('published')} disabled={!selectedSurveyRecord || loadingSurveys || saving || questions.length === 0}>
          {saving ? 'Saving...' : 'Publish'}
        </button>
      </div>

      {surveyError && <p role="alert">Could not load questionnaire data: {surveyError}</p>}
      {saveError && <p role="alert">{saveError}</p>}
      {saveMessage && <p role="status">{saveMessage}</p>}

      {activeTab === 'Structure' && (
        <div className="builder-columns">
          <aside className="question-types panel">
            <h3>Question Types</h3>
            {questionTypes.map((type) => (
              <button
                type="button"
                className="question-type"
                key={type}
                onClick={() => addQuestion(type)}
              >
                + {type}
              </button>
            ))}
          </aside>

          <div className="question-list panel">
            <h3>Section 1: Household Information</h3>
            {questions.map((question, index) => (
              <button
                type="button"
                key={`${question.label}-${index}`}
                className={`question-row ${selectedQuestion === index ? 'selected' : ''}`}
                onClick={() => setSelectedQuestion(index)}
              >
                <span>Q{index + 1}. {question.label}</span>
                <small>{question.type}</small>
              </button>
            ))}
          </div>

          <aside className="question-settings panel">
            <h3>Question Settings</h3>
            {currentQuestion && (
              <>
                <label>
                  Question Label
                  <input
                    value={currentQuestion.label}
                    onChange={(event) => updateQuestion('label', event.target.value)}
                  />
                </label>

                <label>
                  Type
                  <select
                    value={currentQuestion.type}
                    onChange={(event) => changeQuestionType(event.target.value)}
                  >
                    {questionTypes.map((type) => <option key={type}>{type}</option>)}
                  </select>
                </label>

                <label className="required-setting">
                  <input
                    type="checkbox"
                    checked={currentQuestion.required}
                    onChange={(event) => updateQuestion('required', event.target.checked)}
                  />
                  Required
                </label>

                <div className="option-list">
                  <span>Conditional display</span>
                  <label>
                    Show when
                    <select
                      value={currentQuestion.display_source_key || ''}
                      onChange={(event) => setDisplaySource(event.target.value)}
                    >
                      <option value="">Always show</option>
                      {conditionSources.map((question, index) => (
                        <option key={question.question_key} value={question.question_key}>
                          Q{index + 1}. {question.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  {selectedConditionSource && (
                    <>
                      <label>
                        Condition
                        <select
                          value={currentQuestion.display_operator}
                          onChange={(event) => setDisplayOperator(event.target.value)}
                        >
                          <option value="equals">Equals</option>
                          <option value="not_equals">Does not equal</option>
                          {['Text (Short)', 'Text (Long)', 'Multiple Choice'].includes(selectedConditionSource.type) && (
                            <option value="contains">Contains</option>
                          )}
                          <option value="is_empty">Is unanswered</option>
                          <option value="is_not_empty">Has an answer</option>
                        </select>
                      </label>
                      {!['is_empty', 'is_not_empty'].includes(currentQuestion.display_operator) && (
                        <label>
                          Comparison value
                          {['Single Choice', 'Dropdown', 'Multiple Choice'].includes(selectedConditionSource.type) ? (
                            <select
                              value={currentQuestion.display_value}
                              onChange={(event) => updateQuestion('display_value', event.target.value)}
                            >
                              <option value="">Select a value</option>
                              {selectedConditionSource.options.map((option) => (
                                <option key={option} value={option}>{option}</option>
                              ))}
                            </select>
                          ) : selectedConditionSource.type === 'Yes / No' ? (
                            <select
                              value={currentQuestion.display_value}
                              onChange={(event) => updateQuestion('display_value', event.target.value)}
                            >
                              <option value="">Select an answer</option>
                              <option value="true">Yes</option>
                              <option value="false">No</option>
                            </select>
                          ) : (
                            <input
                              type={selectedConditionSource.type === 'Number' ? 'number' : 'text'}
                              value={currentQuestion.display_value}
                              onChange={(event) => updateQuestion('display_value', event.target.value)}
                            />
                          )}
                        </label>
                      )}
                    </>
                  )}
                </div>

                {currentQuestion.type === 'Number' && (
                  <>
                    <label>
                      Minimum value
                      <input
                        type="number"
                        step="any"
                        value={currentQuestion.min_value}
                        onChange={(event) => updateQuestion('min_value', event.target.value)}
                      />
                    </label>
                    <label>
                      Maximum value
                      <input
                        type="number"
                        step="any"
                        value={currentQuestion.max_value}
                        onChange={(event) => updateQuestion('max_value', event.target.value)}
                      />
                    </label>
                  </>
                )}
                {['Text (Short)', 'Text (Long)'].includes(currentQuestion.type) && (
                  <>
                    <label>
                      Minimum characters
                      <input
                        type="number"
                        min="0"
                        value={currentQuestion.min_length}
                        onChange={(event) => updateQuestion('min_length', event.target.value)}
                      />
                    </label>
                    <label>
                      Maximum characters
                      <input
                        type="number"
                        min="0"
                        max="10000"
                        value={currentQuestion.max_length}
                        onChange={(event) => updateQuestion('max_length', event.target.value)}
                      />
                    </label>
                  </>
                )}
                {currentQuestion.type === 'Multiple Choice' && (
                  <>
                    <label>
                      Minimum selections
                      <input
                        type="number"
                        min="0"
                        value={currentQuestion.min_selections}
                        onChange={(event) => updateQuestion('min_selections', event.target.value)}
                      />
                    </label>
                    <label>
                      Maximum selections
                      <input
                        type="number"
                        min="0"
                        max={currentQuestion.options.length}
                        value={currentQuestion.max_selections}
                        onChange={(event) => updateQuestion('max_selections', event.target.value)}
                      />
                    </label>
                  </>
                )}

                {currentQuestion.options.length > 0 && (
                  <div className="option-list">
                    <span>Options</span>
                    {currentQuestion.options.map((option, index) => (
                      <input
                        key={`${selectedQuestion}-${index}`}
                        value={option}
                        aria-label={`Option ${index + 1}`}
                        onChange={(event) => updateOption(index, event.target.value)}
                      />
                    ))}
                    <button type="button" className="secondary-button" onClick={addOption}>
                      + Add Option
                    </button>
                  </div>
                )}
              </>
            )}
          </aside>
        </div>
      )}

      {activeTab === 'Preview' && (
        <div className="panel questionnaire-preview">
          <h3>{selectedSurvey || 'Select a survey'}</h3>
          {questions.map((question, index) => (
            <div className="preview-question" key={`${question.label}-${index}`}>
              <span>{question.label}{question.required ? ' *' : ''}</span>

              {question.type === 'Dropdown' && (
                <select disabled defaultValue="">
                  <option value="">Select an option</option>
                  {(question.options || []).map((option, optionIndex) => (
                    <option key={`${option}-${optionIndex}`}>{option}</option>
                  ))}
                </select>
              )}

              {question.type === 'Single Choice' && (
                <div>
                  {(question.options || []).map((option, optionIndex) => (
                    <label key={`${option}-${optionIndex}`}>
                      <input type="radio" name={`preview-question-${index}`} disabled />
                      {option}
                    </label>
                  ))}
                </div>
              )}

              {question.type === 'Multiple Choice' && (
                <div>
                  {(question.options || []).map((option, optionIndex) => (
                    <label key={`${option}-${optionIndex}`}>
                      <input type="checkbox" disabled />
                      {option}
                    </label>
                  ))}
                </div>
              )}

              {question.type === 'Yes / No' && (
                <select disabled defaultValue="">
                  <option value="">Select an answer</option>
                  <option>Yes</option>
                  <option>No</option>
                </select>
              )}

              {question.type === 'Date' && <input type="date" disabled />}
              {question.type === 'Number' && <input type="number" disabled />}
              {question.type === 'Text (Long)' && <textarea rows="3" disabled />}
              {question.type === 'Text (Short)' && <input type="text" disabled />}
            </div>
          ))}
        </div>
      )}
      {activeTab === 'Settings' && (
        <div className="panel questionnaire-preview">
          <h3>Questionnaire Settings</h3>
          <label className="preview-question">
            Questionnaire title
            <input value={selectedSurvey} readOnly />
          </label>
          <p>Choose a survey above to manage its questionnaire.</p>
          {selectedSurveyRecord && <p>Current version: <strong>{existingQuestionnaire?.status || 'Not saved'}</strong></p>}
          <p>Published versions are locked. Editing and saving creates a new questionnaire version.</p>
        </div>
      )}
    </section>
  )
}
function DataCollection({ userId }) {
  const [surveys, setSurveys] = useState([])
  const [questionnaires, setQuestionnaires] = useState([])
  const [selectedSurveyId, setSelectedSurveyId] = useState('')
  const [interviews, setInterviews] = useState([])
  const [savedOfflineDrafts, setSavedOfflineDrafts] = useState([])
  const [loadingSurveys, setLoadingSurveys] = useState(true)
  const [loadingInterviews, setLoadingInterviews] = useState(false)
  const [saving, setSaving] = useState(false)
  const [reviewingInterviewId, setReviewingInterviewId] = useState(null)
  const [reviewNotes, setReviewNotes] = useState({})
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [activeInterviewId, setActiveInterviewId] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [formData, setFormData] = useState({ district: '', parish: '', village: '', region: '' })

  useEffect(() => {
    let cancelled = false
    async function loadSurveys() {
      try {
        const [data, questionnaireData] = await Promise.all([
          apiRequest(API_BASE_URL + '/surveys/'),
          apiRequest(API_BASE_URL + '/questionnaires/'),
        ])
        if (!cancelled) {
          setSurveys(data)
          setQuestionnaires(questionnaireData)
          setSelectedSurveyId((current) => current || (data[0] ? String(data[0].id) : ''))
        }
      } catch (requestError) {
        if (!cancelled) setError(requestError.message)
      } finally {
        if (!cancelled) setLoadingSurveys(false)
      }
    }
    loadSurveys()
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    let cancelled = false
    listOfflineDraftsForUser(userId).then((drafts) => {
      if (!cancelled) setSavedOfflineDrafts(drafts)
    }).catch((storageError) => {
      if (!cancelled) setError(storageError.message)
    })
    return () => { cancelled = true }
  }, [reloadKey, userId])

  useEffect(() => {
    let cancelled = false
    if (!selectedSurveyId) {
      setInterviews([])
      return () => { cancelled = true }
    }
    async function loadInterviews() {
      setLoadingInterviews(true)
      try {
        const data = await apiRequest(API_BASE_URL + '/interviews/?survey=' + encodeURIComponent(selectedSurveyId))
        if (!cancelled) setInterviews(data)
      } catch (requestError) {
        if (!cancelled) setError(requestError.message)
      } finally {
        if (!cancelled) setLoadingInterviews(false)
      }
    }
    loadInterviews()
    return () => { cancelled = true }
  }, [selectedSurveyId, reloadKey])

  function updateField(event) {
    const { name, value } = event.target
    setFormData((current) => ({ ...current, [name]: value }))
    setError('')
    setMessage('')
  }

  async function saveHousehold(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setMessage('')
    try {
      const household = await apiRequest(API_BASE_URL + '/households/', {
        method: 'POST',
        body: {
          survey: Number(selectedSurveyId),
          district: formData.district.trim(),
          parish: formData.parish.trim(),
          village_ea: formData.village.trim(),
          region: formData.region,
        },
      })
      const interview = await apiRequest(API_BASE_URL + '/interviews/', {
        method: 'POST',
        body: {
          survey: Number(selectedSurveyId),
          household: household.id,
          status: 'in_progress',
        },
      })
      setFormData({ district: '', parish: '', village: '', region: '' })
      setMessage('Household ' + household.household_id + ' was saved. Complete its interview below.')
      setActiveInterviewId(interview.id)
      setReloadKey((current) => current + 1)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setSaving(false)
    }
  }

  async function submitReview(interview, decision) {
    const note = (reviewNotes[interview.id] || '').trim()
    if (decision === 'needs_revision' && !note) {
      setError('Add a note before requesting revisions.')
      return
    }
    setError('')
    setMessage('')
    setReviewingInterviewId(interview.id)
    try {
      const updatedInterview = await apiRequest(
        API_BASE_URL + '/interviews/' + interview.id + '/review/',
        { method: 'POST', body: { decision, note } },
      )
      setInterviews((current) => current.map((item) => (
        item.id === updatedInterview.id ? updatedInterview : item
      )))
      setMessage(decision === 'approved'
        ? 'Interview approved.'
        : 'Interview returned for revision.')
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setReviewingInterviewId(null)
    }
  }

  function formatStatus(value) {
    return value ? value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()) : 'Unknown'
  }

  const hasQuestionnaire = questionnaires.some(
    (questionnaire) => String(questionnaire.survey) === String(selectedSurveyId) && questionnaire.status === 'published',
  )

  if (activeInterviewId) {
    return (
      <InterviewWorkspace
        interviewId={activeInterviewId}
        userId={userId}
        onClose={() => setActiveInterviewId(null)}
        onComplete={() => setReloadKey((current) => current + 1)}
      />
    )
  }

  return (
    <div style={{ display: 'grid', gap: '14px' }}>
      <form className="panel collection-panel" onSubmit={saveHousehold}>
        <div className="collection-meta">
          <label>
            Survey
            <select
              value={selectedSurveyId}
              onChange={(event) => setSelectedSurveyId(event.target.value)}
              required
              disabled={loadingSurveys || surveys.length === 0}
            >
              <option value="">{loadingSurveys ? 'Loading surveys...' : 'Select a survey'}</option>
              {surveys.map((survey) => <option key={survey.id} value={survey.id}>{survey.name}</option>)}
            </select>
          </label>
          <label>Household ID<input value="Assigned after saving" readOnly /></label>
        </div>

        <div className="collection-section-heading">
          <div>
            <h3>Household Information</h3>
            <p>Save a household, then capture answers using the questionnaire assigned to its survey.</p>
          </div>
        </div>

        {!loadingSurveys && selectedSurveyId && !hasQuestionnaire && (
          <p role="status" className="form-error">Publish a questionnaire for this survey in the Questionnaires module before starting collection.</p>
        )}

        {error && <p role="alert" className="form-error">{error}</p>}
        {message && <p role="status" className="saved-message">{message}</p>}

        <div className="collection-fields">
          <label>
            District <span className="required-mark">*</span>
            <select name="district" value={formData.district} onChange={updateField} required>
              <option value="">Select District</option>
              <option value="Kampala">Kampala</option><option value="Wakiso">Wakiso</option>
              <option value="Mukono">Mukono</option><option value="Masaka">Masaka</option>
              <option value="Mbarara">Mbarara</option><option value="Gulu">Gulu</option>
            </select>
          </label>
          <label>Parish <span className="required-mark">*</span><input name="parish" value={formData.parish} onChange={updateField} placeholder="Enter Parish" required /></label>
          <label>Village / EA <span className="required-mark">*</span><input name="village" value={formData.village} onChange={updateField} placeholder="Enter Village / EA" required /></label>
          <label>
            Region <span className="required-mark">*</span>
            <select name="region" value={formData.region} onChange={updateField} required>
              <option value="">Select Region</option>
              <option value="Central">Central</option><option value="Eastern">Eastern</option>
              <option value="Northern">Northern</option><option value="Western">Western</option>
            </select>
          </label>
        </div>

        <div className="collection-actions">
          <span className="collection-progress">A household and an interview will be created together.</span>
          <button className="primary-button" type="submit" disabled={saving || loadingSurveys || !selectedSurveyId || !hasQuestionnaire}>
            {saving ? 'Saving...' : 'Save Household & Start Interview'}
          </button>
        </div>
      </form>

      {savedOfflineDrafts.length > 0 && (
        <section className="panel survey-management">
          <h3>Protected offline drafts</h3>
          <p>These drafts are encrypted on this device. Unlock each with its passphrase before syncing.</p>
          <div className="table-scroll">
            <table>
              <thead><tr><th>Interview</th><th>Last saved</th><th>Action</th></tr></thead>
              <tbody>
                {savedOfflineDrafts.map((draft) => (
                  <tr key={draft.interviewId}>
                    <td>INT-{String(draft.interviewId).padStart(6, '0')}</td>
                    <td>{new Date(draft.savedAt).toLocaleString()}</td>
                    <td>
                      <button
                        className="secondary-button"
                        type="button"
                        onClick={() => setActiveInterviewId(draft.interviewId)}
                      >
                        Unlock draft
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="panel survey-management">
        <h3>Interviews for selected survey</h3>
        <div className="table-scroll">
          <table>
            <thead><tr><th>Interview</th><th>Household</th><th>Status</th><th>Review</th><th>Started</th><th>Action</th></tr></thead>
            <tbody>
              {loadingInterviews ? (
                <tr><td colSpan="6" className="empty-state">Loading interviews...</td></tr>
              ) : interviews.map((interview) => (
                <tr key={interview.id}>
                  <td>INT-{String(interview.id).padStart(6, '0')}</td>
                  <td>{interview.household_id}</td>
                  <td><span className={'status-badge ' + interview.status}>{formatStatus(interview.status)}</span></td>
                  <td>
                    {formatStatus(interview.review_status)}
                    {interview.review_note && <div className="empty-state">{interview.review_note}</div>}
                  </td>
                  <td>{interview.started_at ? new Date(interview.started_at).toLocaleString() : '—'}</td>
                  <td>
                    {interview.can_review ? (
                      <div style={{ display: 'grid', gap: '6px', minWidth: '180px' }}>
                        <button
                          className="secondary-button"
                          type="button"
                          disabled={reviewingInterviewId === interview.id}
                          onClick={() => submitReview(interview, 'approved')}
                        >
                          Approve
                        </button>
                        <input
                          aria-label={'Revision note for interview ' + interview.id}
                          placeholder="Reason for revision"
                          value={reviewNotes[interview.id] || ''}
                          onChange={(event) => setReviewNotes((current) => ({
                            ...current,
                            [interview.id]: event.target.value,
                          }))}
                        />
                        <button
                          className="secondary-button"
                          type="button"
                          disabled={reviewingInterviewId === interview.id}
                          onClick={() => submitReview(interview, 'needs_revision')}
                        >
                          Request revision
                        </button>
                      </div>
                    ) : interview.status === 'completed'
                      ? <span className="empty-state" style={{ padding: 0 }}>Submitted</span>
                      : <button className="secondary-button" type="button" onClick={() => setActiveInterviewId(interview.id)}>Resume interview</button>}
                  </td>
                </tr>
              ))}
              {!loadingInterviews && interviews.length === 0 && (
                <tr><td colSpan="6" className="empty-state">No interviews for this survey yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}

function getVisibleInterviewQuestions(questions, answerValues) {
  const questionsByKey = new Map(
    questions.map((question) => [String(question.question_key), question]),
  )
  const visibleQuestions = []
  const visibleIds = new Set()
  for (const question of questions) {
    if (!question.display_source_key) {
      visibleQuestions.push(question)
      visibleIds.add(question.id)
      continue
    }

    const source = questionsByKey.get(String(question.display_source_key))
    if (!source || !visibleIds.has(source.id)) continue
    const answer = answerValues[source.id]
    const empty = answer === null || answer === undefined || answer === ''
      || (Array.isArray(answer) && answer.length === 0)
    let matches = false
    if (question.display_operator === 'is_empty') {
      matches = empty
    } else if (question.display_operator === 'is_not_empty') {
      matches = !empty
    } else if (!empty && question.display_operator === 'equals') {
      matches = answer === question.display_value
    } else if (!empty && question.display_operator === 'not_equals') {
      matches = answer !== question.display_value
    } else if (!empty && question.display_operator === 'contains') {
      matches = typeof answer === 'string'
        ? answer.includes(question.display_value)
        : Array.isArray(answer) && answer.includes(question.display_value)
    }
    if (matches) {
      visibleQuestions.push(question)
      visibleIds.add(question.id)
    }
  }
  return visibleQuestions
}

function getInterviewSubmission(currentSession, answerValues) {
  const questions = currentSession.questionnaire.sections.flatMap((section) => section.questions)
  return getVisibleInterviewQuestions(questions, answerValues).map((question) => ({
    question: question.id,
    answer: answerValues[question.id] ?? (question.question_type === 'multiple_choice' ? [] : null),
  }))
}

function InterviewWorkspace({ interviewId, userId, onClose, onComplete }) {
  const [session, setSession] = useState(null)
  const [answers, setAnswers] = useState({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [offlinePassphrase, setOfflinePassphrase] = useState('')
  const [offlineContext, setOfflineContext] = useState(null)
  const [offlineDraftAvailable, setOfflineDraftAvailable] = useState(false)
  const [offlineDraftChecked, setOfflineDraftChecked] = useState(false)
  const [offlineStorageError, setOfflineStorageError] = useState('')
  const [syncPending, setSyncPending] = useState(false)
  const [queuedCompletion, setQueuedCompletion] = useState(false)
  const offlineDraftId = `user:${userId}:interview:${interviewId}`
  const latestDraftRef = useRef(null)
  const syncingRef = useRef(false)

  useEffect(() => {
    let cancelled = false
    async function loadSession() {
      setLoading(true)
      setError('')
      try {
        const data = await apiRequest(API_BASE_URL + '/interviews/' + interviewId + '/session/')
        if (!cancelled) {
          setSession(data)
          const initial = {}
          const questionnaireQuestions = data.questionnaire.sections.flatMap((section) => section.questions)
          questionnaireQuestions.forEach((question) => {
            initial[question.id] = question.answer ?? (question.question_type === 'multiple_choice' ? [] : '')
          })
          const visibleIds = new Set(
            getVisibleInterviewQuestions(questionnaireQuestions, initial).map((question) => question.id),
          )
          setAnswers(Object.fromEntries(
            Object.entries(initial).filter(([questionId]) => visibleIds.has(Number(questionId))),
          ))
        }
      } catch (requestError) {
        if (!cancelled) setError(requestError.message)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    loadSession()
    return () => { cancelled = true }
  }, [interviewId])

  useEffect(() => {
    let cancelled = false
    hasOfflineDraft(offlineDraftId).then((draftExists) => {
      if (!cancelled) {
        setOfflineDraftAvailable(draftExists)
        setOfflineDraftChecked(true)
      }
    }).catch((storageError) => {
      if (!cancelled) {
        setOfflineStorageError(storageError.message)
        setOfflineDraftChecked(true)
      }
    })
    return () => { cancelled = true }
  }, [offlineDraftId])

  const questions = session?.questionnaire?.sections.flatMap((section) => section.questions) || []
  const visibleQuestions = getVisibleInterviewQuestions(questions, answers)
  const visibleQuestionIds = new Set(visibleQuestions.map((question) => question.id))
  const requiredQuestions = visibleQuestions.filter((question) => question.required)
  const answeredRequired = requiredQuestions.filter((question) => {
    const value = answers[question.id]
    return value !== undefined && value !== null && value !== '' && !(Array.isArray(value) && value.length === 0)
  }).length

  function setAnswer(question, value) {
    setAnswers((current) => {
      const next = { ...current, [question.id]: value }
      const visibleIds = new Set(
        getVisibleInterviewQuestions(questions, next).map((item) => item.id),
      )
      return Object.fromEntries(
        Object.entries(next).filter(([questionId]) => visibleIds.has(Number(questionId))),
      )
    })
    setError('')
    setMessage('')
  }

  async function enableProtectedDrafts() {
    setError('')
    setMessage('')
    try {
      const context = await createOfflineEncryptionContext(offlinePassphrase)
      await saveOfflineDraft(offlineDraftId, {
        userId: String(userId),
        interviewId,
        session,
        answers,
        complete: false,
      }, context)
      setOfflineContext(context)
      setOfflineDraftAvailable(true)
      setOfflinePassphrase('')
      setMessage('Protected offline saving is enabled for this interview.')
    } catch (storageError) {
      setError(storageError.message)
    }
  }

  async function unlockProtectedDraft() {
    setError('')
    setMessage('')
    try {
      const saved = await loadOfflineDraft(offlineDraftId, offlinePassphrase)
      if (!saved) {
        setOfflineDraftAvailable(false)
        setError('No protected offline draft was found for this interview.')
        return
      }
      if (
        String(saved.draft.userId) !== String(userId)
        || String(saved.draft.interviewId) !== String(interviewId)
        || !saved.draft.session?.questionnaire
        || typeof saved.draft.answers !== 'object'
      ) {
        setError('The protected draft does not match this user and interview.')
        return
      }
      setSession(saved.draft.session)
      setAnswers(saved.draft.answers)
      setOfflineContext(saved.context)
      setQueuedCompletion(Boolean(saved.draft.complete))
      setSyncPending(true)
      setOfflinePassphrase('')
      setMessage('Protected offline draft unlocked. It will sync when a connection is available.')
    } catch (storageError) {
      setError(storageError.message)
    }
  }

  const synchronizeOfflineDraft = useCallback(async () => {
    if (!syncPending || !offlineContext || !session || syncingRef.current) return

    syncingRef.current = true
    setSaving(true)
    setError('')
    try {
      const serverSession = await apiRequest(
        API_BASE_URL + '/interviews/' + interviewId + '/session/',
      )
      const submittedAnswers = getInterviewSubmission(session, answers)
      if (serverSession.interview.status === 'completed') {
        const remoteAnswers = getInterviewSubmission(
          serverSession,
          Object.fromEntries(
            serverSession.questionnaire.sections
              .flatMap((section) => section.questions)
              .map((question) => [
                question.id,
                question.answer ?? (question.question_type === 'multiple_choice' ? [] : null),
              ]),
          ),
        )
        const byQuestionId = (items) => items
          .slice()
          .sort((left, right) => left.question - right.question)
        if (JSON.stringify(byQuestionId(submittedAnswers)) !== JSON.stringify(byQuestionId(remoteAnswers))) {
          throw new Error('This interview was completed elsewhere with different answers. The protected draft was kept for review.')
        }
        await deleteOfflineDraft(offlineDraftId)
        setOfflineDraftAvailable(false)
        setOfflineContext(null)
        setSyncPending(false)
        setQueuedCompletion(false)
        setSession(serverSession)
        setMessage('This interview was already submitted with the same answers; the protected local copy was removed.')
        onComplete()
        return
      }

      const result = await apiRequest(
        API_BASE_URL + '/interviews/' + interviewId + '/session/',
        {
          method: 'PUT',
          body: { answers: submittedAnswers, complete: queuedCompletion },
        },
      )
      await deleteOfflineDraft(offlineDraftId)
      setOfflineDraftAvailable(false)
      setOfflineContext(null)
      setSyncPending(false)
      setQueuedCompletion(false)
      if (queuedCompletion) {
        setSession((current) => ({
          ...current,
          interview: { ...current.interview, status: 'completed' },
        }))
      }
      setMessage(result.detail)
      onComplete()
    } catch (syncError) {
      setError(syncError.message)
    } finally {
      syncingRef.current = false
      setSaving(false)
    }
  }, [
    answers,
    interviewId,
    offlineContext,
    offlineDraftId,
    onComplete,
    queuedCompletion,
    session,
    syncPending,
  ])

  useEffect(() => {
    if (!offlineContext || !session) return undefined
    latestDraftRef.current = {
      userId: String(userId),
      interviewId,
      session,
      answers,
      complete: queuedCompletion,
    }
    const timer = window.setTimeout(() => {
      saveOfflineDraft(offlineDraftId, latestDraftRef.current, offlineContext)
        .then(() => setOfflineDraftAvailable(true))
        .catch((storageError) => setOfflineStorageError(storageError.message))
    }, 500)
    return () => window.clearTimeout(timer)
  }, [
    answers,
    interviewId,
    offlineContext,
    offlineDraftId,
    queuedCompletion,
    session,
    userId,
  ])

  useEffect(() => {
    window.addEventListener('online', synchronizeOfflineDraft)
    return () => window.removeEventListener('online', synchronizeOfflineDraft)
  }, [synchronizeOfflineDraft])

  function renderQuestion(question) {
    const value = answers[question.id]
    const inputStyle = { minHeight: '38px', padding: '8px 10px', border: '1px solid #d9e0e4', borderRadius: '5px', background: '#fff', color: '#34434b', font: 'inherit' }
    if (question.question_type === 'long_text') {
      return <textarea rows="4" aria-label={question.label} style={inputStyle} minLength={question.min_length ?? undefined} maxLength={question.max_length ?? 10000} value={value ?? ''} onChange={(event) => setAnswer(question, event.target.value)} disabled={!offlineDraftChecked || session.interview.status === 'completed' || (offlineDraftAvailable && !offlineContext) || queuedCompletion} />
    }
    if (question.question_type === 'single_choice' || question.question_type === 'dropdown') {
      return (
        <select aria-label={question.label} style={inputStyle} value={value ?? ''} onChange={(event) => setAnswer(question, event.target.value)} disabled={!offlineDraftChecked || session.interview.status === 'completed' || (offlineDraftAvailable && !offlineContext) || queuedCompletion}>
          <option value="">Select an answer</option>
          {question.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      )
    }
    if (question.question_type === 'multiple_choice') {
      const selected = Array.isArray(value) ? value : []
      return (
        <div className="interview-options" role="group" aria-label={question.label}>
          {question.options.map((option) => (
            <label key={option.value}>
              <input
                type="checkbox"
                checked={selected.includes(option.value)}
                disabled={!offlineDraftChecked || session.interview.status === 'completed' || (offlineDraftAvailable && !offlineContext) || queuedCompletion || (
                  question.max_selections !== null
                  && question.max_selections !== undefined
                  && selected.length >= question.max_selections
                  && !selected.includes(option.value)
                )}
                onChange={(event) => setAnswer(question, event.target.checked ? [...selected, option.value] : selected.filter((item) => item !== option.value))}
              />
              {option.label}
            </label>
          ))}
          {(question.min_selections !== null || question.max_selections !== null) && (
            <small>
              Select {question.min_selections ?? 0}
              {question.max_selections !== null ? ` to ${question.max_selections}` : ' or more'} options.
            </small>
          )}
        </div>
      )
    }
    if (question.question_type === 'yes_no') {
      return (
        <select aria-label={question.label} style={inputStyle} value={value === true ? 'true' : value === false ? 'false' : ''} onChange={(event) => setAnswer(question, event.target.value === '' ? '' : event.target.value === 'true')} disabled={!offlineDraftChecked || session.interview.status === 'completed' || (offlineDraftAvailable && !offlineContext) || queuedCompletion}>
          <option value="">Select an answer</option><option value="true">Yes</option><option value="false">No</option>
        </select>
      )
    }
    const type = question.question_type === 'number' ? 'number' : question.question_type === 'date' ? 'date' : 'text'
    return (
      <input
        type={type}
        aria-label={question.label}
        style={inputStyle}
        min={type === 'number' ? question.min_value ?? undefined : undefined}
        max={type === 'number' ? question.max_value ?? undefined : undefined}
        minLength={type === 'text' ? question.min_length ?? undefined : undefined}
        maxLength={type === 'text' ? question.max_length ?? 10000 : undefined}
        value={value ?? ''}
        onChange={(event) => setAnswer(question, type === 'number' && event.target.value !== '' ? Number(event.target.value) : event.target.value)}
        disabled={!offlineDraftChecked || session.interview.status === 'completed' || (offlineDraftAvailable && !offlineContext) || queuedCompletion}
      />
    )
  }

  async function saveSession(complete) {
    if (offlineDraftAvailable && !offlineContext) {
      setError('Unlock the existing protected offline draft before saving this interview.')
      return
    }

    setSaving(true)
    setError('')
    setMessage('')
    const submittedAnswers = getInterviewSubmission(session, answers)
    try {
      if (!navigator.onLine) {
        if (!offlineContext) {
          throw new Error('You are offline. Enable passphrase-protected offline saving before continuing.')
        }
        await saveOfflineDraft(offlineDraftId, {
          userId: String(userId),
          interviewId,
          session,
          answers,
          complete,
        }, offlineContext)
        setOfflineDraftAvailable(true)
        setSyncPending(true)
        setQueuedCompletion(complete)
        setMessage(complete
          ? 'Interview encrypted on this device and queued for submission.'
          : 'Progress encrypted on this device and queued to sync.')
        return
      }

      const result = await apiRequest(API_BASE_URL + '/interviews/' + interviewId + '/session/', {
        method: 'PUT',
        body: { answers: submittedAnswers, complete },
      })
      if (offlineContext) {
        try {
          await deleteOfflineDraft(offlineDraftId)
          setOfflineDraftAvailable(false)
          setOfflineContext(null)
        } catch (storageError) {
          setOfflineStorageError(storageError.message)
        }
      }
      setSyncPending(false)
      setQueuedCompletion(false)
      if (complete) {
        setSession((current) => ({ ...current, interview: { ...current.interview, status: 'completed' } }))
        setMessage(result.detail)
        onComplete()
      } else {
        setMessage(result.detail)
      }
    } catch (requestError) {
      if (!requestError.status && offlineContext) {
        try {
          await saveOfflineDraft(offlineDraftId, {
            userId: String(userId),
            interviewId,
            session,
            answers,
            complete,
          }, offlineContext)
          setOfflineDraftAvailable(true)
          setSyncPending(true)
          setQueuedCompletion(complete)
          setMessage(complete
            ? 'Connection failed. Interview encrypted on this device and queued for submission.'
            : 'Connection failed. Progress encrypted on this device and queued to sync.')
        } catch (storageError) {
          setError(storageError.message)
        }
      } else {
        setError(requestError.message)
      }
    } finally {
      setSaving(false)
    }
  }

  function renderOfflineDraftControls() {
    return (
      <section className="offline-draft-panel">
        <div>
          <strong>Protected offline drafts</strong>
          <p>Drafts are encrypted on this device with AES-GCM. Your passphrase is never sent to the server or saved by the app. Keep it safe; there is no recovery option.</p>
        </div>
        {offlineStorageError && <p role="alert" className="form-error">{offlineStorageError}</p>}
        {offlineContext ? (
          <div className="offline-draft-status">
            <span>Passphrase-protected auto-save is enabled on this device.</span>
            {syncPending && (
              <button
                className="secondary-button"
                type="button"
                disabled={saving || !navigator.onLine}
                onClick={synchronizeOfflineDraft}
              >
                {saving ? 'Syncing...' : 'Sync queued draft'}
              </button>
            )}
          </div>
        ) : (
          <div className="offline-draft-form">
            <label>
              {offlineDraftAvailable ? 'Enter your offline passphrase' : 'Create an offline passphrase'}
              <input
                type="password"
                autoComplete="new-password"
                minLength={12}
                value={offlinePassphrase}
                onChange={(event) => setOfflinePassphrase(event.target.value)}
              />
            </label>
            <button
              className="secondary-button"
              type="button"
              disabled={!offlineDraftChecked || offlinePassphrase.length < 12 || loading}
              onClick={offlineDraftAvailable ? unlockProtectedDraft : enableProtectedDrafts}
            >
              {offlineDraftAvailable ? 'Unlock protected draft' : 'Enable protected offline saving'}
            </button>
            {offlineDraftAvailable && (
              <p>Unlock this saved draft before editing or saving. A different passphrase will not overwrite it.</p>
            )}
          </div>
        )}
      </section>
    )
  }

  if (loading) return <section className="panel"><p className="empty-state">Loading interview questionnaire...</p></section>

  if (!session) {
    return (
      <section className="panel interview-workspace">
        {error && <p role="alert" className="form-error">{error}</p>}
        {renderOfflineDraftControls()}
        <p>The interview session could not be loaded. Reconnect and retry, or unlock a protected offline draft if one is available.</p>
        <button className="secondary-button" type="button" onClick={onClose}>Back to Data Collection</button>
      </section>
    )
  }

  const completed = session.interview.status === 'completed'
  return (
    <section className="panel interview-workspace">
      <div className="interview-heading">
        <div>
          <h3>{session.questionnaire.title}</h3>
          <p>{session.interview.household_id} · {session.interview.survey} · {completed ? 'Completed' : 'Required answers ' + answeredRequired + ' of ' + requiredQuestions.length}</p>
        </div>
        <button className="secondary-button" type="button" onClick={onClose}>Back to Data Collection</button>
      </div>
      {renderOfflineDraftControls()}
      {error && <p role="alert" className="form-error">{error}</p>}
      {message && <p role="status" className="saved-message">{message}</p>}
      {session.questionnaire.sections.map((section) => (
        section.questions.some((question) => visibleQuestionIds.has(question.id)) && (
        <section className="interview-section" key={section.id}>
          <h4>{section.title}</h4>
          {section.description && <p>{section.description}</p>}
          {section.questions.filter((question) => visibleQuestionIds.has(question.id)).map((question) => (
            <div className="interview-question" key={question.id}>
              <span>{question.label}{question.required && <em> *</em>}</span>
              {renderQuestion(question)}
            </div>
          ))}
        </section>
        )
      ))}
      {!completed && (
        <div className="interview-actions">
          <span>
            {queuedCompletion
              ? 'Submission is encrypted and queued until sync succeeds.'
              : requiredQuestions.length
                ? answeredRequired + ' required answers entered'
                : 'No required questions in this questionnaire'}
          </span>
          {!queuedCompletion && (
            <>
              <button className="secondary-button" type="button" disabled={saving || !offlineDraftChecked || (offlineDraftAvailable && !offlineContext)} onClick={() => saveSession(false)}>{saving ? 'Saving...' : 'Save Progress'}</button>
              <button className="primary-button" type="button" disabled={saving || !offlineDraftChecked || (offlineDraftAvailable && !offlineContext)} onClick={() => saveSession(true)}>{saving ? 'Submitting...' : 'Submit Interview'}</button>
            </>
          )}
        </div>
      )}
    </section>
  )
}

function HouseholdManagement() {
  const [search, setSearch] = useState('')
  const [households, setHouseholds] = useState([])
  const [surveys, setSurveys] = useState([])
  const [samplingUnits, setSamplingUnits] = useState([])
  const [selectedHouseholdId, setSelectedHouseholdId] = useState('')
  const [members, setMembers] = useState([])
  const [form, setForm] = useState({ survey: '', sampling_unit: '', district: '', parish: '', village_ea: '', region: '' })
  const [showForm, setShowForm] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false

    async function loadData() {
      setLoading(true)
      setError('')
      try {
        const [householdData, surveyData, samplingUnitData] = await Promise.all([
          apiRequest(`${API_BASE_URL}/households/`),
          apiRequest(`${API_BASE_URL}/surveys/`),
          apiRequest(`${API_BASE_URL}/sampling-units/`),
        ])
        if (cancelled) return
        setHouseholds(householdData)
        setSurveys(surveyData)
        setSamplingUnits(samplingUnitData)
        setSelectedHouseholdId((current) => {
          const currentExists = householdData.some((household) => String(household.id) === String(current))
          return currentExists ? current : householdData[0] ? String(householdData[0].id) : ''
        })
        setForm((current) => ({ ...current, survey: current.survey || (surveyData[0] ? String(surveyData[0].id) : '') }))
      } catch (requestError) {
        if (!cancelled) setError(requestError.message)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    loadData()
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  useEffect(() => {
    let cancelled = false
    if (!selectedHouseholdId) {
      setMembers([])
      return () => { cancelled = true }
    }

    async function loadMembers() {
      try {
        const data = await apiRequest(`${API_BASE_URL}/respondents/?household=${selectedHouseholdId}`)
        if (!cancelled) setMembers(data)
      } catch (requestError) {
        if (!cancelled) setError(requestError.message)
      }
    }

    loadMembers()
    return () => {
      cancelled = true
    }
  }, [selectedHouseholdId])

  const visibleHouseholds = households.filter((household) =>
    `${household.household_id} ${household.district} ${household.parish} ${household.village_ea} ${household.region}`
      .toLowerCase()
      .includes(search.toLowerCase()),
  )
  const selectedHousehold = households.find((household) => String(household.id) === String(selectedHouseholdId))

  function updateForm(event) {
    const { name, value } = event.target
    setForm((current) => ({
      ...current,
      [name]: value,
      ...(name === 'survey' ? { sampling_unit: '' } : {}),
    }))
  }

  async function saveHousehold(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setMessage('')
    try {
      const household = await apiRequest(`${API_BASE_URL}/households/`, {
        method: 'POST',
        body: {
          survey: Number(form.survey),
          sampling_unit: form.sampling_unit ? Number(form.sampling_unit) : null,
          district: form.district.trim(),
          parish: form.parish.trim(),
          village_ea: form.village_ea.trim(),
          region: form.region,
        },
      })
      setForm({ survey: form.survey, sampling_unit: '', district: '', parish: '', village_ea: '', region: '' })
      setShowForm(false)
      setSelectedHouseholdId(String(household.id))
      setMessage(`Household ${household.household_id} added.`)
      setReloadKey((current) => current + 1)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setSaving(false)
    }
  }

  function formatLabel(value) {
    return value ? value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()) : '—'
  }

  return (
    <div style={{ display: 'grid', gap: '14px' }}>
      <section className="panel survey-management">
        <div className="survey-toolbar">
          <input
            type="search"
            placeholder="Search households..."
            aria-label="Search households"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <button className="primary-button" type="button" onClick={() => setShowForm((current) => !current)}>
            + Add Household
          </button>
          <button className="text-button" type="button" onClick={() => setReloadKey((current) => current + 1)} disabled={loading}>
            Refresh
          </button>
        </div>

        {error && <p role="alert" className="form-error">{error}</p>}
        {message && <p role="status" className="saved-message">{message}</p>}

        {showForm && (
          <form onSubmit={saveHousehold} className="collection-fields" style={{ marginBottom: '16px' }}>
            <label>
              Survey
              <select name="survey" value={form.survey} onChange={updateForm} required>
                <option value="">Select a survey</option>
                {surveys.map((survey) => <option key={survey.id} value={survey.id}>{survey.name}</option>)}
              </select>
            </label>
            <label>
              Sampling unit
              <select name="sampling_unit" value={form.sampling_unit} onChange={updateForm}>
                <option value="">Not assigned</option>
                {samplingUnits
                  .filter((unit) => String(unit.survey) === String(form.survey))
                  .map((unit) => <option key={unit.id} value={unit.id}>{unit.code} · {unit.village_ea}</option>)}
              </select>
            </label>
            <label>District<input name="district" value={form.district} onChange={updateForm} required /></label>
            <label>Parish<input name="parish" value={form.parish} onChange={updateForm} required /></label>
            <label>EA / Village<input name="village_ea" value={form.village_ea} onChange={updateForm} required /></label>
            <label>Region<input name="region" value={form.region} onChange={updateForm} required /></label>
            <div style={{ display: 'flex', alignItems: 'end', gap: '8px' }}>
              <button className="primary-button" type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save Household'}</button>
              <button className="secondary-button" type="button" onClick={() => setShowForm(false)}>Cancel</button>
            </div>
          </form>
        )}

        <div className="table-scroll">
          <table>
            <thead>
              <tr><th>HH ID</th><th>Sampling unit</th><th>District</th><th>Parish</th><th>EA / Village</th><th>Members</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan="7" className="empty-state">Loading households...</td></tr>
              ) : visibleHouseholds.map((household) => (
                <tr key={household.id} style={{ background: String(selectedHouseholdId) === String(household.id) ? '#f2f5f6' : undefined }}>
                  <td>
                    <button className="text-button" type="button" onClick={() => setSelectedHouseholdId(String(household.id))}>
                      {household.household_id}
                    </button>
                  </td>
                  <td>{household.sampling_unit_code || '—'}</td>
                  <td>{household.district}</td>
                  <td>{household.parish}</td>
                  <td>{household.village_ea}</td>
                  <td>{household.members}</td>
                  <td><button className="secondary-button" type="button" onClick={() => setSelectedHouseholdId(String(household.id))}>View members</button></td>
                </tr>
              ))}
              {!loading && visibleHouseholds.length === 0 && (
                <tr><td colSpan="7" className="empty-state">{search ? 'No matching households found.' : 'No households yet. Add the first household.'}</td></tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="table-footer">
          <span>Showing {visibleHouseholds.length} of {households.length} households</span>
        </div>
      </section>

      <section className="panel survey-management">
        <h3>Members in {selectedHousehold?.household_id || 'selected household'}</h3>
        {selectedHousehold ? (
          <>
            <p style={{ margin: '0 0 12px', color: '#718087', fontSize: '12px' }}>
              {selectedHousehold.district} · {selectedHousehold.parish} · {selectedHousehold.village_ea}
            </p>
            {members.length > 0 ? (
              <div className="table-scroll">
                <table>
                  <thead><tr><th>Person ID</th><th>Name</th><th>Sex</th><th>Age</th><th>Relationship</th></tr></thead>
                  <tbody>
                    {members.map((member) => (
                      <tr key={member.id}>
                        <td>{member.person_id}</td><td>{member.name}</td><td>{formatLabel(member.sex)}</td>
                        <td>{member.age ?? '—'}</td><td>{member.relationship || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="empty-state">No member records are available for this household yet.</p>
            )}
          </>
        ) : (
          <p className="empty-state">Select a household to view its members.</p>
        )}
      </section>
    </div>
  )
}

function FieldOperationsManagement() {
  const [surveys, setSurveys] = useState([])
  const [areas, setAreas] = useState([])
  const [teams, setTeams] = useState([])
  const [assignments, setAssignments] = useState([])
  const [memberships, setMemberships] = useState([])
  const [selectedSurvey, setSelectedSurvey] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [teamForm, setTeamForm] = useState({ name: '', supervisor: '' })
  const [assignmentForm, setAssignmentForm] = useState({ user: '', geography_area: '', team: '' })

  useEffect(() => {
    let cancelled = false
    async function loadData() {
      setLoading(true)
      setError('')
      try {
        const [surveyData, areaData, teamData, assignmentData] = await Promise.all([
          apiRequest(`${API_BASE_URL}/surveys/`),
          apiRequest(`${API_BASE_URL}/geography-areas/`),
          apiRequest(`${API_BASE_URL}/field-teams/`),
          apiRequest(`${API_BASE_URL}/field-assignments/`),
        ])
        if (cancelled) return
        setSurveys(surveyData)
        setAreas(areaData)
        setTeams(teamData)
        setAssignments(assignmentData)
        setSelectedSurvey((current) => (
          surveyData.some((survey) => String(survey.id) === String(current))
            ? current
            : surveyData[0] ? String(surveyData[0].id) : ''
        ))
      } catch (requestError) {
        if (!cancelled) setError(requestError.message)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    loadData()
    return () => { cancelled = true }
  }, [reloadKey])

  useEffect(() => {
    let cancelled = false
    if (!selectedSurvey) {
      setMemberships([])
      return () => { cancelled = true }
    }
    async function loadMemberships() {
      try {
        const data = await apiRequest(`${API_BASE_URL}/survey-memberships/?survey=${selectedSurvey}`)
        if (!cancelled) {
          setMemberships(data.filter((membership) => String(membership.survey) === selectedSurvey))
        }
      } catch (requestError) {
        if (!cancelled) setError(requestError.message)
      }
    }
    loadMemberships()
    return () => { cancelled = true }
  }, [selectedSurvey])

  const surveyTeams = teams.filter((team) => String(team.survey) === selectedSurvey)
  const surveyAreas = areas.filter((area) => (
    String(area.survey) === selectedSurvey && area.level === 'enumeration_area'
  ))
  const surveyAssignments = assignments.filter((assignment) => String(assignment.survey) === selectedSurvey)
  const fieldOfficers = memberships.filter((membership) => (
    membership.is_active && membership.role === 'field_officer'
  ))
  const supervisors = memberships.filter((membership) => (
    membership.is_active && ['manager', 'supervisor'].includes(membership.role)
  ))

  function updateTeamForm(event) {
    const { name, value } = event.target
    setTeamForm((current) => ({ ...current, [name]: value }))
  }

  function updateAssignmentForm(event) {
    const { name, value } = event.target
    setAssignmentForm((current) => ({ ...current, [name]: value }))
  }

  async function createTeam(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setMessage('')
    try {
      const created = await apiRequest(`${API_BASE_URL}/field-teams/`, {
        method: 'POST',
        body: {
          survey: Number(selectedSurvey),
          name: teamForm.name.trim(),
          supervisor: Number(teamForm.supervisor),
        },
      })
      setMessage(`Field team ${created.name} created.`)
      setTeamForm({ name: '', supervisor: '' })
      setReloadKey((current) => current + 1)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setSaving(false)
    }
  }

  async function createAssignment(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setMessage('')
    try {
      const created = await apiRequest(`${API_BASE_URL}/field-assignments/`, {
        method: 'POST',
        body: {
          survey: Number(selectedSurvey),
          user: Number(assignmentForm.user),
          geography_area: Number(assignmentForm.geography_area),
          team: assignmentForm.team ? Number(assignmentForm.team) : null,
        },
      })
      setMessage(`${created.username} assigned to ${created.geography_area_name}.`)
      setAssignmentForm({ user: '', geography_area: '', team: '' })
      setReloadKey((current) => current + 1)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setSaving(false)
    }
  }

  async function deactivateAssignment(assignment) {
    setError('')
    setMessage('')
    try {
      await apiRequest(`${API_BASE_URL}/field-assignments/${assignment.id}/`, {
        method: 'PATCH',
        body: { is_active: false },
      })
      setMessage(`Assignment for ${assignment.username} deactivated.`)
      setReloadKey((current) => current + 1)
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  return (
    <div style={{ display: 'grid', gap: '14px' }}>
      <section className="panel survey-management">
        <div className="survey-toolbar">
          <label>
            Survey
            <select value={selectedSurvey} onChange={(event) => setSelectedSurvey(event.target.value)}>
              {surveys.map((survey) => <option key={survey.id} value={survey.id}>{survey.name}</option>)}
            </select>
          </label>
          <button className="secondary-button" type="button" onClick={() => setReloadKey((current) => current + 1)} disabled={loading}>
            Refresh
          </button>
        </div>
        {error && <p role="alert" className="form-error">{error}</p>}
        {message && <p role="status" className="saved-message">{message}</p>}
        {loading && <p className="empty-state">Loading field operations...</p>}
        {!loading && !surveys.length && <p className="empty-state">Create a survey before configuring field operations.</p>}

        {selectedSurvey && (
          <>
            <form onSubmit={createTeam} className="collection-fields">
              <label>Team name<input name="name" value={teamForm.name} onChange={updateTeamForm} required maxLength="100" /></label>
              <label>
                Supervisor
                <select name="supervisor" value={teamForm.supervisor} onChange={updateTeamForm} required>
                  <option value="">Select a manager or supervisor</option>
                  {supervisors.map((member) => <option key={member.user} value={member.user}>{member.username}</option>)}
                </select>
              </label>
              <button className="primary-button" type="submit" disabled={saving || !supervisors.length}>
                {saving ? 'Saving...' : 'Create Team'}
              </button>
            </form>

            <form onSubmit={createAssignment} className="collection-fields" style={{ marginTop: '14px' }}>
              <label>
                Field officer
                <select name="user" value={assignmentForm.user} onChange={updateAssignmentForm} required>
                  <option value="">Select a field officer</option>
                  {fieldOfficers.map((member) => <option key={member.user} value={member.user}>{member.username}</option>)}
                </select>
              </label>
              <label>
                Enumeration area
                <select name="geography_area" value={assignmentForm.geography_area} onChange={updateAssignmentForm} required>
                  <option value="">Select an area</option>
                  {surveyAreas.map((area) => <option key={area.id} value={area.id}>{area.code} · {area.name}</option>)}
                </select>
              </label>
              <label>
                Team
                <select name="team" value={assignmentForm.team} onChange={updateAssignmentForm}>
                  <option value="">No team</option>
                  {surveyTeams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
                </select>
              </label>
              <button className="primary-button" type="submit" disabled={saving || !fieldOfficers.length || !surveyAreas.length}>
                {saving ? 'Saving...' : 'Assign Area'}
              </button>
            </form>
          </>
        )}
      </section>

      <section className="panel survey-management">
        <h3>Field teams</h3>
        <div className="table-scroll">
          <table>
            <thead><tr><th>Team</th><th>Supervisor</th><th>Active assignments</th></tr></thead>
            <tbody>
              {surveyTeams.map((team) => (
                <tr key={team.id}><td>{team.name}</td><td>{team.supervisor_username}</td><td>{team.assignment_count}</td></tr>
              ))}
              {!loading && surveyTeams.length === 0 && <tr><td colSpan="3" className="empty-state">No teams have been created.</td></tr>}
            </tbody>
          </table>
        </div>
        <h3>Geographic assignments</h3>
        <div className="table-scroll">
          <table>
            <thead><tr><th>Field officer</th><th>Enumeration area</th><th>Team</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              {surveyAssignments.map((assignment) => (
                <tr key={assignment.id}>
                  <td>{assignment.username}</td><td>{assignment.geography_area_name}</td><td>{assignment.team_name || '—'}</td>
                  <td>{assignment.is_active ? 'Active' : 'Inactive'}</td>
                  <td>{assignment.is_active && <button className="secondary-button" type="button" onClick={() => deactivateAssignment(assignment)}>Deactivate</button>}</td>
                </tr>
              ))}
              {!loading && surveyAssignments.length === 0 && <tr><td colSpan="5" className="empty-state">No geographic assignments have been configured.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}

const geographyLevels = [
  { value: 'region', label: 'Region' },
  { value: 'district', label: 'District' },
  { value: 'parish', label: 'Parish' },
  { value: 'enumeration_area', label: 'Enumeration area' },
]

function GeographyManagement() {
  const [surveys, setSurveys] = useState([])
  const [areas, setAreas] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [form, setForm] = useState({
    survey: '',
    level: 'region',
    parent: '',
    code: '',
    name: '',
  })

  useEffect(() => {
    let cancelled = false
    async function loadData() {
      setLoading(true)
      setError('')
      try {
        const [surveyData, areaData] = await Promise.all([
          apiRequest(`${API_BASE_URL}/surveys/`),
          apiRequest(`${API_BASE_URL}/geography-areas/`),
        ])
        if (cancelled) return
        setSurveys(surveyData)
        setAreas(areaData)
        setForm((current) => ({
          ...current,
          survey: current.survey || (surveyData[0] ? String(surveyData[0].id) : ''),
        }))
      } catch (requestError) {
        if (!cancelled) setError(requestError.message)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    loadData()
    return () => { cancelled = true }
  }, [reloadKey])

  const levelIndex = geographyLevels.findIndex((level) => level.value === form.level)
  const parentLevel = geographyLevels[levelIndex - 1]
  const parentAreas = parentLevel
    ? areas.filter((area) => String(area.survey) === String(form.survey) && area.level === parentLevel.value)
    : []

  function updateForm(event) {
    const { name, value } = event.target
    setForm((current) => ({
      ...current,
      [name]: value,
      ...(name === 'survey' || name === 'level' ? { parent: '' } : {}),
    }))
  }

  async function saveArea(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setMessage('')
    try {
      const created = await apiRequest(`${API_BASE_URL}/geography-areas/`, {
        method: 'POST',
        body: {
          survey: Number(form.survey),
          parent: form.parent ? Number(form.parent) : null,
          level: form.level,
          code: form.code.trim(),
          name: form.name.trim(),
        },
      })
      setMessage(`${created.name} added to the geography catalog.`)
      setForm((current) => ({ ...current, parent: '', code: '', name: '' }))
      setReloadKey((current) => current + 1)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="panel survey-management">
      <div className="survey-toolbar">
        <p style={{ margin: 0, color: '#718087', fontSize: '13px' }}>
          Configure survey-specific regions, districts, parishes, and enumeration areas.
        </p>
        <button className="secondary-button" type="button" onClick={() => setReloadKey((current) => current + 1)} disabled={loading}>
          Refresh
        </button>
      </div>
      {error && <p role="alert" className="form-error">{error}</p>}
      {message && <p role="status" className="saved-message">{message}</p>}
      <form onSubmit={saveArea} className="collection-fields" style={{ marginBottom: '16px' }}>
        <label>
          Survey
          <select name="survey" value={form.survey} onChange={updateForm} required>
            <option value="">Select a survey</option>
            {surveys.map((survey) => <option key={survey.id} value={survey.id}>{survey.name}</option>)}
          </select>
        </label>
        <label>
          Level
          <select name="level" value={form.level} onChange={updateForm}>
            {geographyLevels.map((level) => <option key={level.value} value={level.value}>{level.label}</option>)}
          </select>
        </label>
        {parentLevel && (
          <label>
            Parent {parentLevel.label}
            <select name="parent" value={form.parent} onChange={updateForm} required>
              <option value="">Select parent</option>
              {parentAreas.map((area) => <option key={area.id} value={area.id}>{area.code} · {area.name}</option>)}
            </select>
          </label>
        )}
        <label>Area code<input name="code" value={form.code} onChange={updateForm} maxLength="50" required /></label>
        <label>Area name<input name="name" value={form.name} onChange={updateForm} maxLength="200" required /></label>
        <button className="primary-button" type="submit" disabled={saving || !surveys.length || Boolean(parentLevel && !parentAreas.length)}>
          {saving ? 'Saving...' : 'Add Geography Area'}
        </button>
      </form>

      <div className="table-scroll">
        <table>
          <thead><tr><th>Survey</th><th>Level</th><th>Code</th><th>Name</th><th>Parent</th></tr></thead>
          <tbody>
            {loading ? (
              <tr><td colSpan="5" className="empty-state">Loading geography catalog...</td></tr>
            ) : areas.map((area) => (
              <tr key={area.id}>
                <td>{surveys.find((survey) => String(survey.id) === String(area.survey))?.name || '—'}</td>
                <td>{geographyLevels.find((level) => level.value === area.level)?.label || area.level}</td>
                <td>{area.code}</td><td>{area.name}</td><td>{area.parent_name || '—'}</td>
              </tr>
            ))}
            {!loading && areas.length === 0 && (
              <tr><td colSpan="5" className="empty-state">No geography areas have been configured.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function SamplingFrameManagement() {
  const [surveys, setSurveys] = useState([])
  const [geographyAreas, setGeographyAreas] = useState([])
  const [samplingUnits, setSamplingUnits] = useState([])
  const [showForm, setShowForm] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [form, setForm] = useState({
    survey: '',
    geography_area: '',
    code: '',
    region: '',
    district: '',
    parish: '',
    village_ea: '',
    target_households: '0',
    status: 'planned',
    notes: '',
  })

  useEffect(() => {
    let cancelled = false
    async function loadData() {
      setLoading(true)
      setError('')
      try {
        const [surveyData, areaData, unitData] = await Promise.all([
          apiRequest(`${API_BASE_URL}/surveys/`),
          apiRequest(`${API_BASE_URL}/geography-areas/`),
          apiRequest(`${API_BASE_URL}/sampling-units/`),
        ])
        if (cancelled) return
        setSurveys(surveyData)
        setGeographyAreas(areaData)
        setSamplingUnits(unitData)
        setForm((current) => ({
          ...current,
          survey: current.survey || (surveyData[0] ? String(surveyData[0].id) : ''),
        }))
      } catch (requestError) {
        if (!cancelled) setError(requestError.message)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    loadData()
    return () => { cancelled = true }
  }, [reloadKey])

  function updateForm(event) {
    const { name, value } = event.target
    if (name === 'geography_area' && value) {
      const selectedArea = geographyAreas.find((area) => String(area.id) === value)
      const location = {}
      let currentArea = selectedArea
      while (currentArea) {
        const fieldByLevel = {
          region: 'region',
          district: 'district',
          parish: 'parish',
          enumeration_area: 'village_ea',
        }
        const field = fieldByLevel[currentArea.level]
        if (field) location[field] = currentArea.name
        currentArea = geographyAreas.find((area) => String(area.id) === String(currentArea.parent))
      }
      setForm((current) => ({ ...current, geography_area: value, ...location }))
      return
    }
    setForm((current) => ({
      ...current,
      [name]: value,
      ...(name === 'survey'
        ? {
            geography_area: '',
            region: '',
            district: '',
            parish: '',
            village_ea: '',
          }
        : {}),
    }))
  }

  async function saveSamplingUnit(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setMessage('')
    try {
      const created = await apiRequest(`${API_BASE_URL}/sampling-units/`, {
        method: 'POST',
        body: {
          ...form,
          survey: Number(form.survey),
          geography_area: form.geography_area ? Number(form.geography_area) : null,
          target_households: Number(form.target_households),
        },
      })
      setMessage(`Sampling unit ${created.code} added.`)
      setForm((current) => ({
        ...current,
        geography_area: '',
        code: '',
        region: '',
        district: '',
        parish: '',
        village_ea: '',
        target_households: '0',
        notes: '',
      }))
      setShowForm(false)
      setReloadKey((current) => current + 1)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="panel survey-management">
      <div className="survey-toolbar">
        <p style={{ margin: 0, color: '#718087', fontSize: '13px' }}>
          Define survey-specific enumeration areas and planned household targets.
        </p>
        <button className="primary-button" type="button" onClick={() => setShowForm((current) => !current)}>
          {showForm ? 'Cancel' : '+ Add Sampling Unit'}
        </button>
        <button className="secondary-button" type="button" onClick={() => setReloadKey((current) => current + 1)} disabled={loading}>
          Refresh
        </button>
      </div>
      {error && <p role="alert" className="form-error">{error}</p>}
      {message && <p role="status" className="saved-message">{message}</p>}

      {showForm && (
        <form onSubmit={saveSamplingUnit} className="collection-fields" style={{ marginBottom: '16px' }}>
          <label>
            Survey
            <select name="survey" value={form.survey} onChange={updateForm} required>
              <option value="">Select a survey</option>
              {surveys.map((survey) => <option key={survey.id} value={survey.id}>{survey.name}</option>)}
            </select>
          </label>
          <label>
            Catalog enumeration area
            <select name="geography_area" value={form.geography_area} onChange={updateForm}>
              <option value="">Select from catalog (optional)</option>
              {geographyAreas
                .filter((area) => String(area.survey) === String(form.survey) && area.level === 'enumeration_area')
                .map((area) => <option key={area.id} value={area.id}>{area.code} · {area.name}</option>)}
            </select>
          </label>
          <label>Unit code<input name="code" value={form.code} onChange={updateForm} maxLength="50" required /></label>
          <label>Region<input name="region" value={form.region} onChange={updateForm} required /></label>
          <label>District<input name="district" value={form.district} onChange={updateForm} required /></label>
          <label>Parish<input name="parish" value={form.parish} onChange={updateForm} required /></label>
          <label>EA / Village<input name="village_ea" value={form.village_ea} onChange={updateForm} required /></label>
          <label>Target households<input name="target_households" type="number" min="0" value={form.target_households} onChange={updateForm} required /></label>
          <label>
            Status
            <select name="status" value={form.status} onChange={updateForm}>
              <option value="planned">Planned</option><option value="active">Active</option><option value="completed">Completed</option>
            </select>
          </label>
          <label>Notes<textarea name="notes" value={form.notes} onChange={updateForm} rows="2" /></label>
          <button className="primary-button" type="submit" disabled={saving || !surveys.length}>
            {saving ? 'Saving...' : 'Save Sampling Unit'}
          </button>
        </form>
      )}

      <div className="table-scroll">
        <table>
          <thead><tr><th>Survey</th><th>Code</th><th>Region</th><th>District</th><th>Parish</th><th>EA / Village</th><th>Households</th><th>Status</th></tr></thead>
          <tbody>
            {loading ? (
              <tr><td colSpan="8" className="empty-state">Loading sampling units...</td></tr>
            ) : samplingUnits.map((unit) => (
              <tr key={unit.id}>
                <td>{surveys.find((survey) => String(survey.id) === String(unit.survey))?.name || '—'}</td>
                <td>{unit.code}</td><td>{unit.region}</td><td>{unit.district}</td><td>{unit.parish}</td><td>{unit.village_ea}</td>
                <td>{unit.household_count} / {unit.target_households || '—'}</td>
                <td>{unit.status.replaceAll('_', ' ')}</td>
              </tr>
            ))}
            {!loading && samplingUnits.length === 0 && (
              <tr><td colSpan="8" className="empty-state">No sampling units have been configured.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function RespondentManagement() {
  const [search, setSearch] = useState('')
  const [selectedSurvey, setSelectedSurvey] = useState('All surveys')
  const [surveys, setSurveys] = useState([])
  const [households, setHouseholds] = useState([])
  const [respondents, setRespondents] = useState([])
  const [showForm, setShowForm] = useState(false)
  const [saving, setSaving] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [form, setForm] = useState({ household: '', name: '', sex: 'not_reported', age: '', relationship: '' })

  useEffect(() => {
    let cancelled = false

    async function loadData() {
      setLoading(true)
      setError('')
      try {
        const [respondentData, householdData, surveyData] = await Promise.all([
          apiRequest(`${API_BASE_URL}/respondents/`),
          apiRequest(`${API_BASE_URL}/households/`),
          apiRequest(`${API_BASE_URL}/surveys/`),
        ])
        if (cancelled) return
        setRespondents(respondentData)
        setHouseholds(householdData)
        setSurveys(surveyData)
        setForm((current) => ({ ...current, household: current.household || (householdData[0] ? String(householdData[0].id) : '') }))
      } catch (requestError) {
        if (!cancelled) setError(requestError.message)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    loadData()
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  const visibleRespondents = respondents.filter((person) => {
    const surveyName = surveys.find((survey) => String(survey.id) === String(person.survey))?.name || ''
    const matchesSearch = `${person.person_id} ${person.name} ${person.sex} ${person.age ?? ''} ${person.district} ${person.household_id} ${surveyName}`
      .toLowerCase()
      .includes(search.toLowerCase())
    const matchesSurvey = selectedSurvey === 'All surveys' || String(person.survey) === selectedSurvey
    return matchesSearch && matchesSurvey
  })

  const availableHouseholds = selectedSurvey === 'All surveys'
    ? households
    : households.filter((household) => String(household.survey) === selectedSurvey)

  function updateForm(event) {
    const { name, value } = event.target
    setForm((current) => ({ ...current, [name]: value }))
  }

  function formatLabel(value) {
    return value ? value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()) : '—'
  }

  async function saveRespondent(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setMessage('')
    try {
      const respondent = await apiRequest(`${API_BASE_URL}/respondents/`, {
        method: 'POST',
        body: {
          household: Number(form.household),
          name: form.name.trim(),
          sex: form.sex,
          age: form.age === '' ? null : Number(form.age),
          relationship: form.relationship.trim(),
        },
      })
      setMessage(`${respondent.person_id} added.`)
      setForm({ household: form.household, name: '', sex: 'not_reported', age: '', relationship: '' })
      setShowForm(false)
      setReloadKey((current) => current + 1)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="panel survey-management">
      <div className="survey-toolbar">
        <input
          type="search"
          placeholder="Search respondents..."
          aria-label="Search respondents"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <select
          aria-label="Filter respondents by survey"
          value={selectedSurvey}
          onChange={(event) => setSelectedSurvey(event.target.value)}
        >
          <option>All surveys</option>
          {surveys.map((survey) => <option key={survey.id} value={survey.id}>{survey.name}</option>)}
        </select>
        <button className="primary-button" type="button" onClick={() => setShowForm((current) => !current)} disabled={households.length === 0}>
          + Add Respondent
        </button>
        <button className="text-button" type="button" onClick={() => setReloadKey((current) => current + 1)} disabled={loading}>
          Refresh
        </button>
      </div>

      {error && <p role="alert" className="form-error">{error}</p>}
      {message && <p role="status" className="saved-message">{message}</p>}

      {showForm && (
        <form onSubmit={saveRespondent} className="collection-fields" style={{ marginBottom: '16px' }}>
          <label>
            Household
            <select name="household" value={form.household} onChange={updateForm} required>
              <option value="">Select a household</option>
              {availableHouseholds.map((household) => (
                <option key={household.id} value={household.id}>
                  {household.household_id} · {household.district}, {household.parish}
                </option>
              ))}
            </select>
          </label>
          <label>Full name<input name="name" value={form.name} onChange={updateForm} required maxLength="200" /></label>
          <label>
            Sex
            <select name="sex" value={form.sex} onChange={updateForm}>
              <option value="not_reported">Not reported</option>
              <option value="female">Female</option><option value="male">Male</option><option value="other">Other</option>
            </select>
          </label>
          <label>Age<input name="age" type="number" min="0" max="120" value={form.age} onChange={updateForm} /></label>
          <label>Relationship<input name="relationship" value={form.relationship} onChange={updateForm} maxLength="100" /></label>
          <div style={{ display: 'flex', alignItems: 'end', gap: '8px' }}>
            <button className="primary-button" type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save Respondent'}</button>
            <button className="secondary-button" type="button" onClick={() => setShowForm(false)}>Cancel</button>
          </div>
        </form>
      )}

      <div className="table-scroll">
        <table>
          <thead>
            <tr><th>Person ID</th><th>Name</th><th>Sex</th><th>Age</th><th>District</th><th>Household ID</th></tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan="6" className="empty-state">Loading respondents...</td></tr>
            ) : visibleRespondents.map((person) => (
              <tr key={person.id}>
                <td>{person.person_id}</td><td>{person.name}</td><td>{formatLabel(person.sex)}</td>
                <td>{person.age ?? '—'}</td><td>{person.district}</td><td>{person.household_id}</td>
              </tr>
            ))}
            {!loading && visibleRespondents.length === 0 && (
              <tr><td colSpan="6" className="empty-state">{households.length === 0 ? 'Add a household before adding respondents.' : 'No matching respondents found.'}</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="table-footer">
        <span>Showing {visibleRespondents.length} of {respondents.length} respondents</span>
      </div>
    </section>
  )
}
function DataValidation() {
  const [activeSeverity, setActiveSeverity] = useState('All Issues')
  const [search, setSearch] = useState('')
  const [selectedIssue, setSelectedIssue] = useState(null)
  const [selectedModule, setSelectedModule] = useState('All modules')
  const [issues, setIssues] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    async function loadIssues() {
      setLoading(true)
      setError('')
      try {
        const data = await apiRequest(`${API_BASE_URL}/validation/issues/`)
        if (!cancelled) setIssues(Array.isArray(data.issues) ? data.issues : [])
      } catch (requestError) {
        if (!cancelled) setError(requestError.message)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    loadIssues()
    return () => { cancelled = true }
  }, [reloadKey])

  const severityTabs = ['All Issues', 'Critical', 'Warning', 'Info']
  const severityCounts = severityTabs.reduce((counts, severity) => {
    counts[severity] = severity === 'All Issues'
      ? issues.length
      : issues.filter((issue) => issue.severity === severity).length
    return counts
  }, {})

  const visibleIssues = issues.filter((issue) => {
    const matchesSeverity = activeSeverity === 'All Issues' || issue.severity === activeSeverity
    const matchesModule = selectedModule === 'All modules' || issue.module === selectedModule
    const matchesSearch = `${issue.id} ${issue.field} ${issue.issue} ${issue.module} ${issue.severity}`
      .toLowerCase()
      .includes(search.toLowerCase())
    return matchesSeverity && matchesModule && matchesSearch
  })

  return (
    <section className="panel survey-management">
      <div className="validation-tabs" role="tablist" aria-label="Filter issues by severity">
        {severityTabs.map((severity) => (
          <button
            type="button"
            role="tab"
            aria-selected={activeSeverity === severity}
            className={activeSeverity === severity ? 'selected' : ''}
            key={severity}
            onClick={() => setActiveSeverity(severity)}
          >
            {severity} <span>{severityCounts[severity]}</span>
          </button>
        ))}
      </div>

      <div className="survey-toolbar">
        <input
          type="search"
          placeholder="Search validation issues..."
          aria-label="Search validation issues"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <select
          aria-label="Filter by module"
          value={selectedModule}
          onChange={(event) => setSelectedModule(event.target.value)}
          style={{ minHeight: '38px', padding: '0 10px', border: '1px solid #d9e0e4', borderRadius: '5px', background: '#fff' }}
        >
          <option>All modules</option>
          <option>Surveys</option>
          <option>Households</option>
          <option>Data Collection</option>
          <option>Respondents</option>
        </select>
        <button className="text-button" type="button" onClick={() => setReloadKey((current) => current + 1)} disabled={loading}>
          {loading ? 'Checking...' : 'Run checks'}
        </button>
      </div>

      {error && <p role="alert" className="form-error">Could not load validation issues: {error}</p>}

      <div className="table-scroll">
        <table>
          <thead>
            <tr><th>Record ID</th><th>Field</th><th>Issue</th><th>Severity</th><th>Action</th></tr>
          </thead>
          <tbody>
              {loading ? (
                <tr><td colSpan="5" className="empty-state">Checking records...</td></tr>
              ) : visibleIssues.map((issue) => (
              <tr key={`${issue.id}-${issue.field}`}>
                <td>{issue.id}</td>
                <td>{issue.field}</td>
                <td>{issue.issue}</td>
                <td><span className={`status-badge ${issue.severity.toLowerCase()}`}>{issue.severity}</span></td>
                <td>
                  <button className="secondary-button" type="button" onClick={() => setSelectedIssue(issue)}>
                    View
                  </button>
                </td>
              </tr>
            ))}
            {!loading && visibleIssues.length === 0 && (
              <tr><td colSpan="5" className="empty-state">No matching validation issues found.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="table-footer">
        <span>Showing {visibleIssues.length} of {issues.length} issues</span>
        <div className="pagination" aria-label="Validation table pages">
          <button type="button" disabled>‹</button>
          <button type="button" className="current-page">1</button>
          <button type="button">2</button>
          <button type="button">3</button>
          <button type="button">›</button>
        </div>
      </div>

      {selectedIssue && (
        <div className="panel" style={{ marginTop: '16px', background: '#f8fafb' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', alignItems: 'center' }}>
            <h3 style={{ margin: 0 }}>Issue details</h3>
            <button className="secondary-button" type="button" onClick={() => setSelectedIssue(null)}>Close</button>
          </div>
          <p style={{ marginTop: '12px', color: '#526169', fontSize: '12px' }}>
            <strong>{selectedIssue.id}</strong> · {selectedIssue.field}: {selectedIssue.issue} ({selectedIssue.severity})
          </p>
          <p style={{ color: '#718087', fontSize: '12px' }}>Module: {selectedIssue.module}</p>
        </div>
      )}
    </section>
  )
}
function DataCleaning() {
  const [activeCategory, setActiveCategory] = useState('All Records')
  const [search, setSearch] = useState('')
  const [issues, setIssues] = useState([])
  const [surveys, setSurveys] = useState([])
  const [selectedIssue, setSelectedIssue] = useState(null)
  const [correctionValue, setCorrectionValue] = useState('')
  const [loading, setLoading] = useState(true)
  const [savingKey, setSavingKey] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const categories = ['All Records', 'Duplicates', 'Missing Data', 'Inconsistent', 'Cleared']

  useEffect(() => {
    let cancelled = false
    async function loadCleaningQueue() {
      setLoading(true)
      setError('')
      try {
        const [data, surveyData] = await Promise.all([
          apiRequest(API_BASE_URL + '/cleaning/issues/'),
          apiRequest(API_BASE_URL + '/surveys/'),
        ])
        if (!cancelled) {
          setIssues(Array.isArray(data.issues) ? data.issues : [])
          setSurveys(Array.isArray(surveyData) ? surveyData : [])
        }
      } catch (requestError) {
        if (!cancelled) setError(requestError.message)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    loadCleaningQueue()
    return () => { cancelled = true }
  }, [reloadKey])

  const visibleIssues = issues.filter((item) => {
    const matchesCategory = activeCategory === 'All Records' || item.category === activeCategory
    const matchesSearch = (item.id + ' ' + item.field + ' ' + item.issue + ' ' + item.category + ' ' + item.status)
      .toLowerCase()
      .includes(search.toLowerCase())
    return matchesCategory && matchesSearch
  })

  async function updateIssue(issue, status) {
    setSavingKey(issue.key)
    setError('')
    setMessage('')
    try {
      await apiRequest(API_BASE_URL + '/cleaning/issues/', {
        method: 'POST',
        body: { key: issue.key, status },
      })
      setMessage(status === 'open' ? 'Issue returned to the open review queue.' : 'Cleaning decision saved.')
      setSelectedIssue(null)
      setReloadKey((current) => current + 1)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setSavingKey('')
    }
  }

  async function correctIssue(event) {
    event.preventDefault()
    if (!selectedIssue) return
    setSavingKey(selectedIssue.key)
    setError('')
    setMessage('')
    try {
      const result = await apiRequest(API_BASE_URL + '/cleaning/correct/', {
        method: 'POST',
        body: { key: selectedIssue.key, value: correctionValue },
      })
      setMessage(result.detail)
      setSelectedIssue(null)
      setCorrectionValue('')
      setReloadKey((current) => current + 1)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setSavingKey('')
    }
  }

  function canCorrect(issue) {
    return ['district_missing', 'parish_missing', 'village_ea_missing', 'region_missing', 'age_missing', 'sex_not_reported', 'duplicate_name', 'future_start', 'missing_completed_at', 'date_order', 'survey_mismatch'].includes(issue.rule)
  }

  function correctionInput(issue) {
    if (issue.rule === 'sex_not_reported') {
      return (
        <select value={correctionValue} onChange={(event) => setCorrectionValue(event.target.value)} required>
          <option value="">Select sex</option><option value="female">Female</option><option value="male">Male</option><option value="other">Other</option>
        </select>
      )
    }
    if (issue.rule === 'survey_mismatch') {
      return (
        <select value={correctionValue} onChange={(event) => setCorrectionValue(event.target.value)} required>
          <option value="">Select the correct survey</option>
          {surveys.map((survey) => <option key={survey.id} value={survey.id}>{survey.name}</option>)}
        </select>
      )
    }
    const type = issue.rule === 'age_missing'
      ? 'number'
      : issue.rule === 'date_order' && issue.source_type === 'survey'
        ? 'date'
        : ['future_start', 'missing_completed_at', 'date_order'].includes(issue.rule)
          ? 'datetime-local'
          : 'text'
    return <input type={type} min={type === 'number' ? '0' : undefined} max={type === 'number' ? '120' : undefined} value={correctionValue} onChange={(event) => setCorrectionValue(event.target.value)} required />
  }

  function formatLabel(value) {
    return value ? value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()) : 'Open'
  }

  return (
    <section className="panel survey-management">
      <div className="validation-tabs" role="tablist" aria-label="Filter cleaning records">
        {categories.map((category) => {
          const count = category === 'All Records'
            ? issues.length
            : issues.filter((item) => item.category === category).length
          return (
            <button
              type="button"
              role="tab"
              aria-selected={activeCategory === category}
              className={activeCategory === category ? 'selected' : ''}
              key={category}
              onClick={() => setActiveCategory(category)}
            >
              {category} <span>{count}</span>
            </button>
          )
        })}
      </div>

      <div className="survey-toolbar">
        <input
          type="search"
          placeholder="Search records to clean..."
          aria-label="Search records to clean"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <button className="primary-button" type="button" onClick={() => setReloadKey((current) => current + 1)} disabled={loading}>
          {loading ? 'Reviewing...' : 'Run Review'}
        </button>
      </div>

      {error && <p role="alert" className="form-error">Could not update the cleaning queue: {error}</p>}
      {message && <p role="status" className="saved-message">{message}</p>}

      <div className="table-scroll">
        <table>
          <thead>
            <tr><th>Record ID</th><th>Field</th><th>Issue</th><th>Category</th><th>Status</th><th>Actions</th></tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan="6" className="empty-state">Loading the cleaning queue...</td></tr>
            ) : visibleIssues.map((item) => (
              <tr key={item.key}>
                <td>{item.id}</td>
                <td>{item.field}</td>
                <td>{item.issue}</td>
                <td>{item.category}</td>
                <td><span className={'status-badge ' + item.status}>{formatLabel(item.status)}</span></td>
                <td className="row-actions">
                  <button type="button" onClick={() => { setSelectedIssue(item); setCorrectionValue('') }}>Details</button>
                  {item.status === 'open' && (
                    <>
                      <button type="button" disabled={savingKey === item.key} onClick={() => updateIssue(item, 'reviewed')}>Mark reviewed</button>
                      <button type="button" disabled={savingKey === item.key} onClick={() => updateIssue(item, 'dismissed')}>Dismiss</button>
                    </>
                  )}
                  {(item.status === 'reviewed' || item.status === 'dismissed') && (
                    <button type="button" disabled={savingKey === item.key} onClick={() => updateIssue(item, 'open')}>Reopen</button>
                  )}
                </td>
              </tr>
            ))}
            {!loading && visibleIssues.length === 0 && (
              <tr><td colSpan="6" className="empty-state">No records match this cleaning review.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="table-footer">
        <span>Showing {visibleIssues.length} of {issues.length} current and reviewed records</span>
        <button className="text-button" type="button" onClick={() => setReloadKey((current) => current + 1)} disabled={loading}>Refresh</button>
      </div>

      {selectedIssue && (
        <div className="panel" style={{ marginTop: '16px', background: '#f8fafb' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', alignItems: 'center' }}>
            <h3 style={{ margin: 0 }}>Cleaning record details</h3>
            <button className="secondary-button" type="button" onClick={() => setSelectedIssue(null)}>Close</button>
          </div>
          <p style={{ marginTop: '12px', color: '#526169', fontSize: '12px' }}>
            <strong>{selectedIssue.id}</strong> · {selectedIssue.field}: {selectedIssue.issue}
          </p>
          <p style={{ color: '#718087', fontSize: '12px' }}>
            Module: {selectedIssue.module} · Severity: {selectedIssue.severity} · Review status: {formatLabel(selectedIssue.status)}
          </p>
          {canCorrect(selectedIssue) ? (
            <form onSubmit={correctIssue} style={{ display: 'grid', gap: '10px', maxWidth: '420px' }}>
              <label style={{ color: '#526169', fontSize: '12px' }}>Correct {selectedIssue.field}{correctionInput(selectedIssue)}</label>
              <button className="primary-button" type="submit" disabled={savingKey === selectedIssue.key}>
                {savingKey === selectedIssue.key ? 'Saving...' : 'Save correction'}
              </button>
            </form>
          ) : (
            <p style={{ color: '#718087', fontSize: '12px', marginBottom: 0 }}>
              This issue needs a manual source-record review. An issue will appear as cleared when its check no longer finds a problem.
            </p>
          )}
        </div>
      )}
    </section>
  )
}

function DataAnalysis() {
  const [surveys, setSurveys] = useState([])
  const [selectedSurveyId, setSelectedSurveyId] = useState('')
  const [selectedIndicator, setSelectedIndicator] = useState('Respondents by Sex')
  const [appliedIndicator, setAppliedIndicator] = useState('Respondents by Sex')
  const [records, setRecords] = useState({ households: [], respondents: [], interviews: [] })
  const [questionAnalyses, setQuestionAnalyses] = useState([])
  const [loadingSurveys, setLoadingSurveys] = useState(true)
  const [loadingData, setLoadingData] = useState(false)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  const indicators = [
    'Respondents by Sex',
    'Respondents by Age Group',
    'Households by District',
    'Household Size',
    'Interviews by Status',
  ]

  useEffect(() => {
    let cancelled = false
    async function loadSurveys() {
      setLoadingSurveys(true)
      setError('')
      try {
        const data = await apiRequest(API_BASE_URL + '/surveys/')
        if (!cancelled) {
          setSurveys(data)
          setSelectedSurveyId((current) => {
            if (data.some((survey) => String(survey.id) === String(current))) return current
            return data[0] ? String(data[0].id) : ''
          })
        }
      } catch (requestError) {
        if (!cancelled) setError(requestError.message)
      } finally {
        if (!cancelled) setLoadingSurveys(false)
      }
    }
    loadSurveys()
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    let cancelled = false
    if (!selectedSurveyId) {
      setRecords({ households: [], respondents: [], interviews: [] })
      setQuestionAnalyses([])
      setLoadingData(false)
      return () => { cancelled = true }
    }

    async function loadAnalysisData() {
      setLoadingData(true)
      setError('')
      setRecords({ households: [], respondents: [], interviews: [] })
      const query = '?survey=' + encodeURIComponent(selectedSurveyId)
      try {
        const [households, respondents, interviews, questionnaireResponses] = await Promise.all([
          apiRequest(API_BASE_URL + '/households/' + query),
          apiRequest(API_BASE_URL + '/respondents/' + query),
          apiRequest(API_BASE_URL + '/interviews/' + query),
          apiRequest(API_BASE_URL + '/analysis/questionnaire-responses/' + query),
        ])
        if (!cancelled) {
          setRecords({ households, respondents, interviews })
          setQuestionAnalyses(questionnaireResponses)
        }
      } catch (requestError) {
        if (!cancelled) setError(requestError.message)
      } finally {
        if (!cancelled) setLoadingData(false)
      }
    }

    loadAnalysisData()
    return () => { cancelled = true }
  }, [selectedSurveyId, reloadKey])

  const selectedSurvey = surveys.find((survey) => String(survey.id) === String(selectedSurveyId))
  const selectedQuestionAnalysis = appliedIndicator.startsWith('question:')
    ? questionAnalyses.find((item) => String(item.id) === appliedIndicator.slice('question:'.length))
    : null
  const completedInterviews = records.interviews.filter((item) => item.status === 'completed').length
  const interviewCompletion = records.interviews.length
    ? Math.round((completedInterviews / records.interviews.length) * 100)
    : 0

  let distribution = []
  if (selectedQuestionAnalysis) {
    distribution = selectedQuestionAnalysis.distribution || []
    if (selectedQuestionAnalysis.numeric_summary) {
      const stats = selectedQuestionAnalysis.numeric_summary
      distribution = [
        { label: 'Average', count: stats.mean ?? 0 },
        { label: 'Minimum', count: stats.min ?? 0 },
        { label: 'Maximum', count: stats.max ?? 0 },
      ]
    }
  } else if (appliedIndicator === 'Respondents by Sex') {
    distribution = [
      { label: 'Female', count: records.respondents.filter((item) => item.sex === 'female').length },
      { label: 'Male', count: records.respondents.filter((item) => item.sex === 'male').length },
      { label: 'Other', count: records.respondents.filter((item) => item.sex === 'other').length },
      { label: 'Not reported', count: records.respondents.filter((item) => item.sex === 'not_reported').length },
    ]
  } else if (appliedIndicator === 'Respondents by Age Group') {
    const groups = [
      { label: '0–17', matches: (age) => age >= 0 && age <= 17 },
      { label: '18–29', matches: (age) => age >= 18 && age <= 29 },
      { label: '30–44', matches: (age) => age >= 30 && age <= 44 },
      { label: '45–59', matches: (age) => age >= 45 && age <= 59 },
      { label: '60+', matches: (age) => age >= 60 },
      { label: 'Not reported', matches: (age) => age === null || age === undefined },
    ]
    distribution = groups.map((group) => ({
      label: group.label,
      count: records.respondents.filter((item) => group.matches(item.age)).length,
    }))
  } else if (appliedIndicator === 'Households by District') {
    const counts = records.households.reduce((result, household) => {
      const district = household.district || 'Not reported'
      result[district] = (result[district] || 0) + 1
      return result
    }, {})
    distribution = Object.entries(counts)
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10)
  } else if (appliedIndicator === 'Household Size') {
    const groups = [
      { label: '1 member', matches: (count) => count === 1 },
      { label: '2–4 members', matches: (count) => count >= 2 && count <= 4 },
      { label: '5–7 members', matches: (count) => count >= 5 && count <= 7 },
      { label: '8+ members', matches: (count) => count >= 8 },
      { label: 'No members', matches: (count) => count === 0 },
    ]
    distribution = groups.map((group) => ({
      label: group.label,
      count: records.households.filter((item) => group.matches(Number(item.members) || 0)).length,
    }))
  } else {
    distribution = [
      { label: 'Completed', count: records.interviews.filter((item) => item.status === 'completed').length },
      { label: 'In progress', count: records.interviews.filter((item) => item.status === 'in_progress').length },
      { label: 'Not started', count: records.interviews.filter((item) => item.status === 'not_started').length },
    ]
  }

  const distributionTotal = selectedQuestionAnalysis
    ? selectedQuestionAnalysis.total_answers
    : distribution.reduce((total, item) => total + item.count, 0)
  const maxCount = Math.max(1, ...distribution.map((item) => item.count))

  function exportDistribution() {
    const rows = [
      ['Survey', 'Indicator', 'Category', 'Count', 'Share (%)'],
      ...distribution.map((item) => [
        selectedSurvey?.name || '',
        appliedIndicator,
        item.label,
        item.count,
        distributionTotal ? ((item.count / distributionTotal) * 100).toFixed(1) : '0.0',
      ]),
    ]
    const csv = rows.map((row) => row.map((value) => '"' + String(value).replaceAll('"', '""') + '"').join(',')).join('\r\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'survey-analysis.csv'
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div style={{ display: 'grid', gap: '14px' }}>
      <section className="panel survey-management">
        <div className="survey-toolbar analysis-toolbar">
          <label>
            Survey
            <select value={selectedSurveyId} onChange={(event) => setSelectedSurveyId(event.target.value)} disabled={loadingSurveys || surveys.length === 0}>
              <option value="">{loadingSurveys ? 'Loading surveys...' : 'Select a survey'}</option>
              {surveys.map((survey) => <option key={survey.id} value={survey.id}>{survey.name}</option>)}
            </select>
          </label>
          <label>
            Indicator
            <select value={selectedIndicator} onChange={(event) => setSelectedIndicator(event.target.value)}>
              <optgroup label="Standard indicators">{indicators.map((indicator) => <option key={indicator}>{indicator}</option>)}</optgroup>
              {questionAnalyses.length > 0 && <optgroup label="Questionnaire questions">
                {questionAnalyses.map((question) => <option key={question.id} value={'question:' + question.id}>{question.label}</option>)}
              </optgroup>}
            </select>
          </label>
          <button className="primary-button" type="button" onClick={() => setAppliedIndicator(selectedIndicator)} disabled={!selectedSurveyId || loadingData}>
            Apply
          </button>
          <button className="secondary-button" type="button" onClick={() => setReloadKey((current) => current + 1)} disabled={!selectedSurveyId || loadingData}>
            Refresh
          </button>
          <button className="secondary-button" type="button" onClick={exportDistribution} disabled={!selectedSurveyId || loadingData || distributionTotal === 0}>
            Export CSV
          </button>
        </div>
      </section>

      {error && <p role="alert" className="form-error">Could not load analysis data: {error}</p>}

      <section className="metric-grid" aria-label="Selected survey analysis summary">
        <MetricCard label="Total Households" value={loadingData ? '…' : records.households.length} note="In selected survey" />
        <MetricCard label="Total Respondents" value={loadingData ? '…' : records.respondents.length} note="In selected survey" />
        <MetricCard label="Completed Interviews" value={loadingData ? '…' : completedInterviews} note={interviewCompletion + '% of interviews'} />
      </section>

      <section className="panel analysis-panel">
        <div className="analysis-heading">
          <div>
            <h3>{selectedQuestionAnalysis?.label || appliedIndicator}</h3>
            <p>{selectedSurvey?.name || 'Select a survey'} · {selectedQuestionAnalysis ? selectedQuestionAnalysis.total_answers.toLocaleString() + ' answers' : distributionTotal.toLocaleString() + ' records in this distribution'}</p>
          </div>
          <span>{loadingData ? 'Updating…' : 'Live data'}</span>
        </div>

        {loadingData ? (
          <p className="empty-state">Loading analysis data...</p>
        ) : !selectedSurveyId ? (
          <p className="empty-state">Create a survey before viewing analysis.</p>
        ) : selectedQuestionAnalysis?.numeric_summary ? (
          <div className="metric-grid">
            <MetricCard label="Average" value={selectedQuestionAnalysis.numeric_summary.mean ?? '—'} note="Numeric answers" />
            <MetricCard label="Minimum" value={selectedQuestionAnalysis.numeric_summary.min ?? '—'} note="Numeric answers" />
            <MetricCard label="Maximum" value={selectedQuestionAnalysis.numeric_summary.max ?? '—'} note="Numeric answers" />
          </div>
        ) : distribution.length === 0 || distribution.every((item) => item.count === 0) ? (
          <p className="empty-state">No records are available for this indicator in the selected survey.</p>
        ) : (
          <div className="analysis-bars">
            {distribution.map((item) => {
              const share = distributionTotal ? (item.count / distributionTotal) * 100 : 0
              return (
                <div className="analysis-bar-row" key={item.label}>
                  <div className="analysis-bar-label">
                    <span>{item.label}</span>
                    <strong>{item.count.toLocaleString()} <small>({share.toFixed(1)}%)</small></strong>
                  </div>
                  <div className="analysis-bar-track" aria-label={item.label + ': ' + item.count + ' records'}>
                    <div className="analysis-bar-fill" style={{ width: Math.max(item.count ? 2 : 0, (item.count / maxCount) * 100) + '%' }} />
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>

      <section className="panel analysis-note">
        <h3>Analysis notes</h3>
        <p>
          Results are calculated from records currently saved for the selected survey. Missing ages appear under “Not reported”.
          The district chart shows the ten districts with the most households.
        </p>
      </section>
    </div>
  )
}
function Reports() {
  const reportTypes = [
    { value: 'overview', label: 'Survey Overview' },
    { value: 'demographics', label: 'Respondent Demographics' },
    { value: 'households', label: 'Household Distribution' },
    { value: 'interviews', label: 'Interview Progress' },
    { value: 'responses', label: 'Questionnaire Responses' },
  ]
  const [search, setSearch] = useState('')
  const [surveys, setSurveys] = useState([])
  const [selectedSurvey, setSelectedSurvey] = useState('all')
  const [reportType, setReportType] = useState('overview')
  const [historyType, setHistoryType] = useState('all')
  const [reports, setReports] = useState([])
  const [selectedReport, setSelectedReport] = useState(null)
  const [loading, setLoading] = useState(true)
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    async function loadSurveys() {
      try {
        const data = await apiRequest(API_BASE_URL + '/surveys/')
        if (!cancelled) setSurveys(data)
      } catch (requestError) {
        if (!cancelled) setError(requestError.message)
      }
    }
    loadSurveys()
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    let cancelled = false
    async function loadReports() {
      setLoading(true)
      setError('')
      const params = new URLSearchParams()
      if (selectedSurvey !== 'all') params.set('survey', selectedSurvey)
      if (historyType !== 'all') params.set('type', historyType)
      const query = params.toString()
      try {
        const data = await apiRequest(API_BASE_URL + '/reports/' + (query ? '?' + query : ''))
        if (!cancelled) setReports(Array.isArray(data) ? data : [])
      } catch (requestError) {
        if (!cancelled) setError(requestError.message)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    loadReports()
    return () => { cancelled = true }
  }, [selectedSurvey, historyType, reloadKey])

  const visibleReports = reports.filter((report) =>
    (report.title + ' ' + report.survey_name + ' ' + report.generated_by_name)
      .toLowerCase()
      .includes(search.toLowerCase()),
  )

  async function generateReport() {
    setGenerating(true)
    setError('')
    try {
      const report = await apiRequest(API_BASE_URL + '/reports/generate/', {
        method: 'POST',
        body: { survey: selectedSurvey, report_type: reportType },
      })
      setSelectedReport(report)
      setReloadKey((current) => current + 1)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setGenerating(false)
    }
  }

  function exportReport(report) {
    const rows = Array.isArray(report?.data_snapshot) ? report.data_snapshot : []
    if (rows.length === 0) return
    const columns = Object.keys(rows[0])
    const csvRows = [
      ['Report', report.title],
      ['Survey', report.survey_name],
      ['Generated', report.generated_at],
      [],
      columns,
      ...rows.map((row) => columns.map((column) => row[column] ?? '')),
    ]
    const csv = csvRows.map((row) => row.map((value) => '"' + String(value).replaceAll('"', '""') + '"').join(',')).join('\r\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'report-' + report.id + '.csv'
    link.click()
    URL.revokeObjectURL(url)
  }

  function formatDate(value) {
    if (!value) return '—'
    return new Date(value).toLocaleString()
  }

  function formatLabel(value) {
    return String(value).replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
  }

  const summaryEntries = selectedReport
    ? Object.entries(selectedReport.summary || {})
    : []

  return (
    <div style={{ display: 'grid', gap: '14px' }}>
      <section className="panel survey-management">
        <div className="report-generator">
          <label>
            Survey
            <select value={selectedSurvey} onChange={(event) => setSelectedSurvey(event.target.value)}>
              <option value="all">All surveys</option>
              {surveys.map((survey) => <option key={survey.id} value={survey.id}>{survey.name}</option>)}
            </select>
          </label>
          <label>
            Report type
            <select value={reportType} onChange={(event) => setReportType(event.target.value)}>
              {reportTypes.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
            </select>
          </label>
          <button className="primary-button" type="button" onClick={generateReport} disabled={generating || surveys.length === 0}>
            {generating ? 'Generating...' : 'Generate Report'}
          </button>
        </div>
        {surveys.length === 0 && <p className="empty-state">Create a survey before generating reports.</p>}
        {error && <p role="alert" className="form-error">{error}</p>}
      </section>

      <section className="panel survey-management">
        <div className="survey-toolbar report-history-toolbar">
          <input
            type="search"
            placeholder="Search generated reports..."
            aria-label="Search generated reports"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <select aria-label="Filter generated reports by type" value={historyType} onChange={(event) => setHistoryType(event.target.value)}>
            <option value="all">All report types</option>
            {reportTypes.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
          </select>
          <button className="secondary-button" type="button" onClick={() => setReloadKey((current) => current + 1)} disabled={loading}>Refresh</button>
        </div>

        <div className="table-scroll">
          <table>
            <thead>
              <tr><th>Report ID</th><th>Report Name</th><th>Survey</th><th>Date Generated</th><th>Generated By</th><th>Rows</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan="7" className="empty-state">Loading report history...</td></tr>
              ) : visibleReports.map((report) => (
                <tr key={report.id}>
                  <td>RPT-{String(report.id).padStart(6, '0')}</td>
                  <td>{report.title}</td>
                  <td>{report.survey_name}</td>
                  <td>{formatDate(report.generated_at)}</td>
                  <td>{report.generated_by_name}</td>
                  <td>{report.row_count}</td>
                  <td className="row-actions">
                    <button className="secondary-button" type="button" onClick={() => setSelectedReport(report)}>Preview</button>
                    <button className="secondary-button" type="button" onClick={() => exportReport(report)}>Export CSV</button>
                  </td>
                </tr>
              ))}
              {!loading && visibleReports.length === 0 && (
                <tr><td colSpan="7" className="empty-state">No generated reports match these filters. Choose a report above to generate one.</td></tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="table-footer">
          <span>Showing {visibleReports.length} of {reports.length} generated reports</span>
        </div>
      </section>

      {selectedReport && (
        <section className="panel report-preview">
          <div className="report-preview-heading">
            <div>
              <h3>{selectedReport.title}</h3>
              <p>{selectedReport.survey_name} · Generated {formatDate(selectedReport.generated_at)}</p>
            </div>
            <div>
              <button className="secondary-button" type="button" onClick={() => exportReport(selectedReport)}>Export CSV</button>
              <button className="secondary-button" type="button" onClick={() => setSelectedReport(null)}>Close preview</button>
            </div>
          </div>

          <div className="metric-grid report-summary">
            {summaryEntries.map(([label, value]) => (
              <MetricCard key={label} label={formatLabel(label)} value={label === 'completion_rate' ? value + '%' : Number.isFinite(value) ? value.toLocaleString() : value} note="Report snapshot" />
            ))}
          </div>

          <div className="table-scroll">
            {selectedReport.data_snapshot?.length ? (
              <table>
                <thead><tr>{Object.keys(selectedReport.data_snapshot[0]).map((column) => <th key={column}>{formatLabel(column)}</th>)}</tr></thead>
                <tbody>
                  {selectedReport.data_snapshot.map((row, index) => (
                    <tr key={index}>
                      {Object.keys(selectedReport.data_snapshot[0]).map((column) => <td key={column}>{row[column] ?? '—'}{column === 'share_pct' ? '%' : ''}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <p className="empty-state">This report contains no rows for the selected data.</p>}
          </div>
        </section>
      )}
    </div>
  )
}

function UserManagement() {
  const roles = ['Administrator', 'Supervisor', 'Data Analyst', 'Field Officer']
  const [search, setSearch] = useState('')
  const [selectedRole, setSelectedRole] = useState('All roles')
  const [selectedStatus, setSelectedStatus] = useState('All statuses')
  const [showForm, setShowForm] = useState(false)
  const [newUser, setNewUser] = useState({ first_name: '', last_name: '', username: '', email: '', role: 'Field Officer', password: '' })
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [savingUserId, setSavingUserId] = useState(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    async function loadUsers() {
      setLoading(true)
      setError('')
      try {
        const data = await apiRequest(API_BASE_URL + '/users/')
        if (!cancelled) setUsers(Array.isArray(data) ? data : [])
      } catch (requestError) {
        if (!cancelled) setError(requestError.message)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    loadUsers()
    return () => { cancelled = true }
  }, [reloadKey])

  const visibleUsers = users.filter((user) => {
    const matchesSearch = (user.username + ' ' + user.full_name + ' ' + user.email + ' ' + user.role)
      .toLowerCase()
      .includes(search.toLowerCase())
    const matchesRole = selectedRole === 'All roles' || user.role === selectedRole
    const matchesStatus = selectedStatus === 'All statuses' || (selectedStatus === 'Active' ? user.is_active : !user.is_active)
    return matchesSearch && matchesRole && matchesStatus
  })

  function updateForm(event) {
    const { name, value } = event.target
    setNewUser((current) => ({ ...current, [name]: value }))
  }

  function formatLastActive(value) {
    return value ? new Date(value).toLocaleString() : 'Never'
  }

  async function addUser(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setMessage('')
    try {
      const created = await apiRequest(API_BASE_URL + '/users/', {
        method: 'POST',
        body: { ...newUser, is_active: true },
      })
      setMessage('User ' + created.username + ' was created.')
      setNewUser({ first_name: '', last_name: '', username: '', email: '', role: 'Field Officer', password: '' })
      setShowForm(false)
      setReloadKey((current) => current + 1)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setSaving(false)
    }
  }

  async function updateUser(user, changes, successMessage) {
    setSavingUserId(user.id)
    setError('')
    setMessage('')
    try {
      await apiRequest(API_BASE_URL + '/users/' + user.id + '/', {
        method: 'PATCH',
        body: changes,
      })
      setMessage(successMessage)
      setReloadKey((current) => current + 1)
    } catch (requestError) {
      setError(requestError.message)
      setReloadKey((current) => current + 1)
    } finally {
      setSavingUserId(null)
    }
  }

  return (
    <section className="panel survey-management">
      <div className="survey-toolbar">
        <input
          type="search"
          placeholder="Search users..."
          aria-label="Search users"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <select aria-label="Filter by role" value={selectedRole} onChange={(event) => setSelectedRole(event.target.value)}>
          <option>All roles</option>
          {roles.map((role) => <option key={role}>{role}</option>)}
        </select>
        <select aria-label="Filter by status" value={selectedStatus} onChange={(event) => setSelectedStatus(event.target.value)}>
          <option>All statuses</option><option>Active</option><option>Inactive</option>
        </select>
        <button className="primary-button" type="button" onClick={() => { setShowForm((value) => !value); setMessage(''); setError('') }}>
          {showForm ? 'Cancel' : '+ Add User'}
        </button>
        <button className="secondary-button" type="button" onClick={() => setReloadKey((current) => current + 1)} disabled={loading}>
          Refresh
        </button>
      </div>

      {error && <p role="alert" className="form-error">Could not complete user management action: {error}</p>}
      {message && <p role="status" className="saved-message">{message}</p>}
      <p className="users-permission-note">Account administration is restricted to Django staff. Administrator access can only be granted by a superuser.</p>

      {showForm && (
        <form onSubmit={addUser} className="user-create-form">
          <label>First name<input name="first_name" autoComplete="given-name" value={newUser.first_name} onChange={updateForm} required /></label>
          <label>Last name<input name="last_name" autoComplete="family-name" value={newUser.last_name} onChange={updateForm} /></label>
          <label>Username<input name="username" autoComplete="username" value={newUser.username} onChange={updateForm} required maxLength="150" /></label>
          <label>Email<input name="email" type="email" autoComplete="email" value={newUser.email} onChange={updateForm} required /></label>
          <label>
            Role
            <select name="role" value={newUser.role} onChange={updateForm}>
              {roles.map((role) => <option key={role}>{role}</option>)}
            </select>
          </label>
          <label>Temporary password<input name="password" type="password" autoComplete="new-password" value={newUser.password} onChange={updateForm} required /></label>
          <button className="primary-button" type="submit" disabled={saving}>{saving ? 'Creating...' : 'Create User'}</button>
        </form>
      )}

      <div className="table-scroll">
        <table>
          <thead>
            <tr><th>User ID</th><th>Name</th><th>Username / Email</th><th>Role</th><th>Last Active</th><th>Status</th><th>Actions</th></tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan="7" className="empty-state">Loading user accounts...</td></tr>
            ) : visibleUsers.map((user) => (
              <tr key={user.id}>
                <td>USR-{String(user.id).padStart(4, '0')}</td>
                <td>{user.full_name}</td>
                <td>{user.username}<br /><small>{user.email}</small></td>
                <td>
                  <select
                    aria-label={'Role for ' + user.username}
                    value={user.role}
                    onChange={(event) => updateUser(user, { role: event.target.value }, 'Role updated for ' + user.username + '.')}
                    disabled={savingUserId === user.id || user.is_superuser}
                  >
                    {roles.map((role) => <option key={role}>{role}</option>)}
                  </select>
                </td>
                <td>{formatLastActive(user.last_login)}</td>
                <td><span className={'status-badge ' + (user.is_active ? 'active' : 'inactive')}>{user.is_active ? 'Active' : 'Inactive'}</span></td>
                <td>
                  <button
                    className="secondary-button"
                    type="button"
                    disabled={savingUserId === user.id || user.is_superuser}
                    onClick={() => updateUser(user, { is_active: !user.is_active }, user.username + ' was ' + (user.is_active ? 'deactivated.' : 'activated.'))}
                  >
                    {user.is_active ? 'Deactivate' : 'Activate'}
                  </button>
                </td>
              </tr>
            ))}
            {!loading && visibleUsers.length === 0 && (
              <tr><td colSpan="7" className="empty-state">No user accounts match these filters.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="table-footer">
        <span>Showing {visibleUsers.length} of {users.length} user accounts</span>
      </div>
    </section>
  )
}

function Settings() {
  const [profile, setProfile] = useState({ first_name: '', last_name: '', email: '', role: '', time_zone: 'Africa/Kampala' })
  const [preferences, setPreferences] = useState({ emailAlerts: true, validationAlerts: true, weeklySummary: false })
  const [password, setPassword] = useState({ current_password: '', new_password: '', confirm_password: '' })
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [changingPassword, setChangingPassword] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    let cancelled = false
    async function loadSettings() {
      setLoading(true)
      setError('')
      try {
        const data = await apiRequest(API_BASE_URL + '/account/settings/')
        if (!cancelled) {
          setProfile({
            first_name: data.first_name || '',
            last_name: data.last_name || '',
            email: data.email || '',
            role: data.role || '',
            time_zone: data.time_zone || 'Africa/Kampala',
          })
          setPreferences((current) => ({ ...current, ...(data.notification_preferences || {}) }))
        }
      } catch (requestError) {
        if (!cancelled) setError(requestError.message)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    loadSettings()
    return () => { cancelled = true }
  }, [])

  function updateProfile(event) {
    const { name, value } = event.target
    setProfile((current) => ({ ...current, [name]: value }))
    setError('')
    setMessage('')
  }

  function togglePreference(name) {
    setPreferences((current) => ({ ...current, [name]: !current[name] }))
    setError('')
    setMessage('')
  }

  async function saveSettings(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setMessage('')
    try {
      const data = await apiRequest(API_BASE_URL + '/account/settings/', {
        method: 'PATCH',
        body: {
          first_name: profile.first_name.trim(),
          last_name: profile.last_name.trim(),
          email: profile.email.trim(),
          time_zone: profile.time_zone,
          notification_preferences: preferences,
        },
      })
      setProfile((current) => ({ ...current, ...data }))
      setPreferences(data.notification_preferences || preferences)
      setMessage('Settings saved successfully.')
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setSaving(false)
    }
  }

  function updatePassword(event) {
    const { name, value } = event.target
    setPassword((current) => ({ ...current, [name]: value }))
    setError('')
    setMessage('')
  }

  async function changePassword(event) {
    event.preventDefault()
    setError('')
    setMessage('')
    if (password.new_password !== password.confirm_password) {
      setError('The new password and confirmation do not match.')
      return
    }
    setChangingPassword(true)
    try {
      const result = await apiRequest(API_BASE_URL + '/account/password/', {
        method: 'POST',
        body: {
          current_password: password.current_password,
          new_password: password.new_password,
        },
      })
      setMessage(result.detail)
      setPassword({ current_password: '', new_password: '', confirm_password: '' })
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setChangingPassword(false)
    }
  }

  return (
    <div className="settings-page">
      {loading && <p className="empty-state">Loading your settings...</p>}
      {error && <p role="alert" className="form-error">{error}</p>}
      {message && <p role="status" className="saved-message">{message}</p>}

      <form onSubmit={saveSettings} className="settings-form">
        <section className="panel settings-section">
          <h3>Profile Information</h3>
          <div className="collection-fields">
            <label>
              First name
              <input name="first_name" value={profile.first_name} onChange={updateProfile} required disabled={loading} autoComplete="given-name" />
            </label>
            <label>
              Last name
              <input name="last_name" value={profile.last_name} onChange={updateProfile} disabled={loading} autoComplete="family-name" />
            </label>
            <label>
              Email address
              <input name="email" type="email" value={profile.email} onChange={updateProfile} required disabled={loading} autoComplete="email" />
            </label>
            <label>
              Role
              <input value={profile.role} readOnly />
            </label>
            <label>
              Time zone
              <select name="time_zone" value={profile.time_zone} onChange={updateProfile} disabled={loading}>
                <option value="Africa/Kampala">Africa/Kampala (EAT)</option>
                <option value="UTC">UTC</option>
              </select>
            </label>
          </div>
        </section>

        <section className="panel settings-section">
          <h3>Notifications</h3>
          <div className="settings-preferences">
            {[
              ['emailAlerts', 'Email notifications', 'Receive important platform updates by email.'],
              ['validationAlerts', 'Data quality alerts', 'Get notified about critical validation issues.'],
              ['weeklySummary', 'Weekly summary', 'Receive a weekly survey activity summary.'],
            ].map(([key, title, description]) => (
              <label key={key} className="settings-preference">
                <span>
                  <strong>{title}</strong>
                  <small>{description}</small>
                </span>
                <input
                  type="checkbox"
                  checked={Boolean(preferences[key])}
                  onChange={() => togglePreference(key)}
                  aria-label={title}
                  disabled={loading}
                />
              </label>
            ))}
          </div>
        </section>

        <button className="primary-button" type="submit" disabled={saving || loading}>
          {saving ? 'Saving...' : 'Save Settings'}
        </button>
      </form>

      <form onSubmit={changePassword} className="panel settings-section password-form">
        <h3>Security</h3>
        <p>Change your password using your current password and a new password that meets the account rules.</p>
        <label>
          Current password
          <input name="current_password" type="password" autoComplete="current-password" value={password.current_password} onChange={updatePassword} required />
        </label>
        <label>
          New password
          <input name="new_password" type="password" autoComplete="new-password" value={password.new_password} onChange={updatePassword} required />
        </label>
        <label>
          Confirm new password
          <input name="confirm_password" type="password" autoComplete="new-password" value={password.confirm_password} onChange={updatePassword} required />
        </label>
        <button className="secondary-button" type="submit" disabled={changingPassword}>
          {changingPassword ? 'Changing...' : 'Change Password'}
        </button>
      </form>
    </div>
  )
}

function LoginPage({ onLogin }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function submitLogin(event) {
    event.preventDefault()
    setError('')
    setSubmitting(true)

    try {
      await onLogin(username, password)
    } catch (loginError) {
      setError(loginError.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="auth-screen">
      <section className="auth-card">
        <div className="brand auth-brand">
          <strong>NSDMAP</strong>
          <span>Survey Data Platform</span>
        </div>
        <h1>Sign in</h1>
        <p>Use your survey platform account to continue.</p>
        <form className="auth-form" onSubmit={submitLogin}>
          <label>
            Username
            <input
              autoComplete="username"
              name="username"
              onChange={(event) => setUsername(event.target.value)}
              required
              value={username}
            />
          </label>
          <label>
            Password
            <input
              autoComplete="current-password"
              name="password"
              onChange={(event) => setPassword(event.target.value)}
              required
              type="password"
              value={password}
            />
          </label>
          {error && <p className="auth-error" role="alert">{error}</p>}
          <button className="primary-button" disabled={submitting} type="submit">
            {submitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </section>
    </main>
  )
}

function App() {
  const [activePage, setActivePage] = useState('Dashboard')
  const [currentUser, setCurrentUser] = useState(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [authError, setAuthError] = useState('')

  useEffect(() => {
    let cancelled = false

    async function restoreSession() {
      try {
        await apiRequest(`${API_BASE_URL}/auth/csrf/`)
        const user = await apiRequest(`${API_BASE_URL}/auth/me/`)
        if (!cancelled) {
          setCurrentUser(user)
          try {
            localStorage.setItem(LAST_USERNAME_STORAGE_KEY, user.username)
          } catch (storageError) {
            console.error('Could not remember the username for offline draft access.', storageError)
          }
        }
      } catch (error) {
        if (!cancelled && !error.status) {
          try {
            const username = localStorage.getItem(LAST_USERNAME_STORAGE_KEY)
            if (username) {
              setCurrentUser({ username, full_name: username, offline: true })
              setActivePage('Data Collection')
            } else {
              setAuthError(error.message)
            }
          } catch (storageError) {
            console.error('Could not restore local identity for offline draft access.', storageError)
            setAuthError(error.message)
          }
        } else if (!cancelled && error.status !== 401) {
          setAuthError(error.message)
        }
      } finally {
        if (!cancelled) setAuthLoading(false)
      }
    }

    restoreSession()
    return () => {
      cancelled = true
    }
  }, [])

  async function signIn(username, password) {
    const result = await apiRequest(`${API_BASE_URL}/auth/login/`, {
      method: 'POST',
      body: { username, password },
    })
    setCurrentUser(result.user)
    setAuthError('')
    try {
      localStorage.setItem(LAST_USERNAME_STORAGE_KEY, result.user.username)
    } catch (storageError) {
      console.error('Could not remember the username for offline draft access.', storageError)
    }
  }

  async function signOut() {
    if (currentUser.offline) {
      setCurrentUser(null)
      try {
        localStorage.removeItem(LAST_USERNAME_STORAGE_KEY)
      } catch (storageError) {
        console.error('Could not clear the local offline identity.', storageError)
      }
      return
    }
    try {
      await apiRequest(`${API_BASE_URL}/auth/logout/`, {
        method: 'POST',
        body: {},
      })
      setCurrentUser(null)
      try {
        localStorage.removeItem(LAST_USERNAME_STORAGE_KEY)
      } catch (storageError) {
        console.error('Could not clear the local offline identity.', storageError)
      }
    } catch (error) {
      setAuthError(error.message)
    }
  }

  if (authLoading) {
    return <main className="auth-screen"><p>Checking your session…</p></main>
  }

  if (!currentUser) {
    return (
      <>
        {authError && <p className="auth-error auth-global-error" role="alert">{authError}</p>}
        <LoginPage onLogin={signIn} />
      </>
    )
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <strong>NSDMAP</strong>
          <span>Survey Data Platform</span>
        </div>

        <nav aria-label="Main navigation">
          {navigation.map((page) => (
            <button
              className={`nav-link ${activePage === page ? 'active' : ''}`}
              key={page}
              onClick={() => setActivePage(page)}
              type="button"
            >
              {page}
            </button>
          ))}
        </nav>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <h1>{activePage}</h1>
          <div className="topbar-actions">
            {currentUser.offline && <span className="offline-user-status" role="status">Offline · encrypted drafts only</span>}
            <button type="button" aria-label="Notifications">♧</button>
            <span className="user-button">{currentUser.full_name}</span>
            <button className="user-button" onClick={signOut} type="button">Sign out</button>
          </div>
        </header>

        <section className="page-content">
          {authError && <p className="auth-error" role="alert">{authError}</p>}
          <div className="page-heading">
            <div>
              <h2>{activePage}</h2>
              <p>National Survey Data Management &amp; Analysis Platform</p>
            </div>
          </div>

          {activePage === 'Dashboard' ? (
            <Dashboard />
          ) : activePage === 'Surveys' ? (
            <SurveyManagement />
          ) : activePage === 'Questionnaires' ? (
            <QuestionnaireBuilder />
          ) : activePage === 'Geography' ? (
            <GeographyManagement />
          ) : activePage === 'Sampling Frame' ? (
            <SamplingFrameManagement />
          ) : activePage === 'Field Operations' ? (
            <FieldOperationsManagement />
          ) : activePage === 'Data Collection' ? (
            <DataCollection userId={currentUser.username} />
          ) : activePage === 'Households' ? (
            <HouseholdManagement />
          ) : activePage === 'Respondents' ? (
            <RespondentManagement />
          ) : activePage === 'Validation' ? (
            <DataValidation />
          ) : activePage === 'Data Cleaning' ? (
            <DataCleaning />
          ) : activePage === 'Analysis' ? (
            <DataAnalysis />
          ) : activePage === 'Reports' ? (
            <Reports />
          ) : activePage === 'Users' ? (
            <UserManagement />
          ) : activePage === 'Settings' ? (
            <Settings />
          ) : (
            <div className="welcome-card">
              <h3>{activePage}</h3>
              <p>{activePage} tools and information will appear here.</p>
            </div>
          )}
        </section>
      </main>
    </div>
  )
}

export default App


