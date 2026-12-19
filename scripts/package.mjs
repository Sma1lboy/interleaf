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
const target = "artifacts/rove-translate-" + manifest.version + ".zip"
const bytes = zipSync(files, { level: 9 })
await mkdir("artifacts", { recursive: true })
await writeFile(target, bytes)
const digest = createHash("sha256").update(bytes).digest("hex")
await writeFile(target + ".sha256", digest + "  " + target.substring(10) + "\n")
console.log(target, bytes.byteLength, digest)
