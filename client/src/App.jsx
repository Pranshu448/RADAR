import Brand from './Brand.jsx'
import { useEffect, useMemo, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import './App.css'

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000'
const TOKEN_STORAGE_KEY = 'chronos_token'
const HERO_HEADLINE_PREFIX = 'Get '
const HERO_HEADLINE_HIGHLIGHT = 'alerts'
const HERO_HEADLINE_SUFFIX = ' when a webpage changes. You decide what matters.'
const HERO_HEADLINE = `${HERO_HEADLINE_PREFIX}${HERO_HEADLINE_HIGHLIGHT}${HERO_HEADLINE_SUFFIX}`
const BRIEF_ROUTE = '/brief'
const readTokenFromStorage = () => localStorage.getItem(TOKEN_STORAGE_KEY) || ''
const getBriefDateLabel = () =>
  new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric'
  }).format(new Date())
const formatDateTime = (value) => {
  if (!value) return 'Not scheduled yet'

  try {
    return new Intl.DateTimeFormat('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    }).format(new Date(value))
  } catch {
    return 'Not scheduled yet'
  }
}

const getEtaLabel = (hours = 24) => {
  if (hours <= 1) return 'about 1 hour'
  if (hours < 24) return `about ${hours} hours`
  return 'about 24 hours'
}

const featureCards = [
  {
    tone: 'wide',
    eyebrow: 'Page monitoring',
    title: 'Choose a page to watch',
    copy: 'Paste a public URL and describe what you want to know. Try “Alert me when a software internship opens in India.”',
    pills: ['Job boards', 'Pricing', 'API docs', 'Releases', 'Stock']
  },
  {
    tone: 'brief',
    eyebrow: 'Change detection',
    title: 'Filter out the noise',
    copy: 'RADAR compares each update with your rule and past alerts to filter out layout edits, unrelated changes and reposts.'
  },
  {
    tone: 'premium',
    eyebrow: 'Page Q&A',
    title: 'Ask the page a question',
    copy: 'Ask “Which roles are open in Bengaluru?” RADAR answers from the latest saved content and shows the passages it used.'
  }
]

const workflowCards = [
  {
    label: 'Step 01',
    display: 'Watch',
    title: 'Set a watch condition',
    copy: 'Add a URL, describe the change you care about and choose how often to check. The first scan saves a baseline.'
  },
  {
    label: 'Step 02',
    display: 'Compare',
    title: 'Compare page snapshots',
    copy: 'If the page is unchanged, RADAR skips AI. Otherwise, it checks the differences against your rule and previous alerts.'
  },
  {
    label: 'Step 03',
    display: 'Alert',
    title: 'Review a match',
    copy: 'Review the matching excerpt in RADAR or send alerts to your inbox, a Discord channel or a custom webhook.'
  }
]

const workflowLogs = [
  '> Checking the careers page...',
  '> Found two new internships.',
  '> Rule matched one software role in India.',
  '> Alert saved for Bengaluru · SWE Intern.'
]

const plans = [
  {
    name: 'Careers page',
    price: 'Job',
    suffix: 'alerts',
    points: [
      'Watch a company’s open positions',
      'Specify a role, location or experience level',
      'Get an alert when a matching role opens'
    ]
  },
  {
    name: 'Developer changelog',
    price: 'API',
    suffix: 'alerts',
    badge: 'For developers',
    points: [
      'Follow an API changelog',
      'Watch for endpoint deprecations or new limits',
      'Review the exact lines that changed'
    ]
  }
]

const faqs = [
  {
    question: 'When will I get my first alert?',
    answer: 'Your first check saves the page as a starting point. A later check can trigger an alert when a new change matches your rule.'
  },
  {
    question: 'How often can I check a page?',
    answer: 'Choose an interval of 15 minutes or longer for each monitor. You can also select Run check to scan a page on demand.'
  },
  {
    question: 'Can I see why a change was skipped?',
    answer: 'Yes. Open Checks and expand a run to see the decision, the steps RADAR took and any differences it found.'
  }
]

const todaysBrief = {
  edition: 'Today\'s brief',
  title: 'A quieter way to catch up',
  dek: 'RADAR scanned your saved sources overnight and turned the meaningful changes into a clean morning read.',
  intro:
    'Good morning. Here is the signal worth carrying into the day: a few meaningful shifts, a few themes gaining momentum, and the links that deserve attention before everything starts to fragment across tabs.',
  sections: [
    {
      eyebrow: 'Top line',
      heading: 'The conversation is narrowing around quality, not volume.',
      body:
        'Across newsletters, research notes, and creator feeds, the biggest movement is not more posting. It is better filtering. The strongest sources are packaging fewer updates with more conviction, which means your brief can stay short without becoming shallow.'
    },
    {
      eyebrow: 'What changed',
      heading: 'Three saved sources moved from background noise to actual relevance.',
      body:
        'Two long-followed newsletters published unusually concrete guidance this morning, while a creator thread reframed the same topic from the operator side. Together, they point in the same direction, which is exactly the kind of overlap RADAR elevates instead of leaving scattered.'
    },
    {
      eyebrow: 'Why it matters',
      heading: 'The useful edge is not seeing more links. It is seeing the pattern sooner.',
      body:
        'When the same idea starts surfacing independently across different saved sources, it usually means the market has moved beyond speculation. RADAR treats that overlap as a stronger signal, so your morning brief feels editorial instead of merely aggregated.'
    }
  ],
  watchlist: [
    'A cluster of AI productivity writers is shifting from tool roundups toward opinionated workflow playbooks.',
    'Premium-only research notes are showing up earlier in the briefing because they are generating stronger cross-source agreement.',
    'Founder threads are becoming more useful when paired with slower, better-written analysis from newsletters.'
  ],
  closing:
    'That is the read for today. If you want to change what tomorrow looks like, open the profile menu to manage saved links or adjust how RADAR builds your brief.'
}

function App() {
  const [token, setToken] = useState(() => readTokenFromStorage())
  const [isLoggedIn, setIsLoggedIn] = useState(Boolean(readTokenFromStorage()))
  const [profile, setProfile] = useState(null)
  const [latestBrief, setLatestBrief] = useState(null)
  const [dashboard, setDashboard] = useState(null)
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false)
  const [isBriefSettingsOpen, setIsBriefSettingsOpen] = useState(false)
  const [newLink, setNewLink] = useState('')
  const [status, setStatus] = useState('Connect Google to start your daily RADAR brief.')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [triggeringScan, setTriggeringScan] = useState(false)
  const [typedHeadline, setTypedHeadline] = useState('')
  const [terminalLines, setTerminalLines] = useState(() => workflowLogs.map(() => ''))
  const [activeWorkflowCard, setActiveWorkflowCard] = useState(0)
  const [activeFaqIndex, setActiveFaqIndex] = useState(0)
  const [typedFaqAnswer, setTypedFaqAnswer] = useState('')
  const featurePillCloudRef = useRef(null)
  const featurePillRefs = useRef([])
  const profileMenuRef = useRef(null)
  const briefSettingsRef = useRef(null)

  useEffect(() => {
    const existingScript = document.querySelector('script[data-spline-viewer="true"]')

    if (existingScript) {
      return
    }

    const script = document.createElement('script')
    script.type = 'module'
    script.src = 'https://unpkg.com/@splinetool/viewer@1.12.90/build/spline-viewer.js'
    script.dataset.splineViewer = 'true'
    document.head.appendChild(script)
  }, [])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const tokenFromUrl = params.get('token')

    if (!tokenFromUrl) {
      return
    }

    localStorage.setItem(TOKEN_STORAGE_KEY, tokenFromUrl)
    setToken(tokenFromUrl)
    setIsLoggedIn(true)
    setStatus('Login successful. Loading your workspace...')
    setError('')

    window.history.replaceState({}, '', BRIEF_ROUTE)
  }, [])

  useEffect(() => {
    setTypedHeadline('')
    let index = 0
    let isDeleting = false
    let timeoutId

    const tick = () => {
      if (!isDeleting) {
        index += 1
        setTypedHeadline(HERO_HEADLINE.slice(0, index))

        if (index >= HERO_HEADLINE.length) {
          isDeleting = true
          timeoutId = window.setTimeout(tick, 6000)
          return
        }

        timeoutId = window.setTimeout(tick, 52)
        return
      }

      index -= 1
      setTypedHeadline(HERO_HEADLINE.slice(0, index))

      if (index <= 0) {
        isDeleting = false
        timeoutId = window.setTimeout(tick, 420)
        return
      }

      timeoutId = window.setTimeout(tick, 30)
    }

    timeoutId = window.setTimeout(tick, 320)

    return () => window.clearTimeout(timeoutId)
  }, [])

  useEffect(() => {
    if (!token) {
      setIsLoggedIn(false)
      return
    }

    const loadProfile = async () => {
      try {
        setStatus('Loading your profile...')
        setError('')

        const response = await fetch(`${API_BASE_URL}/api/auth/profile`, {
          headers: {
            Authorization: `Bearer ${token}`
          }
        })

        const data = await response.json()

        if (!response.ok) {
          const details = []
          if (data.errorCategory) details.push(`Category: ${data.errorCategory}`)
          if (data.requestId) details.push(`Request ID: ${data.requestId}`)
          const fullMsg = details.length ? `${data.message || 'Unable to load profile'} (${details.join(' | ')})` : (data.message || 'Unable to load profile')
          throw new Error(fullMsg)
        }

        setProfile(data.user)
        setIsLoggedIn(true)

        const dashboardResponse = await fetch(`${API_BASE_URL}/api/briefs/dashboard`, {
          headers: { Authorization: `Bearer ${token}` }
        })

        const dashboardData = dashboardResponse.ok ? await dashboardResponse.json() : null

        if (dashboardResponse.ok) {
          setDashboard(dashboardData)
          setLatestBrief(dashboardData.latestBrief || null)
          setNewLink(dashboardData.monitoredLink || '')
          setStatus(
            dashboardData.monitoredLink
              ? `Monitoring is active. Next summary arrives ${getEtaLabel(dashboardData.etaHours)}.`
              : 'Add one webpage link to start your first monitored brief.'
          )
        } else {
          setStatus('Your brief workspace is ready.')
        }

        window.history.replaceState({}, '', BRIEF_ROUTE)
      } catch (loadError) {
        localStorage.removeItem(TOKEN_STORAGE_KEY)
        setToken('')
        setProfile(null)
        setIsLoggedIn(false)
        setDashboard(null)
        setError(loadError.message)
        setStatus('Your session expired. Please sign in again.')
      }
    }

    loadProfile()
  }, [token])

  useEffect(() => {
    let lineIndex = 0
    let charIndex = 0
    let timeoutId

    const resetLines = () => workflowLogs.map(() => '')
    setTerminalLines(resetLines())

    const tick = () => {
      const currentLine = workflowLogs[lineIndex]

      if (charIndex <= currentLine.length) {
        setTerminalLines((prev) => {
          const next = [...prev]
          next[lineIndex] = currentLine.slice(0, charIndex)
          return next
        })
        charIndex += 1
        timeoutId = window.setTimeout(tick, 28)
        return
      }

      if (lineIndex < workflowLogs.length - 1) {
        lineIndex += 1
        charIndex = 0
        timeoutId = window.setTimeout(tick, 260)
        return
      }

      timeoutId = window.setTimeout(() => {
        lineIndex = 0
        charIndex = 0
        setTerminalLines(resetLines())
        tick()
      }, 1800)
    }

    timeoutId = window.setTimeout(tick, 420)

    return () => window.clearTimeout(timeoutId)
  }, [])

  useEffect(() => {
    const cloud = featurePillCloudRef.current

    if (!cloud) {
      return undefined
    }

    const pills = featurePillRefs.current.filter(Boolean)

    if (!pills.length) {
      return undefined
    }

    const rotations = [-9, 7, -5, 8, -10]
    let animationFrameId = 0
    let previousTime = 0
    let cloudRect = cloud.getBoundingClientRect()
    let states = []

    const buildStates = () =>
      pills.map((pill, index) => {
        const rect = pill.getBoundingClientRect()
        const availableX = Math.max(cloudRect.width - rect.width, 0)
        const availableY = Math.max(cloudRect.height - rect.height, 0)
        const baseX = availableX * [0.54, 0.78, 0.3, 0.62, 0.08][index]
        const baseY = availableY * [0.08, 0.3, 0.58, 0.74, 0.42][index]

        return {
          x: Math.min(baseX, availableX),
          y: Math.min(baseY, availableY),
          vx: [34, -41, 38, -36, 43][index],
          vy: [29, 35, -31, -39, 33][index],
          width: rect.width,
          height: rect.height,
          rotation: rotations[index] ?? 0,
          driftSeed: index * 1.7 + 0.9
        }
      })

    const applyPositions = () => {
      states.forEach((state, index) => {
        pills[index].style.transform = `translate(${state.x}px, ${state.y}px) rotate(${state.rotation}deg)`
      })
    }

    const syncBounds = () => {
      cloudRect = cloud.getBoundingClientRect()
      states = buildStates()
      applyPositions()
    }

    const step = (timestamp) => {
      if (!previousTime) {
        previousTime = timestamp
      }

      const deltaSeconds = Math.min((timestamp - previousTime) / 1000, 0.032)
      previousTime = timestamp

      states.forEach((state) => {
        const driftX = Math.sin(timestamp * 0.00042 + state.driftSeed) * 4.8
        const driftY = Math.cos(timestamp * 0.00036 + state.driftSeed * 1.3) * 4.2

        state.vx += driftX * deltaSeconds
        state.vy += driftY * deltaSeconds

        state.vx = Math.max(Math.min(state.vx, 52), -52)
        state.vy = Math.max(Math.min(state.vy, 48), -48)

        state.x += state.vx * deltaSeconds
        state.y += state.vy * deltaSeconds

        const maxX = Math.max(cloudRect.width - state.width, 0)
        const maxY = Math.max(cloudRect.height - state.height, 0)

        if (state.x <= 0) {
          state.x = 0
          state.vx = Math.abs(state.vx) * 0.92
        } else if (state.x >= maxX) {
          state.x = maxX
          state.vx = -Math.abs(state.vx) * 0.92
        }

        if (state.y <= 0) {
          state.y = 0
          state.vy = Math.abs(state.vy) * 0.92
        } else if (state.y >= maxY) {
          state.y = maxY
          state.vy = -Math.abs(state.vy) * 0.92
        }
      })

      applyPositions()
      animationFrameId = window.requestAnimationFrame(step)
    }

    syncBounds()
    animationFrameId = window.requestAnimationFrame(step)
    window.addEventListener('resize', syncBounds)

    return () => {
      window.cancelAnimationFrame(animationFrameId)
      window.removeEventListener('resize', syncBounds)
    }
  }, [])

  useEffect(() => {
    const answer = faqs[activeFaqIndex]?.answer ?? ''
    let charIndex = 0
    let timeoutId

    setTypedFaqAnswer('')

    const typeAnswer = () => {
      charIndex += 1
      setTypedFaqAnswer(answer.slice(0, charIndex))

      if (charIndex < answer.length) {
        timeoutId = window.setTimeout(typeAnswer, 18)
      }
    }

    timeoutId = window.setTimeout(typeAnswer, 180)

    return () => window.clearTimeout(timeoutId)
  }, [activeFaqIndex])

  useEffect(() => {
    if (!isProfileMenuOpen) {
      return undefined
    }

    const handlePointerDown = (event) => {
      if (!profileMenuRef.current?.contains(event.target)) {
        setIsProfileMenuOpen(false)
      }
    }

    document.addEventListener('mousedown', handlePointerDown)

    return () => document.removeEventListener('mousedown', handlePointerDown)
  }, [isProfileMenuOpen])

  useEffect(() => {
    if (!isBriefSettingsOpen) {
      return undefined
    }

    const handlePointerDown = (event) => {
      if (!briefSettingsRef.current?.contains(event.target)) {
        setIsBriefSettingsOpen(false)
      }
    }

    document.addEventListener('mousedown', handlePointerDown)

    return () => document.removeEventListener('mousedown', handlePointerDown)
  }, [isBriefSettingsOpen])

  const handleLogin = () => {
    window.location.href = "/dashboard"
  }

  const handleLogout = () => {
    localStorage.removeItem(TOKEN_STORAGE_KEY)
    setToken('')
    setProfile(null)
    setIsLoggedIn(false)
    setDashboard(null)
    setIsProfileMenuOpen(false)
    setIsBriefSettingsOpen(false)
    setError('')
    setStatus('You have been logged out.')
    window.history.replaceState({}, '', '/')
  }

  const handleAddLink = (event) => {
    event.preventDefault()

    const saveLink = async () => {
      const trimmedLink = newLink.trim()

      if (!trimmedLink) {
        setError('Please enter a valid webpage URL.')
        return
      }

      try {
        setSaving(true)
        setError('')
        setStatus('Saving your monitored webpage and preparing your brief...')

        const response = await fetch(`${API_BASE_URL}/api/briefs/monitor`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({ url: trimmedLink })
        })

        const data = await response.json()

        if (!response.ok) {
          const details = []
          if (data.errorCategory) details.push(`Category: ${data.errorCategory}`)
          if (data.requestId) details.push(`Request ID: ${data.requestId}`)
          const fullMsg = details.length ? `${data.message || 'Unable to save the webpage.'} (${details.join(' | ')})` : (data.message || 'Unable to save the webpage.')
          throw new Error(fullMsg)
        }

        setDashboard(data.dashboard)
        setLatestBrief(data.dashboard.latestBrief || null)
        setNewLink(data.dashboard.monitoredLink || trimmedLink)
        setStatus(data.message)
      } catch (saveError) {
        setError(saveError.message)
      } finally {
        setSaving(false)
      }
    }

    saveLink()
  }

  const handleRemoveLink = () => {
    const removeLink = async () => {
      try {
        setSaving(true)
        setError('')
        setStatus('Removing your monitored webpage...')

        const response = await fetch(`${API_BASE_URL}/api/briefs/monitor`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` }
        })

        const data = await response.json()

        if (!response.ok) {
          const details = []
          if (data.errorCategory) details.push(`Category: ${data.errorCategory}`)
          if (data.requestId) details.push(`Request ID: ${data.requestId}`)
          const fullMsg = details.length ? `${data.message || 'Unable to remove the webpage.'} (${details.join(' | ')})` : (data.message || 'Unable to remove the webpage.')
          throw new Error(fullMsg)
        }

        setDashboard(data.dashboard)
        setLatestBrief(null)
        setNewLink('')
        setStatus(data.message)
      } catch (removeError) {
        setError(removeError.message)
      } finally {
        setSaving(false)
      }
    }

    removeLink()
  }

  const handleTriggerScan = async () => {
    try {
      setTriggeringScan(true)
      setError('')
      setStatus('Running a manual scan for your monitored webpage...')

      const response = await fetch(`${API_BASE_URL}/api/briefs/trigger-scan`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ skipEmail: true })
      })

      const data = await response.json()

      if (!response.ok) {
        const details = []
        if (data.errorCategory) details.push(`Category: ${data.errorCategory}`)
        if (data.requestId) details.push(`Request ID: ${data.requestId}`)
        const fullMsg = details.length ? `${data.message || 'Unable to run the manual scan.'} (${details.join(' | ')})` : (data.message || 'Unable to run the manual scan.')
        throw new Error(fullMsg)
      }

      setDashboard(data.dashboard)
      setLatestBrief(data.dashboard.latestBrief || null)
      setStatus(`${data.message} Retrieved ${data.chunkCount || 0} RAG chunks for this snapshot.`)
    } catch (scanError) {
      setError(scanError.message)
    } finally {
      setTriggeringScan(false)
    }
  }

  const userInitial = profile?.name?.trim()?.charAt(0)?.toUpperCase() || 'C'
  const briefDateLabel = getBriefDateLabel()
  const monitoredLinkHost = useMemo(() => {
    if (!dashboard?.monitoredLink) {
      return ''
    }

    try {
      return new URL(dashboard.monitoredLink).hostname.replace(/^www\./, '')
    } catch {
      return dashboard.monitoredLink
    }
  }, [dashboard?.monitoredLink])
  const hasMonitoring = Boolean(dashboard?.monitoredLink)

  if (token && !profile && !error) {
    return (
      <main className="brief-page-shell">
        <div className="page-glow page-glow-top"></div>
        <div className="page-glow page-glow-bottom"></div>
        <section className="brief-page brief-page-loading">
          <header className="brief-topbar">
            <Brand />
          </header>
          <div className="brief-loading-copy">{status || 'Loading today’s brief...'}</div>
        </section>
      </main>
    )
  }

  if (isLoggedIn && profile) {
    return (
      <main className="brief-page-shell">
        <div className="page-glow page-glow-top"></div>
        <div className="page-glow page-glow-bottom"></div>

        <section className="brief-page">
          <header className="brief-topbar">
            <Brand />

            <div className="brief-profile-shell" ref={profileMenuRef}>
              <button
                type="button"
                className="brief-avatar-button"
                onClick={() => setIsProfileMenuOpen((prev) => !prev)}
                aria-expanded={isProfileMenuOpen}
                aria-label="Open profile menu"
              >
                {profile.avatarUrl ? (
                  <img src={profile.avatarUrl} alt={profile.name} className="brief-avatar-image" />
                ) : (
                  <span>{userInitial}</span>
                )}
              </button>

              {isProfileMenuOpen ? (
                <div className="brief-profile-menu">
                  <div className="brief-profile-meta">
                    <strong>{profile.name}</strong>
                    <span>{profile.email}</span>
                  </div>
                  <button
                    type="button"
                    className="brief-menu-item"
                    onClick={() => {
                      setIsProfileMenuOpen(false)
                      setIsBriefSettingsOpen(true)
                    }}
                  >
                    Manage monitored page
                  </button>
                  <button
                    type="button"
                    className="brief-menu-item"
                    onClick={() => {
                      setIsProfileMenuOpen(false)
                      setIsBriefSettingsOpen(true)
                    }}
                  >
                    Delivery details
                  </button>
                  <button type="button" className="brief-menu-item" onClick={handleLogout}>
                    Sign out
                  </button>
                </div>
              ) : null}
            </div>
          </header>

          <article className="brief-reader">
            <header className="brief-reader-header">
              <div className="brief-hero-copy">
                <span className="section-kicker brief-kicker">
                  {hasMonitoring ? 'Monitored webpage brief' : todaysBrief.edition}
                </span>
                <h1 className="brief-title">
                  {hasMonitoring ? 'Your page changes, without the noise.' : todaysBrief.title}
                </h1>
                <p className="brief-hero-description">
                  {hasMonitoring
                    ? 'RADAR revisits the same page every 24 hours, extracts the meaningful changes, and turns them into a clean daily update.'
                    : 'Add one page to start daily monitoring and receive a polished change brief in your inbox.'}
                </p>
              </div>

              <aside className="brief-hero-panel">
                <div className="brief-hero-chip-row">
                  <span className="brief-status-chip">{hasMonitoring ? 'Active monitoring' : 'Waiting for a page'}</span>
                  {dashboard?.retrievalMode ? (
                    <span className="brief-status-chip brief-status-chip-muted">
                      {dashboard.retrievalMode === 'semantic-embedding' ? 'Semantic RAG' : 'Fallback RAG'}
                    </span>
                  ) : null}
                </div>

                <div className="brief-hero-metrics">
                  <div className="brief-metric-card">
                    <span>Tracking</span>
                    <strong>{monitoredLinkHost || 'No page selected'}</strong>
                  </div>
                  <div className="brief-metric-card">
                    <span>Next summary</span>
                    <strong>{hasMonitoring ? getEtaLabel(dashboard?.etaHours) : 'After first save'}</strong>
                  </div>
                  <div className="brief-metric-card">
                    <span>Next scan</span>
                    <strong>{formatDateTime(dashboard?.nextRunAt)}</strong>
                  </div>
                  <div className="brief-metric-card">
                    <span>Email delivery</span>
                    <strong>{profile.email}</strong>
                  </div>
                </div>
              </aside>
            </header>

            <section className="brief-editor-shell" aria-label="Today&apos;s brief editor">
              <div className="brief-editor-topbar">
                <div className="brief-topbar-copy">
                  <span>{briefDateLabel}</span>
                  <p>{hasMonitoring ? status : 'Save one webpage to generate your first monitored brief.'}</p>
                </div>
                <div className="brief-topbar-actions">
                  {hasMonitoring ? (
                    <button
                      type="button"
                      className="brief-inline-action"
                      onClick={handleTriggerScan}
                      disabled={triggeringScan}
                    >
                      {triggeringScan ? 'Scanning...' : 'Run Test Scan'}
                    </button>
                  ) : null}
                  <button type="button" className="brief-inline-action" onClick={() => setIsBriefSettingsOpen(true)}>
                    Settings
                  </button>
                </div>
              </div>

              <div className="brief-editor" role="document" tabIndex={0}>
                {latestBrief ? (
                  <div className="brief-markdown-content">
                    <ReactMarkdown>{latestBrief.content}</ReactMarkdown>
                  </div>
                ) : (
                  <div className="brief-empty-state" style={{ padding: '2rem 0', textAlign: 'center' }}>
                    <h2 style={{ fontSize: '1.5rem', marginBottom: '1rem' }}>No brief available yet.</h2>
                    <p>Add one webpage in Settings and your first summary will be prepared right away.</p>
                  </div>
                )}
              </div>
            </section>

            <p className="brief-footer-note">
              {dashboard?.monitoredLink
                ? `We will scan ${monitoredLinkHost || 'your webpage'} again ${getEtaLabel(dashboard?.etaHours)} and send the update to ${profile.email}.`
                : 'Open the profile menu anytime to add your webpage and start daily monitoring.'}
            </p>
          </article>
        </section>

        {isBriefSettingsOpen ? (
          <div className="brief-settings-overlay">
            <div className="brief-settings-modal" ref={briefSettingsRef}>
              <div className="brief-settings-header">
                <div>
                  <p className="section-kicker brief-kicker">Brief settings</p>
                  <h2 className="brief-settings-title">Manage your monitored page and delivery flow.</h2>
                </div>
                <button
                  type="button"
                  className="brief-settings-close"
                  onClick={() => setIsBriefSettingsOpen(false)}
                  aria-label="Close brief settings"
                >
                  ×
                </button>
              </div>

              <form className="brief-settings-form" onSubmit={handleAddLink}>
                <label className="brief-field">
                  <span>Monitored webpage</span>
                  <div className="brief-link-input-row">
                    <input
                      type="url"
                      placeholder="https://example.com/article"
                      value={newLink}
                      onChange={(event) => setNewLink(event.target.value)}
                    />
                    <button type="submit" className="brief-submit-button" disabled={saving}>
                      {saving ? 'Saving...' : dashboard?.monitoredLink ? 'Update' : 'Save'}
                    </button>
                  </div>
                </label>

                <label className="brief-field">
                  <span>Delivery schedule</span>
                  <div className="brief-settings-note">
                    Summary ready in {dashboard?.monitoredLink ? getEtaLabel(dashboard?.etaHours) : 'about 24 hours'}.
                    We re-check the same page every 24 hours and email {profile.email}.
                  </div>
                </label>
              </form>

              <div className="brief-settings-links">
                <p className="brief-section-eyebrow">Current monitoring</p>
                {dashboard?.monitoredLink ? (
                  <div className="brief-settings-link-list">
                    <div className="brief-settings-link-item">
                      <span>{dashboard.monitoredLink}</span>
                      <button type="button" onClick={handleRemoveLink}>
                        Remove
                      </button>
                    </div>
                    <div className="brief-settings-link-item brief-settings-link-item-meta">
                      <span>Next scan: {formatDateTime(dashboard.nextRunAt)}</span>
                      <button type="button" onClick={handleTriggerScan} disabled={triggeringScan}>
                        {triggeringScan ? 'Scanning...' : 'Run test scan'}
                      </button>
                    </div>
                    <div className="brief-settings-link-item brief-settings-link-item-meta">
                      <span>RAG mode: {dashboard.retrievalMode === 'semantic-embedding' ? 'Semantic embeddings' : 'Hashed fallback'}</span>
                    </div>
                  </div>
                ) : (
                  <p className="brief-empty-state">Nothing added yet. Save one webpage and we will monitor it for changes.</p>
                )}
                {error ? <p className="brief-empty-state">{error}</p> : null}
              </div>
            </div>
          </div>
        ) : null}
      </main>
    )
  }

  return (
    <main className="page-shell">
      <div className="page-glow page-glow-top"></div>
      <div className="page-glow page-glow-bottom"></div>

      <section className="site-frame">
        <section className="hero-section">
          <div className="hero-stage">
            <header className="topbar">
              <Brand />

              <nav className="topnav">
                <a href="#features">Features</a>
                <a href="#workflow">Workflow</a>
                <a href="#pricing">Use cases</a>
                <a href="#faq">FAQ</a>
              </nav>

              <div className="nav-actions">
                {isLoggedIn ? (
                  <button type="button" className="ghost-button" onClick={handleLogout}>
                    Log out
                  </button>
                ) : (
                  <button type="button" className="ghost-button" onClick={handleLogin}>
                    Login
                  </button>
                )}
              </div>
            </header>

            <div className="spline-shell">
              <spline-viewer
                class="spline-viewer"
                url="/radar.splinecode"
              ></spline-viewer>
              <div className="spline-fade"></div>
            </div>
          </div>

          <div className="hero-content-row">
            <div className="hero-copy-block">
              <h1 className="typing-headline" aria-label={HERO_HEADLINE}>
                <span>{typedHeadline.slice(0, HERO_HEADLINE_PREFIX.length)}</span>
                <span className="headline-accent">
                  {typedHeadline.slice(
                    HERO_HEADLINE_PREFIX.length,
                    HERO_HEADLINE_PREFIX.length + HERO_HEADLINE_HIGHLIGHT.length
                  )}
                </span>
                <span>
                  {typedHeadline.slice(
                    HERO_HEADLINE_PREFIX.length + HERO_HEADLINE_HIGHLIGHT.length
                  )}
                </span>
                <span className="typing-caret" aria-hidden="true"></span>
              </h1>
            </div>

            <div className="hero-visual">
              <div className="hero-grid"></div>
              <article className="floating-card floating-card-left">
                <span className="floating-label">Watching</span>
                <strong>Engineering careers page</strong>
              </article>
              <article className="floating-card floating-card-center">
                <span className="floating-label">New opening</span>
                <strong>Software Engineering Intern</strong>
              </article>
              <article className="floating-card floating-card-right">
                <span className="floating-label">Rule matched</span>
                <strong>Bengaluru, India</strong>
              </article>
              <div className="orb orb-one"></div>
              <div className="orb orb-two"></div>
            </div>
          </div>
        </section>

        <section id="features" className="content-section">
          <div className="section-heading split-heading">
            <div>
              <p className="section-kicker">Why RADAR</p>
              <h2 className="workflow-headline">
                You set the rule.
                <br />
                RADAR checks the page.
              </h2>
            </div>
          </div>

          <div className="feature-grid">
            {featureCards.map((card) => (
              <article key={card.title} className={`feature-card feature-card-${card.tone}`}>
                <h3>{card.title}</h3>
                <p>{card.copy}</p>
                {card.pills ? (
                  <div className="feature-pill-cloud" aria-hidden="true" ref={featurePillCloudRef}>
                    {card.pills.map((pill, index) => (
                      <span
                        key={pill}
                        className="feature-pill"
                        ref={(node) => {
                          featurePillRefs.current[index] = node
                        }}
                      >
                        {pill}
                      </span>
                    ))}
                  </div>
                ) : null}
              </article>
            ))}
          </div>
        </section>

        <section id="workflow" className="content-section">
          <div className="workflow-layout">
            <div className="workflow-copy-column">
              <div className="section-heading">
                <p className="section-kicker">Workflow</p>
                <h2 className="workflow-headline">How a page change becomes an alert.</h2>
              </div>

              <div className="workflow-detail-panel">
                <span className="workflow-detail-label">{workflowCards[activeWorkflowCard].label}</span>
                <p>{workflowCards[activeWorkflowCard].copy}</p>
              </div>

              <div className="workflow-grid">
                {workflowCards.map((card, index) => (
                  <article
                    key={card.title}
                    className={`workflow-card workflow-arc-card ${index === activeWorkflowCard ? 'is-active' : ''}`}
                    onMouseEnter={() => setActiveWorkflowCard(index)}
                    onFocus={() => setActiveWorkflowCard(index)}
                    onClick={() => setActiveWorkflowCard(index)}
                    tabIndex={0}
                  >
                    <span className="workflow-label">{card.label}</span>
                    <h3>{card.display}</h3>
                  </article>
                ))}
              </div>
            </div>

            <div className="terminal-shell" aria-label="RADAR workflow activity">
              <div className="terminal-topbar">
                <span className="terminal-dot terminal-dot-red"></span>
                <span className="terminal-dot terminal-dot-yellow"></span>
                <span className="terminal-dot terminal-dot-green"></span>
                <span className="terminal-title">radar-agent</span>
              </div>

              <div className="terminal-body">
                {workflowLogs.map((line, index) => (
                  <p key={line} className="terminal-line">
                    <span>{terminalLines[index]}</span>
                    {index === terminalLines.findIndex((entry) => entry.length < workflowLogs[index].length) ||
                    (terminalLines.every((entry, entryIndex) => entry.length === workflowLogs[entryIndex].length) &&
                      index === workflowLogs.length - 1) ? (
                      <span className="terminal-caret" aria-hidden="true"></span>
                    ) : null}
                  </p>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section id="pricing" className="content-section">
          <div className="section-heading pricing-heading-wrap">
            <p className="section-kicker">Use cases</p>
            <h2 className="workflow-headline pricing-headline">
              One monitor for each
              <br />
              change you care about.
            </h2>
          </div>

          <div className="pricing-grid">
            {plans.map((plan) => (
              <article key={plan.name} className={`price-card ${plan.badge ? 'price-card-premium' : ''}`}>
                <div className="price-header">
                  <div>
                    <p className="price-name">{plan.name}</p>
                    <div className="price-row">
                      <strong>{plan.price}</strong>
                      <span>{plan.suffix}</span>
                    </div>
                  </div>
                  {plan.badge ? <span className="price-badge">{plan.badge}</span> : null}
                </div>

                <div className="price-points">
                  {plan.points.map((point) => (
                    <p key={point}>{point}</p>
                  ))}
                </div>

                <button
                  type="button"
                  className={plan.badge ? 'primary-button price-button' : 'ghost-button price-button'}
                  onClick={isLoggedIn ? handleLogout : handleLogin}
                >
                  {isLoggedIn ? 'Logged in' : 'Get started'}
                </button>
              </article>
            ))}
          </div>
        </section>

        <section id="faq" className="content-section faq-section">
          <div className="faq-copy-column">
            <p className="section-kicker">Questions</p>
            <h2 className="workflow-headline faq-headline">How does RADAR decide when to alert you?</h2>
          </div>

          <div className="faq-console">
            <div className="faq-console-topbar">
              <div className="faq-console-dots" aria-hidden="true">
                <span className="terminal-dot terminal-dot-red"></span>
                <span className="terminal-dot terminal-dot-yellow"></span>
                <span className="terminal-dot terminal-dot-green"></span>
              </div>
              <span className="faq-console-title">RADAR chat</span>
              <span className="faq-console-status">Quick answers</span>
            </div>

            <div className="faq-chat-thread">
              <article className="faq-message faq-message-agent">
                <span className="faq-message-label">RADAR</span>
                <p>Pick a question to learn how monitoring works.</p>
              </article>

              <article className="faq-message faq-message-user">
                <span className="faq-message-label">You</span>
                <p>{faqs[activeFaqIndex].question}</p>
              </article>

              <article className="faq-message faq-message-agent faq-message-answer">
                <span className="faq-message-label">RADAR</span>
                <p>
                  {typedFaqAnswer}
                  {typedFaqAnswer.length < faqs[activeFaqIndex].answer.length ? (
                    <span className="faq-typing-caret" aria-hidden="true"></span>
                  ) : null}
                </p>
              </article>
            </div>

            <div className="faq-prompt-bar" aria-label="Suggested prompts">
              {faqs.map((item, index) => (
                <button
                  key={item.question}
                  type="button"
                  className={`faq-prompt-pill ${index === activeFaqIndex ? 'is-active' : ''}`}
                  onClick={() => setActiveFaqIndex(index)}
                >
                  {item.question}
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="cta-banner">
          <div>
            <p className="section-kicker">Create your first monitor</p>
            <h2 className="workflow-headline cta-headline">
              What should RADAR watch for you?
            </h2>
          </div>
          {isLoggedIn ? (
            <div className="cta-loggedin">You are logged in and on the dashboard.</div>
          ) : (
            <button type="button" className="primary-button" onClick={handleLogin}>
              Get started
            </button>
          )}
        </section>
      </section>
    </main>
  )
}

export default App
