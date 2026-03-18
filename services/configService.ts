import type { PlatformSelectors } from "~config/localConfigs"
import { LOCAL_PLATFORM_CONFIG } from "~config/localConfigs"

const REMOTE_CONFIG_URL =
  "https://raw.githubusercontent.com/your-username/your-repo/main/config.json"

let cached: PlatformSelectors | null = null

/**
 * 从远程（如 GitHub Raw）拉取平台选择器配置；失败时回退到本地 localConfigs。
 * 插件启动或首次需要配置时调用，结果会缓存在内存中。
 */
export async function getPlatformConfig(): Promise<PlatformSelectors> {
  if (cached) return cached

  try {
    const res = await fetch(REMOTE_CONFIG_URL, {
      cache: "no-store",
      signal: AbortSignal.timeout(8000)
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const json = (await res.json()) as PlatformSelectors
    if (json && typeof json === "object") {
      cached = mergeWithLocal(json)
      return cached
    }
  } catch {
    // 网络失败或解析失败，使用本地配置
  }

  cached = { ...LOCAL_PLATFORM_CONFIG }
  return cached
}

function mergeWithLocal(remote: PlatformSelectors): PlatformSelectors {
  return {
    chatgpt: remote.chatgpt ?? LOCAL_PLATFORM_CONFIG.chatgpt,
    claude: remote.claude ?? LOCAL_PLATFORM_CONFIG.claude,
    deepseek: remote.deepseek ?? LOCAL_PLATFORM_CONFIG.deepseek
  }
}

/** 同步获取已缓存的配置（需先调用 getPlatformConfig 完成加载） */
export function getCachedPlatformConfig(): PlatformSelectors | null {
  return cached
}

/** 清除缓存，下次 getPlatformConfig 会重新拉取（用于测试或强制刷新） */
export function clearPlatformConfigCache(): void {
  cached = null
}
