import { translateText } from "../core/bridge"
import { codeOf, explain } from "../core/errors"
import { inputPair, readable } from "../core/language"
import { label, localize, type PublicSettings } from "../core/model"
import { toast } from "./surface"

type Native = HTMLInputElement | HTMLTextAreaElement
type Field = Native | HTMLElement
const native = (el: HTMLElement): el is Native =>
  el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
const spaces = /[ \u00A0]{2}$/
const sensitive =
  /(?:pass(?:word|code)?|otp|one[-_ ]?time|secret|token|security[-_ ]?code|api[-_ ]?key|card[-_ ]?(?:number|no|code)|cc-|cvc|cvv|pin[-_ ]?code|private[-_ ]?key|auth[-_ ]?code)/i

function fieldFor(target: EventTarget | null): Field | null {
  if (!(target instanceof HTMLElement)) return null
  if (
    target.closest(
      "[inert],[aria-disabled=true],[aria-readonly=true],[data-private],[data-1p-ignore],[data-rove-translate],.monaco-editor,.cm-editor,.CodeMirror",
    )
  )
    return null
  let field = target
  if (native(field)) {
    if (field.disabled || field.readOnly) return null
    if (field instanceof HTMLInputElement && !["text", "search"].includes(field.type)) return null
  } else {
    if (!field.isContentEditable || field === document.body) return null
    while (field.parentElement?.isContentEditable && field.parentElement !== document.body)
      field = field.parentElement
  }
  const identity = ["type", "name", "id", "autocomplete", "aria-label", "placeholder"]
    .map((k) => field.getAttribute(k) ?? "")
    .join(" ")
  return sensitive.test(identity) || /密码|密钥|验证码|银行卡|信用卡|口令/.test(identity) ? null : field
}
function activeElement(): Element | null {
  let active = document.activeElement
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement
  return active
}
function fullText(field: Field) {
  return native(field) ? field.value : field.innerText.replace(/\n+$/, "")
}
function simpleContent(field: Field) {
  return !field.querySelector(
    'img,video,audio,iframe,canvas,svg,[contenteditable="false"],[data-mention],hr,table',
  )
}
function changeNative(field: Native, start: number, end: number, text: string) {
  const before = field.value
  const expected = before.slice(0, start) + text + before.slice(end)
  field.setSelectionRange(start, end)
  try {
    document.execCommand(text ? "insertText" : "delete", false, text)
  } catch {}
  if (before === field.value && before !== expected) {
    field.setRangeText(text, start, end, "end")
    field.dispatchEvent(
      new InputEvent("input", {
        bubbles: true,
        composed: true,
        inputType: text ? "insertText" : "deleteContentBackward",
        data: text || null,
      }),
    )
  }
  return expected === field.value
}
function removeSpaces(field: Field): boolean {
  if (native(field)) {
    const k = field.selectionStart
    return (
      k !== null &&
      k === field.selectionEnd &&
      k >= 2 &&
      spaces.test(field.value.slice(0, k)) &&
      changeNative(field, k - 2, k, "")
    )
  }
  const sel = getSelection()
  if (!sel?.isCollapsed || !sel.rangeCount || !field.contains(sel.anchorNode)) return false
  const node = sel.anchorNode
  const end = sel.anchorOffset
  if (!(node instanceof Text) || end < 2 || !spaces.test(node.data.slice(0, end))) return false
  const range = document.createRange()
  range.setStart(node, end - 2)
  range.setEnd(node, end)
  sel.removeAllRanges()
  sel.addRange(range)
  if (!document.execCommand("delete")) {
    range.deleteContents()
    range.collapse(true)
    field.dispatchEvent(
      new InputEvent("input", { bubbles: true, composed: true, inputType: "deleteContentBackward" }),
    )
  }
  return true
}
function replace(field: Field, text: string) {
  if (native(field)) {
    if (
      (field.maxLength >= 0 && text.length > field.maxLength) ||
      (field instanceof HTMLInputElement && /[\r\n]/.test(text))
    )
      return false
    return changeNative(field, 0, field.value.length, text)
  }
  const selection = getSelection()
  if (!selection) return false
  const range = document.createRange()
  range.selectNodeContents(field)
  selection.removeAllRanges()
  selection.addRange(range)
  return document.execCommand("insertText", false, text)
}
export class InputTranslator {
  private lastField?: Field
  private lastAt = 0
  private count = 0
  private composition = false
  private request?: AbortController
  constructor(
    private get: () => Promise<PublicSettings>,
    private config: () => void,
    private cached: () => PublicSettings | undefined,
  ) {
    window.addEventListener(
      "compositionstart",
      () => {
        this.composition = true
        this.count = 0
        this.request?.abort()
      },
      true,
    )
    window.addEventListener(
      "compositionend",
      () => {
        this.composition = false
        this.count = 0
      },
      true,
    )
    window.addEventListener("keydown", this.key, true)
    window.addEventListener(
      "blur",
      () => {
        this.count = 0
      },
      true,
    )
  }
  private key = (event: KeyboardEvent) => {
    if (
      event.key !== " " ||
      event.repeat ||
      event.altKey ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      this.composition ||
      event.isComposing ||
      event.keyCode === 229 ||
      !event.isTrusted ||
      event.defaultPrevented ||
      !chrome.runtime?.id
    ) {
      this.count = 0
      return
    }
    if (this.cached()?.prefs.input === false) return
    const field = fieldFor(event.composedPath()[0])
    if (!field) {
      this.count = 0
      return
    }
    const now = performance.now()
    if (this.lastField !== field || now - this.lastAt > 350) this.count = 0
    this.lastField = field
    this.lastAt = now
    if (++this.count < 3) {
      if (!this.cached()) void this.get().catch(() => {})
      return
    }
    this.count = 0
    if (!simpleContent(field)) return
    const raw = fullText(field)
    if (!raw.trim() || !readable(raw.trim()) || raw.length > 32002) return
    if (!removeSpaces(field)) return
    event.preventDefault()
    event.stopImmediatePropagation()
    void this.run(field)
  }
  focused() {
    const field = fieldFor(activeElement())
    if (!field || !simpleContent(field)) return false
    void this.run(field)
    return true
  }
  cancel() {
    this.request?.abort()
  }
  private async run(field: Field) {
    this.request?.abort()
    const controller = (this.request = new AbortController())
    const { signal } = controller
    const before = fullText(field)
    if (!before.trim()) return
    const abort = () => controller.abort()
    field.addEventListener("input", abort, { once: true, signal })
    let close: (() => void) | undefined
    const info = await this.get().catch(() => null)
    if (!info || signal.aborted || !info.prefs.input) {
      abort()
      return
    }
    const { prefs } = info
    const tr = localize(prefs.locale)
    const pair = inputPair(before, prefs)
    try {
      if (!info.ready) {
        this.config()
        return
      }
      if (before.length > 32000) {
        toast(prefs, explain("size", prefs.locale), { error: true })
        return
      }
      const delay = setTimeout(() => {
        if (!signal.aborted)
          close = toast(prefs, tr("正译为", "Translating to ") + label(pair.to, prefs.locale) + "…", {
            busy: true,
            duration: 0,
            cancel: abort,
          })
      }, 140)
      signal.addEventListener(
        "abort",
        () => {
          clearTimeout(delay)
          close?.()
        },
        { once: true },
      )
      const output = await translateText(before, pair, "input", signal)
      if (signal.aborted) return
      close?.()
      if (!field.isConnected || activeElement() !== field || fullText(field) !== before) {
        toast(prefs, explain("changed", prefs.locale))
        return
      }
      field.removeEventListener("input", abort)
      const done = replace(field, output)
      if (!done) {
        toast(prefs, tr("无法直接替换", "Cannot replace here"), {
          action: tr("复制译文", "Copy"),
          click: () => void navigator.clipboard.writeText(output),
          duration: 6000,
        })
        return
      }
      toast(prefs, tr("已译为", "Translated to ") + label(pair.to, prefs.locale), {
        action: tr("撤销", "Undo"),
        click: () => {
          if (field.isConnected && fullText(field) === output) {
            field.focus({ preventScroll: true })
            replace(field, before)
          }
        },
      })
    } catch (error) {
      if (signal.aborted || codeOf(error) === "canceled") return
      toast(prefs, explain(error, prefs.locale), {
        error: true,
        action: tr("设置", "Settings"),
        click: this.config,
      })
    } finally {
      controller.abort()
      if (this.request === controller) this.request = undefined
    }
  }
}
