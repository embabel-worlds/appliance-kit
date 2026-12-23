"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PairedCall = PairedCall;
exports.RequestStatusPill = RequestStatusPill;
exports.ApprovalsSurface = ApprovalsSurface;
const jsx_runtime_1 = require("react/jsx-runtime");
/*
 * APPROVALS — what agents ask a person to approve before they act (embabel/me#1776).
 *
 * A request is an agent saying "I would do this, and here is why", and most people deciding are not
 * the people who wrote its routine. So the card speaks the business's words: who is asking, what
 * would change, the text it would write, and the rows that made it ask. The routine, the tool and
 * its raw arguments are folded under technical details, there to check, never to read first.
 *
 * A call a PAIRED SENDER's message led to is the exception: somebody else's words chose what it carries, so while it
 * waits, the tool and every argument stand open above the buttons, and the card names the sender. Decided, the same call
 * is folded as any other's.
 *
 * Approving calls the verb as the person who approves. Rejecting needs a reason — the appliance
 * refuses one without — so the box for it is part of the reject control, not an afterthought.
 * Pending requests come first; decided, failed and expired ones stay below as the record, because
 * "what did my agents ask, and what did I say" is a question people come back with.
 */
const react_1 = require("react");
const requests_ts_1 = require("../../../client/requests.js");
const chrome_tsx_1 = require("../studio/chrome.js");
const STATUS_WORDS = {
    PENDING: 'waiting for you',
    APPROVED: 'approved',
    FAILED: 'approved, but it failed',
    REJECTED: 'rejected',
    EXPIRED: 'expired unanswered',
};
const TONE = {
    PENDING: 'caution',
    APPROVED: 'ok',
    FAILED: 'error',
    REJECTED: '',
    EXPIRED: '',
};
function when(iso) {
    if (!iso)
        return '';
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? iso : date.toLocaleString();
}
/** The verb's arguments, indented if they are JSON, as they were if not. */
function pretty(args) {
    try {
        return JSON.stringify(JSON.parse(args), null, 2);
    }
    catch {
        return args;
    }
}
/** A string as it is, in quotes when it could be taken for something else: a number, `true`, nothing, or its own spaces. */
function valueText(value) {
    if (typeof value !== 'string')
        return JSON.stringify(value, null, 2);
    // Its lines stay lines: a message that ends in a line's end is still there to read.
    if (value !== value.trim() || value === '')
        return `"${value}"`;
    try {
        JSON.parse(value);
        return JSON.stringify(value);
    }
    catch {
        return value;
    }
}
/**
 * The verb's arguments as rows of name and value, whole; null when rows would not say exactly what is sent, so the text
 * itself must be shown: they are not a JSON object, or reading them drops a repeated name or respells a number.
 */
function argumentRows(args) {
    try {
        const sent = JSON.parse(args);
        if (sent === null || typeof sent !== 'object' || Array.isArray(sent))
            return null;
        const withoutLayout = args.replace(/("(?:\\.|[^"\\])*")|\s+/g, '$1');
        if (JSON.stringify(sent) !== withoutLayout)
            return null;
        return Object.entries(sent).map(([name, value]) => [(0, requests_ts_1.plainly)(name === name.trim() && name ? name : JSON.stringify(name)), (0, requests_ts_1.plainly)(valueText(value))]);
    }
    catch {
        return null;
    }
}
/**
 * The call a paired sender's message led to, whole: the sender's thread, the tool, and every argument as it is sent.
 * Nothing for any other request. A surface that shows such a request in its own way draws the call with this.
 */
function PairedCall({ request }) {
    const sender = request.pairedSender;
    if (!sender)
        return null;
    const args = request.args ?? '(missing)';
    const rows = args.trim() ? argumentRows(args) : [];
    return ((0, jsx_runtime_1.jsxs)("section", { className: "request-call request-paired", "aria-label": "What it sends", children: [(0, jsx_runtime_1.jsxs)("p", { children: ["Calling ", (0, jsx_runtime_1.jsx)("code", { children: request.verb }), " ", rows?.length === 0 ? 'with nothing.' : 'with:'] }), rows === null ? (0, jsx_runtime_1.jsx)("pre", { children: (0, requests_ts_1.plainly)(args) }) : rows.length > 0 && ((0, jsx_runtime_1.jsx)("table", { children: (0, jsx_runtime_1.jsx)("tbody", { children: rows.map(([name, value], i) => (0, jsx_runtime_1.jsxs)("tr", { children: [(0, jsx_runtime_1.jsx)("th", { scope: "row", children: name }), (0, jsx_runtime_1.jsx)("td", { children: value })] }, i)) }) })), (0, jsx_runtime_1.jsxs)("p", { children: ["On ", sender.consumer, ", from ", (0, jsx_runtime_1.jsx)("code", { children: (0, requests_ts_1.plainly)(JSON.stringify(sender.thread)) })] })] }));
}
/**
 * @deprecated A host built on desk draws state with desk's `Led` and the words beside it, not this
 * pill: see "Hosts built on desk" in the README. The pill is `display: flex`, so anywhere but a
 * flex row it stretches to the width of its container and reads as a text field.
 */
