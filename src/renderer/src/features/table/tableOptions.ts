export type ColumnType = 'text' | 'number' | 'date' | 'checkbox' | 'link'
export type CellMerge = { r: number; c: number; rows: number; cols: number }
export type ColorRule = { column: number; operator: 'gt' | 'lt' | 'eq' | 'contains'; value: string; color: 'green' | 'amber' | 'red' }
export type TableOptions = { types?: ColumnType[]; merges?: CellMerge[]; rules?: ColorRule[]; freezeFirstColumn?: boolean }

const types = new Set(['text', 'number', 'date', 'checkbox', 'link'])
export function parseTableOptions(encoded: string, rows: number, cols: number): TableOptions {
  try {
    const value = JSON.parse(decodeURIComponent(encoded))
    const result: TableOptions = {}
    if (Array.isArray(value.types)) result.types = Array.from({ length: cols }, (_, i) => types.has(value.types[i]) ? value.types[i] : 'text')
    const occupied = new Set<string>()
    if (Array.isArray(value.merges)) result.merges = value.merges.filter((m: CellMerge) => {
      if (!m || ![m.r, m.c, m.rows, m.cols].every(Number.isInteger) || m.r < 0 || m.c < 0 ||
        m.rows < 1 || m.cols < 1 || m.rows * m.cols < 2 || m.r + m.rows > rows || m.c + m.cols > cols) return false
      const keys: string[] = []
      for (let r = m.r; r < m.r + m.rows; r++) for (let c = m.c; c < m.c + m.cols; c++) keys.push(`${r}:${c}`)
      if (keys.some((key) => occupied.has(key))) return false
      keys.forEach((key) => occupied.add(key))
      return true
    })
    if (Array.isArray(value.rules)) result.rules = value.rules.filter((r: ColorRule) => r && Number.isInteger(r.column) &&
      r.column >= 0 && r.column < cols && ['gt', 'lt', 'eq', 'contains'].includes(r.operator) &&
      ['green', 'amber', 'red'].includes(r.color) && typeof r.value === 'string')
    if (value.freezeFirstColumn === true) result.freezeFirstColumn = true
    return result
  } catch { return {} }
}

export function encodeTableOptions(options: TableOptions | undefined): string {
  if (!options || (!options.types?.some((t) => t !== 'text') && !options.merges?.length && !options.rules?.length && !options.freezeFirstColumn)) return ''
  return encodeURIComponent(JSON.stringify(options)).replace(/-/g, '%2D')
}

// Structural changes discard merges touching the edited boundary and move
// unaffected metadata with its rows/columns. Cell contents remain in Markdown.
export function spliceTableOptions(options: TableOptions | undefined, axis: 'row' | 'column', at: number, removed: number, added: number): void {
  if (!options) return
  const delta = added - removed
  if (options.merges) options.merges = options.merges.flatMap((m) => {
    const start = axis === 'row' ? m.r : m.c
    const size = axis === 'row' ? m.rows : m.cols
    if (start + size <= at) return [m]
    if (start >= at + removed) return [{ ...m, [axis === 'row' ? 'r' : 'c']: start + delta }]
    return []
  })
  if (axis === 'column') {
    options.types?.splice(at, removed, ...Array(added).fill('text'))
    if (options.rules) options.rules = options.rules.flatMap((rule) => rule.column < at ? [rule] :
      rule.column >= at + removed ? [{ ...rule, column: rule.column + delta }] : [])
  }
}

export function moveTableColumnOptions(options: TableOptions | undefined, from: number, to: number): void {
  if (!options) return
  const map = (index: number) => index === from ? to : from < to && index > from && index <= to ? index - 1
    : from > to && index >= to && index < from ? index + 1 : index
  if (options.types && from < options.types.length && to < options.types.length) {
    const [type] = options.types.splice(from, 1); options.types.splice(to, 0, type)
  }
  options.rules?.forEach((rule) => { rule.column = map(rule.column) })
}
