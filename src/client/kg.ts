import type { components } from './generated/openapi.ts'
import type { Outcome } from './outcome.ts'
import type { Transport } from './transport.ts'

/*
 * THE VIRTUAL-CYPHER SURFACE, AS NAMED CAPABILITIES.
 *
 * Shaped as methods rather than as URLs on purpose. The Me app's renderer cannot make HTTP calls
 * at all — it reaches the appliance only through a narrow preload bridge — so the thing that has
 * to cross that boundary is a fixed set of named operations. `schema()` forwards over IPC in one
 * line; `get('/api/v1/admin/kg/schema')` would hand the renderer a URL builder and, with it, the
 * ability to call anything.
 *
 * Every type below comes from `src/generated/openapi.ts`, which is generated from the snapshot
 * `OpenApiKgContractTest` guards in the assistant repo. Nothing here is hand-typed, so these
 * cannot drift from the server without that test failing first.
 */

type Schemas = components['schemas']

export type KgSchema = Schemas['KgSchemaResponse']
export type KgQueryResult = Schemas['KgQueryResult']
export type KgValidation = Schemas['KgValidationResponse']
export type KgGenerated = Schemas['KgGenerateResponse']
export type KgBackgroundHandle = Schemas['KgBackgroundHandle']
export type KgRunState = Schemas['KgRunState']
export type KgInFlightRun = Schemas['KgInFlightRun']
export type KgKillResult = Schemas['KgKillResponse']
export type KgAnswerAccepted = Schemas['KgAnswerAccepted']
/*
 * `goal` as the server sends it: present on every view from a server that has goal views, and null
 * for one declared by its Cypher. The server declares it nullable, but the OpenAPI 3.1 document it
 * publishes drops `nullable`, so the generated type says a non-null string — which every Cypher view
 * contradicts.
 */
export type KgView = Omit<Schemas['ViewDebugInfo'], 'goal'> & { goal?: string | null }
export type KgViewParamSpec = Schemas['ViewParamSpec']
export type KgSaveViewRequest = Schemas['KgSaveViewRequest']
export type KgSaveViewResult = Schemas['KgSaveViewResponse']
export type KgViewInvocation = Schemas['KgViewInvocationResponse']
export type KgDeleteViewResult = Schemas['KgDeleteViewResponse']
export type KgRefreshViewResult = Schemas['KgRefreshViewResponse']
export type KgPropertyValues = Schemas['KgPropertyValuesResponse']
export type KgScopeInfo = Schemas['KgScopeInfo']
export type KgScopeList = Schemas['KgScopeListResponse']
export type KgScopeDeleteResult = Schemas['KgScopeDeleteResponse']
export type KgPlanAnswer = Schemas['PlanAnswer']
export type KgPlanStep = Schemas['PlanAnswerStep']
export type KgPlanInput = Schemas['KgPlanInput']
export type KgQueryExamples = Schemas['QueryExamplesResponse']
export type KgQueryExample = Schemas['QueryExampleView']

/** A plan's inputs by name: `{notes: {type: 'text', value: '…'}}`, or a spine label and one entity's key. */
export type KgPlanInputs = Record<string, KgPlanInput>

/*
 * A view whose body is a GOAL rather than Cypher (embabel/me#3380, step 2): the appliance plans it,
 * writes the compiled query back, and runs that. Hand-typed because the guarded surface this file is
 * generated from does not carry the field yet; when it does, this becomes an alias of
 * `KgSaveViewRequest` like every other type here.
 */
export interface KgSaveGoalViewRequest {
  name: string
  goal: string
  description?: string
}

/** The owner's answer to a run that parked awaiting input. */
export type KgRunChoice = 'proceed' | 'narrow' | 'background' | 'cancel'

const KG = '/api/v1/admin/kg'

