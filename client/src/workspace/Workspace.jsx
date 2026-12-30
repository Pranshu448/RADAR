import Brand from '../Brand.jsx'
import { flushSync } from 'react-dom'
import { useId, useCallback, useEffect, useRef, useState } from 'react'
import {
  Globe,
  Tag,
  KeyRound,
  Mail,
  Webhook,
  LockKeyhole,
  Radar,
  ArrowRight,
  ArrowLeft,
  LogOut,
  Plus,
  Search,
  Copy,
  PanelLeft,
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
  Cpu,
  Send,
  Check,
  LoaderCircle,
  Eye,
  EyeOff,
} from 'lucide-react'
import { api, stream, supabase } from './api'
import Scope from './Scope'
import { SyncButton } from './Sync'
import { ChangeReport, RawDiff } from './ChangeReport'
import {
  useIsPresent,
  useReducedMotion,
  AnimatePresence,
  motion,
  MotionConfig,
} from 'framer-motion'
import { Fold, Grid, RunButton } from './Motion'
import '@fontsource-variable/jetbrains-mono'
import './workspace.css'
import './dashboard.css'
import './monitorEditor.css'

const glide = { type: 'spring', stiffness: 500, damping: 35 }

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
  const reduced = useReducedMotion()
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
            <em>that matter.</em>
          </h1>
        </div>
      </section>
      <section className="entry">
        <a href="/" className="back nav-pill">
          <ArrowLeft size={13} aria-hidden="true" /> Back home
        </a>
        <motion.form
          key={signup ? 'signup' : 'login'}
          onSubmit={submit}
          initial={reduced ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: [0.2, 0.8, 0.2, 1] }}
        >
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
        </motion.form>
      </section>
    </div>
  )
}

const panelSpring = { type: 'spring', stiffness: 420, damping: 32 }

function Segment({ id, label, choices, value, onChange, ready }) {
  return (
    <div className="segments grid grid-cols-2" role="group" aria-label={label}>
      {choices.map(([key, text], index) => (
        <button
          key={key}
          type="button"
          aria-pressed={value === key}
          aria-description={
            ready && (ready[index] ? 'Configured' : 'Incomplete')
          }
          onClick={() => onChange(key)}
        >
          {value === key && (
            <motion.span
              layoutId={id}
              className="segmentPill"
              transition={panelSpring}
            />
          )}
          <span className="relative flex items-center gap-2">
            {text}
            {ready && (
              <i
                className={ready[index] ? 'configured' : ''}
                aria-hidden="true"
              />
            )}
          </span>
        </button>
      ))}
    </div>
  )
}

function Field({ label, icon: Icon, secret = false, ...props }) {
  const [visible, setVisible] = useState(false)
  const id = useId()
  return (
    <div className="min-w-0">
      <label htmlFor={id}>{label}</label>
      <div className={'control ' + (Icon ? 'withIcon' : '')}>
        {Icon && <Icon aria-hidden="true" />}
        <input
          id={id}
          {...props}
          type={secret ? (visible ? 'text' : 'password') : props.type}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
        />
        {secret && (
          <button
            type="button"
            className="reveal"
            aria-label={(visible ? 'Hide ' : 'Show ') + label.toLowerCase()}
            onClick={() => setVisible(!visible)}
          >
            <AnimatePresence initial={false} mode="wait">
              <motion.span
                className="flex"
                key={String(visible)}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.08 }}
              >
                {visible ? <EyeOff /> : <Eye />}
              </motion.span>
            </AnimatePresence>
          </button>
        )}
      </div>
    </div>
  )
}

