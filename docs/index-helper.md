# Bilibili Index 翻译助手

这个可选助手只用于 Rove Translate 的「Bilibili Index」。Google、MyMemory、Apertium 和自定义服务都可以单独使用。

1. 安装 [Node.js](https://nodejs.org/) 22.13 或更高版本。将助手包解压到本机，保留 `scripts` 目录。
2. macOS 双击 `Start-Index.command`，也可以在解压目录运行 `node scripts/index-translate.mjs`。看到「Index 翻译助手已就绪」后保留窗口。
3. 在扩展设置里选「免费接口 → Bilibili Index → 测试连接」。看到问候语译文后点「保存」。不需要账号或密钥。
4. 停止时按 `Ctrl+C` 或关闭窗口。助手不会安装常驻服务。下次使用 Index 时需重新启动。

## 文字去向

[官方说明](https://github.com/bilibili/Index-Translate/blob/main/README_zh.md)建议浏览器扩展通过本机助手请求公网模型。助手只监听 `127.0.0.1:8788`，负责把待译文字和语言方向提交给 `https://index-translate.bilibili.com/v1/chat/completions` 上的 `Index-Translate-35B-A3B`。推理在哔哩哔哩的服务器完成。请勿提交隐私材料。

助手只接受固定的翻译格式，不记录原文和译文，也不读取浏览器用户资料、API Key 或网页 Cookie。端口冲突时主动退出。公网服务可能变更或限流。其他翻译服务需要你在扩展里自行切换。

本包只包含上面的启动器、助手脚本和说明。浏览器扩展另行安装。