/*
 * The signed-in user's twin of `KG`. The admin tree answers 403 to anyone without the admin role;
 * this one runs the same engine, scoped the same way, for every signed-in user — synchronously
 * only, since a parked run's links point back into the admin tree.
 */
const USER_KG = '/api/v1/kg/studio'

/**
 * Generation and execution are not interactive-fast. A cold extract or aggregate materializes on
 * first traversal, so a 30s default would time out calls that were going to succeed.
 */
const TIMEOUTS = {
  execute: 180_000,
  /* A dry run introspects, plans and quotes; it reads the graph for the quote and calls nothing else. */
  plan: 30_000,
  generate: 120_000,
  saveView: 60_000,
} as const

/**
 * Runtime guard for the one operation with two success shapes: a finished result, or a handle.
 *
 * IDENTIFIES THE HANDLE POSITIVELY, by the `runId` only a handle carries. It used to test for the
 * ABSENCE of `rowCount`, which is a different question and the wrong one: `rowCount` is documented
 * as required on a result but is not always sent, and every consumer of the older clients defends
 * with `rowCount ?? rows.length` for exactly that reason. A result that omitted it was therefore
 * read as a background handle, and its rows — sitting right there in the payload — were discarded
 * while the caller reported the run as parked.
 *
 * A missing OPTIONAL field must never be what tells two shapes apart. `runId` is required on the
 * handle and absent from the result, so it is the one field that answers this question.
 */
export function isBackgroundHandle(
  outcome: KgQueryResult | KgBackgroundHandle,
): outcome is KgBackgroundHandle {
  return 'runId' in outcome && (outcome as KgBackgroundHandle).runId !== undefined
}

/**
 * The `reason` of a query that was NOT RUN because the world is rebuilding to take in a change — a
 * key stored, a realm installed or refreshed (embabel/worlds#4387). The query waits for the rebuild
 * and refuses only when the rebuild outlasts that wait, so this is rare and short-lived.
 *
 * It comes back 200 with no rows, no warnings and no error, exactly like a genuine zero, so a
 * caller that does not branch on it reports "0 rows" — the one thing it must not say. It is not an
 * empty answer and not a source failure: nothing was fetched from anywhere, and asking again once
 * the rebuild ends answers it. The `hint` is the engine's sentence, which says roughly when; show
 * it as written. The public envelope (lenses, `/views/{id}/invoke`) carries the same refusal as
 * outcome `NOT_READY` with error code `WORLD_REBUILDING`.
 */
export const WORLD_REBUILDING = 'WORLD_REBUILDING'

/** True when [result] was not run because its world is rebuilding — see [WORLD_REBUILDING]. */
export function isWorldRebuilding(result: Pick<KgQueryResult, 'reason'>): boolean {
  return result.reason === WORLD_REBUILDING
}

export interface ExecuteOptions {
  /** Return a handle immediately instead of waiting. Poll `run()`, or answer it if it parks. */
  background?: boolean
  /** Watch for at most this long, then take a handle. Ignored when `background` is set. */
  waitSeconds?: number
  /**
   * Capture the result set as this named scope — a REPL binding a later statement references as
   * `(x:` + backtick + `$name` + backtick + `)`. Synchronous mode only: the appliance answers
   * 400 when combined with `background` or `waitSeconds`, because a parked run has no result set
   * to freeze yet. The result's `capturedScope` carries what froze.
   */
  captureAs?: string
  /**
   * Declared parameters for the cypher, as a view declares them. With these, each `$name` is
   * substituted from `args` merged over its default, exactly as when a saved view runs — how a
   * view's edited body runs before it is saved. A bad argument is a 400 naming the param.
   */
  params?: Record<string, KgViewParamSpec>
  /** Arguments for `params`. A blank value means not supplied, so the default applies. */
  args?: Record<string, unknown>
  /**
   * Where the statement was written, for the appliance's query log: `studio` for a query somebody
   * wrote in Query Studio's editor. The log cannot tell those from the statements other callers run,
   * and the count of them is what retires the studio's starter examples. Any other value is a 400.
   */
  surface?: 'studio'
}