function TargetFields({ item }) {
  const [interval, setIntervalValue] = useState(
    String(item?.interval_mins ?? 60),
  )
  const [mode, setMode] = useState(item?.fetch_mode ?? 'http')
  const [length, setLength] = useState(item?.watch_condition?.length ?? 0)
  return (
    <section className="editorGroup grid gap-3">
      <div className="targetPair grid gap-3">
        <Field
          icon={Tag}
          label="Name"
          required
          name="name"
          maxLength={200}
          defaultValue={item?.name}
          placeholder="Engineering jobs"
        />
        <Field
          icon={Globe}
          label="Page URL"
          type="url"
          name="url"
          required
          disabled={!!item}
          defaultValue={item?.url}
          placeholder="https://example.com/careers"
        />
      </div>
      <label>
        Alert me when
        <span className="prompt block">
          <textarea
            name="watch_condition"
            required
            maxLength={4000}
            defaultValue={item?.watch_condition}
            onChange={(e) => setLength(e.target.value.length)}
            placeholder="A new engineering internship opens in Bengaluru. Include the role and application deadline."
          />
          <span className="flex items-center justify-between gap-2">
            <span>Describe the change that should trigger an alert.</span>
            <span>{length}/4000</span>
          </span>
        </span>
      </label>
      <div className="schedulePair grid gap-3">
        <div>
          <label htmlFor="monitorInterval">Interval (minutes)</label>
          <div className="presets flex items-center gap-1">
            <input
              id="monitorInterval"
              name="interval_mins"
              type="number"
              required
              min="15"
              max="525600"
              value={interval}
              onChange={(e) => setIntervalValue(e.target.value)}
            />
            {[15, 30, 60].map((n) => (
              <button
                type="button"
                key={n}
                aria-pressed={interval === String(n)}
                onClick={() => setIntervalValue(String(n))}
              >
                {n}m
              </button>
            ))}
          </div>
        </div>
        <div>
          <span className="fieldLabel">Page type</span>
          <input type="hidden" name="fetch_mode" value={mode} />
          <Segment
            id="pageType"
            label="Page type"
            choices={[
              ['http', 'Standard HTML'],
              ['js_render', 'JS rendered'],
            ]}
            value={mode}
            onChange={setMode}
          />
        </div>
      </div>
      {mode === 'js_render' && (
        <p className="helper">
          RADAR sends this URL to Jina Reader to load JavaScript content.
        </p>
      )}
    </section>
  )
}

function AIFields({ item, fallback = false, active, mark }) {
  const prefix = fallback ? 'fallback_' : ''
  const saved = item?.[prefix + 'provider']
  const [provider, setProvider] = useState(
    saved || (fallback ? 'groq' : 'gemini'),
  )
  const keepKey = provider === saved
  return (
    <fieldset
      className="modelFields"
      hidden={!active}
      data-model={fallback ? 'fallback' : 'primary'}
      onInput={(e) => {
        const controls = e.currentTarget.elements
        const key = controls.namedItem(prefix + 'api_key')
        const model = controls.namedItem(prefix + 'model_name')
        mark(
          Boolean(
            model.value.trim() &&
            (key.value.trim().length >= 10 || (keepKey && !key.value)),
          ),
        )
      }}
    >
      <legend className="sr-only">
        {fallback ? 'Fallback model' : 'Primary model'}
      </legend>
      <div className="modelPair grid gap-3">
        <label>
          Provider
          <span className="provider block relative">
            <select
              name={prefix + 'provider'}
              value={provider}
              onChange={(e) => {
                setProvider(e.target.value)
                mark(
                  e.target.value === saved && !!item?.[prefix + 'model_name'],
                )
              }}
            >
              <option value="gemini">Google Gemini</option>
              <option value="groq">Groq</option>
            </select>
            <ChevronDown />
          </span>
        </label>
        <Field
          key={'model' + provider}
          label="Model ID"
          required
          name={prefix + 'model_name'}
          maxLength={120}
          defaultValue={keepKey ? item[prefix + 'model_name'] : ''}
          placeholder="Enter model ID"
        />
      </div>
      <Field
        key={'key' + provider}
        label={keepKey ? 'Replace API key (optional)' : 'API key'}
        icon={KeyRound}
        secret
        required={!keepKey}
        name={prefix + 'api_key'}
        minLength={10}
        maxLength={512}
        placeholder={
          keepKey ? 'Leave blank to keep the saved key' : 'Paste your API key'
        }
      />
    </fieldset>
  )
}

