import { zipSync } from "fflate"
import { writeFile, readFile, readdir, mkdir } from "node:fs/promises"
import { createHash } from "node:crypto"
const manifest = JSON.parse(await readFile("dist/manifest.json", "utf8"))
const files = {}
for (const e of (await readdir("dist", { recursive: true, withFileTypes: true })).sort((a, b) =>
  a.name.localeCompare(b.name),
)) {
  if (!e.isFile() || e.name.startsWith(".")) continue
  const name = (e.parentPath + "/" + e.name).replace(/^dist\//, "")
  if (/(^\.|\.map$|(^|\/)\.|:|\.env|node_modules|readable\.|^\/)/.test(name))
    throw new Error("Unexpected entry " + name)
  files[name] = [new Uint8Array(await readFile("dist/" + name)), { mtime: new Date(2026, 0, 1, 0, 0, 0) }]
}
await mkdir("artifacts", { recursive: true })
async function archive(name, entries) {
  const file = name + "-" + manifest.version + ".zip"
  const target = "artifacts/" + file
  const bytes = zipSync(entries, { level: 9 })
  await writeFile(target, bytes)
  const digest = createHash("sha256").update(bytes).digest("hex")
  await writeFile(target + ".sha256", digest + "  " + file + "\n")
  console.log(target, bytes.byteLength, digest)
}
await archive("rove-translate", files)
const helper = {}
for (const file of ["Start-Index.command", "scripts/index-translate.mjs", "docs/index-helper.md"]) {
  helper[file] = [
    new Uint8Array(await readFile(file)),
    {
      mtime: new Date(2026, 0, 1),
      os: 3,
      attrs: (file.endsWith(".command") ? 0o100755 : 0o100644) << 16,
    },
  ]
}
await archive("rove-index-helper", helper)
