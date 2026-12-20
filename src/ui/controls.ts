import { label, languages, type Locale, type Preferences, themeName } from "../core/model"

const captions = "M5 4h14q3 0 3 3v10q0 3-3 3H5q-3 0-3-3V7q0-3 3-3Zm1 8h3m3 0h6M6 16h7m3 0h2"
const exit = "M6 18 18 6M6 6l12 12"
const settings =
  "M3 7h4m5 0h9M3 17h9m5 0h4M7 7a2.5 2.5 0 1 1 5 0 2.5 2.5 0 0 1-5 0Zm5 10a2.5 2.5 0 1 1 5 0 2.5 2.5 0 0 1-5 0Z"
export const compactPaths = { captions, exit, settings } as const

export const paths = {
  parallel: "M8 4H3v13m13 3h5V7M8 9h8m-8 6h5",
  translate: "M3 5h12M9 2v3M5 8c1.8 4.4 5.4 7.4 8.5 8.2M13 5c-.8 5-4 9-10 12m9 4 4.5-11L21 21m-7-4h5",
  settings,
  swap: "M3 8h17l-4-4m5 12H4l4 4",
  right: "M9 5l7 7-7 7",
  down: "M5 9l7 7 7-7",
  back: "M20 12H4m7-7-7 7 7 7",
  exit,
  page: "M6 3h9l4 4v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Zm8 0v5h5M8 12h8m-8 4h5",
  input:
    "M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2ZM6 9h.1M10 9h.1M14 9h.1M18 9h.1M6 12h.1M10 12h.1M14 12h.1M18 12h.1M8 15h8",
  captions,
  pdf: "M12 6C9 4 5 4 2.5 4.5v14C5 18 9 18 12 20c3-2 7-2 9.5-1.5v-14C19 4 15 4 12 6v14M6 9l3 .5M6 13l3 .5m6-4 3-.5m-3 4.5 3-.5",
  external: "M6 18 18 6M7 6h11v11",
  original: "M4 5v6h6M4 11a8 8 0 1 1 2 7",
  check: "M4 12l5 5L20 6",
  copy: "M10 8h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2ZM4 15H3V5q0-2 2-2h10v1",
  play: "m7 4 12 8-12 8Z",
  sound: "M4 10v4m4-9v14m4-16v18M16 7v10m4-7v4",
  plus: "M4 12h16M12 4v16",
  minus: "M4 12h16",
  fit: "M3 9V4h5m13 5V4h-5M3 15v5h5m13-5v5h-5M7 12h10",
  folder: "M3 6q0-2 2-2h5l3 3h6q2 0 2 2v9q0 2-2 2H5q-2 0-2-2ZM3 10h18",
  mode: "M3 5h18M3 9h11M3 15h18M3 19h11",
  eye: "M2 12S6 5 12 5s10 7 10 7-4 7-10 7S2 12 2 12Zm7 0a3 3 0 1 0 6 0 3 3 0 0 0-6 0Z",
  eyeOff:
    "M3 3l18 18M6 6.5A19 19 0 0 0 2 12s4 7 10 7a9 9 0 0 0 5-1.5M9 5.5A10 10 0 0 1 12 5c6 0 10 7 10 7a18 18 0 0 1-2.5 3.5M10 10a3 3 0 0 0 4 4",
}
export type Icon = keyof typeof paths
export function icon(name: Icon, size = 16) {
  return strokeIcon(paths[name], size)
}
export function strokeIcon(data: string, size = 16) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg")
  svg.setAttribute("viewBox", "0 0 24 24")
  svg.setAttribute("width", String(size))
  svg.setAttribute("height", String(size))
  svg.setAttribute("fill", "none")
  svg.setAttribute("stroke", "currentColor")
  svg.setAttribute("stroke-linejoin", "round")
  svg.setAttribute("stroke-linecap", "round")
  svg.setAttribute("aria-hidden", "true")
  const path = document.createElementNS(svg.namespaceURI, "path")
  path.setAttribute("stroke-width", "1.33")
  path.setAttribute("vector-effect", "non-scaling-stroke")
  path.setAttribute("d", data)
  svg.append(path)
  return svg
}
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", ...children: (Node | string)[]) {
  const node = document.createElement(tag)
  if (cls) node.className = cls
  node.append(...children)
  return node
}
export const div = (cls: string, ...children: (string | Node)[]) => el("div", cls, ...children)
export const span = (cls: string, text = "") => el("span", cls, text)
export function button(label: string, cls: string, onClick: () => void, glyph?: Icon) {
  const b = el("button", cls)
  b.type = "button"
  if (glyph) b.append(icon(glyph))
  if (label) b.append(span("label", label))
  b.onclick = onClick
  return b
}
export function iconBtn(name: Icon, label: string, onClick: () => void) {
  const b = button("", "icon-btn", onClick, name)
  b.title = b.ariaLabel = label
  return b
}
export function wordmark() {
  return div(
    "brand",
    el("span", "mark", span("bracket", "[ "), "rove", span("bracket", " ]")),
    span("product", "translate"),
  )
}
export function applyTheme(prefs: Preferences) {
  document.documentElement.lang = prefs.locale === "zh" ? "zh-CN" : "en"
  document.documentElement.dataset.theme = themeName(prefs.theme)
}
export function toggle(label: string, checked: boolean, onClick: () => void) {
  const b = button("", "switch", onClick)
  b.role = "switch"
  b.ariaLabel = label
  b.ariaChecked = String(checked)
  b.append(span("toggle"))
  return b
}
export type Choice = [string, string]
export function pick(value: string, options: Choice[], label: string, onChange?: (s: string) => void) {
  const select = el("select")
  select.ariaLabel = label
  for (const [id, name] of options) select.add(new Option(name, id))
  select.value = value
  if (onChange) select.onchange = () => onChange(select.value)
  const box = div("select", select, icon("down", 12))
  return { box, select }
}
export function langOptions(locale: Locale, auto: boolean): Choice[] {
  const ids = Object.keys(languages) as Array<keyof typeof languages>
  const options: Choice[] = ids.map((id) => {
    if (locale === "en" && id === "zh-CN") return [id, "Chinese (CN)"]
    if (locale === "en" && id === "zh-TW") return [id, "Chinese (TW)"]
    return [id, label(id, locale)]
  })
  if (auto) options.unshift(["auto", label("auto", locale)])
  return options
}
export function segmented(items: Choice[], selected: string, label: string, choose: (id: string) => void) {
  const group = div("segment")
  group.role = "group"
  group.ariaLabel = label
  for (const [id, name] of items) {
    const item = button(name, "", () => {
      if (item.ariaPressed === "true") return
      for (const b of group.querySelectorAll("button")) b.ariaPressed = String(b === item)
      choose(id)
    })
    item.ariaPressed = String(selected === id)
    group.append(item)
  }
  return group
}
