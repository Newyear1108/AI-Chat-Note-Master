import { Storage } from "@plasmohq/storage"
import { useStorage } from "@plasmohq/storage/hook"
import type { PlasmoCSConfig, PlasmoGetStyle } from "plasmo"
import { useCallback, useEffect, useRef, useState } from "react"

import type { QAItem } from "~types"

// ─── Plasmo Config ────────────────────────────────────────────────────────────

export const config: PlasmoCSConfig = {
  matches: ["https://gemini.google.com/*"],
  run_at: "document_idle"
}

// Shadow DOM 样式（仅用于 Minimap / Toast，完全隔离宿主页面样式）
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

// ─── Storage（local area，无单条 8KB 限制） ───────────────────────────────────

const storage = new Storage({ area: "local" })

// ─── DOM Selectors ────────────────────────────────────────────────────────────

// 以用户提问为锚点（星标注入在问题下方）
const QUESTION_SEL = "user-query"
const ANSWER_SEL = "model-response"

const Q_TEXT_SELS = [".query-text-container", ".query-text", "[data-query-text]", "p"]
const A_TEXT_SELS = [
  ".response-container .markdown",
  ".model-response-text .markdown",
  ".markdown",
  ".response-content",
  "[data-response]"
]

// ─── Types ────────────────────────────────────────────────────────────────────

type ConversationNode = { el: Element; id: string; question: string }

// ─── Module-level Registry ────────────────────────────────────────────────────

const nodeRegistry = new Map<string, ConversationNode>()
const processedEls = new WeakSet<Element>()

// ─── Utilities ────────────────────────────────────────────────────────────────

function extractText(root: Element, selectors: string[]): string {
  for (const sel of selectors) {
    const el = root.querySelector(sel)
    if (el?.textContent?.trim()) return el.textContent.trim()
  }
  return root.textContent?.trim().slice(0, 800) ?? ""
}

/**
 * 去除 Gemini 在用户消息前自动添加的"你说"/"You said"前缀标签。
 * 这些标签是 UI 展示文字，不属于用户实际提问内容。
 */
function cleanQuestion(text: string): string {
  return text
    .replace(/^你说[：:]\s*/u, "")
    .replace(/^你说\s+/u, "")
    .replace(/^You\s+said[：:]\s*/i, "")
    .replace(/^You\s+said\s+/i, "")
    .trim()
}

/**
 * 根据问题文本生成稳定的 ID（跨页面刷新保持一致），
 * 使得已保存的记录在重新打开页面后仍能正确高亮金点。
 */
function stableId(questionText: string): string {
  const normalized = questionText.replace(/\s+/g, " ").trim().slice(0, 200)
  let h = 0
  for (let i = 0; i < normalized.length; i++) {
    h = (Math.imul(31, h) + normalized.charCodeAt(i)) | 0
  }
  return `gemini-${(h >>> 0).toString(36).padStart(7, "0")}`
}

/** 从问题元素向后搜索对应的 model-response */
function findAnswer(questionEl: Element): Element | null {
  let next = questionEl.nextElementSibling
  while (next) {
    if (next.matches(ANSWER_SEL)) return next
    const a = next.querySelector(ANSWER_SEL)
    if (a) return a
    if (next.matches(QUESTION_SEL)) break
    next = next.nextElementSibling
  }
  let parent = questionEl.parentElement
  for (let d = 0; d < 5 && parent && parent !== document.body; d++) {
    let sib = parent.nextElementSibling
    while (sib) {
      if (sib.matches(ANSWER_SEL)) return sib
      const a = sib.querySelector(ANSWER_SEL)
      if (a) return a
      sib = sib.nextElementSibling
    }
    parent = parent.parentElement
  }
  return null
}

// --- 聊天标题抓取 ---

