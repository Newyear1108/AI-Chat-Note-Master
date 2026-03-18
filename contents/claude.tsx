import { Storage } from "@plasmohq/storage"
import { useStorage } from "@plasmohq/storage/hook"
import type { PlasmoCSConfig, PlasmoGetStyle } from "plasmo"
import { useCallback, useEffect, useRef, useState } from "react"

import type { QAItem } from "~types"

// ─── Plasmo Config ────────────────────────────────────────────────────────────

export const config: PlasmoCSConfig = {
  matches: ["https://claude.ai/*"],
  run_at: "document_idle"
}

export const getStyle: PlasmoGetStyle = () => {
  const style = document.createElement("style")
  style.textContent = `
    * { box-sizing: border-box; }
    ::-webkit-scrollbar { width: 4px; }
    ::-webkit-scrollbar-thumb { background: rgba(0,0,0,0.18); border-radius: 4px; }
    @keyframes ai-toast-in {
      from { opacity: 0; transform: translateX(-50%) translateY(24px) scale(0.95); }
      to   { opacity: 1; transform: translateX(-50%) translateY(0)    scale(1); }
    }
    @keyframes ai-toast-out {
      from { opacity: 1; transform: translateX(-50%) translateY(0)    scale(1); }
      to   { opacity: 0; transform: translateX(-50%) translateY(24px) scale(0.95); }
    }
    .ai-toast-enter { animation: ai-toast-in  0.38s cubic-bezier(0.34,1.56,0.64,1) forwards; }
    .ai-toast-leave { animation: ai-toast-out 0.3s  ease-in forwards; }
    @keyframes ai-dot-pop {
      0%   { transform: scale(1); }
      40%  { transform: scale(1.5); }
      100% { transform: scale(1); }
    }
    .ai-dot-pop { animation: ai-dot-pop 0.3s cubic-bezier(0.34,1.56,0.64,1); }
  `
  return style
}

// ─── Storage ───────────────────────────────────────────────────────────────────

const storage = new Storage({ area: "local" })

// ─── 常量（多选择器 fallback，提高上线稳健性） ───────────────────────────────────

const PLATFORM = "Claude"

/** 按优先级尝试的消息内容选择器，任一命中即参与注入 */
const MSG_SELECTORS = [
  'div[data-testid="message_text_content"]',
  'div.font-claude-message',
  '[data-role="user"] [data-testid="message_text_content"], [data-role="assistant"] [data-testid="message_text_content"]',
  'article [class*="message"] [class*="content"], article [class*="Message"]',
  'div[class*="message"][class*="content"]',
  '[data-testid*="message"]'
]

const ACTIVE_CHAT_SEL =
  'aside a[aria-current="page"], aside a[data-selected="true"], nav a[aria-current="page"]'

// ─── Types ────────────────────────────────────────────────────────────────────

type ConversationNode = { el: Element; id: string; question: string }

// ─── Module-level Registry ────────────────────────────────────────────────────

const nodeRegistry = new Map<string, ConversationNode>()
const processedEls = new WeakSet<Element>()

// ─── Utilities ────────────────────────────────────────────────────────────────

function stableId(text: string): string {
  const normalized = text.replace(/\s+/g, " ").trim().slice(0, 200)
  let h = 0
  for (let i = 0; i < normalized.length; i++) {
    h = (Math.imul(31, h) + normalized.charCodeAt(i)) | 0
  }
  return `claude-${(h >>> 0).toString(36).padStart(7, "0")}`
}

/** 合并多选择器结果，去重（同一 DOM 节点只算一次） */
function getAllMessageCandidates(): Element[] {
  const seen = new WeakSet<Element>()
  const out: Element[] = []
  for (const sel of MSG_SELECTORS) {
    try {
      document.querySelectorAll(sel).forEach((el) => {
        if (!seen.has(el) && (el.textContent ?? "").trim().length > 0) {
          seen.add(el)
          out.push(el)
        }
      })
    } catch {
      // 选择器可能失效，忽略
    }
  }
  return out
}