/** What {@link KgClient.userExecute} takes: everything but the background modes. */
export type UserExecuteOptions = Omit<ExecuteOptions, 'background' | 'waitSeconds'>

/**
 * Whether this appliance stores goal views. A server that knows the `goal` field lists it on every
 * view, `null` where a view has a Cypher body, so its presence on the listing is the fact; nothing here
 * infers it from a version. An empty listing says nothing either way, and is read as "not yet".
 */
export function goalViewsSupported(views: KgView[]): boolean {
  return views.some((view) => Object.prototype.hasOwnProperty.call(view, 'goal'))
}

const executeBody = (cypher: string, options: UserExecuteOptions): Record<string, unknown> => {
  const body: Record<string, unknown> = { cypher }
  if (options.captureAs !== undefined) body['captureAs'] = options.captureAs
  if (options.params !== undefined) body['params'] = options.params
  if (options.args !== undefined) body['args'] = options.args
  if (options.surface !== undefined) body['surface'] = options.surface
  return body
}

export class KgClient {
  constructor(private readonly transport: Transport) {}

  /**
   * Query Studio's starter queries — default-world's, the world's own and each installed realm's —
   * and whether to offer them to the signed-in person without being asked. `show` goes false once
   * they dismiss them, save a view of their own, or write `threshold` queries of their own in the
   * studio (`hiddenBecause` says which). The examples come back either way, for an Examples menu.
   * Any signed-in user may ask, about themselves only.
   */
  examples(): Promise<Outcome<KgQueryExamples>> {
    return this.transport.send({ method: 'GET', path: `${USER_KG}/examples` })
  }

  /**
   * Stop offering the examples to this person (`true`), or offer them again (`false`). Recorded
   * once for the person by the appliance, so another browser or another day does not undo it.
   */
  setExamplesDismissed(dismissed: boolean): Promise<Outcome<KgQueryExamples>> {
    return this.transport.send({ method: 'PUT', path: `${USER_KG}/examples/dismissed`, body: { dismissed } })
  }

  /**
   * The acting user's reachable schema — the SAME snapshot the preflight validates against, so
   * what an editor offers for completion and what validation accepts can never disagree.
   */
  schema(): Promise<Outcome<KgSchema>> {
    return this.transport.send({ method: 'GET', path: `${KG}/schema` })
  }

  /** The strict preflight WITHOUT execution — the editor's as-you-type validator. */
  validate(cypher: string): Promise<Outcome<KgValidation>> {
    return this.transport.send({ method: 'POST', path: `${KG}/validate`, body: { cypher } })
  }

  /**
   * Generate cypher and an explanation, without running it. Paired with `execute` so a console can
   * show what will run BEFORE paying for it — a caller that only sees the cypher when the whole
   * run returns looks hung.
   */
  generate(question: string): Promise<Outcome<KgGenerated>> {
    return this.transport.send({
      method: 'POST',
      path: `${KG}/generate`,
      body: { question },
      timeoutMs: TIMEOUTS.generate,
    })
  }

  /**
   * Revise existing cypher per an instruction, without running it — "now only the ones since
   * March". Distinct from {@link generate}, which starts from nothing: the model is given the
   * query it is changing, so an editor's Refine keeps what the author already had rather than
   * regenerating around it.
   */
  refine(cypher: string, instruction: string): Promise<Outcome<KgGenerated>> {
    return this.transport.send({
      method: 'POST',
      path: `${KG}/refine`,
      body: { cypher, instruction },
      timeoutMs: TIMEOUTS.generate,
    })
  }

