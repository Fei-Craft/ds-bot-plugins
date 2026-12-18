// Minimal cross-platform launcher for the Bitwarden CLI programs (bw / rbw).
// The host's own CLI discovery module is private, so this plugin carries only what
// it needs: PATH lookup and npm/pnpm .cmd shim unwrapping without a shell.
import { accessSync, constants, existsSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, win32 } from 'node:path'

const ALLOWED_EXT = ['.cmd', '.exe', '.bat', '.com']
const SCRIPT_EXT_RE = /\.(?:js|mjs|cjs)$/iu

function isFile(path) {
  try { return statSync(path).isFile() } catch { return false }
}

function isExecutableFile(path) {
  try {
    if (!statSync(path).isFile()) return false
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

function cleanPathEntry(raw) {
  const trimmed = raw.trim()
  return trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"') ? trimmed.slice(1, -1) : trimmed
}

function envValue(env, name) {
  let found
  for (const key of Object.keys(env)) {
    if (key.toUpperCase() === name.toUpperCase()) found = env[key]
  }
  return found
}

export function findExecutable(name, {
  platform = process.platform,
  env = process.env,
  isFile: fileExists = isFile,
  isExecutable: executable = isExecutableFile,
} = {}) {
  const windows = platform === 'win32'
  // A POSIX candidate must carry the execute bit, so a same-named data file in an
  // earlier PATH entry cannot shadow the real CLI.
  const probe = windows ? fileExists : executable
  const hasExtension = ALLOWED_EXT.includes(win32.extname(name).toLowerCase())
  if (name.includes('/') || name.includes('\\')) {
    if (windows && !hasExtension) return undefined
    const path = name.startsWith('~') ? join(homedir(), name.slice(1)) : name
    return probe(path) ? path : undefined
  }
  const pathKey = Object.keys(env).filter(key => key.toUpperCase() === 'PATH').at(-1) ?? 'PATH'
  const dirs = (env[pathKey] ?? '').split(windows ? ';' : ':').map(cleanPathEntry).filter(Boolean)
  if (!windows) {
    for (const extra of [join(homedir(), 'bin'), '/usr/local/bin', '/opt/homebrew/bin']) {
      if (existsSync(extra) && !dirs.includes(extra)) dirs.push(extra)
    }
  }
  const pathExtValue = envValue(env, 'PATHEXT')
  const pathExt = pathExtValue === undefined ? ALLOWED_EXT : pathExtValue.split(';').map(ext => ext.toLowerCase()).filter(ext => ALLOWED_EXT.includes(ext))
  const extensions = windows && !hasExtension ? pathExt : ['']
  const pathJoin = windows ? win32.join : join
  for (const dir of dirs) {
    for (const ext of extensions) {
      const path = pathJoin(dir, `${name}${ext}`)
      if (probe(path)) return path
    }
  }
  return undefined
}

// npm's shims name their runner in _prog: "%dp0%\node.exe" when one lies beside them, else "node".
const SHIM_PROGRAM = /SET "_prog=(?:%dp0%\\)?([^"\\]+?)(?:\.exe)?"/iu
const CMD_SAFE = /^[\w\-.:/\\=@+,~ ]*$/u

// What a Windows shim starts: the quoted paths on its last line that passes the
// arguments on (%*), with the shim's folder (npm "%dp0%", pnpm "%~dp0") filled in.
function shimLaunch(shim, dir, { exists, find, env }) {
  const line = shim.split(/\r?\n/u).filter(text => text.includes('%*')).at(-1) ?? ''
  const paths = [...line.matchAll(/"([^"]+)"/gu)].map(match => match[1])
  if (paths.length === 0) return undefined
  const stripShimDir = path => path.replace(/^%~?dp0%?\\?/iu, '')
  const script = stripShimDir(paths.at(-1))
  if (/%[^%\\/]+%/u.test(script)) return undefined
  const target = win32.resolve(dir, script)
  if (paths.length === 1 && /\.exe$/iu.test(target)) return exists(target) ? { file: target } : undefined
  // Only a real Node script behind the shim is unwrapped; a custom .cmd whose quoted
  // arguments happen to end in a path must fall back to cmd.exe unchanged.
  if (!SCRIPT_EXT_RE.test(target) || !exists(target)) return undefined
  const named = paths.length > 1 && paths[0] !== '%_prog%' ? win32.resolve(dir, stripShimDir(paths[0])) : undefined
  const program = SHIM_PROGRAM.exec(shim)?.[1] ?? 'node'
  const runner = named !== undefined && exists(named) ? named : exists(win32.join(dir, `${program}.exe`)) ? win32.join(dir, `${program}.exe`) : find(program, { env })
  return runner !== undefined && /\.exe$/iu.test(runner) ? { file: runner, script: target } : undefined
}

// The program and arguments that start `executable`. Node starts no `.cmd` or
// `.bat` without a shell (spawn EINVAL), and a shell would mangle an argument with
// quotes or line breaks. The shims that npm and pnpm install for a CLI only start
// a script with Node or a program beside them, so that runs directly.
export function launchOf(executable, args, { platform = process.platform, readFile = readFileSync, exists = existsSync, find = findExecutable, env = process.env } = {}) {
  if (platform !== 'win32' || !/\.(?:cmd|bat)$/iu.test(executable)) return { file: executable, args }
  let shim = ''
  try { shim = readFile(executable, 'utf8') } catch { /* started through cmd.exe below */ }
  const shimmed = shimLaunch(shim, win32.dirname(executable), { exists, find, env })
  if (shimmed !== undefined) return { file: shimmed.file, args: shimmed.script === undefined ? args : [shimmed.script, ...args] }
  if (!exists(executable)) {
    throw Object.assign(new Error(`${win32.basename(executable)} was not found.`), { code: 'BITWARDEN_CLI_NOT_FOUND' })
  }
  if (![executable, ...args].every(arg => CMD_SAFE.test(arg))) {
    throw new Error(`${win32.basename(executable)} is a batch file that this plugin cannot start with these arguments. Point bwBin at its .exe or Node script instead.`)
  }
  const line = [executable, ...args].map(arg => (arg === '' || arg.includes(' ') ? `"${arg}"` : arg)).join(' ')
  return { file: envValue(env, 'ComSpec') || 'cmd.exe', args: ['/d', '/s', '/c', `"${line}"`], options: { windowsVerbatimArguments: true } }
}