function Notifications({ item, replace, setReplace, open, setOpen }) {
  const saved = Object.keys(item?.notify_channels || {})
  const [count, setCount] = useState(0)
  const total = replace ? count : saved.length
  const channels = useRef(null)
  const reduced = useReducedMotion()
  return (
    <section className="editorGroup channels">
      <button
        type="button"
        className="channelToggle"
        aria-expanded={open}
        aria-controls="channels"
        onClick={() => setOpen(!open)}
      >
        <Bell />
        Notifications<span>{total ? total + ' configured' : 'Optional'}</span>
        <ChevronDown className="arrow ml-auto" />
      </button>
      <motion.div
        id="channels"
        ref={channels}
        onAnimationComplete={() => {
          if (!open || !channels.current) return
          const panel = channels.current
          const target = panel.querySelector(':focus') || panel.parentElement
          target.scrollIntoView({
            block: 'nearest',
            behavior: reduced ? 'instant' : 'smooth',
          })
        }}
        className="overflow-hidden"
        inert={!open}
        initial={false}
        animate={{ height: open ? 'auto' : 0, opacity: open ? 1 : 0 }}
        transition={{ duration: reduced ? 0 : 0.22, ease: [0.2, 0.8, 0.2, 1] }}
      >
        <div
          className="grid gap-3 pt-3"
          onInput={(e) => {
            const { email, discord, webhook, secret } = e.target.form.elements
            setCount(
              [
                email,
                discord,
                secret?.value && secret.validity.valid && webhook,
              ].filter((input) => input?.value && input.validity.valid).length,
            )
          }}
        >
          <p className="helper">Alerts are always saved in RADAR.</p>
          {saved.length > 0 && (
            <label className="replace">
              <input
                type="checkbox"
                checked={replace}
                onChange={() => {
                  setCount(0)
                  setReplace(!replace)
                }}
              />{' '}
              Replace all saved channels (
              {saved
                .map(
                  (k) =>
                    ({
                      email: 'Email',
                      discord_webhook: 'Discord',
                      webhook: 'Custom webhook',
                    })[k] || k,
                )
                .join(', ')}
              )
            </label>
          )}
          {replace && (
            <>
              <Field
                icon={Mail}
                label="Email"
                type="email"
                name="email"
                placeholder="you@example.com"
              />
              <Field
                icon={MessageSquareText}
                label="Discord webhook"
                type="url"
                name="discord"
                pattern="https://.*"
                placeholder="https://discord.com/api/webhooks/…"
              />
              <Field
                icon={Webhook}
                label="Custom webhook"
                type="url"
                name="webhook"
                pattern="https://.*"
                placeholder="https://example.com/radar-alerts"
              />
              <Field
                icon={KeyRound}
                label="Signing secret"
                secret
                name="secret"
                minLength={16}
                placeholder="At least 16 characters"
              />
              <p className="helper">
                Use the signing secret to verify alerts at your custom webhook.
              </p>
            </>
          )}
        </div>
      </motion.div>
    </section>
  )
}

