const guide = document.getElementById("guide")
const help = {
  read: "打开扩展，保存自己的接口，再点「翻译网页」。也可以按 ⌥ ⇧ A。",
  input: "在输入框末尾连按三次空格。翻译过程中按 Esc 可取消。",
  pdf: "打开样例 PDF，在扩展中点「对照翻译 PDF」。",
  video: "播放视频，然后在扩展里开启「视频字幕」。",
  speech: "在扩展里展开「视频字幕」，配置转写接口后点「转写本页音频」。",
}
const message = document.getElementById("message")
const movie = document.querySelector("video")
const subs = movie.querySelector("track")
let mode = "video"
function navigate(tab) {
  if (!Object.hasOwn(help, tab) || tab === "speech") tab = "read"
  for (const link of document.querySelectorAll("[data-tab]"))
    link.ariaPressed = String(tab === link.dataset.tab)
  for (const page of document.querySelectorAll("[data-page]")) page.hidden = page.dataset.page !== tab
  if (tab !== "video") movie.pause()
  window.scrollTo(0, 0)
  if (tab === "input") {
    message.focus({ preventScroll: true })
    message.setSelectionRange(message.value.length, message.value.length)
  }
  guide.textContent = help[tab === "video" ? mode : tab]
}
for (const btn of document.querySelectorAll("[data-tab]"))
  btn.onclick = () => {
    location.hash = btn.dataset.tab
  }
window.onhashchange = () => navigate(location.hash.slice(1))
document.getElementById("reset").onclick = () => {
  message.value = message.defaultValue
  message.dispatchEvent(new Event("input", { bubbles: true }))
  message.focus()
  message.setSelectionRange(message.value.length, message.value.length)
}
function captions(on) {
  const current = on ? "video" : "speech"
  if (mode === current) return
  mode = current
  document.getElementById("cc").ariaPressed = String(on)
  document.getElementById("speech").ariaPressed = String(!on)
  movie.pause()
  if (on) movie.append(subs)
  else subs.remove()
  movie.load()
  navigate("video")
}
document.getElementById("cc").onclick = () => captions(true)
document.getElementById("speech").onclick = () => captions(false)
async function open(which) {
  try {
    await window.openTranslatePanel(which)
  } catch {
    guide.textContent = "请用 Start-Preview.command 启动试用浏览器。"
  }
}
document.getElementById("open").onclick = () => void open("popup")
document.getElementById("pdf").onclick = () => void open("pdf")
navigate(location.hash.slice(1))
