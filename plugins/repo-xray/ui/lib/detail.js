// View models for the per-file, per-person, search and tech-stack answers.
// Pure: an answer in, plain data out.

import { dateLabel, isNum } from './format.js'

export const STATUS_LABELS = Object.freeze({
  A: 'added',
  M: 'modified',
  D: 'deleted',
  R: 'renamed',
  C: 'copied',
  T: 'retyped',
})

// The host names the tech-stack categories in its own language; the panel labels them in English.
export const TECH_CATEGORIES = Object.freeze({
  '语言与运行时': 'Languages & runtimes',
  '前端': 'Frontend',
  '桌面端': 'Desktop',
  '移动端': 'Mobile',
  '后端': 'Backend',
  'AI': 'AI',
  '数据': 'Data',
  '接口定义': 'API definitions',
  '工具库': 'Libraries',
  '构建工具': 'Build tools',
  'Monorepo': 'Monorepo',
  '测试': 'Testing',
  '代码质量': 'Code quality',
  '可观测性': 'Observability',
  'CI/CD': 'CI/CD',
  '构建与部署': 'Build & deploy',
  '工程实践': 'Engineering practice',
})

// The host's name for the repository root in a contributor's directory list.
const ROOT_DIRS = new Set(['(root)', '（根目录）'])

const num = value => (isNum(value) ? value : 0)
const list = value => (Array.isArray(value) ? value : [])
const text = value => (typeof value === 'string' ? value : '')
// Rows the host sends as [key, count] pairs; a row without a key is dropped.
const pairRows = (rows, shape) => list(rows).filter(Array.isArray).map(shape).filter(row => row !== null)

const monthRows = months => pairRows(months, ([m, n]) => (text(m) === '' ? null : { m: text(m), n: num(n) }))

export function fileModel(detail) {
  if (detail === null || typeof detail !== 'object' || text(detail.path) === '') return null
  const total = num(detail.total)
  const coupling = detail.coupling ?? {}
  const partner = row => ({
    path: text(row?.path),
    shared: num(row?.shared),
    degree: num(row?.degree),
    exists: row?.exists !== false,
    kind: text(row?.kind),
  })
  return {
    path: detail.path,
    exists: detail.exists !== false,
    total,
    fixes: num(detail.fixes),
    fixShare: total > 0 ? num(detail.fixes) / total : 0,
    firstAdd: dateLabel(detail.firstAdd),
    owners: list(detail.owners)
      .map(owner => ({ name: text(owner?.name), commits: num(owner?.commits), share: num(owner?.share) }))
      .filter(owner => owner.name !== ''),
    ownerCount: num(detail.ownerCount),
    months: monthRows(detail.months),
    commits: list(detail.commits).map(commit => ({
      sha: text(commit?.sha),
      subject: text(commit?.subj),
      date: dateLabel(commit?.date),
      author: text(commit?.author),
      bot: commit?.bot === true,
      fix: commit?.fix === true,
      fire: commit?.fire === true,
      status: STATUS_LABELS[text(commit?.status)] ?? '',
    })),
    coupling: {
      revs: num(coupling.revs),
      strong: list(coupling.strong).map(partner).filter(row => row.path !== ''),
      weak: list(coupling.weak).map(partner).filter(row => row.path !== ''),
    },
  }
}

export function personModel(detail) {
  if (detail === null || typeof detail !== 'object' || text(detail.name) === '') return null
  return {
    name: detail.name,
    bot: detail.bot === true,
    aliases: list(detail.aliases).map(text).filter(Boolean),
    emails: list(detail.emails).map(text).filter(Boolean),
    commits: num(detail.commits),
    merges: num(detail.merges),
    fixes: num(detail.fixes),
    first: dateLabel(detail.first),
    last: dateLabel(detail.last),
    months: monthRows(detail.months),
    files: list(detail.files)
      .map(file => ({ path: text(file?.path), count: num(file?.count), exists: file?.exists !== false }))
      .filter(file => file.path !== ''),
    dirs: pairRows(detail.dirs, ([name, n]) => {
      const label = ROOT_DIRS.has(text(name)) ? 'Repository root' : text(name)
      return label === '' ? null : { name: label, n: num(n) }
    }),
    recent: list(detail.recent).map(commit => ({
      sha: text(commit?.sha),
      subject: text(commit?.subj),
      date: dateLabel(commit?.date),
      fix: commit?.fix === true,
      fire: commit?.fire === true,
    })),
  }
}

export function searchModel(answer) {
  return {
    files: list(answer?.files)
      .map(file => ({ path: text(file?.path), count: num(file?.count), exists: file?.exists !== false }))
      .filter(file => file.path !== ''),
    people: list(answer?.people)
      .map(person => ({ name: text(person?.name), commits: num(person?.commits), bot: person?.bot === true }))
      .filter(person => person.name !== ''),
  }
}

export function techModel(answer) {
  if (answer === null || typeof answer !== 'object') return null
  const named = (rows, shape) => list(rows).map(shape).filter(row => row.name !== '')
  const languages = named(answer.languages, row => ({ name: text(row?.name), files: num(row?.files), share: num(row?.share) }))
  const docs = named(answer.docs, row => ({ name: text(row?.name), files: num(row?.files) }))
  const packageManagers = named(answer.packageManagers, row => ({ name: text(row?.name), n: num(row?.n) }))
  const groups = list(answer.groups)
    .map(group => ({
      category: TECH_CATEGORIES[text(group?.category)] ?? text(group?.category),
      items: named(group?.items, item => ({
        name: text(item?.name),
        count: num(item?.count),
        evidence: list(item?.evidence).map(text).filter(Boolean),
      })),
    }))
    .filter(group => group.items.length > 0)
  return {
    languages,
    docs,
    groups,
    packageManagers,
    manifests: named(answer.manifests, row => ({ name: text(row?.name), n: num(row?.n) })),
    packages: num(answer.packages),
    otherDeps: named(answer.otherDeps, row => ({ name: text(row?.name), n: num(row?.n) })),
    files: num(answer.files),
    empty: languages.length === 0 && docs.length === 0 && groups.length === 0 && packageManagers.length === 0,
  }
}
