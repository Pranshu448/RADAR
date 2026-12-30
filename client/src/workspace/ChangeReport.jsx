import { useState } from 'react'
import { Fold } from './Motion'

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
  const {
    stories = [],
    summary,
    matched_excerpt: excerpt,
    delivery_results: results,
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
      </div>
      {count ? (
        <>
          <ol>
            {stories.slice(0, 3).map((title, i) => (
              <li key={i}>{title}</li>
            ))}
          </ol>
          {count > 3 && (
            <Fold
              after
              label={
                'Show ' +
                (count - 3) +
                ' more ' +
                (count === 4 ? 'article' : 'articles')
              }
            >
              <ol start={4}>
                {stories.slice(3).map((title, i) => (
                  <li key={i}>{title}</li>
                ))}
              </ol>
            </Fold>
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
  if (!text) return null
  return (
    <Fold label="Raw comparison">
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
    </Fold>
  )
}
