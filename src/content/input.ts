import { translateText } from "../core/bridge"
import { codeOf, explain } from "../core/errors"
import { inputPair, readable } from "../core/language"
import { label, localize, type PublicSettings } from "../core/model"
import { toast } from "./surface"

type Native = HTMLInputElement | HTMLTextAreaElement
type Field = Native | HTMLElement
const native = (el: HTMLElement): el is Native =>
  el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
const spaces = /[ \u00A0]{3}$/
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
function selectionIn(field: Field) {
  const root = field.getRootNode() as Document | (ShadowRoot & { getSelection?: () => Selection | null })
  return root.getSelection?.() ?? getSelection()
}
const embedded =
  'img,video,audio,iframe,canvas,svg,[contenteditable="false"],[data-mention],[data-private],a[href],hr,table,strong,b,i,code,em,pre'
function fragment(field: Field): Text | undefined | null {
  if (native(field) || !field.querySelector(embedded)) return undefined
  const caret = selectionIn(field)
  const leaf = caret?.anchorNode
  if (
    !(leaf instanceof Text) ||
    !field.contains(leaf) ||
    leaf.parentElement?.closest('[contenteditable="false"],[data-mention],[data-private],a[href],code,pre')
  )
    return null
  return leaf
}
function fullText(field: Field, leaf?: Text) {
  if (leaf) return field.contains(leaf) ? leaf.data : ""
  return native(field) ? field.value : field.innerText.replace(/\n+$/, "")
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
      k >= 3 &&
      spaces.test(field.value.slice(0, k)) &&
      changeNative(field, k - 3, k, "")
    )
  }
  const sel = selectionIn(field)
  if (!sel?.isCollapsed || !sel.rangeCount || !field.contains(sel.anchorNode)) return false
  const node = sel.anchorNode
  const end = sel.anchorOffset
  if (!(node instanceof Text) || end < 3 || !spaces.test(node.data.slice(0, end))) return false
  const range = document.createRange()
  range.setStart(node, end - 3)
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
function replace(field: Field, text: string, leaf?: Text) {
  if (native(field)) {
    if (
      (field.maxLength >= 0 && text.length > field.maxLength) ||
      (field instanceof HTMLInputElement && /[\r\n]/.test(text))
    )
      return false
    return changeNative(field, 0, field.value.length, text)
  }
  const selection = selectionIn(field)
  if (!selection) return false
  const range = document.createRange()
  range.selectNodeContents(leaf ?? field)
  selection.removeAllRanges()
  selection.addRange(range)
  return document.execCommand("insertText", false, text)
}
export class InputTranslator {
  private request?: AbortController
  constructor(
    private get: () => Promise<PublicSettings>,
    private config: () => void,
  ) {}
  async trigger(element: HTMLElement, valid: () => boolean) {
    const info = await this.get().catch(() => null)
    if (!info?.prefs.input || !valid()) return
    const field = fieldFor(element)
    if (!field || field !== activeElement()) return
    const leaf = fragment(field)
    if (leaf === null) return
    const raw = fullText(field, leaf)
    if (!raw.trim() || !readable(raw.trim()) || raw.length > 32003) return
    if (!info.ready) {
      const tr = localize(info.prefs.locale)
      toast(info.prefs, explain("config", info.prefs.locale), {
        action: tr("设置", "Settings"),
        click: this.config,
      })
      return
    }
    if (!removeSpaces(field)) return
    return this.run(field)
  }
  focused() {
    const field = fieldFor(activeElement())
    if (!field || fragment(field) === null) return false
    void this.run(field)
    return true
  }
  cancel() {
    const active = !!this.request && !this.request.signal.aborted
    this.request?.abort()
    return active
  }
  private async run(field: Field) {
    this.request?.abort()
    const leaf = fragment(field)
    if (leaf === null) return
    const before = fullText(field, leaf)
    if (!readable(before.trim())) return
    const controller = (this.request = new AbortController())
    const { signal } = controller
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
    const pair = info.limitedPairs ? { from: prefs.from, to: prefs.to } : inputPair(before, prefs)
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
      const translated = await translateText(
        before.trim(),
        { ...pair, revision: prefs.revision },
        "input",
        signal,
      )
      const output =
        before.slice(0, before.length - before.trimStart().length) +
        translated +
        before.slice(before.trimEnd().length)
      if (signal.aborted) return
      close?.()
      if (
        !field.isConnected ||
        activeElement() !== field ||
        fieldFor(field) !== field ||
        fullText(field, leaf) !== before
      ) {
        toast(prefs, explain("changed", prefs.locale))
        return
      }
      field.removeEventListener("input", abort)
      const done = replace(field, output, leaf)
      if (!done) {
        toast(prefs, tr("无法直接替换", "Cannot replace here"), {
          action: tr("复制译文", "Copy"),
          click: () => void navigator.clipboard.writeText(output),
          duration: 6000,
        })
        return
      }
      toast(
        prefs,
        (leaf ? tr("光标处已译为", "Selection translated to ") : tr("已译为", "Translated to ")) +
          label(pair.to, prefs.locale),
        {
          action: tr("撤销", "Undo"),
          click: () => {
            if (field.isConnected && fullText(field, leaf) === output && fieldFor(field) === field) {
              field.focus({ preventScroll: true })
              replace(field, before, leaf)
            }
          },
        },
      )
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
