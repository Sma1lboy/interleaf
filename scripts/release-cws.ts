import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import { copyFile, mkdir, readFile, unlink, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { chromium } from "@playwright/test"
import { unzipSync } from "fflate"

const pkg = JSON.parse(await readFile("package.json", "utf8"))
const version: string = pkg.version
const outDir = resolve("artifacts/chrome-web-store")
await mkdir(outDir, { recursive: true })

// 1. Copy verified extension archive as the Chrome Web Store upload ZIP and re-verify CWS invariants.
const srcZip = resolve(`artifacts/rove-translate-${version}.zip`)
const cwsZipName = `interleaf-${version}-cws.zip`
const cwsZipPath = join(outDir, cwsZipName)
const zipBytes = await readFile(srcZip)
const sha256 = createHash("sha256").update(zipBytes).digest("hex")
await writeFile(cwsZipPath, zipBytes)
await writeFile(cwsZipPath + ".sha256", `${sha256}  ${cwsZipName}\n`)

const entries = unzipSync(zipBytes)
const manifest = JSON.parse(Buffer.from(entries["manifest.json"]).toString("utf8"))
assert.equal(manifest.manifest_version, 3)
assert.equal(manifest.version, version)
assert.ok(manifest.default_locale, "manifest.default_locale required for CWS localization")
for (const locale of ["zh_CN", "zh_TW", "en", "ja", "ko"]) {
  const key = `_locales/${locale}/messages.json`
  assert.ok(entries[key], `Missing ${key}`)
  const msg = JSON.parse(Buffer.from(entries[key]).toString("utf8"))
  assert.ok(msg.extName?.message?.length > 0 && msg.extName.message.length <= 75)
  assert.ok(msg.extDescription?.message?.length > 0 && msg.extDescription.message.length <= 132)
}
for (const [name, data] of Object.entries(entries)) {
  if (/^[^/]+\.(html|js|css|json)$/.test(name)) {
    const text = Buffer.from(data).toString("utf8")
    assert.doesNotMatch(text, /127\.0\.0\.1:3425|gpt-6-luna|\/Users\/jacksonc|sourceMappingURL=/i)
  }
}

// 2. Copy 128x128 store icon.
const iconPath = join(outDir, "icon-128.png")
await copyFile("dist/icons/128.png", iconPath)
const iconBuf = await readFile(iconPath)
assert.equal(iconBuf.readUInt32BE(16), 128)
assert.equal(iconBuf.readUInt32BE(20), 128)

// 3. Load real Optical Lens extension screenshots as data URIs.
const evDir = `docs/evidence/${version}`
async function dataUri(file: string) {
  const ext = file.split(".").at(-1)!
  const mime = ext === "webp" ? "image/webp" : ext === "svg" ? "image/svg+xml" : "image/png"
  const raw = await readFile(join(evDir, file))
  return `data:${mime};base64,${raw.toString("base64")}`
}

type Lang = "zh" | "en"
async function images(lang: Lang) {
  const load = (file: string) => dataUri(lang === "en" ? "en/" + file : file)
  return {
    floatActiveLight: await load("float-active-light.webp"),
    sampleDark: await load("sample-translated.webp"),
    mainLight: await load("main-light.png"),
    mainDark: await load("main.png"),
    optionsLight: await load("options-light.webp"),
    filmDark: await load("film.webp"),
    pdfLight: await load("pdf-light.webp"),
    inputLight: await load("input-light.webp"),
    icon128: `data:image/png;base64,${iconBuf.toString("base64")}`,
  }
}

const markSvg = `<svg viewBox="0 0 32 32" width="32" height="32" aria-hidden="true">
  <path fill="#2b7fe0" opacity=".18" d="M15.8 1h6.6l-6 30H9.8z"/>
  <path fill="currentColor" d="M2 4h13.2l-.8 4H2zM2 16h10.8l-.8 4H2z"/>
  <path fill="#2b7fe0" opacity=".52" d="M15.2 4l5.4 6-.8 4-5.4-6zM12.8 16l5.4 6-.8 4-5.4-6z"/>
  <path fill="#2b7fe0" d="M20.6 10H30v4H19.8zM18.2 22H30v4H17.4z"/>
</svg>`

const baseCss = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 100%; height: 100%; overflow: hidden;
    font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans", "Segoe UI", "Microsoft YaHei", system-ui, sans-serif;
    -webkit-font-smoothing: antialiased;
    color: #0d1b27;
    background: #e9eef2;
  }
  .canvas {
    position: relative; width: 100%; height: 100%;
    padding: 44px 56px 0;
    display: flex; flex-direction: column;
    background:
      radial-gradient(960px 480px at 88% -8%, rgba(43, 127, 224, 0.14), transparent 62%),
      linear-gradient(180deg, #f3f6f9 0%, #e6ecf2 100%);
  }
  .canvas.dark {
    color: #e9f0f6;
    background:
      radial-gradient(960px 520px at 86% -6%, rgba(105, 180, 255, 0.15), transparent 60%),
      linear-gradient(180deg, #10161d 0%, #090d12 100%);
  }
  .slab {
    position: absolute; top: -40px; right: 110px; width: 180px; height: 920px;
    background: linear-gradient(180deg, rgba(43, 127, 224, 0.06), rgba(43, 127, 224, 0.01));
    transform: skewX(-11.5deg); pointer-events: none;
  }
  .dark .slab {
    background: linear-gradient(180deg, rgba(105, 180, 255, 0.08), rgba(105, 180, 255, 0.01));
  }
  .head {
    position: relative; z-index: 2;
    display: flex; align-items: flex-start; justify-content: space-between; gap: 32px;
    margin-bottom: 26px;
  }
  .copy h1 {
    font-size: 36px; line-height: 1.22; font-weight: 680; letter-spacing: -0.024em;
    margin-bottom: 8px;
  }
  .copy p {
    font-size: 18px; line-height: 1.45; color: #43566a; font-weight: 450;
  }
  .dark .copy p { color: #a9b8c6; }
  .badge {
    display: inline-flex; align-items: center; gap: 10px; flex: none;
    padding: 8px 14px; border-radius: 14px;
    background: rgba(252, 253, 254, 0.88);
    border: 1px solid rgba(16, 42, 66, 0.12);
    box-shadow: 0 4px 16px -6px rgba(14, 38, 60, 0.16);
    font-size: 15px; font-weight: 640; letter-spacing: -0.015em;
  }
  .dark .badge {
    background: rgba(21, 28, 36, 0.86);
    border-color: rgba(196, 222, 245, 0.14);
    box-shadow: 0 8px 24px -8px rgba(0, 0, 0, 0.55);
  }
  .badge svg { width: 22px; height: 22px; }
  .frame {
    position: relative; z-index: 2; flex: 1; min-height: 0;
    border-radius: 18px 18px 0 0; overflow: hidden;
    border: 1px solid rgba(16, 42, 66, 0.14); border-bottom: 0;
    background: #fff;
    box-shadow: 0 24px 64px -18px rgba(14, 38, 60, 0.28), 0 1px 2px rgba(14, 38, 60, 0.08);
  }
  .dark .frame {
    background: #0e1216;
    border-color: rgba(196, 222, 245, 0.14);
    box-shadow: 0 28px 72px -18px rgba(0, 0, 0, 0.72);
  }
  .frame img {
    display: block; width: 100%; height: 100%;
    object-fit: cover; object-position: top center;
  }
`

interface Slide {
  name: string
  width: number
  height: number
  html: string
}
const makeSlides = (lang: Lang, imgs: Awaited<ReturnType<typeof images>>): Slide[] => {
  const t = (zh: string, en: string) => (lang === "en" ? en : zh)
  return [
    {
      name: "01-bilingual-webpage-1280x800.png",
      width: 1280,
      height: 800,
      html: `<!doctype html><html><head><meta charset="utf-8"><style>${baseCss}</style></head><body>
      <div class="canvas">
        <div class="slab"></div>
        <div class="head">
          <div class="copy">
            <h1>${t("31 种语言双语对照，译文排在原文下方", "Every paragraph, with its translation below")}</h1>
            <p>${t("支持中、英、日、韩、法、德、西、阿拉伯语等 31 种语言互译（含 RTL 排版）· 点右侧按钮一键切换与恢复", "31 languages, right-to-left included · Click the button on the right to translate, again to restore")}</p>
          </div>
          <div class="badge">${markSvg}<span>Interleaf</span></div>
        </div>
        <div class="frame">
          <img src="${imgs.floatActiveLight}" style="object-position: 50% 0%" alt="">
        </div>
      </div>
    </body></html>`,
    },
    {
      name: "02-popup-and-providers-1280x800.png",
      width: 1280,
      height: 800,
      html: `<!doctype html><html><head><meta charset="utf-8"><style>${baseCss}
      .stage {
        position: relative; z-index: 2; flex: 1;
        display: grid; grid-template-columns: 310px 310px 1fr; gap: 28px;
        align-items: start; padding-top: 10px;
      }
      .card {
        border-radius: 18px; overflow: hidden;
        border: 1px solid rgba(16, 42, 66, 0.14);
        box-shadow: 0 22px 54px -18px rgba(14, 38, 60, 0.24), 0 1px 2px rgba(14, 38, 60, 0.08);
        background: #fcfdfe;
      }
      .card.dk { background: #0e1216; border-color: rgba(16, 42, 66, 0.24); }
      .card img { display: block; width: 100%; height: auto; }
      .card.wide { height: 540px; background: #fcfdfe; }
      .card.wide img { width: 100%; height: 100%; object-fit: cover; object-position: center; transform: scale(1.19); }
      .cap {
        margin-top: 12px; font-size: 13px; color: #5a6c7e; font-weight: 500;
      }
    </style></head><body>
      <div class="canvas">
        <div class="slab"></div>
        <div class="head">
          <div class="copy">
            <h1>${t("免密钥免费接口，或接你自己的 API", "Start free without a key, or use your own API")}</h1>
            <p>${t("浅色与深色自动跟随系统 · 支持 OpenAI 兼容、DeepLX、本机模型与免费接口", "Works with OpenAI-compatible APIs, DeepLX, local models and free services")}</p>
          </div>
          <div class="badge">${markSvg}<span>Interleaf</span></div>
        </div>
        <div class="stage">
          <div>
            <div class="card"><img src="${imgs.mainLight}" alt=""></div>
            <div class="cap">${t("浅色面板 · 默认跟随系统", "Light, or follow your system")}</div>
          </div>
          <div>
            <div class="card dk"><img src="${imgs.mainDark}" alt=""></div>
            <div class="cap">${t("深色面板 · 曜石光学层", "Dark")}</div>
          </div>
          <div>
            <div class="card wide"><img src="${imgs.optionsLight}" alt=""></div>
            <div class="cap">${t("免费接口与自定义 API 随时切换，密钥只留在本机", "Switch services any time. Keys are stored in this browser.")}</div>
          </div>
        </div>
      </div>
    </body></html>`,
    },
    {
      name: "03-video-subtitles-1280x800.png",
      width: 1280,
      height: 800,
      html: `<!doctype html><html><head><meta charset="utf-8"><style>${baseCss}</style></head><body>
      <div class="canvas dark">
        <div class="slab"></div>
        <div class="head">
          <div class="copy">
            <h1>${t("视频双语字幕，默认关闭、按需开启", "Two-language captions, only when you want them")}</h1>
            <p>${t("不打扰流媒体自带字幕 · 支持字幕轨、导入 SRT / VTT 文件与标签页音频转写", "Off by default · Reads the player’s captions, SRT and VTT files, or transcribes tab audio")}</p>
          </div>
          <div class="badge">${markSvg}<span>Interleaf</span></div>
        </div>
        <div class="frame">
          <img src="${imgs.filmDark}" style="object-position: 50% 0%" alt="">
        </div>
      </div>
    </body></html>`,
    },
    {
      name: "04-dual-page-pdf-1280x800.png",
      width: 1280,
      height: 800,
      html: `<!doctype html><html><head><meta charset="utf-8"><style>${baseCss}</style></head><body>
      <div class="canvas">
        <div class="slab"></div>
        <div class="head">
          <div class="copy">
            <h1>${t("双页 PDF 对照阅读，段落连线同步", "The original PDF and its translation, side by side")}</h1>
            <p>${t("原页在左、译文在右，滚动与缩放同步 · 悬停或点选段落用蓝宝石连线标出对应句", "Both pages scroll and zoom together · Point at a passage to see its match")}</p>
          </div>
          <div class="badge">${markSvg}<span>Interleaf</span></div>
        </div>
        <div class="frame">
          <img src="${imgs.pdfLight}" style="object-position: 50% 0%" alt="">
        </div>
      </div>
    </body></html>`,
    },
    {
      name: "05-input-and-dark-mode-1280x800.png",
      width: 1280,
      height: 800,
      html: `<!doctype html><html><head><meta charset="utf-8"><style>${baseCss}
      .split {
        position: relative; z-index: 2; flex: 1; min-height: 0;
        display: grid; grid-template-columns: 1fr 1fr; gap: 24px;
      }
      .pane {
        border-radius: 18px 18px 0 0; overflow: hidden;
        border: 1px solid rgba(16, 42, 66, 0.14); border-bottom: 0;
        box-shadow: 0 22px 54px -18px rgba(14, 38, 60, 0.25);
        display: flex; flex-direction: column; background: #fff;
      }
      .pane.dk { background: #0e1216; }
      .pane-bar {
        padding: 12px 18px; font-size: 13px; font-weight: 600;
        color: #43566a; background: #f4f7fa; border-bottom: 1px solid rgba(16, 42, 66, 0.09);
      }
      .pane.dk .pane-bar {
        color: #a9b8c6; background: #141a21; border-bottom-color: rgba(196, 222, 245, 0.09);
      }
      .pane img {
        width: 100%; flex: 1; min-height: 0; object-fit: cover; object-position: center 42%;
      }
      .pane.dk img { object-position: center 22%; }
    </style></head><body>
      <div class="canvas">
        <div class="slab"></div>
        <div class="head">
          <div class="copy">
            <h1>${t("多语言输入框连按三下空格，深浅外观同步适配", "Press Space three times to translate what you typed")}</h1>
            <p>${t("支持任意目标语言原位替换与一键撤销 · 深色网页自动匹配深曜石视觉层", "The text is replaced in place, and you can undo it · Works in light and dark")}</p>
          </div>
          <div class="badge">${markSvg}<span>Interleaf</span></div>
        </div>
        <div class="split">
          <div class="pane">
            <div class="pane-bar">${t("输入框原位翻译 · 完成后可撤销", "Translate a text box in place")}</div>
            <img src="${imgs.inputLight}" alt="">
          </div>
          <div class="pane dk">
            <div class="pane-bar">${t("深色网页双语阅读 · 悬浮按钮自动切换深色", "Reading on a dark page")}</div>
            <img src="${imgs.sampleDark}" alt="">
          </div>
        </div>
      </div>
    </body></html>`,
    },
    {
      name: "promo-small-440x280.png",
      width: 440,
      height: 280,
      html: `<!doctype html><html><head><meta charset="utf-8"><style>${baseCss}
      .promo {
        position: relative; width: 100%; height: 100%; padding: 30px 32px;
        display: flex; flex-direction: column; justify-content: space-between;
        background:
          radial-gradient(320px 220px at 90% 10%, rgba(43, 127, 224, 0.2), transparent 65%),
          linear-gradient(145deg, #f7fafc 0%, #e5edf5 100%);
      }
      .promo .slab { right: 24px; width: 88px; height: 360px; top: -30px; }
      .brand { position: relative; z-index: 2; display: flex; align-items: center; gap: 14px; }
      .brand img {
        width: 56px; height: 56px; border-radius: 14px;
        box-shadow: 0 8px 20px -6px rgba(10, 91, 196, 0.3);
      }
      .brand .name { font-size: 28px; font-weight: 700; letter-spacing: -0.025em; }
      .brand .tag { font-size: 13px; color: #0a5bc4; font-weight: 600; margin-top: 2px; }
      .desc { position: relative; z-index: 2; }
      .desc h2 { font-size: 20px; line-height: 1.32; font-weight: 650; letter-spacing: -0.015em; }
      .pills { display: flex; gap: 6px; margin-top: 12px; flex-wrap: wrap; }
      .pills span {
        font-size: 12px; font-weight: 550; padding: 4px 10px; border-radius: 999px;
        background: rgba(255, 255, 255, 0.85); color: #2b4156;
        border: 1px solid rgba(16, 42, 66, 0.1);
      }
    </style></head><body>
      <div class="promo">
        <div class="slab"></div>
        <div class="brand">
          <img src="${imgs.icon128}" alt="">
          <div>
            <div class="name">Interleaf</div>
            <div class="tag">${t("31 种语言双语阅读", "Read in two languages")}</div>
          </div>
        </div>
        <div class="desc">
          <h2>${t("多语种网页、PDF 与视频，<br>译文直接排在原文旁", "Translations right next to the original")}</h2>
          <div class="pills"><span>${t("31 种语言", "31 languages")}</span><span>${t("双页 PDF", "PDFs")}</span><span>${t("视频字幕", "Captions")}</span><span>${t("输入框", "Text boxes")}</span></div>
        </div>
      </div>
    </body></html>`,
    },
    {
      name: "promo-marquee-1400x560.png",
      width: 1400,
      height: 560,
      html: `<!doctype html><html><head><meta charset="utf-8"><style>${baseCss}
      .marquee {
        position: relative; width: 100%; height: 100%; padding: 52px 64px;
        display: grid; grid-template-columns: 520px 1fr; gap: 48px; align-items: center;
        background:
          radial-gradient(640px 420px at 82% 20%, rgba(43, 127, 224, 0.18), transparent 64%),
          linear-gradient(135deg, #f7fafc 0%, #e4ecf4 100%);
      }
      .marquee .slab { right: 340px; width: 190px; height: 700px; top: -60px; }
      .left { position: relative; z-index: 2; display: flex; flex-direction: column; gap: 20px; }
      .brand { display: flex; align-items: center; gap: 14px; }
      .brand img {
        width: 56px; height: 56px; border-radius: 14px;
        box-shadow: 0 10px 24px -8px rgba(10, 91, 196, 0.34);
      }
      .brand span { font-size: 28px; font-weight: 700; letter-spacing: -0.025em; }
      .left h1 { font-size: 42px; line-height: 1.2; font-weight: 700; letter-spacing: -0.028em; }
      .left p { font-size: 18px; line-height: 1.55; color: #43566a; }
      .pills { display: flex; gap: 10px; flex-wrap: wrap; }
      .pills span {
        font-size: 14px; font-weight: 560; padding: 7px 14px; border-radius: 999px;
        background: rgba(255, 255, 255, 0.88); color: #0d1b27;
        border: 1px solid rgba(16, 42, 66, 0.12);
      }
      .pills span.pri { background: #0a5bc4; color: #fff; border-color: transparent; }
      .right { position: relative; z-index: 2; height: 456px; }
      .bg-shot {
        position: absolute; left: 0; top: 18px; width: 650px; height: 420px;
        border-radius: 16px; overflow: hidden;
        border: 1px solid rgba(16, 42, 66, 0.14);
        box-shadow: 0 24px 60px -20px rgba(14, 38, 60, 0.28);
        background: #fff;
      }
      .bg-shot img { width: 100%; height: 100%; object-fit: cover; object-position: left top; }
      .fg-pop {
        position: absolute; right: 0; top: 44px; width: 284px;
        border-radius: 18px; overflow: hidden;
        border: 1px solid rgba(16, 42, 66, 0.16);
        box-shadow: 0 28px 64px -16px rgba(10, 32, 56, 0.36);
        background: #fcfdfe;
      }
      .fg-pop img { display: block; width: 100%; height: auto; }
    </style></head><body>
      <div class="marquee">
        <div class="slab"></div>
        <div class="left">
          <div class="brand"><img src="${imgs.icon128}" alt=""><span>Interleaf</span></div>
          <h1>${t("31 种语言互译，<br>网页、PDF 与视频直接对照", "Read webpages, PDFs and videos in two languages")}</h1>
          <p>${t("覆盖中、英、日、韩、法、德、西、俄、阿拉伯语等 31 种语言（含 RTL 排版）。支持免费接口与你自己的 API，无广告、无统计、密钥只留本机。", "31 languages. Use a free service or your own API. No account, no ads, no analytics.")}</p>
          <div class="pills">
            <span class="pri">${t("31 种语言互译", "31 languages")}</span>
            <span>${t("网页双语", "Webpages")}</span>
            <span>${t("双页 PDF", "PDFs")}</span>
            <span>${t("视频字幕", "Captions")}</span>
            <span>${t("输入框翻译", "Text boxes")}</span>
          </div>
        </div>
        <div class="right">
          <div class="bg-shot"><img src="${imgs.pdfLight}" alt=""></div>
          <div class="fg-pop"><img src="${imgs.mainLight}" alt=""></div>
        </div>
      </div>
    </body></html>`,
    },
  ]
}
const slides = makeSlides("zh", await images("zh"))
const englishSlides = makeSlides("en", await images("en")).map((s) => ({ ...s, name: "en/" + s.name }))
await mkdir(join(outDir, "en"), { recursive: true })

const browser = await chromium.launch({
  headless: true,
  channel: "chromium",
  executablePath: process.env.CFT_BIN || undefined,
})
try {
  const page = await browser.newPage()
  for (const slide of [...slides, ...englishSlides]) {
    await page.setViewportSize({ width: slide.width, height: slide.height })
    await page.setContent(slide.html, { waitUntil: "load" })
    await page.evaluate(async () => {
      await document.fonts.ready
      await Promise.all([...document.images].map((img) => img.decode()))
    })
    const tmp = join(outDir, ".tmp-" + slide.name.replace("/", "-"))
    const dest = join(outDir, slide.name)
    await page.screenshot({ path: tmp, animations: "disabled" })
    // Convert to strict 24-bit RGB PNG (no alpha channel) for Chrome Web Store upload rules.
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", tmp, "-pix_fmt", "rgb24", dest])
    await unlink(tmp)
    const png = await readFile(dest)
    assert.equal(png.readUInt32BE(16), slide.width, `${slide.name} width mismatch`)
    assert.equal(png.readUInt32BE(20), slide.height, `${slide.name} height mismatch`)
    assert.equal(png[25], 2, `${slide.name} must be 24-bit RGB without alpha (colorType=2)`)
    console.log(
      "CWS asset:",
      slide.name,
      `${slide.width}x${slide.height}`,
      `${Math.round(png.length / 1024)} KB`,
    )
  }
} finally {
  await browser.close()
}

// 4. Write a self-contained Chrome Web Store release proposal HTML (for remote share review).
const b64File = async (p: string) => `data:image/png;base64,${(await readFile(p)).toString("base64")}`
const localeRows = await Promise.all(
  ["zh_CN", "zh_TW", "en", "ja", "ko"].map(async (loc) => {
    const m = JSON.parse(Buffer.from(entries[`_locales/${loc}/messages.json`]).toString("utf8"))
    return {
      loc,
      name: m.extName.message,
      desc: m.extDescription.message,
      len: m.extDescription.message.length,
    }
  }),
)
const embeddedSlides = await Promise.all(
  slides.map(async (s) => ({ ...s, src: await b64File(join(outDir, s.name)) })),
)
const iconSrc = await b64File(iconPath)
const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
const proposalHtml = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Interleaf v${version} · Chrome Web Store 发布前总览与素材 Proposal</title>
<style>
  :root {
    color-scheme: light;
    --bg: #eef2f6; --card: #ffffff; --inset: #f4f7fa;
    --ink: #0d1b27; --muted: #43566a; --subtle: #627588;
    --line: rgba(16,42,66,.12); --accent: #0a5bc4; --wash: rgba(10,91,196,.09);
    --ok: #157347; --ok-bg: rgba(21,115,71,.1);
    --sans: -apple-system, BlinkMacSystemFont, "PingFang SC", "Segoe UI", "Microsoft YaHei", system-ui, sans-serif;
    --mono: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
  }
  html[data-theme="dark"] {
    color-scheme: dark;
    --bg: #0b0f14; --card: #131920; --inset: #1a222b;
    --ink: #e9f0f6; --muted: #a9b8c6; --subtle: #8596a6;
    --line: rgba(196,222,245,.12); --accent: #69b4ff; --wash: rgba(105,180,255,.13);
    --ok: #62cf97; --ok-bg: rgba(98,207,151,.12);
  }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--ink); font: 14px/1.6 var(--sans); }
  header {
    position: sticky; top: 0; z-index: 20;
    background: color-mix(in srgb, var(--card) 92%, transparent);
    backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
    border-bottom: 1px solid var(--line);
  }
  .head-in {
    max-width: 1320px; margin: 0 auto; padding: 14px 24px;
    display: flex; flex-wrap: wrap; gap: 12px 20px; align-items: center; justify-content: space-between;
  }
  .brand { display: flex; align-items: center; gap: 12px; }
  .brand img { width: 34px; height: 34px; border-radius: 9px; }
  .brand h1 { margin: 0; font-size: 17px; font-weight: 680; }
  .brand small { display: block; font-size: 12px; color: var(--muted); }
  .nav { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
  .nav a, .nav button {
    font: 500 12px var(--sans); padding: 6px 12px; border-radius: 999px;
    border: 1px solid var(--line); background: var(--card); color: var(--ink);
    text-decoration: none; cursor: pointer;
  }
  main { max-width: 1320px; margin: 0 auto; padding: 24px 24px 80px; }
  section { margin-top: 36px; scroll-margin-top: 76px; }
  section:first-child { margin-top: 0; }
  h2 { margin: 0 0 14px; font-size: 18px; font-weight: 660; display: flex; align-items: center; gap: 10px; }
  h2 span.tag { font: 500 12px var(--mono); padding: 2px 8px; border-radius: 999px; background: var(--wash); color: var(--accent); }
  .summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 12px; }
  .box { background: var(--card); border: 1px solid var(--line); border-radius: 14px; padding: 14px 16px; }
  .box b { display: block; font-size: 12px; color: var(--muted); margin-bottom: 4px; font-weight: 550; }
  .box .val { font: 600 14px var(--mono); word-break: break-all; }
  .pill-ok { display: inline-block; font-size: 12px; font-weight: 600; padding: 2px 9px; border-radius: 999px; background: var(--ok-bg); color: var(--ok); }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(480px, 1fr)); gap: 18px; }
  figure { margin: 0; background: var(--card); border: 1px solid var(--line); border-radius: 14px; overflow: hidden; }
  figure img { display: block; width: 100%; height: auto; cursor: zoom-in; }
  figcaption { padding: 10px 14px; font-size: 13px; color: var(--muted); border-top: 1px solid var(--line); display: flex; justify-content: space-between; gap: 8px; }
  .promos { display: flex; flex-wrap: wrap; gap: 18px; align-items: flex-start; }
  .promos figure.icon { width: 196px; }
  .promos figure.icon img { width: 128px; height: 128px; margin: 22px auto; border-radius: 24px; }
  .promos figure.small { width: 440px; max-width: 100%; }
  .promos figure.marquee { width: 620px; max-width: 100%; }
  .two-col { display: grid; grid-template-columns: repeat(auto-fit, minmax(420px, 1fr)); gap: 16px; }
  .card { background: var(--card); border: 1px solid var(--line); border-radius: 14px; padding: 18px 20px; }
  .card h3 { margin: 0 0 10px; font-size: 15px; font-weight: 640; }
  pre.copy {
    margin: 8px 0 0; padding: 12px 14px; border-radius: 10px;
    background: var(--inset); border: 1px solid var(--line);
    white-space: pre-wrap; word-break: break-word;
    font: 13px/1.6 var(--sans); color: var(--ink);
  }
  table { width: 100%; border-collapse: collapse; background: var(--card); border: 1px solid var(--line); border-radius: 14px; overflow: hidden; }
  th, td { text-align: left; padding: 11px 14px; border-bottom: 1px solid var(--line); vertical-align: top; font-size: 13px; }
  th { background: var(--inset); color: var(--muted); font-weight: 600; white-space: nowrap; }
  tr:last-child td { border-bottom: 0; }
  code { font-family: var(--mono); font-size: 12px; }
  .note { margin: 0 0 14px; color: var(--muted); font-size: 13px; }
  dialog { max-width: 96vw; max-height: 94vh; padding: 0; border: 1px solid var(--line); border-radius: 12px; background: var(--card); }
  dialog img { display: block; max-width: 94vw; max-height: 90vh; width: auto; height: auto; cursor: zoom-out; }
  dialog::backdrop { background: rgba(6,12,20,.72); }
  @media (max-width: 640px) { .grid, .two-col { grid-template-columns: 1fr; } }
</style>
</head>
<body>
<header>
  <div class="head-in">
    <div class="brand">
      <img src="${iconSrc}" alt="Interleaf">
      <div>
        <h1>Interleaf v${version} · Chrome Web Store 发布前 Proposal</h1>
        <small>审核确认无误后，将按本页全部素材与文案上传并提交 Chrome Web Store 审核</small>
      </div>
    </div>
    <nav class="nav">
      <a href="#pkg">安装包</a>
      <a href="#shots">5 张商店截图</a>
      <a href="#promo">图标与宣传图</a>
      <a href="#listing">商店文案</a>
      <a href="#privacy">权限与隐私</a>
      <a href="#reviewer">审核说明</a>
      <button id="themeBtn">切换深浅</button>
    </nav>
  </div>
</header>
<main>
  <section id="pkg">
    <h2>1. 发布包与质量检查 <span class="pill-ok">准备就绪</span></h2>
    <div class="summary">
      <div class="box"><b>上传 ZIP</b><div class="val">${cwsZipName}</div><small style="color:var(--muted)">${Math.round(zipBytes.length / 1024)} KB · Manifest V3 · Chrome 129+</small></div>
      <div class="box"><b>SHA-256</b><div class="val" style="font-size:11px">${sha256}</div></div>
      <div class="box"><b>多语言支持</b><div class="val">31 种语言互译</div><small style="color:var(--muted)">商店 _locales：zh_CN / zh_TW / en / ja / ko · 含 RTL</small></div>
      <div class="box"><b>合规与安全门禁</b><div class="val">0 遥测 / 0 远程代码</div><small style="color:var(--muted)">已清掉本机 Magpie 预填，密钥仅存 TRUSTED_CONTEXTS</small></div>
      <div class="box"><b>Privacy Policy URL</b><div class="val" style="font-size:12px">github.com/Sma1lboy/interleaf/blob/main/docs/privacy.md</div></div>
      <div class="box"><b>类别 / 性质</b><div class="val">Productivity · 免费开源</div><small style="color:var(--muted)">MIT License · 无会员墙无广告</small></div>
    </div>
  </section>

  <section id="shots">
    <h2>2. 商店截图 <span class="tag">5 张 · 1280 × 800 · RGB24 无透明通道</span></h2>
    <p class="note">点击任意图片可全尺寸放大审阅。全部使用原创试读素材（无第三方版权风险）。</p>
    <div class="grid">
      ${embeddedSlides
        .slice(0, 5)
        .map(
          (s) =>
            `<figure><img src="${s.src}" alt="${s.name}"><figcaption><span>${s.name}</span><span>${s.width}×${s.height} · RGB24</span></figcaption></figure>`,
        )
        .join("")}
    </div>
  </section>

  <section id="promo">
    <h2>3. 商店图标与宣传图 <span class="tag">128×128 / 440×280 / 1400×560</span></h2>
    <div class="promos">
      <figure class="icon"><img src="${iconSrc}" alt="Store Icon"><figcaption><span>icon-128.png</span><span>128×128</span></figcaption></figure>
      <figure class="small"><img src="${embeddedSlides[5].src}" alt="Small Promo"><figcaption><span>promo-small-440x280.png</span><span>440×280 · RGB24</span></figcaption></figure>
      <figure class="marquee"><img src="${embeddedSlides[6].src}" alt="Marquee Promo"><figcaption><span>promo-marquee-1400x560.png</span><span>1400×560 · RGB24</span></figcaption></figure>
    </div>
  </section>

  <section id="listing">
    <h2>4. 商店多语言简介与详情文案 <span class="tag">5 套 _locales + 中英完整介绍</span></h2>
    <table style="margin-bottom:16px">
      <thead><tr><th>Locale</th><th>名称</th><th>商店简介（上限 132 字符）</th><th>字数</th></tr></thead>
      <tbody>
        ${localeRows
          .map(
            (r) =>
              `<tr><td><code>${r.loc}</code></td><td>${esc(r.name)}</td><td>${esc(r.desc)}</td><td><code>${r.len}/132</code></td></tr>`,
          )
          .join("")}
      </tbody>
    </table>
    <div class="two-col">
      <div class="card">
        <h3>中文（简体）详细说明</h3>
        <pre class="copy">看各国网页、读多语种 PDF、写外语邮件或者看外语视频时，不需要切来切去复制粘贴。Interleaf 支持 31 种语言自由互译（涵盖简繁中文、英语、日语、韩语、法语、德语、西班牙语、俄语、阿拉伯语、希伯来语、泰语、越南语等，并原生适配阿拉伯语/希伯来语/波斯语等 RTL 从右到左排版），把译文直接排在原文旁边，用完点一下就能恢复原文。

支持四种常用场景：
1. 网页双语对照：点击网页右侧的悬浮按钮（或按 Alt+Shift+A），每一段译文会排在原段下方，支持随时在「双语」和「仅译文」之间切换，也支持选中任意文字右键翻译。
2. 多语言输入框原位翻译：在网页评论框、聊天框或邮件里写完一段话，快速连按三次空格即可原位替换成你指定的任意目标语言（支持智能反向或固定目标语种），支持直接撤销；不会触碰密码框和验证码输入框。
3. 双页 PDF 对照阅读：拖入本地 PDF 或直接打开网页 PDF，左侧保留原页，右侧显示译文，滚动和缩放同步，点选任意段落会用连线标出对应译文。遇到扫描件时支持按页确认调用你自己的识图模型。
4. 视频双语字幕：默认关闭，不打扰 Netflix、HBO 或各视频平台自带的字幕。需要时在扩展里打开「视频字幕」（或按 Alt+Shift+C），支持读取播放器字幕轨、导入 SRT/VTT 字幕文件，或手动开启标签页音频转写。

自由选择翻译接口：
- 内置免密钥免费接口：Google、MyMemory、Apertium 等，点选保存就能直接用。
- 支持你自己的 API：OpenAI 兼容接口（/chat/completions、/responses、/messages）、自定义翻译列表接口、DeepLX，以及本机运行的 Ollama / LM Studio。
- 没有会员墙、没有广告、没有统计上报，API Key 仅保存在 Chrome 本机扩展存储中。</pre>
      </div>
      <div class="card">
        <h3>English Detailed Description</h3>
        <pre class="copy">Read articles in any language, browse foreign PDFs, draft multilingual replies, or watch videos without switching tabs to copy and paste. Interleaf translates across 31 languages (including English, Chinese, Japanese, Korean, French, German, Spanish, Italian, Portuguese, Russian, Arabic, Hebrew, Thai, Vietnamese, and more — with native RTL text direction support), placing translations right next to the original text and restoring the page in one click.

Four everyday workflows in one lightweight extension:
1. Bilingual webpage reading: Click the edge-docked button on the right (or press Alt+Shift+A) to add translations below each paragraph. Switch instantly between Bilingual and Translation-only modes, or right-click selected text to translate in a floating card.
2. Multilingual in-place input translation: Type in any standard text field, press Space three times, and Interleaf replaces your draft in your chosen target language (smart reverse or any fixed language among 31 languages) with one-click Undo. Password and OTP fields are automatically skipped.
3. Side-by-side PDF reader: Open an online PDF or drop a local file to read the original page on the left and its translation on the right with synced scrolling, synced zoom, and linked paragraph highlighting. Scanned image pages can be translated page-by-page using your own vision-capable API.
4. On-demand video bilingual subtitles: Off by default so it never interferes with platforms that already have subtitles you prefer. Turn it on when needed (Alt+Shift+C) to translate native caption tracks, load local SRT/VTT files, or optionally transcribe tab audio with your own Whisper-compatible endpoint.

Bring your own API or start with free endpoints:
- Keyless free endpoints included: Google, MyMemory, and Apertium (explicitly chosen and saved by you).
- Full custom API support: OpenAI-compatible endpoints (/chat/completions, /responses, /messages), custom JSON list endpoints, DeepLX, and local servers such as Ollama or LM Studio.
- No paywalls, no ads, no analytics, and no developer proxy. Your API keys stay in Chrome local extension storage.</pre>
      </div>
    </div>
  </section>

  <section id="privacy">
    <h2>5. 权限说明与隐私声明（Privacy Practices 后台填报内容）</h2>
    <div class="card" style="margin-bottom:16px">
      <h3>Single Purpose Description（单一用途）</h3>
      <pre class="copy">Interleaf translates webpages, selected text, input box drafts, PDF documents, and video subtitles across 31 languages into the user's chosen language using either a user-selected keyless translation endpoint or the user's own translation/transcription API.</pre>
    </div>
    <table>
      <thead><tr><th>权限 / 声明项</th><th>提交给 Google 审核的说明</th></tr></thead>
      <tbody>
        <tr><td><code>storage</code></td><td>Stores user preferences (language pair, theme, display mode, floating button position, per-site hidden list) and custom API endpoint/key locally in <code>chrome.storage.local</code> with <code>TRUSTED_CONTEXTS</code>.</td></tr>
        <tr><td><code>contextMenus</code></td><td>Adds a right-click menu item so users can translate selected text into a floating card.</td></tr>
        <tr><td><code>activeTab</code></td><td>Accesses the active tab on explicit user click/shortcut to translate page/selection or open an online PDF in the side-by-side reader.</td></tr>
        <tr><td><code>scripting</code></td><td>Injects the translation engine on demand into frames or pre-existing tabs when the user explicitly starts translation or subtitles.</td></tr>
        <tr><td><code>offscreen</code></td><td>Creates an offscreen audio document only when the user clicks "Transcribe tab audio" to play back captured tab audio while encoding 16 kHz mono WAV chunks.</td></tr>
        <tr><td><code>tabCapture</code></td><td>Captures active tab audio solely on explicit user click for captionless videos. Never accesses microphone; stops immediately on Stop or tab close.</td></tr>
        <tr><td><code>host_permissions</code><br><code>127.0.0.1 / localhost</code></td><td>Allows direct connection to local user-run translation or transcription servers (Ollama, LM Studio, local Whisper/Index helper).</td></tr>
        <tr><td><code>optional_host_permissions</code><br><code>http(s)://*/*</code></td><td>Requested dynamically only for the origin of a custom remote API URL entered by the user or an online PDF the user opens.</td></tr>
        <tr><td><code>content_scripts</code><br><code>http(s)://*/*</code></td><td>Lightweight idle script for optional floating translate button and triple-space input trigger. Reads/sends zero text until user triggers translation.</td></tr>
        <tr><td><strong>Remote Code</strong></td><td><strong>No</strong> — All JS, CSS, SVG, and PDF.js bundles are packaged locally inside the ZIP.</td></tr>
        <tr><td><strong>Data Usage</strong></td><td>仅勾选 <strong>Website content</strong>（按需发送待译文字或单页扫描图到用户选定接口）；勾选三项合规承诺（不售卖、不用于无关用途、不用于信用评估）。</td></tr>
      </tbody>
    </table>
  </section>

  <section id="reviewer">
    <h2>6. 审核测试说明与发布动作确认</h2>
    <div class="two-col">
      <div class="card">
        <h3>Notes for Reviewer（免密钥 15 秒测通步骤）</h3>
        <pre class="copy">How to test without an API key:
1. Open any webpage (e.g., https://en.wikipedia.org/wiki/Train).
2. Click the Interleaf toolbar icon (or the floating button on the right edge).
3. In Settings, switch to "Free" (免费接口), select "Google", and click "Save" (保存).
4. Click "Translate page" (翻译网页) or the floating button to toggle bilingual translation and restore original text.
5. Click "Dual PDF" (双页 PDF) to open the local side-by-side PDF reader and drop any PDF file.
6. Video subtitles are off by default; on a captioned HTML5/YouTube video, toggle "Video subtitles" (视频字幕) on to preview bilingual captions.</pre>
      </div>
      <div class="card">
        <h3>你点头后我会执行的发布步骤</h3>
        <pre class="copy">1. 把 design-system 合并到 main 并 push 到 GitHub，确认 docs/privacy.md 公开可访问（HTTP 200）。
2. 在你的真实 Chrome（后台 tab group，不抢焦点）打开 Chrome Web Store Developer Console。
3. 上传 artifacts/chrome-web-store/interleaf-${version}-cws.zip，填齐所有商品详情、5 张 1280×800 截图、图标与宣传图、权限理由、隐私勾选和审核测试步骤。
4. 若遇到 Google 二次验证/登录确认会立即叫你接手，填完保存草稿或直接按你指示点击「提交审核」。</pre>
      </div>
    </div>
  </section>
</main>
<dialog id="dlg"><img id="dlgImg" alt=""></dialog>
<script>
const dlg = document.getElementById('dlg');
const dlgImg = document.getElementById('dlgImg');
document.querySelectorAll('figure img').forEach(img => {
  img.onclick = () => { dlgImg.src = img.src; dlg.showModal(); };
});
dlg.onclick = () => dlg.close();
let dark = matchMedia('(prefers-color-scheme: dark)').matches;
const apply = () => document.documentElement.dataset.theme = dark ? 'dark' : 'light';
document.getElementById('themeBtn').onclick = () => { dark = !dark; apply(); };
apply();
</script>
</body></html>`
await writeFile(join(outDir, "release-proposal.html"), proposalHtml)
await writeFile(join(outDir, "preview-cws.html"), proposalHtml)
console.log(
  "Chrome Web Store release kit & proposal ready:",
  outDir,
  `(${Math.round(Buffer.byteLength(proposalHtml) / 1024)} KB)`,
)
