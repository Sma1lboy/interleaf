# Chrome Web Store 上架与审核资料

上传前运行一条命令生成全部安装包与商店图片素材：

```sh
npm run release:cws
```

产物在 `artifacts/chrome-web-store/`：

- `interleaf-0.2.0-cws.zip`（直接上传到 Chrome Web Store 开发者后台的扩展包）
- `interleaf-0.2.0-cws.zip.sha256`
- `icon-128.png`（`128 × 128` 商店图标）
- `01-bilingual-webpage-1280x800.png` ～ `05-input-and-dark-mode-1280x800.png`（5 张 `1280 × 800` 无透明通道 24-bit PNG 截图）
- `promo-small-440x280.png`（`440 × 280` 小型宣传图）
- `promo-marquee-1400x560.png`（`1400 × 560` 横幅宣传图）

---

## 1. 商店商品详情（Store Listing）

- **类别 / Category**：工作效率（Productivity）
- **语言 / Languages**：`en`（默认）+ `zh_CN` + `zh_TW` + `ja` + `ko`（扩展界面跟随浏览器：中文浏览器显示中文，其他显示英文。manifest 已内置 5 套 `_locales`，扩展内支持 31 种语言互译）
- **官网 / Homepage URL**：`https://github.com/Sma1lboy/interleaf`
- **支持页 / Support URL**：`https://github.com/Sma1lboy/interleaf/issues`
- **隐私政策链接 / Privacy Policy URL**：`https://github.com/Sma1lboy/interleaf/blob/main/docs/privacy.md`（推送到公开仓库 `main` 分支后即可直接访问）

### 中文（简体）简介（≤132 字，共 56 字）

```text
支持 31 种语言互译。用免费接口或自己的 API 翻译网页、输入框、双页 PDF 和视频字幕，点击右侧按钮即可对照阅读。
```

### 中文（简体）详细说明

```text
看各国网页、读多语种 PDF、写外语邮件或者看外语视频时，不需要切来切去复制粘贴。Interleaf 支持 31 种语言自由互译（涵盖简繁中文、英语、日语、韩语、法语、德语、西班牙语、俄语、阿拉伯语、希伯来语、泰语、越南语等，并原生适配阿拉伯语/希伯来语/波斯语等 RTL 从右到左排版），把译文直接排在原文旁边，用完点一下就能恢复原文。

支持四种常用场景：
1. 网页双语对照：点击网页右侧的悬浮按钮（或按 Alt+Shift+A），每一段译文会排在原段下方，支持随时在「双语」和「仅译文」之间切换，也支持选中任意文字右键翻译。
2. 多语言输入框原位翻译：在网页评论框、聊天框或邮件里写完一段话，快速连按三次空格即可原位替换成你指定的任意目标语言（支持智能反向或固定目标语种），支持直接撤销；不会触碰密码框和验证码输入框。
3. 双页 PDF 对照阅读：拖入本地 PDF 或直接打开网页 PDF，左侧保留原页，右侧显示译文，滚动和缩放同步，点选任意段落会用连线标出对应译文。遇到扫描件时支持按页确认调用你自己的识图模型。
4. 视频双语字幕：默认关闭，不打扰 Netflix、HBO 或各视频平台自带的字幕。需要时在扩展里打开「视频字幕」（或按 Alt+Shift+C），支持读取播放器字幕轨、导入 SRT/VTT 字幕文件，或手动开启标签页音频转写。

自由选择翻译接口：
- 内置免密钥免费接口：Google、MyMemory、Apertium 等，点选保存就能直接用。
- 支持你自己的 API：OpenAI 兼容接口（/chat/completions、/responses、/messages）、自定义翻译列表接口、DeepLX，以及本机运行的 Ollama / LM Studio。
- 没有会员墙、没有广告、没有统计上报，API Key 仅保存在 Chrome 本机扩展存储中。
```

### English Summary (≤132 chars, 124 chars)

```text
Bilingual reading across 31 languages for webpages, inputs, side-by-side PDFs, and video subtitles with free or custom APIs.
```

### English Detailed Description

```text
Read articles in any language, browse foreign PDFs, draft multilingual replies, or watch videos without switching tabs to copy and paste. Interleaf translates across 31 languages (including English, Chinese, Japanese, Korean, French, German, Spanish, Italian, Portuguese, Russian, Arabic, Hebrew, Thai, Vietnamese, and more — with native RTL text direction support), placing translations right next to the original text and restoring the page in one click.

Four everyday workflows in one lightweight extension:
1. Bilingual webpage reading: Click the edge-docked button on the right (or press Alt+Shift+A) to add translations below each paragraph. Switch instantly between Bilingual and Translation-only modes, or right-click selected text to translate in a floating card.
2. Multilingual in-place input translation: Type in any standard text field, press Space three times, and Interleaf replaces your draft in your chosen target language (smart reverse or any fixed language among 31 languages) with one-click Undo. Password and OTP fields are automatically skipped.
3. Side-by-side PDF reader: Open an online PDF or drop a local file to read the original page on the left and its translation on the right with synced scrolling, synced zoom, and linked paragraph highlighting. Scanned image pages can be translated page-by-page using your own vision-capable API.
4. On-demand video bilingual subtitles: Off by default so it never interferes with platforms that already have subtitles you prefer. Turn it on when needed (Alt+Shift+C) to translate native caption tracks, load local SRT/VTT files, or optionally transcribe tab audio with your own Whisper-compatible endpoint.

Bring your own API or start with free endpoints:
- Keyless free endpoints included: Google, MyMemory, and Apertium (explicitly chosen and saved by you).
- Full custom API support: OpenAI-compatible endpoints (/chat/completions, /responses, /messages), custom JSON list endpoints, DeepLX, and local servers such as Ollama or LM Studio.
- No paywalls, no ads, no analytics, and no developer proxy. Your API keys stay in Chrome local extension storage.
```

