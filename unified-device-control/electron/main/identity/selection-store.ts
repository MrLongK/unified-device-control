import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

/**
 * 用户型号选择持久化（JSON 小文件，存于 userData；不记录原始 HID 报文）。
 * 通过构造注入路径，便于测试使用临时目录。
 */
export class IdentitySelectionStore {
  private cache: Record<string, string>

  constructor(private readonly filePath: string) {
    this.cache = this.read()
  }

  private read(): Record<string, string> {
    try {
      const raw = readFileSync(this.filePath, 'utf8')
      const parsed: unknown = JSON.parse(raw)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
      const result: Record<string, string> = {}
      for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof value === 'string') result[key] = value
      }
      return result
    } catch {
      return {}
    }
  }

  all(): Record<string, string> {
    return { ...this.cache }
  }

  select(deviceKey: string, modelId: string): void {
    this.cache = { ...this.cache, [deviceKey]: modelId }
    this.persist()
  }

  clear(deviceKey?: string): void {
    if (!deviceKey) this.cache = {}
    else {
      const next = { ...this.cache }
      delete next[deviceKey]
      this.cache = next
    }
    this.persist()
  }

  private persist(): void {
    mkdirSync(dirname(this.filePath), { recursive: true })
    writeFileSync(this.filePath, JSON.stringify(this.cache, null, 2), 'utf8')
  }
}
