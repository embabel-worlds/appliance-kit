import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { KgClient, goalViewsSupported, isBackgroundHandle, isWorldRebuilding, type KgView } from '../src/client/kg.ts'
import { ok, type Outcome } from '../src/client/outcome.ts'
import type { RequestSpec, Transport } from '../src/client/transport.ts'

/**
 * Records the RequestSpec each method produces. The point of testing against the spec rather than
 * a URL string is that the spec is exactly what the Me app's IPC bridge will forward — if a method
 * is well shaped here, it forwards in one line there.
 */
class RecordingTransport implements Transport {
  readonly sent: RequestSpec[] = []
  constructor(private readonly reply: unknown = {}) {}
  async send<T>(spec: RequestSpec): Promise<Outcome<T>> {
    this.sent.push(spec)
    return ok(this.reply as T)
  }
  get last(): RequestSpec {
    const spec = this.sent.at(-1)
    assert.ok(spec, 'nothing was sent')
    return spec
  }
}

const client = (reply: unknown = {}) => {
  const transport = new RecordingTransport(reply)
  return { kg: new KgClient(transport), transport }
}

describe('KgClient request shaping', () => {
  /* The user tree: the admin one refuses anybody without the admin role, and an editor needs the schema. */
  it('reads the schema from the signed-in user\'s tree', async () => {
    const { kg, transport } = client()
    await kg.schema()
    assert.deepEqual(transport.last, { method: 'GET', path: '/api/v1/kg/schema' })
  })

  it('validates without executing', async () => {
    const { kg, transport } = client()
    await kg.validate('MATCH (n) RETURN n')
    assert.equal(transport.last.method, 'POST')
    assert.equal(transport.last.path, '/api/v1/kg/validate')
    assert.deepEqual(transport.last.body, { cypher: 'MATCH (n) RETURN n' })
  })

  it('gives generation a longer budget than the transport default', async () => {
    const { kg, transport } = client()
    await kg.generate('who do I know')
    assert.equal(transport.last.timeoutMs, 120_000)
  })

  it('gives execution the longest budget — a cold materialize is not interactive-fast', async () => {
    const { kg, transport } = client()
    await kg.execute('MATCH (n) RETURN n')
    assert.equal(transport.last.timeoutMs, 180_000)
  })

  it('sends no mode flags for a plain synchronous execution', async () => {
    const { kg, transport } = client()
    await kg.execute('MATCH (n) RETURN n')
    assert.deepEqual(transport.last.query, {})
  })

  it('names the studio as where a statement was written, only when asked to', async () => {
    const { kg, transport } = client()
    await kg.execute('MATCH (n) RETURN n', { surface: 'studio' })
    assert.deepEqual(transport.last.body, { cypher: 'MATCH (n) RETURN n', surface: 'studio' })
    await kg.execute('MATCH (n) RETURN n')
    assert.deepEqual(transport.last.body, { cypher: 'MATCH (n) RETURN n' })
  })

  it('reads the starter examples and records a dismissal on the signed-in user\'s own surface', async () => {
    const { kg, transport } = client()
    await kg.examples()
    assert.deepEqual(transport.last, { method: 'GET', path: '/api/v1/kg/examples' })
    await kg.setExamplesDismissed(true)
    assert.deepEqual(transport.last, { method: 'PUT', path: '/api/v1/kg/examples/dismissed', body: { dismissed: true } })
  })

  it('asks for a background run', async () => {
    const { kg, transport } = client()
    await kg.execute('MATCH (n) RETURN n', { background: true })
    assert.deepEqual(transport.last.query, { background: true })
  })

  it('asks for a watched run', async () => {
    const { kg, transport } = client()
    await kg.execute('MATCH (n) RETURN n', { waitSeconds: 5 })
    assert.deepEqual(transport.last.query, { waitSeconds: 5 })
  })

  it("sends a view's declared params and the args for them in the body", async () => {
    const { kg, transport } = client()
    await kg.execute('MATCH (n) RETURN n LIMIT $limit', { params: { limit: { type: 'int', default: 10 } }, args: { limit: '5' } })
    assert.deepEqual(transport.last.body, {
      cypher: 'MATCH (n) RETURN n LIMIT $limit',
      params: { limit: { type: 'int', default: 10 } },
      args: { limit: '5' },
    })
    assert.deepEqual(transport.last.query, {})
  })

  it("runs a non-admin caller's query on the user tree, with the same body and budget", async () => {
    const { kg, transport } = client()
    await kg.userExecute('MATCH (n) RETURN n LIMIT $limit', { params: { limit: { type: 'int', default: 10 } }, args: { limit: '5' } })
    assert.deepEqual(transport.last, {
      method: 'POST',
      path: '/api/v1/kg/execute',
      body: {
        cypher: 'MATCH (n) RETURN n LIMIT $limit',
        params: { limit: { type: 'int', default: 10 } },
        args: { limit: '5' },
      },
      timeoutMs: 180_000,
    })
  })

  it('encodes run and view names into the path', async () => {
    const { kg, transport } = client()
    await kg.run('run/with slash')
    assert.equal(transport.last.path, '/api/v1/kg/runs/run%2Fwith%20slash')

    await kg.deleteView('my view')
    assert.equal(transport.last.path, '/api/v1/kg/views/my%20view')
    assert.equal(transport.last.method, 'DELETE')
  })

  it('invokes a view with no arguments as an empty map, not a missing body', async () => {
    const { kg, transport } = client()
    await kg.viewInvocation('top_customers')
    assert.deepEqual(transport.last.body, { args: {} })
  })

  it('answers a parked run', async () => {
    const { kg, transport } = client()
    await kg.answer('r1', 'proceed')
    assert.equal(transport.last.path, '/api/v1/kg/runs/r1/answer')
    assert.deepEqual(transport.last.body, { choice: 'proceed' })
  })
})

