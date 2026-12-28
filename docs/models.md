# 默认模型为什么是 GPT-6 Luna

调查日期：2026-12-27。

| 模型                  | 每百万 token 价格（输入 / 输出）                                             | [Read Frog 评测](https://www.readfrog.app/en/blog/ai-translation-benchmark)（五个语言对平均，英译简中） | 每百万字符花费（同一评测） |
| --------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | -------------------------- |
| **GPT-6 Luna**        | [$0.10 / $0.50](https://developers.openai.com/api/docs/models/gpt-6-luna)    | 89.0，86                                                                                                | $0.30                      |
| DeepSeek V4.1 Flash   | [$0.15 / $0.60，高峰翻倍](https://api-docs.deepseek.com/quick_start/pricing) | 90.4，89                                                                                                | $0.59                      |
| Claude Haiku 5.5      | 没查                                                                         | 79.7，83.8                                                                                              | $0.47                      |
| Gemini 3.5 Flash-Lite | 没查                                                                         | 81.0，82                                                                                                | $1.14                      |
| Google 网页接口       | 免费                                                                         | 57.0，62                                                                                                | 免费，会限流               |

Luna 和 DeepSeek 的分数差在误差范围内，Luna 便宜一半，所以默认用它。[Lingo.dev 的评测](https://lingo.dev/en/blog/best-llm-for-translation)里，GPT-6.1 Terra 的质量更高（97.24 对 94.36），花费是 Luna 的 8 倍。两份评测都由卖翻译产品的公司发布，由 AI 打分。

想用 DeepSeek：地址填 `https://api.deepseek.com`，模型填 `deepseek-flash`。

这两家默认都会先思考再回答，翻译用不上，还更慢更贵。地址是 `api.openai.com` 且模型是 `gpt-6-luna`，或地址是 `api.deepseek.com` 时，扩展会关掉思考。

## 我们自己的测试

用扩展的提示词，经本机网关翻译英文网页、日文和印地语字幕。新提示词和 0.2.0 的对比：

|                      | 丢失链接标记的条目 | 没翻译的条目 |
| -------------------- | ------------------ | ------------ |
| GPT-6 Luna，旧       | 18 / 40            | 0 / 70       |
| GPT-6 Luna，新       | 6 / 40             | 0 / 70       |
| Claude Haiku 5.5，旧 | 0 / 24             | 8 / 42       |
| Claude Haiku 5.5，新 | 0 / 24             | 0 / 42       |

丢失标记时译文照常显示，只是那一处没有链接或格式。DeepSeek 和 Gemini 没有实测。经网关测到的延迟包含网关自己的开销，所以没有列出。
