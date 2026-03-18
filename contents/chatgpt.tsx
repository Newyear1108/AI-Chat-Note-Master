import { Storage } from "@plasmohq/storage"
import { useStorage } from "@plasmohq/storage/hook"
import type { PlasmoCSConfig, PlasmoGetStyle } from "plasmo"
import { useCallback, useEffect, useRef, useState } from "react"

import { detectStrategy, loadPlatformConfig } from "~core/detector"
import type { QAItem } from "~types"

const PLATFORM = "ChatGPT"

export const config: PlasmoCSConfig = {
  matches: ["https://chat.openai.com/*", "https://chatgpt.com/*"],
  run_at: "document_idle"
}

export const getStyle: PlasmoGetStyle = () => {
  const style = document.createElement("style")
  style.textContent = `
    * { box-sizing: border-box; }
    ::-webkit-scrollbar { width: 4px; }
    ::-webkit-scrollbar-thumb { background: rgba(0,0,0,0.18); border-radius: 4px; }
    @keyframes ai-toast-in {
      from { opacity: 0; transform: translateY(8px); }
      to   { opacity: 1; transform: translateY(0); }
    }
    @keyframes ai-toast-out {
      from { opacity: 1; transform: translateY(0); }
      to   { opacity: 0; transform: translateY(8px); }
    }
    .ai-toast-enter { animation: ai-toast-in 0.3s ease forwards; }
    .ai-toast-leave { animation: ai-toast-out 0.25s ease forwards; }
  `
  return style
}

const storage = new Storage({ area: "local" })

type ConversationNode = { el: Element; id: string; question: string }
const nodeRegistry = new Map<string, ConversationNode>()
const processedEls = new WeakSet<Element>()

const USER_SEL = 'div[data-message-author-role="user"]'

/** ChatGPT 对话 ID：URL 多为 /c/xxx 或 /chat/xxx */
function getChatId(): string | undefined {
  const m = location.pathname.match(/\/(?:c|chat)\/([a-zA-Z0-9_-]+)/)
  return m?.[1]
}

function findAnswerForQuestion(userEl: Element): string {
  const all = Array.from(
    document.querySelectorAll<HTMLElement>("div[data-message-author-role]")
  )
  const idx = all.indexOf(userEl as HTMLElement)
  for (let i = idx + 1; i < all.length; i++) {
    const role = all[i].getAttribute("data-message-author-role")
    if (role === "assistant") {
      return all[i].innerText.trim()
    }
    if (role === "user" && i !== idx) break
  }
  return ""
}

const STAR_FILLED_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="17" height="17" fill="#f59e0b"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>`
const STAR_OUTLINE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="rgba(100,116,139,0.85)" stroke-width="1.8" stroke-linejoin="round"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>`

