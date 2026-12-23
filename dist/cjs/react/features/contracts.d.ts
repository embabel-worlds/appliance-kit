import type { MarkdownLibraries } from '../../studio-kit/markdown.ts';
import type { MentionableAgent } from './threads/MentionMenu.tsx';
import type { ReactNode } from 'react';
import type { AttachmentRequest, Thread, ThreadMessage, ThreadView } from '../../client/threads.ts';
import type { AgentSuggestion } from '../../client/agentSuggestions.ts';
import type { AgentRun, RunDetail, Upcoming } from '../../client/agentRuns.ts';
import type { AgentProposal } from '../../client/agentReflection.ts';
import type { AgentSlots, Retired } from '../../client/agentAccounts.ts';
import type { HandlerGenerated, HandlerMutationResult, HandlerSaveRequest, HandlersClient } from '../../client/handlers.ts';
import type { ExecuteOptions, KgBackgroundHandle, KgClient, KgPlanAnswer, KgPlanInputs, KgQueryResult, KgSaveGoalViewRequest, KgSaveViewResult } from '../../client/kg.ts';
import type { Agent, AgentStage, AgentVersion, DutyCheck, Halt } from '../../client/agents.ts';
import type { AgentRequest } from '../../client/requests.ts';
import type { CompiledSchedule } from '../../client/cron.ts';
import type { Outcome } from '../../client/outcome.ts';
import type { TourSummary } from '../../client/tours.ts';
import type { VcEvent } from '../../vc/events.ts';
import type { SessionBinding } from '../../vc/session.ts';
export interface FeatureState<T> {
    read(): T | null;
    write(value: T | null): void;
}
export interface AppArtifact {
    name: string;
    /** What the app calls itself — its manifest's title, else its page title. Absent from an older server, or an app that names itself nowhere: then the file name is shown. */
    title?: string | null;
    description?: string | null;
    sizeBytes?: number;
    lastModified?: string | null;
    readOnly?: boolean;
    scope?: string | null;
    url?: string | null;
    iconUrl?: string | null;
}
export interface AppPin {
    key: string;
    name: string;
    title?: string | null;
    scope: string | null;
    url: string;
    missing?: boolean;
    iconUrl?: string | null;
    description?: string | null;
}
export interface PinStore {
    getSnapshot(): AppPin[];
    subscribe(listener: () => void): () => void;
    toggle(pin: AppPin): void;
    reconcile(live: AppPin[]): void;
}
export interface AppsServices {
    listApps(): Promise<Outcome<AppArtifact[]>>;
    /** Runs the apps search query. Every signed-in user searches, so run it with `KgClient.userExecute`, not the admin `execute`. */
    searchApps(cypher: string): Promise<Outcome<KgQueryResult | KgBackgroundHandle>>;
}
export interface AppsHost {
    pins: PinStore;
    selectedAppKey(): string | null;
    subscribeSelection(listener: () => void): () => void;
    openApp(app: AppArtifact | null): void;
    openInNewTab(url: string): void;
}
export interface AppsSurfaceProps {
    services: AppsServices;
    host: AppsHost;
}
export interface PinRailProps {
    services: AppsServices;
    host: AppsHost;
}
export interface InstalledRealm {
    name: string;
    version?: string;
    description?: string;
    url?: string;
}
export interface SuggestedRealm {
    name?: string;
    description?: string;
    source?: string;
    repo?: string;
    url?: string;
    repository?: string;
    installed?: boolean;
    provider?: string;
    metadata?: {
        tags?: unknown;
        author?: string;
        version?: string;
        stars?: string;
    };
}
export interface RealmDirectory {
    providers?: Array<{
        provider?: string;
        realms?: SuggestedRealm[];
    }>;
}
export interface RealmInstallResult {
    detail?: string;
    message?: string;
}
export interface RealmUpdates {
    results?: Array<{
        name?: string;
        behind?: boolean | null;
        detail?: string;
    }>;
}
export interface RealmUpdateResult {
    summary?: string;
    message?: string;
}
export interface RealmUpdateAllResult {
    results?: Array<{
        name?: string;
        status?: string;
        summary?: string;
        message?: string;
    }>;
}
export interface RealmServices {
    listInstalled(): Promise<Outcome<InstalledRealm[]>>;
    listDirectory(): Promise<Outcome<RealmDirectory>>;
    refreshDirectory(): Promise<Outcome<void>>;
    /**
     * @param confirmed the person's explicit yes to a realm whose author calls it experimental. The
     * appliance refuses the first attempt with `needs-confirmation` and its own warning; only someone
     * who has read that may set this. Never pre-set it: a client that always confirms has removed the
     * gate rather than passed it.
     */
    installRealm(repo: string, confirmed?: boolean): Promise<Outcome<RealmInstallResult>>;
    listUpdates(): Promise<Outcome<RealmUpdates>>;
    updateRealm(name: string): Promise<Outcome<RealmUpdateResult>>;
    updateAll(): Promise<Outcome<RealmUpdateAllResult>>;
    /**
     * Runs a `(:Realm)` catalogue query — see `RealmCatalog`, which builds them. Values travel as declared params.
     * Every signed-in user browses realms, so run it with `KgClient.userExecute`, not the admin `execute`.
     */
    searchRealms(cypher: string, options?: ExecuteOptions): Promise<Outcome<KgQueryResult | KgBackgroundHandle>>;
    listTours(): Promise<Outcome<TourSummary[]>>;
}
export interface RealmsHost {
    openTour(id: string): void;
    confirmUpdateAll(): Promise<boolean>;
    /**
     * Asked before installing a realm its author calls experimental, with the appliance's own warning.
     * Omitted, the browser's confirm() asks.
     */
    confirmInstall?(warning: string): Promise<boolean>;
    observability?: ReactNode;
}
export interface RealmsSurfaceProps {
    services: RealmServices;
    host: RealmsHost;
}
export interface Watch {
    id: string;
    lensId: string;
    name: string;
    cron: string | null;
    enabled: boolean;
    delivery: {
        channel: string;
    } | null;
}
export interface WatchRun {
    id: string;
    startedAt?: string;
    completedAt?: string | null;
    status?: string;
    diffId?: string | null;
    errorCode?: string | null;
}
export interface WatchChange {
    kind?: string;
    key?: string;
}
export interface WatchDiff {
    id: string;
    targetRunId?: string;
    changes?: WatchChange[];
}
export interface WatchDelivery {
    id: string;
    diffId?: string;
    channel?: string;
    status?: string;
    attempts?: number;
}
export interface CreateWatchRequest {
    lensId: string;
    name: string;
    params: Record<string, string>;
    cron: string;
    delivery: {
        channel: 'signal';
    };
}
export interface WatchServices {
    list(): Promise<Outcome<Watch[]>>;
    create(request: CreateWatchRequest): Promise<Outcome<Watch>>;
    delete(id: string): Promise<Outcome<void>>;
    run(id: string): Promise<Outcome<void>>;
    runs(id: string): Promise<Outcome<WatchRun[]>>;
    changes(id: string): Promise<Outcome<WatchDiff[]>>;
    deliveries(id: string): Promise<Outcome<WatchDelivery[]>>;
}
export interface ViewsServices {
    /**
     * `kill` and `runs` are what make a running view stoppable. Optional, so a host that predates
     * them still compiles — without `kill` the surface offers no Cancel rather than one that fails.
     */
    kg: Pick<KgClient, 'views' | 'runView' | 'viewInvocation' | 'deleteView' | 'refreshView' | 'execute' | 'saveView'> & Partial<Pick<KgClient, 'schema' | 'kill' | 'runs'>>;
    watches: WatchServices;
    /**
     * The engine's live trace, as Query Studio takes it. Given, a slow run shows the step it is on,
     * and Cancel names the run by the id the trace bound. Omitted, a slow run shows only how long it
     * has been, and Cancel finds the run through `kg.runs`.
     */
    subscribeProgress?(onEvent: (event: VcEvent) => void, signal: AbortSignal): void;
    /**
     * The world's LENSES — judgments composed in code over several queries — run here beside the
     * views. Given, the window has a Lenses mode; omitted (an older host), it shows views only.
     */
    lenses?: LensServices;
}
/** One declared parameter of a lens, as `GET /lenses` lists it. */
export interface LensParamSpec {
    name: string;
    /** Advisory: STRING, INT, DATE, DURATION or BOOLEAN. */
    type?: string;
    label?: string;
    default?: unknown;
    required?: boolean;
}
/** A lens the user can run, as `GET /lenses` lists it. */
export interface LensSummary {
    id: string;
    name: string;
    /** Absent from appliances older than the lens runner. */
    description?: string;
    params?: LensParamSpec[];
}
/**
 * The envelope outcome of a run refused because the world is rebuilding to take in a change (a
 * key stored, a realm installed or refreshed), with error code `WORLD_REBUILDING`. It arrives with
 * status FAILED, yet it is neither EMPTY nor SOURCE_UNAVAILABLE: nothing was fetched from any
 * source, and running it again once the rebuild ends answers it. The error's message says roughly
 * when, in the server's words, and is what a surface shows.
 */
