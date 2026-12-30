import Brand from '../Brand.jsx'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Radar,
  ArrowRight,
  ArrowLeft,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  Globe,
  Activity,
  Bell,
  MessageSquareText,
  ExternalLink,
  Play,
  Pause,
  Settings2,
  Trash2,
  X,
  ChevronDown,
  Clock,
  ScanLine,
  Send,
  Check,
  LoaderCircle,
  Eye,
  EyeOff,
} from 'lucide-react'
import { api, stream, supabase } from './api'
import Scope from './Scope'
import { ChangeReport, RawDiff } from './ChangeReport'
import './workspace.css'

const when = (value) =>
  value
    ? new Date(value).toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
    : '—'
const labels = {
  NO_CHANGE: 'No change',
  TRIGGER: 'Alert triggered',
  SUPPRESS_DUPLICATE: 'Duplicate',
  SUPPRESS_IRRELEVANT: 'Outside condition',
  SUPPRESS_NOISE: 'Cosmetic change',
  FETCH_FAILED: 'Fetch failed',
}
const nodes = {
  fetcher_node: 'Fetch page',
  diff_gate_node: 'Compare snapshots',
  classifier_node: 'Filter noise',
  semantic_verifier_node: 'Verify condition',
  notifier_node: 'Record alert',
}
const cadence = (n) =>
  n % 1440 === 0 ? n / 1440 + 'd' : n % 60 === 0 ? n / 60 + 'h' : n + 'm'
function ErrorNote({ message }) {
  return message ? (
    <p className="warning" role="alert">
      {message === 'Failed to fetch'
        ? 'Connection failed. Check that the API is running and try again.'
        : message}
    </p>
  ) : null
}
function Login() {
  const [signup, setSignup] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false),
    [show, setShow] = useState(false)
  const redirectTo = location.origin + '/dashboard'
  async function submit(event, oauth = false) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setMessage('')
    try {
      if (oauth) {
        const { error } = await supabase.auth.signInWithOAuth({
          provider: 'google',
          options: { redirectTo, queryParams: { prompt: 'select_account' } },
        })
        if (error) throw error
        return
      }
      const form = event.currentTarget
      const values = new FormData(form)
      const fields = {
        email: values.get('email').trim(),
        password: values.get('password'),
      }
      if (signup && fields.password !== values.get('confirm')) {
        setError(
          'Passwords do not match. Please enter the same password twice.',
        )
        form.elements.confirm.focus()
        return
      }
      const { data, error } = signup
        ? await supabase.auth.signUp({
            ...fields,
            options: { emailRedirectTo: redirectTo },
          })
        : await supabase.auth.signInWithPassword(fields)
      if (error) throw error
      if (!data.session) {
        form.reset()
        setShow(false)
        setSignup(false)
        setMessage(
          'Check your inbox for a confirmation link. Open it in this browser to finish signing up.',
        )
      }
    } catch (e) {
      setError(
        e.message === 'Failed to fetch' || e.name === 'AuthRetryableFetchError'
          ? 'Could not reach Supabase sign-in. Check your internet connection and try again.'
          : e.message,
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="gate">
      <section className="poster">
        <Brand />
        <Scope />
        <div>
          <small>WEB CHANGE DETECTION</small>
          <h1>
            Catch the changes
            <br />
            that <em>matter.</em>
          </h1>
        </div>
      </section>
      <section className="entry">
        <a href="/" className="back">
          <ArrowLeft /> Back home
        </a>
        <form key={signup ? 'signup' : 'login'} onSubmit={submit}>
          <span className="mark">
            <Radar />
          </span>
          <h2>{signup ? 'Create your account' : 'Welcome back'}</h2>
          <p>
            {signup
              ? 'Use an email you can access. We’ll send a confirmation link.'
              : 'Sign in to your RADAR workspace.'}
          </p>
          {!supabase ? (
            <ErrorNote message="Add the public Supabase settings to client/.env.local and restart Vite." />
          ) : (
            <>
              <button
                className="google"
                type="button"
                disabled={busy}
                onClick={(e) => submit(e, true)}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.76h3.57c2.09-1.92 3.27-4.75 3.27-8.09Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.76c-.99.66-2.25 1.05-3.71 1.05-2.86 0-5.29-1.93-6.16-4.53H2.15v2.84A11 11 0 0 0 12 23Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.1a6.6 6.6 0 0 1 0-4.2V7.06H2.15a11 11 0 0 0 0 9.88Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.37c1.62 0 3.06.56 4.2 1.64l3.15-3.15A10.55 10.55 0 0 0 12 1a11 11 0 0 0-9.85 6.06L5.84 9.9C6.71 7.3 9.14 5.37 12 5.37Z"
                  />
                </svg>
                Continue with Google
              </button>
              <div className="or">or use email</div>
              <label>
                Email address
                <input
                  name="email"
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  required
                />
              </label>
              <label>
                {signup ? 'Create a RADAR password' : 'Password'}
                <span className="password">
                  <input
                    name="password"
                    type={show ? 'text' : 'password'}
                    minLength={signup ? 8 : undefined}
                    placeholder={
                      signup ? 'At least 8 characters' : 'Enter your password'
                    }
                    autoComplete={signup ? 'new-password' : 'current-password'}
                    required
                  />
                  <button
                    type="button"
                    aria-label={show ? 'Hide password' : 'Show password'}
                    onClick={() => setShow(!show)}
                  >
                    {show ? <EyeOff /> : <Eye />}
                  </button>
                </span>
              </label>
              {signup && (
                <>
                  <p className="hint">
                    Choose a new password just for RADAR. Never enter your email
                    account password here.
                  </p>
                  <label>
                    Confirm password
                    <input
                      name="confirm"
                      type={show ? 'text' : 'password'}
                      placeholder="Repeat your RADAR password"
                      minLength={8}
                      autoComplete="new-password"
                      required
                    />
                  </label>
                </>
              )}
              <ErrorNote message={error} />
              {message && <p role="status">{message}</p>}
              <button className="primary" disabled={busy}>
                {busy ? 'Please wait…' : signup ? 'Create account' : 'Sign in'}
                <ArrowRight />
              </button>
              <p className="switch">
                {signup ? 'Already have an account?' : 'New to RADAR?'}{' '}
                <button
                  type="button"
                  className="link"
                  onClick={() => {
                    setShow(false)
                    setSignup(!signup)
                    setError('')
                    setMessage('')
                  }}
                >
                  {signup ? 'Sign in' : 'Create account'}
                </button>
              </p>
            </>
          )}
        </form>
      </section>
    </div>
  )
}

