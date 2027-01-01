/**
 * Lightweight architectural ratchet checks.
 *
 * Keeps critical pre-1.0 invariants from regressing without needing a heavy
 * linter toolchain. Exit code 0 = pass, 1 = violation found.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const MAX_AS_UNKNOWN_AS = 15

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (['node_modules', '.git', 'dist', 'out', 'release', 'build'].includes(entry.name)) continue
      walk(full, out)
    } else if (/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(entry.name)) {
      out.push(full)
    }
  }
  return out
}

const files = [
  ...walk(path.join(root, 'src')),
  ...walk(path.join(root, 'tools')),
  ...walk(path.join(root, 'worker'))
]
const rel = (p) => path.relative(root, p).replace(/\\/g, '/')

if (files.length === 0) {
  console.error('RATCHET FAIL: no source files found under', root)
  process.exit(1)
}

const failures = []
let asUnknownCount = 0

for (const file of files) {
  const r = rel(file)
  if (r === 'tools/ratchet.mjs') continue
  const text = fs.readFileSync(file, 'utf8')
  const lines = text.split(/\r?\n/)

  lines.forEach((line, idx) => {
    const ln = idx + 1
    if (/^\s*(\/\/|\*|\/\*)/.test(line)) return
    if (/\bas\s+any\b/.test(line)) failures.push(`${r}:${ln}: forbidden "as any"`)
    if (/@ts-(ignore|expect-error|nocheck)/.test(line)) {
      failures.push(`${r}:${ln}: forbidden @ts suppression`)
    }
    if (/\bas\s+unknown\s+as\b/.test(line)) asUnknownCount += 1
    if (/\bshell\.openPath\s*\(/.test(line) && r !== 'src/main/ipc.ts') {
      failures.push(`${r}:${ln}: shell.openPath outside src/main/ipc.ts allowlisted handler`)
    }
    if (line.includes('ELECTRON_RENDERER_URL') && !line.includes('app.isPackaged')) {
      failures.push(`${r}:${ln}: ELECTRON_RENDERER_URL must be gated on !app.isPackaged`)
    }
  })

  if (r === 'src/core/logging/logger.ts' && /child\([^)]*\)[^{]*\{[\s\S]{0,200}level:\s*'debug'/.test(text)) {
    failures.push(`${r}: FileLogger.child must inherit level instead of hardcoding 'debug'`)
  }

  if (
    r === 'src/core/db/backups.ts' ||
    r === 'src/engine/sidecar/install.ts' ||
    r === 'src/engine/sidecar/rollback.ts'
  ) {
    if (/(?:rmSync|rm)\s*\([^)]+\)[\s\S]{0,80}(?:renameSync|rename)\s*\(/.test(text)) {
      failures.push(`${r}: destructive rm before rename; use atomicReplaceFile/atomicReplaceFileSync`)
    }
  }

  const impRe = /(?:import|export)\s+(?:type\s+)?(?:[^\n;]*?\s+from\s+)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)|require\(\s*["']([^"']+)["']\s*\)/g
  for (const m of text.matchAll(impRe)) {
    const spec = m[1] || m[2] || m[3]
    if (!spec) continue
    if (r.startsWith('src/core/') && (spec === 'electron' || spec.startsWith('@engine/') || spec.startsWith('@renderer/') || spec.includes('/main/'))) {
      failures.push(`${r}: cross-layer import -> ${spec}`)
    }
    if (r.startsWith('src/engine/') && (spec === 'electron' || spec.startsWith('@renderer/') || spec.includes('/main/'))) {
      failures.push(`${r}: cross-layer import -> ${spec}`)
    }
    if (r.startsWith('src/shared/') && (spec === 'electron' || spec.startsWith('node:') || spec.startsWith('@core/') || spec.startsWith('@engine/') || spec.startsWith('@renderer/'))) {
      failures.push(`${r}: cross-layer import -> ${spec}`)
    }
    if (r.startsWith('src/renderer/') && (spec === 'electron' || spec.startsWith('node:') || spec.startsWith('@core/') || spec.startsWith('@engine/'))) {
      failures.push(`${r}: cross-layer import -> ${spec}`)
    }
  }
}

if (asUnknownCount > MAX_AS_UNKNOWN_AS) {
  failures.push(`"as unknown as" count ${asUnknownCount} exceeds baseline ${MAX_AS_UNKNOWN_AS}`)
}

if (failures.length > 0) {
  console.error('RATCHET FAIL:')
  for (const f of failures) console.error(`  - ${f}`)
  process.exit(1)
}

console.log(`RATCHET PASS  (${files.length} files, as-unknown-as: ${asUnknownCount}/${MAX_AS_UNKNOWN_AS})`)