  /**
   * The legal values of a property — the closed set, or the fact that it is too wide, or why it
   * cannot be enumerated at all. Three outcomes, and completion must tell them apart: `enumerable:
   * false` means the source cannot be asked, which is NOT an empty set, and `tooMany` present
   * means the domain is real but wider than the property's declared maximum.
   */
  propertyValues(label: string, property: string): Promise<Outcome<KgPropertyValues>> {
    return this.transport.send({
      method: 'GET',
      path: `${KG}/schema/${encodeURIComponent(label)}/${encodeURIComponent(property)}/values`,
    })
  }

  /** Answer a natural-language question: generate, then execute, scoped to the acting user. */
  ask(question: string): Promise<Outcome<KgQueryResult>> {
    return this.transport.send({
      method: 'POST',
      path: `${KG}/ask`,
      body: { question },
      timeoutMs: TIMEOUTS.execute,
    })
  }

  /**
   * Execute verbatim cypher through the virtual-cypher engine.
   *
   * With `background`, the result is a handle — use {@link isBackgroundHandle} to tell them apart.
   * With `waitSeconds`, a result whose `run` is set means "not yet": its `rows` are empty because
   * the run has not finished, NEVER because the graph is empty.
   */
  execute(cypher: string, options: ExecuteOptions = {}): Promise<Outcome<KgQueryResult | KgBackgroundHandle>> {
    const query: Record<string, string | number | boolean | undefined> = {}
    if (options.background) query['background'] = true
    if (options.waitSeconds !== undefined) query['waitSeconds'] = options.waitSeconds
    return this.transport.send({
      method: 'POST',
      path: `${KG}/execute`,
      query,
      body: executeBody(cypher, options),
      timeoutMs: TIMEOUTS.execute,
    })
  }

  /**
   * {@link execute} for a caller who may not hold the admin role — what a list every signed-in
   * user sees, such as the realm catalogue, must run through. Synchronous only: the answer is
   * always a finished result, never a handle.
   */
  userExecute(cypher: string, options: UserExecuteOptions = {}): Promise<Outcome<KgQueryResult>> {
    return this.transport.send({
      method: 'POST',
      path: `${USER_KG}/execute`,
      body: executeBody(cypher, options),
      timeoutMs: TIMEOUTS.execute,
    })
  }

  /** The acting user's live captured scopes, newest first. An expired scope is already absent. */
  scopes(): Promise<Outcome<KgScopeList>> {
    return this.transport.send({ method: 'GET', path: `${KG}/scopes` })
  }

  /** Delete a captured scope. `deleted: false` is an honest no-op, not an error. */
  deleteScope(name: string): Promise<Outcome<KgScopeDeleteResult>> {
    return this.transport.send({ method: 'DELETE', path: `${KG}/scopes/${encodeURIComponent(name)}` })
  }

  /** Pin a captured scope: clear its expiry so it survives until explicitly deleted. */
  pinScope(name: string): Promise<Outcome<KgScopeInfo>> {
    return this.transport.send({ method: 'POST', path: `${KG}/scopes/${encodeURIComponent(name)}/pin` })
  }

  /** The acting user's in-flight runs — for a listing, or a kill button. */
  runs(): Promise<Outcome<KgInFlightRun[]>> {
    return this.transport.send({ method: 'GET', path: `${KG}/runs` })
  }

  /** State and, once settled, the result of a background run. */
  run(runId: string): Promise<Outcome<KgRunState>> {
    return this.transport.send({ method: 'GET', path: `${KG}/runs/${encodeURIComponent(runId)}` })
  }

  /** Cancel an in-flight run. Committed graph-cache work survives the kill. */
  kill(runId: string): Promise<Outcome<KgKillResult>> {
    return this.transport.send({ method: 'POST', path: `${KG}/kill/${encodeURIComponent(runId)}` })
  }

  /** Answer a run parked awaiting input. */
  answer(runId: string, choice: KgRunChoice): Promise<Outcome<KgAnswerAccepted>> {
    return this.transport.send({
      method: 'POST',
      path: `${KG}/runs/${encodeURIComponent(runId)}/answer`,
      body: { choice },
    })
  }

