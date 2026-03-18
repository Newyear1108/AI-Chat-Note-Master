/**
 * 插件安装/更新时执行，严禁在此处调用 storage.clear() 或 storage.remove()。
 * 仅做版本日志与可选的未来数据结构迁移。
 */
chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === chrome.runtime.OnInstalledReason.UPDATE) {
    const version = chrome.runtime.getManifest().version
    console.log("[AI Chat Note Master] 插件已升级，版本号:", version)
    // 此处可添加数据结构升级逻辑，但严禁 clear()
  }
})

export {}
