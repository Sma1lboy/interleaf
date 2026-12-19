import { mkdir, readFile, writeFile } from "node:fs/promises"
import { zipSync } from "fflate"
import { paths } from "../src/ui/controls"

const out = "artifacts"
const manifest = JSON.parse(await readFile("public/manifest.json", "utf8"))
await mkdir(out, { recursive: true })
const tokens = await readFile("src/ui/tokens.css", "utf8")
const master = await readFile("src/assets/parallel.svg", "utf8")
const font = (await readFile("dist/mono.woff2")).toString("base64")
const archive: Record<string, Uint8Array> = {}
const iconList = Object.entries(paths)
  .map(([name, d]) => {
    const urlName = name.replace(/[A-Z]/g, (s) => "-" + s.toLowerCase())
    const icon = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}" stroke-width="1.33" vector-effect="non-scaling-stroke"/></svg>`
    archive["svg/" + urlName + ".svg"] = Buffer.from(icon + "\n")
    return `<a class="symbol" title="下载 ${urlName}.svg" href="data:image/svg+xml;base64,${Buffer.from(icon).toString("base64")}" download="${urlName}.svg">${icon}<span>${urlName}</span></a>`
  })
  .join("")
archive["parallel.svg"] = Buffer.from(master)
archive["tokens.css"] = Buffer.from(tokens)
archive["ROVE-LICENSE.txt"] = await readFile("public/ROVE-LICENSE.txt")
for (const size of [16, 24, 32, 48, 64, 128, 256])
  archive[`png/${size}.png`] = await readFile(`dist/icons/${size}.png`)
