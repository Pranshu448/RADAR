import { useState } from 'react'
import { ChevronDown } from 'lucide-react'

function Preview({ text }) {
  const [open, setOpen] = useState(false)
  const long = text.length > 280 || text.split('\n').length > 5
  return (
    <>
      <div className="reportText">
        {long && !open
          ? text.split('\n').slice(0, 5).join('\n').slice(0, 280).trimEnd() +
            '…'
          : text}
      </div>
      {long && (
        <button
          className="reportMore"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? 'Show less' : 'Read more'}
        </button>
      )}
    </>
  )
}

export function ChangeReport({ record }) {
  const [open, setOpen] = useState(false)
  const {
    stories = [],
    summary,
    matched_excerpt: excerpt,
    delivery_results: results,
    confidence,
  } = record
  const count = stories.length
  const deliveries = Object.entries(results || {})
  if (!summary && !count && !excerpt) return null
  return (
    <div className="changeReport">
      <div className="reportHeading">
        <strong>
          {count
            ? count + (count === 1 ? ' new article' : ' new articles')
            : 'Matching change'}
        </strong>
        {confidence != null && (
          <small>{Math.round(confidence * 100)}% confidence</small>
        )}
      </div>
      {count ? (
        <>
          <ol>
            {stories.slice(0, open ? count : 3).map((title) => (
              <li key={title}>{title}</li>
            ))}
          </ol>
          {count > 3 && (
            <button
              className="reportMore"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
            >
              {open
                ? 'Show less'
                : 'Show ' +
                  (count - 3) +
                  ' more ' +
                  (count === 4 ? 'article' : 'articles')}{' '}
              <ChevronDown />
            </button>
          )}
        </>
      ) : (
        <>
          {summary && <Preview text={summary} />}
          {excerpt && excerpt !== summary && <Preview text={excerpt} />}
        </>
      )}
      {deliveries.length > 0 && (
        <div className="reportDelivery">
          {deliveries.map(([channel, status]) => (
            <span key={channel}>
              {{
                email: 'Email',
                discord_webhook: 'Discord',
                webhook: 'Webhook',
              }[channel] || channel}{' '}
              ·{' '}
              {/^http_2\d\d$/.test(status)
                ? 'Accepted'
                : status.replaceAll('_', ' ')}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

export function RawDiff({ text }) {
  const [open, setOpen] = useState(false)
  if (!text) return null
  return (
    <details
      className="reportDetails"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        Raw comparison <ChevronDown />
      </summary>
      {open && (
        <pre tabIndex={0} aria-label="Raw comparison">
          {text.split('\n').map((line, index) => (
            <span
              key={index}
              className={
                index < 2
                  ? ''
                  : line.startsWith('+')
                    ? 'add'
                    : line.startsWith('-')
                      ? 'remove'
                      : ''
              }
            >
              {line}
              {'\n'}
            </span>
          ))}
        </pre>
      )}
    </details>
  )
}