function Editor({ item, close, onSave }) {
  const dialog = useRef(null)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [replace, setReplace] = useState(
      !item || !Object.keys(item.notify_channels).length,
    )
  const [tab, setTab] = useState('primary')
  const [ready, setReady] = useState(() =>
    ['', 'fallback_'].map((prefix) =>
      Boolean(item?.[prefix + 'provider'] && item?.[prefix + 'model_name']),
    ),
  )
  const [open, setOpen] = useState(false)
  const present = useIsPresent()
  const reduced = useReducedMotion()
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
        setOpen(true)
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
  function mark(index, value) {
    setReady((prev) => prev.map((v, i) => (i === index ? value : v)))
  }
  // Reveal the first invalid control before the browser focuses it.
  function revealInvalid(e) {
    const field = e.target
    if (
      e.currentTarget.querySelector(
        'input:invalid, textarea:invalid, select:invalid',
      ) !== field
    ) {
      e.preventDefault()
      return
    }
    const model = field.closest('[data-model]')?.dataset.model
    if (model && model !== tab) flushSync(() => setTab(model))
    if (field.closest('#channels') && !open) flushSync(() => setOpen(true))
  }
  return (
    <motion.dialog
      ref={dialog}
      className="monitorEditor"
      data-closing={!present}
      aria-labelledby="monitorTitle"
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
      initial={reduced ? false : { opacity: 0, scale: 0.97, y: 12 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{
        opacity: 0,
        scale: reduced ? 1 : 0.98,
        y: reduced ? 0 : 8,
        transition: { duration: reduced ? 0 : 0.15 },
      }}
      transition={{ ...panelSpring, opacity: { duration: 0.15 } }}
    >
      <form
        className="flex min-h-0 flex-col"
        onSubmit={save}
        autoComplete="off"
        onInvalidCapture={revealInvalid}
      >
        <div className="editorHead flex shrink-0 items-start justify-between gap-3">
          <div>
            <h2 id="monitorTitle">{item ? 'Edit monitor' : 'New monitor'}</h2>
            <p>
              {item
                ? 'Update how RADAR checks this page and sends alerts.'
                : 'Choose a page and tell RADAR which changes matter.'}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close"
            disabled={busy}
            onClick={close}
          >
            <kbd>Esc</kbd>
            <X />
          </button>
        </div>
        <div className="editorBody min-h-0 overflow-y-auto">
          <TargetFields item={item} />
          <section className="editorGroup grid gap-3">
            <Segment
              id="models"
              label="AI models"
              choices={[
                ['primary', 'Primary model'],
                ['fallback', 'Fallback model'],
              ]}
              value={tab}
              onChange={setTab}
              ready={ready}
            />
            <AIFields
              item={item}
              active={tab === 'primary'}
              mark={(v) => mark(0, v)}
            />
            <AIFields
              item={item}
              fallback
              active={tab === 'fallback'}
              mark={(v) => mark(1, v)}
            />
            <p className="helper flex items-start gap-2">
              <LockKeyhole />
              Supabase Vault encrypts both keys. If the primary request fails,
              RADAR tries the fallback. Both use your quota.
            </p>
          </section>
          <Notifications
            item={item}
            open={open}
            setOpen={setOpen}
            replace={replace}
            setReplace={setReplace}
          />
        </div>
        <footer className="shrink-0">
          <ErrorNote message={error} />
          <div className="flex items-center justify-end gap-2">
            <button type="button" disabled={busy} onClick={close}>
              Cancel
            </button>
            <motion.button
              layout={!reduced}
              type="submit"
              className="primary"
              disabled={busy}
            >
              {busy && <LoaderCircle className="spin" />}
              {busy
                ? item
                  ? 'Saving…'
                  : 'Creating…'
                : item
                  ? 'Save changes'
                  : 'Create monitor'}
            </motion.button>
          </div>
        </footer>
      </form>
    </motion.dialog>
  )
}

function duration(ms) {
  if (ms == null) return 'In progress'
  return ms < 1000 ? ms + ' ms' : (ms / 1000).toFixed(1) + 's'
}

function Trace({ events, failed = false }) {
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
              {info?.status === 'error' || (failed && !done) ? (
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
// Keep large lists responsive even when an entire page of history arrives.
function useReveal() {
  const reduced = useReducedMotion()
  return (index) =>
    reduced
      ? {
          initial: { opacity: 0 },
          animate: { opacity: 1 },
          transition: { duration: 0.15 },
        }
      : {
          initial: { opacity: 0, y: 6, filter: 'blur(4px)' },
          animate: { opacity: 1, y: 0, filter: 'blur(0px)' },
          transition: {
            duration: 0.24,
            delay: Math.min(index, 10) * 0.035,
            ease: [0.2, 0.8, 0.2, 1],
          },
        }
}

function TimelineEntry({ record: r, alert, index }) {
  const reveal = useReveal()
  const failed = r.status === 'failed' || r.decision === 'FETCH_FAILED'
  const hit = alert || r.decision === 'TRIGGER'
  const status = failed
    ? 'Failed'
    : hit
      ? 'Alert triggered'
      : labels[r.decision] || r.status
  return (
    <motion.article
      {...reveal(index)}
      className={'event ' + (failed ? 'bad' : hit ? 'hit' : '')}
    >
      <Fold
        initial={index === 0 || alert}
        className="eventHead"
        label={
          <>
            <span className="eventTitle">{status}</span>
            {r.confidence != null && (
              <span className="confidence mono">
                {Math.round(r.confidence * 100)}% confidence
              </span>
            )}
            <span className="eventMetrics mono">
              <time
                dateTime={r.created_at}
                title={new Date(r.created_at).toLocaleString()}
              >
                {when(r.created_at)}
              </time>
              {!alert && (
                <>
                  <span>{duration(r.latency_ms)}</span>
                  <span>{(r.tokens_used ?? 0).toLocaleString()} tok</span>
                </>
              )}
            </span>
          </>
        }
      >
        <div className="eventBody">
          {r.summary || r.matched_excerpt || r.stories?.length ? (
            <ChangeReport record={r} />
          ) : (
            <p>{r.decision_reason}</p>
          )}
          {!alert && (
            <>
              <Fold
                label={
                  (r.trigger_type === 'cron' ? 'Scheduled' : 'Manual') +
                  ' check details'
                }
              >
                {r.summary && <p>{r.decision_reason}</p>}
                <Trace events={r.trace_json || []} failed={failed} />
              </Fold>
              <RawDiff text={r.diff_text} />
            </>
          )}
        </div>
      </Fold>
    </motion.article>
  )
}

function History({ item, type, version, setCounts, finishSync }) {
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
          if (!next) finishSync(version, true)
        }
      } catch (e) {
        if (!signal?.aborted) {
          setError(e.message)
          if (!next) finishSync(version, false)
        }
      } finally {
        if (!signal?.aborted) setLoading(false)
      }
    },
    [item.id, type, version, finishSync],
  )
  useEffect(() => {
    const c = new AbortController()
    const timer = window.setTimeout(() => load(null, c.signal), 0)
    return () => {
      window.clearTimeout(timer)
      c.abort()
    }
  }, [load, version])
  useEffect(() => {
    if (loading || error) return
    const alerts =
      type === 'alerts'
        ? rows.length
        : rows.filter((row) => row.summary || row.decision === 'TRIGGER').length
    setCounts((previous) => {
      if (previous?.version === version && previous.exact && cursor)
        return previous
      return {
        version,
        exact: !cursor,
        value: cursor
          ? Math.max(alerts, previous?.version === version ? previous.value : 0)
          : alerts,
      }
    })
  }, [rows, loading, error, cursor, type, setCounts, version])
  return (
    <div className="history">
      <ErrorNote message={error} />
      {rows.map((r, i) => (
        <TimelineEntry
          key={r.id}
          record={r}
          index={i}
          alert={type === 'alerts'}
        />
      ))}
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
function Monitor({ item, update, edit, remove, version, notify, finishSync }) {
  const [counts, setCounts] = useState(null)
  const [outcome, setOutcome] = useState('')
  const [starting, setStarting] = useState(false)
  useEffect(() => {
    if (!outcome) return
    const timer = setTimeout(() => setOutcome(''), 650)
    return () => clearTimeout(timer)
  }, [outcome])
  const [tab, setTab] = useState('runs'),
    [events, setEvents] = useState([]),
    [error, setError] = useState(''),
    [pending, setPending] = useState(false),
    [run, setRun] = useState(item.active_run),
    [interrupted, setInterrupted] = useState(null)
  const id = item.id
  useEffect(() => {
    if (tab === 'ask') finishSync(version, true)
  }, [tab, version, finishSync])
  useEffect(() => {
    if (!run) return
    const c = new AbortController()
    stream(id, run, c.signal, (event) => {
      setEvents((prev) => [...prev, event])
      if (event.type === 'decision_ready') {
        setOutcome(
          event.status === 'failed' || event.decision === 'FETCH_FAILED'
            ? 'Failed'
            : 'Done',
        )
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
        setStarting(true)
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
          notify('Monitor deleted')
          remove()
        }
      } else {
        await api(path, 'PATCH', {
          status: item.status === 'active' ? 'paused' : 'active',
        })
        notify(item.status === 'active' ? 'Monitor paused' : 'Monitor resumed')
        update()
      }
    } catch (e) {
      setError(e.message)
    } finally {
      setStarting(false)
      setPending(false)
    }
  }
  const active = item.status === 'active'
  const busy = !!run || starting
  return (
    <section className="detail">
      <div className="monitorHead flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0 flex-auto">
          <div className="flex items-center gap-3">
            <h2>{item.name}</h2>
            <span className={'state ' + (active ? 'live' : 'paused')}>
              {active ? 'Active' : 'Paused'}
            </span>
          </div>
          <div className="address flex items-center gap-2">
            <a
              className="mono min-w-0"
              title={item.url}
              href={item.url}
              target="_blank"
              rel="noreferrer"
            >
              <span className="truncate">{item.url}</span>
              <ExternalLink />
            </a>
            <button
              aria-label="Copy URL"
              title="Copy URL"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(item.url)
                  notify('URL copied')
                } catch {
                  notify('Could not copy URL')
                }
              }}
            >
              <Copy />
            </button>
          </div>
        </div>
        <div className="actions flex-wrap">
          <button disabled={pending} onClick={() => action('toggle')}>
            {active ? <Pause /> : <Play />}
            {active ? 'Pause' : 'Resume'}
          </button>
          <button
            aria-label="Edit monitor"
            disabled={busy || pending}
            onClick={edit}
          >
            <Settings2 />
            Edit
          </button>
          <button
            className="danger"
            aria-label="Delete monitor"
            disabled={busy || pending}
            onClick={() => action('delete')}
          >
            <Trash2 />
            Delete
          </button>
          <RunButton
            busy={busy}
            outcome={outcome}
            reconnect={interrupted || item.active_run}
            disabled={busy || pending}
            onClick={() => action('run')}
          />
        </div>
        {busy && <div className="beam" />}
      </div>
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
        <small>Watch condition</small>
        <p>{item.watch_condition}</p>
        <div className="meta mono flex flex-wrap items-center gap-2">
          <span>
            <Clock />
            Every {cadence(item.interval_mins)}
          </span>
          {item.provider ? (
            <span title={item.provider + ' → ' + item.fallback_provider}>
              <Cpu />
              {item.model_name}
              <ArrowRight />
              {item.fallback_model_name}
            </span>
          ) : (
            'Edit this monitor to add your API keys and models.'
          )}
          {active && (
            <time className="ml-auto">Next due {when(item.next_run_at)}</time>
          )}
        </div>
      </div>
      <ErrorNote message={error} />
      {events.length > 0 && (busy || interrupted) && (
        <div aria-live="polite">
          <Trace events={events} />
        </div>
      )}
      <nav aria-label="Monitor views">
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
            {key === 'runs' && (
              <span className="count">{item.checks ?? 0}</span>
            )}
            {key === 'alerts' && counts && (
              <span className="count">
                {counts.value}
                {!counts.exact ? ' +' : ''}
              </span>
            )}
            {tab === key && <motion.i layoutId="view" transition={glide} />}
          </button>
        ))}
      </nav>
      {tab === 'ask' ? (
        <Ask item={item} />
      ) : (
        <History
          finishSync={finishSync}
          setCounts={setCounts}
          key={tab}
          type={tab}
          item={item}
          version={version}
        />
      )}
    </section>
  )
}
function failed(m) {
  return (
    !m.active_run &&
    (m.latest_decision === 'FETCH_FAILED' ||
      (m.checks > 0 && !m.latest_decision))
  )
}
function RelativeTime({ value }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(timer)
  }, [])
  const minutes = Math.floor((now - Date.parse(value)) / 60000)
  return (
    <time className="mono" title={'Updated ' + when(value)}>
      {minutes < 1
        ? 'now'
        : minutes < 60
          ? minutes + 'm ago'
          : minutes < 1440
            ? Math.floor(minutes / 60) + 'h ago'
            : Math.floor(minutes / 1440) + 'd ago'}
    </time>
  )
}

