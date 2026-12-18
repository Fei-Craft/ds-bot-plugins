import assert from 'node:assert/strict'
import { test } from 'node:test'

import { TECH_CATEGORIES, fileModel, personModel, searchModel, techModel } from '../ui/lib/detail.js'

const file = {
  path: 'src/a.js',
  exists: true,
  total: 10,
  fixes: 3,
  firstAdd: '2024-01-01',
  owners: [{ name: 'Ada', commits: 7, share: 0.7 }, { name: '', commits: 1, share: 0.1 }],
  ownerCount: 2,
  months: [['2024-01', 4], ['2024-02', 6]],
  commits: [{ sha: 'aaa1111', subj: 'fix: thing', date: '2024-02-01', author: 'Ada', bot: false, fix: true, fire: false, status: 'M' }],
  coupling: {
    revs: 8,
    strong: [{ path: 'src/b.js', shared: 5, degree: 0.625, exists: true, kind: 'normal' }],
    weak: [{ path: 'old.js', shared: 3, degree: 0.375, exists: false, kind: 'process' }],
    maxChangeset: 30,
    minRevs: 5,
    minShared: 5,
    minDegree: 0.3,
  },
}

test('a file model carries the owners, the fix share, the months and the commits', () => {
  const model = fileModel(file)
  assert.equal(model.path, 'src/a.js')
  assert.equal(model.exists, true)
  assert.equal(model.total, 10)
  assert.equal(model.fixes, 3)
  assert.equal(model.fixShare, 0.3)
  assert.equal(model.firstAdd, '2024-01-01')
  assert.deepEqual(model.owners, [{ name: 'Ada', commits: 7, share: 0.7 }])
  assert.deepEqual(model.months, [{ m: '2024-01', n: 4 }, { m: '2024-02', n: 6 }])
  assert.deepEqual(model.commits[0], { sha: 'aaa1111', subject: 'fix: thing', date: '2024-02-01', author: 'Ada', bot: false, fix: true, fire: false, status: 'modified' })
  assert.deepEqual(model.coupling.strong, [{ path: 'src/b.js', shared: 5, degree: 0.625, exists: true, kind: 'normal' }])
  assert.deepEqual(model.coupling.weak, [{ path: 'old.js', shared: 3, degree: 0.375, exists: false, kind: 'process' }])
})

test('a file the host does not know is not a file model', () => {
  assert.equal(fileModel(null), null)
  assert.equal(fileModel({}), null)
  const empty = fileModel({ path: 'x', total: 0 })
  assert.equal(empty.fixShare, 0)
  assert.equal(empty.firstAdd, '')
  assert.deepEqual(empty.months, [])
})

test('a person model names the root folder and keeps the history', () => {
  const model = personModel({
    name: 'Ada',
    bot: false,
    aliases: ['ada'],
    emails: ['ada@example.com'],
    commits: 9,
    merges: 1,
    fixes: 3,
    first: '2024-01-01',
    last: '2024-02-01',
    months: [['2024-01', 4]],
    files: [{ path: 'src/a.js', count: 7, exists: true }, { path: '', count: 1, exists: true }],
    dirs: [['（根目录）', 2], ['src', 7]],
    recent: [{ sha: 'aaa1111', subj: 'fix: thing', date: '2024-02-01', fix: true, fire: false }],
  })
  assert.equal(model.name, 'Ada')
  assert.deepEqual(model.dirs, [{ name: 'Repository root', n: 2 }, { name: 'src', n: 7 }])
  assert.deepEqual(model.files, [{ path: 'src/a.js', count: 7, exists: true }])
  assert.deepEqual(model.months, [{ m: '2024-01', n: 4 }])
  assert.deepEqual(model.recent[0], { sha: 'aaa1111', subject: 'fix: thing', date: '2024-02-01', fix: true, fire: false })
  assert.equal(personModel(null), null)
  assert.equal(personModel({ name: '' }), null)
})

test('a person model names the root folder whichever label the host sends', () => {
  assert.deepEqual(personModel({ name: 'Ada', dirs: [['(root)', 2], ['src', 7]] }).dirs, [{ name: 'Repository root', n: 2 }, { name: 'src', n: 7 }])
  assert.deepEqual(personModel({ name: 'Ada', dirs: [['（根目录）', 2], ['src', 7]] }).dirs, [{ name: 'Repository root', n: 2 }, { name: 'src', n: 7 }])
})

test('search keeps the files and the people the host matched', () => {
  assert.deepEqual(searchModel({ files: [{ path: 'src/a.js', count: 7, exists: true }, { count: 1 }], people: [{ name: 'Ada', commits: 9, bot: false }, {}] }), {
    files: [{ path: 'src/a.js', count: 7, exists: true }],
    people: [{ name: 'Ada', commits: 9, bot: false }],
  })
  assert.deepEqual(searchModel(undefined), { files: [], people: [] })
})

test('the tech stack is grouped under English category names', () => {
  const model = techModel({
    languages: [{ name: 'JavaScript', files: 5, share: 0.8 }],
    docs: [{ name: 'Markdown', files: 2 }],
    groups: [
      { category: '前端', items: [{ name: 'React', category: '前端', evidence: ['package.json → react'], count: 1 }] },
      { category: '测试', items: [] },
      { category: 'New', items: [{ name: 'Thing', category: 'New', evidence: [], count: 1 }] },
    ],
    packageManagers: [{ name: 'npm', n: 1 }],
    manifests: [{ name: 'package.json', n: 1 }],
    packages: 1,
    otherDeps: [],
    files: 6,
  })
  assert.deepEqual(model.groups.map(group => group.category), ['Frontend', 'New'])
  assert.deepEqual(model.groups[0].items, [{ name: 'React', count: 1, evidence: ['package.json → react'] }])
  assert.equal(model.empty, false)
  assert.equal(TECH_CATEGORIES['语言与运行时'], 'Languages & runtimes')
  assert.equal(techModel({ languages: [], docs: [], groups: [], packageManagers: [] }).empty, true)
  assert.equal(techModel(null), null)
})