export declare const NOT_READY = "NOT_READY";
/**
 * What running a lens answers — the headless envelope of `POST /lenses/{id}/invoke`, the same one
 * MCP's `lens_open` and an app's `embabel.lenses.invoke` get. `status` is the lifecycle; `outcome`
 * says why the result is what it is, so EMPTY (nothing there) is never read as SOURCE_UNAVAILABLE.
 */
export interface LensEnvelope {
    executionId: string;
    operationId: string;
    status: 'SUCCEEDED' | 'FAILED' | 'RUNNING' | 'WAITING_INPUT' | 'CANCELLED' | string;
    outcome: string;
    outputType?: string | null;
    data?: unknown;
    warnings?: Array<{
        code: string;
        message: string;
    }>;
    error?: {
        code: string;
        message: string;
    } | null;
    metrics?: {
        durationMs?: number;
        externalCalls?: number;
    };
}
export interface LensServices {
    list(): Promise<Outcome<LensSummary[]>>;
    /**
     * Start a run. The host may answer a RUNNING envelope rather than wait for a slow lens (the
     * appliance's `waitSeconds`); its `executionId` is then the run handle [run] polls.
     */
    invoke(id: string, args: Record<string, unknown>): Promise<Outcome<LensEnvelope>>;
    run(runId: string): Promise<Outcome<LensEnvelope>>;
    /** Stop a RUNNING run. Optional: without it the surface offers no Cancel. */
    kill?(runId: string): Promise<Outcome<LensEnvelope>>;
}
export interface HandlerDraft {
    signalType: string;
    view: string;
}
export type SavedViewsDestination = 'open' | 'run' | 'results' | 'schema' | 'watch';
export type LensDestination = 'open' | 'run';
export interface SavedViewsHost {
    selectedView(): string | null;
    subscribeSelection(listener: () => void): () => void;
    navigateToView?(name: string | null, destination: SavedViewsDestination, replace?: boolean): void;
    /**
     * The lens the URL names (`<id>`, `<id>/run`, `<id>/run?since=…`), `''` for the Lenses list with
     * none chosen, or null when the URL is not on lenses. Optional, like [navigateToLens]: a host
     * without them keeps the lens mode out of the URL.
     */
    selectedLens?(): string | null;
    navigateToLens?(id: string | null, destination: LensDestination, replace?: boolean): void;
    onOpenInStudio(cypher: string): void;
    onCreateHandler(draft: HandlerDraft): void;
}
export interface SavedViewsSurfaceProps {
    services: ViewsServices;
    host: SavedViewsHost;
}
export interface SignalType {
    typeName: string;
    fields: string[];
    count: number;
    lastSeen: string;
}
export interface WorldSkill {
    name: string;
    description: string;
}
export interface HandlerStudioServices {
    kg: Pick<KgClient, 'schema'>;
    handlers: Pick<HandlersClient, 'list' | 'open' | 'validate' | 'dryRun' | 'setEnabled' | 'delete'>;
    generateHandler(english: string, current?: string, skills?: string[]): Promise<Outcome<HandlerGenerated>>;
    saveHandler(spec: HandlerSaveRequest): Promise<Outcome<HandlerMutationResult>>;
    gatewayInterfaces(): Promise<Outcome<string>>;
    signalTypes(): Promise<Outcome<SignalType[]>>;
    worldSkills(): Promise<Outcome<WorldSkill[]>>;
    /**
     * The world's agents. Given, and answered, the studio shows each routine at the stage its agent
     * runs it and sends a stage change to the agent instead of offering its own switch. Omitted or
     * unanswered (an appliance older than agents), the studio keeps its own on/off controls.
     */
    listAgents?(): Promise<Outcome<Agent[]>>;
    /**
     * Turn a schedule in words into cron. Given, the save form takes "every weekday at 8" as well as
     * cron; omitted (an older host), it takes cron only and says so.
     */
    compileSchedule?(schedule: string): Promise<Outcome<CompiledSchedule>>;
}
export interface HandlerStudioSurfaceProps {
    services: HandlerStudioServices;
    draft?: HandlerDraft | null;
    onDraftConsumed?(): void;
    /**
     * Open a routine by name, as its row's Open would. `n` distinguishes asking twice for the same
     * routine, which must reopen it: the person may have wandered off to another in between.
     */
    openRequest?: {
        name: string;
        n: number;
    } | null;
    /** Open the agent that holds a routine, where its stage is set. Omitted, the studio names the agent without a way to it. */
    onOpenAgent?(agent: string): void;
}
export interface QueryHistoryEntry {
    cypher: string;
    rows: number | null;
    at: string;
}
export interface KgFill {
    id: string;
    cypher?: string;
    label?: string;
    progress?: {
        state?: string;
        ticks?: number;
        liveCallsTotal?: number;
        lastError?: string | null;
    };
}
export interface FillServices {
    list(): Promise<Outcome<KgFill[]>>;
    create(cypher: string, label: string): Promise<Outcome<KgFill>>;
    delete(id: string): Promise<Outcome<void>>;
}
export interface InteractiveEntry {
    key: number;
    input: string;
    ran?: string;
    tone: 'ok' | 'error' | 'note';
    text: string;
    scope?: string;
}
export type InteractiveBinding = SessionBinding;
export interface InteractiveSessionState {
    entries: InteractiveEntry[];
    bindings: InteractiveBinding[];
    counter: number;
    stages: string[];
    returnClause: string | null;
    inputs: string[];
}
export interface InteractiveHost {
    session: FeatureState<InteractiveSessionState>;
}
export interface QueryStudioServices {
    kg: Pick<KgClient, 'runs' | 'schema' | 'validate' | 'execute' | 'kill' | 'generate' | 'refine' | 'saveView' | 'scopes' | 'pinScope' | 'deleteScope'> & Partial<Pick<KgClient, 'examples' | 'setExamplesDismissed'>>;
    fills: FillServices;
    subscribeProgress(onEvent: (event: VcEvent) => void, signal: AbortSignal): void;
}
export interface QueryStudioHost {
    history: FeatureState<QueryHistoryEntry[]>;
    interactive: InteractiveHost;
}
export interface QueryStudioSurfaceProps {
    services: QueryStudioServices;
    host: QueryStudioHost;
    handedOver?: string | null;
    /** Landed once only when the editor is first created and still empty. */
    initialCypher?: string;
    /** Increment to explicitly apply the same query again after editing it. */
    handoffRevision?: number;
    /** Current editor text, including generated and recalled queries. */
    onCypherChange?(cypher: string): void;
    /**
     * Draws the section controls in the kit's section bar (`.studiotabs`). Omitted, the kit draws its
     * own buttons. A host that draws tabs with its own controls passes one that draws them from
     * `sections`, marks `current` (`aria-selected="true"` on a tab, or `aria-current`), and calls
     * `select`. The kit still decides which section is shown, follows scrolling, scrolls the control
     * for `current` into view in the bar, offers Schema only in a compact window, and returns to Query
     * when the query changes from outside the editor while Schema is shown.
     */
    renderSections?: (parts: QueryStudioSectionsParts) => ReactNode;
}
/**
 * A section of Query Studio's work column. `schema` is the rail (Schema, Scopes, Fills) shown in the
 * work column's place, offered only in a compact window.
 */