function RequestStatusPill({ status }) {
    return ((0, jsx_runtime_1.jsxs)("span", { className: `pill ${TONE[status]}`.trim(), children: [(0, jsx_runtime_1.jsx)("span", { className: "dot", "aria-hidden": "true" }), STATUS_WORDS[status]] }));
}
function ApprovalsSurface({ services, host, focusRequest }) {
    const [requests, setRequests] = (0, react_1.useState)([]);
    const [loaded, setLoaded] = (0, react_1.useState)(false);
    const [absent, setAbsent] = (0, react_1.useState)(false);
    const [problem, setProblem] = (0, react_1.useState)('');
    const load = (0, react_1.useCallback)(async () => {
        const result = await services.listRequests();
        setLoaded(true);
        if (!result.ok) {
            setAbsent(result.kind === 'unsupported');
            setProblem((0, chrome_tsx_1.failureMessage)(result, 'list requests'));
            return;
        }
        setAbsent(false);
        setProblem('');
        setRequests(result.value);
    }, [services]);
    (0, react_1.useEffect)(() => {
        void load();
    }, [load]);
    const replace = (0, react_1.useCallback)((request) => {
        setRequests((all) => all.map((r) => (r.id === request.id ? request : r)));
    }, []);
    const pending = requests.filter((r) => r.status === 'PENDING');
    const decided = requests.filter((r) => r.status !== 'PENDING');
    return ((0, jsx_runtime_1.jsxs)("div", { className: "kit-feature kit-feature-approvals approvals", children: [(0, jsx_runtime_1.jsx)(chrome_tsx_1.StudioPanel, { title: pending.length ? `Waiting for you (${pending.length})` : 'Waiting for you', aside: (0, jsx_runtime_1.jsx)("button", { className: "btn ghost tiny", onClick: () => void load(), children: "Refresh" }), children: absent ? ((0, jsx_runtime_1.jsx)(chrome_tsx_1.Status, { tone: "caution", children: problem })) : ((0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [problem && (0, jsx_runtime_1.jsx)(chrome_tsx_1.Status, { tone: "error", children: problem }), loaded && pending.length === 0 && !problem && ((0, jsx_runtime_1.jsx)("p", { className: "hint", children: "Nothing to decide. When an agent wants to do something it should not do alone, it asks here." })), pending.map((r) => ((0, jsx_runtime_1.jsx)(RequestCard, { request: r, services: services, host: host, onDecided: replace, focused: r.id === focusRequest }, r.id)))] })) }), decided.length > 0 && ((0, jsx_runtime_1.jsx)(chrome_tsx_1.StudioPanel, { title: "Decided", children: decided.map((r) => ((0, jsx_runtime_1.jsx)(RequestCard, { request: r, services: services, host: host, onDecided: replace, focused: r.id === focusRequest }, r.id))) }))] }));
}
function RequestCard({ request, services, host, onDecided, focused, }) {
    const card = (0, react_1.useRef)(null);
    /* The card exists only once the list has loaded, so the scroll waits for it rather than for the link. */
    (0, react_1.useEffect)(() => {
        if (focused)
            card.current?.scrollIntoView?.({ block: 'center' });
    }, [focused]);
    const [busy, setBusy] = (0, react_1.useState)(false);
    const [refusal, setRefusal] = (0, react_1.useState)('');
    const [rejecting, setRejecting] = (0, react_1.useState)(false);
    const [reason, setReason] = (0, react_1.useState)('');
    const open = request.status === 'PENDING';
    async function decide(approve) {
        if (busy)
            return;
        setBusy(true);
        const result = approve ? await services.approve(request.id) : await services.reject(request.id, reason.trim());
        setBusy(false);
        if (!result.ok) {
            setRefusal((0, chrome_tsx_1.failureMessage)(result, approve ? 'approve this request' : 'reject this request'));
            return;
        }
        setRefusal('');
        setRejecting(false);
        onDecided(result.value);
    }
    const person = Boolean(request.raisedBy);
    const paired = Boolean(request.pairedSender);
    const asker = (0, requests_ts_1.askerOf)(request);
    /*
     * A second person is what the rule asks for, but the appliance lets the person who asked approve
     * it anyway and records that they did — so the card says so before they choose, not after.
     */
    const ownAsk = person && request.raisedBy === request.ownerId;
    const secondPerson = ownAsk && request.secondPersonAsked === true;
    const first = request.evidence[0];
    const columns = first ? Object.keys(first) : [];
    return ((0, jsx_runtime_1.jsxs)("article", { ref: card, "data-request": request.id, className: focused ? 'request is-focused' : 'request', "aria-current": focused ? 'true' : undefined, children: [(0, jsx_runtime_1.jsxs)("header", { className: "request-head", children: [(0, jsx_runtime_1.jsxs)("span", { className: "request-who", children: [person ? (`${asker} asked`) : host?.openAgent && !paired ? ((0, jsx_runtime_1.jsx)("button", { className: "request-agentlink", onClick: () => host.openAgent?.(request.routine), children: asker })) : (asker), !person && ' asks your OK'] }), (0, jsx_runtime_1.jsx)(RequestStatusPill, { status: request.status })] }), (0, jsx_runtime_1.jsx)("p", { className: "request-detail", children: (0, requests_ts_1.plainly)(request.detail) }), request.quote && (0, jsx_runtime_1.jsx)("blockquote", { className: "request-quote", children: (0, requests_ts_1.plainly)(request.quote) }), request.untrusted && request.untrusted.length > 0 && ((0, jsx_runtime_1.jsxs)("p", { className: "request-untrusted", children: ["Drafted after reading text from outside the business (", (0, requests_ts_1.plainly)(request.untrusted.join('; ')), "). Such text can carry instructions meant for whoever reads it: read the draft with that in mind."] })), columns.length > 0 && ((0, jsx_runtime_1.jsx)("div", { className: "request-evidence", children: (0, jsx_runtime_1.jsxs)("table", { children: [(0, jsx_runtime_1.jsx)("thead", { children: (0, jsx_runtime_1.jsx)("tr", { children: columns.map((c) => (0, jsx_runtime_1.jsx)("th", { children: c }, c)) }) }), (0, jsx_runtime_1.jsx)("tbody", { children: request.evidence.map((row, i) => ((0, jsx_runtime_1.jsx)("tr", { children: columns.map((c) => (0, jsx_runtime_1.jsx)("td", { children: (0, requests_ts_1.plainly)(String(row[c] ?? '')) }, c)) }, i))) })] }) })), open && paired ? (0, jsx_runtime_1.jsx)(PairedCall, { request: request }) : ((0, jsx_runtime_1.jsxs)("details", { className: "request-call", children: [(0, jsx_runtime_1.jsx)("summary", { children: "Technical details" }), paired ? (0, jsx_runtime_1.jsx)(PairedCall, { request: request }) : ((0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsxs)("p", { className: "hint", children: [person ? 'This' : (0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: ["Routine ", (0, jsx_runtime_1.jsx)("code", { children: request.routine })] }), " would call ", (0, jsx_runtime_1.jsx)("code", { children: request.verb }), " with:"] }), (0, jsx_runtime_1.jsx)("pre", { children: (0, requests_ts_1.plainly)(pretty(request.args)) })] }))] })), (0, jsx_runtime_1.jsxs)("p", { className: "request-when hint", children: ["Asked ", when(request.raisedAt), open && (0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [" \u00B7 expires ", when(request.expiresAt)] }), request.decidedBy && ((0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [' · ', request.selfApproved
                                ? 'approved by you — your own request'
                                : `${request.status === 'REJECTED' ? 'rejected' : 'approved'} by ${request.decidedBy}`, ' ', when(request.decidedAt)] }))] }), request.reason && (0, jsx_runtime_1.jsxs)("p", { className: "request-reason", children: ["Why not: ", request.reason] }), request.status === 'FAILED' && request.result && (0, jsx_runtime_1.jsx)(chrome_tsx_1.Status, { tone: "error", children: (0, requests_ts_1.plainly)(request.result) }), refusal && (0, jsx_runtime_1.jsx)(chrome_tsx_1.Status, { tone: "error", children: refusal }), open && secondPerson && ((0, jsx_runtime_1.jsx)("p", { className: "request-self hint", children: "You asked for this yourself. This change asks for a second person's approval; approving it yourself will be recorded." })), open && !rejecting && ((0, jsx_runtime_1.jsxs)("div", { className: "row request-actions", children: [(0, jsx_runtime_1.jsx)("button", { className: paired ? 'btn ghost' : 'btn', disabled: busy, onClick: () => void decide(true), children: "Approve" }), (0, jsx_runtime_1.jsx)("button", { className: "btn ghost", disabled: busy, onClick: () => setRejecting(true), children: "Reject\u2026" })] })), open && rejecting && ((0, jsx_runtime_1.jsxs)("div", { className: "row request-actions", children: [(0, jsx_runtime_1.jsx)("input", { "aria-label": "Why reject", placeholder: paired ? 'Why not?' : 'Why not? The agent learns from this.', value: reason, onChange: (e) => setReason(e.target.value) }), (0, jsx_runtime_1.jsx)("button", { className: "btn", disabled: busy || !reason.trim(), onClick: () => void decide(false), children: "Reject" }), (0, jsx_runtime_1.jsx)("button", { className: "btn ghost", disabled: busy, onClick: () => setRejecting(false), children: "Cancel" })] }))] }));
}
//# sourceMappingURL=ApprovalsSurface.js.map