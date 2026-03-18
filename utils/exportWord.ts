import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  TextRun
} from "docx"

import type { QAItem } from "~types"

function formatDate(ts: number): string {
  return new Date(ts).toLocaleDateString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  })
}

/** 生成分隔线段落 */
function dividerParagraph(): Paragraph {
  return new Paragraph({
    text: "",
    border: {
      bottom: { color: "DDDDDD", size: 6, value: BorderStyle.SINGLE }
    },
    spacing: { before: 100, after: 100 }
  })
}

/**
 * 将选中的 QAItem 列表导出为 Word (.docx) 文件并触发下载。
 * @param items 要导出的问答条目（已由调用方过滤好）
 */
export async function exportToWord(items: QAItem[]): Promise<void> {
  const children: Paragraph[] = []

  // ── 文档大标题 ─────────────────────────────────────────────────────────────
  children.push(
    new Paragraph({
      heading: HeadingLevel.TITLE,
      alignment: AlignmentType.CENTER,
      children: [
        new TextRun({
          text: "AI Chat Notes",
          bold: true,
          size: 52,
          color: "1a1a1a"
        })
      ],
      spacing: { before: 0, after: 700 }
    })
  )

  // ── 遍历每条问答 ────────────────────────────────────────────────────────────
  for (let i = 0; i < items.length; i++) {
    const item = items[i]
    const dateStr = formatDate(item.timestamp)
    const includeQuestion = true // 当前版本默认始终包含
    const includeAnswer = true

    // 元数据（来源 + 时间，灰色小字）
    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: `来源: ${item.platform}   |   时间: ${dateStr}`,
            size: 17,
            color: "999999",
            italics: true
          })
        ],
        spacing: { before: i === 0 ? 0 : 480, after: 80 }
      })
    )

    // 问题段落（加粗）
    if (includeQuestion) {
      children.push(
        new Paragraph({
          children: [
            new TextRun({ text: "[问题]  ", bold: true, size: 22, color: "2563eb" }),
            new TextRun({ text: item.question, bold: true, size: 22, color: "1a1a1a" })
          ],
          spacing: { before: 60, after: 140 }
        })
      )
    }

    // 回答段落（常规字体，支持多行换行）
    if (includeAnswer) {
      const answerLines = item.answer.split("\n").filter(Boolean)
      if (answerLines.length === 0) answerLines.push(item.answer)

      for (let j = 0; j < answerLines.length; j++) {
        children.push(
          new Paragraph({
            children: [new TextRun({ text: answerLines[j], size: 21, color: "333333" })],
            spacing: { before: j === 0 ? 0 : 60, after: j === answerLines.length - 1 ? 160 : 60 }
          })
        )
      }
    }

    // 分隔线（最后一条不加）
    if (i < items.length - 1) {
      children.push(dividerParagraph())
    }
  }

  // ── 生成文档并下载 ──────────────────────────────────────────────────────────
  const doc = new Document({
    creator: "AI Chat Note Master",
    title: "AI Chat Notes",
    description: "Exported from AI Chat Note Master Chrome Extension",
    sections: [
      {
        properties: {
          page: {
            margin: { top: 1440, bottom: 1440, left: 1800, right: 1800 }
          }
        },
        children
      }
    ]
  })

  const blob = await Packer.toBlob(doc)
  const dateTag = new Date().toISOString().slice(0, 10).replace(/-/g, "")
  const filename = `AI_Notes_Export_${dateTag}.docx`

  // chrome.downloads 是扩展页面最可靠的下载方式
  const url = URL.createObjectURL(blob)
  chrome.downloads.download({ url, filename, saveAs: false }, () => {
    URL.revokeObjectURL(url)
    if (chrome.runtime.lastError) {
      // 降级：手动创建 anchor 触发下载
      const a = document.createElement("a")
      a.href = URL.createObjectURL(blob)
      a.download = filename
      a.style.display = "none"
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
    }
  })
}
