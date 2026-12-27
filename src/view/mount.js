export function mount(r, makeCard, sum) {
  const q = (id) => document.getElementById(id)
  const n = (k) => k.toLocaleString('en-US')
  const el = (tag, txt, cls) => {
    const a = document.createElement(tag)
    a.textContent = txt
    if (cls) a.className = cls
    return a
  }
  const set = (id, txt) => (q(id).textContent = txt)
  const pressed = (id, v) => q(id).setAttribute('aria-pressed', String(v))
  const s = r.summary,
    c = r.configs.counts,
    logs = r.runtime,
    ec = logs?.counts
  const groups = r.sources.map((src, g) => src.rows.map((t) => ({ ...t, g, selected: t.kept })))
  const rows = groups.flat().sort((a, b) => b.tokens - a.tokens || a.number - b.number)
  const name = (i) => r.sources[i]?.reference || 'Catalog ' + (i + 1)
  const configs = Object.values(c.flags).reduce((a, b) => a + b, 0)
  const checks = configs + s.flagged + Number(s.combination) + rows.filter((x) => x.dangerous).length
  const metric = (id, num, tail) => {
    q(id).replaceChildren(document.createTextNode(num), el('span', tail, 'metric-label'))
  }
  const risk = rows.filter((x) => x.dangerous).length
  const clients = new Set(r.configs.files.map((x) => x.client)).size
  metric(
    'coverage',
    s.sources || c.entries,
    s.sources ? (s.sources === 1 ? 'catalog' : 'catalogs') : c.entries === 1 ? 'entry' : 'entries',
  )
  const live = r.sources.filter((x) => x.source === 'probe').length,
    imported = s.sources - live
  set(
    'coverage-info',
    s.sources
      ? [
          n(rows.length) + ' tools',
          live ? live + ' live' : '',
          imported ? imported + ' snapshots' : '',
          c.parsed ? clients + ' clients · ' + c.parsed + ' files' : '',
        ]
          .filter(Boolean)
          .join(' · ')
      : clients + ' clients · ' + c.parsed + ' files · ' + c.unreadable + ' unavailable',
  )
  metric('flags', checks, checks === 1 ? 'signal' : 'signals')
  set(
    'flag-info',
    risk +
      ' destructive · ' +
      configs +
      ' config · ' +
      s.flagged +
      ' hints' +
      (s.combination ? ' · 1 pairing' : ''),
  )
  metric('guard', ec ? ec.deny : '—', ec ? 'blocked' : 'no log')
  set(
    'guard-info',
    ec ? ec.redact + ' redacted · ' + ec.truncate + ' truncated' : 'Attach a local proxy audit log.',
  )
  q('initial').onclick = () => {
    for (const t of rows) t.selected = t.kept
    draw()
  }
  q('readonly').onclick = () => {
    for (const t of rows) t.selected = t.readOnly
    draw()
  }
  q('full').onclick = () => {
    for (const t of rows) t.selected = true
    draw()
  }
  q('filter').onchange = () => draw()
  let snippet = 'command',
    model = null
  const choices = r.sources.map((src, i) => new Option(name(i), String(i)))
  q('catalog').replaceChildren(...choices)
  q('scope').replaceChildren(
    new Option('All servers', 'all'),
    ...r.sources.map((_, i) => new Option(name(i), String(i))),
  )
  q('scope').hidden = groups.length < 2
  q('scope').onchange = () => {
    if (q('scope').value !== 'all') q('catalog').value = q('scope').value
    q('rows').scrollTop = 0
    draw()
  }
  function policy() {
    const g = +q('catalog').value,
      tools = groups[g] || []
    const kept = tools.filter((t) => t.selected).sort((a, b) => a.number - b.number)
    const read = tools.length > 0 && tools.every((t) => t.selected === t.readOnly)
    const full = kept.length === tools.length
    const names = kept.map((t) => t.name)
    const copySafe = read || full || kept.every((t) => t.safeName)
    const data = read ? { readOnly: true } : full ? {} : { only: names }
    const command = read
      ? 'node bin/mcpbrake.js wrap --read-only --'
      : full
        ? 'node bin/mcpbrake.js wrap --'
        : names.length
          ? 'node bin/mcpbrake.js wrap --only ' + names.join(',') + ' --'
          : 'node bin/mcpbrake.js wrap --policy policy.json --'
    q('copy').disabled = !copySafe
    set('copy-label', snippet === 'command' ? 'Copy prefix' : 'Copy JSON')
    set(
      'policy-note',
      tools.length
        ? n(kept.length) + ' of ' + n(tools.length) + ' tools kept  ·  ' + n(sum(kept)) + ' tokens'
        : 'Wrap a reviewed local command',
    )
    pressed('command-tab', snippet === 'command')
    pressed('policy-tab', snippet === 'policy')
    set(
      'code',
      copySafe
        ? snippet === 'command'
          ? command + ' <your-server-command>'
          : JSON.stringify(data, null, 2)
        : 'A selected tool name is private. Use an explicit local policy.',
    )
    set(
      'copy-note',
      !copySafe
        ? 'Copying is disabled for masked names.'
        : snippet === 'policy'
          ? 'Save as policy.json, then use wrap --policy policy.json.'
          : !kept.length && tools.length
            ? 'Save the empty allowlist from policy.json first.'
            : 'Paste the copied prefix before your server command.',
    )
  }
  function draw() {
    const total = groups.reduce((v, list) => v + sum(list.filter((t) => t.selected)), 0)
    const count = rows.filter((t) => t.selected).length
    const pct = s.tokens ? (((s.tokens - total) * 100) / s.tokens).toFixed(1) : '0.0'
    const isFull = count === rows.length,
      isRO = rows.every((t) => t.selected === t.readOnly)
    pressed('readonly', isRO && !isFull)
    pressed('full', isFull)
    pressed('initial', !isRO && !isFull && rows.every((t) => t.selected === t.kept))
    const value = el('span', s.sources ? n(total) : 'Unmetered', 'kept-count')
    q('counts').replaceChildren(
      ...(s.sources ? [el('span', n(s.tokens), 'original'), el('span', '→', 'arrow'), value] : [value]),
    )
    set('delta', s.sources ? (total === s.tokens ? 'Full' : '−' + pct + '%') : 'Static')
    q('portion').style.width = (s.tokens ? (100 * total) / s.tokens : 0) + '%'
    set(
      'savings',
      s.sources
        ? n(s.tokens - total) + ' fewer tokens  ·  ' + n(count) + ' of ' + n(rows.length) + ' tools kept'
        : 'Probe a trusted command to measure tools.',
    )
    model = {
      full: s.tokens,
      kept: total,
      count,
      total: s.tools,
      events: ec,
      catalogs: s.sources,
      entries: c.entries,
    }
    const mode = q('filter').value
    const scope = q('scope').value
    const list = rows
      .filter((t) => scope === 'all' || String(t.g) === scope)
      .filter(
        (t) =>
          mode === 'all' ||
          (mode === 'kept' && t.selected) ||
          (mode === 'cut' && !t.selected) ||
          (mode === 'risk' && t.dangerous) ||
          (mode === 'flags' && t.signals.length),
      )
    set(
      'list-note',
      rows.length ? n(list.length) + ' tools · Select to update totals' : 'No tool definitions measured',
    )
    const host = q('rows'),
      last = host.scrollTop
    const active = document.activeElement?.dataset?.key
    const fragment = document.createDocumentFragment()
    for (const t of list) {
      const row = el('label', '', 'rank tool' + (t.selected ? ' chosen' : ''))
      const box = document.createElement('input')
      box.type = 'checkbox'
      box.checked = t.selected
      const key = t.g + '-' + t.number
      box.dataset.key = key
      box.setAttribute('aria-label', t.name + ' · ' + name(t.g))
      const a = el('span', '', 'tool-name'),
        title = el('span', t.name)
      title.append(el('small', name(t.g)))
      a.append(box, title)
      const category = t.signals.length
        ? ['Prompt hint', 'hint']
        : t.dangerous
          ? ['High-risk', 'risk']
          : t.readOnly
            ? ['Read-only', 'read']
            : t.mutation
              ? ['Mutation', 'change']
              : ['Unverified', 'unknown']
      const badge = el('span', category[0], 'badge ' + category[1])
      const track = el('span', '', 'bar'),
        bar = el('span', '')
      bar.style.width = (100 * t.tokens) / Math.max(1, rows[0].tokens) + '%'
      track.title = 'Description ' + n(t.description) + ' · Input schema ' + n(t.schema)
      track.append(bar)
      row.append(a, badge, track, el('b', n(t.tokens), 'amount'))
      box.onchange = () => {
        t.selected = box.checked
        q('catalog').value = String(t.g)
        draw()
      }
      fragment.append(row)
    }
    if (!list.length) {
      const box = el('div', '', 'empty')
      box.append(el('h3', rows.length ? 'No matching tools' : 'Measure a server’s tools'))
      if (!rows.length)
        box.append(
          el(
            'p',
            'The config scan leaves servers stopped. To count tokens, run this with a trusted server command.',
          ),
          el('code', 'node bin/mcpbrake.js audit --probe --html tools.html -- <your-server-command>'),
        )
      fragment.append(box)
    }
    host.replaceChildren(fragment)
    host.scrollTop = last
    if (active) host.querySelector('input[data-key="' + active + '"]')?.focus({ preventScroll: true })
    policy()
  }
  q('catalog').onchange = () => {
    q('scope').value = q('catalog').value
    q('rows').scrollTop = 0
    draw()
  }
  q('command-tab').onclick = () => {
    snippet = 'command'
    policy()
  }
  q('policy-tab').onclick = () => {
    snippet = 'policy'
    policy()
  }
  q('copy').onclick = async () => {
    const text =
      snippet === 'command'
        ? q('code').textContent.replace(/<your-server-command>$/, '')
        : q('code').textContent
    let ok = false
    try {
      await navigator.clipboard.writeText(text)
      ok = true
    } catch {
      const field = el('textarea', text)
      field.value = text
      document.body.append(field)
      field.select()
      try {
        ok = document.execCommand('copy')
      } catch {}
      field.remove()
    }
    set('copy-note', ok ? 'Copied to clipboard.' : 'Select the text to copy manually.')
  }
  const actionLabels = {
    deny: 'Blocked',
    redact: 'Redacted',
    truncate: 'Truncated',
    filter: 'Filtered',
    allow: 'Allowed',
    error: 'Error',
  }
  const reasons = {
    credential: 'Possible secret in the message',
    mutation: 'Tool can write or delete data',
    'read-only': 'Outside the read-only set',
    'sensitive-path': 'Protected file or directory',
    'sensitive-link': 'Link to a protected path',
    'output-budget': 'Response exceeded the size limit',
    only: 'Outside the allowlist',
    drop: 'Excluded by policy',
    'tool-policy': 'Filtered by tool policy',
    'sensitive-result': 'Sensitive content in the result',
  }
  function history() {
    const mode = q('action').value
    const events =
      logs?.rows.filter(
        (e) =>
          mode === 'all' ||
          e.action === mode ||
          (mode === 'interventions' && ['deny', 'filter', 'redact', 'truncate'].includes(e.action)),
      ) || []
    const out = q('events')
    out.replaceChildren()
    for (const e of events) {
      const row = el('div', '', 'record')
      const info = el('span', e.tool, 'event-name')
      info.append(el('small', reasons[e.rule] || e.rule.replaceAll('-', ' ')))
      row.append(
        el('span', actionLabels[e.action], 'badge ' + e.action),
        info,
        el('span', e.time, 'time'),
      )
      if (e.before) row.title = n(e.before) + ' → ' + n(e.after) + ' bytes'
      out.append(row)
    }
    if (!events.length)
      out.append(
        el('p', logs ? 'No matching events.' : 'Add --audit-log to import proxy activity.', 'empty'),
      )
    set(
      'log-info',
      logs
        ? n(logs.total) +
            ' log entries · ' +
            n(events.length) +
            ' shown' +
            (logs.rows[0]?.time.startsWith('#') ? ' · event numbers' : ' · UTC') +
            (logs.invalid ? ' · ' + logs.invalid + ' invalid' : '')
        : 'No event log attached.',
    )
  }
  q('action').onchange = history
  const labels = {
    'unpinned-installer': 'Pin the server package version.',
    'broad-path': 'Narrow the server’s directory.',
    'literal-credential': 'Move literal credentials to a managed source.',
    'remote-endpoint': 'Verify the endpoint and its permissions.',
    disabled: 'Disabled entry. Check whether it is still needed.',
    'invalid-entry': 'Check this entry’s fields.',
  }
  const evidence = q('evidence')
  const block = (title, lines, fallback) => {
    const panel = el('div', '')
    panel.append(el('h3', title))
    if (!lines.length) lines = [fallback]
    for (const line of lines) panel.append(el('p', line))
    evidence.append(panel)
  }
  const flags = []
  for (const [i, f] of r.configs.files.entries()) {
    if (f.status !== 'parsed') flags.push(f.client + ' #' + (i + 1) + ' · ' + f.status)
    for (const entry of f.entries || [])
      for (const warning of entry.flags)
        flags.push(
          f.client +
            ' ' +
            (i + 1) +
            '.' +
            entry.number +
            ' · ' +
            (labels[warning] || warning) +
            (warning === 'literal-credential' ? ' (' + entry.fields.join(', ') + ')' : ''),
        )
  }
  block(
    'Static configuration',
    flags,
    c.entries ? 'No matching static flags.' : 'No configuration entries in this scan.',
  )
  block(
    'Instruction clues',
    rows.filter((t) => t.signals.length).map((t) => t.name + ' · ' + t.signals.join(', ')),
    s.sources ? 'No matching language or hidden-text flags.' : 'Tool descriptions were not inspected.',
  )
  block(
    'Combined capabilities',
    s.combination
      ? ['Read and outbound tools coexist. Review their scopes. This does not prove data transfer.']
      : [],
    s.sources ? 'No read and outbound pair detected by name.' : 'Tool capabilities are unmeasured.',
  )
  if (!flags.length && !s.flagged && !s.combination) {
    q('review').classList.add('summary')
    q('review').replaceChildren(
      el('strong', 'Checks'),
      el(
        'span',
        [
          c.parsed ? 'No configuration flags' : 'No configs scanned',
          s.sources ? 'No instruction clues' : 'No tool descriptions scanned',
          s.sources ? 'No read + outbound pairs' : '',
        ]
          .filter(Boolean)
          .join(' · '),
      ),
    )
  }
  if (!rows.length) {
    for (const id of ['switch', 'filter', 'scope', 'catalog', 'builder', 'caption']) q(id).hidden = true
  }
  q('share').onclick = () => {
    q('art').innerHTML = makeCard(model)
    q('card').showModal()
  }
  q('close').onclick = () => q('card').close()
  draw()
  history()
}
