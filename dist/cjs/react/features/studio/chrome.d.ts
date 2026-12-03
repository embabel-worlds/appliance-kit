import React from 'react';
import type { Outcome } from '../../../client/outcome.ts';
/** A status line's tone. Mirrors the kit CSS: `.status.ok`, `.status.error`, plain for neutral. */
export type Tone = 'ok' | 'error' | 'caution' | null;
export declare function Status({ tone, children, className }: {
    tone: Tone;
    children: React.ReactNode;
    className?: string;
}): React.JSX.Element;
/**
 * What a run not run because the world is rebuilding says when the engine sent no sentence of its
 * own. It always sends one (the `hint` of a WORLD_REBUILDING result, the error message of a
 * NOT_READY envelope), and that is what is shown; this is only the floor beneath it.
 */
export declare const REBUILDING_FALLBACK = "Not run: the world is rebuilding to take in a change, so nothing was fetched. Run it again in a few seconds.";
/**
 * Keep the action and server detail together. Recovery must not assume a missing endpoint means
 * an old appliance, or that signing in again grants a forbidden permission.
 * action is a lowercase infinitive phrase, e.g. "list documents", never a noun or gerund.
 */
export declare function failureMessage(outcome: Extract<Outcome<unknown>, {
    ok: false;
}>, action: string): string;
/**
 * A failure a surface should fall SILENT on rather than nag about. As-you-type validation against
 * an appliance without `/validate` would otherwise print the same version complaint on every
 * keystroke; the feature is simply absent, and absent is quiet.
 */
export declare const isAbsent: (outcome: Extract<Outcome<unknown>, {
    ok: false;
}>) => boolean;
/** A collapsible panel, matching the kit's `.panel` chrome. */
export declare function StudioPanel({ title, aside, children, }: {
    title: React.ReactNode;
    aside?: React.ReactNode;
    children?: React.ReactNode;
}): React.JSX.Element;
/**
 * Copy, with a moment's acknowledgement. The kit's `copyWithNod` does this for a raw DOM button;
 * in React the label is state, so this is the same behaviour expressed the way this app renders.
 */
export declare function CopyButton({ label, text, disabled }: {
    label: string;
    text: string;
    disabled?: boolean;
}): React.JSX.Element;
/**
 * Results as a table. EVERY CELL IS TEXT: rows come from documents, and documents lie. React
 * escapes by default, which is why this is a component rather than an innerHTML helper — the
 * equivalent in Me needs `textContent` set by hand for the same reason.
 */
export declare function RowTable({ rows, columns, limit }: {
    rows: Array<Record<string, unknown>>;
    columns: string[];
    limit?: number;
}): React.JSX.Element;
//# sourceMappingURL=chrome.d.ts.map