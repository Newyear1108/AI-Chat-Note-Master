import type { PlatformSelectors } from "~config/localConfigs"
import { LOCAL_PLATFORM_CONFIG } from "~config/localConfigs"
import {
  getCachedPlatformConfig,
  getPlatformConfig
} from "~services/configService"
import type { QAItem } from "~types"

export interface PlatformStrategy {
  name: string
  getMessageBlocks(): Element[]
  extractQuestion(block: Element): string
  extractAnswer(block: Element): string
  extractChatTitle(): string
  buildStableId?(question: string, answer: string): string
}

export abstract class BasePlatformStrategy implements PlatformStrategy {
  abstract name: string
  protected abstract answerSelector: string

  getMessageBlocks(): Element[] {
    return Array.from(document.querySelectorAll(this.answerSelector))
  }

  abstract extractQuestion(block: Element): string
  abstract extractAnswer(block: Element): string
  abstract extractChatTitle(): string

  buildStableId(question: string, answer: string): string {
    const normalized = `${question}\n${answer}`.replace(/\s+/g, " ").trim().slice(0, 200)
    let h = 0
    for (let i = 0; i < normalized.length; i++) {
      h = (Math.imul(31, h) + normalized.charCodeAt(i)) | 0
    }
    return `${this.name.toLowerCase()}-${(h >>> 0).toString(36).padStart(7, "0")}`
  }
}

// ─── ChatGPT ────────────────────────────────────────────────────────────────────

const CHATGPT_DEFAULTS = LOCAL_PLATFORM_CONFIG.chatgpt!

export class ChatGPTStrategy extends BasePlatformStrategy {
  name = "ChatGPT"
  protected answerSelector: string
  private allMessagesSelector: string
  private chatTitleSelectors: string

  constructor(config?: PlatformSelectors["chatgpt"]) {
    super()
    const c = config ?? CHATGPT_DEFAULTS
    this.answerSelector = c.answerSelector
    this.allMessagesSelector = c.allMessagesSelector
    this.chatTitleSelectors = c.chatTitleSelectors ?? 'nav a[aria-current="page"], nav a[data-selected="true"]'
  }

  private getAllMessageEls(): Element[] {
    return Array.from(document.querySelectorAll<HTMLElement>(this.allMessagesSelector))
  }

  extractQuestion(block: Element): string {
    const all = this.getAllMessageEls()
    const idx = all.indexOf(block)
    for (let i = idx - 1; i >= 0; i--) {
      const role = all[i].getAttribute("data-message-author-role")
      if (role === "user") return (all[i].textContent ?? "").trim()
    }
    return ""
  }

  extractAnswer(block: Element): string {
    return (block as HTMLElement).innerText.trim()
  }

  extractChatTitle(): string {
    const candidates = document.querySelectorAll<HTMLElement>(this.chatTitleSelectors)
    for (const el of candidates) {
      const text = el.innerText.trim()
      if (text) return text.slice(0, 80)
    }
    const raw = document.title ?? ""
    return raw.replace(/\s*[-–—]\s*ChatGPT\s*$/i, "").trim() || "未命名对话"
  }
}

// ─── Claude ─────────────────────────────────────────────────────────────────────

const CLAUDE_DEFAULTS = LOCAL_PLATFORM_CONFIG.claude!

export class ClaudeStrategy extends BasePlatformStrategy {
  name = "Claude"
  protected answerSelector: string
  private chatTitleSelectors: string

  constructor(config?: PlatformSelectors["claude"]) {
    super()
    const c = config ?? CLAUDE_DEFAULTS
    this.answerSelector = c.answerSelector
    this.chatTitleSelectors = c.chatTitleSelectors ?? 'aside a[aria-current="page"], aside a[data-selected="true"]'
  }

  private isUserMessage(el: Element): boolean {
    const role = (el.getAttribute("data-role") ?? "").toLowerCase()
    if (role === "user") return true
    const testId = (el.getAttribute("data-testid") ?? "").toLowerCase()
    if (testId.includes("user")) return true
    if (testId.includes("assistant") || testId.includes("bot")) return false
    const all = this.getAllMessageEls()
    const idx = all.indexOf(el)
    return idx % 2 === 0
  }

  private getAllMessageEls(): Element[] {
    return Array.from(document.querySelectorAll(this.answerSelector))
  }

  getMessageBlocks(): Element[] {
    return this.getAllMessageEls().filter((el) => !this.isUserMessage(el))
  }

  extractQuestion(block: Element): string {
    const all = this.getAllMessageEls()
    const idx = all.indexOf(block)
    for (let i = idx - 1; i >= 0; i--) {
      if (this.isUserMessage(all[i])) return (all[i] as HTMLElement).innerText.trim()
    }
    return ""
  }

