# Rove Translate

Chrome 的双语阅读扩展。网页正文、输入框、PDF 和视频字幕共用自己指定的翻译接口。没有内置会员、广告、遥测、远程规则或自动切换服务。

[看实测画面和图标](artifacts/preview.html) · [设计资源](artifacts/rove-translate-icons.zip) · [验证报告](docs/verification.md)

## 先试用

在这台 Mac 上双击 [Start-Preview.command](Start-Preview.command)。它会打开独立的 Chrome for Testing，加载 `dist/`，并提供同一趟火车的短文、明信片、两页 PDF 和一段 26 秒的原创视频。点右上角「打开扩展」，测试连接后保存。

试用浏览器使用临时配置。退出后，本次填写的设置会被清除。日常 Chrome 的账号和已有扩展都不受影响。

## 在日常 Chrome 中使用

1. 打开 `chrome://extensions`，启用开发者模式。
2. 点「加载已解压的扩展程序」，选 [dist](dist)。如果使用 [ZIP 包](artifacts/rove-translate-0.1.0.zip)，先解压，选择直接包含 `manifest.json` 的目录。
3. 固定 Rove Translate，打开普通网页，点工具栏上的双行括号图标。保存接口配置。安装前已打开的网页可以刷新一次。
4. 如果其他翻译扩展也启用了输入框连按空格，只在一个扩展中保留这个触发方式，避免同一次输入触发两个请求。

这份扩展是独立安装项。更新本地构建后，在扩展管理页点「重新加载」并刷新使用中的标签页。安装方式见 [Chrome 加载未打包扩展说明](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked)。

## 四个入口

| 操作 | 使用方式 |
| --- | --- |
| 网页 | 点「翻译网页」或按 `⌥ ⇧ A`。译文放在原段后面。切换「双语 / 仅译文」可即时换显示方式，再点「恢复原文」撤下译文。选择正文后可用右键翻译，面板的文本入口也可带入选区。 |
| 输入框 | 快速连按三次空格。默认目标为简体中文时，中文输入反向译到英语，其他语言译到中文。翻译期间按 `Esc` 或继续输入即可取消，完成后可点「撤销」或用编辑器的撤销键。可在「输入与外观」指定固定目标语言。 |
| PDF | 从面板点「双页 PDF」，拖入文件或点「打开 PDF」。打开在线 PDF 时可以直接点「对照翻译 PDF」。左边保留原页，右边翻译，滚动与缩放同步。点段落查看原文和译文。窄窗口改用「原文 / 译文」切换。 |
| 视频 | 播放后在扩展里开启「视频字幕」或按 `⌥ ⇧ C`。优先使用播放器字幕。也可以展开这一行导入 SRT、WebVTT，或手动启动音频转写。 |

Windows 和 Linux 使用 `Alt + Shift + A` / `Alt + Shift + C`。快捷键可在 `chrome://extensions/shortcuts` 中修改。

## 设置自己的翻译接口

本机预填 `http://127.0.0.1:3425/v1` 与 `auto/gpt-6-luna`，对应此 Mac 上的 Magpie 服务。预填值可以全部替换，首次需手动保存。测试连接只发送一条固定短句。密钥留空适用于不需要鉴权的本机接口。

| 协议 | 地址和参数 |
| --- | --- |
| OpenAI 兼容 | 填 API 根地址、`/v1` 基址或完整的 `/chat/completions` 路径。以 `/responses` 或 `/messages` 结尾时自动切换协议。填写对应模型 ID。 |
| 自定义翻译 | 直接填写 POST 地址。请求使用 `text_list`、`source_lang` 和 `target_lang`，响应读取 `translations` 数组，支持字符串或带 `text` 的对象。 |
| DeepLX | 直接填写完整翻译地址。按条发送 `text`、`source_lang`、`target_lang`，读取 `data`。 |

远程地址使用 HTTPS。本机可使用 `http://127.0.0.1`、`http://localhost` 或 `http://[::1]`。密钥请放在 API Key 栏，改变地址来源时会清空旧密钥。除 Messages 使用 `x-api-key` 外，非空密钥通过 Bearer 头传递。扩展不会把请求切换到另一家提供商。更多细节见[接口与数据说明](docs/data.md)。

## 无字幕视频

可以使用自己的 Whisper 兼容接口。此 Mac 也已备好一个可选的本机转写服务。

1. 双击 [Start-Speech.command](Start-Speech.command)，等窗口显示「本地转写已就绪」，在使用期间保持运行。
2. 展开「视频字幕」→「设置语音转写」，点「填入本机地址」，保存。也可在设置里的「无字幕视频转写」修改。
3. 回到视频，点「转写本页音频」。当前标签页的声音会发送到所选转写地址，识别出的文字走翻译接口。**只在你主动开启后采集标签页音频，不使用麦克风。**
4. 点播放器左上角「停止」或面板中的「停止转写」。离开页面也会停止。退出本机转写窗口即可结束本地服务。

转写使用短音频片段，会有几秒延迟。字幕轨受播放器实现影响。无声视频、浏览器限制页面、部分受保护的媒体、无法采集的声音和只有烧录文字的画面无法保证自动翻译。有字幕文件时可直接导入。转写和翻译接口的计费与数据处理取决于你选择的服务。

## PDF 和隐私

PDF.js 及资源随扩展打包，浏览器本地解析。默认仅将需要翻译的文字交给翻译接口。扫描页没有文字层时，支持图片的模型可在点击「识别并翻译本页」后接收该页图像。复杂版面可能转为段落阅读。需要登录、跨站限制或本地路径受限的文件，可下载后手动打开。

API Key 存在浏览器本地扩展存储，只允许受信任的扩展页面和后台访问。该存储不等同于系统钥匙串。翻译缓存仅在内存中保存并限制大小，输入框和划词结果不进入复用缓存。网页脚本不接收密钥。使用敏感材料前请确认目标接口的隐私和保留策略。

## 开发与复验

Node.js 22.13+ 或 24+。浏览器回归还需要 FFmpeg 和 Playwright Chromium。试用素材生成使用 macOS 的 `say`。

```sh
npm ci
npx playwright install chromium
npm run verify
npm run package
```

- `npm run check` 运行 TypeScript 检查，`npm test` 运行单元测试，`npm run e2e` 构建并在隔离浏览器里走用户入口。默认测试使用回环地址上的测试服务。
- `npm run bench` 测试一万个段落的页面，`npm run soak -- 4 38 demo` 测试多轮翻译、滚动、暂停与恢复。
- `npm run design` 根据资源和证据截图生成离线预览、图标和配色包。
- `npm run demo:media` 在本机生成试用素材，`npm run preview` 启动隔离的试用浏览器。
- `npm run speech:setup` 可重建可选转写服务，需要 Git、CMake、C++ 工具链及约 547 MiB 的模型下载。`npm run speech` 仅监听 `127.0.0.1:8787`。
- `npm run live`、`npm run live:speech` 与 `npm run preview:check` 会使用本机实际配置的端点，可能产生调用费用。前两项需要启动本机转写服务。它们不属于默认测试。

