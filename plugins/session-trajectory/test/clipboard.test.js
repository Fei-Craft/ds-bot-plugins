import assert from 'node:assert/strict'
import { test } from 'node:test'

import { writeClipboard } from '../ui/lib/clipboard.js'

function fakeDocument(execCommand) {
  const children = []
  const area = {
    value: '',
    attributes: {},
    style: {},
    selected: 0,
    setAttribute(name, value) { this.attributes[name] = value },
    select() { this.selected += 1 },
    remove() { const at = children.indexOf(this); if (at !== -1) children.splice(at, 1) },
  }
  return {
    body: { appendChild: node => children.push(node) },
    createElement: () => area,
    execCommand,
    children,
    area,
  }
}

test('writeClipboard copies through a hidden textarea and removes it', async () => {
  const doc = fakeDocument(() => true)
  await writeClipboard('hello', doc)
  assert.equal(doc.area.value, 'hello')
  assert.equal(doc.area.selected, 1)
  assert.deepEqual(doc.children, [])
})

test('writeClipboard removes the textarea when the window refuses or throws', async () => {
  const refused = fakeDocument(() => false)
  await assert.rejects(writeClipboard('hello', refused), /refused/)
  assert.deepEqual(refused.children, [])

  const threw = fakeDocument(() => { throw new Error('execCommand is not allowed here') })
  await assert.rejects(writeClipboard('hello', threw), /not allowed here/)
  assert.deepEqual(threw.children, [])
})

test('writeClipboard reports a window with nowhere to put the textarea', async () => {
  await assert.rejects(writeClipboard('hello', undefined), /No clipboard/)
})
