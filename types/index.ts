export interface QAItem {
  id: string
  platform: string
  question: string
  answer: string
  isStarred: boolean
  timestamp: number
  chatId?: string
  chatTitle?: string
}
