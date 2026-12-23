import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { afterEach, describe, it } from 'node:test'
import { JSDOM } from 'jsdom'
import postcss from 'postcss'
import { act, createElement as h, Fragment } from 'react'

const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  pretendToBeVisual: true,
  url: 'https://world.example/ui',
})

for (const key of [
  'window', 'document', 'navigator', 'HTMLElement', 'HTMLButtonElement', 'HTMLInputElement',
  'Event', 'FocusEvent', 'KeyboardEvent', 'MouseEvent', 'MutationObserver', 'Node', 'Range', 'CSS',
]) {
  Object.defineProperty(globalThis, key, {
    configurable: true,
    writable: true,
    value: key === 'CSS' ? (dom.window.CSS ?? { escape: (value) => String(value) }) : dom.window[key],
  })
}
if (!Range.prototype.getBoundingClientRect) {
  Range.prototype.getBoundingClientRect = () => ({ left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 })
}
if (!Range.prototype.getClientRects) Range.prototype.getClientRects = () => []
if (!HTMLElement.prototype.scrollIntoView) HTMLElement.prototype.scrollIntoView = () => {}
globalThis.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window)
globalThis.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window)
globalThis.IS_REACT_ACT_ENVIRONMENT = true
globalThis.confirm = () => true
// jsdom lays nothing out, so no ResizeObserver: tests fire `resizeObservers` callbacks themselves.
const resizeObservers = new Set()
globalThis.ResizeObserver = class {
  constructor(callback) { this.callback = callback; this.targets = new Set() }
  observe(target) { this.targets.add(target); resizeObservers.add(this) }
  unobserve(target) { this.targets.delete(target) }
  disconnect() { this.targets.clear(); resizeObservers.delete(this) }
}
function resize(target, width) {
  for (const observer of resizeObservers) {
    if (observer.targets.has(target)) observer.callback([{ target, contentRect: { width } }], observer)
  }
}
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve))

const { createRoot } = await import('react-dom/client')
const features = await import('@embabel/appliance-kit/react/features')
const activeRoots = new Set()
const ok = (value) => ({ ok: true, value })
const refused = (message) => ({ ok: false, kind: 'refused', message, status: 400 })

async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

async function render(node) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  activeRoots.add(root)
  await act(async () => root.render(node))
  await flush()
  return { container, root }
}

const button = (container, text) => [...container.querySelectorAll('button')]
  .find((candidate) => candidate.textContent.trim().includes(text))

function setInput(input, value) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
  setter.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

function observeEditorDisposal(editor) {
  const offCalls = []
  let removeCalls = 0
  const originalOff = editor.off
  const wrapper = editor.getWrapperElement()
  const originalRemove = wrapper.remove
  editor.off = function (event, handler) {
    offCalls.push({ event, handler })
    return originalOff.call(this, event, handler)
  }
  wrapper.remove = function () {
    removeCalls += 1
    return originalRemove.call(this)
  }
  return {
    offCalls,
    wrapper,
    removeCalls: () => removeCalls,
  }
}

afterEach(async () => {
  await act(async () => {
    for (const root of activeRoots) root.unmount()
  })
  activeRoots.clear()
  document.body.replaceChildren()
})


/*
 * A fake `(:Realm)` catalogue: answers the queries RealmCatalog builds, from rows, applying the
 * WHERE each one carries as the engine would. `queries` records what was asked, so a test can
 * check that a person's input travelled as a parameter rather than in the text.
 */
function realmCatalogue(realms, { failInstalled } = {}) {
  const queries = []
  const row = (r) => ({ installed: false, maturity: '', category: '', categoryLabel: '', categoryIcon: '', tags: [], description: '', version: '', latestVersion: '', author: '', provider: '', url: '', source: `https://github.com/embabel-worlds/realm-${r.name}.git`, problems: 0, missingSources: [], ...r })
  const all = realms.map(row)
  const searchRealms = async (cypher, options = {}) => {
    queries.push({ cypher, options })
    if (failInstalled?.() && /WHERE r\.installed/.test(cypher)) return failInstalled()
    const args = options.args ?? {}
    let rows = all
    if (/WHERE r\.installed|AND r\.installed/.test(cypher)) rows = rows.filter((r) => r.installed)
    if (/NOT r\.installed/.test(cypher)) rows = rows.filter((r) => !r.installed)
    if (/\(r\.installed OR r\.maturity <> 'experimental'\)/.test(cypher)) rows = rows.filter((r) => r.installed || r.maturity !== 'experimental')
    if (/r\.maturity = 'experimental'/.test(cypher)) rows = rows.filter((r) => r.maturity === 'experimental' && (!/NOT r\.installed/.test(cypher) || !r.installed))
    if (/r\.category = \$category/.test(cypher)) rows = rows.filter((r) => r.category === args.category)
    if (/\$tag IN r\.tags/.test(cypher)) rows = rows.filter((r) => r.tags.includes(args.tag))
    if (/\$words/.test(cypher)) rows = rows.filter((r) => String(args.words).toLowerCase().split(' ').every((w) => `${r.name} ${r.description} ${r.tags.join(' ')}`.toLowerCase().includes(w)))
    if (/count\(r\) AS hidden/.test(cypher)) return ok({ rows: [{ hidden: rows.length }] })
    if (/count\(\*\) AS realms ORDER BY realms DESC, label/.test(cypher)) {
      const shelves = new Map()
      for (const r of rows) shelves.set(r.category, { category: r.category, label: r.categoryLabel, icon: r.categoryIcon, realms: (shelves.get(r.category)?.realms ?? 0) + 1 })
      return ok({ rows: [...shelves.values()].sort((a, b) => b.realms - a.realms || a.label.localeCompare(b.label)) })
    }
    if (/UNWIND r\.tags/.test(cypher)) {
      const counts = new Map()
      for (const r of rows) for (const t of r.tags) counts.set(t, (counts.get(t) ?? 0) + 1)
      return ok({ rows: [...counts].map(([tag, realms]) => ({ tag, realms })) })
    }
    return ok({ rows })
  }
  return { searchRealms, queries }
}