async function injectStarButton(questionEl: Element): Promise<void> {
  if (processedEls.has(questionEl)) return
  processedEls.add(questionEl)

  const question = (questionEl as HTMLElement).innerText.trim()
  const answer = findAnswerForQuestion(questionEl)
  if (!question && !answer) return

  const strategy = detectStrategy()
  if (!strategy?.buildStableId) return
  const id = strategy.buildStableId(question, answer)
  nodeRegistry.set(id, { el: questionEl, id, question: question.slice(0, 100) })
  questionEl.setAttribute("data-ai-note-id", id)

  const wrap = questionEl as HTMLElement
  if (!wrap.style.position || wrap.style.position === "static") {
    wrap.style.position = "relative"
  }
  if (!wrap.style.overflow) wrap.style.overflow = "visible"
  const row = document.createElement("div")
  row.setAttribute("data-ai-note-injected", "true")
  row.style.cssText = `
    all: unset;
    position: absolute !important;
    right: -42px !important;
    top: 50% !important;
    transform: translateY(-50%) !important;
    display: flex !important;
    align-items: center !important;
    justify-content: flex-end !important;
  `

  const btnWrap = document.createElement("div")
  btnWrap.style.cssText = `all: unset; position: relative !important; display: inline-flex !important;`

  const btn = document.createElement("button")
  btn.setAttribute("data-ai-note-btn", id)

  const baseCSS = `
    all: unset;
    display: inline-flex !important; align-items: center !important; justify-content: center !important;
    width: 34px !important; height: 34px !important; border-radius: 50% !important;
    cursor: pointer !important;
    background: rgba(255,255,255,0.45) !important;
    backdrop-filter: blur(12px) !important; -webkit-backdrop-filter: blur(12px) !important;
    border: 1px solid rgba(255,255,255,0.35) !important;
    box-shadow: 0 2px 8px rgba(0,0,0,0.08), inset 0 1px 0 rgba(255,255,255,0.5) !important;
    transition: transform 0.2s cubic-bezier(0.34,1.56,0.64,1), background 0.15s !important;
  `
  const savedCSS = `background: rgba(254,243,199,0.6) !important; border-color: rgba(251,191,36,0.4) !important;`

  let isSaved = false
  const applyStyle = (saved: boolean) => {
    isSaved = saved
    btn.style.cssText = baseCSS + (saved ? savedCSS : "")
    btn.innerHTML = saved ? STAR_FILLED_SVG : STAR_OUTLINE_SVG
  }

  const savedItems = (await storage.get<QAItem[]>("qa-items")) ?? []
  applyStyle(savedItems.some((i) => i.id === id))

  const tooltip = document.createElement("div")
  tooltip.setAttribute("data-ai-note-injected", "true")
  tooltip.style.cssText = `
    all: unset;
    position: absolute !important; top: calc(100% + 8px) !important; left: 50% !important;
    transform: translateX(-50%) !important;
    background: rgba(17,24,39,0.9) !important; color: #f3f4f6 !important;
    padding: 6px 10px !important; border-radius: 8px !important; font-size: 12px !important;
    font-family: system-ui, sans-serif !important; white-space: nowrap !important;
    pointer-events: none !important; z-index: 10000 !important; box-shadow: 0 4px 12px rgba(0,0,0,0.2) !important;
  `
  const arrow = document.createElement("div")
  arrow.style.cssText = `
    all: unset;
    position: absolute !important; top: -4px !important; left: 50% !important; transform: translateX(-50%) !important;
    width: 0 !important; height: 0 !important;
    border-left: 5px solid transparent !important; border-right: 5px solid transparent !important;
    border-bottom: 5px solid rgba(17,24,39,0.9) !important;
  `
  tooltip.appendChild(arrow)

  const updateTooltip = (saved: boolean) => {
    Array.from(tooltip.childNodes).forEach((c) => { if (c !== arrow) c.remove() })
    tooltip.appendChild(
      document.createTextNode(saved ? "点击取消保存" : "保存到 AI Chat Note Master")
    )
  }
  updateTooltip(isSaved)

  btn.addEventListener("mouseenter", () => {
    btn.style.cssText = baseCSS + (isSaved ? savedCSS : "") + `transform: scale(1.12) !important;`
    btnWrap.appendChild(tooltip)
  })
  btn.addEventListener("mouseleave", () => { applyStyle(isSaved); tooltip.remove() })
  btn.addEventListener("mousedown", () => {
    btn.style.cssText = baseCSS + (isSaved ? savedCSS : "") + `transform: scale(0.88) !important;`
  })
  btn.addEventListener("mouseup", () => {
    btn.style.cssText = baseCSS + (isSaved ? savedCSS : "") + `transform: scale(1.12) !important;`
  })

  btn.addEventListener("click", async (e) => {
    e.stopPropagation()
    e.preventDefault()

    const items = (await storage.get<QAItem[]>("qa-items")) ?? []
    const existingIdx = items.findIndex((i) => i.id === id)

    if (existingIdx !== -1) {
      await storage.set("qa-items", items.filter((i) => i.id !== id))
      applyStyle(false)
      updateTooltip(false)
    } else {
      const newItem: QAItem = {
        id,
        platform: PLATFORM,
        question: question.slice(0, 500),
        answer: answer.slice(0, 3000),
        isStarred: true,
        timestamp: Date.now(),
        chatTitle: detectStrategy()?.extractChatTitle() ?? "",
        chatId: getChatId()
      }
      await storage.set("qa-items", [newItem, ...items])
      applyStyle(true)
      updateTooltip(true)
      window.dispatchEvent(new CustomEvent("ai-note-saved"))
    }
  })

  btnWrap.appendChild(btn)
  row.appendChild(btnWrap)
  wrap.appendChild(row)
}