/** 稳健判断是否为用户消息：先看祖先 data-role/data-testid/头像，最后才用顺序 */
function isUserMessage(msgEl: Element): boolean {
  const role = (msgEl.getAttribute("data-role") ?? "").toLowerCase()
  if (role === "user") return true

  const testId = (msgEl.getAttribute("data-testid") ?? "").toLowerCase()
  if (testId.includes("user") || testId.includes("human")) return true
  if (testId.includes("assistant") || testId.includes("bot")) return false

  let el: Element | null = msgEl.parentElement
  for (let i = 0; i < 12 && el && el !== document.body; i++) {
    const tid = (el.getAttribute("data-testid") ?? "").toLowerCase()
    const r = (el.getAttribute("data-role") ?? "").toLowerCase()
    if (tid.includes("user") || tid.includes("human") || r === "user") return true
    if (tid.includes("assistant") || tid.includes("bot") || r === "assistant") return false
    if (el.querySelector('[data-testid*="user-avatar"], [data-testid*="human-avatar"], [aria-label*="User" i]')) return true
    if (el.querySelector('[data-testid*="assistant-avatar"], [data-testid*="bot-avatar"], [aria-label*="Claude" i]')) return false
    el = el.parentElement
  }

  const all = getAllMessageCandidates()
  const idx = all.indexOf(msgEl)
  if (idx === -1) return true
  return idx % 2 === 0
}

function findAiAnswer(userMsgEl: Element): string {
  const all = getAllMessageCandidates()
  const idx = all.indexOf(userMsgEl)
  for (let i = idx + 1; i < all.length; i++) {
    if (!isUserMessage(all[i])) {
      return (all[i].textContent ?? "").trim().slice(0, 3000)
    }
    if (isUserMessage(all[i]) && i !== idx) break
  }
  return ""
}

function getChatTitle(): string {
  const el = document.querySelector(ACTIVE_CHAT_SEL)
  if (el?.textContent?.trim()) return el.textContent.trim().slice(0, 80)
  const raw = document.title ?? ""
  const fromTitle = raw.replace(/\s*[-–—]\s*Claude\s*$/i, "").trim()
  return fromTitle || "未命名对话"
}

function getChatId(): string | undefined {
  const m = location.pathname.match(/\/chat\/([a-zA-Z0-9_-]+)/)
  return m?.[1]
}

// ─── 星标 SVG ─────────────────────────────────────────────────────────────────

const STAR_FILLED_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="17" height="17" fill="#f59e0b"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>`
const STAR_OUTLINE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="rgba(100,116,139,0.85)" stroke-width="1.8" stroke-linejoin="round"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>`

// ─── 注入星标按钮 ─────────────────────────────────────────────────────────────

