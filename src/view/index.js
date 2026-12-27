import { writeFileSync } from 'node:fs'
import { parentsSafe, fail } from '../common.js'
import { card, bindExport } from './card.js'
import { mount } from './mount.js'
import { styles } from './styles.js'
import { selectedTokens } from '../measure.js'

const logo = `<svg width="42" height="30" viewBox="0 0 46 30" aria-hidden="true"><path fill="#4731c7" d="M9 3h10L10 27H0zM22 3h10l-9 24H13z"/><path fill="#12a679" d="M35 3h10l-9 24H26z"/></svg>`
const arrow = `<svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M9 12V2m-4 4 4-4 4 4M2 10v5h14v-5"/></svg>`
const shape = (d) =>
  `<svg width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" viewBox="0 0 24 24" aria-hidden="true" stroke-linejoin="round" stroke-linecap="round"><path d="${d}"/></svg>`
const shield = shape('M12 2l8 3v6c0 5-4 9-8 11-4-2-8-6-8-11V5l8-3zm-4 9 3 3 5-6')
const menu = `<header><div class="container flex"><div class="logo">${logo}mcpbrake</div><em class="head-divider">MCP audit</em><div class="spacer"></div><span class="offline">Local only</span><button id="share" class="primary">${arrow} Share card</button></div></header>
 <main class="container">
 <div class="intro flex"><h1>Tool footprint</h1><span id="basis">o200k_base</span><div class="spacer"></div>
 <div id="switch" class="tabs" aria-label="Tool selection for all servers"><button id="full">Full</button><button id="readonly">Read-only</button><button id="initial">Original</button></div></div>
 <section id="kpis" aria-label="Audit summary">
 <article class="hero">
 <div class="flex spread"><h2>Definition tokens</h2><span id="delta"></span></div>
 <div class="count" id="counts" aria-live="polite"></div>
 <div class="rail"><div id="portion"></div></div>
 <div id="savings"></div>
 </article>
 <article><h2>${shape('M3 4h18v6H3zM3 14h18v6H3zM7 7h1m-1 10h1')} Coverage</h2><div class="count" id="coverage"></div><p id="coverage-info"></p></article>
 <article><h2>${shape('M12 3 2 20h20L12 3zm0 6v4m0 3v1')} Review flags</h2><div class="count" id="flags"></div><p id="flag-info"></p></article>
 <article><h2>${shield} Guard actions</h2><div class="count" id="guard"></div><p id="guard-info"></p></article>
 </section>
 <div id="layout">
 <section class="panel tools">
  <div class="pad flex spread"><div><h2>Tool ranking</h2><p id="list-note"></p></div>
  <div class="flex filters"><select id="scope" aria-label="Filter by server"></select><label><select id="filter" aria-label="Filter ranking"><option value="all">All tools</option><option value="kept">Kept</option><option value="cut">Excluded</option><option value="risk">High-risk</option><option value="flags">Prompt hints</option></select></label></div></div>
  <div class="tablehead rank"><span>Tool</span><span>Type</span><span>Relative size</span><span>Tokens</span></div>
  <div id="rows" tabindex="0" aria-label="Select tools"></div>
  <div id="caption">Totals and presets cover all servers. The policy applies to one server at a time.</div>
 </section>
 <aside>
 <section class="panel pad" id="builder">
  <div class="flex spread"><h2>Policy builder</h2><select id="catalog" aria-label="Server policy"></select></div>
  <div id="policy-note"></div>
  <div class="flex spread"><div class="tabs compact"><button id="command-tab">Command</button><button id="policy-tab">policy.json</button></div><button id="copy" class="ghost">${shape('M8 8h12v13H8zM4 16H3V3h12v1')}<span id="copy-label">Copy prefix</span></button></div>
  <pre id="code" tabindex="0"></pre>
  <p id="copy-note" role="status"></p>
 </section>
 <section class="panel pad actions">
   <div class="flex spread"><h2>Guard events</h2><select id="action" aria-label="Filter events"><option value="interventions">Interventions</option><option value="deny">Blocked</option><option value="redact">Redacted</option><option value="truncate">Truncated</option><option value="filter">Filtered</option><option value="all">All actions</option></select></div>
   <div id="events"></div>
   <p id="log-info"></p>
 </section>
 </aside>
 </div>
 <section id="review" class="panel pad"><h2>Review evidence</h2><div id="evidence"></div></section>
 <footer>${shield} Local report <span>·</span> Token estimates assume the client loads all selected tools.</footer>
 </main>`
const literal = (v) =>
  JSON.stringify(v).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e').replaceAll('&', '\\u0026')

export function render(r, redact = false) {
  const s = r.summary
  const model = {
    full: s.tokens,
    kept: s.selected,
    count: s.kept,
    total: s.tools,
    events: r.runtime?.counts,
    catalogs: s.sources,
    entries: r.configs.counts.entries,
  }
  const exportPanel = `<div class="flex spread"><h2>Share card</h2>${redact ? '' : '<button aria-label="Close share card" id="close">Close</button>'}</div><div id="art">${card(model)}</div>
 <div class="flex spread save"><p id="export-status">Aggregates only. Review counts before sharing.</p><div class="flex"><button id="svg">Save SVG</button><button class="primary" id="png">Save PNG</button></div></div>`
  const body = redact
    ? `<main class="share">${exportPanel}</main>`
    : menu + `<dialog aria-label="Share card" id="card">${exportPanel}</dialog>`
  const init = redact
    ? ''
    : `(${mount.toString()})(${literal(r)},${card.toString()},${selectedTokens.toString()});`
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src blob: data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'; base-uri 'none'; form-action 'none'"><title>mcpbrake · ${redact ? 'Share card' : 'Tool audit'}</title><style>${styles}</style></head><body>${body}<script>${init}(${bindExport.toString()})();</script></body></html>`
}
export function save(dest, report, redact = false) {
  if (!/\.html?$/i.test(dest)) fail('Use an .html filename.')
  try {
    parentsSafe(dest)
    writeFileSync(dest, render(report, redact), { mode: 0o600, flag: 'wx' })
  } catch (e) {
    fail(
      e.code === 'EEXIST'
        ? 'Report exists. Choose a new filename.'
        : 'Report creation failed. Check the directory and permissions.',
    )
  }
}