describe('the two shapes /execute can answer with', () => {
  it('recognises a background handle', async () => {
    const { kg } = client({ runId: 'bg1', state: 'RUNNING' })
    const outcome = await kg.execute('MATCH (n) RETURN n', { background: true })
    assert.ok(outcome.ok)
    assert.equal(isBackgroundHandle(outcome.value), true)
  })

  it('recognises a finished result', async () => {
    const { kg } = client({
      rowCount: 1,
      apiCalls: 0,
      apiCallLog: [],
      llmCalls: 0,
      llmCallLog: [],
      durationMs: 3,
      error: null,
      cypher: 'MATCH (n) RETURN n',
      rows: [{ n: 'Alice' }],
    })
    const outcome = await kg.execute('MATCH (n) RETURN n')
    assert.ok(outcome.ok)
    assert.equal(isBackgroundHandle(outcome.value), false)
  })

  /*
   * A watched result that has not finished carries a `run` handle and NO rows. The empty array
   * means "not yet", never "the graph has nothing" — the one misreading that turns a slow query
   * into a wrong answer on screen.
   */
  it('a watched result with a run handle is not an empty answer', async () => {
    const { kg } = client({
      rowCount: 0,
      apiCalls: 0,
      apiCallLog: [],
      llmCalls: 0,
      llmCallLog: [],
      durationMs: 5000,
      error: null,
      cypher: 'MATCH (n) RETURN n',
      rows: [],
      run: { runId: 'r9', state: 'RUNNING', poll: '/api/v1/kg/runs/r9' },
    })
    const outcome = await kg.execute('MATCH (n) RETURN n', { waitSeconds: 5 })
    assert.ok(outcome.ok)
    assert.equal(isBackgroundHandle(outcome.value), false)
    const result = outcome.value as { rows: unknown[]; run?: { runId: string } }
    assert.equal(result.rows.length, 0)
    assert.equal(result.run?.runId, 'r9', 'the handle is how a UI knows the rows are not an answer')
  })
})

/*
 * The three operations the surface gained after this client's first snapshot. Added here rather
 * than in a new file because they are the same client — and their absence for a while is exactly
 * the drift the regeneration step exists to catch.
 */