async function injectStarButton(msgEl: Element): Promise<void> {
  if (!isUserMessage(msgEl)) return
  if (processedEls.has(msgEl)) return
  processedEls.add(msgEl)

  const question = (msgEl.textContent ?? "").trim()
  if (!question) return

  const answer = findAiAnswer(msgEl)
  const id = stableId(`${question}\n${answer}`)
  nodeRegistry.set(id, { el: msgEl, id, question: question.slice(0, 100) })
  msgEl.setAttribute("data-ai-note-id", id)

  const row = document.createElement("div")
  row.setAttribute("data-ai-note-injected", "true")
  row.style.cssText = `
    all: unset;
    display: flex !important;
    justify-content: flex-end !important;
    padding: 4px 8px 2px !important;
    margin-top: 2px !important;
  `

  const btnWrap = document.createElement("div")
  btnWrap.style.cssText = `all: unset; position: relative !important; display: inline-flex !important;`

  const btn = document.createElement("button")
  btn.setAttribute("data-ai-note-btn", id)

  const baseCSS = `
    all: unset;
    display: inline-flex !important; align-items: center !important; justify-content: center !important;
    width: 32px !important; height: 32px !important; border-radius: 50% !important;
    cursor: pointer !important;
    background: rgba(255,255,255,0.40) !important;
    backdrop-filter: blur(12px) !important; -webkit-backdrop-filter: blur(12px) !important;
    border: 1px solid rgba(255,255,255,0.30) !important;
    box-shadow: 0 2px 8px rgba(0,0,0,0.08), inset 0 1px 0 rgba(255,255,255,0.55) !important;
    transition: transform 0.2s cubic-bezier(0.34,1.56,0.64,1), background 0.15s !important;
  `
  const savedCSS = `background: rgba(254,243,199,0.60) !important; border-color: rgba(251,191,36,0.4) !important;`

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
    position: absolute !important; top: calc(100% + 9px) !important; left: 50% !important;
    transform: translateX(-50%) !important;
    background: rgba(17,24,39,0.88) !important; color: #f3f4f6 !important;
    padding: 6px 11px !important; border-radius: 9px !important; font-size: 12px !important;
    font-family: system-ui, -apple-system, sans-serif !important; white-space: nowrap !important;
    pointer-events: none !important; z-index: 10000 !important;
    box-shadow: 0 4px 14px rgba(0,0,0,0.2) !important;
  `
  const arrow = document.createElement("div")
  arrow.style.cssText = `
    all: unset;
    position: absolute !important; top: -5px !important; left: 50% !important;
    transform: translateX(-50%) !important;
    width: 0 !important; height: 0 !important;
    border-left: 5px solid transparent !important;
    border-right: 5px solid transparent !important;
    border-bottom: 5px solid rgba(17,24,39,0.88) !important;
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
    btn.style.cssText = baseCSS + (isSaved ? savedCSS : "") + `transform: scale(1.14) !important;`
    btnWrap.appendChild(tooltip)
  })
  btn.addEventListener("mouseleave", () => { applyStyle(isSaved); tooltip.remove() })
  btn.addEventListener("mousedown", () => {
    btn.style.cssText = baseCSS + (isSaved ? savedCSS : "") + `transform: scale(0.88) !important;`
  })
  btn.addEventListener("mouseup", () => {
    btn.style.cssText = baseCSS + (isSaved ? savedCSS : "") + `transform: scale(1.14) !important;`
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
      const answerText = findAiAnswer(msgEl)
      const newItem: QAItem = {
        id,
        platform: PLATFORM,
        question: question.slice(0, 500),
        answer: answerText.slice(0, 3000),
        isStarred: true,
        timestamp: Date.now(),
        chatTitle: getChatTitle(),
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
  const anchor = msgEl.parentElement ?? msgEl
  anchor.appendChild(row)
}

// ─── Toast ────────────────────────────────────────────────────────────────────

interface ToastProps {
  message: string
  icon?: string
  showNeverShow?: boolean
  onClose: () => void
}

function Toast({ message, icon = "⭐", showNeverShow = false, onClose }: ToastProps) {
  const [leaving, setLeaving] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const hoveredRef = useRef(false)

  const dismiss = useCallback(() => {
    setLeaving(true)
    setTimeout(onClose, 330)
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
    padding: "6px 14px", borderRadius: "20px",
    fontSize: "12px", fontWeight: 500,
    cursor: "pointer", lineHeight: 1.4,
    transition: "background 0.15s, transform 0.1s"
  }

  return (
    <div
      className={leaving ? "ai-toast-leave" : "ai-toast-enter"}
      onMouseEnter={() => { hoveredRef.current = true; if (timerRef.current) clearTimeout(timerRef.current) }}
      onMouseLeave={() => { hoveredRef.current = false; startTimer() }}
      style={{
        position: "fixed", bottom: "32px", left: "50%",
        transform: "translateX(-50%)", zIndex: 2147483647,
        display: "flex", alignItems: "center", gap: "14px",
        padding: "14px 18px 14px 20px",
        background: "rgba(255,255,255,0.58)",
        backdropFilter: "blur(20px)", WebkitBackdropFilter: "blur(20px)",
        border: "1px solid rgba(255,255,255,0.4)", borderRadius: "22px",
        boxShadow: "0 10px 40px rgba(0,0,0,0.14), inset 0 1px 0 rgba(255,255,255,0.75)",
        fontFamily: "system-ui, -apple-system, sans-serif", whiteSpace: "nowrap"
      } as React.CSSProperties}>
      <span style={{ fontSize: "18px" }}>{icon}</span>
      <span style={{ fontSize: "14px", fontWeight: 500, color: "rgba(0,0,0,0.78)", letterSpacing: "0.01em" }}>
        {message}
      </span>
      <div style={{ display: "flex", gap: "7px", marginLeft: "6px" }}>
        {showNeverShow && (
          <button
            onClick={handleNeverShow}
            style={{ ...btnStyle, background: "rgba(0,0,0,0.07)", color: "rgba(0,0,0,0.6)" }}
            onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.background = "rgba(0,0,0,0.12)" }}
            onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.background = "rgba(0,0,0,0.07)" }}>
            了解，不再提示
          </button>
        )}
        <button
          onClick={dismiss}
          style={{ ...btnStyle, background: "rgba(0,0,0,0.05)", color: "rgba(0,0,0,0.42)" }}
          onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.background = "rgba(0,0,0,0.1)" }}
          onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.background = "rgba(0,0,0,0.05)" }}>
          关闭
        </button>
      </div>
    </div>
  )
}

// ─── Minimap Dot ──────────────────────────────────────────────────────────────

type TooltipInfo = { top: number; right: number; question: string; index: number }

