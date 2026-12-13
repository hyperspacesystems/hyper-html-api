import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as cheerio from 'cheerio'
import { writeDocument } from '../src/write.js'
import { readDocument } from '../src/read.js'

const SRC = `<!doctype html><html><head>
<script type="application/json" data-rules-name="api" data-rules-version="1">{"lists":["#board > section.list",{"id":"@data-id","title":"h2","cards":["ul > li.card",{"id":"@data-id","title":".t","desc":".d"}]}]}</script>
</head><body><main id="board">
<section class="list" data-id="l-ideas"><h2>Ideas</h2><ul><li class="card" data-id="c-1"><span class="t">First</span><span class="d">Sample description</span></li></ul></section>
<section class="list" data-id="l-done"><h2>Done</h2><ul><li class="card" data-id="c-2"><span class="t">Second</span><span class="d">Other</span></li></ul></section>
</main></body></html>`

const read = (html) => readDocument(cheerio.load, html).data
const withCard = (card, list = 0) => {
  const data = read(SRC)
  data.lists[list].cards.push(card)
  return data
}

test('strict rows off: a new card still copies the old card, as every ClayJS path expects', () => {
  const out = read(writeDocument(cheerio.load, SRC, withCard({ title: 'Third' })).html)
  assert.equal(out.lists[0].cards[1].desc, 'Sample description')
})

test('strict rows: a new card with no id is refused, naming where it is', () => {
  assert.throws(() => writeDocument(cheerio.load, SRC, withCard({ title: 'Third' }), { strictRows: true }),
    { name: 'NewRowNeedsId', message: /^the row at "lists\.0\.cards\.1" has no id\. Give every new row its own id that no other row uses, and keep the id of every row you send back\.$/ })
})

test('strict rows: a new card starts blank, so no sample description is left on it', () => {
  const out = read(writeDocument(cheerio.load, SRC, withCard({ id: 'c-3', title: 'Third' }), { strictRows: true }).html)
  assert.deepEqual(out.lists[0].cards.map((c) => c.id), ['c-1', 'c-3'])
  assert.equal(out.lists[0].cards[1].desc, '')
  assert.equal(out.lists[0].cards[0].desc, 'Sample description')
})

test('strict rows: a new list with no id is refused', () => {
  const data = read(SRC)
  data.lists.push({ title: 'Later', cards: [] })
  assert.throws(() => writeDocument(cheerio.load, SRC, data, { strictRows: true }), { name: 'NewRowNeedsId', message: /"lists\.2"/ })
})

test('strict rows: the same id in two lists is refused, naming both rows', () => {
  const data = read(SRC)
  data.lists[0].cards.push({ id: 'c-9', title: 'A' })
  data.lists[1].cards.push({ id: 'c-9', title: 'B' })
  assert.throws(() => writeDocument(cheerio.load, SRC, data, { strictRows: true }),
    { name: 'DuplicateRowId', message: /"lists\.1\.cards\.1" uses the id "c-9", which the row at "lists\.0\.cards\.1"/ })
})

test('strict rows: old rows written back without their ids keep them and are not refused', () => {
  const data = read(SRC)
  for (const list of data.lists) for (const card of list.cards) delete card.id
  const out = read(writeDocument(cheerio.load, SRC, data, { strictRows: true }).html)
  assert.deepEqual(out.lists.flatMap((l) => l.cards.map((c) => c.id)), ['c-1', 'c-2'])
})

test('strict rows: ids seen in one write do not leak into the next write', () => {
  const options = { strictRows: true }
  writeDocument(cheerio.load, SRC, withCard({ id: 'c-3', title: 'Third' }), options)
  assert.doesNotThrow(() => writeDocument(cheerio.load, SRC, withCard({ id: 'c-3', title: 'Third' }), options))
})

test('strict rows: a card inside a new list needs its own id', () => {
  const data = read(SRC)
  data.lists.push({ id: 'l-new', title: 'Later', cards: [{ title: 'No id card' }] })
  assert.throws(() => writeDocument(cheerio.load, SRC, data, { strictRows: true }),
    { name: 'NewRowNeedsId', message: /"lists\.2\.cards\.0" has no id/ })
})

test('strict rows: an id an old card keeps without naming it cannot be reused by a new card', () => {
  const data = read(SRC)
  delete data.lists[0].cards[0].id
  data.lists[1].cards.push({ id: 'c-1', title: 'Copy' })
  assert.throws(() => writeDocument(cheerio.load, SRC, data, { strictRows: true }),
    { name: 'DuplicateRowId', message: /"lists\.1\.cards\.1" uses the id "c-1", which the row at "lists\.0\.cards\.0" already uses/ })
})

test('strict rows: an id on cards a write leaves out is still counted', () => {
  const data = read(SRC)
  delete data.lists[1].cards
  data.lists[0].cards.push({ id: 'c-2', title: 'Clash' })
  assert.throws(() => writeDocument(cheerio.load, SRC, data, { strictRows: true }),
    { name: 'DuplicateRowId', message: /"lists\.1\.cards\.0" uses the id "c-2", which the row at "lists\.0\.cards\.1" already uses/ })
})

test('strict rows: a matched card whose id is cleared leaves the list one id short', () => {
  for (const cleared of ['', null]) {
    const data = read(SRC)
    data.lists[0].cards[0].id = cleared
    assert.throws(() => writeDocument(cheerio.load, SRC, data, { strictRows: true }),
      { name: 'NewRowNeedsId', message: /"lists\.0\.cards\.0" has no id/ })
  }
})

test('strict rows: a new id on an old row starts blank instead of keeping the old text', () => {
  const data = read(SRC)
  data.lists[0].cards = [{ id: 'c-new', title: 'Brand new' }]
  const out = read(writeDocument(cheerio.load, SRC, data, { strictRows: true }).html)
  assert.equal(out.lists[0].cards[0].id, 'c-new')
  assert.equal(out.lists[0].cards[0].title, 'Brand new')
  assert.equal(out.lists[0].cards[0].desc, '')
})

const withDuplicateCard = () => {
  const card = '<li class="card" data-id="c-1"><span class="t">First</span><span class="d">Sample description</span></li>'
  return SRC.replace(card, card + card)
}

test('strict rows: a page that already repeats an id can still be written', () => {
  const src = withDuplicateCard()
  const data = read(src)
  data.lists[0].title = 'Renamed'
  const out = read(writeDocument(cheerio.load, src, data, { strictRows: true }).html)
  assert.equal(out.lists[0].title, 'Renamed')
  assert.deepEqual(out.lists[0].cards.map((c) => c.id), ['c-1', 'c-1'])
})

test('strict rows off: every id problem a strict write refuses is written through', () => {
  const wrong = [
    () => {
      const data = read(SRC)
      data.lists.push({ id: 'l-new', title: 'Later', cards: [{ title: 'No id card' }] })
      return data
    },
    () => {
      const data = read(SRC)
      delete data.lists[0].cards[0].id
      data.lists[1].cards.push({ id: 'c-1', title: 'Copy' })
      return data
    },
    () => {
      const data = read(SRC)
      delete data.lists[1].cards
      data.lists[0].cards.push({ id: 'c-2', title: 'Clash' })
      return data
    },
    () => {
      const data = read(SRC)
      data.lists[0].cards[0].id = ''
      return data
    },
  ]
  for (const data of wrong) assert.doesNotThrow(() => writeDocument(cheerio.load, SRC, data()))
})