// ─── Toast ────────────────────────────────────────────────────────────────────

interface ToastProps { message: string; icon?: string; showNeverShow?: boolean; onClose: () => void }

function Toast({ message, icon = "⭐", showNeverShow = false, onClose }: ToastProps) {
  const [leaving, setLeaving] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const hoveredRef = useRef(false)

  const dismiss = useCallback(() => {
    setLeaving(true)
    setTimeout(onClose, 280)
  }, [onClose])

  const startTimer = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => { if (!hoveredRef.current) dismiss() }, 2200)
  }, [dismiss])

  useEffect(() => {
    startTimer()
    return () => { if (timerRef.current) clearTimeout(timerRef.current) }
  }, [startTimer])

  const handleNeverShow = async () => {
    await storage.set("hideSaveToast", true)
    dismiss()
  }

  const btnStyle: React.CSSProperties = {
    all: "unset" as React.CSSProperties["all"],
    display: "inline-flex", alignItems: "center",
    padding: "6px 12px", borderRadius: "18px", fontSize: "12px", fontWeight: 500,
    cursor: "pointer", lineHeight: 1.4, transition: "background 0.15s"
  }

  return (
    <div
      className={leaving ? "ai-toast-leave" : "ai-toast-enter"}
      onMouseEnter={() => { hoveredRef.current = true; if (timerRef.current) clearTimeout(timerRef.current) }}
      onMouseLeave={() => { hoveredRef.current = false; startTimer() }}
      style={{
        position: "fixed", bottom: "28px", left: "50%", transform: "translateX(-50%)",
        zIndex: 2147483647,
        display: "flex", alignItems: "center", gap: "12px",
        padding: "12px 16px 12px 18px",
        background: "rgba(255,255,255,0.92)", backdropFilter: "blur(16px)",
        border: "1px solid rgba(255,255,255,0.5)", borderRadius: "20px",
        boxShadow: "0 8px 32px rgba(0,0,0,0.12)", fontFamily: "system-ui, sans-serif", whiteSpace: "nowrap"
      } as React.CSSProperties}>
      <span style={{ fontSize: "16px" }}>{icon}</span>
      <span style={{ fontSize: "13px", fontWeight: 500, color: "rgba(0,0,0,0.8)" }}>{message}</span>
      <div style={{ display: "flex", gap: "6px", marginLeft: "4px" }}>
        {showNeverShow && (
          <button
            onClick={handleNeverShow}
            style={{ ...btnStyle, background: "rgba(0,0,0,0.06)", color: "rgba(0,0,0,0.6)" }}
            onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.background = "rgba(0,0,0,0.1)" }}
            onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.background = "rgba(0,0,0,0.06)" }}>
            了解，不再提示
          </button>
        )}
        <button
          onClick={dismiss}
          style={{ ...btnStyle, background: "rgba(0,0,0,0.05)", color: "rgba(0,0,0,0.5)" }}
          onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.background = "rgba(0,0,0,0.08)" }}
          onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.background = "rgba(0,0,0,0.05)" }}>
          关闭
        </button>
      </div>
    </div>
  )
}

// ─── NOTES 圆点（与 Gemini 一致：悬停预览、点击定位） ───────────────────────────

type TooltipInfo = { top: number; right: number; question: string; index: number }

