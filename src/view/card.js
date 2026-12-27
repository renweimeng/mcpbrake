// Aggregate input only. This function also runs inside the offline dashboard.
export function card({ full, kept, count, total, events, catalogs, entries }) {
  const fmt = (n) => (n == null ? '—' : n.toLocaleString('en-US'))
  const pct = full ? (((full - kept) * 100) / full).toFixed(1) : null
  const has = !!catalogs
  const text = (x, y, size, fill, s, w = 500, more = '') =>
    `<text x="${x}" y="${y}" font-size="${size}" font-weight="${w}" fill="${fill}" ${more}>${s}</text>`
  const end = 'text-anchor="end"'
  const light = '#d2d0ff',
    white = '#fff',
    mint = '#85f4c9'
  const rhythm = Array.from(
    { length: 26 },
    (_, i) =>
      `<line x1="${825 + i * 16}" x2="${695 + i * 16}" y1="0" y2="245" stroke="white" opacity=".06" stroke-width="6"/>`,
  ).join('')
  const strip = (y, s, n, color, w) => `
 ${text(60, y + 12, 22, light, s, 540)}
 <rect x="236" y="${y - 12}" rx="6" width="722" height="30" fill="#ffffff" opacity=".09"/>
 <rect x="236" y="${y - 12}" rx="6" width="${Math.round(w * 722)}" height="30" fill="${color}"/>
 ${text(1135, y + 13, 30, color, fmt(n), 700, end)}`
  const rows = [
    ['Tools kept', has ? fmt(count) + ' / ' + fmt(total) : '—'],
    ['Blocked', fmt(events?.deny)],
    ['Redacted', fmt(events?.redact)],
    ['Truncated', fmt(events?.truncate)],
  ]
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" font-family="Arial, DejaVu Sans, sans-serif">
 <defs><linearGradient id="indigo" x2="1" y2=".5"><stop stop-color="#251966"/><stop offset="1" stop-color="#4834b5"/></linearGradient></defs>
 <rect width="1200" height="630" fill="url(#indigo)"/>${rhythm}
 <path d="M60 48h15l-8 20H52zm21 0h15l-8 20H73zM102 48h15l-8 20H94z" fill="${mint}"/>
 ${text(130, 70, 34, white, 'mcpbrake', 750, 'letter-spacing="-1.4"')}
 ${text(1136, 67, 17, white, 'MCP AUDIT   /   AGGREGATES ONLY', 600, end + ' letter-spacing="2"')}
 ${text(54, 215, 112, white, pct ? (full === kept ? '' : '−') + pct + '%' : has ? '0' : '—', 760, 'letter-spacing="-6"')}
 ${text(60, 262, 27, light, has ? 'tool definition tokens' : 'Tool definitions unmetered', 500)}
 ${text(1136, 191, 48, mint, has ? fmt(full - kept) + ' fewer' : fmt(entries) + ' configured', 680, end)}
 ${text(1136, 234, 22, white, has ? 'tokens across ' + fmt(catalogs) + ' catalog' + (catalogs === 1 ? '' : 's') : 'entries found', 540, end)}
 ${strip(324, 'Full catalog', has ? full : null, '#e2dcff', full ? 1 : 0)}
 ${strip(391, 'Selection', has ? kept : null, mint, full ? kept / full : 0)}
 <path d="M60 451H1140" stroke="white" opacity=".25"/>
 ${rows.map(([a, b], i) => text(60 + i * 277, 520, b.length > 9 ? 30 : 40, white, b, 700) + text(60 + i * 277, 555, 20, light, a, 500)).join('')}
 ${text(60, 603, 16, light, 'o200k_base  ·  Full schema loading scenario  ·  Runtime counts reflect the attached log', 400)}
 </svg>`
}
export function bindExport() {
  const q = (id) => document.getElementById(id)
  const download = (blob, ext) => {
    const url = URL.createObjectURL(blob),
      a = document.createElement('a')
    a.href = url
    a.download = 'mcpbrake-card.' + ext
    document.body.append(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
  }
  q('svg').onclick = () =>
    download(new Blob([q('art').innerHTML], { type: 'image/svg+xml;charset=utf-8' }), 'svg')
  q('png').onclick = async () => {
    const url = URL.createObjectURL(
      new Blob([q('art').innerHTML], { type: 'image/svg+xml;charset=utf-8' }),
    )
    try {
      const image = new Image()
      image.src = url
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = 2400
      canvas.height = 1260
      canvas.getContext('2d').drawImage(image, 0, 0, 2400, 1260)
      const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'))
      if (!blob) throw Error()
      download(blob, 'png')
    } catch {
      q('export-status').textContent = 'PNG unavailable in this browser. Try SVG.'
    } finally {
      URL.revokeObjectURL(url)
    }
  }
}
