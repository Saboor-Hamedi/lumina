import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate'
import { calculateTableFormulas, columnName } from './tableFormula'
import { readModelFromDom, type TableModel } from './tableModel'
import { dispatchModel, flushPendingTableDispatch } from '../shared/tableShared'
import type { EditorView } from '@codemirror/view'

const MAX_CELLS = 100000
const MAX_BYTES = 20 * 1024 * 1024
const xml = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const shiftReferences = (s: string, delta: number) => s.replace(/(\$?[A-Z]{1,3}\$?)([1-9]\d*)\b/gi,
  (_, col: string, row: string) => Number(row) + delta > 0 ? col + (Number(row) + delta) : '#REF!')

function download(bytes: Uint8Array, filename: string) {
  const url = URL.createObjectURL(new Blob([bytes.slice().buffer as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  }))
  const link = document.createElement('a'); link.href = url; link.download = filename
  document.body.appendChild(link); link.click(); link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function exportTableAsExcel(model: TableModel): void {
  const calculated = calculateTableFormulas(model)
  const cell = (raw: string, r: number, c: number) => {
    const ref = columnName(c) + (r + 2)
    const value = calculated.get(`${r}:${c}`)
    if (value !== undefined && !value.startsWith('#')) {
      return `<c r="${ref}"><f>${xml(shiftReferences(raw.trim().slice(1), 1))}</f><v>${xml(value)}</v></c>`
    }
    if (value === undefined && /^-?(?:\d+\.?\d*|\.\d+)$/.test(raw.trim()) && !/^0\d/.test(raw.trim())) {
      return `<c r="${ref}"><v>${xml(raw.trim())}</v></c>`
    }
    return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xml(raw)}</t></is></c>`
  }
  const header = model.header.map((s, c) => `<c r="${columnName(c)}1" t="inlineStr"><is><t xml:space="preserve">${xml(s)}</t></is></c>`).join('')
  const rows = model.rows.map((row, r) => `<row r="${r + 2}">${row.map((s, c) => cell(s, r, c)).join('')}</row>`).join('')
  const merges = (model.options?.merges ?? []).map((m) =>
    `<mergeCell ref="${columnName(m.c)}${m.r + 2}:${columnName(m.c + m.cols - 1)}${m.r + m.rows + 1}"/>`).join('')
  const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  const pkg = 'http://schemas.openxmlformats.org/package/2006/relationships'
  const files: Record<string, string> = {
    '[Content_Types].xml': `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
    '_rels/.rels': `<Relationships xmlns="${pkg}"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets><sheet name="Table" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${pkg}"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    'xl/worksheets/sheet1.xml': `<worksheet xmlns="${ns}"><sheetData><row r="1">${header}</row>${rows}</sheetData>${merges ? `<mergeCells>${merges}</mergeCells>` : ''}</worksheet>`
  }
  const archive = zipSync(Object.fromEntries(Object.entries(files).map(([name, content]) => [name, strToU8(content)])))
  download(archive, `${(model.caption || 'table').replace(/[^a-z0-9_-]+/gi, '_')}.xlsx`)
}

function validateGrid(grid: string[][]): TableModel {
  const width = grid.reduce((n, row) => Math.max(n, row.length), 0)
  if (!width || width > 1000 || grid.length * width > MAX_CELLS) throw new Error('The table is too large or empty.')
  const padded = grid.map((row) => Array.from({ length: width }, (_, c) => (row[c] ?? '').replace(/\r?\n/g, ' ')))
  return { header: padded[0], rows: padded.slice(1) }
}

export function parseCSV(text: string): TableModel {
  text = text.replace(/^\uFEFF/, '')
  const grid: string[][] = []; let row: string[] = [], field = '', quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '"') {
      if (quoted && text[i + 1] === '"') { field += '"'; i++ }
      else if (quoted || !field) quoted = !quoted
      else field += ch
    } else if (!quoted && ch === ',') { row.push(field); field = '' }
    else if (!quoted && (ch === '\n' || ch === '\r')) {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(field); grid.push(row); row = []; field = ''
    } else field += ch
    if (grid.length > MAX_CELLS || row.length > 1000) throw new Error('The table is too large.')
  }
  if (quoted) throw new Error('A quoted CSV field is unfinished.')
  if (field || row.length || !grid.length) { row.push(field); grid.push(row) }
  return validateGrid(grid)
}

export function parseExcel(bytes: Uint8Array): TableModel {
  let expanded = 0
  const files = unzipSync(bytes, { filter: (file) => {
    const needed = /^(xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml))$/.test(file.name)
    if (needed) {
      expanded += file.originalSize
      if (expanded > 50 * 1024 * 1024) throw new Error('The spreadsheet is too large.')
    }
    return needed
  } })
  const documentFor = (name: string) => {
    if (!files[name]) throw new Error('The spreadsheet has no readable worksheet.')
    const content = strFromU8(files[name])
    if (/<!DOCTYPE/i.test(content)) throw new Error('Unsupported spreadsheet XML.')
    const doc = new DOMParser().parseFromString(content, 'application/xml')
    if (doc.querySelector('parsererror')) throw new Error('Invalid spreadsheet XML.')
    return doc
  }
  const elements = (root: Document | Element, tag: string) => Array.from(root.getElementsByTagNameNS('*', tag))
  let sheetPath = 'xl/worksheets/sheet1.xml'
  if (files['xl/workbook.xml'] && files['xl/_rels/workbook.xml.rels']) {
    const first = elements(documentFor('xl/workbook.xml'), 'sheet')[0]
    const id = first && Array.from(first.attributes).find((a) => a.localName === 'id')?.value
    const relation = elements(documentFor('xl/_rels/workbook.xml.rels'), 'Relationship').find((r) => r.getAttribute('Id') === id)
    const target = relation?.getAttribute('Target')
    if (target) sheetPath = target.startsWith('/') ? target.slice(1) : 'xl/' + target
  }
  if (!/^xl\/worksheets\/[^/]+\.xml$/.test(sheetPath)) throw new Error('Unsupported worksheet location.')
  const shared = files['xl/sharedStrings.xml'] ? elements(documentFor('xl/sharedStrings.xml'), 'si').map((si) =>
    elements(si, 't').map((t) => t.textContent ?? '').join('')) : []
  const sheet = documentFor(sheetPath)
  const grid: string[][] = []
  for (const cell of elements(sheet, 'c')) {
    const ref = /^([A-Z]+)([1-9]\d*)$/i.exec(cell.getAttribute('r') ?? '')
    if (!ref) continue
    let c = 0
    for (const ch of ref[1].toUpperCase()) c = c * 26 + ch.charCodeAt(0) - 64
    c--; const r = Number(ref[2]) - 1
    if (c >= 1000 || r >= MAX_CELLS || (r + 1) * (c + 1) > MAX_CELLS) throw new Error('The table is too large.')
    const formula = elements(cell, 'f')[0]?.textContent
    const value = elements(cell, 'v')[0]?.textContent ?? ''
    const type = cell.getAttribute('t')
    const raw = formula ? '=' + shiftReferences(formula, -1).replace(/\$/g, '') : type === 's' ? shared[Number(value)] ?? ''
      : type === 'inlineStr' ? elements(cell, 't').map((t) => t.textContent ?? '').join('')
      : type === 'b' ? (value === '1' ? 'TRUE' : 'FALSE') : value
    while (grid.length <= r) grid.push([])
    grid[r][c] = raw
  }
  const model = validateGrid(grid)
  const parseRef = (ref: string) => {
    const match = /^([A-Z]+)([1-9]\d*)$/i.exec(ref)
    if (!match) return null
    let c = 0
    for (const ch of match[1].toUpperCase()) c = c * 26 + ch.charCodeAt(0) - 64
    return { r: Number(match[2]) - 2, c: c - 1 }
  }
  const merges = elements(sheet, 'mergeCell').flatMap((element) => {
    const [a, b] = (element.getAttribute('ref') ?? '').split(':').map(parseRef)
    if (!a || !b || a.r < 0 || a.c < 0 || b.r >= model.rows.length || b.c >= model.header.length || b.r < a.r || b.c < a.c) return []
    const merge = { r: a.r, c: a.c, rows: b.r - a.r + 1, cols: b.c - a.c + 1 }
    if (merge.rows * merge.cols < 2) return []
    for (let r = a.r; r <= b.r; r++) for (let c = a.c; c <= b.c; c++) {
      if ((r !== a.r || c !== a.c) && model.rows[r][c]) return []
    }
    return [merge]
  })
  if (merges.length) model.options = { merges }
  return model
}

export function importTableFile(view: EditorView, wrap: HTMLElement): void {
  if (view.state.readOnly) return
  const input = document.createElement('input'); input.type = 'file'; input.accept = '.csv,.xlsx'
  input.addEventListener('change', async () => {
    const file = input.files?.[0]
    if (!file) return
    const dialog = document.createElement('dialog'); dialog.className = 'cm-table-replace-dialog'
    const form = document.createElement('form')
    const title = document.createElement('h3'); title.textContent = 'Import spreadsheet'
    const message = document.createElement('p'); message.setAttribute('role', 'status')
    const actions = document.createElement('div')
    const cancel = document.createElement('button'); cancel.type = 'button'; cancel.textContent = 'Close'; cancel.onclick = () => dialog.close()
    const replace = document.createElement('button'); replace.type = 'submit'; replace.textContent = 'Replace table'; replace.disabled = true
    actions.append(cancel, replace); form.append(title, message, actions); dialog.appendChild(form); document.body.appendChild(dialog)
    dialog.addEventListener('close', () => dialog.remove(), { once: true }); dialog.showModal()
    let model: TableModel | undefined
    try {
      if (file.size > MAX_BYTES) throw new Error('The file is too large.')
      if (/\.csv$/i.test(file.name)) model = parseCSV(await file.text())
      else if (/\.xlsx$/i.test(file.name)) model = parseExcel(new Uint8Array(await file.arrayBuffer()))
      else throw new Error('Choose a CSV or Excel (.xlsx) file.')
      message.textContent = `Replace this table with ${model.rows.length} rows and ${model.header.length} columns? The first row becomes the header.`
      replace.disabled = false
    } catch (error) { message.textContent = error instanceof Error ? error.message : 'Unable to read this file.' }
    form.onsubmit = (event) => {
      event.preventDefault()
      if (!model || !wrap.isConnected) return
      flushPendingTableDispatch()
      model.caption = readModelFromDom(wrap).caption
      dispatchModel(view, wrap, model); dialog.close()
    }
  }, { once: true })
  input.click()
}