const iconZip = zipSync(archive, { level: 9, mtime: new Date(2026, 0, 1) })
await writeFile(out + "/rove-translate-icons.zip", iconZip)
const evidence = [
  "sample-translated",
  "sample",
  "input",
  "pdf",
  "scan",
  "film",
  "speech",
  "setup",
  "main",
  "light",
  "preferences",
  "transcribe",
  "pdf-popup",
  "cc-active",
  "page-active",
  "audio-popup",
]
const images = Object.fromEntries(
  await Promise.all(
    evidence.map(async (key) => {
      const data = await readFile("docs/evidence/" + key + ".png")
      return [key, "data:image/png;base64," + data.toString("base64")]
    }),
  ),
)
const list = [
  [
    "sample-translated",
    "网页",
    "双语网页",
    "在正文段落下面阅读译文。切换「仅译文」可以隐藏原文，再点「恢复原文」回到原网页。",
    "main",
  ],
  [
    "input",
    "输入框",
    "连按三次空格",
    "在输入框末尾连按三次空格，译文会回填到原处。继续输入会取消替换，完成后可撤销。",
    "preferences",
  ],
  [
    "pdf",
    "双页 PDF",
    "逐页对照",
    "原文在左，译文在右。滚动和缩放同时作用于两页，点选任一段可放大对照。",
    "pdf-popup",
  ],
  [
    "scan",
    "扫描页",
    "按页识别",
    "只有点击「识别并翻译本页」才会发送该页图像。简单版面按原行对齐，复杂版面使用段落视图。",
    "pdf-popup",
  ],
  [
    "film",
    "视频字幕",
    "跟随播放进度",
    "有字幕时读取播放器字幕并提前翻译下一组。没有可读字幕时，可导入 SRT 或 VTT 文件。",
    "main",
  ],
  [
    "speech",
    "语音转写",
    "没有字幕的视频",
    "点击「转写本页音频」后，转写接口接收标签页音频，翻译接口处理识别出的文字。可以随时停止。",
    "transcribe",
  ],
]
const palette = [
  ["paper", "底色"],
  ["surface", "浮层"],
  ["inset", "控件"],
  ["line", "分隔线"],
  ["ink", "正文"],
  ["muted", "说明"],
  ["accent", "主操作"],
  ["accent-soft", "选中背景"],
]
const html = `<!doctype html>
<html lang="zh-CN" data-theme="dark">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; script-src 'unsafe-inline'">
<title>Rove Translate · 界面与图标</title>
<link rel="icon" href="data:image/png;base64,${Buffer.from(archive["png/32.png"]).toString("base64")}">
<style>
${tokens}
@font-face{font-family:"JetBrains Mono";font-weight:100 800;font-display:swap;src:url("data:font/woff2;base64,${font}") format("woff2")}
*{box-sizing:border-box}body{margin:0;color:var(--ink);background:var(--paper);font:400 13px/1.6 var(--font-sans)}[hidden]{display:none!important}
button,a{color:inherit;font:inherit;cursor:pointer;text-decoration:none}button{background:none;border:none;border-radius:6px;padding:6px 12px}
a:focus-visible,button:focus-visible{outline:1px solid var(--accent);outline-offset:2px}button:hover,a.symbol:hover{background:var(--hover)}
button[aria-pressed=true]{background:var(--inset);color:var(--ink)}button[aria-pressed=true] svg{color:var(--accent)}
main,header{width:min(1420px,93vw);margin:0 auto}
header,nav,.group,.brand,.logo-line,.topline,.download,.sample-heading{display:flex;align-items:center}
header{padding:16px 0;gap:16px;border-bottom:1px solid var(--line-subtle)}
.brand{font:700 14px var(--font-mono);gap:7px;letter-spacing:.02em}
.brand img{width:30px;border-radius:6px;margin-right:4px}
.brand .brace{color:var(--accent)}
.brand .title{font:500 13px var(--font-mono);color:var(--muted)}
.version,.meta{font:400 12px/1.5 var(--font-mono);color:var(--subtle)}
nav,.group{gap:4px;flex-wrap:wrap;color:var(--muted)}
.space{flex:1}
.download{justify-content:center;color:var(--paper);font-weight:600;background:var(--accent);border-radius:6px;padding:6px 12px;gap:6px;width:max-content}
.download:hover{text-decoration:underline}
.topline{justify-content:space-between;margin:20px 0 16px;gap:10px;flex-wrap:wrap}
.chooser{padding:0;margin:0;min-width:0;display:flex;gap:4px;flex-wrap:wrap}
.chooser button{display:flex;gap:7px;align-items:center}
.chooser button::before{content:"";border:1px solid var(--subtle);border-radius:50%;width:6px;height:6px}
.chooser button[aria-pressed=true]::before{background:var(--accent);border-color:var(--accent)}
.current{display:grid;grid-template-columns:minmax(0,1fr) 320px;gap:clamp(18px,3vw,42px);align-items:start}
figure{margin:0}figure button{display:block;width:100%;padding:0;background:var(--surface);border:1px solid var(--line);overflow:hidden;cursor:zoom-in}
figure img{display:block;width:100%;height:auto}
aside h1,.page-title{font-size:16px;line-height:1.5;font-weight:600;margin:0}
aside p,.details{color:var(--muted);margin:6px 0 18px;line-height:1.7;text-wrap:pretty}
.sample-heading{justify-content:space-between;margin:22px 0 10px;color:var(--subtle);font-size:12px}
#popup{display:block;border-radius:8px;width:100%;height:auto;box-shadow:0 0 0 1px var(--line)}
aside .group button{padding:4px 9px;font-size:12px}
figcaption,footer{font-size:12px;line-height:1.7;color:var(--muted);padding:12px 0}
footer{border-top:1px solid var(--line-subtle);margin-top:28px;display:flex;justify-content:space-between;flex-wrap:wrap;gap:16px}
footer code{font-family:var(--font-mono);color:var(--ink)}
.logo-line{gap:24px;padding:26px 0 20px;flex-wrap:wrap}.logo-line>img{width:82px}.logo-line p{margin:6px 0}
.swatches,.icons{display:grid;gap:10px}
.swatches{grid-template-columns:repeat(8,minmax(0,1fr));margin:22px 0 24px}
.swatch>div{height:60px;border-radius:6px;border:1px solid var(--line);margin-bottom:8px}
.swatch span{display:block}.swatch .meta{overflow-wrap:anywhere}
.icons{grid-template-columns:repeat(5,minmax(0,1fr));margin:14px 0 30px}
.symbol{display:flex;align-items:center;gap:16px;padding:18px clamp(14px,2.3vw,36px);background:var(--surface);border-radius:6px}
.symbol span{font:400 12px var(--font-mono);color:var(--muted)}
.guide-row{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}
dialog{max-width:96vw;max-height:94vh;padding:0;border:1px solid var(--line);background:var(--surface);border-radius:8px;box-shadow:var(--shadow-dialog)}
dialog img{display:block;max-width:min(96vw,1600px);max-height:92vh;object-fit:contain;cursor:zoom-out}dialog::backdrop{background:var(--scrim)}
@media(max-width:980px){.current{grid-template-columns:minmax(0,1fr) 270px}.swatches{grid-template-columns:repeat(4,minmax(0,1fr))}.symbol{gap:10px}.version{display:none}}
@media(max-width:740px){
 main,header{width:calc(100% - 32px)}header{flex-wrap:wrap;gap:10px;padding:12px 0}header nav{order:3;width:100%;margin:0}
 nav button,header>button,.chooser button{padding:6px 8px}
 .current{grid-template-columns:1fr;gap:12px}.current aside{max-width:460px}
 #popup,.sample-heading{max-width:320px}
 .swatches{grid-template-columns:repeat(4,minmax(0,1fr))}.icons{grid-template-columns:repeat(3,minmax(0,1fr))}.symbol{flex-direction:column;gap:8px;padding:12px 0}.symbol span{font-size:11px}
 .logo-line{gap:16px}.topline{margin-top:12px}.chooser{gap:5px}.chooser button{font-size:12px}
 .logo-line>img{width:60px}.swatch>div{height:42px}.swatch .meta{font-size:11px}.group{gap:2px}
}
</style></head>
<body>
<header>
<div class="brand"><img alt="" src="data:image/png;base64,${Buffer.from(archive["png/64.png"]).toString("base64")}"><span class="brace">[</span>rove<span class="brace">]</span><span class="title">translate</span></div>
<span class="version">v${manifest.version}</span><span class="space"></span>
<nav aria-label="内容"><button id="screens" aria-pressed="true">实测画面</button><button id="assets" aria-pressed="false">图标与主题</button></nav>
<button id="theme" class="meta">浅色外观</button>
</header>
<main>
<section id="screens-panel">
<div class="topline">
<nav class="chooser" aria-label="功能">${list.map(([, name], i) => `<button data-scene="${i}" aria-pressed="${i === 0}">${name}</button>`).join("")}</nav>
<div class="group" id="comparison"><button aria-pressed="false" id="before">原文</button><button aria-pressed="true" id="after">双语</button></div>
</div>
<div class="current">
<figure><button id="zoom" aria-label="放大截图"><img id="screen" alt=""></button><figcaption>Chrome for Testing 159.0.8154.108 · 实际扩展截图 · 点击放大</figcaption></figure>
<aside>
<h1 id="heading"></h1><p id="description"></p>
<div class="sample-heading">扩展面板<div class="group"><button id="action" aria-pressed="true">操作</button><button id="config" aria-pressed="false">接口</button></div></div>
<img id="popup" alt="扩展面板">
</aside>
</div>
</section>
<section id="assets-panel" hidden>
<div class="logo-line"><img src="data:image/png;base64,${Buffer.from(archive["png/128.png"]).toString("base64")}" alt="Rove Translate 标记">
<div><h1 class="page-title">两行文字，一对括号</h1><p class="details">上行是原文，下行是译文。错开的陶土色括号呼应 Rove 的文字标记。</p><span class="meta">JetBrains Mono · System sans · 12 / 13 / 14 / 16 px</span></div>
<div class="space"></div><a class="download" href="data:application/zip;base64,${Buffer.from(iconZip).toString("base64")}" download="rove-translate-icons.zip">下载图标与主题</a></div>
<div class="swatches">${palette.map(([key, name]) => `<div class="swatch"><div style="background:var(--${key})"></div><span>${name}</span><span class="meta" data-color="${key}"></span></div>`).join("")}</div>
<div class="guide-row"><h2 class="page-title">操作图标</h2><span class="meta">24 × 24 · 1.33 px · 点击下载 SVG</span></div>
<div class="icons">${iconList}</div>
</section>
<footer><span>双击项目中的 <code>Start-Preview.command</code>，可在独立浏览器里试用。</span><span class="meta">Rove Translate · Manifest V3</span></footer>
</main>
<dialog id="detail" aria-label="原尺寸预览"><img alt="当前功能的截图"></dialog>
<script>
const pictures=${JSON.stringify(images)}
const cases=${JSON.stringify(list)}
const el=id=>document.getElementById(id)
let index=0,before=false,config=false
const choose=(a,b,on)=>{el(a).ariaPressed=String(on);el(b).ariaPressed=String(!on)}
function render(){
 const [key,name,title,description,panel]=cases[index]
 el("screen").src=pictures[index===0&&before?"sample":key]
 el("screen").alt=name+"实测画面"
 el("heading").textContent=title
 el("description").textContent=description
 el("comparison").hidden=index!==0
 const currentPanel=index===0&&!before?"page-active":index===4?"cc-active":index===5?"audio-popup":panel
 el("popup").src=pictures[config?"setup":document.documentElement.dataset.theme==="light"&&panel==="main"?"light":currentPanel]
 choose("action","config",!config)
 choose("before","after",before)
 for(const b of document.querySelectorAll("[data-scene]"))b.ariaPressed=String(index===Number(b.dataset.scene))
 for(const item of document.querySelectorAll("[data-color]")){
   const value=getComputedStyle(document.documentElement).getPropertyValue("--"+item.dataset.color).trim()
   item.textContent=value.startsWith("rgb")?"14%":value
 }
}
for(const b of document.querySelectorAll("[data-scene]"))b.onclick=()=>{index=Number(b.dataset.scene);config=before=false;render()}
el("action").onclick=()=>{config=false;render()}
el("config").onclick=()=>{config=true;render()}
el("before").onclick=()=>{before=true;render()}
el("after").onclick=()=>{before=false;render()}
el("theme").onclick=()=>{
 const day=document.documentElement.dataset.theme!=="light"
 document.documentElement.dataset.theme=day?"light":"dark"
 el("theme").textContent=day?"深色外观":"浅色外观"
 render()
}
function section(screens){choose("screens","assets",screens);el("screens-panel").hidden=!screens;el("assets-panel").hidden=screens}
el("screens").onclick=()=>section(true)
el("assets").onclick=()=>section(false)
el("zoom").onclick=()=>{el("detail").querySelector("img").src=el("screen").src;el("detail").showModal()}
el("detail").onclick=()=>el("detail").close()
render()
</script></body></html>`
await writeFile(out + "/preview.html", html)
console.log("Preview bytes", Buffer.byteLength(html), "· action icons", Object.keys(paths).length)
