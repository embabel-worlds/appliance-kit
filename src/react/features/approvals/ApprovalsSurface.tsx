/*
 * APPROVALS — what agents ask a person to approve before they act (embabel/me#1776).
 *
 * A request is an agent saying "I would do this, and here is why", and most people deciding are not
 * the people who wrote its routine. So the card speaks the business's words: who is asking, what
 * would change, the text it would write, and the rows that made it ask. The routine, the tool and
 * its raw arguments are folded under technical details, there to check, never to read first.
 *
 * A call a PAIRED SENDER's message led to is the exception: somebody else's words chose what it carries, so while it
 * waits, the tool and every argument stand open above the buttons, and the card names the sender.
 *
 * Approving calls the verb as the person who approves. Rejecting needs a reason — the appliance
 * refuses one without — so the box for it is part of the reject control, not an afterthought.
 * Pending requests come first; decided, failed and expired ones stay below as the record, because
 * "what did my agents ask, and what did I say" is a question people come back with.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react'
import type { AgentRequest, PairedAsker, RequestStatus } from '../../../client/requests.ts'
import type { ApprovalsSurfaceProps } from '../contracts.ts'
import { Status, StudioPanel, failureMessage } from '../studio/chrome.tsx'

const STATUS_WORDS: Record<RequestStatus, string> = {
  PENDING: 'waiting for you',
  APPROVED: 'approved',
  FAILED: 'approved, but it failed',
  REJECTED: 'rejected',
  EXPIRED: 'expired unanswered',
}

const TONE: Record<RequestStatus, string> = {
  PENDING: 'caution',
  APPROVED: 'ok',
  FAILED: 'error',
  REJECTED: '',
  EXPIRED: '',
}

function when(iso: string | null): string {
  if (!iso) return ''
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString()
}

/** An agent or routine name as a person reads it: `chase-failed-payment` is "Chase failed payment". */
export function displayName(slug: string): string {
  const words = slug.replace(/[-_]/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/**
 * Who asked, as the card's reader sees it. A person's own held call is theirs: "You" to the person who
 * made it — today the only one shown it, as the request's owner — and their name to anyone else, as
 * the appliance words its notification. Otherwise the agent, else the routine. A person's request
 * carries the appliance's placeholder routine, which names nobody, so it is never the fallback there; nor is it
 * for a paired sender's, who is named by the realm they are paired with.
 */
export function askerOf(request: AgentRequest, viewer: string = request.ownerId): string {
  if (request.pairedSender) return `A sender paired with ${request.pairedSender.realm}`
  if (request.raisedBy) {
    if (request.raisedBy === viewer) return 'You'
    return request.raisedByName?.trim() || request.raisedBy
  }
  return displayName(request.agent ?? request.routine)
}

/** The verb's arguments, indented if they are JSON, as they were if not. */
function pretty(args: string): string {
  try {
    return JSON.stringify(JSON.parse(args), null, 2)
  } catch {
    return args
  }
}

/* Characters that draw nothing, pass for a plain space or turn the text around, so words can read as other than what is sent. */
const UNSEEN = /[\p{Default_Ignorable_Code_Point}\p{Cf}\p{Zl}\p{Zp}\u2800]|(?! )\p{Zs}|(?![\t\n])\p{Cc}/gu

/** [text] with each such character written out: a right-to-left override reads `[U+202E]`. */
function plainly(text: string): string {
  return text.replace(UNSEEN, (c) => `[U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}]`)
}

/** A string as it is, in quotes when it could be taken for something else: a number, `true`, nothing, or its own spaces. */
function valueText(value: unknown): string {
  if (typeof value !== 'string') return JSON.stringify(value, null, 2)
  if (value !== value.trim() || value === '') return JSON.stringify(value)
  try {
    JSON.parse(value)
    return JSON.stringify(value)
  } catch {
    return value
  }
}

/**
 * The verb's arguments as rows of name and value, whole; null when rows would not say exactly what is sent, so the text
 * itself must be shown: they are not a JSON object, or reading them drops a repeated name or respells a number.
 */
export function argumentRows(args: string): Array<[string, string]> | null {
  let sent: unknown
  try {
    sent = JSON.parse(args)
  } catch {
    return null
  }
  if (sent === null || typeof sent !== 'object' || Array.isArray(sent)) return null
  const withoutLayout = args.replace(/("(?:\\.|[^"\\])*")|\s+/g, '$1')
  if (JSON.stringify(sent) !== withoutLayout) return null
  return Object.entries(sent).map(([name, value]) => [plainly(name), plainly(valueText(value))])
}

/* What a paired sender's waiting call would do, open: the class keeps it where a host looks for the call. */
function PairedCall({ request, sender }: { request: AgentRequest; sender: PairedAsker }) {
  const rows = request.args.trim() ? argumentRows(request.args) : []
  return (
    <section className="request-call request-paired" aria-label="What it would send">
      <p>From <code>{plainly(sender.thread)}</code> on {sender.consumer}. It would call <code>{request.verb}</code> {rows?.length === 0 ? 'with nothing.' : 'with:'}</p>
      {rows === null ? <pre>{plainly(request.args)}</pre> : rows.length > 0 && (
        <table>
          <tbody>
            {rows.map(([name, value], i) => <tr key={i}><th scope="row">{name}</th><td>{value}</td></tr>)}
          </tbody>
        </table>
      )}
    </section>
  )
}

/**
 * @deprecated A host built on desk draws state with desk's `Led` and the words beside it, not this
 * pill: see "Hosts built on desk" in the README. The pill is `display: flex`, so anywhere but a
 * flex row it stretches to the width of its container and reads as a text field.
 */
export function RequestStatusPill({ status }: { status: RequestStatus }) {
  return (
    <span className={`pill ${TONE[status]}`.trim()}>
      <span className="dot" aria-hidden="true" />
      {STATUS_WORDS[status]}
    </span>
  )
}

export function ApprovalsSurface({ services, host, focusRequest }: ApprovalsSurfaceProps) {
  const [requests, setRequests] = useState<AgentRequest[]>([])
  const [loaded, setLoaded] = useState(false)
  const [absent, setAbsent] = useState(false)
  const [problem, setProblem] = useState('')

  const load = useCallback(async () => {
    const result = await services.listRequests()
    setLoaded(true)
    if (!result.ok) {
      setAbsent(result.kind === 'unsupported')
      setProblem(failureMessage(result, 'list requests'))
      return
    }
    setAbsent(false)
    setProblem('')
    setRequests(result.value)
  }, [services])

  useEffect(() => {
    void load()
  }, [load])

  const replace = useCallback((request: AgentRequest) => {
    setRequests((all) => all.map((r) => (r.id === request.id ? request : r)))
  }, [])

  const pending = requests.filter((r) => r.status === 'PENDING')
  const decided = requests.filter((r) => r.status !== 'PENDING')

  return (
    <div className="kit-feature kit-feature-approvals approvals">
      <StudioPanel
        title={pending.length ? `Waiting for you (${pending.length})` : 'Waiting for you'}
        aside={<button className="btn ghost tiny" onClick={() => void load()}>Refresh</button>}
      >
        {absent ? (
          <Status tone="caution">{problem}</Status>
        ) : (
          <>
            {problem && <Status tone="error">{problem}</Status>}
            {loaded && pending.length === 0 && !problem && (
              <p className="hint">Nothing to decide. When an agent wants to do something it should not do alone, it asks here.</p>
            )}
            {pending.map((r) => (
              <RequestCard key={r.id} request={r} services={services} host={host} onDecided={replace} focused={r.id === focusRequest} />
            ))}
          </>
        )}
      </StudioPanel>

      {decided.length > 0 && (
        <StudioPanel title="Decided">
          {decided.map((r) => (
            <RequestCard key={r.id} request={r} services={services} host={host} onDecided={replace} focused={r.id === focusRequest} />
          ))}
        </StudioPanel>
      )}
    </div>
  )
}

function RequestCard({
  request,
  services,
  host,
  onDecided,
  focused,
}: {
  request: AgentRequest
  services: ApprovalsSurfaceProps['services']
  host: ApprovalsSurfaceProps['host']
  onDecided: (request: AgentRequest) => void
  focused: boolean
}) {
  const card = useRef<HTMLElement>(null)
  /* The card exists only once the list has loaded, so the scroll waits for it rather than for the link. */
  useEffect(() => {
    if (focused) card.current?.scrollIntoView?.({ block: 'center' })
  }, [focused])
  const [busy, setBusy] = useState(false)
  const [refusal, setRefusal] = useState('')
  const [rejecting, setRejecting] = useState(false)
  const [reason, setReason] = useState('')
  const open = request.status === 'PENDING'

  async function decide(approve: boolean) {
    if (busy) return
    setBusy(true)
    const result = approve ? await services.approve(request.id) : await services.reject(request.id, reason.trim())
    setBusy(false)
    if (!result.ok) {
      setRefusal(failureMessage(result, approve ? 'approve this request' : 'reject this request'))
      return
    }
    setRefusal('')
    setRejecting(false)
    onDecided(result.value)
  }

  const person = Boolean(request.raisedBy)
  const paired = request.pairedSender ?? null
  /* What a paired sender's words may have reached is drawn with nothing unseen in it. */
  const words = paired ? plainly : (text: string) => text
  const asker = askerOf(request)
  /*
   * A second person is what the rule asks for, but the appliance lets the person who asked approve
   * it anyway and records that they did — so the card says so before they choose, not after.
   */
  const ownAsk = person && request.raisedBy === request.ownerId
  const secondPerson = ownAsk && request.secondPersonAsked === true
  const first = request.evidence[0]
  const columns = first ? Object.keys(first) : []

  return (
    <article ref={card} data-request={request.id} className={focused ? 'request is-focused' : 'request'} aria-current={focused ? 'true' : undefined}>
      <header className="request-head">
        <span className="request-who">
          {/* A person already asked, so the line says that; an agent asks the reader's OK. */}
          {person ? (
            `${asker} asked`
          ) : host?.openAgent && !paired ? (
            <button className="request-agentlink" onClick={() => host.openAgent?.(request.routine)}>{asker}</button>
          ) : (
            asker
          )}
          {!person && ' asks your OK'}
        </span>
        <RequestStatusPill status={request.status} />
      </header>
      <p className="request-detail">{words(request.detail)}</p>
      {request.quote && <blockquote className="request-quote">{words(request.quote)}</blockquote>}
      {request.untrusted && request.untrusted.length > 0 && (
        <p className="request-untrusted">
          Drafted after reading text from outside the business ({words(request.untrusted.join('; '))}). Such text can
          carry instructions meant for whoever reads it: read the draft with that in mind.
        </p>
      )}

      {columns.length > 0 && (
        <div className="request-evidence">
          <table>
            <thead>
              <tr>{columns.map((c) => <th key={c}>{c}</th>)}</tr>
            </thead>
            <tbody>
              {request.evidence.map((row, i) => (
                <tr key={i}>{columns.map((c) => <td key={c}>{String(row[c] ?? '')}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {open && paired ? <PairedCall request={request} sender={paired} /> : (
        <details className="request-call">
          <summary>Technical details</summary>
          <p className="hint">
            {person || paired ? 'This' : <>Routine <code>{request.routine}</code></>} would call <code>{request.verb}</code> with:
          </p>
          <pre>{pretty(request.args)}</pre>
        </details>
      )}

      <p className="request-when hint">
        Asked {when(request.raisedAt)}
        {open && <> · expires {when(request.expiresAt)}</>}
        {request.decidedBy && (
          <>
            {' · '}
            {request.selfApproved
              ? 'approved by you — your own request'
              : `${request.status === 'REJECTED' ? 'rejected' : 'approved'} by ${request.decidedBy}`}{' '}
            {when(request.decidedAt)}
          </>
        )}
      </p>
      {request.reason && <p className="request-reason">Why not: {request.reason}</p>}
      {request.status === 'FAILED' && request.result && <Status tone="error">{request.result}</Status>}

      {refusal && <Status tone="error">{refusal}</Status>}
      {open && secondPerson && (
        <p className="request-self hint">
          You asked for this yourself. This change asks for a second person's approval; approving it yourself
          will be recorded.
        </p>
      )}
      {open && !rejecting && (
        <div className="row request-actions">
          {/* Somebody else's words led to a paired sender's call, so approving it is not put forward as the thing to do. */}
          <button className={paired ? 'btn ghost' : 'btn'} disabled={busy} onClick={() => void decide(true)}>Approve</button>
          <button className="btn ghost" disabled={busy} onClick={() => setRejecting(true)}>Reject…</button>
        </div>
      )}
      {open && rejecting && (
        <div className="row request-actions">
          <input
            aria-label="Why reject"
            placeholder={paired ? 'Why not?' : 'Why not? The agent learns from this.'}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <button className="btn" disabled={busy || !reason.trim()} onClick={() => void decide(false)}>Reject</button>
          <button className="btn ghost" disabled={busy} onClick={() => setRejecting(false)}>Cancel</button>
        </div>
      )}
    </article>
  )
}
