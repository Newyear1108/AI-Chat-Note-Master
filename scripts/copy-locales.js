const fs = require("fs")
const path = require("path")

const root = path.resolve(__dirname, "..")
// 优先使用 assets/_locales，与 Plasmo 构建产物一致
const assetsLocales = path.join(root, "assets", "_locales")
const rootLocales = path.join(root, "_locales")
const localesSrc = fs.existsSync(assetsLocales) ? assetsLocales : rootLocales
const buildDirs = [
  path.join(root, "build", "chrome-mv3-dev"),
  path.join(root, "build", "chrome-mv3-prod")
]

if (!fs.existsSync(localesSrc)) {
  console.warn("[copy-locales] assets/_locales and _locales not found, skip.")
  process.exit(0)
}

for (const dir of buildDirs) {
  if (!fs.existsSync(dir)) continue
  const dest = path.join(dir, "_locales")
  fs.cpSync(localesSrc, dest, { recursive: true })
  console.log("[copy-locales] copied _locales ->", dest)
}