function AIFields({ item, fallback = false }) {
  const prefix = fallback ? 'fallback_' : ''
  const saved = item?.[prefix + 'provider']
  const [provider, setProvider] = useState(
    saved || (fallback ? 'groq' : 'gemini'),
  )
  const keepKey = provider === saved
  return (
    <fieldset className="monitorAI">
      <legend>{fallback ? 'Fallback model' : 'Primary model'}</legend>
      <div className="pair">
        <label>
          Provider
          <select
            name={prefix + 'provider'}
            value={provider}
            onChange={(e) => setProvider(e.target.value)}
          >
            <option value="gemini">Google Gemini</option>
            <option value="groq">Groq</option>
          </select>
        </label>
        <label>
          Model ID
          <input
            key={provider}
            required
            name={prefix + 'model_name'}
            maxLength={120}
            spellCheck={false}
            autoComplete="off"
            defaultValue={keepKey ? item[prefix + 'model_name'] : ''}
            placeholder="Enter model ID"
          />
        </label>
      </div>
      <label>
        {keepKey ? 'Replace API key (optional)' : 'API key'}
        <input
          key={provider}
          type="password"
          required={!keepKey}
          name={prefix + 'api_key'}
          minLength={10}
          maxLength={512}
          autoComplete="new-password"
          spellCheck={false}
          placeholder={
            keepKey ? 'Leave blank to keep the saved key' : 'Paste your API key'
          }
        />
      </label>
    </fieldset>
  )
}