function getChatTitle(): string {
  // 优先：通过 URL 对话 ID 精确匹配侧边栏 <a> 链接
  const convId = location.pathname.split("/app/")[1]?.split("?")[0]
  if (convId) {
    const el = document.querySelector<HTMLElement>(`a[href*="${convId}"]`)
    const text = el?.textContent?.trim()
    if (text) return text.slice(0, 60)
  }
  // 降级：找带 selected class 的 conversation 链接
  const sel = document.querySelector<HTMLElement>("a.conversation.selected")
  if (sel?.textContent?.trim()) return sel.textContent.trim().slice(0, 60)

  return "未命名对话"
}

// ─── 星标 SVG ─────────────────────────────────────────────────────────────────

const STAR_FILLED_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="17" height="17" fill="#f59e0b"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>`
const STAR_OUTLINE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="rgba(100,116,139,0.85)" stroke-width="1.8" stroke-linejoin="round"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>`

// ─── 星标按钮（注入到宿主 DOM，插在问题气泡下方） ───────────────────────────────

async function injectStarButton(questionEl: Element): Promise<void> {
  if (processedEls.has(questionEl)) return
  processedEls.add(questionEl)

  const rawQuestion = extractText(questionEl, Q_TEXT_SELS)
  const question = cleanQuestion(rawQuestion)
  const id = stableId(question)
  nodeRegistry.set(id, { el: questionEl, id, question: question.slice(0, 100) })

  // 给宿主元素挂 ID，供 scrollIntoView 精确定位
  questionEl.setAttribute("data-ai-note-id", id)

  // ── 外层行容器（插入在 user-query 末尾，正常文档流，不覆盖文字） ──
  const row = document.createElement("div")
  row.setAttribute("data-ai-note-injected", "true")
  row.style.cssText = `
    all: unset;
    display: flex !important;
    justify-content: flex-end !important;
    padding: 6px 10px 2px !important;
    margin-top: 2px !important;
  `

  // ── 按钮容器（相对定位，用于 tooltip absolute 定位） ──
  const btnWrap = document.createElement("div")
  btnWrap.style.cssText = `
    all: unset;
    position: relative !important;
    display: inline-flex !important;
  `

  // ── 圆形玻璃拟态按钮 ──
  const btn = document.createElement("button")
  btn.setAttribute("data-ai-note-btn", id)

  const baseCSS = `
    all: unset;
    display: inline-flex !important;
    align-items: center !important;
    justify-content: center !important;
    width: 34px !important;
    height: 34px !important;
    border-radius: 50% !important;
    cursor: pointer !important;
    background: rgba(255,255,255,0.38) !important;
    backdrop-filter: blur(12px) !important;
    -webkit-backdrop-filter: blur(12px) !important;
    border: 1px solid rgba(255,255,255,0.28) !important;
    box-shadow: 0 2px 10px rgba(0,0,0,0.08), inset 0 1px 0 rgba(255,255,255,0.55) !important;
    transition: transform 0.2s cubic-bezier(0.34,1.56,0.64,1), background 0.15s !important;
  `
  const savedCSS = `background: rgba(254,243,199,0.55) !important; border-color: rgba(251,191,36,0.4) !important;`

  let isSaved = false

  const applyStyle = (saved: boolean) => {
    isSaved = saved
    btn.style.cssText = baseCSS + (saved ? savedCSS : "")
    btn.innerHTML = saved ? STAR_FILLED_SVG : STAR_OUTLINE_SVG
  }

  const savedItems = (await storage.get<QAItem[]>("qa-items")) ?? []
  applyStyle(savedItems.some((i) => i.id === id))

  // ── 气泡 Tooltip（absolute 在按钮下方，指向按钮） ──
  const tooltip = document.createElement("div")
  tooltip.setAttribute("data-ai-note-injected", "true")
  tooltip.style.cssText = `
    all: unset;
    position: absolute !important;
    top: calc(100% + 9px) !important;
    left: 50% !important;
    transform: translateX(-50%) !important;
    background: rgba(17,24,39,0.88) !important;
    color: #f3f4f6 !important;
    padding: 6px 11px !important;
    border-radius: 9px !important;
    font-size: 12px !important;
    font-family: system-ui, -apple-system, sans-serif !important;
    white-space: nowrap !important;
    pointer-events: none !important;
    z-index: 10000 !important;
    box-shadow: 0 4px 14px rgba(0,0,0,0.2) !important;
    letter-spacing: 0.01em !important;
  `

  const arrow = document.createElement("div")
  arrow.style.cssText = `
    all: unset;
    position: absolute !important;
    top: -5px !important;
    left: 50% !important;
    transform: translateX(-50%) !important;
    width: 0 !important;
    height: 0 !important;
    border-left: 5px solid transparent !important;
    border-right: 5px solid transparent !important;
    border-bottom: 5px solid rgba(17,24,39,0.88) !important;
  `
  tooltip.appendChild(arrow)

  const updateTooltip = (saved: boolean) => {
    const children = Array.from(tooltip.childNodes)
    children.forEach((c) => { if (c !== arrow) c.remove() })
    tooltip.appendChild(document.createTextNode(saved ? "点击取消保存" : "保存到 AI Chat Note Master"))
  }
  updateTooltip(isSaved)

  btn.addEventListener("mouseenter", () => {
    btn.style.cssText = baseCSS + (isSaved ? savedCSS : "") + `transform: scale(1.14) !important;`
    btnWrap.appendChild(tooltip)
  })
  btn.addEventListener("mouseleave", () => {
    applyStyle(isSaved)
    tooltip.remove()
  })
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
      const answerEl = findAnswer(questionEl)
      const newItem: QAItem = {
        id,
        platform: "Gemini",
        question: cleanQuestion(question).slice(0, 500),
        answer: answerEl ? extractText(answerEl, A_TEXT_SELS).slice(0, 3000) : "",
        isStarred: true,
        timestamp: Date.now(),
        chatTitle: getChatTitle(),
        chatId: location.pathname.split("/app/")[1]?.split("?")[0]
      }
      await storage.set("qa-items", [newItem, ...items])
      applyStyle(true)
      updateTooltip(true)
      window.dispatchEvent(new CustomEvent("ai-note-saved"))
    }
  })

  btnWrap.appendChild(btn)
  row.appendChild(btnWrap)
  questionEl.appendChild(row)
}

