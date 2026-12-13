import { DuplicateRowId, NewRowNeedsId } from './errors.js'

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const hasId = (row) => isPlainObject(row) && Object.prototype.hasOwnProperty.call(row, 'id')
const blank = (id) => id.trim() === ''

// Every list whose rows carry an id field, keyed by its rule path with each index written as "*".
// A row with no id on the page reads back as id: null.
function rowLists(value, path = [], lists = new Map()) {
  if (Array.isArray(value)) {
    if (value.length > 0 && value.every(hasId)) {
      const key = JSON.stringify(path.map((part) => (typeof part === 'number' ? '*' : part)))
      const rows = lists.get(key) || []
      value.forEach((row, i) => rows.push({ path: [...path, i], id: row.id == null ? '' : String(row.id) }))
      lists.set(key, rows)
    }
    value.forEach((item, i) => rowLists(item, [...path, i], lists))
  } else if (isPlainObject(value)) {
    for (const [name, item] of Object.entries(value)) rowLists(item, [...path, name], lists)
  }
  return lists
}

function tally(rows) {
  const counts = new Map()
  let empty = 0
  for (const { id } of rows) {
    if (blank(id)) empty++
    else counts.set(id, (counts.get(id) || 0) + 1)
  }
  return { counts, empty }
}

// An agent's write may not leave more rows without an id, or more repeats of one id, in a list than
// the list had before. Comparing the data before and after counts the rows a write kept without
// naming them, and a page that already broke the rule can still be edited.
export function checkRowIds(before, after) {
  const old = rowLists(before)
  for (const [key, rows] of rowLists(after)) {
    const was = tally(old.get(key) || [])
    const counts = new Map()
    const first = new Map()
    let empty = 0
    for (const row of rows) {
      if (blank(row.id)) {
        empty++
        if (empty > was.empty) throw new NewRowNeedsId(row.path)
        continue
      }
      const count = (counts.get(row.id) || 0) + 1
      counts.set(row.id, count)
      if (count === 1) first.set(row.id, row.path.join('.'))
      else if (count > (was.counts.get(row.id) || 1)) throw new DuplicateRowId(row.path, row.id, first.get(row.id))
    }
  }
}