function Editor({ item, close, onSave }) {
  const dialog = useRef(null)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [replace, setReplace] = useState(
      !item || !Object.keys(item.notify_channels).length,
    )
  useEffect(() => {
    const el = dialog.current
    el.showModal()
    return () => el.close()
  }, [])
  async function save(e) {
    e.preventDefault()
    const { email, discord, webhook, secret, ...data } = Object.fromEntries(
      new FormData(e.currentTarget),
    )
    data.interval_mins = Number(data.interval_mins)
    for (const field of ['api_key', 'fallback_api_key']) {
      data[field] = data[field].trim()
      if (!data[field]) delete data[field]
    }
    if (replace) {
      if (Boolean(webhook) !== Boolean(secret)) {
        setError('Enter both the webhook URL and its signing secret.')
        return
      }
      data.notify_channels = {
        email: email || undefined,
        discord_webhook: discord || undefined,
        webhook: webhook ? { url: webhook, secret } : undefined,
      }
    }
    setBusy(true)
    try {
      onSave(
        await api(item ? '/' + item.id : '', item ? 'PATCH' : 'POST', data),
      )
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }
  return (
    <dialog
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
      aria-label="Monitor settings"
    >
      <form onSubmit={save}>
        <div className="row">
          <h2>{item ? 'Edit monitor' : 'New monitor'}</h2>
          <button
            type="button"
            aria-label="Close"
            disabled={busy}
            onClick={close}
          >
            <X />
          </button>
        </div>
        <label>
          Name
          <input
            required
            name="name"
            maxLength={200}
            defaultValue={item?.name}
            placeholder="Engineering internships"
          />
        </label>
        <label>
          Page URL
          <input
            type="url"
            name="url"
            required
            disabled={!!item}
            defaultValue={item?.url}
            placeholder="https://example.com/careers"
          />
        </label>
        <label>
          Alert me when
          <textarea
            name="watch_condition"
            required
            maxLength={4000}
            defaultValue={item?.watch_condition}
            placeholder="A new software engineering internship opens in India."
          />
        </label>
        <div className="pair">
          <label>
            Interval (minutes)
            <input
              name="interval_mins"
              type="number"
              required
              min="15"
              max="525600"
              defaultValue={item?.interval_mins ?? 60}
            />
          </label>
          <label>
            Page type
            <select name="fetch_mode" defaultValue={item?.fetch_mode ?? 'http'}>
              <option value="http">Standard HTML</option>
              <option value="js_render">JavaScript via Jina</option>
            </select>
          </label>
        </div>
        <AIFields item={item} />
        <AIFields item={item} fallback />
        <p className="modelInfo">
          Keys are encrypted in Supabase Vault. If the primary request fails,
          RADAR retries with your fallback. Both use your own quota.
        </p>
        <details>
          <summary>
            Notifications <ChevronDown />
          </summary>
          <p>Alerts are always saved in RADAR.</p>
          {item && Object.keys(item.notify_channels).length > 0 && (
            <label className="replace">
              <input
                type="checkbox"
                checked={replace}
                onChange={() => setReplace(!replace)}
              />
              Replace all saved channels (
              {Object.keys(item.notify_channels).join(', ')})
            </label>
          )}
          {replace && (
            <>
              <label>
                Email
                <input type="email" name="email" />
              </label>
              <label>
                Discord webhook
                <input type="url" name="discord" pattern="https://.*" />
              </label>
              <label>
                Custom webhook
                <input type="url" name="webhook" pattern="https://.*" />
              </label>
              <label>
                Signing secret
                <input
                  type="password"
                  name="secret"
                  minLength={16}
                  autoComplete="new-password"
                />
              </label>
            </>
          )}
        </details>
        <ErrorNote message={error} />
        <button className="primary" disabled={busy}>
          {busy ? 'Saving…' : item ? 'Save changes' : 'Create monitor'}
        </button>
      </form>
    </dialog>
  )
}

function duration(ms) {
  if (ms == null) return 'In progress'
  return ms < 1000 ? ms + ' ms' : (ms / 1000).toFixed(1) + ' s'
}

function Trace({ events }) {
  return (
    <div className="trace">
      {events
        .filter((e) => e.type === 'step_start')
        .map((step) => {
          const done = events.find(
            (e) => e.node === step.node && e.type === 'step_end',
          )
          const info = done?.trace?.[0]
          return (
            <div key={step.node}>
              {info?.status === 'error' ? (
                <X className="traceError" aria-label="Failed" />
              ) : done ? (
                <Check />
              ) : (
                <LoaderCircle className="spin" />
              )}
              {nodes[step.node] || step.node}
              <span>
                {info && duration(info.latency_ms)}{' '}
                {info?.tokens
                  ? ' · ' + info.tokens.toLocaleString() + ' tokens'
                  : ''}
              </span>
            </div>
          )
        })}
    </div>
  )
}
function History({ item, type, version }) {
  const [rows, setRows] = useState([]),
    [cursor, setCursor] = useState(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState('')
  const load = useCallback(
    async (next, signal) => {
      try {
        const page = await api(
          '/' +
            item.id +
            '/' +
            type +
            (next ? '?cursor=' + encodeURIComponent(next) : ''),
          'GET',
          null,
          signal,
        )
        if (!signal?.aborted) {
          setError('')
          setRows((old) => (next ? [...old, ...page.items] : page.items))
          setCursor(page.next_cursor)
        }
      } catch (e) {
        if (!signal?.aborted) setError(e.message)
      } finally {
        if (!signal?.aborted) setLoading(false)
      }
    },
    [item.id, type],
  )
  useEffect(() => {
    const c = new AbortController()
    const timer = window.setTimeout(() => load(null, c.signal), 0)
    return () => {
      window.clearTimeout(timer)
      c.abort()
    }
  }, [load, version])
  return (
    <div className="history">
      <ErrorNote message={error} />
      {rows.map((r) =>
        type === 'alerts' ? (
          <article key={r.id}>
            <small>{when(r.created_at)}</small>
            <ChangeReport record={r} />
          </article>
        ) : (
          <details key={r.id}>
            <summary>
              <span className={'decision ' + r.decision}>
                {r.status === 'failed'
                  ? 'Failed'
                  : labels[r.decision] || r.status}
              </span>
              <span>{when(r.created_at)}</span>
              <ChevronDown />
            </summary>
            {r.summary ? (
              <ChangeReport record={r} />
            ) : (
              <p>{r.decision_reason}</p>
            )}
            <details className="reportDetails">
              <summary>
                {r.trigger_type === 'cron' ? 'Scheduled' : 'Manual'} check ·{' '}
                {duration(r.latency_ms)} ·{' '}
                {(r.tokens_used ?? 0).toLocaleString()} tokens
                <ChevronDown />
              </summary>
              {r.summary && <p>{r.decision_reason}</p>}
              <Trace events={r.trace_json} />
            </details>
            <RawDiff text={r.diff_text} />
          </details>
        ),
      )}
      {loading ? (
        <p>Loading…</p>
      ) : !rows.length && !error ? (
        <p className="placeholder">
          {type === 'alerts'
            ? 'Matching changes will appear here.'
            : 'Run your first check to capture the baseline.'}
        </p>
      ) : cursor ? (
        <button
          onClick={() => {
            setLoading(true)
            load(cursor)
          }}
        >
          Load more
        </button>
      ) : null}
    </div>
  )
}
function Ask({ item }) {
  const [answer, setAnswer] = useState(null),
    [pending, setPending] = useState(false),
    [error, setError] = useState('')
  async function ask(e) {
    e.preventDefault()
    const question = e.currentTarget.question.value.trim()
    if (!question) return
    setPending(true)
    setAnswer(null)
    setError('')
    try {
      setAnswer(await api('/' + item.id + '/ask', 'POST', { question }))
    } catch (e) {
      setError(e.message)
    } finally {
      setPending(false)
    }
  }
  return (
    <form onSubmit={ask}>
      <label>
        Ask about the latest snapshot
        <textarea
          name="question"
          required
          maxLength={1500}
          placeholder="What positions are open in Bengaluru?"
        />
      </label>
      <button disabled={pending} className="primary">
        {pending ? 'Searching…' : 'Ask question'} <Send />
      </button>
      <ErrorNote message={error} />
      {answer && (
        <article>
          <h3>{answer.answer}</h3>
          <small>
            {when(answer.captured_at)} · {answer.tokens_used} tokens
          </small>
          {answer.sources.map((s) => (
            <blockquote key={s.ordinal}>{s.excerpt}</blockquote>
          ))}
        </article>
      )}
    </form>
  )
}
function Monitor({ item, update, edit, remove, version }) {
  const [tab, setTab] = useState('runs'),
    [events, setEvents] = useState([]),
    [error, setError] = useState(''),
    [pending, setPending] = useState(false),
    [run, setRun] = useState(item.active_run),
    [interrupted, setInterrupted] = useState(null)
  const id = item.id
  useEffect(() => {
    if (!run) return
    const c = new AbortController()
    stream(id, run, c.signal, (event) => {
      setEvents((prev) => [...prev, event])
      if (event.type === 'decision_ready') {
        setRun(null)
        update()
      }
    }).catch((e) => {
      if (!c.signal.aborted) {
        setError(e.message)
        setInterrupted(run)
        setRun(null)
      }
    })
    return () => c.abort()
  }, [id, run, update])
  async function action(kind) {
    setPending(true)
    setError('')
    try {
      const path = '/' + id
      if (kind === 'render') {
        await api(path, 'PATCH', { fetch_mode: 'js_render' })
        await update()
      }
      if (kind === 'run' || kind === 'render') {
        const key =
          interrupted ||
          item.active_run ||
          (await api(path + '/run', 'POST')).run_id
        setInterrupted(null)
        setEvents([])
        setRun(key)
        setTab('runs')
      } else if (kind === 'delete') {
        if (
          confirm(
            'Delete ' +
              item.name +
              ' and both saved API keys, snapshots, checks and alerts?',
          )
        ) {
          await api(path, 'DELETE')
          remove()
        }
      } else {
        await api(path, 'PATCH', {
          status: item.status === 'active' ? 'paused' : 'active',
        })
        update()
      }
    } catch (e) {
      setError(e.message)
    } finally {
      setPending(false)
    }
  }
  const last = events.at(-1),
    active = item.status === 'active'
  return (
    <section className="panel detail">
      <div className="row">
        <span className={active ? 'live' : 'paused'}>
          {active ? 'Active' : 'Paused'}
        </span>
        <div className="actions">
          <button disabled={pending} onClick={() => action('toggle')}>
            {active ? <Pause /> : <Play />}
            {active ? 'Pause' : 'Resume'}
          </button>
          <button
            aria-label="Edit monitor"
            disabled={!!run || pending}
            onClick={edit}
          >
            <Settings2 /> Edit
          </button>
          <button
            aria-label="Delete monitor"
            disabled={!!run || pending}
            onClick={() => action('delete')}
          >
            <Trash2 /> Delete
          </button>
        </div>
      </div>
      <h2>{item.name}</h2>
      <a
        className="url"
        title={item.url}
        href={item.url}
        target="_blank"
        rel="noreferrer"
      >
        <span>{item.url}</span> <ExternalLink />
      </a>
      {item.fetch_mode === 'http' &&
        /^https?:\/\/atoz\.amazon\/[^?]*jobs\/search/i.test(item.url) && (
          <div className="renderNotice">
            <p>
              Amazon loads jobs with JavaScript. Enable rendering to send this
              search URL to Jina Reader for each check.
            </p>
            <button
              disabled={pending || !!run || !!interrupted || !!item.active_run}
              onClick={() => action('render')}
            >
              Enable rendering &amp; run
            </button>
          </div>
        )}
      <div className="rule">
        <small>WATCH CONDITION</small>
        <p>{item.watch_condition}</p>
        <div className="modelInfo">
          {item.provider
            ? (item.provider === 'groq' ? 'Groq' : 'Gemini') +
              ' · ' +
              item.model_name +
              ' → ' +
              (item.fallback_provider === 'groq' ? 'Groq' : 'Gemini') +
              ' · ' +
              item.fallback_model_name
            : 'Edit this monitor to add your API keys and models.'}
        </div>
      </div>
      <div className="row timing">
        <span>
          <Clock />
          Every {cadence(item.interval_mins)}
          {active ? ' · Next due ' + when(item.next_run_at) : ''}
        </span>
        <button
          className="primary"
          disabled={!!run || pending}
          onClick={() => action('run')}
        >
          <Play />
          {run
            ? 'Checking…'
            : interrupted || item.active_run
              ? 'Reconnect'
              : 'Run check'}
        </button>
      </div>
      <ErrorNote message={error} />
      {events.length > 0 && (
        <div className="result" aria-live="polite">
          <Trace events={events} />
          {last.type === 'decision_ready' && (
            <p>
              {last.status === 'failed' ? 'Failed' : labels[last.decision]} ·{' '}
              {last.tokens_used} tokens — {last.reason}
            </p>
          )}
        </div>
      )}
      <nav>
        {[
          ['runs', Activity, 'Checks'],
          ['alerts', Bell, 'Alerts'],
          ['ask', MessageSquareText, 'Ask page'],
        ].map(([key, Icon, title]) => (
          <button
            key={key}
            aria-pressed={tab === key}
            onClick={() => setTab(key)}
          >
            <Icon />
            {title}
          </button>
        ))}
      </nav>
      {tab === 'ask' ? (
        <Ask item={item} />
      ) : (
        <History key={tab} type={tab} item={item} version={version} />
      )}
    </section>
  )
}
function Dashboard({ session }) {
  const [items, setItems] = useState(null),
    [selected, setSelected] = useState(''),
    [query, setQuery] = useState(''),
    [editor, setEditor] = useState(null),
    [error, setError] = useState(''),
    [version, setVersion] = useState(0)
  const request = useRef(0)
  const refresh = useCallback(async () => {
    const seq = ++request.current
    try {
      const rows = await api()
      if (seq === request.current) {
        setItems(rows)
        setError('')
        setVersion((v) => v + 1)
      }
    } catch (e) {
      if (seq === request.current) setError(e.message)
    }
  }, [])
  useEffect(() => {
    const timer = window.setTimeout(refresh, 0)
    window.addEventListener('focus', refresh)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [refresh])
  const visible = (items || []).filter((m) =>
    (m.name + ' ' + m.url).toLowerCase().includes(query.toLowerCase()),
  )
  const item = visible.find((m) => m.id === selected) || visible[0]
  const create = () => setEditor({})
  const total = (k) =>
    items.reduce((a, m) => a + Number(m[k] || 0), 0).toLocaleString()
  return (
    <>
      <header>
        <div className="wrap row">
          <Brand />
          <div className="actions">
            <span className="identity">{session.user.email}</span>
            <button
              onClick={async () => {
                const { error } = await supabase.auth.signOut({
                  scope: 'local',
                })
                if (error) setError(error.message)
              }}
            >
              <LogOut />
              Sign out
            </button>
          </div>
        </div>
      </header>
      <main className="wrap">
        <div className="row intro">
          <div>
            <small>WORKSPACE</small>
            <h1>Monitors</h1>
          </div>
          <div className="actions">
            <button aria-label="Refresh" onClick={refresh}>
              <RefreshCw />
            </button>
            <button className="primary" onClick={create}>
              <Plus />
              New monitor
            </button>
          </div>
        </div>
        <ErrorNote message={error} />
        {!items ? (
          !error && <p>Loading monitors…</p>
        ) : (
          <>
            <div className="stats">
              {[
                [
                  Radar,
                  'Active monitors',
                  items.filter((m) => m.status === 'active').length,
                ],
                [Activity, 'Total checks', total('checks')],
                [ScanLine, 'Checks without AI', total('skipped')],
                [MessageSquareText, 'Generation tokens', total('tokens_used')],
              ].map(([Icon, label, value]) => (
                <div key={label}>
                  <Icon />
                  <div>
                    <p>{label}</p>
                    <strong>{value}</strong>
                  </div>
                </div>
              ))}
            </div>
            {!items.length ? (
              <section className="panel empty">
                <Scope />
                <div>
                  <small>GET STARTED</small>
                  <h2>What should RADAR watch?</h2>
                  <p>
                    Choose a page and describe the change you care about. Your
                    first check saves a baseline for future comparisons.
                  </p>
                  <button className="primary" onClick={create}>
                    <Plus />
                    Create your first monitor
                  </button>
                </div>
              </section>
            ) : (
              <div className="columns">
                <aside className="panel">
                  <label className="search">
                    <Search />
                    <input
                      type="search"
                      aria-label="Search monitors"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Search monitors"
                    />
                  </label>
                  {visible.map((m) => (
                    <button
                      key={m.id}
                      aria-pressed={m.id === item?.id}
                      onClick={() => setSelected(m.id)}
                    >
                      <Globe />
                      <span>
                        <strong>{m.name}</strong>
                        <small>
                          {labels[m.latest_decision] || 'Awaiting check'} ·{' '}
                          {cadence(m.interval_mins)}
                        </small>
                      </span>
                      <i
                        className={m.status === 'active' ? 'active' : ''}
                        aria-label={m.status}
                      />
                    </button>
                  ))}
                  {!visible.length && <p>No matching monitors.</p>}
                </aside>
                {item && (
                  <Monitor
                    key={item.id}
                    item={item}
                    version={version}
                    update={refresh}
                    edit={() => setEditor({ item })}
                    remove={() => {
                      setSelected('')
                      refresh()
                    }}
                  />
                )}
              </div>
            )}
          </>
        )}
      </main>
      {editor && (
        <Editor
          item={editor.item}
          close={() => setEditor(null)}
          onSave={(m) => {
            setEditor(null)
            setSelected(m.id)
            setQuery('')
            refresh()
          }}
        />
      )}
    </>
  )
}
export default function Workspace() {
  const [session, setSession] = useState(supabase ? undefined : null)
  useEffect(() => {
    document.title = 'RADAR · Workspace'
    if (!supabase) return
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_, value) => {
      setSession(value)
      if (value) history.replaceState({}, '', '/dashboard')
    })
    return () => subscription.unsubscribe()
  }, [])
  return (
    <div className="rd">
      {session === undefined ? (
        <div className="loading">
          <LoaderCircle className="spin" />
          Connecting…
        </div>
      ) : session ? (
        <Dashboard key={session.user.id} session={session} />
      ) : (
        <Login />
      )}
    </div>
  )
}
