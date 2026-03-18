import { Storage } from "@plasmohq/storage"
import { useStorage } from "@plasmohq/storage/hook"
import { ExternalLink } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"

import { loadPlatformConfig } from "~core/detector"
import { MOCK_DATA } from "~data/mockData"
import { useAutoSave } from "~hooks/useAutoSave"
import type { QAItem } from "~types"
import {
  exportBackupToJson,
  mergeQaItems,
  parseBackupFile
} from "~utils/backupStorage"
import { exportToWord } from "~utils/exportWord"

import "./style.css"

const localStore = new Storage({ area: "local" })

// ─── 平台 Tab 配置（极简下划线样式，无边框/背景） ─────────────────────────────

const PLATFORM_CONFIG = [
  {
    id: "All",
    label: "All",
    activeClass: "border-indigo-500 text-indigo-600 font-semibold",
    inactiveClass: "border-transparent text-gray-400 hover:text-gray-600 hover:border-gray-300"
  },
  {
    id: "Gemini",
    label: "Gemini",
    activeClass: "border-violet-500 text-violet-700 font-semibold",
    inactiveClass: "border-transparent text-gray-400 hover:text-violet-500 hover:border-violet-300"
  },
  {
    id: "豆包",
    label: "豆包",
    activeClass: "border-sky-500 text-sky-700 font-semibold",
    inactiveClass: "border-transparent text-gray-400 hover:text-sky-500 hover:border-sky-300"
  },
  {
    id: "ChatGPT",
    label: "ChatGPT",
    activeClass: "border-emerald-500 text-emerald-700 font-semibold",
    inactiveClass:
      "border-transparent text-gray-400 hover:text-emerald-500 hover:border-emerald-300"
  },
  {
    id: "Claude",
    label: "Claude",
    activeClass: "border-amber-500 text-amber-700 font-semibold",
    inactiveClass: "border-transparent text-gray-400 hover:text-amber-500 hover:border-amber-300"
  },
  {
    id: "DeepSeek",
    label: "DeepSeek",
    activeClass: "border-blue-900 text-blue-900 font-semibold",
    inactiveClass: "border-transparent text-gray-400 hover:text-blue-900 hover:border-blue-200"
  }
] as const

// 卡片内 Badge 样式
const PLATFORM_BADGE: Record<string, string> = {
  Gemini: "bg-violet-100 text-violet-700",
  豆包: "bg-sky-100 text-sky-700",
  ChatGPT: "bg-emerald-100 text-emerald-700",
  Claude: "bg-amber-100 text-amber-700",
  DeepSeek: "bg-blue-100 text-blue-900"
}

// ─── 工具函数 ─────────────────────────────────────────────────────────────────

function formatTime(ts: number): string {
  const diff = Date.now() - ts
  const minutes = Math.floor(diff / 60000)
  if (minutes < 60) return `${minutes} 分钟前`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} 小时前`
  const days = Math.floor(hours / 24)
  return `${days} 天前`
}

// ─── QACard ───────────────────────────────────────────────────────────────────

function QACard({
  item,
  selected,
  onToggle,
  onLocate
}: {
  item: QAItem
  selected: boolean
  onToggle: () => void
  onLocate: () => void
}) {
  const badgeClass = PLATFORM_BADGE[item.platform] ?? "bg-gray-100 text-gray-600"

  return (
    <div
      className={`flex gap-2.5 rounded-xl border p-3 transition-colors ${
        selected
          ? "border-indigo-300 bg-indigo-50"
          : "border-gray-100 bg-white hover:border-gray-200 hover:bg-gray-50"
      }`}>
      <input
        type="checkbox"
        checked={selected}
        onChange={onToggle}
        className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-indigo-600"
      />
      <div className="min-w-0 flex-1">
        {/* 元数据行：平台标签 · 时间 · 定位图标 · ⭐ */}
        <div className="mb-1.5 flex items-center gap-1.5">
          <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${badgeClass}`}>
            {item.platform}
          </span>
          <span className="text-xs text-gray-400">·</span>
          <span className="truncate text-xs text-gray-400">{formatTime(item.timestamp)}</span>

          {/* 定位跳转图标（悬停变亮，小巧不抢眼） */}
          <button
            onClick={(e) => { e.stopPropagation(); onLocate() }}
            title={chrome.i18n.getMessage("locate_tooltip")}
            className="ml-auto shrink-0 text-gray-300 transition-colors hover:text-indigo-500">
            <ExternalLink size={13} strokeWidth={1.8} />
          </button>

          {/* 星标 */}
          {item.isStarred && (
            <span className="shrink-0 text-sm leading-none text-amber-400" title={chrome.i18n.getMessage("starred_tooltip")}>
              ★
            </span>
          )}
        </div>

        {/* 聊天标题标签（可选） */}
        {item.chatTitle && (
          <p className="mb-0.5 truncate text-xs text-indigo-400">{item.chatTitle}</p>
        )}

        <p className="mb-1 truncate text-sm font-semibold text-gray-800">{item.question}</p>
        <p className="line-clamp-2 text-xs leading-relaxed text-gray-500">{item.answer}</p>
      </div>
    </div>
  )
}