  /** Saved views across the world and realm tiers, with their cache state. */
  views(): Promise<Outcome<KgView[]>> {
    return this.transport.send({ method: 'GET', path: `${KG}/views` })
  }

  /**
   * Save a query as a named view. The appliance validates and persists it — a console never edits
   * world YAML itself.
   */
  saveView(spec: KgSaveViewRequest): Promise<Outcome<KgSaveViewResult>> {
    return this.transport.send({
      method: 'POST',
      path: `${KG}/views`,
      body: spec,
      timeoutMs: TIMEOUTS.saveView,
    })
  }

  deleteView(name: string): Promise<Outcome<KgDeleteViewResult>> {
    return this.transport.send({ method: 'DELETE', path: `${KG}/views/${encodeURIComponent(name)}` })
  }

  /**
   * The runnable cypher for a saved view invoked with these arguments. Put it in the editable
   * cypher box and run it through `execute`, so a view goes through the same engine as any other
   * query rather than a private path.
   */
  viewInvocation(name: string, args: Record<string, unknown> = {}): Promise<Outcome<KgViewInvocation>> {
    return this.transport.send({
      method: 'POST',
      path: `${KG}/views/${encodeURIComponent(name)}/invocation`,
      body: { args },
    })
  }

  /**
   * Run a saved view with these arguments and return its rows — the one-call form of
   * {@link viewInvocation} followed by {@link execute}.
   *
   * BOTH ARE WORTH HAVING. This one is for a caller that just wants the answer; the two-step is
   * for a studio, which puts the expanded cypher in an editable box so the author can see what a
   * view actually does and adjust it. Neither is a shortcut for the other.
   */
  runView(name: string, args: Record<string, unknown> = {}): Promise<Outcome<KgQueryResult>> {
    return this.transport.send({
      method: 'POST',
      path: `${KG}/views/${encodeURIComponent(name)}/run`,
      body: { args },
      timeoutMs: TIMEOUTS.execute,
    })
  }

  /**
   * Plan a goal over the acting user's views and rules WITHOUT running anything: the steps, the one
   * compiled statement and its quote — or why there is no plan (`unreachable`, `tie`, `refused`, each
   * a 200). Safe to call as the goal is typed; the appliance's route for it cannot execute.
   */
  plan(goal: string, inputs: KgPlanInputs = {}): Promise<Outcome<KgPlanAnswer>> {
    return this.transport.send({
      method: 'POST',
      path: `${KG}/plan`,
      body: { goal, inputs },
      timeoutMs: TIMEOUTS.plan,
    })
  }

  /**
   * Plan a goal and run what it compiles to, as the acting user. A separate route from {@link plan}
   * on purpose: running is an act a person chooses, never a side effect of typing.
   */
  runPlan(goal: string, inputs: KgPlanInputs = {}): Promise<Outcome<KgPlanAnswer>> {
    return this.transport.send({
      method: 'POST',
      path: `${KG}/plan/run`,
      body: { goal, inputs },
      timeoutMs: TIMEOUTS.execute,
    })
  }

  /**
   * Save a goal as a named view. Only on an appliance that stores goal views — check with
   * {@link goalViewsSupported} — since an older one refuses a body without `cypher`.
   */
  saveGoalView(spec: KgSaveGoalViewRequest): Promise<Outcome<KgSaveViewResult>> {
    return this.transport.send({
      method: 'POST',
      path: `${KG}/views`,
      body: spec,
      timeoutMs: TIMEOUTS.saveView,
    })
  }

  /** Force-recompute a materialised view's cache now, ignoring its TTL. */
  refreshView(name: string): Promise<Outcome<KgRefreshViewResult>> {
    return this.transport.send({
      method: 'POST',
      path: `${KG}/views/${encodeURIComponent(name)}/refresh`,
    })
  }
}