function MinimapDot({
  node, starred, index, onHover, onLeave
}: {
  node: ConversationNode; starred: boolean; index: number
  onHover: (info: TooltipInfo) => void; onLeave: () => void
}) {
  const dotRef = useRef<HTMLDivElement>(null)

  return (
    <div
      style={{ display: "flex", alignItems: "center", justifyContent: "flex-end",
        padding: "5px 0", cursor: "pointer", position: "relative" }}
      onMouseEnter={() => {
        if (!dotRef.current) return
        const r = dotRef.current.getBoundingClientRect()
        onHover({ top: r.top + r.height / 2, right: window.innerWidth - r.left + 28, question: node.question, index })
      }}
      onMouseLeave={onLeave}
      onClick={() => node.el.scrollIntoView({ behavior: "smooth", block: "center" })}>
      <div style={{
        position: "absolute", right: "6px", top: 0, bottom: 0,
        width: "1px", background: starred ? "rgba(245,158,11,0.4)" : "rgba(0,0,0,0.1)"
      }} />
      <div ref={dotRef} style={{
        position: "relative", zIndex: 1,
        width: "12px", height: "12px", borderRadius: "50%",
        background: starred ? "#f59e0b" : "#d1d5db",
        border: `2px solid ${starred ? "#d97706" : "#9ca3af"}`,
        transition: "all 0.22s cubic-bezier(0.34,1.56,0.64,1)",
        boxShadow: starred ? "0 0 10px rgba(245,158,11,0.7)" : "none", flexShrink: 0
      }} />
    </div>
  )
}

// ─── 主组件（Minimap + Toast） ────────────────────────────────────────────────

interface ToastState { message: string; icon?: string; showNeverShow?: boolean }

function ClaudeRoot() {
  const [storedItems] = useStorage<QAItem[]>({ key: "qa-items", instance: storage })
  const [nodes, setNodes] = useState<ConversationNode[]>([])
  const [toast, setToast] = useState<ToastState | null>(null)
  const [tooltip, setTooltip] = useState<TooltipInfo | null>(null)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const refresh = useCallback(() => {
    getAllMessageCandidates().forEach((el) => { injectStarButton(el) })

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
    const root = document.body
    const t1 = setTimeout(refresh, 1500)
    const t2 = setTimeout(refresh, 4000)
    const t3 = setTimeout(refresh, 8000)
    const observer = new MutationObserver((mutations) => {
      const hasExternal = mutations.some((m) =>
        [...m.addedNodes].some(
          (n) => n instanceof Element &&
            !n.hasAttribute("data-ai-note-injected") &&
            !(n as Element).closest("[data-ai-note-injected]")
        )
      )
      if (hasExternal) debouncedRefresh()
    })
    observer.observe(root, { childList: true, subtree: true })
    return () => {
      observer.disconnect()
      clearTimeout(t1)
      clearTimeout(t2)
      clearTimeout(t3)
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
          message={toast.message} icon={toast.icon}
          showNeverShow={toast.showNeverShow} onClose={() => setToast(null)}
        />
      )}

      {tooltip && (
        <div style={{
          position: "fixed", top: tooltip.top, right: tooltip.right,
          transform: "translateY(-50%)",
          background: "rgba(15,20,35,0.90)", color: "#f3f4f6",
          padding: "10px 14px", borderRadius: "12px",
          fontSize: "13px", lineHeight: "1.55",
          maxWidth: "240px", wordBreak: "break-all", whiteSpace: "pre-wrap",
          pointerEvents: "none", boxShadow: "0 6px 24px rgba(0,0,0,0.28)",
          zIndex: 2147483647, fontFamily: "system-ui, -apple-system, sans-serif",
          backdropFilter: "blur(8px)", WebkitBackdropFilter: "blur(8px)",
          border: "1px solid rgba(255,255,255,0.1)"
        } as React.CSSProperties}>
          <span style={{ display: "block", fontSize: "11px", color: "#6b7280", marginBottom: "4px", fontWeight: 600 }}>
            #{tooltip.index + 1}
          </span>
          {tooltip.question}
          <div style={{
            position: "absolute", right: "-6px", top: "50%", transform: "translateY(-50%)",
            width: 0, height: 0,
            borderLeft: "6px solid rgba(15,20,35,0.90)",
            borderTop: "6px solid transparent", borderBottom: "6px solid transparent"
          }} />
        </div>
      )}

      {nodes.length > 0 && (
        <div style={{
          position: "fixed", right: "4px", top: "50%",
          transform: "translateY(-50%)", zIndex: 2147483646,
          background: "rgba(255,255,255,0.80)",
          backdropFilter: "blur(16px)", WebkitBackdropFilter: "blur(16px)",
          borderRadius: "16px",
          boxShadow: "0 6px 28px rgba(0,0,0,0.12), 0 0 0 1px rgba(0,0,0,0.05)",
          userSelect: "none", overflow: "visible"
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
                key={node.id} node={node} index={i}
                starred={storedItems?.some((item) => item.id === node.id) ?? false}
                onHover={setTooltip} onLeave={() => setTooltip(null)}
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

export default ClaudeRoot