describe('the public browser feature entry point', () => {
  it('reports editor text to the host and accepts an explicit repeat handoff without replaying edits', async () => {
    const services = {
      kg: { schema: async () => ok({ labels: [], relationships: [] }),
        scopes: async () => ok({ scopes: [] }), validate: async () => ok({ ok: true }) },
      fills: { list: async () => ok([]) }, subscribeProgress() {},
    }
    const changes = []
    const props = { services, host: { history: { read: () => [], write() {} },
      interactive: { session: { read: () => null, write() {} } } },
      handedOver: 'RETURN 1', handoffRevision: 1, onCypherChange: (text) => changes.push(text) }
    const rendered = await render(h(features.QueryStudioSurface, props))
    const sections = [...rendered.container.querySelectorAll('.studio-pane')]
    assert.deepEqual(sections.map((section) => section.dataset.studioPane), ['query', 'results', 'session'])
    assert.equal(sections.every((section) => !section.hidden), true, 'all studio sections stay in page flow')
    const originalScrollIntoView = HTMLElement.prototype.scrollIntoView
    const reveals = []
    HTMLElement.prototype.scrollIntoView = function (options) { reveals.push([this.dataset.studioPane, options]) }
    try {
      await act(async () => button(rendered.container, 'Results').click())
      await act(async () => { await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))) })
      assert.equal(reveals.some(([target, options]) => target === 'results' && options.block === 'start'), true)

      rendered.container.querySelector('.studiotabs').getBoundingClientRect = () => ({ bottom: 44 })
      const tops = { query: -200, results: -100, session: 200 }
      for (const section of sections) section.getBoundingClientRect = () => ({ top: tops[section.dataset.studioPane] })
      rendered.container.querySelector('.studio-sections').dispatchEvent(new Event('scroll'))
      await act(async () => { await new Promise((resolve) => requestAnimationFrame(resolve)) })
      assert.equal(button(rendered.container, 'Results').getAttribute('aria-current'), 'page')
      tops.session = 20
      rendered.container.querySelector('.studio-sections').dispatchEvent(new Event('scroll'))
      await act(async () => { await new Promise((resolve) => requestAnimationFrame(resolve)) })
      assert.equal(button(rendered.container, 'Interactive').getAttribute('aria-current'), 'page')
    } finally {
      HTMLElement.prototype.scrollIntoView = originalScrollIntoView
    }
    const cm = rendered.container.querySelector('.CodeMirror').CodeMirror
    assert.equal(cm.getValue(), 'RETURN 1')
    assert.equal(cm.getInputField().getAttribute('aria-label'), 'Cypher query')
    assert.equal(cm.getScrollerElement().tabIndex, 0, 'the editor scroll area is keyboard reachable')
    assert.equal(changes.at(-1), 'RETURN 1')
    const runButton = [...rendered.container.querySelectorAll('button')].find(b => b.textContent.startsWith('Run ('))
    assert.equal(runButton.textContent, 'Run (⌘/Ctrl+Enter)')
    const help = rendered.container.querySelector('.editor-help')
    help.open = true
    assert.match(help.textContent, /⌘.*Enter.*Mac.*Ctrl.*Enter.*other keyboards/)
    assert.match(help.textContent, /Control.*Space.*schema/)
    assert.equal(typeof cm.getOption('extraKeys')['Cmd-Enter'], 'function')
    assert.equal(cm.getOption('extraKeys')['Cmd-Enter'], cm.getOption('extraKeys')['Ctrl-Enter'])
    await act(async () => cm.setValue('RETURN 2'))
    assert.equal(changes.at(-1), 'RETURN 2')
    await act(async () => rendered.root.render(h(features.QueryStudioSurface, { ...props })))
    assert.equal(cm.getValue(), 'RETURN 2')
    await act(async () => rendered.root.render(h(features.QueryStudioSurface, { ...props, handoffRevision: 2 })))
    assert.equal(cm.getValue(), 'RETURN 1')
  })

  /*
   * THE SECTIONS SLOT (#75). A host that draws its tabs with its own controls is handed the
   * sections, the current one and a way to select one; the kit still decides what is shown.
   */
  function sectionsStudio() {
    const services = {
      kg: {
        runs: async () => ok([]),
        schema: async () => ok({ labels: [{ label: 'Person', properties: [] }], relationships: [] }),
        scopes: async () => ok({ scopes: [] }), validate: async () => ok({ ok: true, violations: [] }),
        execute: () => new Promise(() => {}), kill: async () => ok({ killed: true }),
      },
      fills: { list: async () => ok([]) }, subscribeProgress() {},
    }
    const host = { history: { read: () => [], write() {} }, interactive: { session: { read: () => null, write() {} } } }
    return { services, host, handedOver: 'RETURN 1' }
  }
  const frames = (count = 2) => act(async () => {
    for (let i = 0; i < count; i += 1) await nextFrame()
  })
  async function posture(container, compact) {
    const studio = container.querySelector('.kit-feature-query')
    if (compact) studio.style.setProperty('--query-compact', '1')
    else studio.style.removeProperty('--query-compact')
    await act(async () => resize(studio, compact ? 400 : 1200))
  }
  /* Where focus is. Compared by identity and reported by name: a failed assert.equal on two DOM
   * elements has the test reporter print both, with jsdom's whole graph behind them, which runs to
   * gigabytes. */
  const named = (element) => !element ? 'nothing'
    : `${element.tagName.toLowerCase()}${element.dataset?.studioPane ? `[data-studio-pane=${element.dataset.studioPane}]` : ''}${element.className ? `.${String(element.className).split(' ')[0]}` : ''}`
  function assertFocused(expected, message = 'focus') {
    const active = document.activeElement
    assert.ok(active === expected, `${message}: on ${named(active)}, not ${named(expected)}`)
  }
  /* A host's own tabs, recording every set of parts it was handed. */
  function hostTabs() {
    const handed = []
    const renderSections = (parts) => {
      handed.push(parts)
      return h('div', { className: 'host-tabs', role: 'tablist' }, parts.sections.map((section) => h('button', {
        key: section.id, role: 'tab', className: 'host-tab', 'data-value': section.id,
        'aria-selected': parts.current === section.id, onClick: () => parts.select(section.id),
      }, section.id === 'query' ? 'Editor' : section.label)))
    }
    return { handed, renderSections, last: () => handed.at(-1) }
  }

  it('draws its own section buttons, as before, when the host draws none', async () => {
    const { container } = await render(h(features.QueryStudioSurface, sectionsStudio()))
    const nav = container.querySelector('nav.studiotabs')
    assert.equal(nav.getAttribute('aria-label'), 'Query Studio sections')
    /* As before, but for aria-controls: each button points at its section's panel. */
    const panel = (id) => container.querySelector(`.studio-pane[data-studio-pane="${id}"]`).id
    assert.equal(nav.innerHTML,
      `<button data-studio-pane="query" aria-current="page" aria-controls="${panel('query')}" class="studiotab is-on">Query</button>`
      + `<button data-studio-pane="results" aria-controls="${panel('results')}" class="studiotab">Results</button>`
      + `<button data-studio-pane="session" aria-controls="${panel('session')}" class="studiotab">Interactive</button>`)
    assert.equal(container.querySelector('.kit-feature-query').hasAttribute('data-schema-open'), false)
    const cm = container.querySelector('.CodeMirror').CodeMirror
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 750)) })
    await act(async () => button(container, 'Run (').click())
    assert.equal(nav.querySelector('[data-studio-pane="results"]').textContent, 'Results ●')
    assert.equal(nav.querySelector('[data-studio-pane="results"]').getAttribute('aria-current'), 'page')
    assert.equal(cm.getValue(), 'RETURN 1')
  })

  it('hands a host render the sections, their labels, the live marker, the compact flag and the current one', async () => {
    const tabs = hostTabs()
    const { container } = await render(h(features.QueryStudioSurface, { ...sectionsStudio(), renderSections: tabs.renderSections }))
    const nav = container.querySelector('nav.studiotabs')
    assert.equal(nav.querySelector('.studiotab'), null, 'the kit draws no buttons of its own')
    assert.deepEqual([...nav.querySelectorAll('.host-tab')].map((tab) => tab.textContent), ['Editor', 'Results', 'Interactive'])
    assert.deepEqual(tabs.last().sections.map(({ id, label, live }) => ({ id, label, live })), [
      { id: 'query', label: 'Query', live: false },
      { id: 'results', label: 'Results', live: false },
      { id: 'session', label: 'Interactive', live: false },
    ])
    assert.equal(tabs.last().current, 'query')
    assert.equal(tabs.last().compact, false)
    assert.equal(tabs.last().focusRequest, 0)
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 750)) })
    await act(async () => button(container, 'Run (').click())
    assert.equal(tabs.last().sections.find((section) => section.id === 'results').live, true)
    assert.equal(tabs.last().current, 'results', 'a run shows its results')
    await posture(container, true)
    assert.equal(tabs.last().compact, true)
    assert.deepEqual(tabs.last().sections.map((section) => section.id), ['query', 'results', 'session', 'schema'])
    assert.equal(tabs.last().sections.at(-1).label, 'Schema')
  })

  it('shows the section a host selects, and follows scrolling as its own buttons do', async () => {
    const tabs = hostTabs()
    const { container } = await render(h(features.QueryStudioSurface, { ...sectionsStudio(), renderSections: tabs.renderSections }))
    const sections = [...container.querySelectorAll('.studio-pane')]
    const originalScrollIntoView = HTMLElement.prototype.scrollIntoView
    const reveals = []
    HTMLElement.prototype.scrollIntoView = function (options) { reveals.push([this.dataset.studioPane, options]) }
    try {
      await act(async () => tabs.last().select('session'))
      await frames()
      assert.equal(tabs.last().current, 'session')
      assert.equal(container.querySelector('.host-tab[aria-selected="true"]').dataset.value, 'session')
      assert.equal(reveals.some(([target, options]) => target === 'session' && options.block === 'start'), true)
      await act(async () => tabs.last().select('schema'))
      assert.equal(tabs.last().current, 'session', 'Schema is not offered in a wide window')

      container.querySelector('.studiotabs').getBoundingClientRect = () => ({ bottom: 44 })
      const tops = { query: -200, results: -100, session: 200 }
      for (const section of sections) section.getBoundingClientRect = () => ({ top: tops[section.dataset.studioPane] })
      container.querySelector('.studio-sections').dispatchEvent(new Event('scroll'))
      await frames(1)
      assert.equal(tabs.last().current, 'results')
      tops.session = 20
      container.querySelector('.studio-sections').dispatchEvent(new Event('scroll'))
      await frames(1)
      assert.equal(tabs.last().current, 'session')
    } finally {
      HTMLElement.prototype.scrollIntoView = originalScrollIntoView
    }
  })

  it('scrolls a host tab into view, found by its selected mark, when its section becomes current', async () => {
    const tabs = hostTabs()
    const { container } = await render(h(features.QueryStudioSurface, { ...sectionsStudio(), renderSections: tabs.renderSections }))
    const sections = [...container.querySelectorAll('.studio-pane')]
    const originalScrollIntoView = HTMLElement.prototype.scrollIntoView
    const reveals = []
    HTMLElement.prototype.scrollIntoView = function () { if (this.classList.contains('host-tab')) reveals.push(this.dataset.value) }
    try {
      await act(async () => tabs.last().select('session'))
      await frames()
      assert.equal(reveals.at(-1), 'session', 'a chosen section scrolls its tab into view')
      container.querySelector('.studiotabs').getBoundingClientRect = () => ({ bottom: 44 })
      const tops = { query: -200, results: -100, session: 200 }
      for (const section of sections) section.getBoundingClientRect = () => ({ top: tops[section.dataset.studioPane] })
      container.querySelector('.studio-sections').dispatchEvent(new Event('scroll'))
      await frames(1)
      assert.equal(tabs.last().current, 'results')
      assert.equal(reveals.at(-1), 'results', 'scrolling to a section scrolls its tab into view')
      await posture(container, true)
      await act(async () => tabs.last().select('schema'))
      await frames()
      assert.equal(reveals.at(-1), 'schema')
    } finally {
      HTMLElement.prototype.scrollIntoView = originalScrollIntoView
    }
  })

  it('scrolls a host control marked with data-studio-pane into view, not another selected one', async () => {
    const renderSections = (parts) => h('div', null, parts.sections.map((section) => h('button', {
      key: section.id, className: 'marked', 'data-studio-pane': section.id, 'aria-current': parts.current === section.id ? 'true' : 'false',
      onClick: () => parts.select(section.id),
    }, section.label)))
    let last
    const { container } = await render(h(features.QueryStudioSurface, { ...sectionsStudio(), renderSections: (parts) => { last = parts; return renderSections(parts) } }))
    const originalScrollIntoView = HTMLElement.prototype.scrollIntoView
    const reveals = []
    HTMLElement.prototype.scrollIntoView = function () { if (this.classList.contains('marked')) reveals.push(this.dataset.studioPane) }
    try {
      await act(async () => last.select('results'))
      await frames()
      assert.equal(reveals.at(-1), 'results')
    } finally {
      HTMLElement.prototype.scrollIntoView = originalScrollIntoView
    }
  })

  it('scrolls no host control into view when more than one is marked selected, rather than the wrong one', async () => {
    /* A bar holding a tab strip and, before it, another control that marks itself selected or
     * current: only the host knows which is the tab, so it marks its tabs with data-studio-pane. */
    let last
    const renderSections = (parts) => {
      last = parts
      return h('div', null,
        h('button', { className: 'other', 'aria-current': 'true' }, 'Pinned'),
        h('button', { className: 'blank', 'aria-current': '' }, 'Blank'),
        h('div', { role: 'tablist' }, parts.sections.map((section) => h('button', {
          key: section.id, role: 'tab', className: 'host-tab', 'data-value': section.id,
          'aria-selected': parts.current === section.id, onClick: () => parts.select(section.id),
        }, section.label))))
    }
    const { container } = await render(h(features.QueryStudioSurface, { ...sectionsStudio(), renderSections }))
    const originalScrollIntoView = HTMLElement.prototype.scrollIntoView
    const reveals = []
    HTMLElement.prototype.scrollIntoView = function () { if (container.querySelector('.studiotabs').contains(this)) reveals.push(this.className) }
    try {
      await act(async () => last.select('results'))
      await frames()
      assert.deepEqual(reveals, [], 'two marked controls: neither is scrolled to')
      container.querySelector('.other').removeAttribute('aria-current')
      await act(async () => last.select('session'))
      await frames()
      assert.equal(reveals.at(-1), 'host-tab', 'an empty aria-current is not current')
      assert.equal(reveals.includes('blank'), false)
    } finally {
      HTMLElement.prototype.scrollIntoView = originalScrollIntoView
    }
  })

  it('in a compact window, leaves focus where it is when a handoff closes the rail while focus is outside it', async () => {
    const props = sectionsStudio()
    const { container, root } = await render(h(features.QueryStudioSurface, props))
    await posture(container, true)
    await act(async () => container.querySelector('.studiotabs > [data-studio-pane="schema"]').click())
    const elsewhere = document.createElement('input')
    document.body.append(elsewhere)
    try {
      elsewhere.focus()
      await act(async () => root.render(h(features.QueryStudioSurface, { ...props, handedOver: 'RETURN 2' })))
      await frames()
      assert.equal(container.querySelector('.studiotabs > [data-studio-pane="query"]').getAttribute('aria-current'), 'page')
      assertFocused(elsewhere, 'a handoff does not take focus from outside the rail')

      await act(async () => container.querySelector('.studiotabs > [data-studio-pane="schema"]').click())
      const insert = container.querySelector('.studio-side .schemarow > .btn')
      insert.focus()
      await act(async () => insert.click())
      await frames()
      assertFocused(container.querySelector('.studiotabs > [data-studio-pane="query"]'), 'focus in the rail moves to Query')
    } finally {
      elsewhere.remove()
    }
  })

  it('works with the README host tablist: roving tabindex, aria-controls and arrow keys', async () => {
    /* The README's example, as written there. */
    const renderSections = ({ sections, current, select }) => {
      const move = (event, index) => {
        const keys = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: sections.length - 1 }
        const to = keys[event.key]
        const next = to === undefined ? undefined : sections[(to + sections.length) % sections.length]
        if (!next) return
        event.preventDefault()
        select(next.id)
        event.currentTarget.parentElement.querySelector(`[data-studio-pane="${next.id}"]`)?.focus()
      }
      return h('div', { role: 'tablist', 'aria-label': 'Query sections', className: 'query-tabs' },
        sections.map(({ id, label, live, panelId }, index) => h('button', {
          key: id, type: 'button', role: 'tab', 'data-studio-pane': id,
          'aria-selected': id === current, 'aria-controls': panelId,
          tabIndex: id === current ? 0 : -1, onClick: () => select(id), onKeyDown: (event) => move(event, index),
        }, id === 'query' ? 'Editor' : live ? `${label} ●` : label)))
    }
    const { container } = await render(h(features.QueryStudioSurface, { ...sectionsStudio(), renderSections }))
    const tab = (id) => container.querySelector(`.query-tabs [data-studio-pane="${id}"]`)
    const key = (target, name) => act(async () => target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })))
    for (const id of ['query', 'results', 'session']) {
      assert.ok(container.querySelector(`[id="${tab(id).getAttribute('aria-controls')}"]`), `${id} controls a panel in the page`)
    }
    assert.deepEqual(['query', 'results', 'session'].map((id) => tab(id).tabIndex), [0, -1, -1])
    tab('query').focus()
    await key(tab('query'), 'ArrowRight')
    await frames()
    assert.equal(tab('results').getAttribute('aria-selected'), 'true')
    assertFocused(tab('results'))
    assert.deepEqual(['query', 'results', 'session'].map((id) => tab(id).tabIndex), [-1, 0, -1])
    await key(tab('results'), 'End')
    await frames()
    assertFocused(tab('session'))
    await key(tab('session'), 'ArrowRight')
    await frames()
    assertFocused(tab('query'), 'wraps to the first')
    await key(tab('query'), 'ArrowLeft')
    await frames()
    assertFocused(tab('session'), 'wraps to the last')
    await key(tab('session'), 'Home')
    await frames()
    assert.equal(tab('query').getAttribute('aria-selected'), 'true')
  })

  it('in a compact window, returns from Schema to Query when a handoff arrives, as an insert does', async () => {
    const tabs = hostTabs()
    const props = { ...sectionsStudio(), renderSections: tabs.renderSections }
    const { container, root } = await render(h(features.QueryStudioSurface, props))
    const studio = container.querySelector('.kit-feature-query')
    await posture(container, true)
    await act(async () => tabs.last().select('results'))
    await act(async () => tabs.last().select('schema'))
    assert.equal(tabs.last().current, 'schema')
    await act(async () => root.render(h(features.QueryStudioSurface, { ...props, handedOver: 'RETURN 2' })))
    await frames()
    assert.equal(container.querySelector('.CodeMirror').CodeMirror.getValue(), 'RETURN 2')
    assert.equal(tabs.last().current, 'query', 'the query handed over is shown')
    assert.equal(studio.hasAttribute('data-schema-open'), false)
    assert.equal(tabs.last().focusRequest, 1)

    await act(async () => tabs.last().select('session'))
    await act(async () => root.render(h(features.QueryStudioSurface, { ...props, handedOver: 'RETURN 3' })))
    await frames()
    assert.equal(tabs.last().current, 'session', 'with the rail closed, a handoff leaves the section alone')
    assert.equal(tabs.last().focusRequest, 1)
  })

  it('ignores a section id it does not offer', async () => {
    const tabs = hostTabs()
    const { container } = await render(h(features.QueryStudioSurface, { ...sectionsStudio(), renderSections: tabs.renderSections }))
    await act(async () => tabs.last().select('results'))
    await act(async () => tabs.last().select('bogus'))
    await frames()
    assert.equal(tabs.last().current, 'results')
    assert.equal(container.querySelector('.host-tab[aria-selected="true"]').dataset.value, 'results')
  })

  it('gives each section a panel id unique to its surface, on the panel itself', async () => {
    const first = hostTabs()
    const second = hostTabs()
    const { container } = await render(h('div', null,
      h(features.QueryStudioSurface, { ...sectionsStudio(), renderSections: first.renderSections }),
      h(features.QueryStudioSurface, { ...sectionsStudio(), renderSections: second.renderSections })))
    const [one, two] = container.querySelectorAll('.kit-feature-query')
    two.style.setProperty('--query-compact', '1')
    await act(async () => resize(two, 400))
    for (const [tabs, studio] of [[first, one], [second, two]]) {
      for (const section of tabs.last().sections) {
        assert.equal(typeof section.panelId, 'string')
        const panel = studio.querySelector(`[id="${section.panelId}"]`)
        assert.ok(panel, `${section.id} has its panel`)
        assert.equal(section.id === 'schema' ? panel.classList.contains('studio-side') : panel.dataset.studioPane === section.id, true)
      }
    }
    const ids = [...first.last().sections, ...second.last().sections].map((section) => section.panelId)
    assert.equal(new Set(ids).size, ids.length, 'no two panels share an id')
    const rerendered = first.last().sections.map((section) => section.panelId)
    await act(async () => first.last().select('results'))
    assert.deepEqual(first.last().sections.map((section) => section.panelId), rerendered, 'stable across draws')
  })

  it('in a compact window, returns from Schema to Query after an insert, and asks for focus there', async () => {
    const tabs = hostTabs()
    const changes = []
    const { container } = await render(h(features.QueryStudioSurface, {
      ...sectionsStudio(), renderSections: tabs.renderSections, onCypherChange: (text) => changes.push(text),
    }))
    const studio = container.querySelector('.kit-feature-query')
    await posture(container, true)
    await act(async () => tabs.last().select('results'))
    await act(async () => tabs.last().select('schema'))
    assert.equal(tabs.last().current, 'schema')
    assert.equal(studio.dataset.schemaOpen, 'true')
    const insert = container.querySelector('.studio-side .schemarow > .btn')
    await act(async () => insert.click())
    await frames()
    assert.equal(tabs.last().current, 'query', 'the changed query is shown, whichever section Schema came from')
    assert.equal(tabs.last().focusRequest, 1)
    assert.equal(studio.hasAttribute('data-schema-open'), false)
    assert.equal(changes.at(-1), container.querySelector('.CodeMirror').CodeMirror.getValue())
    assert.match(changes.at(-1), /Person/)

    await act(async () => tabs.last().select('schema'))
    await act(async () => tabs.last().select('session'))
    assert.equal(tabs.last().current, 'session', 'another section closes the rail')
    assert.equal(studio.hasAttribute('data-schema-open'), false)
    await act(async () => tabs.last().select('schema'))
    await posture(container, false)
    assert.equal(tabs.last().compact, false)
    assert.equal(tabs.last().current, 'session', 'leaving compact closes the rail')
    await act(async () => container.querySelector('.studio-side .schemarow > .btn').click())
    assert.equal(tabs.last().current, 'session', 'beside the work column, an insert leaves the section alone')
    assert.equal(tabs.last().focusRequest, 1)
  })

  it('focuses its own Query button after an insert from Schema, when it draws the buttons', async () => {
    const { container } = await render(h(features.QueryStudioSurface, sectionsStudio()))
    await posture(container, true)
    const schemaButton = container.querySelector('.studiotabs > [data-studio-pane="schema"]')
    assert.equal(schemaButton.textContent, 'Schema')
    await act(async () => schemaButton.click())
    assert.equal(schemaButton.getAttribute('aria-current'), 'page')
    await act(async () => container.querySelector('.studio-side .schemarow > .btn').click())
    await frames()
    const query = container.querySelector('.studiotabs > [data-studio-pane="query"]')
    assert.equal(query.getAttribute('aria-current'), 'page')
    assertFocused(query)
  })

  it('does not take focus back on a later render after an insert from Schema', async () => {
    const { container } = await render(h(features.QueryStudioSurface, sectionsStudio()))
    await posture(container, true)
    await act(async () => container.querySelector('.studiotabs > [data-studio-pane="schema"]').click())
    await act(async () => container.querySelector('.studio-side .schemarow > .btn').click())
    await frames()
    const elsewhere = document.createElement('input')
    document.body.append(elsewhere)
    elsewhere.focus()
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 750)) })
    await act(async () => button(container, 'Run (').click())
    await frames()
    assert.equal(container.querySelector('[data-studio-pane="results"]').textContent, 'Results ●', 'the run re-rendered the buttons')
    assertFocused(elsewhere)
  })

  it('does not take focus when its own buttons first appear after an earlier focus request', async () => {
    const tabs = hostTabs()
    const props = sectionsStudio()
    const { container, root } = await render(h(features.QueryStudioSurface, { ...props, renderSections: tabs.renderSections }))
    await posture(container, true)
    await act(async () => tabs.last().select('schema'))
    await act(async () => container.querySelector('.studio-side .schemarow > .btn').click())
    await frames()
    assert.equal(tabs.last().focusRequest, 1)
    const elsewhere = document.createElement('input')
    document.body.append(elsewhere)
    elsewhere.focus()
    await act(async () => root.render(h(features.QueryStudioSurface, props)))
    await frames()
    assert.ok(container.querySelector('.studiotabs > [data-studio-pane="query"]'), 'the kit draws its own buttons now')
    assertFocused(elsewhere, 'an old request is not answered again')
  })

  it('starts the focus request at 0 again when the whole surface is mounted afresh, and takes no focus for it', async () => {
    const tabs = hostTabs()
    const props = sectionsStudio()
    const { container, root } = await render(h(features.QueryStudioSurface, { ...props, key: 'first', renderSections: tabs.renderSections }))
    await posture(container, true)
    await act(async () => tabs.last().select('schema'))
    await act(async () => container.querySelector('.studio-side .schemarow > .btn').click())
    await frames()
    assert.equal(tabs.last().focusRequest, 1)
    const elsewhere = document.createElement('input')
    document.body.append(elsewhere)
    elsewhere.focus()
    const handedBefore = tabs.handed.length
    await act(async () => root.render(h(features.QueryStudioSurface, { ...props, key: 'second', renderSections: tabs.renderSections })))
    await frames()
    assert.equal(tabs.handed[handedBefore].focusRequest, 0, 'a fresh surface starts its count at 0')
    assert.equal(tabs.last().current, 'query')
    await act(async () => root.render(h(features.QueryStudioSurface, { ...props, key: 'third' })))
    await frames()
    assert.ok(container.querySelector('.studiotabs > [data-studio-pane="query"]'))
    assertFocused(elsewhere)
  })

  it('keeps compact, the open rail and the focus request to each of two surfaces on one page', async () => {
    const first = hostTabs()
    const second = hostTabs()
    const { container } = await render(h('div', null,
      h(features.QueryStudioSurface, { ...sectionsStudio(), renderSections: first.renderSections }),
      h(features.QueryStudioSurface, { ...sectionsStudio(), renderSections: second.renderSections })))
    /* The second: the schema goes to the surface mounted last, as it did before sections. */
    const [one, two] = container.querySelectorAll('.kit-feature-query')
    two.style.setProperty('--query-compact', '1')
    await act(async () => resize(two, 400))
    assert.equal(second.last().compact, true)
    assert.equal(first.last().compact, false)
    await act(async () => second.last().select('schema'))
    assert.equal(two.dataset.schemaOpen, 'true')
    /* Compact as well, so only its own closed rail keeps it from showing Schema. */
    one.style.setProperty('--query-compact', '1')
    await act(async () => resize(one, 400))
    assert.equal(first.last().compact, true)
    assert.equal(first.last().current, 'query')
    assert.equal(one.hasAttribute('data-schema-open'), false)
    await act(async () => two.querySelector('.studio-side .schemarow > .btn').click())
    await frames()
    assert.equal(second.last().focusRequest, 1)
    assert.equal(first.last().focusRequest, 0)
  })

  it('reads compact from the host stylesheet on the first render, before any resize', async () => {
    const tabs = hostTabs()
    const sheet = document.createElement('style')
    sheet.textContent = '.compact-host .kit-feature-query { --query-compact: 1 }'
    document.head.append(sheet)
    document.body.classList.add('compact-host')
    try {
      const { container } = await render(h(features.QueryStudioSurface, { ...sectionsStudio(), renderSections: tabs.renderSections }))
      assert.equal(tabs.handed.some((parts) => parts.compact), true, 'compact with no layout and no resize')
      assert.equal(tabs.last().sections.at(-1).id, 'schema')
      document.body.classList.remove('compact-host')
      await act(async () => resize(container.querySelector('.kit-feature-query'), 1200))
      assert.equal(tabs.last().compact, false)
    } finally {
      sheet.remove()
      document.body.classList.remove('compact-host')
    }
  })

  it('takes compact whitespace and all, and nothing but 1 as compact', async () => {
    const tabs = hostTabs()
    const { container } = await render(h(features.QueryStudioSurface, { ...sectionsStudio(), renderSections: tabs.renderSections }))
    const studio = container.querySelector('.kit-feature-query')
    studio.style.setProperty('--query-compact', ' 1 ')
    await act(async () => resize(studio, 400))
    assert.equal(tabs.last().compact, true)
    studio.style.setProperty('--query-compact', '0')
    await act(async () => resize(studio, 1200))
    assert.equal(tabs.last().compact, false)
  })

  it('stops reading compact once unmounted', async () => {
    const before = resizeObservers.size
    const { root } = await render(h(features.QueryStudioSurface, sectionsStudio()))
    assert.equal(resizeObservers.size > before, true)
    await act(async () => root.unmount())
    activeRoots.delete(root)
    assert.equal(resizeObservers.size, before)
  })

  it('returns from Schema to Query after an insert from Scopes as well', async () => {
    const tabs = hostTabs()
    const props = sectionsStudio()
    props.services.kg.scopes = async () => ok({ scopes: [{ name: 'people', statement: 'MATCH (p:Person) RETURN p', outputLabel: 'Person', members: 2, expiresAt: null }] })
    const { container } = await render(h(features.QueryStudioSurface, { ...props, renderSections: tabs.renderSections }))
    await posture(container, true)
    await act(async () => tabs.last().select('session'))
    await act(async () => tabs.last().select('schema'))
    const insert = [...container.querySelectorAll('.studio-side button.schemaname')].find((candidate) => candidate.textContent.includes('$people'))
    assert.ok(insert, 'the scope offers an insert')
    await act(async () => insert.click())
    await frames()
    assert.equal(tabs.last().current, 'query')
    assert.equal(tabs.last().focusRequest, 1)
  })

  /*
   * STARTER QUERIES. Offered over an empty editor while the appliance says this person still needs
   * them; clicking one validates and runs it, attributed to the studio; dismissing is recorded by the
   * appliance; Examples brings them back. A starter query never lands underneath them.
   */
  const examplesPayload = (show = true) => ({
    show, threshold: 5, studioQueries: 0,
    examples: [
      { id: 'q_read', title: 'Read text into a graph', description: 'A model reads a sentence into nodes.', kind: 'ai', cypher: 'RETURN 1 AS read' },
      { id: 'q_realms', title: 'Your realms', description: 'Realms are data too.', kind: 'plain', cypher: 'MATCH (r:Realm) RETURN r.name AS realm', source: 'esg' },
    ],
  })
  function studioWithExamples({ show = true } = {}) {
    const calls = { execute: [], dismissed: [], validate: [] }
    const services = {
      kg: {
        schema: async () => ok({ labels: [], relationships: [] }), scopes: async () => ok({ scopes: [] }),
        validate: async (cypher) => { calls.validate.push(cypher); return ok({ ok: true }) },
        execute: async (cypher, options) => {
          calls.execute.push([cypher, options])
          return ok({ rowCount: 1, rows: [{
            p: { name: 'Ada', sourceSpan: 'Ada', userId: 'u1', worldId: 'u1', extractedBy: 'vc_extraction', __labels: ['Pioneer'], __elementId: '4:e:1' },
            w: { __type: 'WORKED_ON', __elementId: '5:e:3', __startElementId: '4:e:1', __endElementId: '4:e:2' },
            m: { name: 'Engine', __labels: ['Machine'], __elementId: '4:e:2' },
          }] })
        },
        examples: async () => ok(examplesPayload(show)),
        setExamplesDismissed: async (dismissed) => { calls.dismissed.push(dismissed); return ok({ ...examplesPayload(!dismissed), hiddenBecause: dismissed ? 'DISMISSED' : null }) },
      },
      fills: { list: async () => ok([]) }, subscribeProgress() {},
    }
    const host = { history: { read: () => [], write() {} }, interactive: { session: { read: () => null, write() {} } } }
    return { calls, props: { services, host, handedOver: null, initialCypher: 'MATCH (n) RETURN n LIMIT 25' } }
  }

  /*
   * A refused schema used to leave "loading…" on screen for good, with "0 labels" beside it: a
   * failure that looked like a slow server and an empty graph at once.
   */
  it('says why the schema could not be read instead of loading for ever, and recovers on refresh', async () => {
    const { props } = studioWithExamples()
    let answer = { ok: false, kind: 'unauthorized', status: 403, message: 'Forbidden' }
    props.services.kg.schema = async () => answer
    const rendered = await render(h(features.QueryStudioSurface, props))
    await flush()
    const panel = () => rendered.container.querySelector('.schema-summary').closest('section, .studio-panel, div')
    const alert = rendered.container.querySelector('.status.error[role="alert"]')
    assert.match(alert?.textContent ?? '', /not allowed to load the graph schema \(HTTP 403\)/)
    assert.doesNotMatch(rendered.container.textContent, /loading…/, 'a refusal is not shown as loading')
    assert.doesNotMatch(rendered.container.querySelector('.schema-summary').textContent, /labels/, 'no label count without a schema')

    answer = ok({ labels: [{ label: 'Person', properties: [] }], relationships: [] })
    await act(async () => rendered.container.querySelector('.schema-refresh').click())
    await flush()
    assert.equal(rendered.container.querySelector('.status.error[role="alert"]'), null, 'the message goes when the schema arrives')
    assert.match(rendered.container.querySelector('.schema-summary').textContent, /1 labels/)
    assert.ok(panel())
  })

  /* Fills are served to operators only. Somebody the appliance refuses is not shown a button it would refuse. */
  it('offers Fill to somebody who may list fills and not to somebody the appliance refuses', async () => {
    const fillButton = (rendered) => [...rendered.container.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Fill')
    const allowed = studioWithExamples()
    const first = await render(h(features.QueryStudioSurface, allowed.props))
    await flush()
    assert.ok(fillButton(first), 'an operator sees Fill')

    const refusedStudio = studioWithExamples()
    refusedStudio.props.services.fills = { list: async () => ({ ok: false, kind: 'unauthorized', status: 403, message: 'Forbidden' }) }
    const second = await render(h(features.QueryStudioSurface, refusedStudio.props))
    await flush()
    assert.equal(fillButton(second), undefined, 'no Fill button for somebody the appliance refuses')

    const down = studioWithExamples()
    down.props.services.fills = { list: async () => ({ ok: false, kind: 'unreachable', message: 'offline' }) }
    const third = await render(h(features.QueryStudioSurface, down.props))
    await flush()
    assert.ok(fillButton(third), 'an appliance that is merely unreachable has refused nobody')
  })

  /*
   * Run waits on the preflight's verdict. A check that was refused used to clear the verdict and
   * say nothing, which left a query that could not be run and no word of why.
   */
  it('says why a query could not be checked, since without a verdict it cannot be run', async () => {
    const { props } = studioWithExamples()
    props.services.kg.validate = async () => ({ ok: false, kind: 'unauthorized', status: 403, message: 'Forbidden' })
    const rendered = await render(h(features.QueryStudioSurface, props))
    // An example puts a query in the editor, which is what gets a verdict asked for.
    await act(async () => rendered.container.querySelector('.query-example').click())
    await flush()
    assert.match(rendered.container.textContent, /not allowed to check the query \(HTTP 403\)/)
  })

  it('offers the starter examples over an empty editor instead of landing a starter query under them', async () => {
    const { props } = studioWithExamples()
    const rendered = await render(h(features.QueryStudioSurface, props))
    const cards = [...rendered.container.querySelectorAll('.query-example')]
    assert.deepEqual(cards.map((c) => c.querySelector('strong').textContent), ['Read text into a graph', 'Your realms'])
    assert.match(cards[0].textContent, /A model reads a sentence into nodes\.\s*$|AI/, 'each card says what it shows')
    assert.equal(cards[0].querySelector('.query-example-kind').textContent, 'AI')
    assert.equal(cards[1].querySelector('.query-example-kind').textContent, 'Cypher')
    assert.match(cards[1].textContent, /from esg/, 'a realm\'s example says which realm')
    assert.equal(rendered.container.querySelector('.CodeMirror').CodeMirror.getValue(), '', 'no starter query under the cards')
  })

  it('runs a clicked example at once, attributed to the studio, and draws its graph', async () => {
    const { props, calls } = studioWithExamples()
    const rendered = await render(h(features.QueryStudioSurface, props))
    await act(async () => rendered.container.querySelector('.query-example').click())
    await flush()
    assert.equal(rendered.container.querySelector('.CodeMirror').CodeMirror.getValue(), 'RETURN 1 AS read')
    assert.deepEqual(calls.validate.at(-1), 'RETURN 1 AS read', 'validated first, as Run requires')
    assert.deepEqual(calls.execute, [['RETURN 1 AS read', { surface: 'studio' }]], 'an appliance that serves examples counts it')
    assert.equal(rendered.container.querySelector('.query-examples'), null, 'the cards give way to the query')
    const tab = [...rendered.container.querySelectorAll('.viewtab')].find((t) => t.textContent === 'Graph')
    assert.equal(tab?.getAttribute('aria-selected'), 'true', 'a result that joins nodes opens on its drawing')
    const svg = rendered.container.querySelector('.resultgraph-canvas')
    assert.equal(svg.querySelectorAll('.resultgraph-node').length, 2)
    assert.equal(svg.querySelectorAll('.resultgraph-edge').length, 1)
    assert.match(svg.querySelector('.resultgraph-edge').textContent, /WORKED_ON/)
    await act(async () => svg.querySelector('.resultgraph-node').dispatchEvent(new MouseEvent('click', { bubbles: true })))
    const detail = rendered.container.querySelector('.resultgraph-detail')
    assert.equal(detail.querySelector('strong').textContent, ':Pioneer', 'the label shows as before')
    assert.deepEqual([...detail.querySelectorAll('.resultgraph-prop')].map((k) => k.textContent), ['name', 'sourceSpan'],
      'the panel shows the node\'s data, not its tenancy or extractor')
    await act(async () => [...rendered.container.querySelectorAll('.viewtab')].find((t) => t.textContent === 'Table').click())
    const cellText = rendered.container.querySelector('.results-table td').textContent
    assert.match(cellText, /^:Pioneer/)
    assert.doesNotMatch(cellText, /userId|worldId|extractedBy|__elementId/, 'the table hides the same fields')
  })

  it('records a dismissal with the appliance, and Examples brings them back', async () => {
    const { props, calls } = studioWithExamples()
    const rendered = await render(h(features.QueryStudioSurface, props))
    await act(async () => button(rendered.container, "Don't show these again").click())
    await flush()
    assert.deepEqual(calls.dismissed, [true])
    assert.equal(rendered.container.querySelector('.query-examples'), null)
    await act(async () => button(rendered.container, 'Examples').click())
    assert.equal(rendered.container.querySelectorAll('.query-example').length, 2, 'Examples shows them on request')
    assert.equal(button(rendered.container, "Don't show these again"), undefined, 'asked for, they close rather than dismiss')
    await act(async () => rendered.container.querySelector('[aria-label="Close examples"]').click())
    assert.equal(rendered.container.querySelector('.query-examples'), null)
  })

  it('never names the studio surface to an appliance that predates it, which would refuse every run', async () => {
    const { props, calls } = studioWithExamples()
    props.services.kg.examples = async () => ({ ok: false, kind: 'unsupported', message: 'no such endpoint', status: 404 })
    const rendered = await render(h(features.QueryStudioSurface, { ...props, handedOver: 'RETURN 1' }))
    assert.equal(rendered.container.querySelector('.query-examples'), null, 'no examples, no cards')
    assert.equal(button(rendered.container, 'Examples'), undefined)
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 800)) })
    await act(async () => [...rendered.container.querySelectorAll('button')].find((b) => b.textContent.startsWith('Run (')).click())
    await flush()
    assert.deepEqual(calls.execute, [['RETURN 1', {}]])
  })

  it('lands the starter query for a person past the examples, and still offers them on request', async () => {
    const { props } = studioWithExamples({ show: false })
    const rendered = await render(h(features.QueryStudioSurface, props))
    assert.equal(rendered.container.querySelector('.query-examples'), null)
    assert.equal(rendered.container.querySelector('.CodeMirror').CodeMirror.getValue(), 'MATCH (n) RETURN n LIMIT 25')
    await act(async () => button(rendered.container, 'Examples').click())
    assert.equal(rendered.container.querySelectorAll('.query-example').length, 2)
  })

  it('lands a starter once and never lets a null handoff clobber later edits', async () => {
    const services = {
      kg: { schema: async () => ok({ labels: [], relationships: [] }), scopes: async () => ok({ scopes: [] }), validate: async () => ok({ ok: true }) },
      fills: { list: async () => ok([]) }, subscribeProgress() {},
    }
    const host = { history: { read: () => [], write() {} }, interactive: { session: { read: () => null, write() {} } } }
    const props = { services, host, handedOver: null, initialCypher: 'MATCH (n) RETURN n LIMIT 25' }
    const rendered = await render(h(features.QueryStudioSurface, props))
    const cm = rendered.container.querySelector('.CodeMirror').CodeMirror
    assert.equal(cm.getValue(), 'MATCH (n) RETURN n LIMIT 25')
    await act(async () => cm.setValue('RETURN 42'))
    await act(async () => rendered.root.render(h(features.QueryStudioSurface, props)))
    assert.equal(cm.getValue(), 'RETURN 42')
  })

  it('explains a refused fill instead of silently returning to idle', async () => {
    const services = {
      kg: { schema: async () => ok({ labels: [], relationships: [] }),
        scopes: async () => ok({ scopes: [] }), validate: async () => ok({ ok: true }) },
      fills: { list: async () => ok([]), create: async () => ({ ok: false, kind: 'unauthorized', status: 403, message: 'Forbidden' }) },
      subscribeProgress() {},
    }
    const host = { history: { read: () => [], write() {} }, interactive: { session: { read: () => null, write() {} } } }
    const rendered = await render(h(features.QueryStudioSurface, { services, host, handedOver: 'RETURN 1' }))
    const fill = [...rendered.container.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Fill')
    await act(async () => fill.click())
    assert.match(rendered.container.textContent, /administrator/i)
    assert.equal(fill.disabled, false)
  })

  it('grows the Ask fields with their text, submitting on Enter and breaking the line on Shift+Enter', async () => {
    const asked = []
    const services = {
      kg: { schema: async () => ok({ labels: [], relationships: [] }), scopes: async () => ok({ scopes: [] }),
        validate: async () => ok({ ok: true }), generate: async (text) => { asked.push(text); return ok({ cypher: 'RETURN 1', valid: true }) } },
      fills: { list: async () => ok([]) }, subscribeProgress() {},
    }
    const host = { history: { read: () => [], write() {} }, interactive: { session: { read: () => null, write() {} } } }
    const rendered = await render(h(features.QueryStudioSurface, { services, host, handedOver: null }))
    const fields = [...rendered.container.querySelectorAll('.studio-pane-query .ask-row > textarea')]
    assert.deepEqual(fields.map((f) => f.getAttribute('aria-label')),
      ['Describe the query you want', 'Describe the change to the query'])
    assert.equal(fields.every((f) => f.rows === 1), true, 'an empty Ask field starts one line tall')
    const [ask] = fields
    Object.defineProperty(ask, 'scrollHeight', { configurable: true, get: () => ask.value.length > 40 ? 76 : 34 })
    const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, 'value').set
    await act(async () => {
      setter.call(ask, 'which documents mention the renewal and who signed each of them last spring?')
      ask.dispatchEvent(new Event('input', { bubbles: true }))
    })
    assert.equal(ask.style.height, '76px', 'the field is as tall as its text')
    await act(async () => ask.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true })))
    assert.deepEqual(asked, [], 'Shift+Enter is a new line, not a submit')
    await act(async () => ask.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })))
    await flush()
    assert.deepEqual(asked, ['which documents mention the renewal and who signed each of them last spring?'])

    const css = postcss.parse(readFileSync(new URL('../css/features.css', import.meta.url), 'utf8'), { from: 'features.css' })
    let capped
    css.walkRules((rule) => {
      if (rule.selectors.includes(':where(.kit-feature) .studio-pane-query .ask-row > textarea')) capped = rule
    })
    assert.ok(capped?.nodes.some((node) => node.prop === 'max-height'), 'a long Ask stops growing and scrolls')
    assert.ok(capped?.nodes.some((node) => node.prop === 'overflow-y' && node.value === 'auto'))
  })

  it('refits an Ask field when only its container narrows, without a window resize', async () => {
    const services = {
      kg: { schema: async () => ok({ labels: [], relationships: [] }), scopes: async () => ok({ scopes: [] }),
        validate: async () => ok({ ok: true }), generate: async () => ok({ cypher: 'RETURN 1', valid: true }) },
      fills: { list: async () => ok([]) }, subscribeProgress() {},
    }
    const host = { history: { read: () => [], write() {} }, interactive: { session: { read: () => null, write() {} } } }
    const rendered = await render(h(features.QueryStudioSurface, { services, host, handedOver: null }))
    const refine = rendered.container.querySelector('.studio-pane-query .ask-row > textarea[aria-label="Describe the change to the query"]')
    let width = 1100
    Object.defineProperty(refine, 'scrollHeight', { configurable: true, get: () => width < 900 ? 73 : 35 })
    await act(async () => { resize(refine, 1100); await nextFrame() })
    assert.equal(refine.style.height, '35px', 'a wide field shows its hint on one line')
    width = 800
    await act(async () => {
      resize(refine, 800)
      assert.equal(refine.style.height, '35px', 'the observer callback does not resize the field it observes')
      await nextFrame()
    })
    assert.equal(refine.style.height, '73px', 'the narrowed field grows to show its whole hint on the next frame')
    let fits = 0
    Object.defineProperty(refine, 'scrollHeight', { configurable: true, get: () => { fits++; return 73 } })
    await act(async () => { resize(refine, 800); await nextFrame() })
    assert.equal(fits, 0, 'a height-only change does not refit, so growing cannot loop the observer')
    await act(async () => rendered.root.unmount())
    activeRoots.delete(rendered.root)
    assert.equal([...resizeObservers].some((o) => o.targets.has(refine)), false, 'unmounting disconnects the observer')
  })

  it('lets only the Query studio\'s schema panel take a share of the rail, so no other rail panel is squeezed', () => {
    const root = postcss.parse(
      readFileSync(new URL('../css/features.css', import.meta.url), 'utf8'),
      { from: 'features.css' },
    )
    const firstPanelSelectors = []
    let railPanelRule
    root.walkRules((rule) => {
      for (const selector of rule.selectors) {
        if (selector === ':where(.kit-feature) .studio-side > .panel' &&
            rule.nodes.some((node) => node.prop === 'flex')) railPanelRule = rule
        if (selector.includes('.studio-side > .panel:first-child')) firstPanelSelectors.push(selector)
      }
    })
    assert.ok(railPanelRule, 'every rail panel keeps a stated flex')
    assert.equal(railPanelRule.nodes.find((node) => node.prop === 'flex').value, '0 0 auto')
    assert.equal(firstPanelSelectors.length, 3)
    for (const selector of firstPanelSelectors) {
      assert.equal(
        selector.startsWith(':where(.kit-feature).kit-feature-query '),
        true,
        `${selector} names the Query studio`,
      )
    }
  })

  it('ships WKWebView-compatible feature-bound CSS with every extracted workflow block', () => {
    const css = readFileSync(new URL('../css/features.css', import.meta.url), 'utf8')
    const root = postcss.parse(css, { from: 'features.css' })
    assert.equal(root.nodes.some((node) => node.type === 'atrule' && node.name === 'scope'), false)

    const intentionalBodyPortals = ['.CodeMirror-hint', 'li.CodeMirror-hint-active', '#deftip']
    root.walkRules((rule) => {
      for (let parent = rule.parent; parent; parent = parent.parent) {
        if (parent.type === 'atrule' && /keyframes$/i.test(parent.name)) return
      }
      for (const selector of rule.selector.split(',').map((part) => part.trim())) {
        if (intentionalBodyPortals.some((portal) => selector.startsWith(portal))) continue
        assert.equal(
          selector.startsWith(':where(.kit-feature)'),
          true,
          `${selector} stays inside a feature root`,
        )
      }
    })
    for (const rootClass of ['studio', 'viewspage', 'agents', 'pinrail', 'apps']) {
      assert.match(css, new RegExp(`:where\\(\\.kit-feature\\)\\.${rootClass}\\b`))
      assert.match(css, new RegExp(`:where\\(\\.kit-feature\\) \\.${rootClass}\\b`))
    }
    for (const selector of [
      '.stage.acting', '.signalrow', '.signalname', '.signalfields', '.emptymenu', '.emptyroute',
      '.receipts', '.receipt-delivery', '.skillpicker', '.skillchips', '.skillchip.is-on',
      '.realm-problem', '.pinchip.is-gone', '.viewnav-filter', '.viewnav-list', '.viewspage-none',
      '.viewspage-sidebar', '.viewspage-mobile-nav', '.viewoperation-nav', '.viewpane', '.viewrunbar', '.viewcypher', '.viewcopy', '.viewsibling', '.viewschema-label',
      '.view-results', '.viewmode-tab', '.lensdata',
    ]) assert.equal(css.includes(selector), true, `${selector} style`)

    const ruleFor = (selector) => root.nodes
      .flatMap((node) => node.type === 'rule' ? [node] : [])
      .find((rule) => rule.selectors?.includes(selector))
    assert.ok(ruleFor(':where(.kit-feature).viewspage').nodes.some((node) =>
      node.type === 'decl' && node.prop === 'background' && node.value === 'var(--paper)'),
    'Views text needs opaque backing against bright graph nodes')
    const heading = ruleFor(':where(.kit-feature) .viewnav-section > .viewnav-label')
    assert.ok(heading.nodes.some((node) => node.prop === 'position' && node.value === 'sticky'), 'a group heading stays on screen while its views scroll')
    assert.ok(heading.nodes.some((node) => node.prop === 'background' && node.value.includes('var(--paper)') && !node.value.includes('transparent')), 'and is opaque, because rows pass beneath it')
    for (const selector of [':where(.kit-feature) .viewoperation-nav-link:focus-visible',
      ':where(.kit-feature) .viewspage-mobile-nav > summary:focus-visible']) {
      assert.ok(root.nodes.some((rule) => rule.type === 'rule' && rule.selectors.includes(selector)
        && rule.nodes.some((node) => node.prop === 'box-shadow' && node.value === 'inset 0 0 0 2px var(--ink)')),
      `${selector} keeps focus paint inside its clipping parent`)
    }
    assert.equal(
      root.nodes.some((node) => node.type === 'rule' && node.selectors?.includes(':where(.kit-feature) input:not([type])')),
      true,
      'classless text inputs receive the shared feature field skin',
    )
    assert.equal(
      root.nodes.some((node) => node.type === 'rule' && node.selectors?.some((selector) => /input\[type=['"]?(checkbox|radio)/.test(selector))),
      false,
      'native checkboxes and radios are not skinned as text fields',
    )
    assert.equal(ruleFor(':where(.kit-feature) .appgroup-head .realm-chevron')?.toString().includes('margin-left: 0'), true)
    assert.equal(ruleFor(':where(.kit-feature) .approw')?.toString().includes("grid-template-areas: 'icon body pin actions'"), true)
    assert.match(css, /@media \(max-width: 700px\)/, 'realm navigator becomes a disclosure at the phone breakpoint')
    const tablet = root.nodes.find((node) => node.type === 'atrule' && node.params === '(max-width: 1100px)'
      && node.nodes.some((child) => child.type === 'rule' && child.selectors?.includes(':where(.kit-feature) .viewoperation-head')))
    const tabletHeader = tablet?.nodes.find((node) => node.type === 'rule' && node.selectors?.includes(':where(.kit-feature) .viewoperation-head'))
    const tabletSchema = tablet?.nodes.find((node) => node.type === 'rule' && node.selectors?.includes(':where(.kit-feature) .viewschema'))
    assert.equal(tabletHeader?.nodes.find((node) => node.prop === 'grid-template-columns')?.value, '1fr', 'tablet operation heading keeps the full content width')
    assert.equal(tabletSchema?.nodes.find((node) => node.prop === 'grid-template-columns')?.value, '1fr', 'tablet schema values keep a useful line width')
    assert.match(tablet?.toString() ?? '', /viewspage-sidebar[^}]*display:\s*none[\s\S]*viewspage-mobile-nav[^}]*display:\s*block/, 'tablet uses the named realm disclosure instead of a cramped rail')
    assert.match(css, /\.view-results[\s\S]*td::before/, 'mobile results name every stacked value')
  })

  it('loads the real browser feature exports after browser globals exist', () => {
    for (const name of [
      'AppsSurface', 'PinRail', 'RealmsSurface', 'SavedViewsSurface',
      'HandlerStudioSurface', 'QueryStudioSurface', 'CodingAgentsSurface', 'ApiKeysSurface',
      'AgentsSurface', 'StagePill', 'firingOf', 'presentationOf', 'canTalkNow', 'unavailableBecause',
    ]) {
      assert.equal(typeof features[name], 'function', `${name} ESM export`)
    }
  })

  it('keeps apps grouped, pinned and confined to validated same-origin scoped URLs', async () => {
    let pins = []
    const pinListeners = new Set()
    let selected = 'world/evil.html'
    const selectionListeners = new Set()
    const opened = []
    const tabs = []
    const host = {
      pins: {
        getSnapshot: () => pins,
        subscribe: (listener) => { pinListeners.add(listener); return () => pinListeners.delete(listener) },
        toggle: (pin) => { pins = pins.some((item) => item.key === pin.key) ? [] : [pin]; for (const listener of pinListeners) listener() },
        reconcile: () => {},
      },
      selectedAppKey: () => selected,
      subscribeSelection: (listener) => { selectionListeners.add(listener); return () => selectionListeners.delete(listener) },
      openApp: (app) => { selected = app ? `${app.scope ?? ''}/${app.name}` : null; opened.push(app); for (const listener of selectionListeners) listener() },
      openInNewTab: (url) => tabs.push(url),
    }
    const apps = [
      { name: 'ledger.html', scope: 'world', url: '/apps/world/ledger.html', description: 'Ledger' },
      { name: 'evil.html', scope: 'world', url: 'https://evil.example/apps/world/evil.html' },
    ]
    const { container } = await render(h(features.AppsSurface, {
      services: { listApps: async () => ok(apps), searchApps: async () => ok({ rows: [] }) },
      host,
    }))
    assert.equal(container.querySelector('iframe'), null)
    assert.equal(opened.at(-1), null)
    const group = button(container, 'World template')
    assert.equal(group.getAttribute('aria-expanded'), 'true')
    await act(async () => group.click())
    assert.equal(group.getAttribute('aria-expanded'), 'false')
    await act(async () => group.click())
    const rows = [...container.querySelectorAll('.approw')]
    const ledger = rows.find((row) => row.textContent.includes('ledger'))
    const evil = rows.find((row) => row.textContent.includes('evil'))
    await act(async () => button(ledger, 'Open').click())
    assert.equal(opened.at(-1).name, 'ledger.html')
    await act(async () => ledger.querySelector('.app-pin').click())
    assert.equal(pins[0].key, 'world/ledger.html')
    const pinnedLedger = [...container.querySelectorAll('.approw')]
      .find((row) => row.textContent.includes('ledger'))
    assert.equal(pinnedLedger.querySelector('.app-pin').getAttribute('aria-label'), 'Unpin ledger')
    assert.match(container.textContent, /2 apps/)
    assert.match(container.textContent, /Apps available in this world\. Pin favorites for quick access\./)
    await act(async () => button(evil, 'Open').click())
    assert.equal(opened.some((app) => app?.name === 'evil.html'), false)
    selected = 'world/evil.html'
    await act(async () => { for (const listener of selectionListeners) listener() })
    assert.equal(container.querySelector('iframe'), null)
    assert.equal(opened.at(-1), null)
    assert.deepEqual(tabs, [])
  })

  it('preserves realm install failure feedback and pending-control gating', async () => {
    let release
    const pending = new Promise((resolve) => { release = resolve })
    const services = {
      ...realmCatalogue([{ name: 'research' }]),
      refreshDirectory: async () => ok(undefined),
      installRealm: async () => pending,
      listUpdates: async () => ok({ results: [] }),
      updateRealm: async () => ok({ summary: 'current' }),
      updateAll: async () => ok({ results: [] }),
      listTours: async () => ok([]),
    }
    const { container } = await render(h(features.RealmsSurface, {
      services,
      host: { openTour() {}, confirmUpdateAll: async () => true },
    }))
    const install = button(container, 'Install')
    await act(async () => install.click())
    assert.equal(install.disabled, true)
    await act(async () => release(refused('repository is private')))
    await flush()
    assert.match(container.textContent, /repository is private/)
  })

  it('requires host confirmation before updating every realm', async () => {
    let updates = 0
    let confirm = false
    const services = {
      ...realmCatalogue([{ name: 'research', version: '1', description: 'Research', installed: true }]),
      refreshDirectory: async () => ok(undefined),
      installRealm: async () => ok({ installed: true }),
      listUpdates: async () => ok({ results: [{ name: 'research', behind: true }] }),
      updateRealm: async () => ok({ summary: 'current' }),
      updateAll: async () => { updates += 1; return ok({ results: [] }) },
      listTours: async () => ok([]),
    }
    const { container } = await render(h(features.RealmsSurface, {
      services,
      host: { openTour() {}, confirmUpdateAll: async () => confirm },
    }))
    assert.ok(container.querySelector('.lamp.lamp-lit'), 'installed realms use the shared lit-lamp class')
    await act(async () => button(container, 'Update 1').click())
    assert.equal(updates, 0)
    confirm = true
    await act(async () => button(container, 'Update 1').click())
    assert.equal(updates, 1)
  })

  it('lists 103 live views from eight realms under one filter, with none to open first', async () => {
    const sizes = { World: 25, drugtrials: 6, 'gov-au': 22, 'gov-uk': 13, impromptu: 4, movie: 13, 'realm-esg': 17, 'realm-sec': 3 }
    const views = Object.entries(sizes).flatMap(([source, count]) => Array.from({ length: count }, (_, index) => ({
      name: `${source}-${index}`,
      source: source === 'World' ? undefined : source,
      description: `${source} operation ${index}`,
      cypher: 'MATCH (n) RETURN n',
      materialized: source === 'World' && index === 0,
      params: {},
    })))
    const services = {
      kg: {
        views: async () => ok(views), schema: async () => ok({ labels: [], relationships: [] }),
        runView: async () => ok({ rows: [] }), viewInvocation: async () => ok({ cypher: 'MATCH (n)' }),
        deleteView: async () => ok({ deleted: true }), refreshView: async () => ok({ refreshed: true }),
      },
      watches: {
        list: async () => ok([{ id: 'w1', lensId: 'World-0', name: 'World-0', enabled: true }]),
        create: async () => ok({}), delete: async () => ok(undefined), run: async () => ok(undefined),
        runs: async () => ok([]), changes: async () => ok([]), deliveries: async () => ok([]),
      },
    }
    const host = { selectedView: () => null, subscribeSelection: () => () => {}, onOpenInStudio() {}, onCreateHandler() {} }
    const { container } = await render(h(features.SavedViewsSurface, { services, host }))

    const sidebar = container.querySelector('.viewspage-sidebar')
    const rows = () => [...sidebar.querySelectorAll('.viewsibling')]
    const groups = () => [...sidebar.querySelectorAll('.viewnav-section')].map((section) => section.querySelector('.viewnav-label').textContent)
    assert.equal(container.querySelector('h2'), null, 'the window is already titled, and nothing is chosen yet')
    assert.match(container.querySelector('.viewspage-none').textContent, /Choose a view/)
    assert.equal(rows().length, 103, 'every view is in the list, with no group to open first')
    assert.deepEqual(groups(), ['World · 25', 'drugtrials · 6', 'gov-au · 22', 'gov-uk · 13', 'impromptu · 4', 'movie · 13', 'realm-esg · 17', 'realm-sec · 3'])
    assert.equal(rows()[0].querySelector('small').textContent, 'World operation 0', 'a row says what the view answers')
    assert.equal(rows().filter((row) => row.querySelector('.viewtag')?.textContent === 'watched').length, 1)

    const filter = sidebar.querySelector('.viewnav-filter input')
    assert.equal(filter.placeholder, 'Filter 103 views')
    await act(async () => setInput(filter, 'MOVIE'))
    assert.deepEqual(groups(), ['movie · 13'], 'the filter reads the group as well as the name')
    await act(async () => setInput(filter, 'operation 12'))
    assert.deepEqual(rows().map((row) => row.querySelector('strong').textContent), ['World-12', 'gov-au-12', 'gov-uk-12', 'movie-12', 'realm-esg-12'])
    await act(async () => setInput(filter, 'nothing like this'))
    assert.equal(rows().length, 0)
    assert.match(sidebar.textContent, /No view matches “nothing like this”/)

    await act(async () => setInput(filter, 'movie-3'))
    await act(async () => rows()[0].click())
    assert.equal(container.querySelector('.viewoperation-head h2').textContent, 'movie-3')
    assert.equal(rows()[0].getAttribute('aria-current'), 'page')
    assert.equal(filter.value, 'movie-3', 'choosing a view keeps the filter, so the list does not jump')
  })

  it('keeps a malformed selected view without cypher usable', async () => {
    const services = {
      kg: {
        views: async () => ok([{ name: 'Broken', description: 'Missing query text', materialized: false, params: {} }]),
        schema: async () => ok({ labels: [], relationships: [] }),
        runView: async () => ok({ rows: [] }), viewInvocation: async () => ok({ cypher: '' }),
        deleteView: async () => ok({ deleted: true }), refreshView: async () => ok({ refreshed: true }),
      },
      watches: {
        list: async () => ok([]), create: async () => ok({}), delete: async () => ok(undefined), run: async () => ok(undefined),
        runs: async () => ok([]), changes: async () => ok([]), deliveries: async () => ok([]),
      },
    }
    const host = { selectedView: () => 'Broken/schema', subscribeSelection: () => () => {}, onOpenInStudio() {}, onCreateHandler() {} }
    const { container } = await render(h(features.SavedViewsSurface, { services, host }))

    assert.equal(container.querySelector('.viewoperation-head h2')?.textContent, 'Broken')
    assert.match(container.textContent, /No declared schema labels were found in this operation's query/)
  })

  const c3Services = () => ({
    kg: { views: async () => ok([{ name: 'Alpha', cypher: 'RETURN 1', params: {} }]), schema: async () => ok({ labels: [], relationships: [] }) },
    watches: { list: async () => ok([]), create: async () => ok({}), delete: async () => ok(undefined), run: async () => ok(undefined), runs: async () => ok([]), changes: async () => ok([]), deliveries: async () => ok([]) },
  })
  const c3Host = { selectedView: () => 'Alpha/watch', subscribeSelection: () => () => {}, onOpenInStudio() {}, onCreateHandler() {} }

  it('C3 distinguishes unknown watch state from no watch and retains unsupported/error feedback', async () => {
    const services = c3Services(), pending = []
    services.watches.list = () => new Promise(resolve => pending.push(resolve))
    const { container, root } = await render(h(features.SavedViewsSurface, { services, host: c3Host }))
    const watch = () => container.querySelector('.viewpane[data-view-pane="watch"]')
    assert.match(watch().textContent, /Checking watches/)
    assert.doesNotMatch(watch().textContent, /Watch this/)
    await act(async () => pending.forEach(resolve => resolve({ ok: false, kind: 'failed', status: 503, message: 'Watch backend detail' })))
    assert.match(watch().textContent, /HTTP 503.*Watch backend detail/)
    assert.doesNotMatch(watch().textContent, /Watch this/)
    services.watches.list = async () => ok([])
    await act(async () => button(container, 'Retry watch listing').click())
    assert.match(watch().textContent, /Watch this/)
    for (const status of [401, 403, 404]) {
      const next = c3Services()
      next.watches.list = async () => ({ ok: false, kind: status === 404 ? 'unsupported' : 'unauthorized', status, message: 'Watch backend detail' })
      await act(async () => root.render(h(features.SavedViewsSurface, { services: next, host: c3Host })))
      await flush()
      assert.ok(watch(), 'unsupported watches keep a named section instead of silently redirecting')
      // An old appliance names the upgrade instead of the status and detail behind the missing endpoint.
      if (status === 404) assert.match(watch().textContent, /Could not list watches\. This appliance is older than this feature/)
      else assert.match(watch().textContent, new RegExp(`HTTP ${status}.*Watch backend detail`))
      assert.doesNotMatch(watch().textContent, /Watch this/)
    }
  })

  it('C3 receipt read failures cannot masquerade as no changes or no delivery', async () => {
    for (const endpoint of ['changes', 'deliveries']) {
      const services = c3Services()
      services.watches.list = async () => ok([{ id: 'w1', lensId: 'Alpha', enabled: true }])
      services.watches.runs = async () => ok([{ id: 'r1', status: 'COMPLETED' }])
      services.watches[endpoint] = async () => ({ ok: false, kind: 'failed', status: 503, message: `${endpoint} backend detail` })
      const { container } = await render(h(features.SavedViewsSurface, { services, host: c3Host }))
      const watch = container.querySelector('.viewpane[data-view-pane="watch"]')
      assert.match(watch.textContent, new RegExp(`HTTP 503.*${endpoint} backend detail`))
      assert.ok(button(watch, 'Refresh receipts'))
      assert.equal(watch.querySelector('.receipt'), null)
      services.watches[endpoint] = async () => ok([])
      await act(async () => button(watch, 'Refresh receipts').click())
      assert.match(watch.querySelector('.receipt .stage').textContent, /no recorded changes/)
    }
  })

  it('C3 pending results do not claim no attempt and run failure is announced only once', async () => {
    const services = c3Services(); let finish
    services.kg.runView = () => new Promise(resolve => { finish = resolve })
    const { container } = await render(h(features.SavedViewsSurface, { services, host: c3Host }))
    await act(async () => container.querySelector('.viewrunbar .btn.primary').click())
    const results = container.querySelector('.viewpane[data-view-pane="results"]')
    assert.match(results.textContent, /Running/)
    assert.doesNotMatch(results.textContent, /Nothing run yet/)
    await act(async () => finish({ ok: false, kind: 'failed', status: 503, message: 'Run backend detail' }))
    assert.match(results.textContent, /HTTP 503.*Run backend detail/)
    assert.equal([...container.querySelectorAll('[role="alert"]')].filter(e => e.textContent.includes('Run backend detail')).length, 1)
  })

  /* A run that can be watched and killed: `runView` stays open until the test answers it, and the
     trace is whatever the test emits. */
  const slowRun = () => {
    const services = c3Services(), killed = []
    let emit = () => {}, finish = () => {}
    services.kg.views = async () => ok([{ name: 'Alpha', cypher: 'RETURN 1', params: {} }, { name: 'Beta', cypher: 'RETURN 2', params: {} }])
    services.kg.runView = () => new Promise(resolve => { finish = resolve })
    services.kg.kill = async (runId) => { killed.push(runId); return ok({ runId, killed: true }) }
    services.kg.runs = async () => ok([])
    services.subscribeProgress = (onEvent) => { emit = onEvent }
    const started = async (queryId) => {
      await act(async () => {
        emit({ type: 'query.started', queryId, userId: 'u', seq: 0, atMs: 0, cypher: 'RETURN 1' })
        emit({ type: 'stage.started', queryId, userId: 'u', seq: 1, atMs: 0, stage: 1, producer: 'digest', targetLabel: 'Digest', anchorLabel: 'Document', anchorCount: 3 })
      })
    }
    return { services, killed, started, finish: (outcome) => act(async () => finish(outcome)) }
  }
  const runHost = () => {
    let route = 'Alpha'; const listeners = new Set()
    return {
      host: {
        selectedView: () => route,
        subscribeSelection: listener => { listeners.add(listener); return () => listeners.delete(listener) },
        navigateToView: (name, destination) => { route = name ? name + (destination === 'open' ? '' : '/' + destination) : '' },
        onOpenInStudio() {}, onCreateHandler() {},
      },
    }
  }
  const cancelButton = (container) => container.querySelector('[data-view-cancel]')

  it('a running view can be cancelled, and a cancelled run is not reported as zero rows', async () => {
    const { services, killed, started, finish } = slowRun()
    const { container } = await render(h(features.SavedViewsSurface, { services, host: runHost().host }))
    assert.equal(cancelButton(container), null, 'nothing to cancel before a run')
    await act(async () => container.querySelector('.viewrunbar .btn.primary').click())
    await started('q1')
    const results = container.querySelector('.viewpane[data-view-pane="results"]')
    assert.match(results.querySelector('.viewrun-trace').textContent, /Stage 1: digest → Digest, from 3 Documents/)
    assert.match(results.querySelector('.viewrun-wait').textContent, /Running….*last step: Stage 1: digest/)
    await act(async () => cancelButton(container).click())
    assert.deepEqual(killed, ['q1'], 'the run the trace bound is the run killed')
    assert.match(results.textContent, /Cancel requested/)
    await finish(ok({ rows: [], rowCount: 0, reason: 'KILLED', hint: 'Kept so far.' }))
    assert.match(results.textContent, /Cancelled\. Kept so far\./)
    assert.doesNotMatch(results.textContent, /0 row\(s\)|No rows|Nothing run yet/)
    assert.equal(cancelButton(container), null)
    assert.equal(results.querySelector('.viewrun-wait'), null)
    assert.ok(results.querySelector('.viewrun-trace'), 'the trace stays as the account of how far it got')
  })

  it('a view not run while the world rebuilds says so in the engine\'s words, never as zero rows', async () => {
    const { services, started, finish } = slowRun()
    const { container } = await render(h(features.SavedViewsSurface, { services, host: runHost().host }))
    await act(async () => container.querySelector('.viewrunbar .btn.primary').click())
    await started('q1')
    const hint = 'Not run: the world is rebuilding to take in a change (a key stored, a realm installed or refreshed, a setting saved), and it had not finished after 30 s. Ask again in about 4 s.'
    await finish(ok({ rows: [], rowCount: 0, reason: 'WORLD_REBUILDING', hint }))
    const results = container.querySelector('.viewpane[data-view-pane="results"]')
    const status = [...results.querySelectorAll('.status')].find(e => e.textContent.includes('rebuilding'))
    assert.equal(status.textContent, hint, 'the hint is shown as the server wrote it')
    assert.ok(status.classList.contains('caution'), 'retryable, so caution rather than error')
    assert.equal(results.querySelector('[role="alert"]'), null, 'not reported as a failure')
    assert.doesNotMatch(results.textContent, /0 row\(s\)|No rows/)
    assert.ok(container.querySelector('.viewrunbar .btn.primary:not([disabled])'), 'Run stays available to ask again')
  })

  it('a slow run says how long there has been no result', async () => {
    const { services, started } = slowRun()
    const realNow = performance.now.bind(performance); let skew = 0
    performance.now = () => realNow() + skew
    try {
      const { container } = await render(h(features.SavedViewsSurface, { services, host: runHost().host }))
      await act(async () => container.querySelector('.viewrunbar .btn.primary').click())
      await started('q1')
      skew = 64_000
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 1100)) })
      assert.match(container.querySelector('.viewrun-wait').textContent, /^No result for 1 min [5-6] s · last step: Stage 1/)
    } finally {
      performance.now = realNow
    }
  })

  it('leaving a running view cancels its run and its late answer lands nowhere', async () => {
    const { services, killed, started, finish } = slowRun()
    const { container } = await render(h(features.SavedViewsSurface, { services, host: runHost().host }))
    await act(async () => container.querySelector('.viewrunbar .btn.primary').click())
    await started('q1')
    await act(async () => [...container.querySelectorAll('.viewsibling')].find(e => e.textContent.includes('Beta')).click())
    await flush()
    assert.deepEqual(killed, ['q1'], 'cancelled without asking')
    assert.equal(container.querySelector('.viewoperation-title h2').textContent, 'Beta')
    assert.equal(cancelButton(container), null)
    await finish(ok({ rows: [{ id: 'late' }], rowCount: 1 }))
    const results = container.querySelector('.viewpane[data-view-pane="results"]')
    assert.match(results.textContent, /Nothing run yet/)
    assert.doesNotMatch(results.textContent, /late|1 row/)
  })

  it('a run nobody named is cancelled only when it is the one run in flight', async () => {
    const { services, killed } = slowRun()
    services.subscribeProgress = undefined
    let inFlight = [{ runId: 'a', cypher: 'X', startedAt: 1 }, { runId: 'b', cypher: 'Y', startedAt: 2 }]
    services.kg.runs = async () => ok(inFlight)
    const { container } = await render(h(features.SavedViewsSurface, { services, host: runHost().host }))
    await act(async () => container.querySelector('.viewrunbar .btn.primary').click())
    await act(async () => cancelButton(container).click())
    assert.deepEqual(killed, [], 'two candidates cancel nothing')
    assert.match(container.textContent, /nothing was cancelled/)
    inFlight = [{ runId: 'b', cypher: 'Y', startedAt: 2 }]
    await act(async () => cancelButton(container).click())
    assert.deepEqual(killed, ['b'])
  })

  it('a deadline that passes while the run is still going cancels it, and a host without kill offers no Cancel', async () => {
    const { services, killed, started, finish } = slowRun()
    const { container, root } = await render(h(features.SavedViewsSurface, { services, host: runHost().host }))
    await act(async () => container.querySelector('.viewrunbar .btn.primary').click())
    await started('q1')
    await finish({ ok: false, kind: 'unreachable', message: 'The appliance did not answer within 180000ms' })
    await flush()
    assert.deepEqual(killed, ['q1'])
    assert.match(container.textContent, /did not answer within 180000ms The query was still running, so it was cancelled/)

    const old = slowRun().services
    delete old.kg.kill
    await act(async () => root.render(h(features.SavedViewsSurface, { services: old, host: runHost().host })))
    await flush()
    await act(async () => container.querySelector('.viewrunbar .btn.primary').click())
    assert.match(container.querySelector('.viewrun-wait').textContent, /Running/)
    assert.equal(cancelButton(container), null)
  })

  it('C3 watch action failures retain status and never claim a failed stop succeeded', async () => {
    const services = c3Services(); let watched = false
    services.watches.list = async () => ok(watched ? [{ id: 'w1', lensId: 'Alpha', enabled: true }] : [])
    services.watches.create = async () => ({ ok: false, kind: 'failed', status: 503, message: 'Create detail' })
    const { container } = await render(h(features.SavedViewsSurface, { services, host: c3Host }))
    await act(async () => button(container, 'Watch this').click())
    assert.match(container.textContent, /HTTP 503.*Create detail/)
    services.watches.create = async () => { watched = true; return ok({}) }
    await act(async () => button(container, 'Watch this').click())
    assert.match(container.textContent, /No runs listed yet/)
    assert.ok(button(container, 'Refresh receipts'))
    services.watches.run = async () => ({ ok: false, kind: 'unauthorized', status: 403, message: 'Run watch detail' })
    await act(async () => button(container, 'Run it now').click())
    assert.match(container.textContent, /HTTP 403.*administrator.*Run watch detail/)
    services.watches.delete = async () => ({ ok: false, kind: 'failed', status: 503, message: 'Stop detail' })
    await act(async () => button(container, 'Stop watching').click())
    assert.match(container.textContent, /HTTP 503.*Stop detail/)
    assert.ok(button(container, 'Run it now'))
    assert.doesNotMatch(container.textContent, /Watch stopped|Nothing is publishing/)
  })

  it('keeps every view in the list beside the chosen one and renders ordered operation sections under a top nav', async () => {
    const navigations = []
    const listeners = new Set()
    let route = null
    const views = [
      { name: 'Alpha', description: 'First world operation', cypher: 'MATCH (a:AlphaLabel) RETURN a', materialized: false, params: {} },
      { name: 'Beta', description: 'Second world operation', cypher: 'MATCH (b:BetaLabel) RETURN b', materialized: false, params: {} },
      { name: 'Gamma', source: 'movie', description: 'Movie operation', cypher: 'MATCH (m:Movie) RETURN m', materialized: false, params: {} },
    ]
    const services = {
      kg: {
        views: async () => ok(views),
        schema: async () => ok({ labels: [
          { label: 'AlphaLabel', anchor: true, exhaustive: true, sampleCount: 1, properties: [] },
          { label: 'BetaLabel', anchor: true, exhaustive: true, sampleCount: 1, properties: [] },
        ], relationships: [] }),
        runView: async () => ok({ rows: [] }), viewInvocation: async () => ok({ cypher: 'MATCH (n)' }),
        deleteView: async () => ok({ deleted: true }), refreshView: async () => ok({ refreshed: true }),
      },
      watches: {
        list: async () => ok([]), create: async () => ok({}), delete: async () => ok(undefined), run: async () => ok(undefined),
        runs: async () => ok([]), changes: async () => ok([]), deliveries: async () => ok([]),
      },
    }
    const host = {
      selectedView: () => route,
      subscribeSelection: (listener) => { listeners.add(listener); return () => listeners.delete(listener) },
      navigateToView: (name, destination, replace) => { navigations.push([name, destination, replace]); route = name ? `${name}${destination === 'open' ? '' : `/${destination}`}` : null },
      onOpenInStudio() {}, onCreateHandler() {},
    }
    const { container } = await render(h(features.SavedViewsSurface, { services, host }))
    await act(async () => button(container, 'Alpha').click())

    assert.equal(container.querySelector('.viewspage-sidebar')?.querySelectorAll('.viewsibling').length, 3, 'another realm\'s views stay one click away')
    assert.deepEqual([...container.querySelectorAll('.viewspage-sidebar .viewnav-section')].map((section) => section.dataset.viewgroup), ['World', 'movie'])
    assert.equal(container.querySelector('.viewspage-sidebar')?.querySelectorAll('.viewpane-link').length, 0)
    assert.equal(container.querySelector('.viewspage-mobile-nav summary')?.textContent.includes('Browse viewsWorld · Alpha'), true)
    assert.deepEqual([...container.querySelectorAll('.viewoperation-nav button')].map((item) => item.textContent), ['Results', 'Schema', 'Watch / receipts'])
    assert.deepEqual([...container.querySelectorAll('.viewpane')].map((item) => item.dataset.viewPane), ['results', 'schema', 'watch'])
    assert.deepEqual([...container.querySelectorAll('.viewpane')].map((item) => item.hidden), [false, true, true], 'one pane shows at a time')
    assert.equal(container.querySelector('.viewpane[data-view-pane="watch"] select')?.getAttribute('aria-label'), 'Watch schedule')
    assert.equal(container.querySelector('.viewoperation-head h2')?.textContent, 'Alpha')
    await act(async () => button(container, 'Schema').click())
    assert.equal(container.querySelector('.viewpane[data-view-pane="schema"]').hidden, false)
    assert.equal(container.querySelector('.viewpane[data-view-pane="results"]').hidden, true)
    assert.equal(container.querySelectorAll('.viewschema-label').length, 1)
    await act(async () => button(container, 'Beta').click())
    assert.equal(container.querySelector('.viewoperation-head h2')?.textContent, 'Beta')
    assert.equal(button(container, 'Schema').getAttribute('aria-selected'), 'true')
    assert.deepEqual(navigations.slice(-3), [
      ['Alpha', 'open', false],
      ['Alpha', 'schema', true],
      ['Beta', 'schema', false],
    ])
  })

  it('restores a selected operation pane from the route and can drive a run of that same operation', async () => {
    let route = 'Alpha/schema'
    let runs = 0
    const listeners = new Set()
    const services = {
      kg: {
        views: async () => ok([{ name: 'Alpha', description: 'A', cypher: 'RETURN 1', materialized: false, params: {} }]),
        schema: async () => ok({ labels: [], relationships: [] }), runView: async () => { runs += 1; return ok({ rows: [{ id: 1 }], rowCount: 1 }) },
        viewInvocation: async () => ok({ cypher: 'RETURN 1' }), deleteView: async () => ok({ deleted: true }), refreshView: async () => ok({ refreshed: true }),
      },
      watches: { list: async () => ok([]), create: async () => ok({}), delete: async () => ok(undefined), run: async () => ok(undefined), runs: async () => ok([]), changes: async () => ok([]), deliveries: async () => ok([]) },
    }
    const host = {
      selectedView: () => route,
      subscribeSelection: (listener) => { listeners.add(listener); return () => listeners.delete(listener) },
      navigateToView: (name, destination) => { route = name ? `${name}/${destination}` : null },
      onOpenInStudio() {}, onCreateHandler() {},
    }
    const { container } = await render(h(features.SavedViewsSurface, { services, host }))
    assert.equal(container.querySelector('.viewoperation-head h2')?.textContent, 'Alpha')
    assert.equal(button(container, 'Schema').getAttribute('aria-selected'), 'true')
    assert.equal(container.querySelector('.viewpane[data-view-pane="schema"]').hidden, false)

    route = 'Alpha/run'
    await act(async () => { for (const listener of listeners) listener() })
    await flush()
    assert.equal(runs, 1)
    assert.equal(button(container, 'Results').getAttribute('aria-selected'), 'true')
    assert.equal(container.querySelector('.viewpane[data-view-pane="results"]').hidden, false)
    assert.equal(container.querySelectorAll('.view-results tbody tr').length, 1)
  })
  it('preserves populated active-sibling state but resets a different sibling', async () => {
    {
      let route = 'Alpha'
      const calls = []
      const services = {
        kg: {
          views: async () => ok(['Alpha', 'Beta'].map((name) => ({ name, cypher: 'RETURN $minYear', source: 'movie', params: { minYear: { type: 'int', default: name === 'Alpha' ? 2000 : 1984 } } }))),
          schema: async () => ok({ labels: [], relationships: [] }),
          runView: async (name, args) => { calls.push([name, args]); return ok({ rows: [{ id: 7 }], warnings: ['server warning'] }) },
        },
        watches: {
          list: async () => ok([{ id: 'watch-1', lensId: 'Alpha', cron: '0 */15 * * * *', delivery: { channel: 'signal' } }]),
          runs: async () => ok([{ id: 'receipt-1', status: 'COMPLETED' }]), changes: async () => ok([]), deliveries: async () => ok([]),
        },
      }
      const host = {
        selectedView: () => route, subscribeSelection: () => () => {},
        navigateToView: (name, destination) => { route = name + (destination === 'open' ? '' : '/' + destination) },
        onOpenInStudio() {}, onCreateHandler() {},
      }
      const { container } = await render(h(features.SavedViewsSurface, { services, host }))
      await act(async () => setInput(container.querySelector('.viewrunbar input'), '2017'))
      await act(async () => container.querySelector('.viewrunbar .btn.primary').click())
      await flush()
      assert.deepEqual(calls, [['Alpha', { minYear: '2017' }]])
      const watch = container.querySelector('.viewpane[data-view-pane="watch"]')
      const watchText = watch.textContent
      assert.match(watchText, /watching/)
      assert.equal(watch.querySelectorAll('.receipt').length, 1)
      for (const pane of ['results', 'schema', 'watch']) {
        await act(async () => container.querySelector(`.viewoperation-nav [data-view-pane="${pane}"]`).click())
        await act(async () => { await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))) })
        const routeBefore = route
        await act(async () => container.querySelector('.viewspage-sidebar .viewsibling.active').click())
        await act(async () => { await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))) })
        assert.equal(container.querySelector('.viewrunbar input').value, '2017')
        assert.equal(container.querySelector('[data-state="view.ran"]').hidden, false)
        assert.equal(container.querySelectorAll('.view-results tbody tr').length, 1)
        assert.match(container.querySelector('.results-foot .status').textContent, /server warning/)
        assert.equal(container.querySelector('.viewpane[data-view-pane="watch"]'), watch)
        assert.equal(watch.textContent, watchText)
        assert.equal(route, routeBefore)
        assert.equal(container.querySelector('.viewoperation-nav-link.active').dataset.viewPane, pane)
        assert.equal(calls.length, 1, 'reselection does not rerun')
      }
      await act(async () => [...container.querySelectorAll('.viewspage-sidebar .viewsibling')].find(e => e.querySelector('strong').textContent === 'Beta').click())
      assert.equal(container.querySelector('.viewrunbar input').value, '1984')
      assert.equal(container.querySelector('[data-state="view.ran"]').hidden, true)
      assert.equal(container.querySelectorAll('.view-results tbody tr').length, 0)
      assert.equal(container.querySelector('.results-foot .status').textContent, '')
      await act(async () => container.querySelector('.viewrunbar .btn.primary').click())
      assert.deepEqual(calls, [['Alpha', { minYear: '2017' }], ['Beta', { minYear: '1984' }]])
    }
  })

  for (const entry of ['mounted', 'cold']) it(`submits explicit run-route arguments for ${entry} views without stale state`, async () => {
    const originalScrollIntoView = HTMLElement.prototype.scrollIntoView
    HTMLElement.prototype.scrollIntoView = () => {}
    try {
      let route = entry === 'cold' ? 'Alpha/run?minYear=2021&optional=' : 'Alpha'
      const listeners = new Set(), calls = []
      const services = {
        kg: {
          views: async () => ok([
            { name: 'Alpha', cypher: 'RETURN $minYear', params: { minYear: { default: 2000 }, keep: { default: 'kept' }, optional: { default: 'fallback' } } },
            { name: 'Beta', cypher: 'RETURN $minYear', params: { minYear: { default: 1984 }, betaOnly: { default: 'B' } } },
            { name: 'Plain', cypher: 'RETURN 1', params: {} },
          ]),
          schema: async () => ok({ labels: [], relationships: [] }),
          runView: async (name, args) => { calls.push([name, args]); return ok({ rows: [{ name }], rowCount: 1 }) },
        },
        watches: { list: async () => ok([]) },
      }
      const host = {
        selectedView: () => route,
        subscribeSelection: listener => { listeners.add(listener); return () => listeners.delete(listener) },
        navigateToView: (name, destination) => { route = name + (destination === 'open' ? '' : '/' + destination) },
        onOpenInStudio() {}, onCreateHandler() {},
      }
      const drive = async destination => {
        await act(async () => { route = destination; for (const listener of listeners) listener() })
        await flush()
      }
      const { container } = await render(h(features.SavedViewsSurface, { services, host }))
      if (entry === 'mounted') {
        await act(async () => {
          const inputs = container.querySelectorAll('.viewrunbar input')
          setInput(inputs[0], '2017'); setInput(inputs[1], 'custom'); setInput(inputs[2], '')
        })
        await drive('Alpha/run?minYear=2021')
      }
      assert.deepEqual(calls, [['Alpha', { minYear: '2021', keep: entry === 'mounted' ? 'custom' : 'kept' }]])
      assert.equal(container.querySelector('.viewrunbar input').value, '2021')
      assert.equal(container.querySelector('.viewoperation-nav-link.active').dataset.viewPane, 'results')
      assert.equal(container.querySelector('[data-state="view.ran"]').hidden, false)

      await drive('Alpha/run?minYear=2022&keep=&optional=next')
      assert.deepEqual(calls[1], ['Alpha', { minYear: '2022', optional: 'next' }])
      assert.deepEqual([...container.querySelectorAll('.viewrunbar input')].map(e => e.value), ['2022', '', 'next'])
      await drive('Alpha/run')
      assert.deepEqual(calls[2], ['Alpha', { minYear: '2022', optional: 'next' }], 'a run without query arguments uses current supplied values')
      await drive('Beta/run?minYear=1999')
      assert.deepEqual(calls[3], ['Beta', { minYear: '1999', betaOnly: 'B' }], 'a different view uses its defaults, never the previous view or arguments')
      assert.deepEqual([...container.querySelectorAll('.viewrunbar input')].map(e => e.value), ['1999', 'B'])
      await drive('Plain/run')
      assert.deepEqual(calls[4], ['Plain', {}], 'a parameterless view receives an empty argument object')
      assert.equal(calls.length, 5, 'every driven route executes exactly once')
    } finally { HTMLElement.prototype.scrollIntoView = originalScrollIntoView }
  })

  /*
   * The selected view's Cypher: one editor at two sizes, an edited body that runs without being
   * saved, and saving that replaces only the user's own view — a realm's becomes a copy.
   */
  const editorFixture = ({ views, saveView } = {}) => {
    const calls = { runView: [], execute: [], saveView: [], navigations: [] }
    let route = null
    const listeners = new Set()
    let list = views ?? [
      { name: 'Mine', source: 'saved', description: 'Mine', cypher: 'MATCH (b:Bill) RETURN b LIMIT $limit', materialized: false, params: { limit: { type: 'int', default: 10 } } },
      { name: 'Stock', source: 'ledger', description: 'Stock', cypher: 'MATCH (s:Stock) RETURN s', materialized: false, params: {} },
    ]
    const services = {
      kg: {
        views: async () => ok(list),
        schema: async () => ok({ labels: [], relationships: [] }),
        runView: async (name, args) => { calls.runView.push([name, args]); return ok({ rows: [{ id: 'saved' }], rowCount: 1 }) },
        execute: async (cypher, options) => { calls.execute.push([cypher, options]); return ok({ rows: [{ id: 'draft' }], rowCount: 1 }) },
        saveView: saveView ?? (async (spec) => {
          calls.saveView.push(spec)
          list = [...list.filter((v) => v.name !== spec.name), { ...spec, source: 'saved' }]
          return ok({ ok: true, name: spec.name })
        }),
        viewInvocation: async () => ok({ cypher: 'RETURN 1' }), deleteView: async () => ok({ deleted: true }), refreshView: async () => ok({ refreshed: true }),
      },
      watches: { list: async () => ok([]), create: async () => ok({}), delete: async () => ok(undefined), run: async () => ok(undefined), runs: async () => ok([]), changes: async () => ok([]), deliveries: async () => ok([]) },
    }
    const host = {
      selectedView: () => route,
      subscribeSelection: (listener) => { listeners.add(listener); return () => listeners.delete(listener) },
      navigateToView: (name, destination) => { calls.navigations.push([name, destination]); route = name ? `${name}${destination === 'open' ? '' : `/${destination}`}` : null },
      onOpenInStudio() {}, onCreateHandler() {},
    }
    const open = async (name) => {
      route = name
      const rendered = await render(h(features.SavedViewsSurface, { services, host }))
      return rendered.container
    }
    return { calls, open }
  }
  const editorOf = (container) => container.querySelector('.viewcypher .CodeMirror').CodeMirror
  const editorSize = (container) => {
    const panel = container.querySelector('.viewcypher')
    return panel.hidden ? 'closed' : panel.classList.contains('viewcypher-full') ? 'full' : 'mini'
  }

  it('labels where a view comes from, and offers Delete only on the user\'s own', async () => {
    const { open } = editorFixture()
    let container = await open('Mine')
    assert.equal(container.querySelector('.viewtag-origin').textContent, 'Yours')
    assert.ok(button(container, 'Delete'))
    container.remove()
    container = await open('Stock')
    assert.equal(container.querySelector('.viewtag-origin').textContent, 'ledger realm')
    assert.deepEqual([...container.querySelector('.viewtag-origin').classList], ['viewtag', 'viewtag-origin', 'from-realm'], 'no bare `realm` class: a host styles its realm cards with that name')
    assert.equal(button(container, 'Delete'), undefined)
  })

  it('opens the Cypher small, grows it over the results, and steps back down on Escape', async () => {
    const { open } = editorFixture()
    const container = await open('Mine')
    assert.equal(editorSize(container), 'closed')
    await act(async () => button(container, 'Cypher').click())
    assert.equal(editorSize(container), 'mini')
    assert.equal(editorOf(container).getValue(), 'MATCH (b:Bill) RETURN b LIMIT $limit')
    await act(async () => button(container, 'Expand').click())
    assert.equal(editorSize(container), 'full')
    assert.match(container.querySelector('.viewcypher-peek').textContent, /Results underneath/)
    assert.ok(container.querySelector('.viewoperation-body.covered'))
    await act(async () => container.querySelector('.viewcypher').querySelector('.CodeMirror textarea').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    assert.equal(editorSize(container), 'mini', 'Escape from the full editor returns to the small one')
    await act(async () => button(container, 'Expand').click())
    await act(async () => button(container, 'Shrink').click())
    assert.equal(editorSize(container), 'mini')
    await act(async () => container.querySelector('.viewcypher').querySelector('.CodeMirror textarea').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    assert.equal(editorSize(container), 'closed')
  })

  it('runs an edited body with the view\'s params without saving it, and Run closes the editor', async () => {
    const { calls, open } = editorFixture()
    const container = await open('Mine')
    await act(async () => button(container, 'Cypher').click())
    await act(async () => button(container, 'Expand').click())
    await act(async () => editorOf(container).setValue('MATCH (b:Bill) RETURN b.amount LIMIT $limit'))
    assert.match(button(container, 'Cypher').textContent, /•/, 'the Cypher button shows an unsaved edit')
    await act(async () => setInput(container.querySelector('.viewrunbar input'), '3'))
    await act(async () => container.querySelector('.viewrunbar .btn.primary').click())
    await flush()
    assert.deepEqual(calls.execute, [['MATCH (b:Bill) RETURN b.amount LIMIT $limit', { params: { limit: { type: 'int', default: 10 } }, args: { limit: '3' } }]])
    assert.deepEqual(calls.runView, [])
    assert.deepEqual(calls.saveView, [], 'running never saves')
    assert.equal(editorSize(container), 'closed')
    assert.match(container.querySelector('.results-foot .status').textContent, /edited query, not saved/)

    await act(async () => button(container, 'Cypher').click())
    await act(async () => button(container, 'Revert').click())
    await act(async () => container.querySelector('.viewrunbar .btn.primary').click())
    await flush()
    assert.deepEqual(calls.runView, [['Mine', { limit: '3' }]], 'an unedited view runs as saved')
  })

  it('saves the user\'s own view in place, and Undo puts the previous body back', async () => {
    const { calls, open } = editorFixture()
    const container = await open('Mine')
    await act(async () => button(container, 'Cypher').click())
    assert.equal(button(container, 'Save').disabled, true, 'nothing to save until the query is edited')
    await act(async () => editorOf(container).setValue('MATCH (b:Bill) RETURN b LIMIT 5'))
    await act(async () => button(container, 'Save').click())
    await flush()
    assert.equal(calls.saveView.length, 1)
    assert.deepEqual(
      { name: calls.saveView[0].name, cypher: calls.saveView[0].cypher, params: calls.saveView[0].params },
      { name: 'Mine', cypher: 'MATCH (b:Bill) RETURN b LIMIT 5', params: { limit: { type: 'int', default: 10 } } },
    )
    assert.match(container.querySelector('.viewcypher-note').textContent, /Saved/)
    assert.doesNotMatch(button(container, 'Cypher').textContent, /•/)
    await act(async () => button(container, 'Undo').click())
    await flush()
    assert.equal(calls.saveView[1].cypher, 'MATCH (b:Bill) RETURN b LIMIT $limit')
    assert.equal(editorOf(container).getValue(), 'MATCH (b:Bill) RETURN b LIMIT $limit')
    assert.match(container.querySelector('.viewcypher-note').textContent, /Restored/)
  })

  it('saves a realm view as a named copy, explaining why, and moves to the copy', async () => {
    const { calls, open } = editorFixture()
    const container = await open('Stock')
    await act(async () => button(container, 'Cypher').click())
    await act(async () => editorOf(container).setValue('MATCH (s:Stock) WHERE s.qty < 5 RETURN s'))
    await act(async () => button(container, 'Save as copy').click())
    const dialog = container.querySelector('.viewcopy')
    assert.match(dialog.textContent, /comes from the ledger realm/)
    assert.match(dialog.textContent, /updates to the ledger realm won't reach your copy/)
    const name = dialog.querySelector('input')
    assert.equal(name.value, 'Stock_copy')
    assert.deepEqual(calls.saveView, [], 'opening the dialog saves nothing')

    await act(async () => setInput(name, 'Mine'))
    await act(async () => dialog.querySelector('button[type="submit"]').click())
    assert.match(dialog.textContent, /A view named Mine already exists/)
    await act(async () => setInput(name, '2low'))
    await act(async () => dialog.querySelector('button[type="submit"]').click())
    assert.match(dialog.textContent, /letters, digits and underscores/i)
    assert.deepEqual(calls.saveView, [], 'names the appliance would refuse never leave the dialog')

    await act(async () => setInput(name, 'low_stock'))
    await act(async () => dialog.querySelector('button[type="submit"]').click())
    await flush()
    assert.deepEqual([calls.saveView[0].name, calls.saveView[0].cypher], ['low_stock', 'MATCH (s:Stock) WHERE s.qty < 5 RETURN s'])
    assert.equal(container.querySelector('.viewcopy'), null)
    assert.equal(container.querySelector('.viewoperation-head h2').textContent, 'low_stock')
    assert.equal(container.querySelector('.viewtag-origin').textContent, 'Yours')
    assert.deepEqual(calls.navigations.at(-1), ['low_stock', 'open'])
    assert.match(container.querySelector('.viewcypher-note').textContent, /Saved as low_stock/)
  })

  it('keeps the dialog open with the appliance\'s reason when a copy is refused', async () => {
    const { open } = editorFixture({ saveView: async () => refused('the body does not parse') })
    const container = await open('Stock')
    await act(async () => button(container, 'Cypher').click())
    await act(async () => editorOf(container).setValue('MATCH (s'))
    await act(async () => button(container, 'Save as copy').click())
    await act(async () => container.querySelector('.viewcopy button[type="submit"]').click())
    await flush()
    assert.match(container.querySelector('.viewcopy').textContent, /Could not save 'Stock_copy'.*the body does not parse/)
  })

  it('runs grouped views with typed parameters and hands a typed handler draft to the host', async () => {
    const runs = []
    const drafts = []
    const views = [{ name: 'Overdue', source: 'finance', cypher: 'MATCH (n)', params: { state: { default: 'late' } } }]
    const services = {
      kg: {
        views: async () => ok(views), schema: async () => ok({ labels: [], relationships: [] }),
        runView: async (name, args) => { runs.push([name, args]); return ok({ rows: Array.from({ length: 103 }, (_, id) => ({ id })), rowCount: 103 }) },
        viewInvocation: async () => ok({ cypher: 'MATCH (n)' }),
        deleteView: async () => ok({ deleted: true }),
        refreshView: async () => ok({ refreshed: true }),
      },
      watches: {
        list: async () => ok([{ id: 'w1', lensId: 'Overdue', name: 'Overdue', cron: null, enabled: true, delivery: { channel: 'signal' } }]),
        create: async (value) => ok({ id: 'w1', ...value, enabled: true }),
        delete: async () => ok(undefined), run: async () => ok(undefined),
        runs: async () => ok([]), changes: async () => ok([]), deliveries: async () => ok([]),
      },
    }
    const host = {
      selectedView: () => null, subscribeSelection: () => () => {},
      onOpenInStudio() {}, onCreateHandler: (draft) => drafts.push(draft),
    }
    const { container } = await render(h(features.SavedViewsSurface, { services, host }))
    await act(async () => button(container, 'Overdue').click())
    await act(async () => container.querySelector('.viewrunbar .btn.primary').click())
    assert.deepEqual(runs, [['Overdue', { state: 'late' }]])
    assert.equal(container.querySelector('.view-results td')?.dataset.label, 'id')
    assert.equal(container.querySelectorAll('.view-results tbody tr').length, 103)
    assert.equal(container.querySelector('.view-results tbody tr:last-child td')?.textContent, '102')
    await act(async () => button(container, 'Watch / receipts').click())
    await act(async () => button(container, 'Write an agent').click())
    assert.deepEqual(drafts, [{ signalType: 'view.Overdue.changed', view: 'Overdue' }])
    await act(async () => button(container, 'Results').click())
    assert.equal(container.querySelectorAll('.view-results tbody tr').length, 103)
  })

  it('opens an existing agent as an identity-preserving, field-preserving edit', async () => {
    const saved = []
    const existing = {
      name: 'invoice-watch',
      description: 'Escalates overdue invoices',
      source: "console.log('old')",
      signalType: 'InvoiceOverdue',
      schedule: '0 0 9 * * *',
      autonomous: true,
      inputTypeNames: ['Invoice'],
      outputTypeName: 'Escalation',
      skills: ['collections'],
    }
    const services = {
      kg: { schema: async () => ok({ labels: [], relationships: [] }) },
      handlers: {
        list: async () => ok({ yours: [{ ...existing, active: true }], available: [] }),
        open: async () => ok(existing),
        validate: async () => ok({ valid: true, violations: [], durationMs: 1 }),
        dryRun: async () => ok({ ok: true, stdout: '', ranAgainst: { signalType: 'cron', signalId: 'tick-1' } }),
        setEnabled: async () => ok({ enabled: true }),
        delete: async () => ok({ deleted: true }),
      },
      generateHandler: async () => ok({ source: '', valid: true, attempts: 1 }),
      saveHandler: async (request) => { saved.push(request); return ok({ ok: true, message: 'updated' }) },
      gatewayInterfaces: async () => ok('export interface GatewayContext {}'),
      signalTypes: async () => ok([]), worldSkills: async () => ok([]),
    }
    const { container } = await render(h(features.HandlerStudioSurface, { services }))
    const editor = container.querySelector('.CodeMirror').CodeMirror
    assert.equal(editor.getInputField().getAttribute('aria-label'), 'Agent code')
    assert.equal(editor.getScrollerElement().tabIndex, 0)
    await act(async () => button(container, 'invoice-watch').click())
    await flush()

    const fields = [...container.querySelectorAll('.saveform input')]
    assert.equal(fields[0].value, existing.name)
    assert.equal(fields[0].readOnly, true)
    assert.equal(fields[0].disabled, false)
    assert.match(container.textContent, /Name identifies this routine\. Saving updates it in place\./)
    assert.equal(fields[1].value, existing.signalType)
    assert.equal(fields[2].value, existing.schedule)
    assert.equal(fields[3].checked, true)

    await act(async () => button(container, 'Save routine').click())
    await flush()
    assert.deepEqual(saved, [existing])

    await act(async () => button(container, 'New routine').click())
    const freshFields = [...container.querySelectorAll('.saveform input')]
    assert.equal(freshFields[0].value, '')
    assert.equal(freshFields[0].readOnly, false)
    assert.equal(freshFields[1].value, '')
    assert.equal(freshFields[2].value, '')
    assert.equal(freshFields[3].checked, false)
    assert.equal(container.querySelector('.CodeMirror').CodeMirror.getValue().includes('triggered by'), true)
  })

  it('New agent resets a newly saved agent before creating another', async () => {
    const saved = []
    let yours = []
    const services = {
      kg: { schema: async () => ok({ labels: [], relationships: [] }) },
      handlers: {
        list: async () => ok({ yours: yours.map((entry) => ({ ...entry })), available: [] }),
        open: async () => refused('absent'),
        validate: async () => ok({ valid: true, violations: [], durationMs: 1 }),
        dryRun: async () => ok({ ok: true, stdout: '', ranAgainst: { signalType: 'cron', signalId: 'tick-1' } }),
        setEnabled: async () => ok({ enabled: true }), delete: async () => ok({ deleted: true }),
      },
      generateHandler: async () => ok({ source: '', valid: true, attempts: 1 }),
      saveHandler: async (request) => {
        saved.push(request)
        yours = [{ ...request, active: false, autonomous: request.autonomous ?? false }]
        return ok({ ok: true, message: 'saved' })
      },
      gatewayInterfaces: async () => ok('export interface GatewayContext {}'),
      signalTypes: async () => ok([]),
      worldSkills: async () => ok([{ name: 'collections', description: 'Collections' }]),
    }
    const { container } = await render(h(features.HandlerStudioSurface, { services }))
    const form = () => [...container.querySelectorAll('.saveform input')]
    const editor = container.querySelector('.CodeMirror').CodeMirror

    await act(async () => setInput(form()[0], 'first-agent'))
    await act(async () => setInput(form()[1], 'FirstSignal'))
    await act(async () => setInput(form()[2], '0 0 9 * * *'))
    await act(async () => form()[3].click())
    await act(async () => button(container, 'collections').click())
    await act(async () => editor.setValue("console.log('first')"))
    await act(async () => button(container, 'Save routine').click())
    await flush()
    assert.equal(form()[0].readOnly, true)

    await act(async () => button(container, 'New routine').click())
    assert.equal(form()[0].value, '')
    assert.equal(form()[0].readOnly, false)
    assert.equal(form()[1].value, '')
    assert.equal(form()[2].value, '')
    assert.equal(form()[3].checked, false)
    assert.equal(button(container, 'collections').getAttribute('aria-pressed'), 'false')
    assert.match(editor.getValue(), /triggered by/)

    await act(async () => setInput(form()[0], 'second-agent'))
    await act(async () => editor.setValue("console.log('second')"))
    await act(async () => button(container, 'Save routine').click())
    await flush()
    assert.deepEqual(saved.map(({ name }) => name), ['first-agent', 'second-agent'])
  })

  it('keeps the opened form in sync across watching, acting, idle, and watching again', async () => {
    const saves = []
    const enabled = []
    const action = {
      name: 'watcher', description: 'Watcher', source: "console.log('watch')", signalType: 'IssueChanged',
      schedule: '0 0 8 * * *', autonomous: false, active: true, inputTypeNames: ['Issue'], outputTypeName: 'void', skills: ['issues'],
    }
    const openShape = () => { const { active: _active, ...spec } = action; return { ...spec, inputTypeNames: [...spec.inputTypeNames], skills: [...spec.skills] } }
    const services = {
      kg: { schema: async () => ok({ labels: [], relationships: [] }) },
      handlers: {
        list: async () => ok({ yours: [{ ...action, inputTypeNames: [...action.inputTypeNames], skills: [...action.skills] }], available: [] }),
        open: async () => ok(openShape()),
        validate: async () => ok({ valid: true, violations: [], durationMs: 1 }),
        dryRun: async () => ok({ ok: true, stdout: '', ranAgainst: { signalType: 'cron', signalId: 'tick-1' } }),
        setEnabled: async (name, value) => { enabled.push([name, value]); action.active = value; return ok({ enabled: value }) },
        delete: async () => ok({ deleted: true }),
      },
      generateHandler: async () => ok({ source: '', valid: true, attempts: 1 }),
      saveHandler: async (request) => { saves.push(request); Object.assign(action, request); return ok({ ok: true, message: 'saved' }) },
      gatewayInterfaces: async () => ok('export interface GatewayContext {}'),
      signalTypes: async () => ok([]), worldSkills: async () => ok([]),
    }
    const { container } = await render(h(features.HandlerStudioSurface, { services }))
    await act(async () => button(container, 'watcher').click())
    await act(async () => button(container, 'Put on duty').click())
    await flush()
    await act(async () => button(container, 'Save routine').click())
    await flush()
    assert.deepEqual(saves.map(({ autonomous }) => autonomous), [true, true])

    await act(async () => button(container, 'Stand down').click())
    await flush()
    await act(async () => button(container, 'Observe').click())
    await flush()
    await act(async () => button(container, 'Save routine').click())
    await flush()
    assert.deepEqual(enabled, [['watcher', false], ['watcher', true]])
    assert.deepEqual(saves.map(({ autonomous }) => autonomous), [true, true, false, false])
  })

  it('offers deterministic agent state transitions with labels naming their result', async () => {
    const opened = []
    const enabled = []
    const saved = []
    const source = (name, autonomous) => ({
      name, description: `${name} agent`, source: `console.log('${name}')`, signalType: 'IssueChanged',
      schedule: '0 0 8 * * *', autonomous, inputTypeNames: ['Issue'], outputTypeName: 'void', skills: ['issues'],
    })
    const services = {
      kg: { schema: async () => ok({ labels: [], relationships: [] }) },
      handlers: {
        list: async () => ok({ yours: [
          { ...source('idle', false), active: false },
          { ...source('watcher', false), active: true },
          { ...source('actor', true), active: true },
        ], available: [{ name: 'realm-observer', signalType: 'IssueChanged' }] }),
        open: async (name) => { opened.push(name); return ok(source(name, name === 'actor')) },
        validate: async () => ok({ valid: true, violations: [], durationMs: 1 }),
        dryRun: async () => ok({ ok: true, stdout: '', ranAgainst: { signalType: 'cron', signalId: 'tick-1' } }),
        setEnabled: async (name, value) => { enabled.push([name, value]); return ok({ enabled: value }) },
        delete: async () => ok({ deleted: true }),
      },
      generateHandler: async () => ok({ source: '', valid: true, attempts: 1 }),
      saveHandler: async (request) => { saved.push(request); return ok({ ok: true, message: 'updated' }) },
      gatewayInterfaces: async () => ok('export interface GatewayContext {}'),
      signalTypes: async () => ok([]), worldSkills: async () => ok([]),
    }
    const { container } = await render(h(features.HandlerStudioSurface, { services }))
    assert.deepEqual(
      [...container.querySelectorAll('.handler-row .btn')].map((candidate) => candidate.textContent.trim()),
      ['Observe', 'Delete', 'Put on duty', 'Delete', 'Stand down', 'Delete', 'Observe'],
    )

    await act(async () => button(container, 'Observe').click())
    await act(async () => button(container, 'Put on duty').click())
    await act(async () => button(container, 'Stand down').click())
    await flush()
    assert.deepEqual(enabled, [['idle', true], ['actor', false]])
    assert.deepEqual(opened, ['watcher'])
    assert.deepEqual(saved, [{ ...source('watcher', false), autonomous: true }])
    assert.match(container.textContent, /A routine on duty must stand down before it can go back to observing/)

    globalThis.confirm = () => false
    await act(async () => [...container.querySelectorAll('.handler-row')].at(-1).querySelector('button.btn').click())
    await flush()
    assert.equal(enabled.some(([name]) => name === 'realm-observer'), false)
    assert.equal([...container.querySelectorAll('.handler-row')].at(-1).textContent.includes('realm-observer'), true)
    globalThis.confirm = () => true
  })

  it('completes only fields declared by the selected signal type', async () => {
    const services = {
      kg: { schema: async () => ok({ labels: [], relationships: [] }) },
      handlers: {
        list: async () => ok({ yours: [], available: [] }), open: async () => refused('absent'),
        validate: async () => ok({ valid: true, violations: [], durationMs: 1 }),
        dryRun: async () => ok({ ok: true, stdout: '', ranAgainst: { signalType: 'cron', signalId: 'tick-1' } }),
        setEnabled: async () => ok({ enabled: true }), delete: async () => ok({ deleted: true }),
      },
      generateHandler: async () => ok({ source: '', valid: true, attempts: 1 }),
      saveHandler: async () => ok({ ok: true, message: 'saved' }),
      gatewayInterfaces: async () => ok('export interface GatewayContext {}'),
      signalTypes: async () => ok([
        { typeName: 'InvoiceOverdue', fields: ['invoiceId', 'amount'], count: 12, lastSeen: '2026-09-08' },
        { typeName: 'PullRequestReviewed', fields: ['repository', 'reviewer'], count: 4, lastSeen: '2026-09-07' },
      ]),
      worldSkills: async () => ok([]),
    }
    const { container } = await render(h(features.HandlerStudioSurface, { services }))
    const cm = container.querySelector('.CodeMirror').CodeMirror
    const choices = () => [...document.querySelectorAll('.CodeMirror-hints li')].map((item) => item.textContent)
    const use = (type) => [...container.querySelectorAll('.signalrow')]
      .find((row) => row.textContent.includes(type)).querySelector('button.btn')

    await act(async () => use('InvoiceOverdue').click())
    await act(async () => { cm.setValue('signal.'); cm.setCursor(cm.lineCount() - 1, 7); cm.execCommand('autocomplete') })
    assert.deepEqual(choices(), ['amount', 'invoiceId'])
    cm.closeHint()

    await act(async () => use('PullRequestReviewed').click())
    await act(async () => { cm.setValue('signal.'); cm.setCursor(cm.lineCount() - 1, 7); cm.execCommand('autocomplete') })
    assert.deepEqual(choices(), ['repository', 'reviewer'])
    cm.closeHint()
  })

  it('explains when switching an agent to acting is unavailable', async () => {
    const services = {
      kg: { schema: async () => ok({ labels: [], relationships: [] }) },
      handlers: {
        list: async () => ok({ yours: [{ name: 'watcher', active: true, autonomous: false }], available: [] }),
        open: async () => refused('source is locked'),
        validate: async () => ok({ valid: true, violations: [], durationMs: 1 }),
        dryRun: async () => ok({ ok: true, stdout: '', ranAgainst: { signalType: 'cron', signalId: 'tick-1' } }),
        setEnabled: async () => ok({ enabled: true }),
        delete: async () => ok({ deleted: true }),
      },
      generateHandler: async () => ok({ source: '', valid: true, attempts: 1 }),
      saveHandler: async () => ok({ ok: true, message: 'updated' }),
      gatewayInterfaces: async () => ok('export interface GatewayContext {}'),
      signalTypes: async () => ok([]), worldSkills: async () => ok([]),
    }
    const { container } = await render(h(features.HandlerStudioSurface, { services }))
    await act(async () => button(container, 'Put on duty').click())
    await flush()
    assert.match(container.textContent, /Start acting is unavailable: Could not open the agent \(HTTP 400\)\. source is locked/)
  })

  it('leaves the stage to the agent when there are agents, and keeps its own switch when there are not', async () => {
    const opened = []
    const base = {
      kg: { schema: async () => ok({ labels: [], relationships: [] }) },
      handlers: {
        list: async () => ok({
          yours: [{ name: 'chase', active: true, autonomous: false, signalType: 'InvoiceOverdue' }],
          available: [{ name: 'review-brief', signalType: 'GitHubReviewRequested' }],
        }),
        open: async () => refused('absent'), validate: async () => ok({ valid: true, violations: [], durationMs: 1 }),
        dryRun: async () => refused('no'), setEnabled: async () => refused('no'), delete: async () => refused('no'),
      },
      generateHandler: async () => refused('no'), saveHandler: async () => refused('no'),
      gatewayInterfaces: async () => ok('export interface GatewayContext {}'),
      signalTypes: async () => ok([]), worldSkills: async () => ok([]),
    }
    const routine = (name, firing) => ({ name, description: '', trigger: '', stage: firing, firing, missing: false })
    const withAgents = {
      ...base,
      listAgents: async () => ok([
        { name: 'dunning', routines: [routine('chase', 'on')] },
        { name: 'github', routines: [routine('review-brief', 'observing')] },
      ]),
    }
    const { container } = await render(h(features.HandlerStudioSurface, { services: withAgents, onOpenAgent: (a) => opened.push(a) }))
    const list = container.querySelector('.studio-side')
    assert.match(list.textContent, /on duty/)
    assert.match(list.textContent, /observing/)
    for (const legacy of ['Observe', 'Put on duty', 'Stand down']) assert.equal(button(list, legacy), undefined, legacy)
    await act(async () => button(list, 'dunning').click())
    await act(async () => button(list, 'github').click())
    assert.deepEqual(opened, ['dunning', 'github'])
    assert.equal([...container.querySelectorAll('input[type=checkbox]')].length, 0)
    assert.match(container.textContent, /that agent’s stage decides whether it runs/)

    const older = { ...base, listAgents: async () => ({ ok: false, kind: 'unsupported', status: 404, message: 'no such route' }) }
    const again = await render(h(features.HandlerStudioSurface, { services: older }))
    const legacyList = again.container.querySelector('.studio-side')
    assert.ok(button(legacyList, 'Put on duty'), 'an appliance without agents keeps the studio switch')
    assert.ok(button(legacyList, 'Observe'))
  })

  it('saves a schedule written in words as the cron it compiles to, and refuses words that are not one', async () => {
    const compiled = []
    const saved = []
    const services = (compileSchedule) => ({
      kg: { schema: async () => ok({ labels: [], relationships: [] }) },
      handlers: {
        list: async () => ok({ yours: [], available: [] }), open: async () => refused('absent'),
        validate: async () => ok({ valid: true, violations: [], durationMs: 1 }),
        dryRun: async () => refused('no'), setEnabled: async () => refused('no'), delete: async () => refused('no'),
      },
      generateHandler: async () => refused('no'),
      saveHandler: async (request) => { saved.push(request.schedule); return ok({ ok: true, message: 'saved' }) },
      gatewayInterfaces: async () => ok('export interface GatewayContext {}'),
      signalTypes: async () => ok([]), worldSkills: async () => ok([]),
      ...(compileSchedule ? { compileSchedule } : {}),
    })
    const compile = async (words) => {
      compiled.push(words)
      return ok(words === 'every weekday at 8' ? { cron: '0 0 8 * * MON-FRI' } : { error: 'That is not a schedule.' })
    }
    const fill = async (container, name, scheduleText) => {
      const inputs = [...container.querySelectorAll('.saveform input')]
      await act(async () => setInput(inputs.find((i) => i.placeholder === 'pr-triage'), name))
      const field = inputs.find((i) => /not scheduled/.test(i.placeholder))
      await act(async () => setInput(field, scheduleText))
      return field
    }

    const { container } = await render(h(features.HandlerStudioSurface, { services: services(compile) }))
    const field = await fill(container, 'digest', 'every weekday at 8')
    await act(async () => field.dispatchEvent(new FocusEvent('focusout', { bubbles: true })))
    await flush()
    assert.match(container.querySelector('.saveform').textContent, /→ 0 0 8 \* \* MON-FRI/)
    await act(async () => button(container, 'Save routine').click())
    await flush()
    assert.deepEqual(saved, ['0 0 8 * * MON-FRI'])
    assert.deepEqual(compiled, ['every weekday at 8'], 'saving reuses what was compiled on blur')

    await act(async () => setInput(field, '0 30 7 * * *'))
    await act(async () => button(container, 'Save routine').click())
    await flush()
    assert.deepEqual(saved.at(-1), '0 30 7 * * *')
    assert.equal(compiled.length, 1, 'cron is not sent to the model')

    await act(async () => setInput(field, 'whenever it feels right'))
    await act(async () => button(container, 'Save routine').click())
    await flush()
    assert.equal(saved.length, 2, 'words that are not a schedule are not saved')
    assert.match(container.textContent, /That is not a schedule\./)
    assert.match(container.textContent, /Fix the schedule first\./)

    const older = await render(h(features.HandlerStudioSurface, { services: services(null) }))
    await fill(older.container, 'digest', 'every weekday at 8')
    await act(async () => button(older.container, 'Save routine').click())
    await flush()
    assert.equal(saved.length, 2)
    assert.match(older.container.textContent, /six-field cron/)
  })

  it('dry-runs handlers and keeps a successful save disabled until explicit enable', async () => {
    let enableCalls = 0
    let saved = false
    let saveAttempts = 0
    const dryRuns = []
    const services = {
      kg: { schema: async () => ok({ labels: [], relationships: [] }) },
      handlers: {
        list: async () => ok({ yours: saved ? [{ name: 'triage', active: false, autonomous: false }] : [], available: [] }),
        open: async () => refused('absent'),
        validate: async () => ok({ valid: true, violations: [], durationMs: 1 }),
        dryRun: async (source, signalType) => { dryRuns.push([source, signalType]); return ok({ ok: true, stdout: 'observed', ranAgainst: { signalType: 'cron', signalId: 'tick-1' } }) },
        setEnabled: async () => { enableCalls += 1; return ok({ enabled: true }) },
        delete: async () => ok({ deleted: true }),
      },
      generateHandler: async () => ok({ source: '', valid: true, attempts: 1 }),
      saveHandler: async (request) => {
        saveAttempts += 1
        if (saveAttempts === 1) return ok({ ok: false, message: 'validation failed' })
        saved = true
        assert.equal(request.autonomous, false)
        return ok({ ok: true, message: 'saved' })
      },
      gatewayInterfaces: async () => ok('export interface GatewayContext {}'),
      signalTypes: async () => ok([]), worldSkills: async () => ok([]),
    }
    const { container } = await render(h(features.HandlerStudioSurface, { services }))
    await act(async () => button(container, 'Dry run').click())
    await flush()
    assert.equal(dryRuns.length, 1)
    assert.match(container.textContent, /observed/)
    const name = [...container.querySelectorAll('input')].find((input) => input.placeholder === 'pr-triage')
    await act(async () => setInput(name, 'triage'))
    await act(async () => button(container, 'Save routine').click())
    await flush()
    assert.match(container.textContent, /validation failed/)
    assert.equal(enableCalls, 0)
    await act(async () => button(container, 'Save routine').click())
    await flush()
    assert.match(container.textContent, /saved/)
    assert.equal(enableCalls, 0)
    await act(async () => button(container, 'Observe').click())
    assert.equal(enableCalls, 1)
  })

  it('opens a routine asked for from outside once per request, so a re-render keeps the edits', async () => {
    const opened = []
    const services = {
      kg: { schema: async () => ok({ labels: [], relationships: [] }) },
      handlers: {
        list: async () => ok({ yours: [{ name: 'note-failure', active: true, autonomous: false }], available: [] }),
        open: async (name) => { opened.push(name); return ok({ name, source: `// ${name}`, signalType: '*' }) },
        validate: async () => ok({ valid: true, violations: [], durationMs: 1 }),
        dryRun: async () => refused('no'), setEnabled: async () => refused('no'), delete: async () => refused('no'),
      },
      generateHandler: async () => refused('no'), saveHandler: async () => refused('no'),
      gatewayInterfaces: async () => ok('export interface GatewayContext {}'),
      signalTypes: async () => ok([]), worldSkills: async () => ok([]),
    }
    const request = { name: 'note-failure', n: 1 }
    const { root } = await render(h(features.HandlerStudioSurface, { services, openRequest: request }))
    await flush()
    assert.deepEqual(opened, ['note-failure'])
    await act(async () => root.render(h(features.HandlerStudioSurface, { services, openRequest: { ...request } })))
    await flush()
    assert.deepEqual(opened, ['note-failure'])
    await act(async () => root.render(h(features.HandlerStudioSurface, { services, openRequest: { name: 'note-failure', n: 2 } })))
    await flush()
    assert.deepEqual(opened, ['note-failure', 'note-failure'])
  })

  it('covers query validation, scopes, fills, interactive execution and disposal', async () => {
    let invalidExecuteCalls = 0
    let schemaLoads = 0
    let signal
    const history = { read: () => [], write() {} }
    const sessionWrites = []
    const session = { read: () => null, write: (value) => sessionWrites.push(value) }
    const scope = { name: 'recent', statement: 'MATCH (n)', outputLabel: 'Chunk', members: 2, expiresAt: 'soon' }
    const base = {
      runs: async () => ok([]),
      schema: async () => { schemaLoads += 1; return ok({ labels: [], relationships: [] }) },
      kill: async () => ok({ killed: true }), generate: async () => ok({ cypher: '' }),
      refine: async () => ok({ cypher: '' }), saveView: async () => ok({ saved: true }),
      scopes: async () => ok({ scopes: [scope] }), pinScope: async () => ok({ pinned: true }),
      deleteScope: async () => ok({ deleted: true }),
    }
    const invalidServices = {
      kg: { ...base, validate: async () => ok({ ok: false, violations: ['bad query'] }), execute: async () => { invalidExecuteCalls += 1; return ok({ rows: [] }) } },
      fills: { list: async () => ok([]), create: async () => ok({ id: 'f' }), delete: async () => ok(undefined) },
      subscribeProgress() {},
    }
    let rendered = await render(h(features.QueryStudioSurface, { services: invalidServices, host: { history, interactive: { session } } }))
    const cm = rendered.container.querySelector('.CodeMirror').CodeMirror
    await act(async () => cm.setValue('not cypher'))
    assert.equal(button(rendered.container, 'Run').disabled, true)
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 750)) })
    assert.equal(invalidExecuteCalls, 0)
    assert.match(rendered.container.textContent, /1 schema problem/)

    await act(async () => rendered.root.unmount())
    activeRoots.delete(rendered.root)
    let fillRunning = true
    const pinned = []
    const canceled = []
    const interactiveRuns = []
    const liveServices = {
      ...invalidServices,
      kg: {
        ...base,
        pinScope: async (name) => { pinned.push(name); return ok({ pinned: true }) },
        validate: async () => ok({ ok: true, violations: [] }),
        execute: async (cypher, options = {}) => {
          if (options.captureAs) {
            interactiveRuns.push([cypher, options])
            return ok({
              rows: [{ id: 1, contract: { agency: 'Digital Services Agency', amount: 84000 } }],
              capturedScope: { name: options.captureAs, outputLabel: 'Chunk', members: 1, expiresAt: 'soon' },
            })
          }
          return new Promise(() => {})
        },
      },
      fills: {
        list: async () => ok(fillRunning ? [{ id: 'fill-1', label: 'Long query', cypher: 'MATCH (n)', progress: { state: 'RUNNING', ticks: 1, liveCallsTotal: 2 } }] : []),
        create: async () => ok({ id: 'fill-new' }),
        delete: async (id) => { canceled.push(id); fillRunning = false; return ok(undefined) },
      },
      subscribeProgress: (_onEvent, nextSignal) => { signal = nextSignal },
    }
    rendered = await render(h(features.QueryStudioSurface, { services: liveServices, host: { history, interactive: { session } } }))
    const refreshSchema = rendered.container.querySelector('button[aria-label="Refresh schema"]')
    assert.ok(refreshSchema, 'schema refresh has an accessible name')
    const loadsBeforeRefresh = schemaLoads
    await act(async () => refreshSchema.click())
    await flush()
    assert.equal(schemaLoads, loadsBeforeRefresh + 1)
    const editorHelp = rendered.container.querySelector('.editor-help')
    const editorHelpSummary = editorHelp.querySelector('summary')
    assert.equal(editorHelp.open, false)
    editorHelpSummary.focus()
    assert.equal(document.activeElement, editorHelpSummary, 'native summary is keyboard focusable')
    await act(async () => editorHelpSummary.click())
    assert.equal(editorHelp.open, true)
    assert.match(editorHelp.textContent, /Control.*Space.*completes from the schema/)
    const featureCss = postcss.parse(
      readFileSync(new URL('../css/features.css', import.meta.url), 'utf8'),
      { from: 'features.css' },
    )
    const askActionRule = featureCss.nodes
      .flatMap((node) => node.type === 'rule' ? [node] : [])
      .find((rule) => rule.selectors?.includes(':where(.kit-feature) .studio-pane-query .ask-row > .btn'))
    assert.ok(askActionRule, 'Query Ask actions have a bounded shared rule')
    assert.equal(askActionRule.nodes.some((node) => node.prop === 'margin' && node.value === '0'), true)
    const askActionSelector = askActionRule.selectors.find((selector) => selector.includes('.ask-row'))
    assert.equal(button(rendered.container, 'Write the query').matches(askActionSelector), true)
    assert.equal(button(rendered.container, 'Refine').matches(askActionSelector), true)
    assert.equal(button(rendered.container, 'Run').matches(askActionSelector), false)
    await act(async () => button(rendered.container, 'Pin').click())
    assert.deepEqual(pinned, ['recent'])
    await act(async () => button(rendered.container, 'Cancel').click())
    await flush()
    assert.deepEqual(canceled, ['fill-1'])
    await act(async () => button(rendered.container, 'Interactive').click())
    const sessionCm = rendered.container.querySelector('.session-cm .CodeMirror').CodeMirror
    const sessionDisposal = observeEditorDisposal(sessionCm)
    await act(async () => sessionCm.setValue('RETURN 7'))
    const paneLink = name => [...rendered.container.querySelectorAll('.studiotab')].find(b => b.textContent.trim() === name)
    await act(async () => paneLink('Query').click())
    await act(async () => paneLink('Interactive').click())
    assert.equal(rendered.container.querySelector('.session-cm .CodeMirror').CodeMirror, sessionCm)
    assert.equal(sessionCm.getValue(), 'RETURN 7', 'section navigation preserves the unsent prompt')
    const fieldCss = postcss.parse(
      readFileSync(new URL('../css/features.css', import.meta.url), 'utf8'),
      { from: 'features.css' },
    )
    let fieldSkinRule
    fieldCss.walkRules((rule) => {
      if (rule.selectors?.includes(':where(.kit-feature) input:not([type])') &&
          rule.nodes.some((node) => node.type === 'decl' && node.prop === 'box-sizing')) fieldSkinRule = rule
    })
    assert.ok(fieldSkinRule, 'shared field skin rule')
    const nativeAskInput = rendered.container.querySelector('.studio-pane-query .ask-row > textarea')
    const codeMirrorInput = rendered.container.querySelector('.session-cm .CodeMirror textarea')
    assert.equal(codeMirrorInput.getAttribute('aria-label'), 'Session query')
    assert.equal(sessionCm.getScrollerElement().tabIndex, 0)
    assert.equal(sessionCm.getScrollerElement().getAttribute('aria-label'), 'Session query scroll area')
    const matchesFieldSkin = (element) => fieldSkinRule.selectors.some((selector) => element.matches(selector))
    assert.equal(matchesFieldSkin(nativeAskInput), true, 'native Query input keeps the shared field skin')
    assert.equal(matchesFieldSkin(codeMirrorInput), false, 'CodeMirror input stays editor-owned')
    await act(async () => sessionCm.setValue('MATCH (c:Chunk)'))
    await act(async () => [...rendered.container.querySelectorAll('button')].find(b => b.textContent.trim() === 'Enter').click())
    await flush()
    assert.equal(interactiveRuns.length, 1)
    assert.equal(interactiveRuns[0][1].captureAs, '_1')
    assert.equal(sessionWrites.at(-1).bindings[0].name, '_1')
    const rowDisclosure = rendered.container.querySelector('.session-rows')
    assert.equal(rowDisclosure.querySelector('summary').textContent.trim(), 'Rows')
    await act(async () => rowDisclosure.querySelector('summary').click())
    assert.equal(rowDisclosure.querySelector('.cell-object').textContent,
      '{\n  "agency": "Digital Services Agency",\n  "amount": 84000\n}')

    await act(async () => button(rendered.container, 'Query').click())
    const mainCm = rendered.container.querySelector('.studio-pane-query .CodeMirror').CodeMirror
    const mainDisposal = observeEditorDisposal(mainCm)
    await act(async () => mainCm.setValue('MATCH (n) RETURN n'))
    assert.equal(button(rendered.container, 'Run').disabled, true)
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 750)) })
    assert.equal(button(rendered.container, 'Run').disabled, false)
    const editorWrap = rendered.container.querySelector('.studio-pane-query .editor-wrap')
    const expandEditor = button(rendered.container, 'Expand editor')
    assert.equal(expandEditor.getAttribute('aria-expanded'), 'false')
    assert.equal(editorWrap.classList.contains('is-expanded'), false)
    await act(async () => expandEditor.click())
    assert.equal(expandEditor.getAttribute('aria-expanded'), 'true')
    assert.equal(editorWrap.classList.contains('is-expanded'), true)
    assert.equal(button(rendered.container, 'Run').closest('.studio-actions').contains(editorWrap), false)
    await act(async () => button(rendered.container, 'Collapse editor').click())
    assert.equal(editorWrap.classList.contains('is-expanded'), false)
    assert.equal(button(rendered.container, 'Expand editor').getAttribute('aria-expanded'), 'false')
    await act(async () => mainCm.setValue('MATCH (m) RETURN m'))
    assert.equal(button(rendered.container, 'Run').disabled, true)
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 750)) })
    assert.equal(button(rendered.container, 'Run').disabled, false)
    await act(async () => button(rendered.container, 'Run').click())
    assert.equal(signal.aborted, false)
    const editorWrappers = [...rendered.container.querySelectorAll('.CodeMirror')]
    assert.equal(editorWrappers.length, 2)
    await act(async () => rendered.root.unmount())
    activeRoots.delete(rendered.root)
    assert.equal(signal.aborted, true)
    assert.deepEqual(mainDisposal.offCalls.map(({ event }) => event), ['change', 'inputRead'])
    assert.equal(mainDisposal.offCalls.every(({ handler }) => typeof handler === 'function'), true)
    assert.equal(mainDisposal.removeCalls(), 1)
    assert.deepEqual(sessionDisposal.offCalls.map(({ event }) => event), ['beforeChange', 'inputRead'])
    assert.equal(sessionDisposal.offCalls.every(({ handler }) => typeof handler === 'function'), true)
    assert.equal(sessionDisposal.removeCalls(), 1)
    assert.equal(editorWrappers.includes(mainDisposal.wrapper), true)
    assert.equal(editorWrappers.includes(sessionDisposal.wrapper), true)
    assert.equal(editorWrappers.every((wrapper) => !wrapper.isConnected), true)
  })

  it('a query not run while the world rebuilds shows the engine\'s hint as caution, not zero rows, and is kept out of history', async () => {
    const hint = 'Not run: the world is rebuilding to take in a change (a key stored, a realm installed or refreshed, a setting saved), and it had not finished after 30 s. Ask again in about 4 s.'
    const written = []
    const services = {
      kg: {
        runs: async () => ok([]), schema: async () => ok({ labels: [], relationships: [] }),
        validate: async () => ok({ ok: true, violations: [] }),
        execute: async () => ok({ rows: [], rowCount: 0, reason: 'WORLD_REBUILDING', hint }),
        kill: async () => ok({ killed: true }), generate: async () => ok({ cypher: '' }),
        refine: async () => ok({ cypher: '' }), saveView: async () => ok({ saved: true }),
        scopes: async () => ok({ scopes: [] }), pinScope: async () => ok({ pinned: true }),
        deleteScope: async () => ok({ deleted: true }),
      },
      fills: { list: async () => ok([]), create: async () => ok({ id: 'f' }), delete: async () => ok(undefined) },
      subscribeProgress: () => {},
    }
    const host = { history: { read: () => [], write(entries) { written.push(entries) } }, interactive: { session: { read: () => null, write() {} } } }
    const { container } = await render(h(features.QueryStudioSurface, { services, host, handedOver: 'RETURN 1' }))
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 750)) })
    await act(async () => button(container, 'Run').click())
    await flush()
    await act(async () => button(container, 'Results').click())
    const pane = container.querySelector('.studio-pane[data-studio-pane="results"]')
    const status = [...pane.querySelectorAll('.status')].find(e => e.textContent.includes('rebuilding'))
    assert.equal(status.textContent, hint)
    assert.ok(status.classList.contains('caution'))
    assert.doesNotMatch(pane.textContent, /0 row\(s\)/)
    assert.deepEqual(written, [], 'a query that did not run is not history')
  })

  it('keeps Stop as a request until execution confirms killed, and distinguishes unconfirmed and failed stops', async () => {
    const deferred = () => {
      let resolve
      const promise = new Promise((done) => { resolve = done })
      return { promise, resolve }
    }
    const runScenario = async (killOutcome) => {
      let onProgress
      let resolveExecute
      const execute = new Promise((resolve) => { resolveExecute = resolve })
      const services = {
        kg: {
          runs: async () => ok([]), schema: async () => ok({ labels: [], relationships: [] }),
          validate: async () => ok({ ok: true, violations: [] }), execute: async () => execute,
          kill: async () => killOutcome, generate: async () => ok({ cypher: '' }),
          refine: async () => ok({ cypher: '' }), saveView: async () => ok({ saved: true }),
          scopes: async () => ok({ scopes: [] }), pinScope: async () => ok({ pinned: true }),
          deleteScope: async () => ok({ deleted: true }),
        },
        fills: { list: async () => ok([]), create: async () => ok({ id: 'f' }), delete: async () => ok(undefined) },
        subscribeProgress: (listener) => { onProgress = listener },
      }
      const host = { history: { read: () => [], write() {} }, interactive: { session: { read: () => null, write() {} } } }
      const rendered = await render(h(features.QueryStudioSurface, { services, host, handedOver: 'RETURN 1' }))
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 750)) })
      await act(async () => button(rendered.container, 'Run').click())
      await act(async () => onProgress({ type: 'query.started', queryId: 'run-1', userId: 'u1', seq: 1, atMs: 1, cypher: 'RETURN 1' }))
      await act(async () => button(rendered.container, 'Query').click())
      await act(async () => button(rendered.container, 'Stop').click())
      return { ...rendered, resolveExecute }
    }

    let rendered = await runScenario(ok({ runId: 'run-1', killed: true }))
    let queryStatus = rendered.container.querySelector('.query-stop-status')
    let queryActions = rendered.container.querySelector('.studio-pane-query .studio-actions')
    assert.equal(queryActions.contains(queryStatus), false, 'Stop feedback does not consume action-row width')
    assert.equal(queryActions.nextElementSibling, queryStatus, 'Stop feedback is the adjacent row after actions')
    assert.match(queryStatus.textContent, /Stop requested.*waiting for the run to confirm/i)
    assert.equal(queryStatus.classList.contains('caution'), false)
    assert.doesNotMatch(queryStatus.textContent, /Stopped\./)
    await act(async () => rendered.resolveExecute(ok({ reason: 'KILLED', rows: [], hint: 'Stopped at a checkpoint.' })))
    await flush()
    queryStatus = rendered.container.querySelector('.query-stop-status')
    assert.match(queryStatus.textContent, /Stopped\. Stopped at a checkpoint\./)
    assert.equal(queryStatus.classList.contains('caution'), true)
    await act(async () => rendered.root.unmount())
    activeRoots.delete(rendered.root)

    rendered = await runScenario(ok({ runId: 'run-1', killed: true }))
    await act(async () => rendered.resolveExecute(ok({ rows: [{ answer: 1 }], rowCount: 1 })))
    await flush()
    queryStatus = rendered.container.querySelector('.query-stop-status')
    assert.match(queryStatus.textContent, /Stop was requested, but the run finished before it could stop\./)
    assert.equal(queryStatus.classList.contains('caution'), true)
    assert.doesNotMatch(queryStatus.textContent, /waiting|Stopped\./)
    await act(async () => rendered.root.unmount())
    activeRoots.delete(rendered.root)

    rendered = await runScenario(ok({ runId: 'run-1', killed: true }))
    await act(async () => rendered.resolveExecute({ ok: false, kind: 'unreachable', status: 503, message: 'execute failed' }))
    await flush()
    assert.equal(rendered.container.querySelector('.query-stop-status'), null)
    await act(async () => button(rendered.container, 'Results').click())
    assert.match(rendered.container.querySelector('.studio-pane[data-studio-pane="results"]').textContent, /execute failed/)
    await act(async () => rendered.root.unmount())
    activeRoots.delete(rendered.root)

    let lateKill = deferred()
    rendered = await runScenario(lateKill.promise)
    await act(async () => button(rendered.container, 'stopping…').click())
    await act(async () => rendered.resolveExecute(ok({ reason: 'KILLED', rows: [], hint: 'Confirmed before kill responses.' })))
    await flush()
    queryStatus = rendered.container.querySelector('.query-stop-status')
    assert.match(queryStatus.textContent, /Stopped\. Confirmed before kill responses\./)
    await act(async () => lateKill.resolve(ok({ runId: 'run-1', killed: false })))
    await flush()
    queryStatus = rendered.container.querySelector('.query-stop-status')
    assert.match(queryStatus.textContent, /Stopped\. Confirmed before kill responses\./)
    assert.doesNotMatch(queryStatus.textContent, /not confirmed/)
    await act(async () => rendered.root.unmount())
    activeRoots.delete(rendered.root)

    lateKill = deferred()
    rendered = await runScenario(lateKill.promise)
    await act(async () => rendered.resolveExecute(ok({ rows: [{ answer: 1 }], rowCount: 1 })))
    await flush()
    assert.equal(rendered.container.querySelector('.query-stop-status'), null)
    await act(async () => lateKill.resolve(ok({ runId: 'run-1', killed: false })))
    await flush()
    assert.equal(rendered.container.querySelector('.query-stop-status'), null)
    await act(async () => button(rendered.container, 'Results').click())
    assert.match(rendered.container.querySelector('.studio-pane[data-studio-pane="results"]').textContent, /1 row/)
    await act(async () => rendered.root.unmount())
    activeRoots.delete(rendered.root)

    lateKill = deferred()
    rendered = await runScenario(lateKill.promise)
    await act(async () => rendered.resolveExecute({ ok: false, kind: 'unreachable', status: 503, message: 'terminal execute error' }))
    await flush()
    assert.equal(rendered.container.querySelector('.query-stop-status'), null)
    await act(async () => lateKill.resolve(ok({ runId: 'run-1', killed: false })))
    await flush()
    assert.equal(rendered.container.querySelector('.query-stop-status'), null)
    await act(async () => button(rendered.container, 'Results').click())
    assert.match(rendered.container.querySelector('.studio-pane[data-studio-pane="results"]').textContent, /terminal execute error/)
    await act(async () => rendered.root.unmount())
    activeRoots.delete(rendered.root)

    rendered = await runScenario(ok({ runId: 'run-1', killed: false }))
    queryStatus = rendered.container.querySelector('.query-stop-status')
    queryActions = rendered.container.querySelector('.studio-pane-query .studio-actions')
    assert.equal(queryActions.contains(queryStatus), false)
    assert.equal(queryActions.nextElementSibling, queryStatus)
    assert.match(queryStatus.textContent, /Stop was not confirmed.*may already have finished/i)
    assert.equal(queryStatus.classList.contains('caution'), true)
    await act(async () => rendered.root.unmount())
    activeRoots.delete(rendered.root)

    rendered = await runScenario({ ok: false, kind: 'unreachable', status: 503, message: 'fixture refused stop' })
    queryStatus = rendered.container.querySelector('.query-stop-status')
    assert.match(queryStatus.textContent, /fixture refused stop/i)
    assert.equal(queryStatus.classList.contains('error'), true)
    assert.doesNotMatch(queryStatus.textContent, /Stopped\./)
  })

  it('blocks late studio loads and clears pending validation on replacement and unmount', async () => {
    let resolveHandlerSurface
    const slowHandlerSurface = new Promise((resolve) => { resolveHandlerSurface = resolve })
    let oldHandlerValidations = 0
    const handlerServices = (gatewayInterfaces, label) => ({
      kg: { schema: async () => ok({ labels: [{ label }], relationships: [] }) },
      handlers: {
        list: async () => ok({ yours: [], available: [] }), open: async () => refused('absent'),
        validate: async () => { oldHandlerValidations += 1; return ok({ valid: true, violations: [] }) },
        dryRun: async () => ok({ ok: true, stdout: '', ranAgainst: {} }),
        setEnabled: async () => ok({ enabled: true }), delete: async () => ok({ deleted: true }),
      },
      generateHandler: async () => ok({ source: '', valid: true, attempts: 1 }),
      saveHandler: async () => ok({ ok: true, message: 'saved' }), gatewayInterfaces,
      signalTypes: async () => ok([]), worldSkills: async () => ok([]),
    })
    let rendered = await render(h(features.HandlerStudioSurface, {
      services: handlerServices(async () => slowHandlerSurface, 'Stale'),
    }))
    const oldHandlerWrapper = rendered.container.querySelector('.CodeMirror')
    const freshHandlerServices = handlerServices(async () => ok('export interface WorldTools {\n  fresh(): void;\n}\nexport type GatewayContext = WorldTools;'), 'Fresh')
    await act(async () => rendered.root.render(h(features.HandlerStudioSurface, { services: freshHandlerServices })))
    await flush()
    assert.match(rendered.container.textContent, /fresh/)
    await act(async () => resolveHandlerSurface(ok('export interface WorldTools {\n  stale(): void;\n}\nexport type GatewayContext = WorldTools;')))
    await flush()
    assert.doesNotMatch(rendered.container.textContent, /stale/)
    const handlerCm = rendered.container.querySelector('.CodeMirror').CodeMirror
    await act(async () => handlerCm.setValue('console.log(1)'))
    await act(async () => rendered.root.unmount())
    activeRoots.delete(rendered.root)
    await new Promise((resolve) => setTimeout(resolve, 1550))
    assert.equal(oldHandlerValidations, 0)
    assert.equal(oldHandlerWrapper.isConnected, false)

    let resolveOldSchema
    const oldSchema = new Promise((resolve) => { resolveOldSchema = resolve })
    let queryValidations = 0
    const queryServices = (schema) => ({
      kg: {
        runs: async () => ok([]), schema, validate: async () => { queryValidations += 1; return ok({ ok: true, violations: [] }) },
        execute: async () => ok({ rows: [] }), kill: async () => ok({ killed: true }),
        generate: async () => ok({ cypher: '' }), refine: async () => ok({ cypher: '' }), saveView: async () => ok({ saved: true }),
        scopes: async () => ok({ scopes: [] }), pinScope: async () => ok({ pinned: true }), deleteScope: async () => ok({ deleted: true }),
      },
      fills: { list: async () => ok([]), create: async () => ok({ id: 'f' }), delete: async () => ok(undefined) },
      subscribeProgress() {},
    })
    const queryHost = { history: { read: () => [], write() {} }, interactive: { session: { read: () => null, write() {} } } }
    rendered = await render(h(features.QueryStudioSurface, { services: queryServices(async () => oldSchema), host: queryHost }))
    await act(async () => rendered.root.render(h(features.QueryStudioSurface, {
      services: queryServices(async () => ok({ labels: [{ label: 'Fresh' }], relationships: [] })), host: queryHost,
    })))
    await flush()
    assert.match(rendered.container.textContent, /Fresh/)
    await act(async () => resolveOldSchema(ok({ labels: [{ label: 'Stale' }], relationships: [] })))
    await flush()
    assert.doesNotMatch(rendered.container.textContent, /Stale/)
    const queryWrappers = [...rendered.container.querySelectorAll('.CodeMirror')]
    await act(async () => queryWrappers[0].CodeMirror.setValue('MATCH (n)'))
    await act(async () => rendered.root.unmount())
    activeRoots.delete(rendered.root)
    await new Promise((resolve) => setTimeout(resolve, 750))
    assert.equal(queryValidations, 0)
    assert.equal(queryWrappers.every((wrapper) => !wrapper.isConnected), true)
  })

  it('keeps null MCP history unknown and sends credentials only to host rendering', async () => {
    const rendered = []
    const services = {
      probeMcp: async () => ok({ status: undefined }),
      getMcpMode: async () => ok({ mode: 'ASSISTANT', modes: ['ASSISTANT', 'DEVELOPER'] }),
      setMcpMode: async (mode) => ok({ message: `${mode} active` }),
    }
    const host = {
      initialBaseUrl: 'https://world.example',
      currentCredential: () => ({ kind: 'bearer', value: 'secret-token' }),
      renderConnection: (command) => { rendered.push(command); return `${command.client} ${command.baseUrl} ${command.credential.value}` },
    }
    const { container } = await render(h(features.CodingAgentsSurface, { services, host }))
    assert.equal(container.firstElementChild.classList.contains('kit-feature'), true)
    assert.equal(container.firstElementChild.classList.contains('kit-feature-coding-agents'), true)
    assert.match(container.textContent, /not available|could not report|unknown/i)
    assert.equal(container.textContent.includes('secret-token'), false)
    assert.equal(rendered.every((command) => command.credential.value === 'secret-token'), true)
  })

  it('lets a host that titles the page draw the title row, so Refresh is not stranded under it', async () => {
    const services = {
      probeMcp: async () => ok({ status: 'guarded' }),
      getMcpMode: async () => ok({ mode: 'ASSISTANT', modes: ['ASSISTANT'] }),
      setMcpMode: async () => ok({}),
    }
    const host = { initialBaseUrl: '', currentCredential: () => null, renderConnection: () => '' }
    const frame = ({ actions, children }) => h(Fragment, null, h('div', { className: 'hostrow' }, actions), children)
    const { container } = await render(h(features.CodingAgentsSurface, { services, host, frame }))
    assert.equal(container.querySelector('.panel'), null, 'no panel of its own')
    assert.equal(container.querySelector('h2'), null, 'the host already titles the page')
    assert.equal(container.querySelector('.hostrow button').textContent, 'Refresh')
    assert.match(container.textContent, /MCP connection/)
  })

  it('hands a host that draws its own Refresh what Refresh does', async () => {
    let probes = 0
    const services = {
      probeMcp: async () => { probes += 1; return ok({ status: 'guarded' }) },
      getMcpMode: async () => ok({ mode: 'ASSISTANT', modes: ['ASSISTANT'] }),
      setMcpMode: async () => ok({}),
    }
    const host = { initialBaseUrl: '', currentCredential: () => null, renderConnection: () => '' }
    const frame = ({ refresh, children }) => h(Fragment, null, h('button', { className: 'hostrefresh', onClick: refresh }, 'Reload'), children)
    const { container } = await render(h(features.CodingAgentsSurface, { services, host, frame }))
    const before = probes
    await act(async () => container.querySelector('.hostrefresh').click())
    assert.equal(probes, before + 1, 'the host button reloads the surface')
  })

  it('lists API keys by prefix, shows a minted key once, and revokes only after the host confirms', async () => {
    const minted = { id: 'k2', name: 'laptop', prefix: 'emb_XyZ12345', createdAt: '2026-09-15T10:00:00Z', key: 'emb_XyZ12345abcdefghijklmnopqrstuvwxyzABCDEFG' }
    let keys = [{ id: 'k1', name: 'deploy', prefix: 'emb_Abc12345', createdAt: '2026-09-01T09:00:00Z', lastUsedAt: null }]
    const revoked = []
    const copied = []
    let allow = false
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text) => { copied.push(text) } } })
    const services = {
      listKeys: async () => ok(keys),
      mintKey: async (name) => { keys = [...keys, { ...minted, name, key: undefined, lastUsedAt: null }]; return ok(minted) },
      revokeKey: async (id) => { revoked.push(id); keys = keys.filter((key) => key.id !== id); return ok(undefined) },
    }
    const host = { initialBaseUrl: 'https://world.example/', confirmRevoke: async () => allow }
    const { container } = await render(h(features.ApiKeysSurface, { services, host }))
    assert.equal(container.firstElementChild.classList.contains('kit-feature-api-keys'), true)
    assert.match(container.textContent, /emb_Abc12345…/)
    assert.match(container.textContent, /never/)
    assert.match(container.textContent, /X-Embabel-Api-Key/)
    assert.match(container.textContent, /https:\/\/world\.example\/api\/v1/)

    // Revoke asks first, and a "no" leaves the key alone.
    await act(async () => button(container, 'Revoke').click())
    assert.deepEqual(revoked, [])
    allow = true
    await act(async () => button(container, 'Revoke').click())
    await flush()
    assert.deepEqual(revoked, ['k1'])
    assert.doesNotMatch(container.textContent, /emb_Abc12345/)

    // Minting: the whole key is masked on screen and whole on the clipboard, then gone on dismiss.
    const nameField = container.querySelector('input')
    setInput(nameField, 'laptop')
    await act(async () => button(container, 'Create key').click())
    await flush()
    const reveal = container.querySelector('.keyreveal')
    assert.ok(reveal, 'the minted key gets its own panel')
    assert.equal(reveal.getAttribute('role'), 'dialog')
    assert.equal(reveal.textContent.includes(minted.key), false)
    assert.match(reveal.textContent, /emb_XyZ12345•/)
    await act(async () => button(reveal, 'Show it').click())
    assert.equal(reveal.textContent.includes(minted.key), true)
    await act(async () => button(reveal, 'Copy key').click())
    assert.deepEqual(copied, [minted.key])
    await act(async () => button(reveal, 'Done, I have copied it').click())
    assert.equal(container.querySelector('.keyreveal'), null)
    assert.equal(container.textContent.includes(minted.key), false)
    assert.match(container.textContent, /laptop/)
  })

  it('says an appliance is too old for API keys instead of showing an empty list', async () => {
    const services = {
      listKeys: async () => ({ ok: false, kind: 'unsupported', status: 404, message: 'no such route' }),
      mintKey: async () => refused('nope'),
      revokeKey: async () => refused('nope'),
    }
    const { container } = await render(h(features.ApiKeysSurface, { services, host: { confirmRevoke: async () => true } }))
    assert.match(container.textContent, /Could not list API keys\. This appliance is older than this feature/)
    assert.equal(container.querySelector('form'), null)
  })

  it('does not describe a failed view run as unattempted or a watch run as a delivered signal', async () => {
    const services = {
      kg: { views: async () => ok([{ name: 'Alpha', source: 'World', cypher: 'RETURN 1', params: {} }]),
        schema: async () => ok({ labels: [], relationships: [] }), runView: async () => refused('Check the query') },
      watches: { list: async () => ok([{ id: 'w1', lensId: 'Alpha', name: 'Alpha', enabled: true }]),
        run: async () => ok(undefined), runs: async () => ok([]), changes: async () => ok([]), deliveries: async () => ok([]) },
    }
    const host = { selectedView: () => 'Alpha/open', subscribeSelection: () => () => {}, onOpenInStudio() {}, onCreateHandler() {} }
    const { container } = await render(h(features.SavedViewsSurface, { services, host }))
    await act(async () => container.querySelector('.viewspage-operation .btn.primary').click())
    assert.match(container.querySelector('[role="alert"]').textContent, /Alpha.*Check the query/)
    assert.doesNotMatch(container.textContent, /Nothing run yet|No rows\./)
    await act(async () => button(container, 'Watch / receipts').click())
    await act(async () => button(container, 'Run it now').click())
    const status = [...container.querySelectorAll('.status')].find(e => e.textContent.includes('Run requested'))
    assert.match(status.textContent, /Check the run receipts above for its outcome/)
    const runsHeading = [...container.querySelectorAll('.subhead')].find(e => e.textContent === 'Runs')
    assert.ok(runsHeading.compareDocumentPosition(status) & 4)
    assert.match(container.textContent, /Change signal:\s+view\.Alpha\.changed/)
    assert.match(container.textContent, /Schedule:\s+not scheduled/)
    assert.match(container.textContent, /Delivery:\s+none — notifies no one/)
    assert.doesNotMatch(container.textContent, /has published a signal|publishes nothing/)
  })

  it('does not infer signal publication or delivery success from delivery receipts', async () => {
    for (const channel of [undefined, 'none', 'signal']) {
      const services = {
        kg: { views: async () => ok([{ name: 'Alpha', source: 'World', cypher: 'RETURN 1', params: {} }]), schema: async () => ok({ labels: [], relationships: [] }) },
        watches: { list: async () => ok([{ id: 'w1', lensId: 'Alpha', enabled: true, delivery: channel ? { channel } : null }]),
          runs: async () => ok([{ id: 'r1', diffId: 'd1', status: 'COMPLETED' }]),
          changes: async () => ok([{ id: 'd1', changes: [{ kind: 'ADDED', key: 'item' }] }]),
          deliveries: async () => ok(channel === 'signal' ? [{ diffId: 'd1', channel: 'signal', status: 'FAILED' }] : []) },
      }
      const host = { selectedView: () => 'Alpha/open', subscribeSelection: () => () => {}, onOpenInStudio() {}, onCreateHandler() {} }
      const { container } = await render(h(features.SavedViewsSurface, { services, host }))
      await act(async () => button(container, 'Watch / receipts').click())
      if (channel === 'signal') assert.match(container.textContent, /Delivery to signal · failed/)
      else {
        assert.match(container.textContent, /none — notifies no one/)
        assert.match(container.textContent, /No delivery receipt is available/)
      }
      assert.doesNotMatch(container.textContent, /publishes nothing|No change signal was published|published to/)
    }
  })

  it('watch receipt failures retain a real status and never invent HTTP undefined', async () => {
    for (const status of [undefined, 503]) {
      const services = {
        kg: { views: async () => ok([{ name: 'Alpha', source: 'World', cypher: 'RETURN 1', params: {} }]), schema: async () => ok({ labels: [], relationships: [] }) },
        watches: { list: async () => ok([{ id: 'w1', lensId: 'Alpha', enabled: true }]),
          runs: async () => ({ ok: false, kind: status ? 'failed' : 'unreachable', status, message: 'Receipt detail' }),
          changes: async () => ok([]), deliveries: async () => ok([]) },
      }
      const host = { selectedView: () => 'Alpha/open', subscribeSelection: () => () => {}, onOpenInStudio() {}, onCreateHandler() {} }
      const { container } = await render(h(features.SavedViewsSurface, { services, host }))
      await act(async () => button(container, 'Watch / receipts').click())
      const text = container.querySelector('[role="alert"]').textContent
      assert.match(text, /Could not list this watch's runs.*Receipt detail/)
      assert.equal(text.includes('HTTP'), status !== undefined)
      if (status) assert.match(text, /HTTP 503/)
      assert.doesNotMatch(text, /undefined/)
    }
  })

  it('keeps pending agents distinct from a successfully empty listing', async () => {
    let finish
    const services = {
      kg: { schema: async () => ok({ labels: [], relationships: [] }) },
      handlers: { list: () => new Promise(resolve => { finish = resolve }), validate: async () => ok({ valid: true, violations: [] }) },
      gatewayInterfaces: async () => ok('export interface GatewayContext {}'),
      signalTypes: async () => ok([]), worldSkills: async () => ok([]),
    }
    const { container } = await render(h(features.HandlerStudioSurface, { services }))
    assert.match(container.textContent, /Loading routines/)
    assert.doesNotMatch(container.textContent, /No agents are listed|Nothing runs unattended/)
    await act(async () => finish(ok({ yours: [], available: [] })))
    assert.match(container.textContent, /No routines in this world yet/)
  })

  it('offers realm-list recovery and excludes stale update targets after recovery', async () => {
    let listed = false
    const services = {
      ...realmCatalogue([], { failInstalled: () => listed ? null : { ok: false, kind: 'unauthorized', status: 403, message: 'Forbidden' } }),
      listUpdates: async () => ok({ results: [{ name: 'removed', behind: true }] }),
      listTours: async () => ok([]),
    }
    const { container } = await render(h(features.RealmsSurface, { services, host: {} }))
    assert.match(container.querySelector('[role="alert"]').textContent, /administrator/)
    listed = true
    await act(async () => button(container, 'Retry listing realms').click())
    await flush()
    assert.match(container.textContent, /No realms installed/)
    assert.doesNotMatch(container.textContent, /Update 1|Refresh all/)
  })

  it('does not suggest retrying a smart search that returned a background handle', async () => {
    const catalogue = realmCatalogue([{ name: 'grants', url: 'https://example.org/grants' }])
    const services = {
      listUpdates: async () => ok({ results: [] }), listTours: async () => ok([]),
      // Every query answers; the one that asks a model to judge parks in the background.
      searchRealms: async (cypher, options) => /ai\.relevant/.test(cypher) ? ok({ runId: 'still-running' }) : catalogue.searchRealms(cypher, options),
    }
    const { container } = await render(h(features.RealmsSurface, { services, host: {} }))
    await act(async () => setInput(container.querySelector('input[type="search"]'), 'grants'))
    await act(async () => button(container, 'Smart search').click())
    assert.match(container.textContent, /started a background run/)
    assert.doesNotMatch(container.textContent, /try Smart search again/)
    assert.equal(container.querySelector('.status.caution').getAttribute('role'), 'status')
  })

  it('shows each agent at the stage it runs, lifts a refusal into view, and signs only after the host confirms', async () => {
    const routine = (name, stage, firing) => ({ name, description: '', trigger: 'every day at 08:00', stage, firing, missing: false })
    const base = {
      job: 'chase overdue invoices', routing: '', persona: null, owners: ['priya'], operators: [], state: 'active',
      origin: 'world', duties: [], signedBy: null, signedAt: null,
    }
    let chaser = {
      ...base, name: 'chaser', sponsor: null, stage: 'on', version: 0, unsignedChanges: [],
      routines: [routine('note-failure', 'on', 'off')], needs: ['a sponsor', "its sponsor's signature on version 1"],
    }
    const gathered = {
      ...base, name: 'github', job: 'routines from github', sponsor: null, stage: 'observing', version: 0, unsignedChanges: [], origin: 'migrated',
      routines: [routine('review-brief', 'observing', 'observing')], needs: ['a sponsor'],
    }
    const staged = []
    const signed = []
    let allow = false
    const services = {
      listAgents: async () => ok([chaser, gathered]),
      setStage: async (name, stage, r) => {
        staged.push([name, stage, r])
        return refused('chaser cannot go on duty yet. It needs its sponsor\'s signature on version 1.')
      },
      sign: async (name) => {
        signed.push(name)
        chaser = { ...chaser, sponsor: 'priya', version: 1, signedBy: 'priya', signedAt: '2026-09-29T10:00:00Z', needs: [], routines: [routine('note-failure', 'on', 'on')] }
        return ok(chaser)
      },
      versions: async () => ok([{ version: 1, signedBy: 'priya', signedAt: '2026-09-29T10:00:00Z', digest: 'abc', routines: ['note-failure'] }]),
    }
    const { container } = await render(h(features.AgentsSurface, { services, host: { confirmSign: async () => allow } }))
    assert.equal(container.firstElementChild.classList.contains('kit-feature-agents'), true)
    assert.doesNotMatch(container.textContent, /handler/i)

    // Chosen on duty, but nothing fires: the pill says off duty and the needs say why.
    assert.match(container.textContent, /Before it can go on duty, it needs/)
    assert.match(container.textContent, /signature on version 1/)
    assert.match(container.querySelector('.agent-routines').textContent, /off duty/)
    assert.match(container.textContent, /gathered from existing routines/)

    // A refused raise shows the appliance's own sentence.
    await act(async () => button(container, 'Observing').click())
    await flush()
    assert.deepEqual(staged, [['chaser', 'observing', undefined]])
    assert.match(container.textContent, /cannot go on duty yet/)

    // Signing waits for the host, then replaces the agent with the server's answer.
    await act(async () => button(container, 'Sign version 1').click())
    await flush()
    assert.deepEqual(signed, [])
    allow = true
    await act(async () => button(container, 'Sign version 1').click())
    await flush()
    assert.deepEqual(signed, ['chaser'])
    assert.match(container.textContent, /Running version 1, signed by priya/)
    assert.doesNotMatch(container.textContent, /cannot go on duty yet/)

    await act(async () => button(container, 'Earlier versions').click())
    await flush()
    assert.match(container.querySelector('.agent-history').textContent, /Version 1 · priya/)

    // A gathered agent has no version to sign: it is signed by writing it down as a real agent.
    await act(async () => button(container, 'routines from github').click())
    await flush()
    assert.equal(button(container, 'Sign version'), undefined)
  })

  it('gives an agent that only talks a simpler card, and still shows whatever it actually has', async () => {
    const base = {
      routing: 'opening hours, prices, bookings', owners: [], operators: [], state: 'active', origin: 'world',
      routines: [], duties: [], needs: [], signedBy: 'priya', signedAt: '2026-09-29T10:00:00Z',
    }
    const concierge = {
      ...base, name: 'concierge', job: 'answers questions about the business', persona: 'warm-host', sponsor: 'priya',
      stage: 'off', version: 2, unsignedChanges: ['persona: warm-host → brisk-host'],
    }
    const busy = { ...concierge, name: 'front-desk', job: 'answers the phones', stage: 'on', unsignedChanges: [] }
    const worker = {
      ...base, name: 'chaser', job: 'chase overdue invoices', persona: 'warm-host', sponsor: 'priya', stage: 'on', version: 1, unsignedChanges: [],
      routines: [{ name: 'note-failure', description: '', trigger: 'every day at 08:00', stage: 'on', firing: 'on', missing: false }],
    }
    const empty = { agent: '', firings: [], onSignals: [], expected: [], inFlight: [], counts: { runsLastHour: 0, writesToday: 0, requestsToday: 0 } }
    const staged = []
    const services = {
      listAgents: async () => ok([concierge, busy, worker]),
      setStage: async (name, stage) => { staged.push([name, stage]); return ok({ ...concierge, stage }) },
      sign: async () => ok(concierge),
      versions: async () => ok([]),
      listRuns: async (name) => ok(name === 'front-desk'
        ? [{ id: 'r1', work: 'answer', trigger: 'chat', outcome: 'DONE', observing: false, startedAt: '2026-10-01T09:00:00Z', requests: [] }]
        : []),
      getRun: async () => ok({ receipts: [] }),
      upcoming: async () => ok(empty),
    }
    const { container } = await render(h(features.AgentsSurface, { services }))
    const card = () => container.querySelector('.agentdesk > :last-child')

    // Leads with who it is and what to ask it; the roster says available or not, never "off duty".
    assert.match(container.querySelector('.agentroster').textContent, /unavailable/)
    assert.doesNotMatch(container.querySelector('.agentroster').textContent.split('chase overdue')[0], /off duty/)
    assert.match(card().querySelector('.agent-routing').textContent, /Ask it about.*opening hours/)
    assert.match(card().textContent, /Nobody can talk to it yet: it is set unavailable/)

    // Always empty for it, so absent: no ladder words, no routines, no schedule, no run record.
    for (const gone of [/Observing/, /On duty/, /Routines/, /No routines/, /Upcoming/, /Nothing scheduled/, /No runs yet/, /Test run/]) {
      assert.doesNotMatch(card().textContent, gone)
    }

    // What its sponsor acts on stays: the unsigned persona edit, the signature, and the same stages sent.
    assert.match(card().querySelector('.agent-unsigned').textContent, /warm-host → brisk-host/)
    assert.ok(button(container, 'Sign version 3'))
    await act(async () => button(container, 'Available').click())
    await flush()
    assert.deepEqual(staged, [['concierge', 'on']])
    assert.match(card().textContent, /People and other agents can talk to it now/)

    // Real data is never hidden: a conversational agent with runs shows them.
    await act(async () => button(container, 'answers the phones').click())
    await flush()
    assert.match(card().textContent, /Runs/)
    assert.doesNotMatch(card().textContent, /Upcoming/)

    // A persona with a routine is a worker, and keeps the whole card.
    await act(async () => button(container, 'chase overdue invoices').click())
    await flush()
    for (const kept of [/Observing/, /Routines/, /Upcoming/, /No runs yet/]) assert.match(card().textContent, kept)
  })

  it('says an appliance predates agents instead of showing an empty roster', async () => {
    const services = {
      listAgents: async () => ({ ok: false, kind: 'unsupported', status: 404, message: 'no such route' }),
      setStage: async () => refused('nope'), sign: async () => refused('nope'), versions: async () => refused('nope'),
    }
    const { container } = await render(h(features.AgentsSurface, { services }))
    assert.match(container.textContent, /Could not list agents\. This appliance is older than this feature/)
  })

  it('preserves session rewind numbering after holes', () => {
    assert.equal(features.rewoundCounter(['_1', '_3', '$named']), 3)
    assert.equal(features.rewoundCounter([]), 0)
  })
})