function MinimapDot({
  node,
  starred,
  index,
  onHover,
  onLeave
}: {
  node: ConversationNode
  starred: boolean
  index: number
  onHover: (info: TooltipInfo) => void
  onLeave: () => void
}) {
  const dotRef = useRef<HTMLDivElement>(null)

  const handleEnter = () => {
    if (!dotRef.current) return
    const r = dotRef.current.getBoundingClientRect()
    onHover({
      top: r.top + r.height / 2,
      right: window.innerWidth - r.left + 28,
      question: node.question,
      index
    })
  }

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "flex-end",
        padding: "5px 0",
        cursor: "pointer",
        position: "relative"
      }}
      onMouseEnter={handleEnter}
      onMouseLeave={onLeave}
      onClick={() => node.el.scrollIntoView({ behavior: "smooth", block: "center" })}>
      <div style={{
        position: "absolute", right: "6px", top: 0, bottom: 0,
        width: "1px",
        background: starred ? "rgba(245,158,11,0.4)" : "rgba(0,0,0,0.1)"
      }} />
      <div
        ref={dotRef}
        style={{
          position: "relative", zIndex: 1,
          width: "12px", height: "12px", borderRadius: "50%",
          background: starred ? "#f59e0b" : "#d1d5db",
          border: `2px solid ${starred ? "#d97706" : "#9ca3af"}`,
          transition: "all 0.22s cubic-bezier(0.34,1.56,0.64,1)",
          boxShadow: starred ? "0 0 10px rgba(245,158,11,0.7)" : "none",
          flexShrink: 0
        }}
      />
    </div>
  )
}

// ─── 主组件：Toast + NOTES 竖条（与 Gemini 一致） ───────────────────────────────

