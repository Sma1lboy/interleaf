# Interleaf 隐私政策 / Privacy Policy

生效日期 / Effective date: 2026-12-28

## 中文

Interleaf 不运营开发者服务器，不收集浏览历史，不植入广告或统计 SDK，也不出售任何用户数据。

### 处理哪些数据

Interleaf 只在你主动发起翻译操作后处理当前内容：

1. **网页、划词、输入框与字幕文字**：点击悬浮按钮、点击扩展面板的「翻译网页」、在输入框连按三次空格、选中文本右键翻译，或开启视频字幕时，扩展会将当前需要翻译的文字发送给你自己选定的翻译接口。
2. **PDF 内容**：PDF 文件默认在浏览器本地用内置的 PDF.js 解析，只把需要翻译的文字发给已选翻译接口。遇到没有文字层的扫描页，只有在你点击该页的「识别并翻译本页」后，扩展才会把这一页渲染为 JPEG 图像（最长边不超过 1800 像素）发给你配置的自定义视觉模型接口。
3. **标签页音频**：只有在你主动点击「转写本页音频」后，扩展才会采集当前标签页播放的声音，按说话的停顿切成几秒一段的 16 kHz 单声道 WAV，只发给你自己填写的语音转写接口；转写出的文字再发给翻译接口。一句话被切在中间时，这句话的声音会和下一段一起再发一次。为了让前后文字接得上，每次请求还会带上刚识别出的最多 200 个字，以及你选的原文语言（选了「自动」就不带）。扩展不会访问麦克风或摄像头，也不会在后台常驻录音。

### 数据发往哪里

请求只发往你在扩展设置中明确保存的目标地址，不经过开发者中转：

- **Chrome 本机翻译**：由 Chrome 在你的电脑上完成，文字不离开这台电脑。每种语言第一次使用时，Chrome 会从 Google 下载语言包。
- **其他免费接口**：由你手动勾选保存后生效，固定发往对应服务商（Google `translate.googleapis.com`、MyMemory `api.mymemory.translated.net`、Apertium `www.apertium.org`，或你本机运行的 `http://127.0.0.1:8788`）。
- **我的 API**：发往你填写的 OpenAI 兼容接口、自定义翻译接口、DeepLX 地址或本机地址（如 Ollama / LM Studio）。

请求不携带网页 Cookie 或 Referer，不自动切换到另一家服务商，也不跟随重定向。Google 免费接口限流或连不上时，如果本机已有对应语言包，会暂时改用 Chrome 本机翻译。

开启视频字幕后，如果播放器提供了完整字幕，扩展会从当前位置起把后面的字幕陆续发给翻译接口，而不只是正在显示的那一句。在 YouTube 上，扩展会向 YouTube 重新读取一次播放器已请求过的字幕文件。处理敏感内容前，请确认你所选翻译或转写服务商的隐私政策。

### 本地存储内容

以下数据仅保存在 Chrome 本机扩展存储（`chrome.storage.local`）中，不会同步到其他设备，也不会离开你的电脑：

- 你选择的语言、外观、显示方式与功能开关；
- 你填写的自定义 API 地址、模型名和 API Key（存储访问级别设为 `TRUSTED_CONTEXTS`，网页脚本无法读取）；
- 悬浮按钮的纵向停靠位置，以及你手动选择「在本站隐藏悬浮按钮」的站点主机名。

卸载扩展或在 Chrome 扩展设置中清除站点数据即可删除全部本地记录。

### 联系方式

项目仓库与问题反馈：[https://github.com/Sma1lboy/interleaf/issues](https://github.com/Sma1lboy/interleaf/issues)

---

## English

Interleaf runs no developer backend, collects no browsing history, includes no ads or analytics SDKs, and never sells or shares user data.

### What data is processed

Interleaf only processes content when you explicitly trigger a translation action:

1. **Webpage, selection, input, and subtitle text**: When you click the floating button, click "Translate page" in the popup, press Space three times in an input box, use the selection context menu, or turn on video subtitles, Interleaf sends only the text to be translated to the translation service you chose.
2. **PDF documents**: PDFs are parsed locally in your browser using bundled PDF.js. Only extracted text is sent to your chosen translation service. For scanned image-only pages, a single page JPEG (max 1800 px on the longer edge) is sent to your configured vision-capable API only after you click "Recognize and translate this page".
3. **Tab audio**: Only after you explicitly click "Transcribe tab audio", Interleaf captures audio from the active tab, cuts it at the speaker's pauses into 16 kHz mono WAV chunks a few seconds long in an offscreen document, and sends them exclusively to your configured transcription endpoint. When a chunk ends in the middle of a sentence, the sound of that sentence is sent once more together with the next chunk. So that the text joins up, each request also carries up to 200 characters of the text recognised just before it, and the source language you chose (nothing when it is set to automatic). Interleaf never accesses your microphone or camera.

### Where data is sent

Requests go directly from your browser to the endpoint you saved in Settings, with no developer proxy:

- **Chrome’s built-in translator**: Chrome does the work on your computer and the text does not leave it. Chrome downloads a language pack from Google the first time each language is used.
- **Other free endpoints** (only after you select and save one): Google (`translate.googleapis.com`), MyMemory (`api.mymemory.translated.net`), Apertium (`www.apertium.org`), or your own local helper (`http://127.0.0.1:8788`).
- **My API**: Your own OpenAI-compatible endpoint, custom translation endpoint, DeepLX URL, or local server (such as Ollama or LM Studio).

Requests omit page cookies and referrers (`credentials: "omit"`, `referrerPolicy: "no-referrer"`), disallow redirects, and never fall back to another provider. When the free Google endpoint limits or cannot be reached, Chrome’s built-in translator on your computer fills in if the language pack is already there.

When video captions are on and the player has the full captions, Interleaf sends the captions from the current position to the end to your translation service, a few lines at a time, and not only the line on screen. On YouTube, Interleaf reads the caption file that the player has already requested from YouTube once more.

### Local storage

Settings are stored only in `chrome.storage.local` on your device and never leave your browser:

- Language pair, theme, display mode, and feature toggles;
- Custom API endpoint URL, model ID, and API key (protected with `TRUSTED_CONTEXTS` access level so page scripts cannot read them);
- Floating button vertical position and hostnames where you chose "Hide on this site".

Uninstalling the extension or clearing extension storage removes all locally saved data.

### Contact

Project repository and issue tracker: [https://github.com/Sma1lboy/interleaf/issues](https://github.com/Sma1lboy/interleaf/issues)