export type QueryStudioSectionId = 'query' | 'results' | 'session' | 'schema';
export interface QueryStudioSection {
    id: QueryStudioSectionId;
    /** The kit's own name for it: Query, Results, Interactive or Schema. A host may relabel by `id`. */
    label: string;
    /** A run is in flight (Results only). The kit's own button shows it as "Results ●". */
    live: boolean;
    /**
     * The id of the section's panel, unique to this surface, for a tab's `aria-controls`. Schema's
     * panel is the rail. The kit's own buttons point at it. Made with React's `useId`, so it is the
     * same on the server and the client, and unique within one React root: a page with several roots
     * gives each its own `identifierPrefix`.
     */
    panelId: string;
}
/**
 * What [QueryStudioSurfaceProps.renderSections] is handed.
 *
 * Compact is the host's posture, read from its stylesheet: the surface is compact while
 * `.kit-feature-query` has `--query-compact: 1`, re-read whenever the surface resizes. The kit's
 * own stylesheet never sets it. While the Schema section is current the surface carries
 * `data-schema-open`, and the host's compact layout shows the rail in the work column's place.
 */
export interface QueryStudioSectionsParts {
    /** In order: Query, Results, Interactive, and Schema last while `compact`. */
    sections: QueryStudioSection[];
    /**
     * The section shown. The kit scrolls its control into view in the bar, which may scroll sideways:
     * the control in the bar with `data-studio-pane` set to its id, else the one marked selected
     * (`aria-selected="true"`) or current (`aria-current`), as a tab strip marks its selected tab,
     * while that is the only control in the bar so marked.
     */
    current: QueryStudioSectionId;
    /** Whether the window is compact, and so whether `sections` offers Schema. */
    compact: boolean;
    /**
     * Shows a section, scrolling it into view. An id not in `sections` is ignored, so Schema is
     * ignored while not `compact`.
     */
    select: (id: QueryStudioSectionId) => void;
    /**
     * Counts the times the kit has asked for focus on the control for `current`. It starts at 0 with
     * each mount of the surface, and rises by one when the query changes from outside the editor (an
     * insert from the Schema section, a handoff) while Schema is shown and so returns to Query, in the
     * same draw that makes `current` Query, so focus does not stay on the rail that has just been
     * hidden. It rises only while focus is in the rail or on nothing: focus elsewhere stays. A host focuses its control for `current` when the count rises past the value
     * its controls were first drawn with, never on that first value: a request made before they
     * were drawn is not theirs to answer. This function is called while the surface renders, so the
     * effect that answers belongs in a component it returns, as the kit's own buttons do.
     */
    focusRequest: number;
}
export interface McpProbe {
    status?: number;
}
export interface McpModePayload {
    mode?: string;
    modes?: string[];
}
export interface McpModeMutation {
    message?: string;
}
export interface AgentCredential {
    kind: 'basic' | 'bearer';
    value: string;
    username?: string;
}
export interface AgentConnection {
    client: 'claude' | 'codex';
    baseUrl: string;
    credential: AgentCredential;
}
export interface CodingAgentsServices {
    probeMcp(): Promise<Outcome<McpProbe>>;
    getMcpMode(): Promise<Outcome<McpModePayload>>;
    setMcpMode(mode: string): Promise<Outcome<McpModeMutation>>;
}
export interface CodingAgentsHost {
    initialBaseUrl?: string;
    currentCredential(): AgentCredential | null;
    renderConnection(command: AgentConnection): string;
}
/** The parts of a surface a host may draw in its own title row instead of the kit's. */
export interface SurfaceFrameParts {
    title: ReactNode;
    /** What acts on the whole surface: Refresh, drawn in the kit's own controls. */
    actions: ReactNode;
    /**
     * What Refresh does, for a host that draws its own control instead of `actions` — so a Refresh
     * on a host's title row is that host's button, like every other one there.
     */
    refresh: () => void;
    children: ReactNode;
}
export interface CodingAgentsSurfaceProps {
    services: CodingAgentsServices;
    host: CodingAgentsHost;
    /**
     * Draws the title and actions. Omitted, the surface is a titled panel of its own. A host that
     * already titles the place it shows the surface — a settings pane — passes one that puts
     * `actions` on that title row and does not repeat `title`.
     */
    frame?: (parts: SurfaceFrameParts) => ReactNode;
}
/** One of the caller's keys, as the appliance is willing to describe it after minting. */
export interface ApiKeySummary {
    id: string;
    name: string;
    /** The first characters of the key — enough to recognise a leaked one, never enough to use it. */
    prefix: string;
    createdAt: string;
    lastUsedAt: string | null;
    /** Set for an agent key: the agents it may talk to (`*` for any). It reaches nothing else. Absent on older appliances. */
    agents?: string[] | null;
}
/** The one response that carries the whole secret. The appliance never returns it again. */
export interface MintedApiKey extends Omit<ApiKeySummary, 'lastUsedAt'> {
    key: string;
}
export interface ApiKeysServices {
    listKeys(): Promise<Outcome<ApiKeySummary[]>>;
    /** [agents] mints an agent key: it talks only to those agents (`*` for any) and reaches nothing else. */
    mintKey(name: string, agents?: string[]): Promise<Outcome<MintedApiKey>>;
    revokeKey(id: string): Promise<Outcome<void>>;
}
export interface ApiKeysHost {
    /** The origin a caller will reach, for the usage example. Omitted, the example names a placeholder. */
    initialBaseUrl?: string;
    confirmRevoke(key: ApiKeySummary): Promise<boolean>;
}
export interface ApiKeysSurfaceProps {
    services: ApiKeysServices;
    host: ApiKeysHost;
    /** Draws the title and actions, as for [CodingAgentsSurfaceProps.frame]. Omitted, a titled panel of its own. */
    frame?: (parts: SurfaceFrameParts) => ReactNode;
}
export interface AgentsServices {
    listAgents(): Promise<Outcome<Agent[]>>;
    setStage(name: string, stage: AgentStage, routine?: string): Promise<Outcome<Agent>>;
    sign(name: string): Promise<Outcome<Agent>>;
    versions(name: string): Promise<Outcome<AgentVersion[]>>;
    /** Run a duty's check now. Omitted, the card offers no test run and duties are checked on schedule only. */
    checkDuty?(name: string, duty: string): Promise<Outcome<DutyCheck>>;
    /** The kill switch. All three or none: omitted, the surface offers no way to stop every agent. */
    haltStatus?(): Promise<Outcome<Halt>>;
    halt?(reason: string): Promise<Outcome<Halt>>;
    resume?(): Promise<Outcome<Halt>>;
    /**
     * Suggested colleagues (#1778). All four or none: omitted, the roster shows no suggestions.
     * Adopting is done on the agent's own card; [markAdopted] only settles the suggestion.
     */
    listSuggestions?(): Promise<Outcome<AgentSuggestion[]>>;
    draftSuggestion?(id: string): Promise<Outcome<AgentSuggestion>>;
    markAdopted?(id: string): Promise<Outcome<AgentSuggestion>>;
    dismissSuggestion?(id: string): Promise<Outcome<AgentSuggestion>>;
    /** The agent's runs, and one run with its receipts (#1781). Omitted, the card shows no record. */
    listRuns?(name: string): Promise<Outcome<AgentRun[]>>;
    getRun?(name: string, id: string): Promise<Outcome<RunDetail>>;
    /** What it will do next, and a person's say over one firing. Omitted, the card shows no Upcoming. */
    upcoming?(name: string): Promise<Outcome<Upcoming>>;
    skipFiring?(name: string, job: string, reason: string, until?: string): Promise<Outcome<Upcoming>>;
    runFiringNow?(name: string, job: string): Promise<Outcome<Upcoming>>;
    /** Reflection (#1782): all four or none. Omitted, the card offers no reflection. */
    reflect?(name: string): Promise<Outcome<AgentProposal>>;
    listProposals?(name: string): Promise<Outcome<AgentProposal[]>>;
    adoptProposal?(name: string, id: string): Promise<Outcome<AgentProposal>>;
    dismissProposal?(name: string, id: string): Promise<Outcome<AgentProposal>>;
    /** An agent's own accounts and retiring it (#1783): all four or none. Omitted, the card offers neither. */
    listAccounts?(name: string): Promise<Outcome<AgentSlots>>;
    setAccount?(name: string, secret: string, value: string): Promise<Outcome<AgentSlots>>;
    removeAccount?(name: string, secret: string): Promise<Outcome<AgentSlots>>;
    retire?(name: string, reason: string): Promise<Outcome<Retired>>;
}
export interface AgentsHost {
    /** Open a routine's body for editing. Omitted, routines are read-only on this surface. */
    editRoutine?(routine: string): void;
    /** Ask before signing, because the signed version becomes what runs. Omitted, signing asks nothing. */
    confirmSign?(agent: Agent): Promise<boolean>;
}
export interface AgentsSurfaceProps {
    services: AgentsServices;
    host?: AgentsHost;
    /** An agent to open first, by name. */
    initialAgent?: string;
}
export interface ApprovalsServices {
    listRequests(): Promise<Outcome<AgentRequest[]>>;
    approve(id: string): Promise<Outcome<AgentRequest>>;
    reject(id: string, reason: string): Promise<Outcome<AgentRequest>>;
}
export interface ApprovalsHost {
    /** Open the agent whose routine raised a request. Omitted, the routine is plain text. */
    openAgent?(routine: string): void;
}
export interface ApprovalsSurfaceProps {
    services: ApprovalsServices;
    host?: ApprovalsHost;
    /**
     * A request to single out, by id — the one a notification's link names. Its card is scrolled into
     * view and marked once it has loaded; an id no listed request has marks nothing.
     */
    focusRequest?: string;
}
export interface ThreadsServices {
    listThreads(): Promise<Outcome<Thread[]>>;
    getThread(id: string): Promise<Outcome<ThreadView>>;
    createThread(title: string): Promise<Outcome<Thread>>;
    post(id: string, text: string, attachments: AttachmentRequest[]): Promise<Outcome<ThreadMessage>>;
}
export interface ThreadsHost {
    /** Open an agent's card from its name on a message. Omitted, the name is plain text. */
    openAgent?(name: string): void;
}
export interface ThreadsSurfaceProps {
    services: ThreadsServices;
    host?: ThreadsHost;
    /** A thread to open first, by id. */
    initialThread?: string;
    /**
     * `marked` and `DOMPurify`, for the agent prose in a thread. REQUIRED, and required because it
     * was once optional by omission: a thread rendered its messages as raw text while chat rendered
     * the same words as markdown. A surface that shows what a model wrote has to say how.
     */
    markdown: MarkdownLibraries;
    /**
     * Who can be offered when someone types `@`. The HOST maps its own agent records to this: the
     * kit holds no opinion about when an agent may be talked to, and listing one with a `hint` does
     * not stop it being mentioned — the appliance answers in the thread saying why it would not take
     * part, and that rule lives there, once.
     *
     * Omitted or empty: no menu, and typing `@` behaves as it always did.
     */
    agents?: readonly MentionableAgent[];
    /**
     * `full` (the default) brings the thread LIST and the pane. `pane` brings the pane alone, for a
     * host that already has one list of conversations and does not want a second one beside it —
     * which is how chat absorbs threads instead of competing with them. `pane` needs
     * [ThreadsSurfaceProps.initialThread]: with no list there is nothing to choose from.
     */
    chrome?: 'full' | 'pane';
}
/**
 * What the plan panel calls. `plan` and `runPlan` are `KgClient`'s; a host passes them through.
 * `saveGoalView` is the CAPABILITY as well as the call: pass it only when the appliance stores goal
 * views (`goalViewsSupported` over the views listing says so), and the panel offers no Save without it.
 */
export interface PlanServices {
    plan(goal: string, inputs: KgPlanInputs): Promise<Outcome<KgPlanAnswer>>;
    runPlan(goal: string, inputs: KgPlanInputs): Promise<Outcome<KgPlanAnswer>>;
    saveGoalView?(spec: KgSaveGoalViewRequest): Promise<Outcome<KgSaveViewResult>>;
}
export interface PlanPanelProps {
    services: PlanServices;
    /** The goal as the author has it now, usually the editor's text. The panel re-plans when it settles. */
    goal: string;
    /** How long the goal must be still before it is planned. Defaults to the editor's validation pause. */
    debounceMs?: number;
    /**
     * Put the compiled statement where the author can read and edit it — the host's editor. Omitted,
     * Show compiled shows it in the panel.
     */
    onShowCompiled?(compiled: string): void;
}
//# sourceMappingURL=contracts.d.ts.map