/*
 * THREADS: an agent's words are markdown, and a thread is shown inside chat.
 *
 * The first case is a regression test with a history: threads rendered `{message.text}` into a
 * `<p>`, so an agent writing a list showed people `- item` while chat two windows away rendered
 * the same prose properly. The libraries are a FAKE on purpose — the kit never imports `marked` or
 * `DOMPurify`, it is handed them — so what is asserted is that the text went through them and was
 * set as markup, which is the thing that was missing.
 */
describe('threads', () => {
  /* Enough of the policy's shape to tell markup from text, and nothing more. */
  const libs = {
    parse: (text) => text.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/^- (.+)$/gm, '<li>$1</li>'),
    sanitize: (html) => html,
  }

  const thread = { id: 't1', title: 'Northwind', updatedAt: '2026-10-04T09:00:00Z' }
  const message = (text) => ({
    id: 'm1',
    from: { kind: 'AGENT', name: 'steward' },
    text,
    createdAt: '2026-10-04T09:01:00Z',
    wordsOnly: true,
    attachments: [],
  })
  const services = (text) => ({
    listThreads: async () => ok([thread]),
    getThread: async () => ok({ thread, messages: [message(text)], waitingOn: [] }),
    createThread: async () => ok(thread),
    post: async () => ok({}),
  })

  it("renders an agent's markdown as markup, not as the characters it was typed with", async () => {
    const { container } = await render(h(features.ThreadsSurface, {
      services: services('**Northwind** is at risk\n- no call booked'),
      markdown: libs,
    }))
    const prose = container.querySelector('.threadtext')
    assert.ok(prose, 'the message body is rendered')
    assert.ok(prose.querySelector('strong'), 'bold became an element, not asterisks')
    assert.ok(prose.querySelector('li'), 'a list item became an element, not a hyphen')
    assert.ok(!prose.textContent.includes('**'), 'no markdown punctuation is shown to the reader')
    assert.ok(prose.classList.contains('md'), 'carries the class the rendered-markdown styles key on')
  })

  it('shows the pane alone when the host already has a conversation list', async () => {
    const { container } = await render(h(features.ThreadsSurface, {
      services: services('hello'),
      markdown: libs,
      chrome: 'pane',
      initialThread: 't1',
    }))
    assert.ok(container.querySelector('.threadmessages'), 'the thread itself is shown')
    assert.equal(container.querySelector('.threadlist'), null, 'no second list of conversations')
    assert.equal(button(container, 'Start'), undefined, 'and no second way to start one')
  })

  it('still brings its own list when it is the whole surface', async () => {
    const { container } = await render(h(features.ThreadsSurface, {
      services: services('hello'),
      markdown: libs,
    }))
    assert.ok(container.querySelector('.threadlist'), 'the list is there for a host that wants it')
  })
})