function ChatGPTRoot() {
  const [storedItems] = useStorage<QAItem[]>({ key: "qa-items", instance: storage })
  const [nodes, setNodes] = useState<ConversationNode[]>([])
  const [toast, setToast] = useState<{ message: string; icon?: string; showNeverShow?: boolean } | null>(null)
  const [tooltip, setTooltip] = useState<TooltipInfo | null>(null)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const refresh = useCallback(() => {
    document.querySelectorAll(USER_SEL).forEach((el) => injectStarButton(el))

    const currentNodes: ConversationNode[] = []
    nodeRegistry.forEach((node, id) => {
      if (document.body.contains(node.el)) {
        currentNodes.push(node)
      } else {
        nodeRegistry.delete(id)
      }
    })
    currentNodes.sort((a, b) => {
      const pos = a.el.compareDocumentPosition(b.el)
      if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return -1
      if (pos & Node.DOCUMENT_POSITION_PRECEDING) return 1
      return 0
    })
    setNodes(currentNodes)
  }, [])

  const debouncedRefresh = useCallback(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(refresh, 400)
  }, [refresh])

  useEffect(() => {
    let initTimer: ReturnType<typeof setTimeout>
    loadPlatformConfig().then(() => {
      initTimer = setTimeout(refresh, 500)
    })
    const observer = new MutationObserver((mutations) => {
      const hasNew = mutations.some((m) =>
        [...m.addedNodes].some(
          (n) =>
            n instanceof Element &&
            !(n as Element).hasAttribute("data-ai-note-injected") &&
            !(n as Element).closest("[data-ai-note-injected]")
        )
      )
      if (hasNew) debouncedRefresh()
    })
    observer.observe(document.body, { childList: true, subtree: true })
    return () => {
      observer.disconnect()
      if (typeof initTimer !== "undefined") clearTimeout(initTimer)
      if (debounceRef.current) clearTimeout(debounceRef.current)
    }
  }, [refresh, debouncedRefresh])

  useEffect(() => {
    const handler = async () => {
      const hide = await storage.get<boolean>("hideSaveToast")
      if (!hide) setToast({ message: "已保存到 AI Chat Note Master", icon: "⭐", showNeverShow: true })
    }
    window.addEventListener("ai-note-saved", handler)
    return () => window.removeEventListener("ai-note-saved", handler)
  }, [])

  const starredCount = storedItems?.filter((i) => i.platform === PLATFORM).length ?? 0

  return (
    <>
      {toast && (
        <Toast
          message={toast.message}
          icon={toast.icon}
          showNeverShow={toast.showNeverShow}
          onClose={() => setToast(null)}
        />
      )}

      {tooltip && (
        <div style={{
          position: "fixed",
          top: tooltip.top,
          right: tooltip.right,
          transform: "translateY(-50%)",
          background: "rgba(15,20,35,0.90)",
          color: "#f3f4f6",
          padding: "10px 14px",
          borderRadius: "12px",
          fontSize: "13px",
          lineHeight: "1.55",
          maxWidth: "240px",
          wordBreak: "break-all",
          whiteSpace: "pre-wrap",
          pointerEvents: "none",
          boxShadow: "0 6px 24px rgba(0,0,0,0.28)",
          zIndex: 2147483647,
          fontFamily: "system-ui, -apple-system, sans-serif",
          backdropFilter: "blur(8px)",
          WebkitBackdropFilter: "blur(8px)",
          border: "1px solid rgba(255,255,255,0.1)"
        } as React.CSSProperties}>
          <span style={{ display: "block", fontSize: "11px", color: "#6b7280", marginBottom: "4px", fontWeight: 600 }}>
            #{tooltip.index + 1}
          </span>
          {tooltip.question}
          <div style={{
            position: "absolute", right: "-6px", top: "50%",
            transform: "translateY(-50%)",
            width: 0, height: 0,
            borderLeft: "6px solid rgba(15,20,35,0.90)",
            borderTop: "6px solid transparent",
            borderBottom: "6px solid transparent"
          }} />
        </div>
      )}

      {nodes.length > 0 && (
        <div style={{
          position: "fixed",
          right: "4px",
          top: "50%",
          transform: "translateY(-50%)",
          zIndex: 2147483646,
          background: "rgba(255,255,255,0.92)",
          backdropFilter: "blur(16px)",
          WebkitBackdropFilter: "blur(16px)",
          borderRadius: "16px",
          boxShadow: "0 6px 28px rgba(0,0,0,0.12), 0 0 0 1px rgba(0,0,0,0.05)",
          userSelect: "none",
          overflow: "visible"
        } as React.CSSProperties}>
          <div style={{ padding: "14px 12px 12px", maxHeight: "62vh", overflowY: "auto", overflowX: "visible" }}>
            <div style={{
              fontSize: "10px", fontWeight: 700, color: "#9ca3af",
              textTransform: "uppercase", letterSpacing: "1.2px",
              textAlign: "center", marginBottom: "12px",
              paddingBottom: "10px", borderBottom: "1px solid rgba(0,0,0,0.07)",
              fontFamily: "system-ui, sans-serif"
            }}>
              Notes
            </div>

            {nodes.map((node, i) => (
              <MinimapDot
                key={node.id}
                node={node}
                index={i}
                starred={storedItems?.some((item) => item.id === node.id) ?? false}
                onHover={setTooltip}
                onLeave={() => setTooltip(null)}
              />
            ))}

            <div style={{
              marginTop: "10px", paddingTop: "10px",
              borderTop: "1px solid rgba(0,0,0,0.07)",
              fontSize: "10px", color: "#9ca3af",
              textAlign: "center", fontFamily: "system-ui, sans-serif"
            }}>
              <span style={{ color: "#f59e0b", fontWeight: 700, fontSize: "12px" }}>{starredCount}</span>
              <span style={{ margin: "0 3px" }}>/</span>
              {nodes.length}
            </div>
          </div>
        </div>
      )}
    </>
  )
}

// ─── 跳转消息监听 ─────────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === "SCROLL_TO_QA_ITEM") {
    const el = document.querySelector(`[data-ai-note-id="${message.id as string}"]`)
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" })
      sendResponse({ success: true })
      return true
    }
    sendResponse({ success: false })
    return true
  }
})

export default ChatGPTRoot
