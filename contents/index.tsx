import type { PlasmoCSConfig } from "plasmo"
import { useEffect } from "react"

import type { PlatformStrategy } from "~core/detector"
import { detectStrategy, scanPageWithStrategy } from "~core/detector"
import type { QAItem } from "~types"

export const config: PlasmoCSConfig = {
  matches: ["https://claude.ai/*"],
  run_at: "document_idle"
}

/**
 * 统一入口：根据 hostname 选择策略类，扫描当前页面的问答。
 * 当前版本仅做调试用（console 输出），后续可与 storage / 星标 UI 集成。
 */
function StrategyBootstrap() {
  useEffect(() => {
    const strategy = detectStrategy()
    if (!strategy) return

    // 初始扫描
    const runScan = () => {
      const result = scanPageWithStrategy(strategy)
      // 先简单打印，确认提取是否准确；后续可以改为写入 storage。
      // eslint-disable-next-line no-console
      console.debug(
        "[AI Note] Strategy scan:",
        strategy.name,
        result.map((r) => ({
          q: r.question.slice(0, 40),
          a: r.answer.slice(0, 40),
          title: r.chatTitle
        }))
      )
    }

    runScan()

    // 使用 MutationObserver + debounce 监听动态加载
    let timer: ReturnType<typeof setTimeout> | null = null
    const debounceScan = () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(runScan, 500)
    }

    const observer = new MutationObserver((mutations) => {
      const hasExternal = mutations.some((m) =>
        [...m.addedNodes].some(
          (n) =>
            n instanceof Element &&
            n.querySelector("[data-message-author-role], [data-testid='message_text_content']")
        )
      )
      if (hasExternal) debounceScan()
    })

    observer.observe(document.body, { childList: true, subtree: true })

    return () => {
      observer.disconnect()
      if (timer) clearTimeout(timer)
    }
  }, [])

  return null
}

export default StrategyBootstrap

