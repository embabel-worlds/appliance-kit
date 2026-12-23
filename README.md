# @embabel/appliance-kit

The shared code behind the **Embabel Me** app and the **Worlds console**: one
REST client, one visual language, one set of virtual-Cypher semantics.

## Why one package

It began as five (`appliance-client`, `appliance-ui`, `vc`, `code-surface`,
`studio-kit`). Package boundaries were the honest way to say "the client must
not reach for the DOM" — but npm has **no subdirectory support for git
dependencies**, and consuming this from a public repo without publishing to npm
is worth more than the boundary. So: one package, entry points instead of
packages, and the DOM rule survives as a discipline about which entry point a
file may import from.

```js
import { ApplianceClient } from '@embabel/appliance-kit'            // REST, no DOM
import { compose, TARGETS } from '@embabel/appliance-kit/vc'        // pure semantics
import { Button, Panel } from '@embabel/appliance-kit/react'         // optional React UI
import { AppsSurface, QueryStudioSurface } from '@embabel/appliance-kit/react/features'
import '@embabel/appliance-kit/css'                                 // the visual language
import '@embabel/appliance-kit/css/features.css'                    // browser feature surfaces
```

## Where the types come from

`src/client/generated/openapi.ts` is generated, never hand-edited. Its source is
`spec/client-surface.json`, copied verbatim from the assistant repo where
`OpenApiClientContractTest` regenerates it and fails the build when the published surface moves.
These prefixes are guarded:

| Prefix | Behind |
| --- | --- |
| `/api/v1/admin/kg` | Query Studio — virtual Cypher |
| `/api/v1/kg/studio` | The same virtual Cypher for a member without the admin role — the realm catalogue and world lists |
| `/api/v1/admin/handlers` | Handler Studio — TypeScript event handlers |
| `/api/v1/profile/console` | console preferences — `PreferenceSync` keeps a front end's theme, layout and dock in step with the appliance |

To take a newer server: copy that file in, `npm run generate`, `npm run check`, and read the diff
as a contract change. A surface outside those prefixes is not guarded and must not be typed here
by hand — add it to the test in the assistant first.

## Consuming it

Straight from GitHub — no registry, no token:

```json
"@embabel/appliance-kit": "github:johnsonr/appliance-kit#main"
```

Tracking `main` rather than a tag while this is early — the version has not moved
since the first cut and pinning to a stale tag would just mean consuming stale
code. `package-lock.json` records the resolved commit either way, so `npm ci` is
still reproducible; switch back to `#vX.Y.Z` once the version starts moving.

`dist/` is committed deliberately. A git dependency has no build output unless
the consumer compiles it at install time, and both front ends already vendored
built artifacts — so the repo is simply the honest source of what they were
copying. It also keeps `npm ci` instant and the console's Dockerfile unchanged
apart from `apk add git`.

## Entry points

| Import | What |
| --- | --- |
| `.` | the appliance REST client — transport-blind, no DOM. `client.kg`, `client.handlers`, `client.consolePreferences` and `PreferenceSync` |
| `./vc` | virtual-Cypher semantics: compose, schema reading, view params, live run events |
| `./code-surface` | the editor surface |
| `./studio-kit` | hints, formatting, status, copy |
| `./backdrop` | the living-graph canvas |
| `./react` | optional React components and focus helpers; React 19 remains a peer dependency |
| `./react/features` | browser-only Apps, Realms, Views, Handler Studio, Query Studio, Coding Agents and API Keys surfaces |
| `./css`, `./css/*` | tokens, ground, base, components, markdown |
| `./global/*` | IIFE builds, for a renderer with no module system |

React consumers opt into the framework-specific entry point and the kit stylesheet
separately. The other entry points do not load React.

The feature aggregate is a browser entry point. A consumer that imports it must provide React 19,
CodeMirror 5 and `@phosphor-icons/react`, and must import
`@embabel/appliance-kit/css/features.css` after the base kit stylesheet. Root and primitive React
imports stay independent of the editor and browser feature graph.

Feature services are typed operation ports. The host supplies transport, routing, pins,
persistence and agent connection rendering; the shared features do not read credentials or web
storage. Apps remains a catalogue for opening and pinning existing apps. Creation stays with a
host's chat or realm flow.

```tsx
import { Button, Panel, PanelBody } from '@embabel/appliance-kit/react'
import '@embabel/appliance-kit/css'

export function SavePanel() {
  return (
    <Panel>
      <h2>Profile</h2>
      <PanelBody>
        <Button intent="primary">Save</Button>
      </PanelBody>
    </Panel>
  )
}
```

## Hosts built on desk

