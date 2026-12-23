import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { RequestsClient, askerOf, plainly } from '../src/client/requests.ts'
import type { AgentRequest } from '../src/client/requests.ts'
import { failure, ok, type Outcome } from '../src/client/outcome.ts'
import type { RequestSpec, Transport } from '../src/client/transport.ts'

/*
 * What each decision sends, and the one reading this client does itself: a refused decision says
 * why in `refused`, and a surface must show that sentence, not "Request refused (409)".
 */
class RecordingTransport implements Transport {
  readonly sent: RequestSpec[] = []
  constructor(private readonly reply: Outcome<unknown>) {}
  async send<T>(spec: RequestSpec): Promise<Outcome<T>> {
    this.sent.push(spec)
    return this.reply as Outcome<T>
  }
}

const request = { id: 'req_1', routine: 'chaser', status: 'APPROVED' }

describe('RequestsClient', () => {
  it('approves and rejects through one decision route, a rejection carrying its reason', async () => {
    const transport = new RecordingTransport(ok({ request, refused: null }))
    const requests = new RequestsClient(transport)
    await requests.approve('req_1')
    await requests.reject('req 2', 'they paid by wire')
    assert.deepEqual(transport.sent, [
      { method: 'POST', path: '/api/v1/requests/req_1/decision', body: { decision: 'approve' } },
      { method: 'POST', path: '/api/v1/requests/req%202/decision', body: { decision: 'reject', reason: 'they paid by wire' } },
    ])
  })

  it('answers a decision with the request as it now stands', async () => {
    const result = await new RequestsClient(new RecordingTransport(ok({ request, refused: null }))).approve('req_1')
    assert.deepEqual(result, { ok: true, value: request })
  })

  it("lifts the appliance's own sentence out of a refused decision", async () => {
    const refusal = failure('refused', 'Request refused (409)', 409, { request: null, refused: 'this request is expired' })
    const result = await new RequestsClient(new RecordingTransport(refusal)).approve('req_1')
    assert.equal(result.ok, false)
    assert.equal(!result.ok && result.message, 'this request is expired')
  })
})

describe('plainly', () => {
  it('writes out what draws nothing or turns the text around', () => {
    for (const [text, shown] of [
      ['invoice\u202Efdp.exe', 'invoice[U+202E]fdp.exe'],
      ['pay\u200Bpal, pay\u200Cpal, pay\u200Dpal', 'pay[U+200B]pal, pay[U+200C]pal, pay[U+200D]pal'],
      ['a\uFE0Fb 1\uFE0F2', 'a[U+FE0F]b 1[U+FE0F]2'],
      ['x\u{E0041}\u3164\u2800\u2028\u0007\ry', 'x[U+E0041][U+3164][U+2800][U+2028][U+0007][U+000D]y'],
      ['\u200Fשלום', '[U+200F]שלום'],
      ['❤\uFE0F\u200D', '❤\uFE0F[U+200D]'],
      ['🏴\u{E0067}\u{E0062}\u{E0078}\u{E007F}', '🏴[U+E0067][U+E0062][U+E0078][U+E007F]'],
      ['man\u0303\u200Bana mu\u0308\u200Bller', 'man\u0303[U+200B]ana mu\u0308[U+200B]ller'],
      ['a\u180Bb c\u061Cd e\u17B4f', 'a[U+180B]b c[U+061C]d e[U+17B4]f'],
      ['می\u200C\u200C\u200Cخ', 'می\u200C[U+200C]\u200Cخ'],
      ['a\u{E0100}b \u{1D159}', 'a[U+E0100]b [U+1D159]'],
    ] as const) assert.equal(plainly(text), shown)
  })

  it('leaves ordinary writing as it is, in any script', () => {
    for (const text of [
      '❤\uFE0F 👍🏽 👩\u200D👩\u200D👧 🏳\uFE0F\u200D🌈 1\uFE0F\u20E3 ✌🏽', 'می\u200Cخواهم', 'क्\u200Dष र्\u200Dय', 'שלום 100 200', 'مرحبا', '日本語',
      '🏴\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}', '❤\uFE0E', '葛\u{E0100}城', 'សូម\u200Bផ្ញើ\u200Bប្រាក់', 'ᠮᠣᠩᠭᠣᠯ\u180Eᠠ', 'അവന\u0D4D\u200D', '\u0600١٢',
      'PDF\u200Cها', 'బ్యాంక్\u200C ఖాతా', 'โอน\u200B100\u200Bบาท',
      '10\u00A0000 €', 'naïve résumé', 'one\r\ntwo\n\tthree',
    ]) assert.equal(plainly(text), text)
  })
})

it('names a paired sender as who asked, whichever agent or routine the request also carries', () => {
  const asked = { ownerId: 'rod', routine: '(unnamed routine)', agent: 'chaser' } as AgentRequest
  assert.equal(askerOf(asked), 'Chaser')
  assert.equal(askerOf({ ...asked, pairedSender: { installationId: 'i', realm: 'whatsapp-desk', consumer: 'inbox', thread: '1' } }), 'A sender paired with whatsapp-desk')
})
