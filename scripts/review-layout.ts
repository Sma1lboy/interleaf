export type Shot = { file: string; width: number; height: number }
const groups: [string, string, string, [string, string][]][] = [
  [
    "float",
    "悬浮按钮",
    "展开、翻译、隐藏与恢复",
    [
      ["sample", "默认位置"],
      ["float-open", "移入展开"],
      ["sample-translated", "双语阅读"],
      ["float-active", "恢复原文"],
      ["sample-hidden", "在本站隐藏后"],
      ["restore", "在本站重新显示"],
      ["hidden-sites", "管理已隐藏的网站"],
    ],
  ],
  [
    "free",
    "免费接口",
    "三个直连接口和可选的本机助手",
    [
      ["free-google", "Google 网页翻译"],
      ["free-mymemory", "MyMemory"],
      ["free-apertium", "Apertium 语言方向"],
      ["free-index", "Bilibili Index"],
    ],
  ],
  [
    "panel",
    "扩展面板",
    "Chrome 工具栏",
    [
      ["main", "主面板"],
      ["page-active", "翻译完成"],
      ["text", "文本翻译"],
      ["pdf-popup", "打开 PDF 时"],
    ],
  ],
  [
    "web",
    "网页与输入",
    "阅读、划词和回填",
    [
      ["translated", "仅译文"],
      ["selection", "划词翻译"],
      ["input-start", "输入原文"],
      ["input", "连按三次空格后"],
    ],
  ],
  [
    "paper",
    "双页 PDF",
    "打开、对照与按页识别",
    [
      ["document", "样例文件"],
      ["empty", "选择本机文件"],
      ["pdf", "左右对照"],
      ["paragraph", "段落详情"],
      ["pdf-confirm", "更换接口后确认"],
      ["scan-limited", "纯文本接口的扫描页提示"],
      ["scan-prompt", "确认识别本页"],
      ["scan", "扫描页译文"],
    ],
  ],
  [
    "media",
    "视频字幕",
    "播放器、外部文件和语音转写",
    [
      ["video-open", "字幕选项"],
      ["cc-active", "已开启 CC"],
      ["import", "导入 VTT 文件"],
      ["audio-popup", "正在转写音频"],
      ["film", "双语字幕"],
      ["speech", "无字幕视频转写"],
    ],
  ],
  [
    "settings",
    "设置",
    "自定义接口、语音与外观",
    [
      ["setup", "OpenAI 兼容接口"],
      ["list", "自定义翻译接口"],
      ["deeplx", "DeepLX 接口"],
      ["transcribe", "转写接口"],
      ["preferences", "输入与外观"],
      ["options", "独立设置页"],
    ],
  ],
  [
    "narrow",
    "窄屏",
    "390 × 844 像素",
    [
      ["read-narrow", "双语网页"],
      ["input-narrow", "输入框回填"],
      ["reader-narrow", "PDF 译文"],
      ["video-narrow", "视频字幕"],
    ],
  ],
]
export function board(meta: Record<string, Shot>) {
  const items: [string, string, string][] = []
  const galleries = groups
    .map(([slug, name, desc, entries]) => {
      const cards = entries
        .map(([key, caption]) => {
          const { width, height } = meta[key]
          const classes = width > 500 ? "rt-wide" : key === "preferences" ? "rt-prefs" : ""
          items.push([key, caption, slug])
          const number = String(items.length).padStart(2, "0")
          return `<figure class="rt-shot ${classes}"><figcaption><span class="rt-number">${number}</span>${caption}</figcaption><button data-picture="${key}" aria-label="放大查看${caption}"><img alt="${caption}" width="${width}" height="${height}" decoding="async"></button></figure>`
        })
        .join("")
      return `<section data-group="${slug}" aria-label="${name}"><div class="rt-title"><h2>${name}</h2><span>${desc}</span></div><div class="rt-grid">${cards}</div></section>`
    })
    .join("")
  const filters =
    `<button data-filter="all" aria-pressed="true">全部 <small>${items.length}</small></button>` +
    groups
      .map(([slug, name]) => `<button data-filter="${slug}" aria-pressed="false">${name}</button>`)
      .join("")
  const icons = { prev: "M15 18 9 12l6-6", next: "m9 18 6-6-6-6", exit: "M6 6l12 12M6 18 18 6" }
  const btn = (key: keyof typeof icons, title: string) =>
    `<button id="rt-${key}" aria-label="${title}" title="${title}"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[key]}"/></svg></button>`
  const modal = `<dialog id="detail" aria-label="查看截图"><div class="rt-viewer"><div id="rt-caption" aria-live="polite"></div><button id="rt-fit" aria-label="切换缩放">放大</button>${btn("prev", "上一张")}${btn("next", "下一张")}${btn("exit", "关闭")}</div><div id="rt-frame"><img alt=""></div></dialog>`
  const pages = `<section id="pages-panel" aria-label="全部界面" hidden><div class="rt-filters"><nav aria-label="筛选界面">${filters}</nav><span>点击截图放大，按 ← → 切换</span></div>${galleries}</section>`
  return { items, pages, modal }
}

export const demoSurface = `
<div class="current">
<figure>
<div class="rt-display">
<button id="zoom" aria-label="放大主画面"><img id="screen" alt=""></button>
<div id="rt-rail">
<button id="hide-rail" aria-label="在本站隐藏" title="在本站隐藏"></button>
<button id="open-panel" aria-label="打开扩展面板" title="打开扩展面板"></button>
<button id="open-captions" aria-label="查看视频字幕" title="查看视频字幕"></button>
<button id="toggle-page" aria-label="切换网页翻译" title="切换网页翻译"></button>
</div>
</div>
<figcaption><span>Chrome 扩展截图 · 可点击放大</span><button id="restore-rail" hidden>恢复悬浮按钮</button><button id="see-all">浏览全部界面 →</button></figcaption>
</figure>
<aside>
<h1 id="heading"></h1><p id="description"></p>
<div class="sample-heading">扩展面板<div class="group"><button aria-pressed="false" id="action">操作</button><button id="free" aria-pressed="true">免费接口</button><button id="config" aria-pressed="false">我的 API</button></div></div>
<div class="panel-frame">
<button id="show-popup" aria-label="放大扩展面板"><img id="popup" alt="扩展面板"></button>
<div id="rt-sources">
<button data-source="google" aria-label="预览 Google"></button>
<button data-source="mymemory" aria-label="预览 MyMemory"></button>
<button data-source="apertium" aria-label="预览 Apertium"></button>
<button data-source="index" aria-label="预览 Bilibili Index"></button>
</div>
<button id="hit-custom" aria-label="切换到我的 API"></button>
<button id="hit-free" aria-label="切换到免费接口"></button>
</div>
<p class="demo-note" id="demo-note"></p>
</aside>
</div>`
