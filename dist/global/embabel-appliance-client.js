"use strict";
var EmbabelApplianceClient = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // src/client/index.ts
  var index_exports = {};
  __export(index_exports, {
    AgentAccountsClient: () => AgentAccountsClient,
    AgentReflectionClient: () => AgentReflectionClient,
    AgentRunsClient: () => AgentRunsClient,
    AgentSuggestionsClient: () => AgentSuggestionsClient,
    AgentsClient: () => AgentsClient,
    ApplianceClient: () => ApplianceClient,
    ConsolePreferencesClient: () => ConsolePreferencesClient,
    CronClient: () => CronClient,
    DEFAULT_INGEST_POLL_MS: () => DEFAULT_INGEST_POLL_MS,
    DEFAULT_INGEST_STALLED_AFTER_MS: () => DEFAULT_INGEST_STALLED_AFTER_MS,
    DEFAULT_INGEST_TIMEOUT_MS: () => DEFAULT_INGEST_TIMEOUT_MS,
    DocumentsClient: () => DocumentsClient,
    HandlersClient: () => HandlersClient,
    HintsClient: () => HintsClient,
    HttpTransport: () => HttpTransport,
    KgClient: () => KgClient,
    PreferenceSync: () => PreferenceSync,
    RealmCatalog: () => RealmCatalog,
    RequestsClient: () => RequestsClient,
    ThreadsClient: () => ThreadsClient,
    ToursClient: () => ToursClient,
    WORLD_LIST_QUERIES: () => QUERIES,
    WORLD_REBUILDING: () => WORLD_REBUILDING,
    WorldLists: () => WorldLists,
    askerOf: () => askerOf,
    basicAuth: () => basicAuth,
    categoriesQuery: () => categoriesQuery,
    classifySource: () => classifySource,
    createSseParser: () => createSseParser,
    expect: () => expect,
    experimentalQuery: () => experimentalQuery,
    followIngest: () => followIngest,
    goalViewsSupported: () => goalViewsSupported,
    isBackgroundHandle: () => isBackgroundHandle,
    isOk: () => isOk,
    isWorldRebuilding: () => isWorldRebuilding,
    newOperationId: () => newOperationId,
    ok: () => ok,
    plainly: () => plainly,
    ranInBackground: () => ranInBackground,
    realmsQuery: () => realmsQuery,
    tagsQuery: () => tagsQuery,
    toRealm: () => toRealm
  });

  // src/client/outcome.ts
  var ok = (value) => ({ ok: true, value });
  var failure = (kind, message, status, body) => {
    const f = { ok: false, kind, message };
    if (status !== void 0) f.status = status;
    if (body !== void 0) f.body = body;
    return f;
  };
  var isOk = (outcome) => outcome.ok;
  function expect(outcome) {
    if (outcome.ok) return outcome.value;
    throw new Error(`${outcome.kind}: ${outcome.message}`);
  }

  // src/client/transport.ts
  function basicAuth(username, password) {
    const encoded = typeof globalThis.btoa === "function" ? globalThis.btoa(`${username}:${password}`) : (
      // Node before the global btoa, and the Electron main process.
      Buffer.from(`${username}:${password}`, "utf8").toString("base64")
    );
    return { Authorization: `Basic ${encoded}` };
  }
  function looksLikeUnmappedRoute(status, body) {
    if (status === 405) return true;
    if (status !== 404) return false;
    if (body === void 0 || body === null || typeof body !== "object") return true;
    const shape = body;
    if (typeof shape["error"] === "string" && !("timestamp" in shape) && !("path" in shape)) {
      return false;
    }
    return "timestamp" in shape || "path" in shape || !("error" in shape);
  }
  var HttpTransport = class {
    baseUrl;
    headers;
    doFetch;
    defaultTimeoutMs;
    constructor(config) {
      this.baseUrl = config.baseUrl.replace(/\/$/, "");
      this.headers = config.headers ?? (() => ({}));
      const injected = config.fetch ?? globalThis.fetch;
      if (typeof injected !== "function") {
        throw new Error("No fetch available: pass one in HttpTransportConfig.fetch");
      }
      this.doFetch = injected.bind(globalThis);
      this.defaultTimeoutMs = config.timeoutMs ?? 3e4;
    }
    url(spec) {
      const query2 = spec.query ?? {};
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(query2)) {
        if (value !== void 0) params.append(key, String(value));
      }
      const search = params.toString();
      return `${this.baseUrl}${spec.path}${search ? `?${search}` : ""}`;
    }
    async send(spec) {
      const controller = new AbortController();
      const timeoutMs = spec.timeoutMs ?? this.defaultTimeoutMs;
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      let response;
      try {
        const init = {
          method: spec.method,
          signal: controller.signal,
          headers: {
            Accept: "application/json",
            // A form writes its own content type, boundary and all — see RequestSpec.form.
            ...spec.body === void 0 || spec.form !== void 0 ? {} : { "Content-Type": "application/json" },
            ...this.headers(),
            ...spec.headers
          }
        };
        if (spec.form !== void 0) init.body = spec.form;
        else if (spec.body !== void 0) init.body = JSON.stringify(spec.body);
        response = await this.doFetch(this.url(spec), init);
      } catch (cause) {
        const aborted = cause instanceof Error && cause.name === "AbortError";
        return failure(
          "unreachable",
          aborted ? spec.timeoutMessage ?? `The appliance did not answer within ${timeoutMs}ms` : `Could not reach the appliance: ${cause instanceof Error ? cause.message : String(cause)}`
        );
      } finally {
        clearTimeout(timer);
      }
      const text3 = await response.text().catch(() => "");
      let body;
      try {
        body = text3.length > 0 ? JSON.parse(text3) : void 0;
      } catch {
        body = void 0;
      }
      if (response.ok) return ok(body);
      if (response.status === 401 || response.status === 403) {
        return failure("unauthorized", serverMessage(body) ?? "Not authorized", response.status, body);
      }
      if (looksLikeUnmappedRoute(response.status, body)) {
        return failure(
          "unsupported",
          `This appliance does not have ${spec.method} ${spec.path} \u2014 it is likely older than this client`,
          response.status,
          body
        );
      }
      if (response.status >= 500) {
        return failure("failed", serverMessage(body) ?? `The appliance failed (${response.status})`, response.status, body);
      }
      return failure("refused", serverMessage(body) ?? `Request refused (${response.status})`, response.status, body);
    }
  };
  function serverMessage(body) {
    if (body !== null && typeof body === "object") {
      const error = body["error"];
      if (typeof error === "string" && error.length > 0) return error;
    }
    return void 0;
  }

  // src/client/sse.ts
  function createSseParser() {
    let buffer = "";
    return {
      push(text3) {
        buffer += text3.replace(/\r\n?/g, "\n");
        const events = [];
        let cut;
        while ((cut = buffer.indexOf("\n\n")) >= 0) {
          const block = buffer.slice(0, cut);
          buffer = buffer.slice(cut + 2);
          let event = "message";
          let id;
          const data = [];
          for (const line of block.split("\n")) {
            if (line.startsWith(":") || line === "") continue;
            const colon = line.indexOf(":");
            const field = colon === -1 ? line : line.slice(0, colon);
            let value = colon === -1 ? "" : line.slice(colon + 1);
            if (value.startsWith(" ")) value = value.slice(1);
            if (field === "event") event = value;
            else if (field === "data") data.push(value);
            else if (field === "id") id = value;
          }
          if (data.length === 0) continue;
          events.push(id === void 0 ? { event, data: data.join("\n") } : { event, data: data.join("\n"), id });
        }
        return events;
      }
    };
  }

  // src/client/kg.ts
  var KG = "/api/v1/kg";
  var TIMEOUTS = {
    execute: 18e4,
    /* A dry run introspects, plans and quotes; it reads the graph for the quote and calls nothing else. */
    plan: 3e4,
    generate: 12e4,
    saveView: 6e4
  };
  function isBackgroundHandle(outcome) {
    return "runId" in outcome && outcome.runId !== void 0;
  }
  var WORLD_REBUILDING = "WORLD_REBUILDING";
  function isWorldRebuilding(result) {
    return result.reason === WORLD_REBUILDING;
  }
  function goalViewsSupported(views) {
    return views.some((view) => Object.prototype.hasOwnProperty.call(view, "goal"));
  }
  var executeBody = (cypher, options) => {
    const body = { cypher };
    if (options.captureAs !== void 0) body["captureAs"] = options.captureAs;
    if (options.params !== void 0) body["params"] = options.params;
    if (options.args !== void 0) body["args"] = options.args;
    if (options.surface !== void 0) body["surface"] = options.surface;
    return body;
  };
  var KgClient = class {
    constructor(transport) {
      this.transport = transport;
    }
    /**
     * Query Studio's starter queries — default-world's, the world's own and each installed realm's —
     * and whether to offer them to the signed-in person without being asked. `show` goes false once
     * they dismiss them, save a view of their own, or write `threshold` queries of their own in the
     * studio (`hiddenBecause` says which). The examples come back either way, for an Examples menu.
     * Any signed-in user may ask, about themselves only.
     */
    examples() {
      return this.transport.send({ method: "GET", path: `${KG}/examples` });
    }
    /**
     * Stop offering the examples to this person (`true`), or offer them again (`false`). Recorded
     * once for the person by the appliance, so another browser or another day does not undo it.
     */
    setExamplesDismissed(dismissed) {
      return this.transport.send({ method: "PUT", path: `${KG}/examples/dismissed`, body: { dismissed } });
    }
    /**
     * The acting user's reachable schema — the SAME snapshot the preflight validates against, so
     * what an editor offers for completion and what validation accepts can never disagree.
     */
    schema() {
      return this.transport.send({ method: "GET", path: `${KG}/schema` });
    }
    /** The strict preflight WITHOUT execution — the editor's as-you-type validator. */
    validate(cypher) {
      return this.transport.send({ method: "POST", path: `${KG}/validate`, body: { cypher } });
    }
    /**
     * Generate cypher and an explanation, without running it. Paired with `execute` so a console can
     * show what will run BEFORE paying for it — a caller that only sees the cypher when the whole
     * run returns looks hung.
     */
    generate(question) {
      return this.transport.send({
        method: "POST",
        path: `${KG}/generate`,
        body: { question },
        timeoutMs: TIMEOUTS.generate
      });
    }
    /**
     * Revise existing cypher per an instruction, without running it — "now only the ones since
     * March". Distinct from {@link generate}, which starts from nothing: the model is given the
     * query it is changing, so an editor's Refine keeps what the author already had rather than
     * regenerating around it.
     */
    refine(cypher, instruction) {
      return this.transport.send({
        method: "POST",
        path: `${KG}/refine`,
        body: { cypher, instruction },
        timeoutMs: TIMEOUTS.generate
      });
    }
    /**
     * The legal values of a property — the closed set, or the fact that it is too wide, or why it
     * cannot be enumerated at all. Three outcomes, and completion must tell them apart: `enumerable:
     * false` means the source cannot be asked, which is NOT an empty set, and `tooMany` present
     * means the domain is real but wider than the property's declared maximum.
     */
    propertyValues(label, property) {
      return this.transport.send({
        method: "GET",
        path: `${KG}/schema/${encodeURIComponent(label)}/${encodeURIComponent(property)}/values`
      });
    }
    /** Answer a natural-language question: generate, then execute, scoped to the acting user. */
    ask(question) {
      return this.transport.send({
        method: "POST",
        path: `${KG}/ask`,
        body: { question },
        timeoutMs: TIMEOUTS.execute
      });
    }
    /**
     * Execute verbatim cypher through the virtual-cypher engine.
     *
     * With `background`, the result is a handle — use {@link isBackgroundHandle} to tell them apart.
     * With `waitSeconds`, a result whose `run` is set means "not yet": its `rows` are empty because
     * the run has not finished, NEVER because the graph is empty.
     */
    execute(cypher, options = {}) {
      const query2 = {};
      if (options.background) query2["background"] = true;
      if (options.waitSeconds !== void 0) query2["waitSeconds"] = options.waitSeconds;
      return this.transport.send({
        method: "POST",
        path: `${KG}/execute`,
        query: query2,
        body: executeBody(cypher, options),
        timeoutMs: TIMEOUTS.execute
      });
    }
    /**
     * {@link execute} for a caller who may not hold the admin role — what a list every signed-in
     * user sees, such as the realm catalogue, must run through. Synchronous only: the answer is
     * always a finished result, never a handle.
     */
    userExecute(cypher, options = {}) {
      return this.transport.send({
        method: "POST",
        path: `${KG}/execute`,
        body: executeBody(cypher, options),
        timeoutMs: TIMEOUTS.execute
      });
    }
    /** The acting user's live captured scopes, newest first. An expired scope is already absent. */
    scopes() {
      return this.transport.send({ method: "GET", path: `${KG}/scopes` });
    }
    /** Delete a captured scope. `deleted: false` is an honest no-op, not an error. */
    deleteScope(name) {
      return this.transport.send({ method: "DELETE", path: `${KG}/scopes/${encodeURIComponent(name)}` });
    }
    /** Pin a captured scope: clear its expiry so it survives until explicitly deleted. */
    pinScope(name) {
      return this.transport.send({ method: "POST", path: `${KG}/scopes/${encodeURIComponent(name)}/pin` });
    }
    /** The acting user's in-flight runs — for a listing, or a kill button. */
    runs() {
      return this.transport.send({ method: "GET", path: `${KG}/runs` });
    }
    /** State and, once settled, the result of a background run. */
    run(runId) {
      return this.transport.send({ method: "GET", path: `${KG}/runs/${encodeURIComponent(runId)}` });
    }
    /** Cancel an in-flight run. Committed graph-cache work survives the kill. */
    kill(runId) {
      return this.transport.send({ method: "POST", path: `${KG}/kill/${encodeURIComponent(runId)}` });
    }
    /** Answer a run parked awaiting input. */
    answer(runId, choice) {
      return this.transport.send({
        method: "POST",
        path: `${KG}/runs/${encodeURIComponent(runId)}/answer`,
        body: { choice }
      });
    }
    /** Saved views across the world and realm tiers, with their cache state. */
    views() {
      return this.transport.send({ method: "GET", path: `${KG}/views` });
    }
    /**
     * Save a query as a named view. The appliance validates and persists it — a console never edits
     * world YAML itself.
     */
    saveView(spec) {
      return this.transport.send({
        method: "POST",
        path: `${KG}/views`,
        body: spec,
        timeoutMs: TIMEOUTS.saveView
      });
    }
    deleteView(name) {
      return this.transport.send({ method: "DELETE", path: `${KG}/views/${encodeURIComponent(name)}` });
    }
    /**
     * The runnable cypher for a saved view invoked with these arguments. Put it in the editable
     * cypher box and run it through `execute`, so a view goes through the same engine as any other
     * query rather than a private path.
     */
    viewInvocation(name, args = {}) {
      return this.transport.send({
        method: "POST",
        path: `${KG}/views/${encodeURIComponent(name)}/invocation`,
        body: { args }
      });
    }
    /**
     * Run a saved view with these arguments and return its rows — the one-call form of
     * {@link viewInvocation} followed by {@link execute}.
     *
     * BOTH ARE WORTH HAVING. This one is for a caller that just wants the answer; the two-step is
     * for a studio, which puts the expanded cypher in an editable box so the author can see what a
     * view actually does and adjust it. Neither is a shortcut for the other.
     */
    runView(name, args = {}) {
      return this.transport.send({
        method: "POST",
        path: `${KG}/views/${encodeURIComponent(name)}/run`,
        body: { args },
        timeoutMs: TIMEOUTS.execute
      });
    }
    /**
     * Plan a goal over the acting user's views and rules WITHOUT running anything: the steps, the one
     * compiled statement and its quote — or why there is no plan (`unreachable`, `tie`, `refused`, each
     * a 200). Safe to call as the goal is typed; the appliance's route for it cannot execute.
     */
    plan(goal, inputs = {}) {
      return this.transport.send({
        method: "POST",
        path: `${KG}/plan`,
        body: { goal, inputs },
        timeoutMs: TIMEOUTS.plan
      });
    }
    /**
     * Plan a goal and run what it compiles to, as the acting user. A separate route from {@link plan}
     * on purpose: running is an act a person chooses, never a side effect of typing.
     */
    runPlan(goal, inputs = {}) {
      return this.transport.send({
        method: "POST",
        path: `${KG}/plan/run`,
        body: { goal, inputs },
        timeoutMs: TIMEOUTS.execute
      });
    }
    /**
     * Save a goal as a named view. Only on an appliance that stores goal views — check with
     * {@link goalViewsSupported} — since an older one refuses a body without `cypher`.
     */
    saveGoalView(spec) {
      return this.transport.send({
        method: "POST",
        path: `${KG}/views`,
        body: spec,
        timeoutMs: TIMEOUTS.saveView
      });
    }
    /** Force-recompute a materialised view's cache now, ignoring its TTL. */
    refreshView(name) {
      return this.transport.send({
        method: "POST",
        path: `${KG}/views/${encodeURIComponent(name)}/refresh`
      });
    }
  };

  // src/client/ingests.ts
  var DEFAULT_INGEST_POLL_MS = 2e3;
  var DEFAULT_INGEST_STALLED_AFTER_MS = 6e5;
  var MAX_BACKOFF_MS = 3e4;
  function pause(ms, signal) {
    return new Promise((resolve) => {
      if (signal?.aborted) return resolve();
      const done = () => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      signal?.addEventListener("abort", done, { once: true });
    });
  }
  var movement = (job) => `${job.state}|${job.updatedAt}|${job.progress?.done ?? ""}/${job.progress?.total ?? ""}|${job.resumes ?? 0}`;
  var jobIsGone = (failure2) => failure2.kind === "unsupported" || failure2.kind === "refused" && failure2.status === 404;
  async function followIngest(id, read, options = {}) {
    const pollMs = options.pollMs ?? DEFAULT_INGEST_POLL_MS;
    const stalledAfterMs = options.stalledAfterMs ?? DEFAULT_INGEST_STALLED_AFTER_MS;
    const { signal, onUpdate } = options;
    let last = null;
    let seen = "";
    let movedAt = Date.now();
    let misses = 0;
    let resumesAtStart = null;
    let resumed = false;
    while (!signal?.aborted) {
      const outcome = await read(id);
      if (signal?.aborted) break;
      if (outcome.ok) {
        misses = 0;
        const job = outcome.value;
        last = job;
        resumesAtStart ??= job.resumes ?? 0;
        if ((job.resumes ?? 0) > resumesAtStart) resumed = true;
        const now = movement(job);
        if (now !== seen) {
          seen = now;
          movedAt = Date.now();
        }
        if (job.state === "succeeded" || job.state === "failed") {
          onUpdate?.({ job, unreachable: null, stalled: false, resumed });
          return { outcome: job.state, job };
        }
        onUpdate?.({ job, unreachable: null, stalled: Date.now() - movedAt >= stalledAfterMs, resumed });
        await pause(pollMs, signal);
      } else if (jobIsGone(outcome)) {
        return { outcome: "lost", id, message: outcome.message, last };
      } else {
        misses += 1;
        onUpdate?.({
          job: last,
          unreachable: outcome,
          stalled: last !== null && Date.now() - movedAt >= stalledAfterMs,
          resumed
        });
        await pause(Math.min(pollMs * 2 ** misses, MAX_BACKOFF_MS), signal);
      }
    }
    return { outcome: "aborted", id, last };
  }

  // src/client/documents.ts
  var DOCS = "/api/v1/documents";
  var ASK_TIMEOUT_MS = 18e4;
  var DEFAULT_INGEST_TIMEOUT_MS = 36e5;
  var INGESTS = `${DOCS}/ingests`;
  var START_INGEST_TIMEOUT_MS = 12e4;
  function duration(ms) {
    if (ms >= 6e4 && ms % 6e4 === 0) return `${ms / 6e4} min`;
    if (ms >= 1e3 && ms % 1e3 === 0) return `${ms / 1e3} s`;
    return `${ms}ms`;
  }
  function ingestTimeoutMessage(timeoutMs) {
    return `The ingest did not finish within ${duration(timeoutMs)}. The appliance may still be queueing or ingesting it and can still complete it \u2014 check the documents list before sending it again.`;
  }
  function uploadForm(filename, bytes, tags) {
    const form = new FormData();
    const blob = bytes instanceof Blob ? bytes : new Blob([bytes]);
    form.append("file", blob, filename);
    for (const tag of tags.filter((t) => t.trim())) form.append("tags", tag.trim());
    return form;
  }
  var DocumentsClient = class {
    constructor(transport, options = {}) {
      this.transport = transport;
      this.ingestTimeoutMs = options.ingestTimeoutMs ?? DEFAULT_INGEST_TIMEOUT_MS;
    }
    ingestTimeoutMs;
    /** Everything ingested, with the chunk total the graph holds for it. */
    list() {
      return this.transport.send({ method: "GET", path: DOCS });
    }
    /**
     * Ingest one file: converted, chunked, embedded, answerable once it lands.
     *
     * BYTES, NOT A `File`. The console has a `File` from an `<input>`; the Me app has an
     * `ArrayBuffer` that crossed an IPC bridge, because no file PATH may cross it and a `File` is not
     * structured-cloneable in the shape that matters. Bytes plus a name is the intersection, so one
     * method serves both rather than the Me app keeping a private upload path.
     */
    upload(filename, bytes, tags = [], options = {}) {
      return this.transport.send({
        method: "POST",
        path: `${DOCS}/upload`,
        form: uploadForm(filename, bytes, tags),
        ...this.ingestDeadline(options)
      });
    }
    /**
     * Start ingesting one file and return at once with the JOB, which {@link followIngest} follows
     * to its end. Prefer this to {@link upload}: it has no deadline to guess, and it says where the
     * document has got.
     *
     * An appliance older than ingest jobs answers `unsupported` — fall back to {@link upload} there.
     */
    startUpload(filename, bytes, tags = []) {
      return this.transport.send({ method: "POST", path: INGESTS, form: uploadForm(filename, bytes, tags), timeoutMs: START_INGEST_TIMEOUT_MS });
    }
    /** {@link startUpload} for a web page: the appliance fetches it as part of the job. */
    startIngestUrl(url, tags = []) {
      return this.transport.send({
        method: "POST",
        path: `${INGESTS}/url`,
        body: { url, tags: tags.filter((t) => t.trim()) },
        timeoutMs: START_INGEST_TIMEOUT_MS
      });
    }
    /**
     * Embed the chunks of an already-ingested document that have no embedding, without re-ingesting
     * it. Answers at once with a JOB, followed like any other ingest; on success the job's
     * `chunksWithoutEmbeddings` says how many are still missing, which is zero when the repair took.
     *
     * A document the caller's world does not hold is `refused` with status 404. An appliance with
     * nothing to embed with is `refused` with status 409; its reason is in the body's `message`.
     */
    startEmbedMissing(uri) {
      return this.transport.send({ method: "POST", path: `${DOCS}/embed-missing`, body: { uri }, timeoutMs: START_INGEST_TIMEOUT_MS });
    }
    /**
     * The caller's ingest jobs, newest first: the ones still running and the ones that ended within
     * the appliance's retention window. This is how a client that was closed mid-batch finds its
     * batch again — the jobs outlive the page that started them.
     *
     * An appliance older than ingest jobs answers `unsupported`.
     */
    listIngests() {
      return this.transport.send({ method: "GET", path: INGESTS });
    }
    /**
     * Where one job has got. A job the appliance does not know — it restarted since, or never had
     * it — is `refused` with status 404, which is what {@link followIngest} reports as `lost`.
     */
    ingestJob(id) {
      return this.transport.send({ method: "GET", path: `${INGESTS}/${encodeURIComponent(id)}` });
    }
    /**
     * Follow a job until the appliance says it ended, or no longer knows it. No deadline: see
     * `ingests.ts` for why, and for what `stalled` does and does not mean.
     */
    followIngest(id, options = {}) {
      return followIngest(id, (job) => this.ingestJob(job), options);
    }
    /**
     * Replace a document's tags, on the document and every chunk, without re-ingesting it. The list
     * REPLACES what was there; an empty list removes every tag. `not_found` when the caller's world
     * holds no document at `uri`.
     */
    setTags(uri, tags) {
      return this.transport.send({ method: "PUT", path: `${DOCS}/tags`, body: { uri, tags } });
    }
    /** Remove a document and everything ingested from it — chunks, figures — from the caller's world. */
    remove(uri) {
      return this.transport.send({ method: "DELETE", path: DOCS, query: { uri } });
    }
    /** Ingest a web page by URL — the appliance fetches and converts it. */
    ingestUrl(url, tags = [], options = {}) {
      return this.transport.send({
        method: "POST",
        path: `${DOCS}/url`,
        body: { url, tags: tags.filter((t) => t.trim()) },
        ...this.ingestDeadline(options)
      });
    }
    ingestDeadline(options) {
      const timeoutMs = options.timeoutMs ?? this.ingestTimeoutMs;
      return { timeoutMs, timeoutMessage: ingestTimeoutMessage(timeoutMs) };
    }
    /**
     * Ask the ingested documents, with citations.
     *
     * `operationId` is how a surface narrates its OWN retrieval. The progress stream
     * (`GET /api/v1/virtual-cypher/events`) is per-USER, so every window of every app signed in as
     * this user sees every event; the appliance echoes this header back on each `retrieval.step`, and
     * a client that supplies one can ignore everything that is not its own. Without it, asking a
     * question in one window narrates into another.
     *
     * Empty strings are dropped rather than sent: `from: ''` is not a filter, and a server that reads
     * it as one would exclude every document.
     */
    ask(request, options = {}) {
      const body = {
        question: request.question,
        history: request.history ?? [],
        answer: true
      };
      if (request.tag) body["tag"] = request.tag;
      if (request.uri) body["uri"] = request.uri;
      if (request.from || request.to) {
        body["window"] = {
          field: request.dateField ?? "modified",
          ...request.from ? { from: request.from } : {},
          ...request.to ? { to: request.to } : {}
        };
      }
      if (request.topK) body["topK"] = request.topK;
      return this.transport.send({
        method: "POST",
        path: `${DOCS}/ask`,
        body,
        headers: options.operationId ? { "X-Embabel-Operation-Id": options.operationId } : void 0,
        timeoutMs: ASK_TIMEOUT_MS
      });
    }
  };
  function newOperationId(prefix = "ask") {
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  // src/client/hints.ts
  var HINTS = "/api/v1/hints";
  var HintsClient = class {
    constructor(transport) {
      this.transport = transport;
    }
    /** Every hint the acting user should see on [surface]. */
    all(surface) {
      return this.transport.send({ method: "GET", path: HINTS, query: surface ? { surface } : {} });
    }
    /**
     * One hint, avoiding [exclude] (recently shown ids) until everything has been seen.
     * The server answers an EMPTY BODY when every hint is excluded — the transport surfaces
     * that as an `undefined` value, and callers show nothing rather than repeating themselves.
     */
    random(exclude = [], surface) {
      const query2 = {};
      if (exclude.length) query2.exclude = exclude.join(",");
      if (surface) query2.surface = surface;
      return this.transport.send({ method: "GET", path: `${HINTS}/random`, query: query2 });
    }
    /** The hints in one category (`hint`, `did-you-know`, `fun-fact`). */
    byCategory(category, surface) {
      const query2 = { category };
      if (surface) query2.surface = surface;
      return this.transport.send({ method: "GET", path: `${HINTS}/category`, query: query2 });
    }
  };

  // src/client/consolePreferences.ts
  var PATH = "/api/v1/profile/console";
  var ConsolePreferencesClient = class {
    constructor(transport) {
      this.transport = transport;
    }
    /** What the appliance holds for the signed-in user's active world; version 0 when nothing. */
    get() {
      return this.transport.send({ method: "GET", path: PATH });
    }
    /** Merge [entries] into what is stored; answers the whole document as stored afterwards. */
    change(entries) {
      return this.transport.send({ method: "PUT", path: PATH, body: { entries } });
    }
  };
  var PreferenceSync = class {
    options;
    key;
    managed;
    now;
    record;
    timer = null;
    sending = Promise.resolve();
    listeners = /* @__PURE__ */ new Set();
    /** True until this user has synced in this browser: there is nothing applied or pending to go on. */
    firstSync;
    /** Whether the appliance has answered a load in this session. */
    loaded = false;
    problem = null;
    constructor(options) {
      this.options = options;
      this.key = `${options.recordKey ?? "embabel.console-preferences"}:${options.user}`;
      this.managed = new Set(options.keys);
      this.now = options.now ?? (() => Date.now());
      const stored = this.readRecord();
      this.firstSync = stored === null;
      this.record = stored ?? { applied: {}, pending: {} };
    }
    /** The front end just wrote [key]; send it shortly. */
    changed(key) {
      if (!this.managed.has(key)) return;
      this.record.pending[key] = Math.max(this.now(), (this.record.pending[key] ?? 0) + 1);
      this.writeRecord();
      if (this.timer !== null) (this.options.clearTimer ?? clearTimeout)(this.timer);
      this.timer = (this.options.setTimer ?? setTimeout)(() => {
        this.timer = null;
        void this.flush();
      }, this.options.debounceMs ?? 800);
    }
    /** Whether a change to [key] is waiting to be sent. */
    isPending(key) {
      return key in this.record.pending;
    }
    subscribe(listener) {
      this.listeners.add(listener);
      return () => this.listeners.delete(listener);
    }
    /**
     * Make this browser's values the appliance's, pending changes kept on top, then send what is
     * pending. With [adoptLocal], a setting the appliance does not hold but this browser does is sent
     * up rather than cleared — the migration of values kept here before the appliance kept them.
     * Listeners hear every key whose value this changed. A failure changes nothing here.
     */
    async load({ adoptLocal = false } = {}) {
      const outcome = await this.options.client.get();
      if (!isOk(outcome)) {
        this.problem = { kind: outcome.kind, message: outcome.message };
        return;
      }
      this.problem = null;
      this.loaded = true;
      const held = outcome.value.entries ?? {};
      const now = this.now();
      const absent = [...this.managed].filter((key) => !(key in held) && !this.isPending(key));
      const adopted = adoptLocal ? absent.filter((key) => this.options.values.read(key) !== void 0) : [];
      adopted.forEach((key) => {
        this.record.pending[key] = now;
      });
      const cleared = absent.filter((key) => !adopted.includes(key) && this.options.values.read(key) !== void 0);
      cleared.forEach((key) => this.options.values.write(key, void 0));
      this.apply(outcome.value, cleared);
      if (Object.keys(this.record.pending).length) await this.flush();
    }
    /** Send every pending change now, rather than after the pause. */
    flush() {
      if (this.timer !== null) {
        ;
        (this.options.clearTimer ?? clearTimeout)(this.timer);
        this.timer = null;
      }
      this.sending = this.sending.then(() => this.send());
      return this.sending;
    }
    async send() {
      const sent = { ...this.record.pending };
      if (!Object.keys(sent).length) return;
      const entries = Object.fromEntries(Object.entries(sent).map(([key, at]) => {
        const value = this.options.values.read(key);
        return [key, { value: value === void 0 ? null : value, at }];
      }));
      const outcome = await this.options.client.change(entries);
      if (!isOk(outcome)) {
        this.problem = { kind: outcome.kind, message: outcome.message };
        return;
      }
      this.problem = null;
      for (const [key, at] of Object.entries(sent)) {
        if (this.record.pending[key] === at) delete this.record.pending[key];
      }
      this.apply(outcome.value, []);
    }
    /** The appliance's entries written into this browser where they are news; [alreadyChanged] joins the report. */
    apply(doc, alreadyChanged) {
      const changed = Object.entries(doc.entries ?? {}).filter(([key]) => this.managed.has(key) && !this.isPending(key)).filter(([key, entry]) => {
        const news = this.record.applied[key] !== entry.at || !sameValue(this.options.values.read(key), entry.value);
        this.record.applied[key] = entry.at;
        if (news && !sameValue(this.options.values.read(key), entry.value)) {
          this.options.values.write(key, entry.value ?? void 0);
          return true;
        }
        return false;
      }).map(([key]) => key);
      this.writeRecord();
      const all = [.../* @__PURE__ */ new Set([...alreadyChanged, ...changed])].sort();
      if (all.length) this.listeners.forEach((listener) => listener(all));
    }
    readRecord() {
      try {
        const raw = this.options.storage.getItem(this.key);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return {
          applied: parsed.applied && typeof parsed.applied === "object" ? parsed.applied : {},
          pending: parsed.pending && typeof parsed.pending === "object" ? parsed.pending : {}
        };
      } catch {
        return null;
      }
    }
    writeRecord() {
      try {
        this.options.storage.setItem(this.key, JSON.stringify(this.record));
      } catch {
      }
    }
  };
  function sameValue(a, b) {
    return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  }

  // src/client/tours.ts
  var TOURS = "/api/v1/tours";
  var ToursClient = class {
    constructor(transport) {
      this.transport = transport;
    }
    /** Every tour this world offers — shipped, realm-contributed and user-saved alike. */
    async all() {
      const outcome = await this.transport.send({ method: "GET", path: TOURS });
      return outcome.ok ? ok(outcome.value.tours ?? []) : outcome;
    }
    /**
     * Is step [index] of [id] already satisfied?
     *
     * Asked when the step is REACHED. A tour changes the world as it walks through it, so a verdict
     * computed when the tour was fetched is an answer about a world that no longer exists.
     *
     * A POST for a read, because [params] — what the tour has collected — are the body, and they are
     * what lets a precondition be about the thing the user just named.
     */
    stepStatus(id, index, params = {}) {
      return this.transport.send({
        method: "POST",
        path: `${TOURS}/${encodeURIComponent(id)}/steps/${index}/status`,
        body: { params }
      });
    }
    /** One tour as the file it would be — what a user hands to somebody else. */
    export(id) {
      return this.transport.send({ method: "GET", path: `${TOURS}/${encodeURIComponent(id)}/export` });
    }
    /**
     * Store a tour file — one somebody exported, or one this surface just recorded.
     *
     * The body is the FILE, not a JSON object: the exchange format and the storage format are the
     * same thing, so a tour that was exported, edited by hand and re-imported is not a second
     * dialect. A name a realm already owns comes back as a `refused` outcome carrying the server's
     * own sentence.
     */
    async import(yaml) {
      const outcome = await this.transport.send({
        method: "POST",
        path: `${TOURS}/import`,
        body: { yaml }
      });
      return outcome.ok ? ok(outcome.value.tours ?? []) : outcome;
    }
    /** Delete a tour this user saved. `deleted: false` for a realm's — it is not theirs to remove. */
    delete(id) {
      return this.transport.send({ method: "DELETE", path: `${TOURS}/${encodeURIComponent(id)}` });
    }
  };

  // src/client/citations.ts
  function classifySource(uri) {
    if (!uri) return { kind: "opaque", label: "unknown source" };
    if (/^https?:\/\//i.test(uri)) {
      let label = uri;
      try {
        const parsed = new URL(uri);
        label = parsed.hostname + parsed.pathname;
      } catch {
      }
      return { kind: "web", label, url: uri };
    }
    if (uri.startsWith("file://")) {
      let containerPath;
      try {
        containerPath = decodeURIComponent(new URL(uri).pathname);
      } catch {
        containerPath = uri.replace(/^file:\/\//, "");
      }
      return { kind: "file", label: containerPath, containerPath };
    }
    return { kind: "opaque", label: uri };
  }

  // src/client/cron.ts
  var CronClient = class {
    constructor(transport) {
      this.transport = transport;
    }
    compileSchedule(schedule) {
      return this.transport.send({ method: "POST", path: "/api/v1/cron/compile-schedule", body: { schedule }, timeoutMs: 6e4 });
    }
  };

  // src/client/agents.ts
  var AGENTS = "/api/v1/agents";
  var HALT = "/api/v1/halt";
  var AgentsClient = class {
    constructor(transport) {
      this.transport = transport;
    }
    list() {
      return this.transport.send({ method: "GET", path: AGENTS });
    }
    get(name) {
      return this.transport.send({ method: "GET", path: `${AGENTS}/${encodeURIComponent(name)}` });
    }
    /** Move an agent, or one routine it holds, on the ladder. Lowering is always allowed. */
    setStage(name, stage, routine) {
      return this.agentOrRefusal(
        this.transport.send({
          method: "POST",
          path: `${AGENTS}/${encodeURIComponent(name)}/stage`,
          body: routine ? { stage, routine } : { stage }
        })
      );
    }
    /** Sign the agent as it stands now, as its next version. */
    sign(name) {
      return this.agentOrRefusal(
        this.transport.send({ method: "POST", path: `${AGENTS}/${encodeURIComponent(name)}/sign`, body: {} })
      );
    }
    /**
     * Check one duty now and run its repair on what it finds. Off duty it only observes, so this is
     * the test run a duty must pass before its agent goes on duty.
     */
    checkDuty(name, duty) {
      return this.transport.send({
        method: "POST",
        path: `${AGENTS}/${encodeURIComponent(name)}/duties/${encodeURIComponent(duty)}/check`,
        body: {}
      });
    }
    /** Whether every agent in the world is stopped. */
    haltStatus() {
      return this.transport.send({ method: "GET", path: HALT });
    }
    /** Stop every agent: nothing runs from the next tick, and a run already going is refused its writes. */
    halt(reason) {
      return this.transport.send({ method: "POST", path: HALT, body: { reason } });
    }
    /** Lift the halt: every agent back at the stage it had. */
    resume() {
      return this.transport.send({ method: "DELETE", path: HALT });
    }
    versions(name) {
      return this.transport.send({ method: "GET", path: `${AGENTS}/${encodeURIComponent(name)}/versions` });
    }
    async agentOrRefusal(pending) {
      const outcome = await pending;
      if (!outcome.ok) {
        const refused = outcome.body?.refused;
        return refused ? failure("refused", refused, outcome.status, outcome.body) : outcome;
      }
      const agent = outcome.value.agent;
      return agent ? { ok: true, value: agent } : failure("refused", outcome.value.refused ?? "Refused", 200, outcome.value);
    }
  };

  // src/client/requests.ts
  function displayName(slug) {
    const words = slug.replace(/[-_]/g, " ").trim();
    return words.charAt(0).toUpperCase() + words.slice(1);
  }
  function askerOf(request, viewer = request.ownerId) {
    if (request.pairedSender) return `A sender paired with ${request.pairedSender.realm}`;
    if (request.raisedBy) {
      if (request.raisedBy === viewer) return "You";
      return request.raisedByName?.trim() || request.raisedBy;
    }
    return displayName(request.agent ?? request.routine);
  }
  var JOINED = "(?![\\p{Default_Ignorable_Code_Point}\\u02B0-\\u036F\\u070F])[" + ["Arabic", "Syriac", "Devanagari", "Bengali", "Gurmukhi", "Gujarati", "Oriya", "Tamil", "Telugu", "Kannada", "Malayalam", "Sinhala", "Khmer", "Myanmar", "Thai", "Lao", "Mongolian"].map((script) => `\\p{scx=${script}}`).join("") + "]";
  var BESIDE = "[\\u200B-\\u200D\\u180B-\\u180F]?";
  var EMOJI = "\\p{Extended_Pictographic}\\p{Emoji_Modifier}?[\\uFE0E\\uFE0F]?";
  var FLAGS = ["gbeng", "gbsct", "gbwls"].map((place) => `\\u{1F3F4}${[...place].map((c) => `\\u{E00${c.charCodeAt(0).toString(16)}}`).join("")}\\u{E007F}`);
  var WRITTEN = [
    ...FLAGS,
    `${EMOJI}(?:\\u200D${EMOJI})*`,
    "[0-9#*]\\uFE0F\\u20E3",
    "\\p{sc=Han}[\\u{E0100}-\\u{E01EF}]",
    `(?:${BESIDE}${JOINED})+${BESIDE}`,
    "\\r\\n"
  ].join("|");
  var UNSEEN = new RegExp(
    `${WRITTEN}|([\\p{Default_Ignorable_Code_Point}\\p{Zl}\\p{Zp}\\u2800\\u070F\\uFFF9-\\uFFFB\\u{13430}-\\u{13441}\\u{1D159}]|(?![\\t\\n])\\p{Cc})`,
    "gu"
  );
  function plainly(text3) {
    return text3.replace(UNSEEN, (kept, unseen) => unseen === void 0 ? kept : `[U+${unseen.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")}]`);
  }
  var REQUESTS = "/api/v1/requests";
  var RequestsClient = class {
    constructor(transport) {
      this.transport = transport;
    }
    list() {
      return this.transport.send({ method: "GET", path: REQUESTS });
    }
    get(id) {
      return this.transport.send({ method: "GET", path: `${REQUESTS}/${encodeURIComponent(id)}` });
    }
    /** Approve: the appliance calls the request's verb as you. */
    approve(id) {
      return this.decide(id, { decision: "approve" });
    }
    /** Reject, saying why. The appliance refuses a rejection without a reason. */
    reject(id, reason) {
      return this.decide(id, { decision: "reject", reason });
    }
    async decide(id, body) {
      const outcome = await this.transport.send({
        method: "POST",
        path: `${REQUESTS}/${encodeURIComponent(id)}/decision`,
        body
      });
      if (!outcome.ok) {
        const refused = outcome.body?.refused;
        return refused ? failure("refused", refused, outcome.status, outcome.body) : outcome;
      }
      const request = outcome.value.request;
      return request ? { ok: true, value: request } : failure("refused", outcome.value.refused ?? "Refused", 200, outcome.value);
    }
  };

  // src/client/threads.ts
  var THREADS = "/api/v1/threads";
  var ThreadsClient = class {
    constructor(transport) {
      this.transport = transport;
    }
    async list() {
      const listed = await this.transport.send({ method: "GET", path: THREADS });
      return listed.ok ? { ok: true, value: listed.value.threads } : listed;
    }
    get(id) {
      return this.transport.send({ method: "GET", path: `${THREADS}/${encodeURIComponent(id)}` });
    }
    create(title) {
      return this.transport.send({ method: "POST", path: THREADS, body: { title } });
    }
    /** Post in a thread. Every agent the text @mentions answers in it, in the background. */
    post(id, text3, attachments = []) {
      return this.transport.send({ method: "POST", path: `${THREADS}/${encodeURIComponent(id)}/messages`, body: { text: text3, attachments } });
    }
  };

  // src/client/agentSuggestions.ts
  var SUGGESTIONS = "/api/v1/agent-suggestions";
  var AgentSuggestionsClient = class {
    constructor(transport) {
      this.transport = transport;
    }
    list() {
      return this.transport.send({ method: "GET", path: SUGGESTIONS });
    }
    /** Write the suggested agent into the world, unsigned and off duty, and see what it would act on. */
    draft(id) {
      return this.decide(id, "draft");
    }
    /** The realm agent it names was taken on from its card: the suggestion is settled. */
    adopted(id) {
      return this.decide(id, "adopted");
    }
    dismiss(id) {
      return this.decide(id, "dismiss");
    }
    async decide(id, decision) {
      const outcome = await this.transport.send({
        method: "POST",
        path: `${SUGGESTIONS}/${encodeURIComponent(id)}/${decision}`,
        body: {}
      });
      if (!outcome.ok) {
        const refused = outcome.body?.refused;
        return refused ? failure("refused", refused, outcome.status, outcome.body) : outcome;
      }
      const suggestion = outcome.value.suggestion;
      return suggestion ? { ok: true, value: suggestion } : failure("refused", outcome.value.refused ?? "Refused", 200, outcome.value);
    }
  };

  // src/client/agentRuns.ts
  var AGENTS2 = "/api/v1/agents";
  var AgentRunsClient = class {
    constructor(transport) {
      this.transport = transport;
    }
    runs(name, limit) {
      return this.transport.send({
        method: "GET",
        path: `${AGENTS2}/${encodeURIComponent(name)}/runs`,
        ...limit ? { query: { limit: String(limit) } } : {}
      });
    }
    run(name, id) {
      return this.transport.send({ method: "GET", path: `${AGENTS2}/${encodeURIComponent(name)}/runs/${encodeURIComponent(id)}` });
    }
    upcoming(name) {
      return this.transport.send({ method: "GET", path: `${AGENTS2}/${encodeURIComponent(name)}/upcoming` });
    }
    /** Skip the next firing of [job], or postpone it to [until]. */
    skip(name, job, reason, until) {
      return this.change(name, "skip", until ? { job, reason, until } : { job, reason });
    }
    runNow(name, job) {
      return this.change(name, "run", { job });
    }
    verifyReceipts() {
      return this.transport.send({ method: "GET", path: "/api/v1/receipts/verify" });
    }
    async change(name, act, body) {
      const outcome = await this.transport.send({
        method: "POST",
        path: `${AGENTS2}/${encodeURIComponent(name)}/upcoming/${act}`,
        body
      });
      if (!outcome.ok) {
        const refused = outcome.body?.refused;
        return refused ? failure("refused", refused, outcome.status, outcome.body) : outcome;
      }
      const upcoming = outcome.value.upcoming;
      return upcoming ? { ok: true, value: upcoming } : failure("refused", outcome.value.refused ?? "Refused", 200, outcome.value);
    }
  };

  // src/client/agentReflection.ts
  var AGENTS3 = "/api/v1/agents";
  var AgentReflectionClient = class {
    constructor(transport) {
      this.transport = transport;
    }
    reflect(name) {
      return this.decide(`${AGENTS3}/${encodeURIComponent(name)}/reflect`);
    }
    proposals(name) {
      return this.transport.send({ method: "GET", path: `${AGENTS3}/${encodeURIComponent(name)}/proposals` });
    }
    adopt(name, id) {
      return this.decide(`${AGENTS3}/${encodeURIComponent(name)}/proposals/${encodeURIComponent(id)}/adopt`);
    }
    dismiss(name, id) {
      return this.decide(`${AGENTS3}/${encodeURIComponent(name)}/proposals/${encodeURIComponent(id)}/dismiss`);
    }
    async decide(path) {
      const outcome = await this.transport.send({ method: "POST", path, body: {} });
      if (!outcome.ok) {
        const refused = outcome.body?.refused;
        return refused ? failure("refused", refused, outcome.status, outcome.body) : outcome;
      }
      const proposal = outcome.value.proposal;
      return proposal ? { ok: true, value: proposal } : failure("refused", outcome.value.refused ?? "Refused", 200, outcome.value);
    }
  };

  // src/client/agentAccounts.ts
  var AGENTS4 = "/api/v1/agents";
  var AgentAccountsClient = class {
    constructor(transport) {
      this.transport = transport;
    }
    list(name) {
      return this.transport.send({ method: "GET", path: `${AGENTS4}/${encodeURIComponent(name)}/accounts` });
    }
    set(name, secret, value) {
      return this.transport.send({
        method: "PUT",
        path: `${AGENTS4}/${encodeURIComponent(name)}/accounts/${encodeURIComponent(secret)}`,
        body: { value }
      });
    }
    remove(name, secret) {
      return this.transport.send({ method: "DELETE", path: `${AGENTS4}/${encodeURIComponent(name)}/accounts/${encodeURIComponent(secret)}` });
    }
    retire(name, reason) {
      return this.transport.send({ method: "POST", path: `${AGENTS4}/${encodeURIComponent(name)}/retire`, body: { reason } });
    }
  };

  // src/client/worldLists.ts
  var QUERIES = {
    skippedApis: "MATCH (me:AssistantUser)-[:HAS_CONFIG]->(a:ConfigSkippedApi) RETURN a.name AS name, a.reason AS reason, a.unlockedBy AS unlockedBy ORDER BY name",
    signalTypes: "MATCH (me:AssistantUser)-[:HAS_CONFIG]->(s:ConfigSignalType) RETURN s.typeName AS typeName, s.fields AS fields, s.count AS count, s.lastSeen AS lastSeen ORDER BY typeName",
    skills: "MATCH (me:AssistantUser)-[:HAS_CONFIG]->(s:ConfigSkill) RETURN s.name AS name, s.description AS description ORDER BY name",
    watches: "MATCH (me:AssistantUser)-[:HAS_CONFIG]->(w:ConfigWatch) RETURN w.id AS id, w.name AS name, w.subject AS subject, w.schedule AS schedule, w.channel AS channel, w.enabled AS enabled ORDER BY name",
    documentTags: "MATCH (d:Document) UNWIND d.tags AS tag RETURN tag, count(DISTINCT d) AS documents ORDER BY documents DESC, tag",
    agentHolding: "MATCH (me:AssistantUser)-[:HAS_AGENT]->(a:Agent)-[:HOLDS]->(r:Routine) WHERE r.name = $routine RETURN a.name AS agent LIMIT 1"
  };
  var text = (v) => typeof v === "string" ? v : v == null ? "" : String(v);
  var count = (v) => Number(v ?? 0) || 0;
  function rowsOf(outcome, what) {
    if (!outcome.ok) return outcome;
    const value = outcome.value;
    if (!("rows" in value)) return failure("failed", `${what} is still running in the background`, void 0, { background: true });
    if (value.error) return failure("refused", `${what}: ${value.error}`);
    return ok(value.rows ?? []);
  }
  var WorldLists = class {
    constructor(run) {
      this.run = run;
    }
    async rows(what, cypher, options) {
      return rowsOf(await this.run(cypher, options), what);
    }
    async skippedApis() {
      const r = await this.rows("Listing skipped APIs", QUERIES.skippedApis);
      return r.ok ? ok(r.value.map((x) => ({ name: text(x["name"]), reason: text(x["reason"]), unlockedBy: text(x["unlockedBy"]) }))) : r;
    }
    async signalTypes() {
      const r = await this.rows("Listing signal types", QUERIES.signalTypes);
      const fields = (v) => Array.isArray(v) ? v.map(text).filter(Boolean) : text(v).split(",").map((f) => f.trim()).filter(Boolean);
      return r.ok ? ok(r.value.map((x) => ({ typeName: text(x["typeName"]), fields: fields(x["fields"]), count: count(x["count"]), lastSeen: text(x["lastSeen"]) }))) : r;
    }
    async skills() {
      const r = await this.rows("Listing skills", QUERIES.skills);
      return r.ok ? ok(r.value.map((x) => ({ name: text(x["name"]), description: text(x["description"]) }))) : r;
    }
    async watches() {
      const r = await this.rows("Listing watches", QUERIES.watches);
      return r.ok ? ok(r.value.map((x) => ({
        id: text(x["id"]),
        lensId: text(x["subject"]),
        name: text(x["name"]),
        cron: text(x["schedule"]) || null,
        enabled: x["enabled"] === true,
        delivery: text(x["channel"]) ? { channel: text(x["channel"]) } : null
      }))) : r;
    }
    async documentTags() {
      const r = await this.rows("Listing document tags", QUERIES.documentTags);
      return r.ok ? ok(r.value.map((x) => ({ tag: text(x["tag"]), documents: count(x["documents"]) })).filter((t) => t.tag)) : r;
    }
    /** The agent that holds [routine], or null when none does. */
    async agentHolding(routine) {
      const params = {
        routine: { type: "string", default: "", description: "The routine whose agent is wanted" }
      };
      const r = await this.rows("Finding the agent that holds a routine", QUERIES.agentHolding, { params, args: { routine } });
      return r.ok ? ok(text(r.value[0]?.["agent"]) || null) : r;
    }
  };

  // src/client/realmCatalog.ts
  var ROW = `r.name AS name, r.description AS description, r.installed AS installed, r.version AS version,
  r.latestVersion AS latestVersion, r.author AS author, r.provider AS provider, r.maturity AS maturity,
  r.tags AS tags, r.url AS url, r.source AS source, r.problems AS problems, r.missingSources AS missingSources,
  r.category AS category, r.categoryLabel AS categoryLabel, r.categoryIcon AS categoryIcon`;
  var HAYSTACK = "toLower(r.name + ' ' + r.description + ' ' + r.author + ' ' + reduce(s = '', t IN r.tags | s + ' ' + t))";
  var string = (description) => ({ type: "string", default: "", description });
  function where(filter, except = []) {
    const clauses = [];
    const params = {};
    const args = {};
    if (filter.show === "installed") clauses.push("r.installed");
    if (filter.show === "available") clauses.push("NOT r.installed");
    if (!filter.experimental && !except.includes("experimental")) clauses.push("(r.installed OR r.maturity <> 'experimental')");
    const category = filter.category?.trim();
    if (category && !except.includes("category")) {
      clauses.push("r.category = $category");
      params["category"] = string("The category every listed realm is in");
      args["category"] = category;
    }
    const tag = filter.tag?.trim();
    if (tag && !except.includes("tag")) {
      clauses.push("$tag IN r.tags");
      params["tag"] = string("A tag every listed realm carries");
      args["tag"] = tag;
    }
    const words = filter.words?.trim();
    if (words) {
      clauses.push(`all(w IN split(toLower($words), ' ') WHERE w = '' OR ${HAYSTACK} CONTAINS w)`);
      params["words"] = string("Words every listed realm mentions");
      args["words"] = words;
    }
    const meaning = filter.meaning?.trim();
    if (meaning) {
      clauses.push("ai.relevant(r, $meaning)");
      params["meaning"] = string("What the person is looking for, judged by meaning");
      args["meaning"] = meaning;
    }
    return { clauses, ...Object.keys(params).length ? { params, args } : {} };
  }
  function query(head, filter, tail, except, extra = []) {
    const { clauses, ...options } = where(filter, except);
    const all = [...clauses, ...extra];
    return { cypher: `${head}${all.length ? ` WHERE ${all.join(" AND ")}` : ""} ${tail}`, options };
  }
  function realmsQuery(filter) {
    return query("MATCH (r:Realm)", filter, `RETURN ${ROW} ORDER BY installed DESC, name`);
  }
  function tagsQuery(filter) {
    return query("MATCH (r:Realm)", filter, "UNWIND r.tags AS tag RETURN tag, count(*) AS realms ORDER BY realms DESC, tag", ["tag"]);
  }
  function categoriesQuery(filter) {
    return query(
      "MATCH (r:Realm)",
      filter,
      "RETURN r.category AS category, r.categoryLabel AS label, r.categoryIcon AS icon, count(*) AS realms ORDER BY realms DESC, label",
      ["category"]
    );
  }
  function experimentalQuery(filter) {
    return query("MATCH (r:Realm)", filter, "RETURN count(r) AS hidden", ["experimental"], ["NOT r.installed", "r.maturity = 'experimental'"]);
  }
  var text2 = (v) => typeof v === "string" ? v : v == null ? "" : String(v);
  var texts = (v) => Array.isArray(v) ? v.map(text2).filter(Boolean) : [];
  function toRealm(row) {
    return {
      name: text2(row["name"]),
      description: text2(row["description"]),
      installed: row["installed"] === true,
      version: text2(row["version"]),
      latestVersion: text2(row["latestVersion"]),
      author: text2(row["author"]),
      provider: text2(row["provider"]),
      maturity: text2(row["maturity"]).toLowerCase(),
      category: text2(row["category"]),
      categoryLabel: text2(row["categoryLabel"]),
      categoryIcon: text2(row["categoryIcon"]),
      tags: texts(row["tags"]),
      url: text2(row["url"]),
      source: text2(row["source"]),
      problems: Number(row["problems"] ?? 0) || 0,
      missingSources: texts(row["missingSources"])
    };
  }
  function rowsOf2(outcome, what) {
    if (!outcome.ok) return outcome;
    const value = outcome.value;
    if (!("rows" in value)) return failure("failed", `${what} is still running in the background`, void 0, { background: true });
    if (value.error) return failure("refused", `${what}: ${value.error}`);
    return ok(value.rows ?? []);
  }
  var ranInBackground = (outcome) => !outcome.ok && outcome.body?.background === true;
  var RealmCatalog = class {
    constructor(run) {
      this.run = run;
    }
    async realms(filter) {
      const q = realmsQuery(filter);
      const rows = rowsOf2(await this.run(q.cypher, q.options), "Listing realms");
      return rows.ok ? ok(rows.value.map(toRealm)) : rows;
    }
    async tags(filter) {
      const q = tagsQuery(filter);
      const rows = rowsOf2(await this.run(q.cypher, q.options), "Counting realm tags");
      return rows.ok ? ok(rows.value.map((r) => ({ tag: text2(r["tag"]), realms: Number(r["realms"] ?? 0) || 0 })).filter((t) => t.tag)) : rows;
    }
    async categories(filter) {
      const q = categoriesQuery(filter);
      const rows = rowsOf2(await this.run(q.cypher, q.options), "Counting realm categories");
      if (!rows.ok) return rows;
      return ok(rows.value.map((r) => ({
        id: text2(r["category"]),
        label: text2(r["label"]),
        icon: text2(r["icon"]),
        realms: Number(r["realms"] ?? 0) || 0
      })));
    }
    async hiddenExperimental(filter) {
      if (filter.experimental) return ok(0);
      const q = experimentalQuery(filter);
      const rows = rowsOf2(await this.run(q.cypher, q.options), "Counting experimental realms");
      return rows.ok ? ok(Number(rows.value[0]?.["hidden"] ?? 0) || 0) : rows;
    }
  };

  // src/client/handlers.ts
  var HANDLERS = "/api/v1/handlers";
  var TIMEOUTS2 = {
    dryRun: 18e4,
    generate: 12e4,
    save: 6e4
  };
  var HandlersClient = class {
    constructor(transport) {
      this.transport = transport;
    }
    /** The user's own handlers, plus realm-shipped ones they have not adopted. */
    list() {
      return this.transport.send({ method: "POST", path: `${HANDLERS}/list`, body: {} });
    }
    /** One handler's source and triggers, for round-tripping open → edit → save. */
    open(name) {
      return this.transport.send({
        method: "POST",
        path: `${HANDLERS}/open`,
        query: { name },
        body: {}
      });
    }
    /**
     * The `tsc` gate WITHOUT saving or running — the editor's as-you-type verdict, and the same gate
     * the save path enforces, so "valid here" and "rejected there" can never disagree.
     *
     * Two booleans come back and they mean different things: `ok` is whether the check ran, `valid`
     * is its verdict. Validation is best-effort server-side (a missing sandbox skips it), so a
     * caller that reads only `valid` cannot tell "it compiles" from "nothing checked it".
     */
    validate(source) {
      return this.transport.send({ method: "POST", path: `${HANDLERS}/validate`, body: { source } });
    }
    /**
     * English → handler source, with the compiler's verdict on what came back. With `current`, the
     * English is a CHANGE to that source — the round-trip an editor's Refine drives.
     */
    generate(english, current) {
      return this.transport.send({
        method: "POST",
        path: `${HANDLERS}/generate`,
        body: current === void 0 ? { english } : { english, current },
        timeoutMs: TIMEOUTS2.generate
      });
    }
    /**
     * Run a handler OBSERVE-ONLY on the appliance, against a real recent signal of `signalType` (or
     * a cron tick when nothing matches), or against `sample` when the event has not been received
     * yet.
     *
     * Read `ranAgainst` rather than assuming: a signal type with nothing on record falls back to a
     * cron tick, so reporting the REQUESTED type would tell an author their handler ran against an
     * event it never saw.
     */
    dryRun(source, signalType, sample) {
      const body = { source };
      if (signalType) body["signalType"] = signalType;
      if (sample) body["sample"] = sample;
      return this.transport.send({
        method: "POST",
        path: `${HANDLERS}/dry-run`,
        body,
        timeoutMs: TIMEOUTS2.dryRun
      });
    }
    /**
     * Create or update a handler. The appliance type-checks before persisting, so a false `ok` means
     * the code was rejected, not that the request failed — `message` is the compiler's own words.
     */
    save(spec) {
      return this.transport.send({
        method: "POST",
        path: `${HANDLERS}/save`,
        body: spec,
        timeoutMs: TIMEOUTS2.save
      });
    }
    /** Delete a user-authored handler. A realm-shipped one can only be disabled. */
    delete(name) {
      return this.transport.send({
        method: "POST",
        path: `${HANDLERS}/delete`,
        query: { name },
        body: {}
      });
    }
    /** Enable (or, for a realm handler, adopt) — or disable. Until this is true, a handler never fires. */
    setEnabled(name, enabled) {
      return this.transport.send({
        method: "POST",
        path: `${HANDLERS}/set-enabled`,
        query: { name, enabled },
        body: {}
      });
    }
    /**
     * Set a per-user cron schedule, or clear it with a blank. The response echoes what was STORED,
     * not what was sent — the blank-to-null coercion happens server-side, and a client that trusted
     * its own input would show a schedule that is not in force.
     */
    setSchedule(name, schedule) {
      return this.transport.send({
        method: "POST",
        path: `${HANDLERS}/set-schedule`,
        query: { name, schedule },
        body: {}
      });
    }
  };

  // src/client/index.ts
  var ApplianceClient = class _ApplianceClient {
    constructor(transport, options = {}) {
      this.transport = transport;
      this.kg = new KgClient(transport);
      this.agents = new AgentsClient(transport);
      this.requests = new RequestsClient(transport);
      this.threads = new ThreadsClient(transport);
      this.agentSuggestions = new AgentSuggestionsClient(transport);
      this.agentRuns = new AgentRunsClient(transport);
      this.agentReflection = new AgentReflectionClient(transport);
      this.agentAccounts = new AgentAccountsClient(transport);
      this.cron = new CronClient(transport);
      this.handlers = new HandlersClient(transport);
      this.documents = new DocumentsClient(transport, options.documents);
      this.hints = new HintsClient(transport);
      this.consolePreferences = new ConsolePreferencesClient(transport);
      this.tours = new ToursClient(transport);
    }
    kg;
    agents;
    requests;
    threads;
    agentSuggestions;
    agentRuns;
    agentReflection;
    agentAccounts;
    cron;
    handlers;
    documents;
    hints;
    consolePreferences;
    tours;
    /** The console's configuration: relative URLs, same origin, ambient credentials. */
    static sameOrigin(config = {}, options = {}) {
      return new _ApplianceClient(new HttpTransport({ ...config, baseUrl: "" }), options);
    }
    /** The Me main process's configuration: an explicit appliance URL and its credential. */
    static forAppliance(config, options = {}) {
      return new _ApplianceClient(new HttpTransport(config), options);
    }
  };
  return __toCommonJS(index_exports);
})();