// ─── Toast Component ──────────────────────────────────────────────────────────

interface ToastProps {
  message: string
  icon?: string
  /** 仅"保存成功"类型的 Toast 显示"不再提示"按钮 */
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
    timerRef.current = setTimeout(() => {
      if (!hoveredRef.current) dismiss()
    }, 2200)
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
    display: "inline-flex",
    alignItems: "center",
    padding: "6px 14px",
    borderRadius: "20px",
    fontSize: "12px",
    fontWeight: 500,
    cursor: "pointer",
    lineHeight: 1.4,
    transition: "background 0.15s, transform 0.1s"
  }

  return (
    <div
      className={leaving ? "ai-toast-leave" : "ai-toast-enter"}
      onMouseEnter={() => { hoveredRef.current = true; if (timerRef.current) clearTimeout(timerRef.current) }}
      onMouseLeave={() => { hoveredRef.current = false; startTimer() }}
      style={{
        position: "fixed",
        bottom: "32px",
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: 2147483647,
        display: "flex",
        alignItems: "center",
        gap: "14px",
        padding: "14px 18px 14px 20px",
        background: "rgba(255,255,255,0.58)",
        backdropFilter: "blur(20px)",
        WebkitBackdropFilter: "blur(20px)",
        border: "1px solid rgba(255,255,255,0.4)",
        borderRadius: "22px",
        boxShadow: "0 10px 40px rgba(0,0,0,0.14), inset 0 1px 0 rgba(255,255,255,0.75)",
        fontFamily: "system-ui, -apple-system, sans-serif",
        whiteSpace: "nowrap"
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
      onClick={() => node.el.scrollIntoView({ behavior: "smooth", block: "start" })}>
      {/* 时间轴连线 */}
      <div style={{
        position: "absolute", right: "6px", top: 0, bottom: 0,
        width: "1px",
        background: starred ? "rgba(245,158,11,0.4)" : "rgba(0,0,0,0.1)",
      }} />
      {/* 圆点 */}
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

// ─── Minimap 主组件 ───────────────────────────────────────────────────────────

interface ToastState {
  message: string
  icon?: string
  showNeverShow?: boolean
}

function GeminiMinimap() {
  const [storedItems] = useStorage<QAItem[]>({ key: "qa-items", instance: storage })
  const [nodes, setNodes] = useState<ConversationNode[]>([])
  const [toast, setToast] = useState<ToastState | null>(null)

  // 从父组件管理 tooltip state，避免 overflow 容器截断
  const [tooltip, setTooltip] = useState<TooltipInfo | null>(null)

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const refresh = useCallback(() => {
    document.querySelectorAll(QUESTION_SEL).forEach((el) => { injectStarButton(el) })

    // 只保留当前 DOM 中实际存在的节点，清理 SPA 导航遗留的历史对话条目
    const currentNodes: ConversationNode[] = []
    nodeRegistry.forEach((node, id) => {
      if (document.body.contains(node.el)) {
        currentNodes.push(node)
      } else {
        nodeRegistry.delete(id)
      }
    })

    // 按 DOM 在页面中的实际顺序排序（从上到下），消除异步注入导致的乱序
    currentNodes.sort((a, b) => {
      const pos = a.el.compareDocumentPosition(b.el)
      if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return -1  // a 在 b 前面
      if (pos & Node.DOCUMENT_POSITION_PRECEDING) return 1   // a 在 b 后面
      return 0
    })

    setNodes(currentNodes)
  }, [])

  const debouncedRefresh = useCallback(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(refresh, 400)
  }, [refresh])

  useEffect(() => {
    const initTimer = setTimeout(refresh, 1500)
    const observer = new MutationObserver((mutations) => {
      const hasExternal = mutations.some((m) =>
        [...m.addedNodes].some(
          (n) =>
            n instanceof Element &&
            !n.hasAttribute("data-ai-note-injected") &&
            !(n as Element).closest("[data-ai-note-injected]")
        )
      )
      if (hasExternal) debouncedRefresh()
    })
    observer.observe(document.body, { childList: true, subtree: true })
    return () => {
      observer.disconnect()
      clearTimeout(initTimer)
      if (debounceRef.current) clearTimeout(debounceRef.current)
    }
  }, [refresh, debouncedRefresh])

  // 监听星标保存事件
  useEffect(() => {
    const handler = async () => {
      const hide = await storage.get<boolean>("hideSaveToast")
      if (!hide) {
        setToast({ message: "Prompt 及回答已保存", icon: "⭐", showNeverShow: true })
      }
    }
    window.addEventListener("ai-note-saved", handler)
    return () => window.removeEventListener("ai-note-saved", handler)
  }, [])

  const starredCount = storedItems?.filter((i) => i.platform === "Gemini").length ?? 0

  return (
    <>
      {/* Toast（泛化，支持多种消息类型） */}
      {toast && (
        <Toast
          message={toast.message}
          icon={toast.icon}
          showNeverShow={toast.showNeverShow}
          onClose={() => setToast(null)}
        />
      )}

      {/* Tooltip（渲染在 overflow 容器外部，完全不受截断影响） */}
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
          {/* 右侧箭头 */}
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

      {/* Minimap */}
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
          {/* 内容（限高可滚动区域） */}
          <div style={{ padding: "14px 12px 12px", maxHeight: "62vh", overflowY: "auto", overflowX: "visible" }}>
            {/* 标题 */}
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

            {/* 统计 */}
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

// ─── 跳转消息监听（模块级） ──────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === "SCROLL_TO_QA_ITEM") {
    const targetId = message.id as string
    const el = document.querySelector(`[data-ai-note-id="${targetId}"]`)
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" })
      sendResponse({ success: true })
      return true
    }
    sendResponse({ success: false })
    return true
  }
})

export default GeminiMinimap