/*
 * THE @MENTION MENU: who you can bring into a thread, offered where you need it.
 *
 * `@mention` was the only way to reach an agent in a thread and nothing in the thread said who
 * there was — and `/talk`, which lists them, is a CHAT command, so typed into a thread it posts
 * the literal text "/talk". These cases cover the two halves: knowing when the caret is in a
 * mention, and the keyboard owning Enter while the menu is up.
 */
describe('mentions', () => {
  const libs = { parse: (t) => t, sanitize: (h) => h }
  const thread = { id: 't1', title: 'Northwind', updatedAt: null }
  const agents = [
    { name: 'steward', job: 'Keeps account trouble in front of its owner' },
    { name: 'chaser', job: 'Chases what we are owed', hint: 'off' },
    { name: 'chess-coach', job: 'Explains a position' },
  ]
  const services = {
    listThreads: async () => ok([thread]),
    getThread: async () => ok({ thread, messages: [], waitingOn: [] }),
    createThread: async () => ok(thread),
    post: async () => ok({}),
  }
  const pane = () => render(h(features.ThreadsSurface, {
    services, markdown: libs, agents, chrome: 'pane', initialThread: 't1',
  }))
  /* The native setter, as `setInput` does for inputs: assigning `.value` directly leaves React's
   * own value tracker thinking nothing changed, and onChange never runs. */
  const type = async (container, value, caret = value.length) => {
    const box = container.querySelector('textarea')
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(box), 'value').set
    await act(async () => {
      setter.call(box, value)
      box.setSelectionRange(caret, caret)
      box.dispatchEvent(new Event('input', { bubbles: true }))
    })
    return box
  }
  const key = async (box, init) => {
    await act(async () => {
      box.dispatchEvent(new dom.window.KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }))
    })
  }

  it('knows a mention from an email address and from a finished name', () => {
    assert.deepEqual(features.activeMention('@ste', 4), { query: 'ste', at: 0 })
    assert.deepEqual(features.activeMention('ask @', 5), { query: '', at: 4 })
    assert.equal(features.activeMention('@steward is here', 16), null, 'the caret has left the name')
    assert.equal(features.activeMention('rod@embabel.com', 15), null, 'an @ mid-word is an address')
  })

  it('puts the name back with a space, and the caret after it', () => {
    const next = features.applyMention('ask @ste about it', 8, 'steward')
    assert.equal(next.text, 'ask @steward  about it')
    assert.equal(next.caret, 'ask @steward '.length)
  })

  it('offers a prefix match before one buried inside a name', () => {
    assert.deepEqual(features.matching(agents, 'ch').map((a) => a.name), ['chaser', 'chess-coach'])
    assert.deepEqual(features.matching(agents, 'coach').map((a) => a.name), ['chess-coach'])
  })

  it('opens on @ and offers every agent, saying which cannot take part', async () => {
    const { container } = await pane()
    await type(container, '@')
    const options = [...container.querySelectorAll('[role="option"]')]
    assert.deepEqual(options.map((o) => o.querySelector('strong').textContent), ['@steward', '@chaser', '@chess-coach'])
    // Listed with its reason and still selectable: the appliance answers in the thread if it will
    // not take part, and that rule is not reimplemented here.
    assert.match(options[1].textContent, /off/)
    assert.equal(options[1].disabled, false)
  })

  it('Enter picks the highlighted name instead of posting', async () => {
    const posted = []
    const { container } = await render(h(features.ThreadsSurface, {
      services: { ...services, post: async (...args) => { posted.push(args); return ok({}) } },
      markdown: libs, agents, chrome: 'pane', initialThread: 't1',
    }))
    const box = await type(container, 'ask @ch')
    await key(box, { key: 'ArrowDown' })   // chaser -> chess-coach
    await key(box, { key: 'Enter' })
    assert.equal(posted.length, 0, 'Enter belonged to the menu, not to Send')
    assert.equal(container.querySelector('textarea').value, 'ask @chess-coach ')
  })

  it('Escape closes it, and then Enter posts again', async () => {
    const posted = []
    const { container } = await render(h(features.ThreadsSurface, {
      services: { ...services, post: async (...args) => { posted.push(args); return ok({}) } },
      markdown: libs, agents, chrome: 'pane', initialThread: 't1',
    }))
    const box = await type(container, 'ask @ste')
    await key(box, { key: 'Escape' })
    assert.equal(container.querySelector('[role="listbox"]'), null, 'the menu is gone')
    await key(box, { key: 'Enter' })
    assert.equal(posted.length, 1, 'Enter went back to posting')
  })

  it('says nothing when the host offers no agents', async () => {
    const { container } = await render(h(features.ThreadsSurface, {
      services, markdown: libs, chrome: 'pane', initialThread: 't1',
    }))
    await type(container, '@')
    assert.equal(container.querySelector('.threadmentions'), null)
  })
})

