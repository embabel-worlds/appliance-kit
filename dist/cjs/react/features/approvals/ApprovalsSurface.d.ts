import React from 'react';
import type { AgentRequest, RequestStatus } from '../../../client/requests.ts';
import type { ApprovalsSurfaceProps } from '../contracts.ts';
/**
 * The call a paired sender's message led to, whole: the sender's thread, the tool, and every argument as it is sent.
 * Nothing for any other request. A surface that shows such a request in its own way draws the call with this.
 */
export declare function PairedCall({ request }: {
    request: AgentRequest;
}): React.JSX.Element | null;
/**
 * @deprecated A host built on desk draws state with desk's `Led` and the words beside it, not this
 * pill: see "Hosts built on desk" in the README. The pill is `display: flex`, so anywhere but a
 * flex row it stretches to the width of its container and reads as a text field.
 */
export declare function RequestStatusPill({ status }: {
    status: RequestStatus;
}): React.JSX.Element;
export declare function ApprovalsSurface({ services, host, focusRequest }: ApprovalsSurfaceProps): React.JSX.Element;
//# sourceMappingURL=ApprovalsSurface.d.ts.map