  extractAnswer(block: Element): string {
    return (block as HTMLElement).innerText.trim()
  }

  extractChatTitle(): string {
    const active = document.querySelector<HTMLElement>(this.chatTitleSelectors)
    if (active?.innerText.trim()) return active.innerText.trim().slice(0, 80)
    const raw = document.title ?? ""
    return raw.replace(/\s*[-–—]\s*Claude\s*$/i, "").trim() || "未命名对话"
  }
}

// ─── DeepSeek ───────────────────────────────────────────────────────────────────

const DEEPSEEK_DEFAULTS = LOCAL_PLATFORM_CONFIG.deepseek!

export class DeepSeekStrategy implements PlatformStrategy {
  name = "DeepSeek"
  private virtualRootSelector: string
  private itemSelector: string
  private messageSelector: string
  private chatTitleSelectors: string

  constructor(config?: PlatformSelectors["deepseek"]) {
    const c = config ?? DEEPSEEK_DEFAULTS
    this.virtualRootSelector = c.virtualRootSelector
    this.itemSelector = c.itemSelector
    this.messageSelector = c.messageSelector
    this.chatTitleSelectors = c.chatTitleSelectors ?? 'aside [data-selected="true"], aside [aria-current="page"]'
  }

  private isAssistantItem(itemEl: Element): boolean {
    let el: Element | null = itemEl
    for (let i = 0; i < 8 && el && el !== document.body; i++) {
      const style = (el.getAttribute("style") ?? "").toLowerCase()
      if (style.includes("--assistant")) return true
      el = el.parentElement
    }
    return false
  }

  private getVisibleItems(): Element[] {
    const root = document.querySelector(this.virtualRootSelector)
    if (!root) return []
    return Array.from(root.querySelectorAll(this.itemSelector))
  }

  private getMessageText(itemEl: Element): string {
    const msg = itemEl.querySelector(this.messageSelector) as HTMLElement | null
    return msg?.innerText?.trim() ?? ""
  }

  getMessageBlocks(): Element[] {
    return this.getVisibleItems().filter((el) => this.isAssistantItem(el))
  }

  extractQuestion(block: Element): string {
    const all = this.getVisibleItems()
    const idx = all.indexOf(block)
    for (let i = idx - 1; i >= 0; i--) {
      if (!this.isAssistantItem(all[i])) return this.getMessageText(all[i])
    }
    return ""
  }

  extractAnswer(block: Element): string {
    return this.getMessageText(block)
  }

  extractChatTitle(): string {
    const active = document.querySelector<HTMLElement>(this.chatTitleSelectors)
    if (active?.innerText?.trim()) return active.innerText.trim().slice(0, 80)
    const raw = document.title ?? ""
    return raw.replace(/\s*[-–—]\s*DeepSeek\s*$/i, "").trim() || "未命名对话"
  }

  buildStableId(question: string, answer: string): string {
    const normalized = `${question}\n${answer}`.replace(/\s+/g, " ").trim().slice(0, 200)
    let h = 0
    for (let i = 0; i < normalized.length; i++) {
      h = (Math.imul(31, h) + normalized.charCodeAt(i)) | 0
    }
    return `deepseek-${(h >>> 0).toString(36).padStart(7, "0")}`
  }
}

// ─── 配置加载与检测 ─────────────────────────────────────────────────────────────

/** 初始化时调用，从远程拉取配置并缓存；失败则使用本地配置。建议在 sidepanel 或 background 启动时调用。 */
export async function loadPlatformConfig(): Promise<PlatformSelectors> {
  return getPlatformConfig()
}

/** 根据当前 host 返回对应策略，使用已缓存的配置（若未加载则用本地默认）。 */
export function detectStrategy(): PlatformStrategy | null {
  const config = getCachedPlatformConfig() ?? LOCAL_PLATFORM_CONFIG
  const host = location.hostname

  if (host.includes("chat.openai.com") || host.includes("chatgpt.com")) {
    return new ChatGPTStrategy(config.chatgpt)
  }
  if (host.includes("claude.ai")) {
    return new ClaudeStrategy(config.claude)
  }
  if (host.includes("deepseek.com")) {
    return new DeepSeekStrategy(config.deepseek)
  }
  return null
}

export function scanPageWithStrategy(
  strategy: PlatformStrategy
): Pick<QAItem, "question" | "answer" | "chatTitle">[] {
  const title = strategy.extractChatTitle()
  const blocks = strategy.getMessageBlocks()
  return blocks.map((b) => ({
    question: strategy.extractQuestion(b),
    answer: strategy.extractAnswer(b),
    chatTitle: title
  }))
}