The Worlds console draws its windows with [`@liberation-data/desk`](https://github.com/liberation-data/desk).
In a host like that, desk decides how a screen looks and the kit supplies what it says:

- Read desk's `HIG.md` before laying out a row, a panel or a status. It is checked out beside this
  repo as `../desk/HIG.md`.
- Use desk's controls: `Led` with the words beside it for state, `InfoTip` for explanation, `Table`,
  `Toggle`, `Disclosure`. desk's `llms.txt` lists them all.
- Take data, types and vocabulary from the kit (`firingOf`, the client, the feature services), and
  leave its primitives to the kit's own feature surfaces.

The pills are deprecated for this reason: `StatusPill`, `StagePill` and `RequestStatusPill`. `.pill`
is `display: flex`, written for the flex rows of the kit's own surfaces. Dropped into a line of text
it becomes a block as wide as its container, and reads as a text field. State in a desk host is a
lamp and a word:

```tsx
import { Led } from '@liberation-data/desk/react'
import { firingOf } from '@embabel/appliance-kit/react/features'

<span className="state"><Led color="amber" /> On duty, observing</span>
```

The global builds are **map-free on purpose**: a vendored copy travels without
its sourcemap, and a `sourceMappingURL` pointing at a file that never arrives is
an error in the consumer's dev server, not a convenience.

## Query Studio's section tabs

`QueryStudioSurface` draws its own section buttons (Query, Results, Interactive) in its section
bar, `.studiotabs`. A host that draws tabs with its own controls passes `renderSections` and
draws them in that bar instead. It is handed `QueryStudioSectionsParts`:

| Part | What |
| --- | --- |
| `sections` | `{ id, label, live, panelId }` in order. `live` is set on Results while a run is in flight; the kit's own button shows it as "Results ●". Relabel by `id`. `panelId` is the id of the section's panel, unique to the surface (Schema's is the rail): set it as the tab's `aria-controls`, as the kit's own buttons do. It comes from React's `useId`: the same on server and client, unique within one React root (give each root on a page its own `identifierPrefix`). |
| `current` | the section shown: `query`, `results`, `session` or `schema`. Give every control `data-studio-pane={id}`, or mark the one for `current` `aria-selected="true"` (a tab) or `aria-current`, as the only control in the bar so marked: the kit scrolls that control into view in the bar, which may scroll sideways. |
| `compact` | whether the window is compact, and so whether `sections` ends with Schema |
| `select(id)` | shows a section and scrolls it into view. An id not in `sections` is ignored. |
| `focusRequest` | a count, 0 with each mount of the surface. It rises by one when the query changes from outside the editor while Schema is shown (an insert from the rail, a handoff), which returns to Query, in the same draw that makes `current` Query. It rises only while focus is in the rail or on nothing; focus elsewhere stays where it is. When it rises past the value your tabs were first drawn with, focus your control for `current`; never on that first value. |

The kit still decides which section is shown and follows scrolling. Compact is the host's
posture: its stylesheet sets `--query-compact: 1` on `.kit-feature-query` (the kit's own never
does), read whenever the surface resizes. Only then is Schema offered; while it is current the
surface carries `data-schema-open`, and the host's compact layout shows the rail in the work
column's place. Choosing another section or leaving compact closes it, and so does the query
changing from outside the editor (an insert from the rail, a handoff), which returns to Query.

Only the tab for `current` is in the Tab order, so the arrow keys move between tabs, as the
[tabs pattern](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/) asks: Left and Right (wrapping),
Home and End, each showing the section it lands on.

```tsx
<QueryStudioSurface
  services={services}
  host={host}
  renderSections={({ sections, current, select }) => {
    const move = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
      const keys: Partial<Record<string, number>> = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: sections.length - 1 }
      const to = keys[event.key]
      const next = to === undefined ? undefined : sections[(to + sections.length) % sections.length]
      if (!next) return
      event.preventDefault()
      select(next.id)
      event.currentTarget.parentElement?.querySelector<HTMLElement>(`[data-studio-pane="${next.id}"]`)?.focus()
    }
    return (
      <div role="tablist" aria-label="Query sections" className="query-tabs">
        {sections.map(({ id, label, live, panelId }, index) => (
          <button key={id} type="button" role="tab" data-studio-pane={id}
                  aria-selected={id === current} aria-controls={panelId}
                  tabIndex={id === current ? 0 : -1} onClick={() => select(id)}
                  onKeyDown={(event) => move(event, index)}>
            {id === 'query' ? 'Editor' : live ? `${label} ●` : label}
          </button>
        ))}
      </div>
    )
  }}
/>
```

Desk's `Tabs` (0.85) does not fit this slot: it always draws a `role="tabpanel"` of its own and
points its selected tab's `aria-controls` there, with no way to leave the panel out, name panels
elsewhere, or set attributes on a tab. In the bar it leaves an empty panel, while the sections it
would switch sit outside it.

`renderSections` is called while the surface renders, so it holds no hooks of its own. To answer
`focusRequest`, return a component that keeps the value it was first drawn with and focuses the tab
for `current` in an effect when the count rises past it, as the kit's own buttons do.

## Commands

```bash
npm run build      # esm + cjs + 5 global bundles
npm test           # 147 checks, no browser, no server
npm run typecheck
npm run check      # build + test
```
