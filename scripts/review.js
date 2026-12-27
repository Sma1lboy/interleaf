function showReview(pictures, meta, cases, items) {
  const el = (id) => document.getElementById(id)
  const all = (s) => Array.from(document.querySelectorAll(s))
  const set = (b, pressed) => b.setAttribute("aria-pressed", String(pressed))
  const size = (n) => String(n).padStart(2, "0")
  let index = 0,
    before = false,
    panel = "free",
    source = "google",
    expanded = true,
    hidden = false
  const currentTheme = (key) =>
    document.documentElement.dataset.theme === "light" && pictures[key + "-light"] ? key + "-light" : key
  const dialog = el("detail"),
    frame = el("rt-frame"),
    photo = frame.querySelector("img")
  let filter = "all",
    reel = items,
    at = 0
  function enlarge(on) {
    frame.dataset.enlarged = String(on)
    el("rt-fit").textContent = on ? "适应" : "放大"
    frame.scrollTo(0, 0)
  }
  function show(offset = 0) {
    at = (at + offset + reel.length) % reel.length
    const [key, title] = reel[at]
    const n = items.findIndex((row) => row[0] === key) + 1
    const number = document.createElement("span")
    number.className = "rt-number"
    number.textContent = size(n)
    el("rt-caption").replaceChildren(number, title)
    frame.dataset.small = String(meta[key].width < 500)
    photo.src = pictures[currentTheme(key)]
    photo.alt = title
    enlarge(false)
    if (!dialog.open) dialog.showModal()
  }
  function openPicture(key, allPages = false) {
    reel = items.filter((row) => allPages || filter === "all" || row[2] === filter)
    at = reel.findIndex((row) => row[0] === key)
    if (at !== -1) show()
  }
  function section(which) {
    for (const n of ["pages", "screens", "assets"]) {
      set(el(n), n === which)
      el(n + "-panel").hidden = n !== which
    }
    window.scrollTo(0, 0)
  }
  function chooseFilter(id) {
    filter = id
    for (const btn of all("[data-filter]")) set(btn, btn.dataset.filter === filter)
    for (const group of all("[data-group]")) group.hidden = filter !== "all" && filter !== group.dataset.group
    window.scrollTo(0, 0)
  }
  function currentScreen() {
    if (index === 0) {
      if (hidden) return "sample-hidden"
      if (before) return expanded ? "float-open" : "sample"
      return expanded ? "float-active" : "sample-translated"
    }
    if (index === 1 && before) return "input-start"
    return cases[index][0]
  }
  function currentPanel() {
    if (panel === "free") return "free-" + source
    if (panel === "config") return "setup"
    if (index === 0) return hidden ? "restore" : before ? "main" : "page-active"
    return cases[index][4]
  }
  function render() {
    const [, name, title, description] = cases[index]
    const right = currentPanel()
    el("screen").src = pictures[currentTheme(currentScreen())]
    el("screen").alt = name + "演示"
    el("popup").src = pictures[currentTheme(right)]
    el("heading").textContent = title
    el("description").textContent = description
    el("comparison").hidden = index > 1 || hidden
    el("before").textContent = index === 1 ? "输入原文" : "原文"
    el("after").textContent = index === 1 ? "回填译文" : "双语"
    set(el("before"), before)
    set(el("after"), !before)
    el("restore-rail").hidden = index !== 0 || !hidden
    el("rt-rail").hidden = index !== 0 || hidden
    el("rt-rail").classList.toggle("folded", !expanded)
    el("toggle-page").title = before ? "翻译网页" : "恢复原文"
    for (const b of all("[data-scene]")) set(b, index === Number(b.dataset.scene))
    for (const key of ["action", "free", "config"]) set(el(key), panel === key)
    el("rt-sources").hidden = el("hit-custom").hidden = panel !== "free"
    el("hit-free").hidden = panel !== "config"
    const scale = 100 / meta[right].height
    all("[data-source]").forEach((b, i) => {
      b.style.top = (114 + i * 54) * scale + "%"
      b.style.height = 52 * scale + "%"
      set(b, b.dataset.source === source)
    })
    for (const id of ["hit-custom", "hit-free"]) {
      el(id).style.top = 60 * scale + "%"
      el(id).style.height = 42 * scale + "%"
    }
    el("demo-note").textContent =
      panel === "free"
        ? "点选接口查看配置。这里仅切换截图，不会发送文字。"
        : "预览使用示例文字，设置请在扩展中修改。"
    for (const item of all("[data-color]")) {
      const { backgroundColor } = getComputedStyle(item.parentElement.firstElementChild)
      const channels = backgroundColor.match(/\d+/g).slice(0, 3)
      item.textContent = "#" + channels.map((n) => Number(n).toString(16).padStart(2, "0")).join("")
    }
  }
  function chooseScene(n) {
    index = n
    before = hidden = false
    expanded = true
    panel = n === 0 ? "free" : "action"
    render()
  }
  function showTheme() {
    for (const b of all("[data-picture]"))
      b.querySelector("img").src = pictures[currentTheme(b.dataset.picture)]
    render()
  }
  for (const n of ["pages", "screens", "assets"]) el(n).onclick = () => section(n)
  for (const b of all("[data-filter]")) b.onclick = () => chooseFilter(b.dataset.filter)
  for (const b of all("[data-picture]")) b.onclick = () => openPicture(b.dataset.picture)
  for (const b of all("[data-scene]")) b.onclick = () => chooseScene(Number(b.dataset.scene))
  for (const b of all("[data-source]"))
    b.onclick = () => {
      source = b.dataset.source
      render()
    }
  for (const id of ["action", "free", "config"])
    el(id).onclick = () => {
      panel = id
      render()
    }
  el("before").onclick = () => {
    before = true
    render()
  }
  el("after").onclick = () => {
    before = false
    render()
  }
  el("zoom").onclick = () => openPicture(currentScreen(), true)
  el("show-popup").onclick = () => openPicture(currentPanel(), true)
  el("theme").onclick = () => {
    const light = document.documentElement.dataset.theme !== "light"
    document.documentElement.dataset.theme = light ? "light" : "dark"
    el("theme").textContent = light ? "深色外观" : "浅色外观"
    showTheme()
  }
  el("see-all").onclick = () => {
    chooseFilter("all")
    section("pages")
  }
  el("rt-rail").onpointerenter = () => {
    if (!expanded) {
      expanded = true
      render()
    }
  }
  el("rt-rail").onpointerleave = () => {
    if (expanded) {
      expanded = false
      render()
    }
  }
  el("toggle-page").onclick = () => {
    before = !before
    expanded = true
    render()
  }
  el("hide-rail").onclick = () => {
    hidden = true
    before = true
    panel = "action"
    render()
  }
  el("restore-rail").onclick = () => {
    hidden = false
    expanded = true
    render()
  }
  el("open-panel").onclick = () => {
    panel = "action"
    render()
  }
  el("open-captions").onclick = () => chooseScene(4)
  el("hit-free").onclick = () => {
    panel = "free"
    render()
  }
  el("hit-custom").onclick = () => {
    panel = "config"
    render()
  }
  el("rt-next").onclick = () => show(1)
  el("rt-prev").onclick = () => show(-1)
  el("rt-exit").onclick = () => dialog.close()
  el("rt-fit").onclick = photo.onclick = () => enlarge(frame.dataset.enlarged !== "true")
  dialog.onclick = (e) => {
    if (e.target === dialog) dialog.close()
  }
  dialog.onkeydown = (e) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault()
      show(e.key === "ArrowRight" ? 1 : -1)
    }
  }
  let start = null
  frame.addEventListener(
    "touchstart",
    (e) => {
      start = e.touches.length === 1 ? e.touches[0] : null
    },
    { passive: true },
  )
  frame.addEventListener(
    "touchend",
    (e) => {
      if (start && frame.dataset.enlarged !== "true" && e.changedTouches.length === 1) {
        const dx = e.changedTouches[0].clientX - start.clientX,
          dy = e.changedTouches[0].clientY - start.clientY
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.6) show(dx < 0 ? 1 : -1)
      }
      start = null
    },
    { passive: true },
  )
  el("rt-top").onclick = () => window.scrollTo(0, 0)
  showTheme()
}