describe('an approval request', () => {
  it('reads in the business\'s words, with the tool folded under technical details', async () => {
    const request = {
      id: 'req_1', ownerId: 'rod', routine: 'chase-failed-payment', agent: 'chaser', runId: 'run_1',
      verb: 'odoo_partnerMessagePost',
      args: '{"ids":[12256],"body":"Payment for invoice ACC-009 (USD 12,000) failed."}',
      detail: "An internal note in the customer's history — Northwind Traders.",
      quote: 'Payment for invoice ACC-009 (USD 12,000) failed.',
      about: 'Northwind Traders',
      evidence: [], status: 'PENDING', raisedAt: '2026-10-04T08:00:00Z', expiresAt: '2026-10-07T08:00:00Z',
      decidedAt: null, decidedBy: null, reason: null, result: null, untrusted: [],
    }
    const services = { listRequests: async () => ok([request]), approve: async () => ok(request), reject: async () => ok(request) }
    const { container } = await render(h(features.ApprovalsSurface, { services }))

    const card = container.querySelector('.request')
    const shown = [...card.childNodes].filter((n) => n.nodeName !== 'DETAILS').map((n) => n.textContent).join(' ')
    assert.match(shown, /Chaser asks your OK/)
    assert.match(shown, /An internal note in the customer's history — Northwind Traders\./)
    assert.equal(card.querySelector('.request-quote').textContent, 'Payment for invoice ACC-009 (USD 12,000) failed.')
    assert.doesNotMatch(shown, /odoo_partnerMessagePost|chase-failed-payment/)

    const details = card.querySelector('details.request-call')
    assert.equal(details.querySelector('summary').textContent, 'Technical details')
    assert.match(details.textContent, /chase-failed-payment[\s\S]*odoo_partnerMessagePost/)
  })

  const held = {
    id: 'req_2', ownerId: 'rod', routine: '(unnamed routine)', runId: null,
    raisedBy: 'rod', raisedByName: 'Rod Johnson',
    verb: 'petclinic_updateOwner',
    args: '{"ownerId":6,"telephone":"6085550000"}',
    detail: "Change owner 6's telephone to 6085550000 in Pet Clinic. Contact details are changed only with a second person's approval.",
    evidence: [], status: 'PENDING', raisedAt: '2026-10-10T08:00:00Z', expiresAt: '2026-10-13T08:00:00Z',
    decidedAt: null, decidedBy: null, reason: null, result: null, untrusted: [],
  }
  const services = (request) => ({ listRequests: async () => ok([request]), approve: async () => ok(request), reject: async () => ok(request) })

  it('says a person asked, to the person who did, and never names the placeholder routine', async () => {
    const opened = []
    const { container } = await render(h(features.ApprovalsSurface, { services: services(held), host: { openAgent: (r) => opened.push(r) } }))

    const card = container.querySelector('.request')
    assert.equal(card.querySelector('.request-who').textContent, 'You asked')
    assert.equal(card.querySelector('.request-agentlink'), null)
    assert.doesNotMatch(card.textContent, /unnamed routine|asks your OK/i)
    assert.match(card.querySelector('details.request-call p').textContent, /^This would call petclinic_updateOwner with:/)
  })

  it('says before the buttons that a second person is asked for, and that approving it yourself is recorded', async () => {
    const { container } = await render(h(features.ApprovalsSurface, { services: services({ ...held, secondPersonAsked: true }) }))

    const card = container.querySelector('.request')
    const note = card.querySelector('.request-self')
    assert.match(note.textContent, /You asked for this yourself\. This change asks for a second person's approval; approving it yourself\s+will be recorded\./)
    assert.ok(note.compareDocumentPosition(card.querySelector('.request-actions')) & Node.DOCUMENT_POSITION_FOLLOWING)
  })

  it('says nothing of a second person when the appliance does not, or when someone else asked', async () => {
    const older = await render(h(features.ApprovalsSurface, { services: services(held) }))
    assert.equal(older.container.querySelector('.request-self'), null)
    const theirs = await render(h(features.ApprovalsSurface, { services: services({ ...held, raisedBy: 'ada', secondPersonAsked: true }) }))
    assert.equal(theirs.container.querySelector('.request-self'), null)
  })

  it('records a request its asker approved as their own', async () => {
    const approved = {
      ...held, secondPersonAsked: true, selfApproved: true, status: 'APPROVED',
      decidedBy: 'rod', decidedAt: '2026-10-10T09:00:00Z', result: '{}',
    }
    const { container } = await render(h(features.ApprovalsSurface, { services: services(approved) }))

    const line = container.querySelector('.request-when').textContent
    assert.match(line, /approved by you — your own request/)
    assert.doesNotMatch(line, /approved by rod/)
    assert.equal(container.querySelector('.request-self'), null)
  })

  it('singles out the request a link names, and only that one', async () => {
    const other = { ...held, id: 'req_3' }
    const scrolled = []
    const scroll = HTMLElement.prototype.scrollIntoView
    HTMLElement.prototype.scrollIntoView = function () { scrolled.push(this) }
    try {
      const list = { listRequests: async () => ok([other, held]), approve: async () => ok(held), reject: async () => ok(held) }
      const { container } = await render(h(features.ApprovalsSurface, { services: list, focusRequest: 'req_2' }))

      const marked = [...container.querySelectorAll('.request.is-focused')]
      assert.equal(marked.length, 1)
      assert.equal(marked[0].getAttribute('aria-current'), 'true')
      assert.match(marked[0].querySelector('details.request-call').textContent, /petclinic_updateOwner/)
      assert.equal(container.querySelectorAll('.request')[1], marked[0])
      assert.deepEqual(scrolled, [marked[0]])
    } finally {
      HTMLElement.prototype.scrollIntoView = scroll
    }
  })

  it('names the person who asked to anyone else who reads it, and shows their words as text', async () => {
    const theirs = { ...held, raisedBy: 'ada', raisedByName: '<b>Ada</b>' }
    const { container } = await render(h(features.ApprovalsSurface, { services: services(theirs) }))

    const who = container.querySelector('.request-who')
    assert.equal(who.textContent, '<b>Ada</b> asked')
    assert.equal(who.querySelector('b'), null)
  })

})

describe('realm lists are queries over (:Realm)', () => {
  const realms = [
    { name: 'odoo', tags: ['crm', 'erp'], description: 'Odoo CRM' },
    { name: 'lago', tags: ['billing'], maturity: 'experimental', description: 'Lago billing' },
    { name: 'chatwoot', tags: ['crm', 'support'], maturity: 'experimental', description: 'Chatwoot desk' },
    { name: 'bible', tags: ['scripture'], installed: true, maturity: 'experimental', version: '0.3.0' },
  ]
  const services = (catalogue, extra = {}) => ({
    ...catalogue, refreshDirectory: async () => ok(undefined), installRealm: async () => ok({ installed: true }),
    listUpdates: async () => ok({ results: [] }), updateRealm: async () => ok({}), updateAll: async () => ok({ results: [] }),
    listTours: async () => ok([]), ...extra,
  })
  const offeredNames = (container) => [...container.querySelectorAll('.suggested-row strong')].map((n) => n.textContent)

  it('leaves experimental realms out of what is on offer, says how many, and shows them when asked', async () => {
    const { container } = await render(h(features.RealmsSurface, { services: services(realmCatalogue(realms)), host: {} }))
    assert.deepEqual(offeredNames(container), ['odoo'])
    const show = button(container, 'Show 2 experimental')
    assert.ok(show, 'the count of what was left out is the way in')
    await act(async () => show.click())
    await flush()
    assert.deepEqual(offeredNames(container).sort(), ['chatwoot', 'lago', 'odoo'])
    assert.ok(container.querySelector('.suggested-row .realm-maturity'), 'and each says it is experimental')
  })

  it('an installed experimental realm is never left out, whatever the list shows', async () => {
    const { realmsQuery } = await import('../src/client/realmCatalog.ts')
    const q = realmsQuery({ show: 'all' })
    const listed = await realmCatalogue(realms).searchRealms(q.cypher, q.options)
    assert.ok(listed.value.rows.some((r) => r.name === 'bible'), 'installed and experimental is still this world')
    assert.ok(!listed.value.rows.some((r) => r.name === 'lago'), 'offered and experimental waits to be asked for')
  })

  it('an installed experimental realm is listed, and says so', async () => {
    const { container } = await render(h(features.RealmsSurface, { services: services(realmCatalogue(realms)), host: {} }))
    assert.match(container.querySelector('.realm-list').textContent, /bible.*experimental/)
  })

  it('a tag chip narrows the query, and the person\'s choice travels as a parameter', async () => {
    const catalogue = realmCatalogue(realms)
    const { container } = await render(h(features.RealmsSurface, { services: services(catalogue), host: {} }))
    await act(async () => button(container, 'crm').click())
    await flush()
    assert.deepEqual(offeredNames(container), ['odoo'])
    const asked = catalogue.queries.at(-3) ?? catalogue.queries.find((q) => q.options.args?.tag)
    const withTag = catalogue.queries.filter((q) => q.options.args?.tag === 'crm')
    assert.ok(withTag.length > 0, 'the tag went as an argument')
    assert.ok(withTag.every((q) => !q.cypher.includes("'crm'")), 'and never into the query text')
    assert.ok(asked)
  })

  it('installing an experimental realm asks first, and a yes retries carrying it', async () => {
    const calls = []
    const installRealm = async (repo, confirmed) => {
      calls.push(confirmed)
      return confirmed ? ok({ installed: true }) : { ok: false, kind: 'refused', status: 409, message: 'lago is experimental: it may change.', body: { status: 'needs-confirmation' } }
    }
    const asked = []
    const { container } = await render(h(features.RealmsSurface, {
      services: services(realmCatalogue(realms), { installRealm }),
      host: { confirmInstall: async (warning) => { asked.push(warning); return true } },
    }))
    await act(async () => button(container, 'Show 2 experimental').click())
    await flush()
    const lago = [...container.querySelectorAll('.suggested-row')].find((r) => r.textContent.includes('lago'))
    await act(async () => lago.querySelector('.suggested-install').click())
    await flush()
    assert.deepEqual(asked, ['lago is experimental: it may change.'])
    assert.deepEqual(calls, [false, true])
    assert.match(container.textContent, /Installed lago/)
  })
})

describe('the realm catalogue queries', () => {
  it('splices nothing a person typed into the text', async () => {
    const { realmsQuery } = await import('../src/client/realmCatalog.ts')
    const q = realmsQuery({ show: 'available', tag: "x' OR 1=1 //", words: "o'brien", meaning: 'money owed' })
    assert.doesNotMatch(q.cypher, /OR 1=1|o'brien|money owed/)
    assert.deepEqual(q.options.args, { tag: "x' OR 1=1 //", words: "o'brien", meaning: 'money owed' })
    assert.match(q.cypher, /NOT r\.installed/)
    assert.match(q.cypher, /\(r\.installed OR r\.maturity <> 'experimental'\)/)
  })

  it('counts a facet with every other facet applied', async () => {
    const { tagsQuery, experimentalQuery } = await import('../src/client/realmCatalog.ts')
    assert.doesNotMatch(tagsQuery({ tag: 'crm' }).cypher, /\$tag/)
    const hidden = experimentalQuery({ show: 'available', tag: 'crm' })
    assert.match(hidden.cypher, /r\.maturity = 'experimental'/)
    assert.match(hidden.cypher, /NOT r\.installed/, 'only realms on offer count as left out')
    assert.doesNotMatch(hidden.cypher, /<> 'experimental'/)
    assert.match(hidden.cypher, /\$tag IN r\.tags/)
  })

  it('narrows to a category by a parameter, and counts categories without narrowing to one', async () => {
    const { realmsQuery, categoriesQuery } = await import('../src/client/realmCatalog.ts')
    const listed = realmsQuery({ category: "finance' OR 1=1 //", tag: 'billing' })
    assert.match(listed.cypher, /r\.category = \$category/)
    assert.doesNotMatch(listed.cypher, /OR 1=1/)
    assert.equal(listed.options.args.category, "finance' OR 1=1 //")
    assert.match(listed.cypher, /r\.category AS category, r\.categoryLabel AS categoryLabel, r\.categoryIcon AS categoryIcon/)
    const counted = categoriesQuery({ category: 'finance', tag: 'billing', show: 'available' })
    assert.doesNotMatch(counted.cypher, /\$category/, 'a category chip says how many choosing it would show')
    assert.match(counted.cypher, /\$tag IN r\.tags/)
    assert.match(counted.cypher, /NOT r\.installed/)
  })

  it('reads what a realm is for off its row, and counts the realms that say nothing', async () => {
    const { RealmCatalog } = await import('../src/client/realmCatalog.ts')
    const fake = realmCatalogue([
      { name: 'stripe', category: 'finance', categoryLabel: 'Finance & Billing', categoryIcon: 'currency-dollar' },
      { name: 'lago', category: 'finance', categoryLabel: 'Finance & Billing', categoryIcon: 'currency-dollar' },
      { name: 'chess', category: 'lifestyle', categoryLabel: 'Lifestyle & Entertainment', categoryIcon: 'film-slate' },
      { name: 'homelab' },
    ])
    const catalog = new RealmCatalog(fake.searchRealms)
    const realms = await catalog.realms({ category: 'finance' })
    assert.deepEqual(realms.value.map((r) => [r.name, r.category, r.categoryLabel, r.categoryIcon]), [
      ['stripe', 'finance', 'Finance & Billing', 'currency-dollar'],
      ['lago', 'finance', 'Finance & Billing', 'currency-dollar'],
    ])
    const counts = await catalog.categories({})
    assert.deepEqual(counts.value, [
      { id: 'finance', label: 'Finance & Billing', icon: 'currency-dollar', realms: 2 },
      { id: '', label: '', icon: '', realms: 1 },
      { id: 'lifestyle', label: 'Lifestyle & Entertainment', icon: 'film-slate', realms: 1 },
    ])
  })

  it('a row from an appliance that does not state a category reads as none', async () => {
    const { toRealm } = await import('../src/client/realmCatalog.ts')
    const realm = toRealm({ name: 'stripe', installed: true, tags: ['billing'] })
    assert.deepEqual([realm.category, realm.categoryLabel, realm.categoryIcon], ['', '', ''])
  })
})


/*
 * The Views window's Lenses mode: a lens could be run only from REST or an app until the console
 * listed the world's lenses beside its views and ran one with its params.
 */
describe('lenses in the Views window', () => {
  const lensList = [
    { id: 'briefing', name: 'Daily Briefing', description: 'What changed', params: [
      { name: 'since', type: 'DATE' }, { name: 'lookbackDays', type: 'INT', default: 7 }, { name: 'deep', type: 'BOOLEAN' },
    ] },
    { id: 'quiet', name: 'Quiet week', params: [] },
    { id: 'broken', name: 'Vendor health', params: [] },
  ]
  const envelope = (id, rest = {}) => ({ executionId: `exec_${id}`, operationId: id, status: 'SUCCEEDED', outcome: 'OK', warnings: [], error: null, metrics: { durationMs: 12, externalCalls: 2 }, ...rest })
  const viewsServices = (lenses) => ({
    kg: { views: async () => ok([{ name: 'Alpha', cypher: 'RETURN 1', params: {} }]), schema: async () => ok({ labels: [], relationships: [] }), runView: async () => ok({ rows: [] }) },
    watches: { list: async () => ok([]), create: async () => ok({}), delete: async () => ok(undefined), run: async () => ok(undefined), runs: async () => ok([]), changes: async () => ok([]), deliveries: async () => ok([]) },
    lenses,
  })
  const lensServices = () => {
    const invoked = [], polled = [], killed = []
    return {
      invoked, polled, killed,
      services: {
        list: async () => ok(lensList),
        invoke: async (id, args) => {
          invoked.push({ id, args })
          if (id === 'quiet') return ok(envelope(id, { outcome: 'EMPTY', outputType: 'entities', data: [] }))
          if (id === 'broken') return ok(envelope(id, { status: 'FAILED', outcome: 'SOURCE_UNAVAILABLE', error: { code: 'SERVICE_UNAVAILABLE', message: 'A source could not be reached.' } }))
          return ok(envelope(id, { outputType: 'briefing', data: { kind: 'briefing', headline: 'three things' } }))
        },
        run: async (runId) => { polled.push(runId); return ok(envelope('briefing', { executionId: runId, outputType: 'entities', data: [{ id: 'd1', name: 'Fathom' }] })) },
        kill: async (runId) => { killed.push(runId); return ok(envelope('briefing', { executionId: runId, status: 'CANCELLED', outcome: 'FAILED', error: { code: 'CANCELLED', message: 'killed by owner' } })) },
      },
    }
  }
  const routedHost = (initial = { view: 'Alpha', lens: null }) => {
    let view = initial.view, lens = initial.lens
    const listeners = new Set(), lensNav = []
    return {
      lensNav,
      go: async (next) => { view = next.view ?? null; lens = next.lens ?? null; await act(async () => listeners.forEach(l => l())); await flush() },
      host: {
        selectedView: () => view,
        selectedLens: () => lens,
        subscribeSelection: listener => { listeners.add(listener); return () => listeners.delete(listener) },
        navigateToView: (name, destination) => { lens = null; view = name ? name + (destination === 'open' ? '' : '/' + destination) : '' },
        navigateToLens: (id, destination) => { lensNav.push([id, destination]); view = null; lens = id ? id + (destination === 'open' ? '' : '/' + destination) : '' },
        onOpenInStudio() {}, onCreateHandler() {},
      },
    }
  }
  const lensRow = (container, name) => [...container.querySelectorAll('.viewsibling')].find(e => e.textContent.includes(name))
  const result = (container) => container.querySelector('[data-lens-result]')

  it('a host without lenses shows views only, with no switch', async () => {
    const services = viewsServices(undefined)
    const { container } = await render(h(features.SavedViewsSurface, { services, host: routedHost().host }))
    assert.equal(container.querySelector('.viewmode'), null)
  })

  it('switches to the lenses, runs one with typed args, and draws the envelope it answered', async () => {
    const { services: lenses, invoked } = lensServices()
    const routed = routedHost()
    const { container } = await render(h(features.SavedViewsSurface, { services: viewsServices(lenses), host: routed.host }))
    await act(async () => container.querySelector('[data-view-mode="lenses"]').click())
    await flush()
    assert.deepEqual(routed.lensNav[0], [null, 'open'], 'the URL follows the mode')
    assert.equal(container.querySelector('[data-view-mode="lenses"]').getAttribute('aria-selected'), 'true')
    assert.equal(container.querySelectorAll('.viewspage-sidebar .viewsibling').length, 3)
    await act(async () => lensRow(container, 'Daily Briefing').click())
    assert.equal(container.querySelector('.viewoperation-title h2').textContent, 'Daily Briefing')
    const inputs = container.querySelectorAll('.viewrunbar input')
    await act(async () => setInput(inputs[1], '3'))
    await act(async () => container.querySelector('.viewrunbar .btn.primary').click())
    await flush()
    assert.deepEqual(invoked, [{ id: 'briefing', args: { lookbackDays: 3 } }], 'blank params are left to their defaults; an INT is sent as a number')
    assert.match(result(container).querySelector('.lensdata').textContent, /"headline": "three things"/)
    assert.match(result(container).querySelector('.status').textContent, /^OK · 12 ms · 2 external call\(s\)$/)
  })

  it('a link to a lens with /run opens it and runs it with the params it carries', async () => {
    const { services: lenses, invoked } = lensServices()
    const routed = routedHost({ view: null, lens: 'briefing/run?since=2026-10-01' })
    const { container } = await render(h(features.SavedViewsSurface, { services: viewsServices(lenses), host: routed.host }))
    await flush()
    assert.deepEqual(invoked, [{ id: 'briefing', args: { since: '2026-10-01', lookbackDays: 7 } }])
    // And a view route turns the window back to the views.
    await routed.go({ view: 'Alpha' })
    assert.equal(container.querySelector('[data-view-mode="views"]').getAttribute('aria-selected'), 'true')
    assert.equal(container.querySelector('.viewoperation-title h2').textContent, 'Alpha')
  })

  it('an EMPTY answer reads as nothing found, and a failure carries its own safe message', async () => {
    const { services: lenses } = lensServices()
    const routed = routedHost({ view: null, lens: 'quiet/run' })
    const { container } = await render(h(features.SavedViewsSurface, { services: viewsServices(lenses), host: routed.host }))
    await flush()
    assert.match(result(container).textContent, /EMPTY — the lens ran and found nothing/)
    assert.match(result(container).textContent, /Nothing to show/)
    await routed.go({ lens: 'broken/run' })
    assert.match(result(container).textContent, /SOURCE_UNAVAILABLE — A source could not be reached\./)
    assert.equal(result(container).querySelector('.status.error') !== null, true)
  })

  it('a NOT_READY lens is neither EMPTY nor a source failure: caution, in the server\'s own message', async () => {
    const { services: lenses } = lensServices()
    const message = "The view 'rebuilding' was not run: your world is rebuilding to take in a change, and this is not an empty result. Run it again in about 4 s."
    lenses.invoke = async (id) => ok(envelope(id, { status: 'FAILED', outcome: 'NOT_READY', error: { code: 'WORLD_REBUILDING', message }, metrics: { durationMs: 30000, externalCalls: 0 } }))
    const routed = routedHost({ view: null, lens: 'briefing/run' })
    const { container } = await render(h(features.SavedViewsSurface, { services: viewsServices(lenses), host: routed.host }))
    await flush()
    const status = result(container).querySelector('.status')
    assert.equal(status.textContent, `NOT_READY — ${message} · 30.0 s`)
    assert.ok(status.classList.contains('caution'))
    assert.equal(result(container).querySelector('.status.error'), null)
    assert.doesNotMatch(result(container).textContent, /EMPTY|SOURCE_UNAVAILABLE|Nothing to show/)
  })

  it('a lens that answers RUNNING is polled until it settles, and can be cancelled', async () => {
    const { services: lenses, polled, killed } = lensServices()
    lenses.invoke = async (id) => ok(envelope(id, { executionId: 'run-1', status: 'RUNNING', outcome: 'PENDING' }))
    let settle
    lenses.run = (runId) => { polled.push(runId); return new Promise(resolve => { settle = resolve }) }
    const routed = routedHost({ view: null, lens: 'quiet' })
    const { container } = await render(h(features.SavedViewsSurface, { services: viewsServices(lenses), host: routed.host }))
    await act(async () => container.querySelector('.viewrunbar .btn.primary').click())
    assert.ok(container.querySelector('[data-lens-cancel]'), 'a run with a handle can be cancelled')
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 1600)) })
    assert.deepEqual(polled, ['run-1'])
    await act(async () => container.querySelector('[data-lens-cancel]').click())
    await flush()
    assert.deepEqual(killed, ['run-1'])
    assert.match(result(container).textContent, /Cancelled\. killed by owner/)
    // The poll that was in flight answers late, and lands nowhere.
    await act(async () => settle(ok(envelope('quiet', { executionId: 'run-1', data: [{ id: 'late' }] }))))
    assert.doesNotMatch(result(container).textContent, /late/)
  })

  it('a views listing that fails still offers the lenses', async () => {
    const { services: lenses } = lensServices()
    const services = viewsServices(lenses)
    services.kg.views = async () => ({ ok: false, kind: 'unauthorized', status: 403, message: 'Forbidden' })
    const { container } = await render(h(features.SavedViewsSurface, { services, host: routedHost().host }))
    assert.match(container.textContent, /not allowed to list saved views/)
    await act(async () => container.querySelector('[data-view-mode="lenses"]').click())
    await flush()
    assert.equal(container.querySelectorAll('.viewspage-sidebar .viewsibling').length, 3)
  })
})

