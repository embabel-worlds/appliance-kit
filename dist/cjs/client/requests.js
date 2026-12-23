"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RequestsClient = void 0;
exports.displayName = displayName;
exports.askerOf = askerOf;
exports.plainly = plainly;
const outcome_ts_1 = require("./outcome.js");
/** An agent or routine name as a person reads it: `chase-failed-payment` is "Chase failed payment". */
function displayName(slug) {
    const words = slug.replace(/[-_]/g, ' ').trim();
    return words.charAt(0).toUpperCase() + words.slice(1);
}
/**
 * Who asked, as the card's reader sees it. A person's own held call is theirs: "You" to the person who
 * made it — today the only one shown it, as the request's owner — and their name to anyone else, as
 * the appliance words its notification. Otherwise the agent, else the routine. A person's request
 * carries the appliance's placeholder routine, which names nobody, so it is never the fallback there; nor is it
 * for a paired sender's, who is named by the realm they are paired with.
 */
function askerOf(request, viewer = request.ownerId) {
    if (request.pairedSender)
        return `A sender paired with ${request.pairedSender.realm}`;
    if (request.raisedBy) {
        if (request.raisedBy === viewer)
            return 'You';
        return request.raisedByName?.trim() || request.raisedBy;
    }
    return displayName(request.agent ?? request.routine);
}
/* A letter of a script written with unseen characters beside its letters: joiners, word breaks, Mongolian's own. Not the accents it shares with Latin. */
const JOINED = '(?![\\p{Default_Ignorable_Code_Point}\\u02B0-\\u036F\\u070F])[' + ['Arabic', 'Syriac', 'Devanagari', 'Bengali', 'Gurmukhi', 'Gujarati', 'Oriya', 'Tamil', 'Telugu', 'Kannada', 'Malayalam', 'Sinhala', 'Khmer', 'Myanmar', 'Thai', 'Lao', 'Mongolian']
    .map((script) => `\\p{scx=${script}}`).join('') + ']';
const BESIDE = '[\\u200B-\\u200D\\u180B-\\u180F]?';
const EMOJI = '\\p{Extended_Pictographic}\\p{Emoji_Modifier}?[\\uFE0E\\uFE0F]?';
/* The only three flags spelled with tags, which could otherwise carry words nobody sees. */
const FLAGS = ['gbeng', 'gbsct', 'gbwls'].map((place) => `\\u{1F3F4}${[...place].map((c) => `\\u{E00${c.charCodeAt(0).toString(16)}}`).join('')}\\u{E007F}`);
/* Unseen characters that are part of how something is written, kept: a flag, an emoji, a keycap, a joined word, a name's variant, a line's end. */
const WRITTEN = [
    ...FLAGS, `${EMOJI}(?:\\u200D${EMOJI})*`, '[0-9#*]\\uFE0F\\u20E3', '\\p{sc=Han}[\\u{E0100}-\\u{E01EF}]',
    `(?:${BESIDE}${JOINED})+${BESIDE}`, '\\r\\n',
].join('|');
const UNSEEN = new RegExp(`${WRITTEN}|([\\p{Default_Ignorable_Code_Point}\\p{Zl}\\p{Zp}\\u2800\\u070F\\uFFF9-\\uFFFB\\u{13430}-\\u{13441}\\u{1D159}]|(?![\\t\\n])\\p{Cc})`, 'gu');
/**
 * [text] with each character written out that draws nothing or turns the text around, so it cannot read as other than
 * what it is: a right-to-left override reads `[U+202E]`. Letters that run right to left are left as they are written.
 */
function plainly(text) {
    return text.replace(UNSEEN, (kept, unseen) => unseen === undefined ? kept : `[U+${unseen.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}]`);
}
const REQUESTS = '/api/v1/requests';
class RequestsClient {
    transport;
    constructor(transport) {
        this.transport = transport;
    }
    list() {
        return this.transport.send({ method: 'GET', path: REQUESTS });
    }
    get(id) {
        return this.transport.send({ method: 'GET', path: `${REQUESTS}/${encodeURIComponent(id)}` });
    }
    /** Approve: the appliance calls the request's verb as you. */
    approve(id) {
        return this.decide(id, { decision: 'approve' });
    }
    /** Reject, saying why. The appliance refuses a rejection without a reason. */
    reject(id, reason) {
        return this.decide(id, { decision: 'reject', reason });
    }
    async decide(id, body) {
        const outcome = await this.transport.send({
            method: 'POST',
            path: `${REQUESTS}/${encodeURIComponent(id)}/decision`,
            body,
        });
        if (!outcome.ok) {
            const refused = outcome.body?.refused;
            return refused ? (0, outcome_ts_1.failure)('refused', refused, outcome.status, outcome.body) : outcome;
        }
        const request = outcome.value.request;
        return request ? { ok: true, value: request } : (0, outcome_ts_1.failure)('refused', outcome.value.refused ?? 'Refused', 200, outcome.value);
    }
}
exports.RequestsClient = RequestsClient;
//# sourceMappingURL=requests.js.map