import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const WORKFLOW = readFileSync(join(ROOT, '.github', 'workflows', 'upstream-watch.yml'), 'utf8')

function jobBlock(name) {
  const lines = WORKFLOW.split(/\r?\n/)
  const start = lines.findIndex(line => new RegExp(`^  ${name}:\\s*$`).test(line))
  assert.notEqual(start, -1, `missing job ${name}`)
  let end = lines.length
  for (let i = start + 1; i < lines.length; i++) {
    if (/^ {2}[A-Za-z0-9_-]+:\s*$/.test(lines[i]) || /^\S/.test(lines[i])) {
      end = i
      break
    }
  }
  return lines.slice(start, end).join('\n')
}

test('upstream-watch: report runs on check failure and tolerates a missing log artifact', () => {
  const report = jobBlock('report')
  assert.match(report, /if:\s*failure\(\)\s*&&\s*needs\.check\.result\s*==\s*'failure'/)
  assert.match(report, /actions\/download-artifact@v4\n\s+continue-on-error:\s*true/)
})

test('upstream-watch: check uploads its log on failure, bounds runtime, and drops credentials', () => {
  const check = jobBlock('check')
  assert.match(check, /timeout-minutes:\s*10/)
  assert.match(check, /if-no-files-found:\s*warn/)
  assert.doesNotMatch(check, /if-no-files-found:\s*error/)
  assert.match(check, /persist-credentials:\s*false/)
})

test('upstream-watch: report checks regular file, truncates check.log, escapes backtick fences, and uses --body-file', () => {
  const report = jobBlock('report')
  assert.match(report, /\[\s*-f\s+"\$log_file"\s*\]\s*&&\s*\[\s*-s\s+"\$log_file"\s*\]/)
  assert.match(report, /tail\s+-c\s+"\$max_bytes"/)
  assert.match(report, /gsub\(\/```\/,/)
  assert.match(report, /gh issue comment "\$number" --body-file "\$body_file"/)
  assert.match(report, /gh issue create --title "\$title" --body-file "\$body_file"/)
  assert.doesNotMatch(report, /--body\s+"\$body"/)
})