describe('KgClient — the later additions', () => {
  it('refines from the existing cypher rather than regenerating around it', async () => {
    const { kg, transport } = client()
    await kg.refine('MATCH (n) RETURN n', 'only since March')
    assert.equal(transport.last.path, '/api/v1/kg/refine')
    assert.deepEqual(transport.last.body, { cypher: 'MATCH (n) RETURN n', instruction: 'only since March' })
    assert.equal(transport.last.timeoutMs, 120_000)
  })

  it('puts label and property in the PATH, encoded — they are path segments, not query values', async () => {
    const { kg, transport } = client()
    await kg.propertyValues('Person', 'role')
    assert.deepEqual(transport.last, {
      method: 'GET',
      path: '/api/v1/kg/schema/Person/role/values',
    })
  })

  it('encodes a label that would otherwise open a new path segment', async () => {
    const { kg, transport } = client()
    await kg.propertyValues('Odd/Label', 'a b')
    assert.equal(transport.last.path, '/api/v1/kg/schema/Odd%2FLabel/a%20b/values')
  })

  it('runs a view in one call, with the execute budget', async () => {
    const { kg, transport } = client()
    await kg.runView('recent-prs', { since: '2026-03-01' })
    assert.equal(transport.last.path, '/api/v1/kg/views/recent-prs/run')
    assert.deepEqual(transport.last.body, { args: { since: '2026-03-01' } })
    assert.equal(transport.last.timeoutMs, 180_000)
  })

  it('defaults a view run to no arguments rather than omitting the key', async () => {
    const { kg, transport } = client()
    await kg.runView('recent-prs')
    assert.deepEqual(transport.last.body, { args: {} })
  })
})

/*
 * The discriminator between `/execute`'s two success shapes. This has a real incident behind it:
 * the guard used to test for the ABSENCE of `rowCount`, so a perfectly good result that omitted
 * that optional-in-practice field was reported as a background handle and its rows thrown away.
 * The Worlds console showed "the appliance parked this run in the background" over a payload that
 * had the answer in it.
 */
describe('isBackgroundHandle identifies the handle, not the absence of a result', () => {
  it('reads a handle as a handle', () => {
    assert.equal(isBackgroundHandle({ runId: 'r-1', state: 'RUNNING' } as never), true)
  })

  it('reads a full result as a result', () => {
    assert.equal(isBackgroundHandle({ rowCount: 2, rows: [{ a: 1 }, { a: 2 }] } as never), false)
  })

  it('reads a result WITHOUT rowCount as a result — the bug this guard shipped with', () => {
    // The rows are right there. Anything that calls this a handle loses them.
    assert.equal(isBackgroundHandle({ rows: [{ a: 1 }], cypher: 'MATCH (n) RETURN n' } as never), false)
  })

  it('reads an empty result as a result, not a handle', () => {
    assert.equal(isBackgroundHandle({ rows: [], rowCount: 0 } as never), false)
  })
})

/*
 * The appliance refuses its admin tree to anyone without the role, so a client that sent a
 * signed-in user's own query there would be a studio most people cannot use. Every way of running
 * one is checked, because the parked modes were once the exception.
 */
describe('KgClient runs a query outside the admin tree', () => {
  it('sends every kind of run to the one path every signed-in user is answered on', async () => {
    const { kg, transport } = client()
    for (const options of [undefined, { surface: 'studio' }, { background: true }, { waitSeconds: 5 }, { waitSeconds: 0 }] as const) {
      await kg.execute('MATCH (n) RETURN n', options)
      assert.equal(transport.last.path, '/api/v1/kg/execute')
    }
  })

  it('lists and kills the caller\'s runs, and generates, on the same tree', async () => {
    const { kg, transport } = client()
    await kg.runs()
    assert.deepEqual(transport.last, { method: 'GET', path: '/api/v1/kg/runs' })
    await kg.kill('run 1')
    assert.deepEqual(transport.last, { method: 'POST', path: '/api/v1/kg/kill/run%201' })
    await kg.generate('who is overdue')
    assert.equal(transport.last.path, '/api/v1/kg/generate')
  })
})

