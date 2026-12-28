import type { TableModel } from './tableModel'

export function columnName(index: number): string {
  let name = ''
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + (n - 1) % 26) + name
  return name
}

// A small arithmetic parser. Formula text is never executed as JavaScript.
export function calculateTableFormulas(model: TableModel): Map<string, string> {
  const results = new Map<string, string>()
  const values = new Map<string, number>()
  const visiting = new Set<string>()
  let work = 0
  const reference = (ref: string, depth: number): number => {
    const match = /^([A-Z]+)([1-9]\d*)$/i.exec(ref)
    if (!match) throw new Error('#REF!')
    let c = 0
    for (const ch of match[1].toUpperCase()) c = c * 26 + ch.charCodeAt(0) - 64
    c--
    const r = Number(match[2]) - 1
    if (r >= model.rows.length || c >= model.header.length || depth > 100) throw new Error('#REF!')
    return evaluate(r, c, depth + 1)
  }
  const evaluate = (r: number, c: number, depth: number): number => {
    if (++work > 1000000) throw new Error('#LIMIT!')
    const key = `${r}:${c}`
    if (values.has(key)) return values.get(key)!
    if (visiting.has(key)) throw new Error('#CYCLE!')
    const raw = (model.rows[r]?.[c] ?? '').trim()
    if (!raw.startsWith('=')) {
      const n = raw === '' ? 0 : Number(raw)
      if (!Number.isFinite(n)) throw new Error('#VALUE!')
      return n
    }
    if (depth > 100) throw new Error('#CYCLE!')
    if (raw.length > 4096) throw new Error('#ERROR!')
    visiting.add(key)
    try {
      const tokens = raw.slice(1).match(/(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?|[A-Za-z]+[1-9]\d*|[A-Za-z]+|[()+\-*/:,]/gi) ?? []
      if (tokens.length > 512) throw new Error('#ERROR!')
      if (tokens.join('') !== raw.slice(1).replace(/\s+/g, '')) throw new Error('#ERROR!')
      let i = 0
      const take = (token: string) => { if (tokens[i] !== token) throw new Error('#ERROR!'); i++ }
      const primary = (): number => {
        const token = tokens[i++]
        if (!token) throw new Error('#ERROR!')
        if (token === '-') return -primary()
        if (token === '+') return primary()
        if (token === '(') { const n = expression(); take(')'); return n }
        if (/^[A-Z]+\d+$/i.test(token)) return reference(token, depth)
        if (/^(?:\d|\.)/.test(token)) return Number(token)
        const fn = token.toUpperCase()
        if (!['SUM', 'AVERAGE', 'MIN', 'MAX'].includes(fn)) throw new Error('#NAME?')
        take('(')
        const args: number[] = []
        while (tokens[i] !== ')') {
          if (i >= tokens.length) throw new Error('#ERROR!')
          if (/^[A-Z]+\d+$/i.test(tokens[i]) && tokens[i + 1] === ':') {
            const parseRef = (s: string) => {
              const m = /^([A-Z]+)(\d+)$/i.exec(s || '')
              if (!m) throw new Error('#REF!')
              let col = 0
              for (const ch of m[1].toUpperCase()) col = col * 26 + ch.charCodeAt(0) - 64
              return [Number(m[2]) - 1, col - 1]
            }
            const [r1, c1] = parseRef(tokens[i++]); i++
            const [r2, c2] = parseRef(tokens[i++])
            if ((Math.abs(r2 - r1) + 1) * (Math.abs(c2 - c1) + 1) > 100000 || Math.min(r1, r2, c1, c2) < 0 ||
              Math.max(r1, r2) >= model.rows.length || Math.max(c1, c2) >= model.header.length) throw new Error('#REF!')
            for (let rr = Math.min(r1, r2); rr <= Math.max(r1, r2); rr++) for (let cc = Math.min(c1, c2); cc <= Math.max(c1, c2); cc++) {
              if (++work > 1000000) throw new Error('#LIMIT!')
              const v = (model.rows[rr][cc] ?? '').trim()
              if (v && (v.startsWith('=') || Number.isFinite(Number(v)))) args.push(evaluate(rr, cc, depth + 1))
            }
          } else args.push(expression())
          if (tokens[i] !== ',') break
          i++
        }
        take(')')
        if (fn === 'SUM') return args.reduce((a, b) => a + b, 0)
        if (!args.length) throw new Error('#VALUE!')
        if (fn === 'AVERAGE') return args.reduce((a, b) => a + b, 0) / args.length
        return args.reduce((a, b) => fn === 'MIN' ? Math.min(a, b) : Math.max(a, b))
      }
      const product = (): number => {
        let n = primary()
        while (tokens[i] === '*' || tokens[i] === '/') { const op = tokens[i++]; const v = primary(); if (op === '/' && v === 0) throw new Error('#DIV/0!'); n = op === '*' ? n * v : n / v }
        return n
      }
      const expression = (): number => {
        let n = product()
        while (tokens[i] === '+' || tokens[i] === '-') { const op = tokens[i++]; const v = product(); n = op === '+' ? n + v : n - v }
        return n
      }
      const result = expression()
      if (i !== tokens.length || !Number.isFinite(result)) throw new Error('#ERROR!')
      values.set(key, result)
      return result
    } finally { visiting.delete(key) }
  }
  model.rows.forEach((row, r) => row.forEach((raw, c) => {
    if (!raw.trim().startsWith('=')) return
    try { results.set(`${r}:${c}`, String(Number(evaluate(r, c, 0).toPrecision(12)))) }
    catch (error) { results.set(`${r}:${c}`, error instanceof Error && error.message.startsWith('#') ? error.message : '#ERROR!') }
  }))
  return results
}
