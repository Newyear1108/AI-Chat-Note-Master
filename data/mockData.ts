import type { QAItem } from "~types"

export const MOCK_DATA: QAItem[] = [
  {
    id: "mock-1",
    platform: "Gemini",
    question: "ADS1294R 的 SPI 初始化顺序是什么？",
    answer:
      "ADS1294R 上电后需先等待 tPOR（约 2^18 个 f_CLK 周期），拉低 /PWDN 和 /RESET，之后拉高。通过 SPI 发送 SDATAC 停止连续读取，再依次配置 CONFIG1（采样率）、CONFIG2（内部参考）、CH1SET~CH8SET（增益和输入源）等寄存器，最后发送 START 命令开始转换。",
    isStarred: true,
    timestamp: Date.now() - 1000 * 60 * 15,
    chatId: "chat-ads",
    chatTitle: "ADS1294R 初始化代码详解"
  },
  {
    id: "mock-2",
    platform: "Gemini",
    question: "ADS1294R CONFIG1 寄存器各位含义？",
    answer:
      "CONFIG1 (地址 0x01)：bit7 为 DAISY_EN（菊链使能），bit6 为 CLK_EN（时钟输出），bits2:0 为 DR[2:0] 设置输出数据速率，从 250 SPS (110) 到 32k SPS (000)。默认值 0x06 对应 250 SPS，内部振荡器 2.048 MHz。",
    isStarred: false,
    timestamp: Date.now() - 1000 * 60 * 20,
    chatId: "chat-ads",
    chatTitle: "ADS1294R 初始化代码详解"
  },
  {
    id: "mock-3",
    platform: "Gemini",
    question: "柔性织物电路如何实现导电线路的防断裂设计？",
    answer:
      "主要有三种策略：① 蛇形走线（serpentine routing），通过弯曲路径吸收形变，可承受 30% 以上拉伸；② 刺绣导电线，利用缝线的松弛余量；③ 岛桥结构（island-bridge），功能器件置于刚性【岛】上，互连为可拉伸【桥】。银纳米线涂层布料也是常见方案，方阻可低至 0.5 Ω/sq。",
    isStarred: true,
    timestamp: Date.now() - 1000 * 60 * 60 * 3,
    chatId: "chat-fabric",
    chatTitle: "柔性织物电路设计方案"
  },
  {
    id: "mock-4",
    platform: "豆包",
    question: "柔性基底材料 TPU 和 PDMS 有什么区别？",
    answer:
      "TPU（热塑性聚氨酯）可热压成膜、激光切割，杨氏模量约 10-50 MPa，生物相容性好，适合可穿戴设备量产。PDMS（聚二甲基硅氧烷）通过浇铸固化，模量 1-3 MPa，更柔软透明，透气性好，常用于微流控和贴皮传感器原型，但批量加工困难。",
    isStarred: false,
    timestamp: Date.now() - 1000 * 60 * 60 * 4,
    chatId: "chat-fabric",
    chatTitle: "柔性织物电路设计方案"
  },
  {
    id: "mock-5",
    platform: "Gemini",
    question: "什么是 React Server Components？它与传统 CSR 有何区别？",
    answer:
      "React Server Components（RSC）是在服务器端渲染的组件模型，不会将组件逻辑打包到客户端 bundle，可直接访问服务器资源（数据库、文件系统），显著减少客户端 JS 体积，提升首屏加载性能。传统 CSR 所有逻辑均在浏览器执行。",
    isStarred: true,
    timestamp: Date.now() - 1000 * 60 * 60 * 24,
    chatId: "chat-react",
    chatTitle: "React 架构深度解析"
  },
  {
    id: "mock-6",
    platform: "ChatGPT",
    question: "TypeScript 中 type 和 interface 有什么本质区别？",
    answer:
      "interface 只能描述对象结构，支持声明合并和类实现。type 更灵活，可表示联合类型、交叉类型、原始类型别名等，但不支持声明合并。一般推荐：对象结构优先用 interface，其他情况用 type。",
    isStarred: false,
    timestamp: Date.now() - 1000 * 60 * 60 * 48,
    chatId: "chat-react",
    chatTitle: "React 架构深度解析"
  },
  {
    id: "mock-7",
    platform: "Claude",
    question: "如何在 Chrome 插件中实现跨页面的状态持久化？",
    answer:
      "使用 chrome.storage.local（最多 10MB，仅本地）或 chrome.storage.sync（最多 100KB，跨设备同步）API。通过 Plasmo 框架的 @plasmohq/storage 库，可使用 React hooks 简化状态管理。",
    isStarred: false,
    timestamp: Date.now() - 1000 * 60 * 60 * 72
  }
]
