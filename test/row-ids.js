import { checkRowIds } from '/src/engine/row-ids.js'
import { blankItem } from '/src/engine/blank.js'
import { apply, extract, errors } from '/src/engine/index.js'
import domAdapter from '/src/adapters/dom.js'

function mount(html) {
  const host = document.createElement('div')
  host.innerHTML = html
  return host
}

function thrown(fn) {
  try {
    fn()
  } catch (e) {
    return e
  }
  return null
}

const CARDS = { cards: ['ul > li.card', { id: '@data-id', title: '.t', desc: '.d' }] }
const STRICT = { strictRows: true, templateAttr: 'cms-template' }
const card = (id, title, desc) =>
  `<li class="card"${id == null ? '' : ` data-id="${id}"`}><span class="t">${title}</span><span class="d">${desc}</span></li>`

describe('checkRowIds (data before and after a write)', () => {
  it('accepts data with no row lists at all', () => {
    chai.expect(() => checkRowIds(null, null)).to.not.throw()
    chai.expect(() => checkRowIds('none', 'none')).to.not.throw()
    chai.expect(() => checkRowIds({ title: 'Old' }, { title: 'New', note: 'x' })).to.not.throw()
  })

  it('ignores a list whose rows carry no id field', () => {
    chai.expect(() => checkRowIds({ rows: [{ name: 'a' }] }, { rows: [{ name: 'a' }, { name: 'b' }] })).to.not.throw()
    chai.expect(() => checkRowIds({ rows: ['a'] }, { rows: ['a', 'b'] })).to.not.throw()
  })

  it('refuses a row the write adds without an id, naming the row', () => {
    const error = thrown(() => checkRowIds({ rows: [{ id: 'a' }] }, { rows: [{ id: 'a' }, { id: null }] }))
    should.exist(error)
    error.should.be.instanceof(errors.NewRowNeedsId)
    error.name.should.equal('NewRowNeedsId')
    error.path.should.deep.equal(['rows', 1])
    error.message.should.contain('"rows.1" has no id')
  })

  it('refuses a row whose id the write clears', () => {
    for (const cleared of [null, '  ']) {
      const error = thrown(() => checkRowIds({ rows: [{ id: 'a' }, { id: 'b' }] }, { rows: [{ id: cleared }, { id: 'b' }] }))
      should.exist(error)
      error.should.be.instanceof(errors.NewRowNeedsId)
      error.path.should.deep.equal(['rows', 0])
    }
  })

  it('refuses a repeated id, naming the first row that used it', () => {
    const error = thrown(() => checkRowIds({ rows: [{ id: 'a' }] }, { rows: [{ id: 'a' }, { id: 'a' }] }))
    should.exist(error)
    error.should.be.instanceof(errors.DuplicateRowId)
    error.name.should.equal('DuplicateRowId')
    error.id.should.equal('a')
    error.path.should.deep.equal(['rows', 1])
    error.message.should.contain('"rows.0" already uses')
  })

  it('accepts an id the page already repeated', () => {
    const both = { rows: [{ id: 'a' }, { id: 'a' }] }
    chai.expect(() => checkRowIds(both, { rows: [{ id: 'a' }, { id: 'a' }] })).to.not.throw()
  })

  it('accepts a row list the data did not have before', () => {
    chai.expect(() => checkRowIds({}, { other: [{ id: 'x' }] })).to.not.throw()
    chai.expect(() => checkRowIds([{ id: 'a' }], [{ id: 'a' }])).to.not.throw()
  })

  it('counts every list of one rule path together, and nested lists apart', () => {
    const before = { lists: [{ id: 'l-1', cards: [{ id: 'c-1' }] }] }
    const repeated = { lists: [{ id: 'l-1', cards: [{ id: 'c-1' }] }, { id: 'l-2', cards: [{ id: 'c-1' }] }] }
    const duplicate = thrown(() => checkRowIds(before, repeated))
    should.exist(duplicate)
    duplicate.should.be.instanceof(errors.DuplicateRowId)
    duplicate.path.should.deep.equal(['lists', 1, 'cards', 0])
    duplicate.message.should.contain('"lists.0.cards.0" already uses')

    const missing = { lists: [{ id: 'l-1', cards: [{ id: 'c-1' }, { id: null }] }] }
    const needsId = thrown(() => checkRowIds(before, missing))
    should.exist(needsId)
    needsId.should.be.instanceof(errors.NewRowNeedsId)
    needsId.path.should.deep.equal(['lists', 0, 'cards', 1])
  })

  it('row id errors carry their name, path and id', () => {
    const needs = new errors.NewRowNeedsId(['lists', 0, 'cards', 1])
    needs.name.should.equal('NewRowNeedsId')
    needs.path.should.deep.equal(['lists', 0, 'cards', 1])
    needs.message.should.contain('"lists.0.cards.1" has no id')

    const duplicate = new errors.DuplicateRowId(['cards', 1], 'c-1', 'cards.0')
    duplicate.name.should.equal('DuplicateRowId')
    duplicate.path.should.deep.equal(['cards', 1])
    duplicate.id.should.equal('c-1')
    duplicate.message.should.contain('uses the id "c-1"')
  })
})

