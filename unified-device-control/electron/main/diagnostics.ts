import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { enumerateHidInterfaces } from './hid/enumerate'
import { hidDiagnosticsSnapshotSchema } from '../shared/contracts'
import type { HidDiagnosticsSnapshot } from '../shared/contracts'

function resolveNodeHidVersion(): string {
  try {
    const require = createRequire(import.meta.url)
    const pkg = require('node-hid/package.json') as { version?: string }
    return pkg.version ?? 'unknown'
  } catch {
    try {
      const pkgPath = 'node-hid/package.json'
      const resolved = createRequire(import.meta.url).resolve(pkgPath)
      const pkg = JSON.parse(readFileSync(resolved, 'utf8')) as { version?: string }
      return pkg.version ?? 'unknown'
    } catch {
      return 'unknown'
    }
  }
}

/** 生成只读诊断快照，并在返回前用共享 Zod schema 校验，避免契约漂移。 */
export async function buildHidDiagnosticsSnapshot(): Promise<HidDiagnosticsSnapshot> {
  const { interfaces, warnings } = await enumerateHidInterfaces()
  const snapshot: HidDiagnosticsSnapshot = {
    capturedAt: new Date().toISOString(),
    readOnly: true,
    runtime: {
      electron: process.versions.electron ?? 'unknown',
      node: process.versions.node,
      platform: process.platform,
      arch: process.arch,
    },
    transport: {
      name: 'node-hid',
      version: resolveNodeHidVersion(),
    },
    interfaceCount: interfaces.length,
    interfaces,
    warnings,
  }
  return hidDiagnosticsSnapshotSchema.parse(snapshot)
}