---

## 2. 隐私与权限说明（Privacy Practices — 审核表直接复制）

### Single Purpose Description（单一用途说明）

```text
Interleaf translates webpages, selected text, input box drafts, PDF documents, and video subtitles into the user's chosen language using either a user-selected keyless translation endpoint or the user's own translation/transcription API.
```

### Permission Justifications（逐项权限说明）

- **`storage`**：
  ```text
  Stores user preferences (language pair, theme, display mode, floating button vertical position, per-site hidden list) and user-configured API endpoint/key in chrome.storage.local with TRUSTED_CONTEXTS access level.
  ```
- **`contextMenus`**：
  ```text
  Adds a right-click context menu item so users can translate highlighted text on a webpage into a floating card.
  ```
- **`activeTab`**：
  ```text
  Accesses the active tab when the user clicks the toolbar icon, keyboard shortcut, or context menu to read tab metadata, translate the current page/selection, or open an online PDF in the side-by-side reader.
  ```
- **`scripting`**：
  ```text
  Injects the translation engine on demand into frames or tabs opened before installation when the user explicitly initiates translation or video subtitles.
  ```
- **`offscreen`**：
  ```text
  Creates an offscreen audio document only when the user explicitly clicks "Transcribe tab audio" so the extension can play back the captured tab stream while encoding 16 kHz mono WAV chunks for the user's transcription endpoint.
  ```
- **`tabCapture`**：
  ```text
  Captures audio from the active tab solely when the user explicitly clicks "Transcribe tab audio" on a video without captions. Never records the microphone and stops immediately when the user clicks Stop or leaves the tab.
  ```
- **`host_permissions` (`http://127.0.0.1/*`, `http://localhost/*`)**：
  ```text
  Allows users to connect directly to local translation or transcription servers running on their own machine (such as Ollama, LM Studio, or local Whisper/Index helpers) without repeated origin prompts.
  ```
- **`optional_host_permissions` (`https://*/*`, `http://*/*`)**：
  ```text
  Requested dynamically only for the specific origin of a custom remote translation or speech transcription API URL that the user enters and saves in Settings, or to fetch an online PDF the user chooses to open in the side-by-side reader.
  ```
- **Content scripts on `http://*/*` and `https://*/*`**：
  ```text
  Runs a lightweight idle script to render the optional edge-docked translate button and listen for the user's triple-space input shortcut or extension commands on arbitrary websites. No page text is read or transmitted until the user triggers translation.
  ```
- **Remote code（是否使用远程代码）**：选择 **No, I am not using Remote code**。
  ```text
  All JavaScript, CSS, SVG icons, and PDF.js renderer/worker bundles are packaged locally inside the extension ZIP. The extension never loads or executes remote scripts.
  ```

### Data Usage Checkboxes（数据使用勾选）

在 Chrome Web Store「隐私权做法 / Privacy practices」中：

- **Website content（网站内容）**：勾选（仅在用户主动触发翻译时把待译文本或单页 PDF 图像发往用户选定的翻译接口）。
- 其余类型（个人身份信息、健康、财务、认证信息、位置、浏览历史等）：**不勾选**。
- 底部三项合规声明全部勾选：
  - 不向第三方出售数据
  - 不用于与核心功能无关的用途
  - 不用于信用评估或借贷

---

## 3. 给审核人员的测试说明（Instructions for Reviewers）

可填在后台「审核备注 / Notes for reviewer」中，帮助审核员在 15 秒内完成测试：

```text
How to test without an API key:
1. Open any English webpage (e.g., https://en.wikipedia.org/wiki/Train).
2. Click the Interleaf toolbar icon (or the floating button on the right edge).
3. In Settings, switch to "Free" (免费接口), select "Google", and click "Save" (保存).
4. Click "Translate page" (翻译网页) or the right-edge floating button to toggle bilingual translation and restore original text.
5. Click "Dual PDF" (双页 PDF) to open the local side-by-side PDF reader and drop any PDF file.
6. Video subtitles are off by default; on a page with a captioned HTML5/YouTube video, toggle "Video subtitles" (视频字幕) on to preview bilingual captions.
```

---

## 4. 上架前最终检查清单

1. 将 `design-system` 合入 `main` 并推送到 GitHub 公开仓库，确认 `https://github.com/Sma1lboy/interleaf/blob/main/docs/privacy.md` 可公开访问（HTTP 200）。
2. 运行 `npm run verify && npm run release:cws`，确认全部单元测试、E2E 测试、打包检查和素材尺寸校验通过。
3. 在 [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole) 上传 `artifacts/chrome-web-store/interleaf-0.2.0-cws.zip`。
4. 按本页第 1～3 节填写中英文商品详情、权限说明、隐私勾选与审核测试步骤，并上传 `artifacts/chrome-web-store/` 中的图标、5 张 `1280 × 800` 截图及宣传图。
5. 提交审核。
