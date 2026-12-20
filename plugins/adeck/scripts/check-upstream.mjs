#!/usr/bin/env node
// CI contract check: resolve the latest upstream Artideck release, fetch it
// into a cache directory, verify the DSH bundle contract and print the result.
import { resolve } from 'node:path'
import { createUpstream, latestVersion } from '../lib/upstream.js'

function argValue(flag) {
  const args = process.argv.slice(2)
  const index = args.indexOf(flag)
  if (index !== -1 && index + 1 < args.length) return args[index + 1]
  const inline = args.find(arg => arg.startsWith(`${flag}=`))
  return inline === undefined ? undefined : inline.slice(flag.length + 1)
}

async function main() {
  const cacheArg = argValue('--cache')
  if (!cacheArg) {
    console.error('usage: node check-upstream.mjs --cache <dir>')
    process.exit(2)
  }
  const cacheDir = resolve(process.cwd(), cacheArg)
  const upstream = createUpstream({ cacheDir })

  let version
  try {
    version = await latestVersion(upstream.run)
  } catch (error) {
    console.error(`check-upstream: failed to resolve the latest Artideck tag: ${error.message}`)
    process.exit(1)
  }

  console.log(`check-upstream: latest upstream is v${version}; fetching into ${cacheDir}`)
  const ensured = await upstream.ensureVersion(version)
  if (!ensured.ok) {
    console.error(`check-upstream: v${version} failed: ${ensured.reason}`)
    process.exit(1)
  }
  console.log(`ok v${version} (${ensured.skills} skills)`)
  process.exit(0)
}

main().catch(error => {
  console.error(`check-upstream: ${error?.stack ?? error}`)
  process.exit(1)
})
