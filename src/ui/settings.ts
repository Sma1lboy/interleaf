import { send } from "../core/bridge"
import { normalize, originPermission, resolveAPI, speechURL } from "../core/endpoint"
import { explain, fail } from "../core/errors"
import {
  localize,
  localService,
  type Endpoint,
  type Preferences,
  type Protocol,
  type Service,
  type Settings,
} from "../core/model"
import {
  applyTheme,
  button,
  div,
  el,
  icon,
  iconBtn,
  langOptions,
  pick,
  span,
  wordmark,
  type Choice,
} from "./controls"

type SettingsInput = {
  container: HTMLElement
  info: Settings
  back?: () => void
  complete: (s: Settings) => void
  speech?: boolean
}
function field(
  label: string,
  value: string,
  placeholder: string,
  secret = false,
  locale: "en" | "zh" = "zh",
) {
  const tr = localize(locale)
  const control = el("input", "field mono")
  control.id = crypto.randomUUID()
  control.value = value
  control.type = secret ? "password" : "text"
  control.placeholder = placeholder
  control.autocomplete = "off"
  control.spellcheck = false
  control.autocapitalize = "off"
  const title = el("label", "label-small", label)
  title.htmlFor = control.id
  const wrap = div("field-block", title)
  if (secret) {
    const show = iconBtn("eye", tr("显示密钥", "Show key"), () => {
      const masked = control.type === "password"
      control.type = masked ? "text" : "password"
      show.replaceChildren(icon(masked ? "eyeOff" : "eye"))
      show.ariaLabel = show.title = masked ? tr("隐藏密钥", "Hide key") : tr("显示密钥", "Show key")
    })
    wrap.append(div("field-wrap", control, show))
  } else wrap.append(control)
  return { control, wrap, title }
}
function forgetOnOriginChange(url: HTMLInputElement, key: HTMLInputElement) {
  const parse = () => {
    try {
      return new URL(url.value).origin
    } catch {
      return undefined
    }
  }
  let original = parse()
  key.addEventListener("input", () => {
    original = parse()
  })
  url.addEventListener("input", () => {
    const next = parse()
    if (next !== original && key.value) key.value = ""
    original = next
  })
}
export async function grant(endpoints: Endpoint[]) {
  const origins = Array.from(new Set(endpoints.map((c) => originPermission(c.url))))
  if (!origins.length) return
  try {
    if (!(await chrome.permissions.request({ origins }))) fail("access")
  } catch {
    fail("access")
  }
}
export function showSettings({ container, info, back, complete, speech = false }: SettingsInput) {
  const { prefs } = info
  const { locale } = prefs
  const tr = localize(locale)
  const stored = info.service ?? localService
  const draft = { ...prefs }
  const header = div("header", wordmark(), span("spacer"))
  if (back) {
    const close = iconBtn("exit", tr("返回", "Back"), back)
    header.append(close)
  }
  const form = el("form", "settings-form")
  form.autocomplete = "off"
  const url = field("API Endpoint", stored.url, "https://api.example.com/v1")
  const model = field(tr("模型", "Model"), stored.model, "model-id")
  const key = field("API Key", stored.key, tr("可选", "Optional"), true, locale)
  forgetOnOriginChange(url.control, key.control)
  const protocol = pick(
    stored.protocol,
    [
      ["chat", tr("OpenAI 兼容", "OpenAI compatible")],
      ["list", tr("自定义翻译", "Custom list")],
      ["deeplx", "DeepLX"],
    ],
    tr("接口协议", "Protocol"),
  )
  const headerRow = div("heading", el("h1", "title", tr("翻译接口", "Translation API")), protocol.box)
  const hint = el("p", "hint")
  function summary() {
    const mode = protocol.select.value
    model.wrap.hidden = mode !== "chat"
    hint.textContent =
      mode === "list"
        ? tr("发送 text_list，读取 translations。", "Sends text_list and reads translations.")
        : mode === "deeplx"
          ? tr("填写完整的 DeepLX 翻译地址。", "Enter the full DeepLX URL.")
          : tr(
              "可填基址或完整接口地址。密钥仅保存在本机。",
              "Base URL or full endpoint. Keys stay on this device.",
            )
    try {
      url.control.title = resolveAPI(service()).url
    } catch {
      url.control.title = ""
    }
  }
  function service(): Service {
    return normalize({
      protocol: protocol.select.value as Protocol,
      url: url.control.value,
      key: key.control.value,
      model: model.control.value,
    })
  }
  protocol.select.onchange = summary
  url.control.addEventListener("input", summary)
  model.control.addEventListener("input", summary)
  summary()
  const speechURLInput = field(
    tr("转写地址", "Transcription URL"),
    info.speech?.url ?? "",
    "http://127.0.0.1:8787/v1",
  )
  const speechModel = field(tr("语音模型", "Speech model"), info.speech?.model ?? "whisper-1", "whisper-1")
  const speechKey = field(
    tr("转写 API Key", "Speech API key"),
    info.speech?.key ?? "",
    tr("可选，和翻译密钥分开", "Optional, separate from the translation key"),
    true,
    locale,
  )
  forgetOnOriginChange(speechURLInput.control, speechKey.control)
  const localSpeech = button(tr("填入本机地址", "Use local URL"), "link local-speech", () => {
    speechURLInput.control.value = "http://127.0.0.1:8787/v1"
    speechURLInput.control.dispatchEvent(new Event("input", { bubbles: true }))
    speechModel.control.value = "whisper-1"
    speechKey.control.value = ""
    display(tr("请保持 Start-Speech.command 运行。", "Keep Start-Speech.command running."), "")
  })
  speechURLInput.wrap.prepend(div("field-heading", speechURLInput.title, localSpeech))
  const audio = el("details")
  const audioTitle = el(
    "summary",
    "",
    icon("sound"),
    tr("无字幕视频转写", "Speech to text"),
    span("spacer"),
    span("meta", info.speech ? tr("已设置", "Set") : tr("可选", "Optional")),
    icon("right", 12),
  )
  const audioBody = div(
    "details-content",
    el(
      "p",
      "hint",
      tr(
        "使用 Whisper 兼容接口。只有手动开启转写时才发送当前标签页音频。",
        "Use a Whisper-compatible API. Tab audio is sent only after you start transcription.",
      ),
    ),
    speechURLInput.wrap,
    speechModel.wrap,
    speechKey.wrap,
  )
  if (info.speech)
    audioBody.append(
      button(tr("移除转写接口", "Remove speech API"), "link", () => {
        speechURLInput.control.value = ""
        speechKey.control.value = ""
        speechModel.control.value = "whisper-1"
        speechURLInput.control.focus()
      }),
    )
  audio.append(audioTitle, audioBody)
  audio.name = "configuration"
  audio.open = speech
  function speechConfig() {
    if (!speechURLInput.control.value.trim()) return null
    return normalize({
      url: speechURL(speechURLInput.control.value),
      key: speechKey.control.value,
      model: speechModel.control.value,
    })
  }
  function selectRow(label: string, key: keyof Preferences, choices: Choice[]) {
    const selection = pick(String(draft[key]), choices, label, (v) => {
      Object.assign(draft, { [key]: v })
      if (key === "theme") applyTheme(draft)
    })
    return div("row", span("", label), selection.box)
  }
  const extras = el("details")
  extras.name = "configuration"
  const advanced = div(
    "details-content pref-list",
    selectRow(tr("输入框译为", "Input language"), "inputTo", [
      ["smart", tr("自动反向", "Auto reverse")],
      ...langOptions(locale, false),
    ]),
    selectRow(tr("字幕大小", "Caption size"), "captionSize", [
      ["sm", tr("小", "Small")],
      ["md", tr("标准", "Regular")],
      ["lg", tr("大", "Large")],
    ]),
    selectRow(tr("外观", "Theme"), "theme", [
      ["dark", tr("深色", "Dark")],
      ["light", tr("浅色", "Light")],
      ["system", tr("跟随系统", "System")],
    ]),
    selectRow(tr("界面语言", "Language"), "locale", [
      ["zh", "简体中文"],
      ["en", "English"],
    ]),
    el(
      "p",
      "hint",
      tr("密钥仅保存在此浏览器的本地扩展存储中。", "Keys stay in this browser’s local extension storage."),
    ),
  )
  extras.append(
    el(
      "summary",
      "",
      icon("settings"),
      tr("输入与外观", "Input & appearance"),
      span("spacer"),
      icon("right", 12),
    ),
    advanced,
  )
  const feedback = div("notice")
  feedback.role = "status"
  function display(text: string, tone = "") {
    feedback.className = "notice " + tone
    feedback.textContent = text
  }
  const test = button(tr("测试连接", "Test API"), "quiet", () => void submit(true))
  const save = button(tr("保存", "Save"), "primary", () => {})
  save.type = "submit"
  form.onsubmit = (e) => {
    e.preventDefault()
    void submit(false)
  }
  form.addEventListener("input", () => {
    if (!test.disabled) display("")
  })
  async function submit(testOnly: boolean) {
    if (test.disabled) return
    test.disabled = save.disabled = true
    try {
      const cfg = service()
      const asr = testOnly ? null : speechConfig()
      display(testOnly ? tr("正在翻译测试句…", "Testing translation…") : tr("正在保存…", "Saving…"))
      await grant(asr ? [cfg, asr] : [cfg])
      if (testOnly) {
        const result = await send<{ elapsed: number; answer: string }>({ kind: "test", service: cfg })
        display("✓  " + result.answer.slice(0, 90) + "  ·  " + result.elapsed + " ms", "pass")
      } else {
        const updated = await send<Settings>({
          kind: "save",
          info: { service: cfg, speech: asr, prefs: draft },
        })
        display(tr("✓ 已保存", "✓ Saved"), "pass")
        complete(updated)
      }
    } catch (error) {
      if (!testOnly) {
        try {
          service()
        } catch {
          audio.open = extras.open = false
        }
        try {
          speechConfig()
        } catch {
          audio.open = true
        }
      }
      display(explain(error, locale), "error")
    } finally {
      test.disabled = save.disabled = false
    }
  }
  const base = div("api-fields", headerRow, url.wrap, model.wrap, key.wrap, hint)
  const headerNodes = Array.from(header.childNodes)
  const backToAPI = iconBtn("back", tr("返回接口设置", "Back to API"), () => {
    const active = form.querySelector<HTMLDetailsElement>("details[open]")
    if (!active) return
    active.open = false
    updateNav()
    active.querySelector("summary")?.focus()
  })
  backToAPI.classList.add("back-to-api")
  const subTitle = el("h1", "title")
  function updateNav() {
    const panel = form.querySelector<HTMLDetailsElement>("details[open]")
    header.classList.toggle("subhead", !!panel)
    if (panel) {
      subTitle.textContent =
        panel === audio ? tr("无字幕视频转写", "Speech to text") : tr("输入与外观", "Input & appearance")
      header.replaceChildren(backToAPI, subTitle, span("spacer"), wordmark())
      if (document.activeElement?.tagName === "SUMMARY") backToAPI.focus()
    } else header.replaceChildren(...headerNodes)
    display("")
    window.scrollTo(0, 0)
  }
  test.classList.add("test-api")
  form.append(base, audio, extras, feedback, div("actions", test, save))
  for (const section of [audio, extras]) section.addEventListener("toggle", updateNav)
  updateNav()
  container.replaceChildren(header, form)
  if (speech) requestAnimationFrame(() => speechURLInput.control.focus())
}
