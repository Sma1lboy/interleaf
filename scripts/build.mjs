import { build, transform } from "esbuild"
import { readFile, mkdir, writeFile, copyFile, cp, rm, stat } from "node:fs/promises"
import { Resvg } from "@resvg/resvg-js"
import { join } from "node:path"
const out = "dist"
const pkg = JSON.parse(await readFile("package.json", "utf8"))
const manifest = JSON.parse(await readFile("public/manifest.json", "utf8"))
if (manifest.version !== pkg.version) throw Error("package and manifest versions differ")
await rm(out, { recursive: true, force: true })
await cp("public", out, { recursive: true })
await mkdir(join(out, "icons"))
const svg = await readFile("src/assets/parallel.svg", "utf8")
for (const width of [16, 24, 32, 48, 64, 128, 256]) {
  const pixels = new Resvg(svg, { fitTo: { mode: "width", value: width } }).render()
  await writeFile(join(out, "icons", width + ".png"), pixels.asPng())
}
const mono = "node_modules/@fontsource-variable/jetbrains-mono/"
await copyFile(mono + "files/jetbrains-mono-latin-wght-normal.woff2", out + "/mono.woff2")
await copyFile(mono + "LICENSE", out + "/FONT-LICENSE.txt")
const lib = "node_modules/pdfjs-dist"
await mkdir(out + "/pdfjs")
await copyFile(lib + "/LICENSE", out + "/pdfjs/LICENSE.txt")
for (const name of ["pdf.worker.min.mjs", "pdf.renderer.min.mjs"])
  await copyFile(lib + "/build/" + name, out + "/pdfjs/" + name)
for (const folder of ["cmaps", "standard_fonts", "iccs", "wasm"]) {
  await cp(join(lib, folder), join(out, "pdfjs", folder), {
    recursive: true,
    filter: (name) => !name.toLowerCase().includes("quickjs"),
  })
}
const base = {
  bundle: true,
  outdir: out,
  target: "chrome131",
  minify: !process.env.READABLE,
  legalComments: "none",
  charset: "utf8",
  logLevel: "warning",
  loader: { ".css": "text" },
}
const inlineStyles = {
  name: "shadow-styles",
  setup(builder) {
    builder.onLoad({ filter: /\.css$/ }, async ({ path }) => {
      const css = await readFile(path, "utf8")
      const result = await transform(css, {
        loader: "css",
        minify: base.minify,
        target: base.target,
        charset: "utf8",
      })
      return { loader: "text", contents: result.code }
    })
  },
}
await Promise.all([
  build({
    ...base,
    format: "esm",
    plugins: [inlineStyles],
    entryPoints: {
      engine: "src/content/index.ts",
      worker: "src/background/worker.ts",
      popup: "src/ui/popup.ts",
      pdf: "src/pdf/viewer.ts",
      offscreen: "src/video/offscreen.ts",
      pcm: "src/video/pcm.ts",
    },
  }),
  build({
    ...base,
    format: "iife",
    plugins: [inlineStyles],
    entryPoints: { content: "src/content/bootstrap.ts", float: "src/content/float.ts" },
  }),
  build({
    ...base,
    loader: { ".css": "css" },
    external: ["*.woff2"],
    entryPoints: { ui: "src/ui/ui.css", reader: "src/pdf/reader.css" },
  }),
])
const sizes = await Promise.all(
  ["content", "float", "engine", "worker", "popup", "pdf"].map(
    async (name) => name + " " + (await stat(out + "/" + name + ".js")).size + " B",
  ),
)
console.log("Rove Translate", pkg.version, "·", sizes.join(" · "))
