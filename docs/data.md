# 接口与数据

## 请求边界

- 只在用户发起操作后处理内容。网页初始脚本只处理扩展指令和连按空格的手势。顶层网页空闲时额外加载右侧按钮，只向扩展后台读取显示偏好。真正的翻译引擎在首次使用时载入。
- 悬浮按钮只在常规 HTML 顶层页面创建一个实例。拖动后在本机记录相对高度，选择「在本站隐藏」时只存当前主机名。不会记录一般访问过的域名。工具栏可单独恢复本站，外观设置可清除全部隐藏记录。
- 扩展运行在 HTTP、HTTPS 网页和其中的框架，保证输入框快捷操作及嵌入播放器可用。网页正文默认避开表单、密码框、可编辑区域、预格式代码、导航栏和隐藏内容。
- 正文请求只使用已保存的接口。测试连接会将固定问候语发给当前选择，保存前不会发送网页文字。请求不携带网页 Cookie 或 Referer，不跟随重定向。每次切换翻译服务都会清掉旧结果并取消旧请求。已打开的 PDF 会等待用户确认后再把文字发给新的服务。错误提示按类别显示，不把供应商返回的错误正文直接放回页面。
- API Key 写入 `chrome.storage.local`，设为 `TRUSTED_CONTEXTS`，不会同步到其他设备。配置页允许手动查看密钥。在数据由浏览器保存期间，请保护本机登录账号和 Chrome 配置目录。见 [Chrome Storage API](https://developer.chrome.com/docs/extensions/reference/api/storage)。
- 模型返回的文字按文本插入，富文本标记只映射回原页面已知的链接、代码和强调元素。可见译文与用户主动回填的输入文字属于承载网页的内容，和其他可见文字一样可被网页脚本读取。请避免在敏感输入框使用翻译。
- 没有共享中转、广告 SDK、统计 SDK 或云端账号系统。若你指定的本机网关进一步转发到云端，数据仍受下游提供商策略约束。

## 免费接口

设置中的免费选项均为固定目的地址，不拼接已保存的 URL，不附带自定义密钥或转写密钥。原文通过 POST 请求体提交。直连选项使用服务商开放的跨域请求能力。「Chrome」一项没有地址，由 Chrome 的 [Translator API](https://developer.chrome.com/docs/ai/translator-api) 在本机翻译。Google 限流或连不上时，若语言包已下载，会用它顶替一分钟再试 Google。除此之外，扩展不会自动试用其他服务，也不会为免费选项额外申请可选的网站权限。

| 服务           | 目的地址                                                                                       | 特性                                                                                                                                                                              |
| -------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Google         | `https://translate.googleapis.com/translate_a/single`                                          | [非官方网页接口](https://cors.dev/guides/free-translation-api)。尽量按相同文字系统分组，核对返回行数，段落无法对齐时在原服务内拆分批次。                                          |
| MyMemory       | `https://api.mymemory.translated.net/get`                                                      | 只使用查询接口。按 [500 字节限制](https://mymemory.translated.net/doc/spec.php)切分 UTF-8 文本。[匿名额度](https://mymemory.translated.net/doc/usagelimits.php)按服务商规则计算。 |
| Apertium       | `https://www.apertium.org/apy/translate`                                                       | 以纯文本形式提交，支持的方向取自[公开语种对](https://www.apertium.org/apy/listPairs)与扩展语言的交集，不支持中文。                                                                |
| Bilibili Index | `http://127.0.0.1:8788/translate` → `https://index-translate.bilibili.com/v1/chat/completions` | 用户手动启动[本机助手](index-helper.md)。扩展发送文字前检查本机服务是否就绪。模型在远端运行。                                                                                     |

切换到免费接口后，上次保存的自定义配置继续留在 Chrome 本机扩展存储，便于切回。输入框、划词、页面、文档和字幕使用同一个已选服务。免费额度及网络条件会变化。遇到限额请稍后再试，或主动改用其他接口。处理敏感内容前请确认所选服务的隐私政策。

## 语言与地址

默认以简体中文为目标，输入框支持反向翻译。自定义服务可以收到 `auto`、`zh-CN`、`zh-TW`、`en` 等语言代码。DeepLX 请求使用它的语言缩写。模型翻译按小批次传递 JSON 字符串数组，输出按顺序逐项验证。格式不符时会在同一接口上拆小批次。输入框和视频字幕优先于后台段落。

| 填写示例                           | 实际路径                      | 认证头                    |
| ---------------------------------- | ----------------------------- | ------------------------- |
| `https://example.org`              | `/v1/chat/completions`        | `Authorization: Bearer …` |
| `https://example.org/openai/v1`    | `/openai/v1/chat/completions` | `Authorization: Bearer …` |
| `https://example.org/v1/responses` | `/v1/responses`               | `Authorization: Bearer …` |
| `https://example.org/v1/messages`  | `/v1/messages`                | `x-api-key`               |
| 自定义翻译或 DeepLX 的完整 URL     | 按实际地址发送                | 有密钥时使用 Bearer       |
| 转写接口 `https://example.org/v1`  | `/v1/audio/transcriptions`    | 有独立密钥时使用 Bearer   |

地址无版本号且后缀非标准时，可以用尾部斜杠标明基址。一般只填写服务文档提供的 URL。密钥不要写进查询参数。可选主机授权由用户操作触发，见 [Chrome Permissions API](https://developer.chrome.com/docs/extensions/reference/api/permissions)。

## 文件和声音

打开在线 PDF 时，阅读器从文件来源读取文档。临时地址保存在会话存储中并在读取时取出删除。文件选择器和拖放方式直接在浏览器解析字节。密码仅交给 PDF.js。正文提取和分页渲染使用本地 [PDF.js](https://github.com/mozilla/pdf.js) 与 worker。图片页识别必须点击对应页。发送范围是该页的 JPEG 图像，最长边不超过 1800 像素，不含 PDF 其余页面。见[模型图像输入格式](https://developers.openai.com/api/docs/guides/images-vision)。

播放器的字幕轨、网页中已呈现的字幕、支持的带时间戳文稿、SRT 和 VTT 优先走文本翻译。字幕文件在当前页面解析。播放器提供了完整字幕时，从当前位置起把后面的字幕陆续发给翻译接口，而不只是正在显示的那一句。音频属于单独开关。开启后，后台取得当前标签页音频流，离屏文档继续播放声音，按说话的停顿切成 16 kHz 单声道 WAV，没人停顿时最长 5 秒一段。音频只发送给转写地址，同一请求还带上刚识别出的最多 200 个字和所选的原文语言；接口不认这些字段时退回只发音频。译文接口读取转写出的文字。断句和计费的细节见 [speech.md](speech.md)。不读取麦克风或桌面。播放器的停止按钮、面板停止操作、关闭或离开页面都会结束采集。相关接口见 [Chrome 标签页音频采集](https://developer.chrome.com/docs/extensions/how-to/web-platform/screen-capture) 与 [HTML 字幕轨](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/track)。

可选的本机服务由 [whisper.cpp v1.9.6](https://github.com/ggml-org/whisper.cpp/releases/tag/v1.9.6) 和 `large-v3-turbo-q5_0` 组成。它通过独立的 Unix 套接字运行推理，在回环地址上只提供健康检查和短 WAV 转写入口。转写启动时只对预设的本地辅助服务检查 `/health`，不扫描本机其他端口。该助手与模型不在浏览器扩展 ZIP 内。

## 实际限制

- 静态正文和常见单页应用支持较好。特定 Canvas、封闭 Shadow DOM、不可访问的跨站内容或浏览器内置页可能无法插入译文。
- 输入框支持文本、搜索、textarea、普通 contenteditable。在包含 @ 提及、附件或内联格式的富文本编辑器中，优先翻译光标所在文字片段以保留周边结构。对拦截原生文本事件的编辑器，优先用文本翻译后手工粘贴。
- PDF 中的旋转文本、文字轮廓、重叠公式、复杂图表、扫描页或目标语言显著变长时，无法保证和原版逐字等宽。可点译文放大查看。识别扫描页需要模型支持图像，并可能发生 OCR 误识别。
- 转写延迟取决于断句、转写服务、翻译模型和网络。字幕按整句显示，说完到看见译文在本机实测约 3 到 5 秒。接口比说话慢、积压超过 40 秒时跳到最新的一段，并在状态条上说明跳过了一段。不会尝试绕过播放限制、提取受保护媒体或获取隐藏的供应商凭证。