function Dashboard({ session }) {
  const [filter, setFilter] = useState('All')
  const [narrow, setNarrow] = useState(
    () => window.matchMedia('(max-width: 760px)').matches,
  )
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const rail = narrow ? drawerOpen : sidebarOpen
  const setRail = narrow ? setDrawerOpen : setSidebarOpen
  useEffect(() => {
    const media = window.matchMedia('(max-width: 760px)')
    function resize() {
      setNarrow(media.matches)
      setDrawerOpen(false)
    }
    media.addEventListener('change', resize)
    return () => media.removeEventListener('change', resize)
  }, [])
  const [toast, setToast] = useState(null)
  const [sync, setSync] = useState('initial')
  const refreshing = sync === 'initial' || sync === 'manual'
  const reveal = useReveal()
  const reduced = useReducedMotion()
  useEffect(() => {
    if (sync !== 'success') return
    const timer = setTimeout(() => setSync('idle'), 1550)
    return () => clearTimeout(timer)
  }, [sync])
  const search = useRef(null)
  function notify(message) {
    setToast({ message, id: Date.now() })
  }
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 2400)
    return () => clearTimeout(timer)
  }, [toast])
  useEffect(() => {
    function shortcut(e) {
      if (document.querySelector('dialog[open]')) return
      if (e.key === 'Escape') setDrawerOpen(false)
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setRail(true)
        requestAnimationFrame(() => search.current?.focus())
      }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [setRail])
  const [items, setItems] = useState(null),
    [selected, setSelected] = useState(''),
    [query, setQuery] = useState(''),
    [editor, setEditor] = useState(null),
    [error, setError] = useState(''),
    [version, setVersion] = useState(0)
  const request = useRef(0)
  // The active history request completes the same refresh as the list.
  const finishSync = useCallback((seq, ok) => {
    if (seq !== request.current) return
    setSync((current) =>
      current === 'initial' || current === 'manual'
        ? ok
          ? 'success'
          : 'idle'
        : current,
    )
  }, [])
  const refresh = useCallback(
    async (manual) => {
      if (manual === true) setSync('manual')
      const seq = ++request.current
      try {
        const rows = await api()
        if (seq === request.current) {
          setItems(rows)
          setError('')
          setVersion(seq)
        }
      } catch (e) {
        if (seq === request.current) {
          setError(e.message)
          finishSync(seq, false)
        }
      }
    },
    [finishSync],
  )
  useEffect(() => {
    const timer = window.setTimeout(refresh, 0)
    window.addEventListener('focus', refresh)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [refresh])
  const visible = (items || []).filter(
    (m) =>
      (filter === 'All' ||
        (filter === 'Failed'
          ? failed(m)
          : m.status === filter.toLowerCase())) &&
      (m.name + ' ' + m.url).toLowerCase().includes(query.toLowerCase()),
  )
  const item = visible.find((m) => m.id === selected) || visible[0]
  useEffect(() => {
    if (items && !item) finishSync(version, true)
  }, [items, item, version, finishSync])
  const create = () => setEditor({})
  const total = (k) =>
    items?.reduce((a, m) => a + Number(m[k] || 0), 0).toLocaleString() ?? '—'
  return (
    <MotionConfig reducedMotion="user">
      <div
        data-sync={sync}
        className="console flex h-dvh w-full flex-col overflow-hidden bg-[#09090b] text-[#ededef] tabular-nums"
      >
        <header className="toolbar relative flex shrink-0 items-center justify-between">
          <div className="crumb flex items-center gap-3">
            <button
              className="toggleRail"
              aria-label="Toggle monitors"
              aria-expanded={rail}
              aria-controls="monitor-rail"
              onClick={() => setRail(!rail)}
            >
              <PanelLeft />
            </button>
            <Brand />
            <span className="path">/</span>
            <span className="path">Workspace</span>
          </div>
          <div className="telemetry relative">
            <div className="metrics mono flex items-center">
              {[
                [
                  'Active',
                  items?.filter((m) => m.status === 'active').length ?? '—',
                ],
                ['Checks', total('checks')],
                ['Zero-AI Checks', total('skipped')],
                ['Tokens', total('tokens_used')],
              ].map(([label, value]) => (
                <span key={label}>
                  {label}:{' '}
                  <motion.b
                    key={value}
                    initial={reduced ? { opacity: 0 } : { opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: reduced ? 0.15 : 0.22 }}
                  >
                    {value}
                  </motion.b>
                </span>
              ))}
            </div>
            <div role="status">
              {sync === 'success' && (
                <div className="syncNote mono">Synced just now</div>
              )}
            </div>
          </div>
          <div className="actions">
            <SyncButton
              loading={refreshing}
              success={sync === 'success'}
              onClick={() => refresh(true)}
            />
            <button className="primary" onClick={create}>
              <Plus />
              New monitor
            </button>
            <span className="email truncate" title={session.user.email}>
              {session.user.email}
            </span>
            <button
              aria-label="Sign out"
              title="Sign out"
              onClick={async () => {
                const { error } = await supabase.auth.signOut({
                  scope: 'local',
                })
                if (error) setError(error.message)
              }}
            >
              <LogOut />
            </button>
          </div>
          <div className="syncLine" aria-hidden="true" />
        </header>
        <div className="relative flex min-h-0 flex-1" aria-busy={refreshing}>
          <Grid />
          {narrow && rail && (
            <button
              className="veil"
              aria-label="Close monitors"
              onClick={() => setDrawerOpen(false)}
            />
          )}
          <aside
            id="monitor-rail"
            hidden={!rail}
            className="flex w-[280px] shrink-0 flex-col xl:w-[320px]"
          >
            <div className="railTools">
              <label className="finder">
                <Search />
                <input
                  ref={search}
                  type="search"
                  aria-label="Search monitors"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search monitors"
                />
                <kbd>⌘K</kbd>
              </label>
              <div className="filters flex justify-between">
                {['All', 'Active', 'Paused', 'Failed'].map((f) => (
                  <button
                    key={f}
                    aria-pressed={filter === f}
                    onClick={() => setFilter(f)}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>
            <div
              className="syncSurface min-h-0 overflow-y-auto"
              inert={sync === 'manual'}
            >
              {visible.map((m, i) => (
                <motion.button
                  {...reveal(i)}
                  className="railItem"
                  key={m.id}
                  aria-pressed={item?.id === m.id}
                  onClick={() => {
                    setSelected(m.id)
                    setDrawerOpen(false)
                  }}
                >
                  {item?.id === m.id && (
                    <motion.i layoutId="selection" transition={glide} />
                  )}
                  <span
                    className={
                      'led ' +
                      (m.status === 'paused'
                        ? 'idle'
                        : failed(m)
                          ? 'fault'
                          : 'ok')
                    }
                    aria-label={failed(m) ? m.status + ', failed' : m.status}
                  />
                  <span className="min-w-0 flex-1">
                    <strong className="block truncate">{m.name}</strong>
                    <span className="domain mono block truncate">
                      {new URL(m.url).hostname}
                    </span>
                  </span>
                  <RelativeTime value={m.updated_at || m.created_at} />
                </motion.button>
              ))}
              {items && !visible.length && (
                <p className="placeholder">
                  {items.length ? 'No matching monitors.' : 'No monitors yet.'}
                </p>
              )}
            </div>
          </aside>
          <div className="relative flex min-w-0 flex-1">
            <main
              inert={sync === 'manual'}
              key={item?.id}
              className="syncSurface relative min-w-0 flex-1 overflow-y-auto"
            >
              <ErrorNote message={error} />
              {!items && !error && (
                <p className="placeholder">Loading monitors…</p>
              )}
              {items && !items.length && (
                <section className="empty">
                  <Radar />
                  <h2>What should RADAR watch?</h2>
                  <p>
                    Choose a page and describe the change you care about. Your
                    first check saves a baseline for future comparisons.
                  </p>
                  <button className="primary" onClick={create}>
                    <Plus />
                    Create your first monitor
                  </button>
                </section>
              )}
              {items?.length > 0 && !item && (
                <section className="empty">
                  <p>No monitors match your search and filters.</p>
                  <button
                    onClick={() => {
                      setFilter('All')
                      setQuery('')
                    }}
                  >
                    Clear filters
                  </button>
                </section>
              )}
              {item && (
                <Monitor
                  key={item.id}
                  item={item}
                  version={version}
                  finishSync={finishSync}
                  update={refresh}
                  notify={notify}
                  edit={() => setEditor({ item })}
                  remove={() => {
                    setSelected('')
                    refresh()
                  }}
                />
              )}
            </main>
            {sync === 'manual' && (
              <div
                aria-hidden="true"
                className="syncGlass pointer-events-none absolute inset-0 overflow-hidden"
              />
            )}
          </div>
        </div>
        <AnimatePresence>
          {toast && (
            <motion.div
              role="status"
              className="toast"
              key={toast.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
            >
              {toast.message}
            </motion.div>
          )}
        </AnimatePresence>
        <AnimatePresence>
          {editor && (
            <Editor
              item={editor.item}
              close={() => setEditor(null)}
              onSave={(m) => {
                setEditor(null)
                notify(editor.item ? 'Monitor updated' : 'Monitor created')
                setFilter('All')
                setDrawerOpen(false)
                setSelected(m.id)
                setQuery('')
                refresh()
              }}
            />
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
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
        <div
          className="bootFrame"
          aria-label="Connecting to RADAR"
          aria-busy="true"
        />
      ) : session ? (
        <Dashboard key={session.user.id} session={session} />
      ) : (
        <Login />
      )}
    </div>
  )
}
