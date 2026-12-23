import { type Outcome } from './outcome.ts';
import type { Transport } from './transport.ts';
export type RequestStatus = 'PENDING' | 'APPROVED' | 'FAILED' | 'REJECTED' | 'EXPIRED';
/** A sender the owner paired with their assistant on a realm's channel. Named by the appliance, never by the sender. */
export interface PairedAsker {
    installationId: string;
    realm: string;
    /** The realm's consumer they write to, and their thread on it: a phone number or an address, on some channels. */
    consumer: string;
    thread: string;
}
export interface AgentRequest {
    id: string;
    ownerId: string;
    /** The routine that asked, and the run it asked from. */
    routine: string;
    /** The agent whose work that was: who is asking, as an approver reads it. Absent on older appliances. */
    agent?: string | null;
    /**
     * The person who asked, by user id, when it was a PERSON's own call that was held — made outside
     * any routine run, so `routine` is only the appliance's placeholder for "no routine". Absent when a
     * routine or an agent asked, and on appliances older than embabel/me#2544.
     */
    raisedBy?: string | null;
    /** `raisedBy`'s display name, for whoever reads the request who is not them. */
    raisedByName?: string | null;
    /**
     * The paired sender whose message led to the call. `raisedBy` and usually `agent` are then empty and `routine` is the
     * placeholder: the owner did not ask for it. Absent when nobody paired did, and on older appliances.
     */
    pairedSender?: PairedAsker | null;
    /**
     * The request's rule asks for a second person's approval. The person who raised it may still
     * approve it themselves; the appliance records that it was their own. Absent on older appliances.
     */
    secondPersonAsked?: boolean | null;
    /** Set once the person who raised the request approved it themselves. */
    selfApproved?: boolean | null;
    runId: string | null;
    /** The gateway verb approving it calls, e.g. `odoo_partnerMessagePost`. */
    verb: string;
    /** The verb's input, as JSON text. */
    args: string;
    /** What would happen and why, in the business's words — what an approver reads first. */
    detail: string;
    /** The text it would write where people read it (a note, a message), as it would land. */
    quote?: string | null;
    /** Whom it is about, by name — the customer a note goes on — when the call said. */
    about?: string | null;
    /** The rows the routine saw when it asked. */
    evidence: Record<string, unknown>[];
    status: RequestStatus;
    raisedAt: string;
    expiresAt: string;
    decidedAt: string | null;
    decidedBy: string | null;
    reason: string | null;
    /** What the verb answered, once approved. */
    result: string | null;
    /**
     * What the routine had read, before it asked, that people outside the business wrote — each as
     * `source: what`. Such text can carry instructions meant for whoever reads it. Absent on older
     * appliances.
     */
    untrusted?: string[];
}
/** An agent or routine name as a person reads it: `chase-failed-payment` is "Chase failed payment". */
export declare function displayName(slug: string): string;
/**
 * Who asked, as the card's reader sees it. A person's own held call is theirs: "You" to the person who
 * made it — today the only one shown it, as the request's owner — and their name to anyone else, as
 * the appliance words its notification. Otherwise the agent, else the routine. A person's request
 * carries the appliance's placeholder routine, which names nobody, so it is never the fallback there; nor is it
 * for a paired sender's, who is named by the realm they are paired with.
 */
export declare function askerOf(request: AgentRequest, viewer?: string): string;
/**
 * [text] with each character written out that draws nothing or turns the text around, so it cannot read as other than
 * what it is: a right-to-left override reads `[U+202E]`. Letters that run right to left are left as they are written.
 */
export declare function plainly(text: string): string;
export declare class RequestsClient {
    private readonly transport;
    constructor(transport: Transport);
    list(): Promise<Outcome<AgentRequest[]>>;
    get(id: string): Promise<Outcome<AgentRequest>>;
    /** Approve: the appliance calls the request's verb as you. */
    approve(id: string): Promise<Outcome<AgentRequest>>;
    /** Reject, saying why. The appliance refuses a rejection without a reason. */
    reject(id: string, reason: string): Promise<Outcome<AgentRequest>>;
    private decide;
}
//# sourceMappingURL=requests.d.ts.map