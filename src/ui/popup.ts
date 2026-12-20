import { send, translateText } from "../core/bridge"
import { codeOf, explain, fail } from "../core/errors"
import { apertiumLanguages, apertiumSources, freeSources, isFree } from "../core/free"
import {
  blankStatus,
  defaults,
  localize,
  type Action,
  type Language,
  type Preferences,
  type Settings,
  type Source,
  type Status,
} from "../core/model"
import { parseSubtitle } from "../video/timeline"
import {
  applyTheme,
  button,
  div,
  el,
  icon,
  iconBtn,
  langOptions,
  pick,
  segmented,
  span,
  toggle,
  wordmark,
} from "./controls"
import { showSettings } from "./settings"

const root = document.querySelector<HTMLElement>("#app")!
const standalone = document.body.classList.contains("options")
let info: Settings = structuredClone(defaults)
let state: Status = { ...blankStatus }
let tabId = -1
let tabURL: string | undefined
let blocked = false
let isPDF = false
let shortcut = ""
let panel: "main" | "settings" | "text" = "main"
let ccExpanded = false
let poll: ReturnType<typeof setTimeout> | undefined
let tr = localize("zh")
let lifecycle = new AbortController()
const errorBox = div("notice error")
errorBox.role = "alert"
function message(error?: unknown) {
  errorBox.textContent = error ? explain(error, info.prefs.locale) : ""
}
function enter(name: typeof panel) {
  panel = name
  lifecycle.abort()
  lifecycle = new AbortController()
  clearTimeout(poll)
  tr = localize(info.prefs.locale)
  applyTheme(info.prefs)
  message()
  root.replaceChildren()
  window.scrollTo(0, 0)
}
async function action(action: Action) {
  const frameId = action.op === "captions" || action.op === "audio" ? state.frameId : undefined
  return send<Status>({ kind: "action", tabId, action, frameId })
}
let prefsWrites = Promise.resolve()
function change(changes: Partial<Preferences>) {
  const next = { ...info.prefs, ...changes }
  info.prefs = next
  prefsWrites = prefsWrites
    .then(async () => {
      await send({ kind: "prefs", prefs: next })
    })
    .catch(message)
  return prefsWrites
}
function settings(speech = false) {
  enter("settings")
  showSettings({
    container: root,
    info,
    back: standalone || !info.service ? undefined : main,
    complete: (s) => {
      const changed = s.prefs.locale !== info.prefs.locale
      info = s
      applyTheme(s.prefs)
      if (standalone) {
        if (changed) settings()
        return
      }
      main()
      void reloadStatus()
    },
    speech,
  })
}
function languagePair() {
  const { locale } = info.prefs
  if (info.service?.protocol === "apertium") {
    const choices = langOptions(locale, false)
    const left = pick(
      info.prefs.from,
      choices.filter(([id]) => apertiumLanguages.includes(id as Language)),
      tr("原文语言", "Source language"),
    )
    const right = pick(info.prefs.to, [], tr("译文语言", "Target language"))
    const render = (from: Language, to: Language) => {
      const targets = apertiumSources(from)
      if (!targets.includes(to)) to = targets[0]
      left.select.value = from
      right.select.replaceChildren(
        ...choices
          .filter(([id]) => targets.includes(id as Language))
          .map(([id, name]) => new Option(name, id)),
      )
      right.select.value = to
      if (info.prefs.from !== from || info.prefs.to !== to) void change({ from, to })
    }
    render(info.prefs.from as Language, info.prefs.to)
    left.select.onchange = () => render(left.select.value as Language, info.prefs.to)
    right.select.onchange = () => render(info.prefs.from as Language, right.select.value as Language)
    const swap = iconBtn("swap", tr("交换语言", "Swap languages"), () =>
      render(info.prefs.to, info.prefs.from as Language),
    )
    return div("pair", left.box, swap, right.box)
  }
  const from = pick(info.prefs.from, langOptions(locale, true), tr("原文语言", "Source language"))
  const to = pick(info.prefs.to, langOptions(locale, false), tr("译文语言", "Target language"))
  function apply(source: Source, target: Language) {
    if (source === target) source = "auto"
    from.select.value = source
    to.select.value = target
    void change({ from: source, to: target })
  }
  from.select.onchange = () => {
    const v = from.select.value as Source
    const t =
      info.prefs.to === v
        ? info.prefs.from === "auto"
          ? v === "en"
            ? "zh-CN"
            : "en"
          : info.prefs.from
        : info.prefs.to
    apply(v, t)
  }
  to.select.onchange = () => apply(info.prefs.from, to.select.value as Language)
  const swap = iconBtn("swap", tr("交换语言", "Swap languages"), () => {
    const { from, to } = info.prefs
    apply(to, from === "auto" ? (to === "en" ? "zh-CN" : "en") : from)
  })
  return div("pair", from.box, swap, to.box)
}
function textView() {
  enter("text")
  const input = el("textarea", "input-text")
  input.placeholder = input.ariaLabel = tr("输入或粘贴文字", "Type or paste text")
  input.maxLength = 32000
  const result = div("translation")
  result.role = "status"
  result.dir = input.dir = "auto"
  const copy = iconBtn("copy", tr("复制译文", "Copy translation"), async () => {
    try {
      await navigator.clipboard.writeText(result.textContent ?? "")
      copy.replaceChildren(icon("check"))
    } catch {
      const range = document.createRange()
      range.selectNodeContents(result)
      getSelection()?.removeAllRanges()
      getSelection()?.addRange(range)
      copy.title = tr("按系统快捷键复制", "Use the keyboard shortcut to copy")
    }
  })
  copy.hidden = true
  const run = button(tr("翻译", "Translate"), "primary", () => void go(), "parallel")
  const header = div(
    "header",
    iconBtn("back", tr("返回", "Back"), main),
    el("h1", "title", tr("文本翻译", "Translate text")),
    span("spacer"),
    iconBtn("settings", tr("设置", "Settings"), () => settings()),
  )
  async function go() {
    if (!input.value.trim() || run.disabled) {
      input.focus()
      return
    }
    message()
    const before = input.value
    run.disabled = true
    result.textContent = tr("翻译中…", "Translating…")
    copy.hidden = true
    try {
      const translated = await translateText(before, info.prefs, "text", lifecycle.signal)
      if (input.value !== before) {
        result.textContent = ""
        return
      }
      result.textContent = translated
      copy.replaceChildren(icon("copy"))
      copy.hidden = false
    } catch (e) {
      result.textContent = ""
      if (codeOf(e) !== "canceled") message(e)
    } finally {
      run.disabled = false
    }
  }
  input.onkeydown = (e) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      void go()
    }
  }
  root.append(header, languagePair(), input, result, errorBox, div("text-bottom", copy, span("spacer"), run))
  input.focus()
  let touched = false
  input.addEventListener(
    "input",
    () => {
      touched = true
    },
    { once: true },
  )
  if (!blocked && !isPDF)
    void send<string>({ kind: "selected", tabId })
      .then((source) => {
        if (source && input.isConnected && !touched && !input.value) {
          input.value = source
          input.setSelectionRange(source.length, source.length)
        }
      })
      .catch(() => {})
}
async function pdf(current = true) {
  try {
    const url = current && isPDF ? tabURL : undefined
    if (url && /^https?:/.test(url)) {
      const u = new URL(url)
      const allowed = await chrome.permissions.request({ origins: [u.protocol + "//" + u.hostname + "/*"] })
      if (!allowed) fail("access")
    }
    await prefsWrites
    await action({ op: "open-pdf", url })
  } catch (e) {
    message(e)
  }
}
let paint = () => {}
let statusVersion = 0
async function reloadStatus() {
  if (panel !== "main" || isPDF) return
  const version = ++statusVersion
  const signal = lifecycle.signal
  try {
    const latest = await action({ op: "status" })
    if (signal.aborted || version !== statusVersion) return
    state = latest
    blocked = false
  } catch {
    if (signal.aborted || version !== statusVersion) return
    blocked = true
  }
  paint()
}
function main() {
  enter("main")
  const { prefs } = info
  const first = div(
    "header",
    wordmark(),
    span("spacer"),
    iconBtn("translate", tr("文本翻译", "Translate text"), textView),
    iconBtn("settings", tr("设置", "Settings"), () => settings()),
  )
  const page = button("", "primary translate-action", () => void (isPDF ? pdf() : perform({ op: "page" })))
  const view = tr("显示方式", "Page display")
  const display = div(
    "row",
    icon("mode"),
    span("", view),
    span("spacer"),
    segmented(
      [
        ["dual", tr("双语", "Bilingual")],
        ["translated", tr("仅译文", "Translation")],
      ],
      prefs.display,
      view,
      (v) => void change({ display: v as Preferences["display"] }),
    ),
  )
  const inputLabel = tr("输入框翻译", "Translate input")
  const input = toggle(inputLabel, prefs.input, () => {
    input.ariaChecked = String(!info.prefs.input)
    void change({ input: !info.prefs.input })
  })
  const inputRow = el(
    "label",
    "row input-row",
    icon("input"),
    span("", inputLabel),
    span("spacer"),
    el("kbd", "", tr("空格 × 3", "Space × 3")),
    input,
  )
  inputRow.title = tr("快速按三次空格翻译，Esc 取消", "Press Space three times to translate. Esc cancels.")
  const videoLabel = tr("视频字幕", "Captions")
  const video = toggle(
    videoLabel,
    false,
    () => void perform(state.audio ? { op: "audio", on: false } : { op: "captions" }),
  )
  const expand = button(
    videoLabel,
    "row-action",
    () => {
      ccExpanded = !ccExpanded
      if (!ccExpanded && more.contains(errorBox)) {
        message()
        footer.before(errorBox)
      }
      paint()
    },
    "captions",
  )
  expand.append(icon("right", 12))
  const source = span("meta ellipsis")
  const videoRow = div("row", expand, span("spacer"), source, video)
  const more = div("cc-more")
  const importFile = el("input")
  importFile.type = "file"
  importFile.accept = ".srt,.vtt"
  importFile.hidden = true
  importFile.onchange = async () => {
    const file = importFile.files?.[0]
    importFile.value = ""
    if (!file) return
    try {
      if (file.size > 4_000_000) fail("size")
      const lines = parseSubtitle(await file.text())
      await perform({ op: "captions", on: true, lines, file: file.name })
    } catch (e) {
      message(e)
    }
  }
  const load = button(tr("导入字幕", "Load subtitles"), "quiet", () => importFile.click())
  load.title = tr("导入 SRT 或 WebVTT", "Import SRT or WebVTT")
  const audio = button("", "quiet", () => {
    if (!info.speech) {
      settings(true)
      return
    }
    void perform({ op: "audio", on: !state.audio })
  })
  const help = el("p", "hint")
  more.append(help, div("actions", load, audio), importFile)
  const openPDF = button(
    isPDF ? tr("打开其他 PDF", "Open another PDF") : tr("双页 PDF", "Side-by-side PDF"),
    "row-action full",
    () => void pdf(false),
    isPDF ? "folder" : "pdf",
  )
  openPDF.append(icon("external", 16))
  const pdfRow = div("row", openPDF)
  const tools = isPDF ? div("tools", pdfRow) : div("tools", display, inputRow, videoRow, more, pdfRow)
  if (!isPDF && prefs.floating) {
    const site = (show = false) =>
      chrome.tabs.sendMessage(tabId, { kind: "float-site", show }, { frameId: 0 }) as Promise<{
        hidden: boolean
      }>
    const restore = button(
      tr("在本站显示悬浮按钮", "Show button on this site"),
      "row row-action full",
      async () => {
        try {
          if ((await site(true)).hidden) fail("access")
          restore.remove()
        } catch (e) {
          message(e)
        }
      },
      "eye",
    )
    void site()
      .then((result) => {
        if (result?.hidden && tools.isConnected) tools.append(restore)
      })
      .catch(() => {})
  }
  const model = button(
    info.service && isFree(info.service.protocol)
      ? freeSources[info.service.protocol].name + tr(" · 免费", " · Free")
      : info.service?.model && info.service.protocol === "chat"
        ? info.service.model
        : info.service?.protocol === "list"
          ? tr("自定义接口", "Custom API")
          : "DeepLX",
    "row-action mono",
    () => settings(),
  )
  model.title = tr("更改翻译接口", "Change API endpoint")
  model.append(icon("right", 12))
  const dot = span("dot", "○")
  const count = span("meta")
  const retry = button(tr("重试", "Retry"), "link", () => void perform({ op: "retry" }))
  const footer = div("status", dot, model, count, retry)
  const feedback = div("notice")
  feedback.role = "status"
  let busy = false
  async function perform(cmd: Action) {
    if (busy) return
    busy = true
    ++statusVersion
    clearTimeout(poll)
    message()
    const token = lifecycle.signal
    try {
      await prefsWrites
      const status = await action(cmd)
      if (token.aborted) return
      state =
        cmd.op === "page" || cmd.op === "retry"
          ? {
              ...state,
              page: status.page,
              done: status.done,
              pending: status.pending,
              failed: status.failed,
              error: status.error,
            }
          : status
      if (cmd.op === "captions" && state.captions && state.source === "none") ccExpanded = true
      if (cmd.op === "audio") ccExpanded = state.audio
    } catch (e) {
      if (token.aborted) return
      if (codeOf(e) === "config") {
        settings()
        return
      }
      if (cmd.op === "audio" || cmd.op === "captions") {
        ccExpanded = true
        more.append(errorBox)
      } else footer.before(errorBox)
      message(e)
    } finally {
      busy = false
      if (!token.aborted) paint()
    }
  }
  paint = () => {
    if (panel !== "main") return
    const title = isPDF
      ? tr("对照翻译 PDF", "Translate PDF")
      : state.page
        ? tr("恢复原文", "Show original")
        : tr("翻译网页", "Translate page")
    if (page.querySelector(".label")?.textContent !== title)
      page.replaceChildren(
        icon(isPDF ? "pdf" : state.page ? "original" : "parallel"),
        span("label", title),
        span("spacer"),
        isPDF ? icon("external", 14) : span("mono", shortcut),
      )
    page.className = "translate-action " + (state.page ? "quiet" : "primary")
    page.disabled = blocked && !isPDF
    page.title = page.disabled ? explain("noAccess", info.prefs.locale) : title
    video.ariaChecked = String(state.captions)
    video.disabled = blocked || isPDF
    video.title = video.disabled ? page.title : videoLabel
    const names = {
      none: state.captions ? tr("等候字幕", "Waiting") : "",
      dom: "CC",
      track: "CC",
      audio: tr("转写中", "Live"),
      file: state.mediaName || "SRT",
    }
    source.textContent = names[state.source]
    source.title = state.mediaName ?? ""
    expand.ariaExpanded = String(ccExpanded)
    more.hidden = !ccExpanded
    load.disabled = isPDF || blocked || !state.video || state.audio
    load.title = load.disabled
      ? tr("先播放视频并关闭转写", "Play a video and stop transcription first")
      : "SRT / VTT"
    audio.disabled = !info.speech ? false : blocked || isPDF
    audio.textContent = info.speech
      ? state.audio
        ? tr("停止转写", "Stop audio")
        : tr("转写本页音频", "Transcribe tab")
      : tr("设置语音转写", "Set up speech")
    help.textContent = info.speech
      ? tr("本页音频发往 ", "Tab audio goes to ") +
        new URL(info.speech.url).host +
        tr("，转写文字由翻译接口处理。", ". The translation API receives the transcript.")
      : tr(
          "优先读取播放器字幕。没有字幕时，可导入字幕文件或设置语音转写。",
          "Uses the player’s captions. You can also load a subtitle file or configure speech to text.",
        )
    dot.textContent = state.pending ? "⠿" : state.page || state.captions ? "●" : "○"
    dot.classList.toggle("running", state.page || state.captions)
    count.textContent = state.pending
      ? tr("翻译中…", "Translating…")
      : state.page
        ? state.done + tr(" 段", " blocks")
        : ""
    feedback.textContent =
      blocked && !isPDF
        ? explain("noAccess", info.prefs.locale)
        : state.failed && state.error
          ? explain(state.error, info.prefs.locale)
          : state.ccError
            ? explain(state.ccError, info.prefs.locale)
            : state.captions && state.source === "none"
              ? tr(
                  "尚未读到字幕。可开启 CC 或使用语音转写。",
                  "No captions yet. Turn on CC or transcribe this tab.",
                )
              : ""
    retry.hidden = !state.failed
    feedback.className = "notice" + (state.failed || state.ccError ? " error" : "")
    clearTimeout(poll)
    if ((state.page || state.captions) && !blocked)
      poll = setTimeout(
        () => {
          if (!busy) void reloadStatus()
        },
        state.pending ? 420 : 1000,
      )
  }
  root.append(first)
  if (isPDF && tabURL) {
    const filePath = new URL(tabURL).pathname
    let filename = filePath.split("/").filter(Boolean).at(-1) || "PDF"
    try {
      filename = decodeURIComponent(filename)
    } catch {}
    const file = div("pdf-name mono", icon("page", 14), span("ellipsis", filename))
    file.title = filename
    root.append(file)
  }
  root.append(languagePair(), page, feedback, tools, errorBox, footer)
  paint()
}
async function start() {
  info = await send<Settings>({ kind: "settings" })
  if (standalone) {
    settings(location.hash === "#speech")
    return
  }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  tabId = tab?.id ?? -1
  tabURL = tab?.url
  isPDF = !!tabURL && /(?:\.pdf(?:[?#]|$)|\/pdf(?:[\/\?#]|$)|[?&]format=pdf(?:[&#]|$))/i.test(tabURL)
  const commands = await chrome.commands.getAll()
  shortcut =
    commands
      .find((c) => c.name === "page")
      ?.shortcut?.replace("Option", "⌥")
      .replace("Shift", "⇧")
      .replaceAll("+", "") ?? ""
  if (!info.service) {
    settings()
    return
  }
  main()
  await reloadStatus()
}
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && panel === "settings" && root.querySelector("details[open]")) {
    e.preventDefault()
    root.querySelector<HTMLButtonElement>(".back-to-api")?.click()
    return
  }
  if (e.key === "Escape" && panel !== "main" && !standalone && info.service) {
    e.preventDefault()
    main()
  }
})
void start().catch((e) => {
  root.replaceChildren(errorBox)
  message(e)
})
