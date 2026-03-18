import type { Storage } from "@plasmohq/storage"
import { useCallback } from "react"
import type { QAItem } from "~types"

/**
 * 确保数据变更实时、原子化写入 chrome.storage.local，不在初始化时做 clear/remove。
 * 用于打星、取消收藏、导入合并等写操作。
 */
export function useAutoSave(storage: Storage) {
  const saveItems = useCallback(
    async (items: QAItem[]) => {
      await storage.set("qa-items", items)
    },
    [storage]
  )
  return { saveItems }
}
