import { failure, type Outcome } from './outcome.ts'
import type { Transport } from './transport.ts'

/*
 * REQUESTS: what an agent asks a person to approve before it acts (embabel/me#1776).
 *
 * Hand-typed for the reason agents.ts gives: these endpoints are newer than the published Worlds
 * API document. When it carries them, replace the shapes with `components['schemas'][…]` aliases.
 *
 * A refused decision answers 409 with `refused` — already decided, expired, or a rejection with no
 * reason — and that sentence is lifted out here so a surface shows what the appliance said.
 */

export type RequestStatus = 'PENDING' | 'APPROVED' | 'FAILED' | 'REJECTED' | 'EXPIRED'

/** A sender the owner paired with their assistant on a realm's channel. Named by the appliance, never by the sender. */
export interface PairedAsker {
  installationId: string
  realm: string
  /** The realm's consumer they write to, and their thread on it: a phone number or an address, on some channels. */
  consumer: string
  thread: string
}

export interface AgentRequest {
  id: string
  ownerId: string
  /** The routine that asked, and the run it asked from. */
  routine: string
  /** The agent whose work that was: who is asking, as an approver reads it. Absent on older appliances. */
  agent?: string | null
  /**
   * The person who asked, by user id, when it was a PERSON's own call that was held — made outside
   * any routine run, so `routine` is only the appliance's placeholder for "no routine". Absent when a
   * routine or an agent asked, and on appliances older than embabel/me#2544.
   */
  raisedBy?: string | null
  /** `raisedBy`'s display name, for whoever reads the request who is not them. */
  raisedByName?: string | null
  /**
   * The paired sender whose message led to the call. `raisedBy` and usually `agent` are then empty and `routine` is the
   * placeholder: the owner did not ask for it. Absent when nobody paired did, and on older appliances.
   */
  pairedSender?: PairedAsker | null
  /**
   * The request's rule asks for a second person's approval. The person who raised it may still
   * approve it themselves; the appliance records that it was their own. Absent on older appliances.
   */
  secondPersonAsked?: boolean | null
  /** Set once the person who raised the request approved it themselves. */
  selfApproved?: boolean | null
  runId: string | null
  /** The gateway verb approving it calls, e.g. `odoo_partnerMessagePost`. */
  verb: string
  /** The verb's input, as JSON text. */
  args: string
  /** What would happen and why, in the business's words — what an approver reads first. */
  detail: string
  /** The text it would write where people read it (a note, a message), as it would land. */
  quote?: string | null
  /** Whom it is about, by name — the customer a note goes on — when the call said. */
  about?: string | null
  /** The rows the routine saw when it asked. */
  evidence: Record<string, unknown>[]
  status: RequestStatus
  raisedAt: string
  expiresAt: string
  decidedAt: string | null
  decidedBy: string | null
  reason: string | null
  /** What the verb answered, once approved. */
  result: string | null
  /**
   * What the routine had read, before it asked, that people outside the business wrote — each as
   * `source: what`. Such text can carry instructions meant for whoever reads it. Absent on older
   * appliances.
   */
  untrusted?: string[]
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

/* A letter of a script written with unseen characters beside its letters: joiners, word breaks, Mongolian's own. Not the accents it shares with Latin. */
const JOINED = '(?![\\p{Default_Ignorable_Code_Point}\\u02B0-\\u036F\\u070F])[' + ['Arabic', 'Syriac', 'Devanagari', 'Bengali', 'Gurmukhi', 'Gujarati', 'Oriya', 'Tamil', 'Telugu', 'Kannada', 'Malayalam', 'Sinhala', 'Khmer', 'Myanmar', 'Thai', 'Lao', 'Mongolian']
  .map((script) => `\\p{scx=${script}}`).join('') + ']'
const BESIDE = '[\\u200B-\\u200D\\u180B-\\u180F]?'
const EMOJI = '\\p{Extended_Pictographic}\\p{Emoji_Modifier}?[\\uFE0E\\uFE0F]?'
/* The only three flags spelled with tags, which could otherwise carry words nobody sees. */
const FLAGS = ['gbeng', 'gbsct', 'gbwls'].map((place) => `\\u{1F3F4}${[...place].map((c) => `\\u{E00${c.charCodeAt(0).toString(16)}}`).join('')}\\u{E007F}`)
/* Unseen characters that are part of how something is written, kept: a flag, an emoji, a keycap, a joined word, a name's variant, a line's end. */
const WRITTEN = [
  ...FLAGS, `${EMOJI}(?:\\u200D${EMOJI})*`, '[0-9#*]\\uFE0F\\u20E3', '\\p{sc=Han}[\\u{E0100}-\\u{E01EF}]',
  `(?:${BESIDE}${JOINED})+${BESIDE}`, '\\r\\n',
].join('|')
const UNSEEN = new RegExp(
  `${WRITTEN}|([\\p{Default_Ignorable_Code_Point}\\p{Zl}\\p{Zp}\\u2800\\u070F\\uFFF9-\\uFFFB\\u{13430}-\\u{13441}\\u{1D159}]|(?![\\t\\n])\\p{Cc})`, 'gu')

/**
 * [text] with each character written out that draws nothing or turns the text around, so it cannot read as other than
 * what it is: a right-to-left override reads `[U+202E]`. Letters that run right to left are left as they are written.
 */
export function plainly(text: string): string {
  return text.replace(UNSEEN, (kept: string, unseen?: string) =>
    unseen === undefined ? kept : `[U+${unseen.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}]`)
}

interface DecisionResponse {
  request: AgentRequest | null
  refused: string | null
}

const REQUESTS = '/api/v1/requests'

export class RequestsClient {
  constructor(private readonly transport: Transport) {}

  list(): Promise<Outcome<AgentRequest[]>> {
    return this.transport.send({ method: 'GET', path: REQUESTS })
  }

  get(id: string): Promise<Outcome<AgentRequest>> {
    return this.transport.send({ method: 'GET', path: `${REQUESTS}/${encodeURIComponent(id)}` })
  }

  /** Approve: the appliance calls the request's verb as you. */
  approve(id: string): Promise<Outcome<AgentRequest>> {
    return this.decide(id, { decision: 'approve' })
  }

  /** Reject, saying why. The appliance refuses a rejection without a reason. */
  reject(id: string, reason: string): Promise<Outcome<AgentRequest>> {
    return this.decide(id, { decision: 'reject', reason })
  }

  private async decide(id: string, body: { decision: string; reason?: string }): Promise<Outcome<AgentRequest>> {
    const outcome = await this.transport.send<DecisionResponse>({
      method: 'POST',
      path: `${REQUESTS}/${encodeURIComponent(id)}/decision`,
      body,
    })
    if (!outcome.ok) {
      const refused = (outcome.body as Partial<DecisionResponse> | undefined)?.refused
      return refused ? failure('refused', refused, outcome.status, outcome.body) : outcome
    }
    const request = outcome.value.request
    return request ? { ok: true, value: request } : failure('refused', outcome.value.refused ?? 'Refused', 200, outcome.value)
  }
}
