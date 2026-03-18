import type { QAItem } from "~types"

const QA_ITEMS_KEY = "qa-items"

export interface BackupPayload {
  version: number
  exportedAt: string
  qaItems: QAItem[]
  [key: string]: unknown
}

/**
 * 从 chrome.storage.local 读取全部数据，导出为 backup_YYYY-MM-DD.json
 */
export async function exportBackupToJson(): Promise<void> {
  const all = await chrome.storage.local.get(null)
  const qaItems = (all[QA_ITEMS_KEY] as QAItem[] | undefined) ?? []
  const payload: BackupPayload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    qaItems
  }
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json"
  })
  const date = new Date().toISOString().slice(0, 10)
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = `backup_${date}.json`
  a.click()
  URL.revokeObjectURL(url)
}

/**
 * 解析上传的 JSON 文件：支持 { qaItems: QAItem[] } 或 QAItem[] 直接数组
 */
export function parseBackupFile(jsonText: string): QAItem[] {
  const raw = JSON.parse(jsonText) as unknown
  if (Array.isArray(raw)) return raw as QAItem[]
  if (raw && typeof raw === "object" && "qaItems" in raw && Array.isArray((raw as BackupPayload).qaItems)) {
    return (raw as BackupPayload).qaItems
  }
  return []
}

/**
 * 合并：按 id 去重，文件中已有的 id 以文件为准，其余追加当前存储
 */
export function mergeQaItems(current: QAItem[], fromFile: QAItem[]): QAItem[] {
  const byId = new Map<string, QAItem>()
  current.forEach((i) => byId.set(i.id, i))
  fromFile.forEach((i) => byId.set(i.id, i))
  return Array.from(byId.values()).sort((a, b) => b.timestamp - a.timestamp)
}