describe('blankItem (a strict write\u2019s fresh row)', () => {
  it('blanks a nested shape and keeps the values it is given', () => {
    const shape = { id: '@data-id', title: 'h2', cards: ['ul > li', { id: '@data-id', title: '.t' }], tags: '.tag[]' }
    blankItem(shape, { id: 'c-new', title: 'Brand new' })
      .should.deep.equal({ id: 'c-new', title: 'Brand new', cards: [], tags: [] })
    blankItem({ rows: ['li', { a: '.a', b: '.b' }] }, { rows: [{ a: 'x' }] })
      .should.deep.equal({ rows: [{ a: 'x', b: null }] })
  })
})

describe('engine.apply with strictRows (DOM adapter)', () => {
  it('starts a fresh row blank', () => {
    const root = mount(`<ul>${card('c-1', 'Old', 'Old note')}</ul>`)
    apply(domAdapter, root, CARDS, { cards: [{ id: 'c-1', title: 'Old', desc: 'Old note' }, { id: 'c-2', title: 'New' }] }, STRICT)
    extract(domAdapter, root, CARDS).cards.should.deep.equal([
      { id: 'c-1', title: 'Old', desc: 'Old note' },
      { id: 'c-2', title: 'New', desc: '' },
    ])
  })

  it('starts a row given a new id blank, even on the old row it matched', () => {
    const root = mount(`<ul>${card('c-1', 'Old', 'Old note')}</ul>`)
    apply(domAdapter, root, CARDS, { cards: [{ id: 'c-9', title: 'Brand new' }] }, STRICT)
    extract(domAdapter, root, CARDS).cards.should.deep.equal([{ id: 'c-9', title: 'Brand new', desc: '' }])
  })

  it('keeps the text of a row that keeps its id', () => {
    const root = mount(`<ul>${card('c-1', 'Old', 'Old note')}</ul>`)
    apply(domAdapter, root, CARDS, { cards: [{ id: 'c-1', title: 'Edited' }] }, STRICT)
    extract(domAdapter, root, CARDS).cards.should.deep.equal([{ id: 'c-1', title: 'Edited', desc: 'Old note' }])
  })

  it('keeps the id and the text of a row that leaves its id out', () => {
    const root = mount(`<ul>${card('c-1', 'Old', 'Old note')}</ul>`)
    apply(domAdapter, root, CARDS, { cards: [{ title: 'Edited' }] }, STRICT)
    extract(domAdapter, root, CARDS).cards.should.deep.equal([{ id: 'c-1', title: 'Edited', desc: 'Old note' }])
  })

  it('keeps the text of an old row that had no id when it is given one', () => {
    for (const html of [card(null, 'Old', 'Old note'), card('', 'Old', 'Old note')]) {
      const root = mount(`<ul>${html}</ul>`)
      apply(domAdapter, root, CARDS, { cards: [{ id: 'c-1', title: 'Old', desc: 'Old note' }] }, STRICT)
      extract(domAdapter, root, CARDS).cards.should.deep.equal([{ id: 'c-1', title: 'Old', desc: 'Old note' }])
    }
  })

  it('writes a scalar list as before', () => {
    const root = mount('<ul><li class="tag">a</li></ul>')
    const rules = { tags: ['.tag', '.'] }
    apply(domAdapter, root, rules, { tags: ['a', 'b'] }, STRICT)
    extract(domAdapter, root, rules).tags.should.deep.equal(['a', 'b'])
  })
})
