/**
 * 各平台适配配置（仅作文档参考，真实逻辑在各 contents/*.tsx 中实现）
 */
export const PLATFORMS = {
  Gemini: {
    matches: ["https://gemini.google.com/*"],
    platform: "Gemini",
    /** 用户问题容器 */
    questionSel: "user-query",
    /** AI 回答容器 */
    answerSel: "model-response",
    /** 聊天标题：通过 URL convId 匹配侧边栏 <a> href */
    titleStrategy: "url-href-match"
  },
  Doubao: {
    matches: ["https://www.doubao.com/*"],
    platform: "豆包",
    /** 消息内容（用户/AI 共用） */
    messageSel: 'div[data-testid="message_text_content"]',
    /** 当前激活对话的标题 */
    activeChatSel: 'a[aria-current="page"] span[data-testid="chat_list_item_title"]',
    titleStrategy: "active-chat-selector"
  },
  ChatGPT: {
    matches: ["https://chat.openai.com/*"],
    platform: "ChatGPT",
    /** ChatGPT 消息块（根据 data-message-author-role 区分 user / assistant） */
    messageSel: 'div[data-message-author-role]',
    titleStrategy: "nav-active-link"
  },
  Claude: {
    matches: ["https://claude.ai/*"],
    platform: "Claude",
    /** Claude 消息内容容器 */
    messageSel: 'div[data-testid="message_text_content"]',
    titleStrategy: "sidebar-active-link"
  }
} as const