describe('KgClient captured scopes', () => {
  it('sends captureAs in the body of a synchronous execute', async () => {
    const { kg, transport } = client()
    await kg.execute('MATCH (b:Bill) RETURN b', { captureAs: 'bills' })
    assert.equal(transport.last.path, '/api/v1/kg/execute')
    assert.deepEqual(transport.last.body, { cypher: 'MATCH (b:Bill) RETURN b', captureAs: 'bills' })
    assert.deepEqual(transport.last.query, {})
  })

  it('omits captureAs entirely when not requested — the appliance treats presence as intent', async () => {
    const { kg, transport } = client()
    await kg.execute('MATCH (b:Bill) RETURN b')
    assert.deepEqual(transport.last.body, { cypher: 'MATCH (b:Bill) RETURN b' })
  })

  it('lists, deletes and pins scopes in the signed-in user\'s tree, where their owner is allowed', async () => {
    const { kg, transport } = client()
    await kg.scopes()
    assert.deepEqual(transport.last, { method: 'GET', path: '/api/v1/kg/scopes' })
    await kg.deleteScope('overdue')
    assert.deepEqual(transport.last, { method: 'DELETE', path: '/api/v1/kg/scopes/overdue' })
    await kg.pinScope('overdue')
    assert.deepEqual(transport.last, { method: 'POST', path: '/api/v1/kg/scopes/overdue/pin' })
  })

  it('escapes a scope name in the path', async () => {
    const { kg, transport } = client()
    await kg.deleteScope('a b')
    assert.equal(transport.last.path, '/api/v1/kg/scopes/a%20b')
  })
})

describe('KgClient planning', () => {
  const inputs = { notes: { type: 'text', value: 'Jane says exports fail.' } }

  it('plans on its own route, which cannot run anything', async () => {
    const { kg, transport } = client()
    await kg.plan('MATCH (i:Issue) RETURN i', inputs)
    assert.deepEqual(transport.last, {
      method: 'POST',
      path: '/api/v1/kg/plan',
      body: { goal: 'MATCH (i:Issue) RETURN i', inputs },
      timeoutMs: 30_000,
    })
  })

  it('runs a plan on a separate route, with the execution budget', async () => {
    const { kg, transport } = client()
    await kg.runPlan('MATCH (i:Issue) RETURN i')
    assert.equal(transport.last.path, '/api/v1/kg/plan/run')
    assert.deepEqual(transport.last.body, { goal: 'MATCH (i:Issue) RETURN i', inputs: {} })
    assert.equal(transport.last.timeoutMs, 180_000)
  })

  it('saves a goal view through the views endpoint, with the goal and no cypher', async () => {
    const { kg, transport } = client()
    await kg.saveGoalView({ name: 'UntrackedIssues', goal: 'MATCH (i:Issue) RETURN i' })
    assert.equal(transport.last.path, '/api/v1/kg/views')
    assert.deepEqual(transport.last.body, { name: 'UntrackedIssues', goal: 'MATCH (i:Issue) RETURN i' })
  })

  it('reads goal views as supported only when the listing carries the field', () => {
    const view = { name: 'v', description: '', materialized: false, cypher: 'MATCH (n) RETURN n' } as KgView
    assert.equal(goalViewsSupported([]), false, 'an empty listing says nothing, and is read as not yet')
    assert.equal(goalViewsSupported([view]), false)
    assert.equal(goalViewsSupported([{ ...view, goal: null } as KgView]), true, 'a null goal is still the field')
  })
})

/* A rebuild refusal comes back shaped like a genuine zero — no rows, no error — so only `reason` tells them apart. */
describe('isWorldRebuilding tells a query not run from one that matched nothing', () => {
  it('reads WORLD_REBUILDING as not run', () => {
    assert.equal(isWorldRebuilding({ reason: 'WORLD_REBUILDING' }), true)
  })

  it('reads a genuine zero, and every other reason, as something else', () => {
    assert.equal(isWorldRebuilding({}), false)
    assert.equal(isWorldRebuilding({ reason: 'KILLED' }), false)
    assert.equal(isWorldRebuilding({ reason: 'DISCONNECTED' }), false)
  })
})