// ─── SidePanel ────────────────────────────────────────────────────────────────

function SidePanel() {
  const [storedItems, setStoredItems] = useStorage<QAItem[]>({
    key: "qa-items",
    instance: localStore
  })
  const { saveItems } = useAutoSave(localStore)
  const [searchQuery, setSearchQuery] = useState("")
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const importInputRef = useRef<HTMLInputElement>(null)
  const [importOverwrite, setImportOverwrite] = useState(false)

  // 平台多选 Tab
  const [selectedPlatforms, setSelectedPlatforms] = useState<string[]>(["All"])

  // 排序
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest">("newest")
  const [sortOpen, setSortOpen] = useState(false)
  const sortRef = useRef<HTMLDivElement>(null)

  // 抽屉状态
  const [isDrawerHovered, setIsDrawerHovered] = useState(false)
  const [isDrawerPinned, setIsDrawerPinned] = useState(false)
  const [selectedChatTitle, setSelectedChatTitle] = useState<string>("All")
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const drawerRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  const isDrawerOpen = isDrawerHovered || isDrawerPinned

  useEffect(() => {
    loadPlatformConfig().catch(() => {})
  }, [])

  // 点外部关闭排序下拉
  useEffect(() => {
    function handler(e: MouseEvent) {
      if (sortRef.current && !sortRef.current.contains(e.target as Node)) setSortOpen(false)
    }
    document.addEventListener("mousedown", handler)
    return () => document.removeEventListener("mousedown", handler)
  }, [])

  // 点外部取消固定抽屉
  useEffect(() => {
    if (!isDrawerPinned) return
    function handler(e: MouseEvent) {
      const t = e.target as Node
      if (
        drawerRef.current &&
        !drawerRef.current.contains(t) &&
        triggerRef.current &&
        !triggerRef.current.contains(t)
      ) {
        setIsDrawerPinned(false)
      }
    }
    document.addEventListener("mousedown", handler)
    return () => document.removeEventListener("mousedown", handler)
  }, [isDrawerPinned])

  // ── Hover 防抖逻辑（允许鼠标在触发按钮和抽屉之间移动不闪烁） ──────────────
  function onEnterDrawerZone() {
    if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current)
    setIsDrawerHovered(true)
  }
  function onLeaveDrawerZone() {
    hoverTimerRef.current = setTimeout(() => setIsDrawerHovered(false), 180)
  }

  function togglePin() {
    setIsDrawerPinned((prev) => {
      if (prev) setIsDrawerHovered(false)
      return !prev
    })
  }

  // ── 平台 Tab 点击 ──────────────────────────────────────────────────────────
  function togglePlatform(platformId: string) {
    if (platformId === "All") {
      setSelectedPlatforms(["All"])
      return
    }
    setSelectedPlatforms((prev) => {
      const withoutAll = prev.filter((p) => p !== "All")
      const already = withoutAll.includes(platformId)
      const next = already
        ? withoutAll.filter((p) => p !== platformId)
        : [...withoutAll, platformId]
      return next.length === 0 ? ["All"] : next
    })
  }

  // ── 数据处理 ───────────────────────────────────────────────────────────────
  const baseItems: QAItem[] =
    storedItems && storedItems.length > 0 ? storedItems : MOCK_DATA

  // 从数据中提取唯一 chatTitle 列表
  const chatTitles = Array.from(
    new Set(baseItems.map((i) => i.chatTitle).filter(Boolean) as string[])
  )

  const sorted = [...baseItems].sort((a, b) =>
    sortOrder === "newest" ? b.timestamp - a.timestamp : a.timestamp - b.timestamp
  )

  const filtered = sorted.filter((item) => {
    if (!selectedPlatforms.includes("All") && !selectedPlatforms.includes(item.platform))
      return false
    if (selectedChatTitle !== "All" && item.chatTitle !== selectedChatTitle) return false
    if (!searchQuery) return true
    const q = searchQuery.toLowerCase()
    return (
      item.question.toLowerCase().includes(q) ||
      item.answer.toLowerCase().includes(q) ||
      item.platform.toLowerCase().includes(q)
    )
  })

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  // ── 全选逻辑（严格基于当前 filtered 可见列表） ───────────────────────────
  const visibleIds = filtered.map((i) => i.id)
  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id))
  const someVisibleSelected =
    !allVisibleSelected && visibleIds.some((id) => selectedIds.has(id))

  function toggleSelectAll() {
    if (allVisibleSelected) {
      // 取消全选：只清除可见项，保留其他项的选中状态
      setSelectedIds((prev) => {
        const next = new Set(prev)
        visibleIds.forEach((id) => next.delete(id))
        return next
      })
    } else {
      // 全选当前可见项
      setSelectedIds((prev) => {
        const next = new Set(prev)
        visibleIds.forEach((id) => next.add(id))
        return next
      })
    }
  }

  // ── 取消收藏确认弹窗 ─────────────────────────────────────────────────────
  const [showUnstarConfirm, setShowUnstarConfirm] = useState(false)

  const handleExportJson = useCallback(() => {
    exportBackupToJson()
  }, [])

  const handleImportJson = useCallback(() => {
    importInputRef.current?.click()
  }, [])

  const handleImportFileChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0]
      e.target.value = ""
      if (!file) return
      try {
        const text = await file.text()
        const fromFile = parseBackupFile(text)
        if (importOverwrite) {
          await saveItems(fromFile)
        } else {
          const current = (await localStore.get<QAItem[]>("qa-items")) ?? []
          const merged = mergeQaItems(current, fromFile)
          await saveItems(merged)
        }
      } catch (err) {
        console.error("[AI Note] Import JSON failed", err)
        alert(chrome.i18n.getMessage("backup_import_failed"))
      }
    },
    [localStore, saveItems, importOverwrite]
  )

  async function handleUnstar() {
    const idsToRemove = new Set(
      filtered.filter((item) => selectedIds.has(item.id)).map((i) => i.id)
    )
    if (idsToRemove.size === 0) return
    const current = (await localStore.get<QAItem[]>("qa-items")) ?? []
    const next = current.filter((i) => !idsToRemove.has(i.id))
    await saveItems(next)
    setSelectedIds((prev) => {
      const nextSet = new Set(prev)
      idsToRemove.forEach((id) => nextSet.delete(id))
      return nextSet
    })
    setShowUnstarConfirm(false)
  }

  // ── 平台 URL 工具 ──────────────────────────────────────────────────────────
  function buildUrl(platform: string, chatId?: string): string | null {
    if (!chatId) return null
    if (platform === "Gemini") return `https://gemini.google.com/app/${chatId}`
    if (platform === "豆包") return `https://www.doubao.com/chat/${chatId}`
    if (platform === "ChatGPT") return `https://chatgpt.com/c/${chatId}`
    if (platform === "Claude") return `https://claude.ai/chat/${chatId}`
    if (platform === "DeepSeek") return `https://chat.deepseek.com/chat/${chatId}`
    return null
  }

  function isSamePlatformTab(tabUrl: string, platform: string): boolean {
    if (platform === "Gemini") return tabUrl.includes("gemini.google.com")
    if (platform === "豆包") return tabUrl.includes("doubao.com")
    if (platform === "ChatGPT") return tabUrl.includes("chatgpt.com") || tabUrl.includes("chat.openai.com")
    if (platform === "Claude") return tabUrl.includes("claude.ai")
    if (platform === "DeepSeek") return tabUrl.includes("deepseek.com")
    return false
  }

  function isAlreadyOnChat(tabUrl: string, platform: string, chatId: string): boolean {
    if (platform === "Gemini") return tabUrl.includes(`/app/${chatId}`)
    if (platform === "豆包") return tabUrl.includes(`/chat/${chatId}`)
    if (platform === "ChatGPT") return tabUrl.includes(`/c/${chatId}`) || tabUrl.includes(`/chat/${chatId}`)
    if (platform === "Claude") return tabUrl.includes(`/chat/${chatId}`)
    if (platform === "DeepSeek") return tabUrl.includes(`/chat/${chatId}`) || tabUrl.includes(`/${chatId}`)
    return false
  }

  function sleep(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms))
  }

  function resolveItemNavigation(item: QAItem): { platform: string; chatId?: string; scrollToId?: string } {
    if (item.chatId) {
      return { platform: item.platform, chatId: item.chatId, scrollToId: item.id }
    }

    // 兼容旧数据：优先用同平台 + 同 chatTitle 下、最近的一条且带 chatId 的记录来定位会话
    const fallback = baseItems
      .filter(
        (candidate) =>
          candidate.platform === item.platform &&
          candidate.chatTitle &&
          candidate.chatTitle === item.chatTitle &&
          candidate.chatId
      )
      .sort((a, b) => b.timestamp - a.timestamp)[0]

    return {
      platform: item.platform,
      chatId: fallback?.chatId,
      scrollToId: item.id
    }
  }

  async function sendScrollWithRetry(tabId: number, itemId?: string, retries = 10) {
    if (!itemId) return false

    for (let attempt = 0; attempt < retries; attempt++) {
      try {
        const response = await chrome.tabs.sendMessage(tabId, {
          type: "SCROLL_TO_QA_ITEM",
          id: itemId
        })
        if (response?.success) return true
      } catch {
        // 内容脚本尚未就绪，继续重试
      }
      await sleep(500)
    }

    return false
  }

  async function waitForTabComplete(tabId: number, timeoutMs = 15000) {
    return new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        chrome.tabs.onUpdated.removeListener(onUpdated)
        resolve()
      }, timeoutMs)

      const onUpdated = (tid: number, info: { status?: string }) => {
        if (tid === tabId && info.status === "complete") {
          clearTimeout(timer)
          chrome.tabs.onUpdated.removeListener(onUpdated)
          resolve()
        }
      }

      chrome.tabs.onUpdated.addListener(onUpdated)
    })
  }

  /**
   * 导航到目标对话并滚动到指定 QA。
   * - 同平台同对话 → 直接滚动
   * - 同平台不同对话 → 同 Tab 内导航后滚动
   * - 跨平台 → 新开 Tab
   */
  async function navigateToChat(platform: string, chatId?: string, scrollToId?: string) {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
    if (!tab?.id) return
    const currentUrl = tab.url ?? ""
    const targetUrl = buildUrl(platform, chatId)

    // 无 chatId 或无法构建 URL，尝试在当前 tab 直接滚动
    if (!targetUrl || !chatId) {
      const success = await sendScrollWithRetry(tab.id, scrollToId)
      if (!success && scrollToId) {
        alert(chrome.i18n.getMessage("alert_no_chat_info"))
      }
      return
    }

    // 已在目标对话 → 直接滚动
    if (isAlreadyOnChat(currentUrl, platform, chatId)) {
      await sendScrollWithRetry(tab.id, scrollToId)
      return
    }

    // 同平台不同对话 → 在同一 Tab 内导航
    if (isSamePlatformTab(currentUrl, platform)) {
      await chrome.tabs.update(tab.id, { url: targetUrl })
      if (scrollToId) {
        await waitForTabComplete(tab.id)
        await sendScrollWithRetry(tab.id, scrollToId)
      }
      return
    }

    // 跨平台 → 新开 Tab
    const newTab = await chrome.tabs.create({ url: targetUrl })
    if (!newTab.id || !scrollToId) return
    await waitForTabComplete(newTab.id)
    await sendScrollWithRetry(newTab.id, scrollToId)
  }

  async function handleLocate(item: QAItem) {
    const target = resolveItemNavigation(item)
    await navigateToChat(target.platform, target.chatId, target.scrollToId)
  }

  // ── 导出 Toast 状态 ────────────────────────────────────────────────────────
  const [exportToast, setExportToast] = useState<"visible" | "hiding" | null>(null)
  const exportToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  function showExportToast() {
    if (exportToastTimerRef.current) clearTimeout(exportToastTimerRef.current)
    setExportToast("visible")
    // 3 秒后开始淡出动画
    exportToastTimerRef.current = setTimeout(() => {
      setExportToast("hiding")
      // 再等 400ms 动画结束后移除 DOM
      exportToastTimerRef.current = setTimeout(() => setExportToast(null), 400)
    }, 3000)
  }

  // ── 导出（按 filtered 顺序，导出 selected 或全部可见） ─────────────────────
  async function handleExport() {
    // 严格按当前 filtered（已排序/过滤）顺序遍历，再检查是否在 selectedIds 内
    const targets =
      selectedIds.size === 0
        ? filtered
        : filtered.filter((item) => selectedIds.has(item.id))
    if (targets.length === 0) return
    try {
      await exportToWord(targets)
      showExportToast()
    } catch (e) {
      console.error("[AI Note] Word 导出失败", e)
      alert(chrome.i18n.getMessage("alert_export_failed"))
    }
  }

  const selectedCount = selectedIds.size

  return (
    <div className="flex h-screen w-full flex-col bg-gray-50 font-sans">

      {/* ── 隐藏的文件选择（Import JSON） ───────────────────────────────── */}
      <input
        ref={importInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={handleImportFileChange}
      />

      {/* ── Header ─────────────────────────────────────────────────────── */}
      <div className="shrink-0 border-b border-gray-200 bg-white px-3 pb-0 pt-2.5 shadow-sm">
        {/* 标题 + 备份操作 */}
        <div className="mb-2 flex items-center justify-between gap-2">
          <h1 className="text-sm font-bold tracking-tight text-gray-800">
            {chrome.i18n.getMessage("extName")}
          </h1>
          <div className="flex flex-wrap items-center gap-1 text-xs">
            <button
              type="button"
              onClick={handleExportJson}
              className="rounded px-2 py-1 text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-700">
              {chrome.i18n.getMessage("backup_export_json")}
            </button>
            <span className="text-gray-300">|</span>
            <label className="flex cursor-pointer items-center gap-1 rounded px-2 py-1 text-gray-500 hover:bg-gray-100">
              <input
                type="checkbox"
                checked={importOverwrite}
                onChange={(e) => setImportOverwrite(e.target.checked)}
                className="h-3 w-3 accent-indigo-600"
              />
              <span className="text-gray-600">{chrome.i18n.getMessage("backup_import_overwrite")}</span>
            </label>
            <button
              type="button"
              onClick={handleImportJson}
              className="rounded px-2 py-1 text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-700">
              {chrome.i18n.getMessage("backup_import_json")}
            </button>
          </div>
        </div>

        {/* 搜索框 */}
        <div className="relative mb-1">
          <svg
            className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400"
            fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
          <input
            type="text"
            placeholder={chrome.i18n.getMessage("search_placeholder")}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full rounded-lg border border-gray-200 bg-gray-50 py-1.5 pl-8 pr-3 text-xs outline-none transition focus:border-indigo-400 focus:bg-white focus:ring-2 focus:ring-indigo-100"
          />
        </div>

        {/* ── 平台 Tabs（极简下划线，无边框/背景，与下方按钮视觉分层） ── */}
        <div className="no-scrollbar flex overflow-x-auto border-b border-gray-100">
          {PLATFORM_CONFIG.map((p) => {
            const isActive =
              p.id === "All"
                ? selectedPlatforms.includes("All")
                : selectedPlatforms.includes(p.id)
            return (
              <button
                key={p.id}
                onClick={() => togglePlatform(p.id)}
                className={`-mb-px shrink-0 border-b-2 px-2.5 py-1.5 text-xs transition-all duration-200 ${
                  isActive ? p.activeClass : p.inactiveClass
                }`}>
                {p.label}
              </button>
            )
          })}
        </div>

        {/* ── 排序行 ── */}
        <div className="flex items-center gap-2 py-1.5">
          {searchQuery && (
            <span className="text-xs text-gray-400">{filtered.length} 条</span>
          )}

          {/* 排序下拉 */}
          <div className="relative ml-auto" ref={sortRef}>
            <button
              onClick={() => setSortOpen(!sortOpen)}
              className="flex items-center gap-1 rounded-full border border-gray-200 bg-gray-50 px-2.5 py-0.5 text-xs font-medium text-gray-500 transition-all hover:border-gray-300">
              <svg className="h-3 w-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2}
                  d="M3 4h13M3 8h9m-9 4h6m4 0l4-4m0 0l4 4m-4-4v12" />
              </svg>
              {sortOrder === "newest" ? chrome.i18n.getMessage("sort_newest") : chrome.i18n.getMessage("sort_oldest")}
              <svg
                className={`h-2.5 w-2.5 transition-transform ${sortOpen ? "rotate-180" : ""}`}
                fill="currentColor" viewBox="0 0 20 20">
                <path fillRule="evenodd"
                  d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z"
                  clipRule="evenodd" />
              </svg>
            </button>

            {sortOpen && (
              <div className="absolute right-0 top-7 z-50 min-w-[112px] overflow-hidden rounded-xl border border-gray-100 bg-white shadow-lg">
                {(["newest", "oldest"] as const).map((o) => (
                  <button
                    key={o}
                    onClick={() => { setSortOrder(o); setSortOpen(false) }}
                    className={`flex w-full items-center gap-2 px-3 py-2 text-xs transition-colors hover:bg-gray-50 ${
                      sortOrder === o ? "font-semibold text-indigo-600" : "text-gray-700"
                    }`}>
                    {o === "newest" ? chrome.i18n.getMessage("sort_newest_first") : chrome.i18n.getMessage("sort_oldest_first")}
                    {sortOrder === o && (
                      <svg className="ml-auto h-3 w-3 text-indigo-500" fill="currentColor" viewBox="0 0 20 20">
                        <path fillRule="evenodd"
                          d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                          clipRule="evenodd" />
                      </svg>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── Body：抽屉 + 列表（左右布局） ──────────────────────────────── */}
      <div className="relative flex flex-1 flex-row overflow-hidden">

        {/* ── 历史目录抽屉 ──────────────────────────────────────────────── */}
        {/*
          Hover 态：absolute 覆盖在列表上方，带阴影，不挤压右侧内容
          Pin 态：relative shrink-0，通过 flex 物理挤压右侧列表，左右分屏
        */}
        <div
          ref={drawerRef}
          onMouseEnter={onEnterDrawerZone}
          onMouseLeave={onLeaveDrawerZone}
          className={[
            "overflow-hidden border-r border-gray-200 bg-white",
            "transition-all duration-300 ease-in-out",
            isDrawerPinned
              ? "relative shrink-0"
              : "absolute bottom-0 left-0 top-0 z-20 shadow-lg",
            isDrawerOpen ? "w-40" : "w-0"
          ].join(" ")}>
          {/* 固定宽度内容层，防止宽度收缩时文字重排闪烁 */}
          <div className="flex h-full w-40 flex-col">
            {/* 抽屉顶栏 */}
            <div className="flex h-8 shrink-0 items-center justify-between border-b border-gray-100 px-3">
              <span className="text-xs font-semibold text-gray-500">{chrome.i18n.getMessage("history_title")}</span>
              {isDrawerPinned && (
                <button
                  onClick={() => setIsDrawerPinned(false)}
                  className="text-gray-400 transition-colors hover:text-gray-600"
                  title={chrome.i18n.getMessage("unpin_drawer")}>
                  <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                      d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              )}
            </div>

            {/* 目录列表 */}
            <div className="flex-1 overflow-y-auto py-1">
              {/* 全部聊天 */}
              <button
                onClick={() => setSelectedChatTitle("All")}
                className={`w-full px-3 py-2 text-left text-xs leading-snug transition-colors ${
                  selectedChatTitle === "All"
                    ? "bg-indigo-50 font-semibold text-indigo-700"
                    : "text-gray-600 hover:bg-gray-50"
                }`}>
                {chrome.i18n.getMessage("all_chats")}
              </button>

              {chatTitles.length === 0 ? (
                <p className="px-3 py-2 text-xs text-gray-400">{chrome.i18n.getMessage("no_group")}</p>
              ) : (
                chatTitles.map((title) => {
                  const sample = baseItems
                    .filter((i) => i.chatTitle === title)
                    .sort((a, b) => {
                      const chatScore = Number(Boolean(b.chatId)) - Number(Boolean(a.chatId))
                      if (chatScore !== 0) return chatScore
                      return b.timestamp - a.timestamp
                    })[0]
                  return (
                    <button
                      key={title}
                      onClick={() => {
                        setSelectedChatTitle(title)
                        if (sample) {
                          const target = resolveItemNavigation(sample)
                          navigateToChat(target.platform, target.chatId)
                        }
                      }}
                      className={`w-full px-3 py-2 text-left text-xs leading-snug transition-colors ${
                        selectedChatTitle === title
                          ? "bg-indigo-50 font-semibold text-indigo-700"
                          : "text-gray-600 hover:bg-gray-50"
                      }`}>
                      {title}
                    </button>
                  )
                })
              )}
            </div>
          </div>
        </div>

        {/* ── 列表区 ─────────────────────────────────────────────────────── */}
        <div className="flex flex-1 flex-col overflow-hidden">
          {/* 工具栏：目录触发按钮 + 当前分组提示 */}
          <div className="flex h-8 shrink-0 items-center gap-2 border-b border-gray-100 bg-white px-2">
            <button
              ref={triggerRef}
              onClick={togglePin}
              onMouseEnter={onEnterDrawerZone}
              onMouseLeave={onLeaveDrawerZone}
              title={isDrawerPinned ? chrome.i18n.getMessage("unpin_drawer_title") : chrome.i18n.getMessage("view_history_title")}
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition-all duration-200 ${
                isDrawerPinned
                  ? "bg-indigo-100 text-indigo-600"
                  : "text-gray-400 hover:bg-indigo-50 hover:text-indigo-500"
              }`}>
              {/* 汉堡菜单图标 */}
              <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                  d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>

            {/* 选中分组时显示标题，否则不占空间 */}
            {selectedChatTitle !== "All" && (
              <span className="truncate text-xs text-indigo-500">{selectedChatTitle}</span>
            )}

            {/* 结果数量 */}
            <span className="ml-auto shrink-0 text-xs text-gray-400">
              {filtered.length} {chrome.i18n.getMessage("count_items")}
            </span>
          </div>

          {/* 问答卡片列表 */}
              <div className="flex-1 overflow-y-auto px-2.5 py-2">
            {filtered.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-gray-400">
                <svg className="mb-2 h-10 w-10" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
                    d="M9.172 16.172a4 4 0 015.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <p className="text-sm">{chrome.i18n.getMessage("no_matches")}</p>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {filtered.map((item) => (
                  <QACard
                    key={item.id}
                    item={item}
                    selected={selectedIds.has(item.id)}
                    onToggle={() => toggleSelect(item.id)}
                    onLocate={() => handleLocate(item)}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── Footer ────────────────────────────────────────────────────── */}
      <div className="relative shrink-0 border-t border-gray-200 bg-white px-3 pb-3 pt-2 shadow-sm">

        {/* 导出成功 Toast（淡入淡出，指向下方按钮） */}
        {exportToast && (
          <div
            className={`pointer-events-none absolute bottom-full left-1/2 mb-2 w-[calc(100%-24px)] -translate-x-1/2 ${
              exportToast === "hiding" ? "animate-fade-out" : "animate-fade-in"
            }`}>
            <div className="relative rounded-xl bg-gray-800 px-4 py-3 text-xs leading-relaxed text-white shadow-xl">
              <span className="font-medium">{chrome.i18n.getMessage("export_success")}</span>
              <span className="ml-1 text-gray-300">
                {chrome.i18n.getMessage("export_success_hint")}
              </span>
              {/* 小箭头指向下方 */}
              <div className="absolute -bottom-1.5 left-1/2 h-3 w-3 -translate-x-1/2 rotate-45 rounded-sm bg-gray-800" />
            </div>
          </div>
        )}

        {/* 取消收藏确认弹窗 */}
        {showUnstarConfirm && (
          <div className="mb-2 flex items-center justify-between rounded-xl border border-red-100 bg-red-50 px-3 py-2">
            <span className="text-xs text-red-600">{chrome.i18n.getMessage("confirm_remove_count", [String(selectedCount)])}</span>
            <div className="flex gap-2">
              <button
                onClick={handleUnstar}
                className="rounded-full border border-red-300 bg-white px-3 py-0.5 text-xs font-medium text-red-600 transition hover:bg-red-50">
                {chrome.i18n.getMessage("delete")}
              </button>
              <button
                onClick={() => setShowUnstarConfirm(false)}
                className="rounded-full border border-gray-200 bg-white px-3 py-0.5 text-xs font-medium text-gray-500 transition hover:bg-gray-50">
                {chrome.i18n.getMessage("cancel")}
              </button>
            </div>
          </div>
        )}

        {/* 全选行 */}
        <label className="mb-2 flex cursor-pointer items-center gap-2 select-none">
          <input
            type="checkbox"
            checked={allVisibleSelected}
            ref={(el) => { if (el) el.indeterminate = someVisibleSelected }}
            onChange={toggleSelectAll}
            disabled={filtered.length === 0}
            className="h-3.5 w-3.5 cursor-pointer accent-indigo-600 disabled:opacity-40"
          />
          <span className="text-xs text-gray-500">
            {allVisibleSelected
              ? chrome.i18n.getMessage("all_selected_count", [String(visibleIds.length)])
              : someVisibleSelected
              ? chrome.i18n.getMessage("selected_count_total", [String(selectedCount), String(visibleIds.length)])
              : chrome.i18n.getMessage("select_all_visible")}
          </span>
          {selectedCount > 0 && (
            <button
              onClick={() => setShowUnstarConfirm(true)}
              className="ml-auto text-xs font-medium text-rose-500 transition hover:text-rose-600">
              {chrome.i18n.getMessage("unstar_selected")}
            </button>
          )}
        </label>

        {/* Export 按钮 */}
        <button
          onClick={handleExport}
          disabled={filtered.length === 0}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 py-2.5 text-sm font-medium text-white transition hover:bg-indigo-700 active:scale-95 disabled:opacity-40">
          <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
          </svg>
          {selectedCount > 0 ? chrome.i18n.getMessage("export_count_items", [String(selectedCount)]) : chrome.i18n.getMessage("export_note")}
        </button>
      </div>
    </div>
  )
}

export default SidePanel
