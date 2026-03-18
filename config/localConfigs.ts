/**
 * 本地平台选择器配置（远程拉取失败时的 Fallback）。
 * 远程 JSON 结构需与此类型一致，便于网页改版时只更新 GitHub 上的 config.json。
 */
export interface PlatformSelectors {
  chatgpt?: {
    answerSelector: string
    allMessagesSelector: string
    chatTitleSelectors?: string
  }
  claude?: {
    answerSelector: string
    chatTitleSelectors?: string
  }
  deepseek?: {
    virtualRootSelector: string
    itemSelector: string
    messageSelector: string
    chatTitleSelectors?: string
  }
}

export const LOCAL_PLATFORM_CONFIG: PlatformSelectors = {
  chatgpt: {
    answerSelector: 'div[data-message-author-role="assistant"]',
    allMessagesSelector: 'div[data-message-author-role]',
    chatTitleSelectors: 'nav a[aria-current="page"], nav a[data-selected="true"]'
  },
  claude: {
    answerSelector: 'div[data-testid="message_text_content"]',
    chatTitleSelectors: 'aside a[aria-current="page"], aside a[data-selected="true"]'
  },
  deepseek: {
    virtualRootSelector: "div.ds-virtual-list-visible-items",
    itemSelector: 'div[data-virtual-list-item-key]',
    messageSelector: ".ds-message",
    chatTitleSelectors: 'aside [data-selected="true"], aside [aria-current="page"]'
  }
}
