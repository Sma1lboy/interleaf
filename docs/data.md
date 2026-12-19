# 接口与数据

## 请求边界

- 只在用户发起操作后处理内容。网页待机脚本只处理扩展指令和连按空格的手势。大部分翻译逻辑在首次使用时从扩展内部载入。
- 扩展运行在 HTTP、HTTPS 网页和其中的框架，保证输入框快捷操作及嵌入播放器可用。网页正文默认避开表单、密码框、可编辑区域、预格式代码、导航栏和隐藏内容。
- 翻译请求只使用已保存的接口。请求不携带网页 Cookie 或 Referer，不跟随重定向。切换服务会清掉旧结果。错误提示按类别显示，不把供应商返回的错误正文直接放回页面。
- API Key 写入 `chrome.storage.local`，设为 `TRUSTED_CONTEXTS`，不会同步到其他设备。配置页允许手动查看密钥。在数据由浏览器保存期间，请保护本机登录账号和 Chrome 配置目录。见 [Chrome Storage API](https://developer.chrome.com/docs/extensions/reference/api/storage)。
- 模型返回的文字按文本插入，富文本标记只映射回原页面已知的链接、代码和强调元素。可见译文与用户主动回填的输入文字属于承载网页的内容，和其他可见文字一样可被网页脚本读取。请避免在敏感输入框使用翻译。
- 没有共享中转、广告 SDK、统计 SDK 或云端账号系统。若你指定的本机网关进一步转发到云端，数据仍受下游提供商策略约束。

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

播放器的字幕轨、网页中已呈现的字幕、支持的带时间戳文稿、SRT 和 VTT 优先走文本翻译。字幕文件在当前页面解析，只翻译当前和邻近的字幕。音频属于单独开关。开启后，后台取得当前标签页音频流，离屏文档继续播放声音并把识别片段处理成 16 kHz 单声道 WAV。音频只发送给转写地址，译文接口读取转写出的文字。不读取麦克风或桌面。播放器的停止按钮、面板停止操作、关闭或离开页面都会结束采集。相关接口见 [Chrome 标签页音频采集](https://developer.chrome.com/docs/extensions/how-to/web-platform/screen-capture) 与 [HTML 字幕轨](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/track)。

可选的本机服务由 [whisper.cpp v1.9.6](https://github.com/ggml-org/whisper.cpp/releases/tag/v1.9.6) 和 `large-v3-turbo-q5_0` 组成。它通过独立的 Unix 套接字运行推理，在回环地址上只提供健康检查和短 WAV 转写入口。转写启动时只对预设的本地辅助服务检查 `/health`，不扫描本机其他端口。该助手与模型不在浏览器扩展 ZIP 内。

## 实际限制

- 静态正文和常见单页应用支持较好。特定 Canvas、封闭 Shadow DOM、不可访问的跨站内容或浏览器内置页可能无法插入译文。
- 输入框支持文本、搜索、textarea、普通 contenteditable。在包含 @ 提及、附件或内联格式的富文本编辑器中，优先翻译光标所在文字片段以保留周边结构。对拦截原生文本事件的编辑器，优先用文本翻译后手工粘贴。
- PDF 中的旋转文本、文字轮廓、重叠公式、复杂图表、扫描页或目标语言显著变长时，无法保证和原版逐字等宽。可点译文放大查看。识别扫描页需要模型支持图像，并可能发生 OCR 误识别。
- 转写延迟取决于断句、转写服务、翻译模型和网络。在实时语音过快或接口过慢时优先呈现较新的结果。不会尝试绕过播放限制、提取受保护媒体或获取隐藏的供应商凭证。
