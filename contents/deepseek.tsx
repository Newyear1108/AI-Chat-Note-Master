import { Storage } from "@plasmohq/storage"
import { useStorage } from "@plasmohq/storage/hook"
import type { PlasmoCSConfig, PlasmoGetStyle } from "plasmo"
import { useCallback, useEffect, useRef, useState } from "react"

import type { QAItem } from "~types"

// ─── Plasmo Config ────────────────────────────────────────────────────────────

export const config: PlasmoCSConfig = {
  matches: ["https://chat.deepseek.com/*"],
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

// ─── 常量（虚拟列表） ───────────────────────────────────────────────────────────

const PLATFORM = "DeepSeek"

const VIRTUAL_ROOT_SEL = "div.ds-virtual-list-visible-items"
const ITEM_SEL = 'div[data-virtual-list-item-key]'
const MESSAGE_SEL = ".ds-message"
const SCROLL_AREA_SEL = "div.ds-scroll-area"

const ACTIVE_CHAT_SEL = 'aside [data-selected="true"], aside [aria-current="page"]'

// ─── Types ────────────────────────────────────────────────────────────────────

type ConversationNode = { el: Element | null; id: string; question: string }

// ─── Module-level Registry（会话级：虚拟列表卸载不删除，只更新 el） ─────────────

const nodeRegistry = new Map<string, ConversationNode>()
const orderedIds: string[] = []
let lastChatId: string | undefined

// ─── Utilities ────────────────────────────────────────────────────────────────

function stableId(text: string): string {
  const normalized = text.replace(/\s+/g, " ").trim().slice(0, 200)
  let h = 0
  for (let i = 0; i < normalized.length; i++) {
    h = (Math.imul(31, h) + normalized.charCodeAt(i)) | 0
  }
  return `deepseek-${(h >>> 0).toString(36).padStart(7, "0")}`
}

function isAssistantItem(itemEl: Element): boolean {
  let el: Element | null = itemEl
  for (let i = 0; i < 8 && el && el !== document.body; i++) {
    const style = (el.getAttribute("style") ?? "").toLowerCase()
    if (style.includes("--assistant")) return true
    el = el.parentElement
  }
  return false
}

function isUserItem(itemEl: Element): boolean {
  return !isAssistantItem(itemEl)
}

function getMessageTextFromItem(itemEl: Element): string {
  const msg = itemEl.querySelector(MESSAGE_SEL) as HTMLElement | null
  return msg?.innerText?.trim() ?? ""
}

function findAiAnswerForItem(userItem: Element): string {
  const root = document.querySelector(VIRTUAL_ROOT_SEL)
  if (!root) return ""
  const all = Array.from(root.querySelectorAll(ITEM_SEL))
  const idx = all.indexOf(userItem)
  if (idx === -1) return ""

  for (let i = idx + 1; i < all.length; i++) {
    const item = all[i]
    if (isAssistantItem(item)) {
      return getMessageTextFromItem(item).slice(0, 3000)
    }
    if (isUserItem(item) && i !== idx) break
  }
  return ""
}

function getChatTitle(): string {
  const active = document.querySelector<HTMLElement>(ACTIVE_CHAT_SEL)
  if (active?.innerText?.trim()) return active.innerText.trim().slice(0, 80)
  const raw = document.title ?? ""
  return raw.replace(/\s*[-–—]\s*DeepSeek\s*$/i, "").trim() || "未命名对话"
}

function getChatId(): string | undefined {
  const m = location.pathname.match(/\/(?:chat\/)?([a-zA-Z0-9_-]+)/)
  return m?.[1]
}

// ─── 星标 SVG ─────────────────────────────────────────────────────────────────

const STAR_FILLED_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="17" height="17" fill="#f59e0b"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>`
const STAR_OUTLINE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="rgba(100,116,139,0.85)" stroke-width="1.8" stroke-linejoin="round"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>`

// ─── 注入星标（仅对用户 item，虚拟列表下每次新挂载都可能重新注入） ─────────────

async function injectStarButtonToItem(itemEl: Element): Promise<void> {
  if (!isUserItem(itemEl)) return
  if (itemEl.querySelector("[data-ai-note-btn]")) return

  const question = getMessageTextFromItem(itemEl)
  if (!question) return

  const answer = findAiAnswerForItem(itemEl)
  const id = stableId(`${question}\n${answer}`)
  const existing = nodeRegistry.get(id)
  if (existing) {
    existing.el = itemEl
  } else {
    nodeRegistry.set(id, { el: itemEl, id, question: question.slice(0, 100) })
    orderedIds.push(id)
  }
  ;(itemEl as HTMLElement).setAttribute("data-ai-note-id", id)

  const row = document.createElement("div")
  row.setAttribute("data-ai-note-injected", "true")
  row.style.cssText = `
    all: unset;
    position: absolute !important;
    right: -40px !important;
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
      const answerText = findAiAnswerForItem(itemEl)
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

  const anchor = itemEl.querySelector(MESSAGE_SEL)?.parentElement ?? itemEl
  const anchorEl = anchor as HTMLElement
  if (!anchorEl.style.position || anchorEl.style.position === "static") {
    anchorEl.style.position = "relative"
  }
  if (!anchorEl.style.overflow) anchorEl.style.overflow = "visible"
  anchorEl.appendChild(row)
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

  const dismiss = () => {
    setLeaving(true)
    setTimeout(onClose, 330)
  }

  useEffect(() => {
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => { if (!hoveredRef.current) dismiss() }, 2200)
    return () => { if (timerRef.current) clearTimeout(timerRef.current) }
  }, [])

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
      onMouseLeave={() => { hoveredRef.current = false; timerRef.current = setTimeout(() => { if (!hoveredRef.current) dismiss() }, 2200) }}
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

  const handleClick = () => {
    if (node.el && document.body.contains(node.el)) {
      node.el.scrollIntoView({ behavior: "smooth", block: "center" })
      return
    }
    const scrollArea = document.querySelector(SCROLL_AREA_SEL) as HTMLElement | null
    if (scrollArea) {
      scrollArea.scrollTo({ top: 0, behavior: "smooth" })
      setTimeout(() => scrollArea.scrollTo({ top: scrollArea.scrollHeight, behavior: "smooth" }), 600)
    }
  }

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
      onClick={handleClick}>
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

function DeepSeekRoot() {
  const [storedItems] = useStorage<QAItem[]>({ key: "qa-items", instance: storage })
  const [nodes, setNodes] = useState<ConversationNode[]>([])
  const [toast, setToast] = useState<ToastState | null>(null)
  const [tooltip, setTooltip] = useState<TooltipInfo | null>(null)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const refresh = useCallback(() => {
    const root = document.querySelector(VIRTUAL_ROOT_SEL)
    const chatId = getChatId()
    if (chatId !== lastChatId) {
      lastChatId = chatId
      orderedIds.length = 0
      nodeRegistry.clear()
    }
    if (root) {
      root.querySelectorAll(ITEM_SEL).forEach((el) => { injectStarButtonToItem(el) })
    }
    nodeRegistry.forEach((node, id) => {
      if (node.el && !document.body.contains(node.el)) {
        node.el = null
      }
    })
    const currentNodes = orderedIds
      .map((id) => nodeRegistry.get(id))
      .filter((n): n is ConversationNode => Boolean(n))
    const withEl = currentNodes.filter((n) => n.el)
    withEl.sort((a, b) => {
      if (!a.el || !b.el) return 0
      const pos = a.el.compareDocumentPosition(b.el)
      if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return -1
      if (pos & Node.DOCUMENT_POSITION_PRECEDING) return 1
      return 0
    })
    const orderMap = new Map(withEl.map((n, i) => [n.id, i]))
    currentNodes.sort((a, b) => (orderMap.get(a.id) ?? 999) - (orderMap.get(b.id) ?? 999))
    setNodes(currentNodes)
  }, [])

  const debouncedRefresh = useCallback(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(refresh, 400)
  }, [refresh])

  useEffect(() => {
    const t1 = setTimeout(refresh, 1500)
    const t2 = setTimeout(refresh, 4000)
    const t3 = setTimeout(refresh, 8000)
    const observer = new MutationObserver((mutations) => {
      let hasNew = false
      const root = document.querySelector(VIRTUAL_ROOT_SEL)
      for (const m of mutations) {
        for (const n of Array.from(m.addedNodes)) {
          if (n instanceof Element && n.matches(ITEM_SEL)) {
            hasNew = true
            if (root) injectStarButtonToItem(n)
          }
          if (n instanceof Element && n.querySelector(ITEM_SEL)) {
            hasNew = true
            n.querySelectorAll(ITEM_SEL).forEach((el) => injectStarButtonToItem(el))
          }
        }
      }
      if (hasNew) debouncedRefresh()
      else if (document.querySelector(VIRTUAL_ROOT_SEL)) debouncedRefresh()
    })
    observer.observe(document.body, { childList: true, subtree: true })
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
          background: "rgba(255,255,255,0.92)",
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

// ─── 跳转消息监听（含虚拟列表降级：找不到节点时滚动容器） ───────────────────────

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === "SCROLL_TO_QA_ITEM") {
    const el = document.querySelector(`[data-ai-note-id="${message.id as string}"]`)
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" })
      sendResponse({ success: true })
      return true
    }

    const scrollArea = document.querySelector(SCROLL_AREA_SEL) as HTMLElement | null
    if (scrollArea) {
      scrollArea.scrollTo({ top: 0, behavior: "smooth" })
      setTimeout(() => {
        scrollArea.scrollTo({ top: scrollArea.scrollHeight, behavior: "smooth" })
      }, 800)
    }

    sendResponse({ success: false })
    return true
  }
})

export default DeepSeekRoot