describe('PlanPanel', () => {
  const GOAL = 'MATCH (who:Attendee)-[:RAISED]->(i:Issue) WHERE NOT EXISTS { (i)-[:TRACKED_BY]->() } RETURN i.summary'
  const planned = {
    outcome: 'planned',
    reads: ['edge:Attendee-RAISED->Issue', 'edge:Issue-TRACKED_BY->SupportCase', 'node:Issue'],
    steps: [
      { from: 'ProjectNotes', kind: 'view', realm: null, adds: ['edge:Attendee-RAISED->Issue', 'node:Issue'], requires: ['input:text'], reaches: ['model'], runs: true, cost: 0.75 },
      { from: 'LinkTrackedIssues', kind: 'view', realm: 'account-health', adds: ['edge:Issue-TRACKED_BY->SupportCase'], requires: ['node:Issue'], reaches: [], runs: true, cost: 0.05 },
    ],
    compiled: 'CALL { … } MATCH (who:Attendee)-[:RAISED]->(i:Issue) RETURN i.summary',
    inputs: [{ input: 'notes', parameter: 'notes' }],
    quote: { modelCalls: 2, apiCalls: 0, wouldRefuse: null, plan: '…', unpriced: ['ProjectNotes: its ai.fromText calls are not in this quote'] },
  }

  function planServices(answer, extra = {}) {
    const calls = { plan: [], runPlan: [], saveGoalView: [] }
    const services = {
      plan: async (goal, inputs) => { calls.plan.push({ goal, inputs }); return typeof answer === 'function' ? answer(goal) : ok(answer) },
      runPlan: async (goal, inputs) => { calls.runPlan.push({ goal, inputs }); return ok({ ...planned, rows: [{ summary: 'Exports fail' }], warnings: [] }) },
      ...extra,
    }
    return { services, calls }
  }

  const panel = (services, goal = GOAL) => h(features.PlanPanel, { services, goal, debounceMs: 0 })

  it('shows what the goal reads and who makes it, the chain with each step\'s cost class, and runs nothing', async () => {
    const { services, calls } = planServices(planned)
    const { container, root } = await render(panel(services))
    await flush()
    assert.equal(container.firstElementChild.classList.contains('kit-feature-plan'), true)
    assert.match(container.textContent, /Planned/)
    assert.match(container.textContent, /\(Issue\)-\[:TRACKED_BY\]->\(SupportCase\) ← LinkTrackedIssues/)
    assert.match(container.textContent, /\(Attendee\)-\[:RAISED\]->\(Issue\) ← ProjectNotes/)
    const steps = [...container.querySelectorAll('.planstep')]
    assert.deepEqual(steps.map((step) => step.querySelector('strong').textContent), ['ProjectNotes', 'LinkTrackedIssues'])
    assert.match(steps[0].textContent, /AI/)
    assert.match(steps[1].textContent, /stored/)
    assert.match(steps[1].textContent, /from account-health/)
    assert.match(container.textContent, /~2 model call\(s\)/)

    await act(async () => button(container, 'Show compiled').click())
    assert.equal(container.querySelector('.plancompiled').textContent, planned.compiled)

    // Typing re-plans after the pause, and still nothing runs.
    await act(async () => root.render(panel(services, GOAL + ' LIMIT 5')))
    await flush()
    assert.deepEqual(calls.plan.map((c) => c.goal), [GOAL, GOAL + ' LIMIT 5'])
    assert.deepEqual(calls.runPlan, [])
  })

  it('names the fact nothing produces for an unreachable goal', async () => {
    const { services } = planServices({ outcome: 'unreachable', missing: ['edge:Issue-TRACKED_BY->SupportCase'], detail: 'no step makes it' })
    const { container } = await render(panel(services))
    await flush()
    assert.match(container.textContent, /Not reachable/)
    assert.match(container.textContent, /Nothing produces \(Issue\)-\[:TRACKED_BY\]->\(SupportCase\)\./)
    assert.match(container.textContent, /no step makes it/)
    assert.equal(button(container, 'Show compiled').disabled, true)
  })

  it('says a goal over stored data needs no step', async () => {
    const { services } = planServices({ ...planned, reads: [], steps: [], compiled: 'MATCH (a:CustomerAccount) RETURN a.name' })
    const { container } = await render(panel(services, 'MATCH (a:CustomerAccount) RETURN a.name'))
    await flush()
    assert.match(container.textContent, /no step is needed/)
    assert.equal(container.querySelector('.planchain'), null)
  })

  it('shows the English-mode answers a host asking a question can get', async () => {
    const needs = await render(panel(planServices({ outcome: 'needsInput', question: 'q', goal: GOAL, needsInput: { type: 'text', why: 'paste the meeting notes' } }).services))
    await flush()
    assert.match(needs.container.textContent, /Needs an input/)
    assert.match(needs.container.textContent, /some text as input: paste the meeting notes/)
    const declined = await render(panel(planServices({ outcome: 'declined', question: 'q', reason: 'nothing links an issue to a case', missing: ['edge:Issue-TRACKED_BY->SupportCase'] }).services))
    await flush()
    assert.match(declined.container.textContent, /nothing links an issue to a case/)
    assert.match(declined.container.textContent, /Nothing produces \(Issue\)-\[:TRACKED_BY\]->\(SupportCase\)/)
  })

  it('names the rivals of a tie', async () => {
    const { services } = planServices({ outcome: 'tie', plans: [['ProjectNotes', 'LinkByTitle'], ['ProjectNotes', 'LinkTrackedIssues']], cost: 0.8 })
    const { container } = await render(panel(services))
    await flush()
    assert.match(container.textContent, /2 plans reach this at the same cost/)
    assert.match(container.textContent, /ProjectNotes → LinkByTitle/)
    assert.match(container.textContent, /ProjectNotes → LinkTrackedIssues/)
  })

  it('says why a refused goal cannot be planned', async () => {
    const { services } = planServices({ outcome: 'refused', reasons: ['the goal reads $since, and no input of that name supplies it'], diagnostics: ['Other: unusable here'] })
    const { container } = await render(panel(services))
    await flush()
    assert.match(container.textContent, /Cannot plan this as written/)
    assert.match(container.textContent, /no input of that name supplies it/)
    assert.match(container.querySelector('.plandiagnostics').textContent, /1 step\(s\) left out/)
  })

  it('runs only on the click, with the inputs typed, and shows the rows', async () => {
    const { services, calls } = planServices(planned)
    const { container } = await render(panel(services))
    await flush()
    await act(async () => button(container, 'Run with input…').click())
    await act(async () => button(container, 'Add input').click())
    await act(async () => setInput(container.querySelector('input[aria-label="Input name"]'), 'notes'))
    const value = container.querySelector('textarea[aria-label="Input value"]')
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, 'value').set.call(value, 'Jane says exports fail.')
      value.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await flush()
    assert.deepEqual(calls.runPlan, [], 'filling in an input re-plans; it does not run')
    assert.deepEqual(calls.plan.at(-1).inputs, { notes: { type: 'text', value: 'Jane says exports fail.' } })

    await act(async () => container.querySelector('.planinputs .btn.primary').click())
    await flush()
    assert.deepEqual(calls.runPlan, [{ goal: GOAL, inputs: { notes: { type: 'text', value: 'Jane says exports fail.' } } }])
    assert.match(container.querySelector('.planrun').textContent, /Exports fail/)
  })

  it('offers Save as goal view only when the appliance stores goal views', async () => {
    const without = planServices(planned)
    const first = await render(panel(without.services))
    await flush()
    assert.equal(button(first.container, 'Save as goal view'), undefined)

    const saved = []
    const capable = planServices(planned, {
      saveGoalView: async (spec) => { saved.push(spec); return ok({ ok: true, name: spec.name, savedCypher: '' }) },
    })
    const { container } = await render(panel(capable.services))
    await flush()
    await act(async () => button(container, 'Save as goal view').click())
    await act(async () => {
      setInput(container.querySelector('input[aria-label="View name"]'), 'UntrackedIssues')
      setInput(container.querySelector('input[aria-label="View description"]'), 'Issues raised that no case tracks')
    })
    await act(async () => button(container.querySelector('.plansave'), 'Save').click())
    await flush()
    assert.deepEqual(saved, [{ name: 'UntrackedIssues', goal: GOAL, description: 'Issues raised that no case tracks' }])
    assert.match(container.textContent, /Saved as UntrackedIssues\./)
  })

  it('says once that an appliance predates planning, and stops asking', async () => {
    const { services, calls } = planServices(() => ({ ok: false, kind: 'unsupported', status: 404, message: 'no such route' }))
    const { container, root } = await render(panel(services))
    await flush()
    assert.match(container.textContent, /older than this feature/)
    await act(async () => root.render(panel(services, GOAL + ' LIMIT 1')))
    await flush()
    assert.equal(calls.plan.length, 1)
    assert.match(container.textContent, /older than this feature/)
  })
})
