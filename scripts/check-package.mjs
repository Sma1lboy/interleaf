import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFile, mkdir, readdir, writeFile } from "node:fs/promises"
import { resolve, relative, sep } from "node:path"
import { unzipSync } from "fflate"
const load = async (p) => JSON.parse(await readFile(p, "utf8"))
const pkg = await load("package.json")
const zip = "artifacts/rove-translate-" + pkg.version + ".zip"
const data = await readFile(zip)
const sha256 = createHash("sha256").update(data).digest("hex")
assert.equal((await readFile(zip + ".sha256", "utf8")).split(" ")[0], sha256)
const files = unzipSync(data)
const adapter = "artifacts/rove-index-helper-" + pkg.version + ".zip"
const archive = await readFile(adapter)
assert.equal(
  (await readFile(adapter + ".sha256", "utf8")).split(" ")[0],
  createHash("sha256").update(archive).digest("hex"),
)
const helper = unzipSync(archive)
assert.deepEqual(Object.keys(helper).sort(), [
  "Start-Index.command",
  "docs/index-helper.md",
  "scripts/index-translate.mjs",
])
for (const [name, bytes] of Object.entries(helper)) assert.deepEqual(Buffer.from(bytes), await readFile(name))
const local = (await readdir("dist", { recursive: true, withFileTypes: true }))
  .filter((d) => d.isFile() && !d.name.startsWith("."))
  .map((d) => relative("dist", resolve(d.parentPath, d.name)).split(sep).join("/"))
assert.deepEqual(Object.keys(files).sort(), local.sort())
const manifest = JSON.parse(Buffer.from(files["manifest.json"]).toString("utf8"))
assert.equal(manifest.version, pkg.version)
assert.equal(manifest.manifest_version, 3)
const dock = manifest.content_scripts.find((c) => c.js.includes("float.js"))
assert.ok(dock && !dock.all_frames && dock.run_at === "document_idle")
assert.deepEqual(manifest.host_permissions, ["http://127.0.0.1/*", "http://localhost/*"])
assert.ok(!Buffer.from(files["content.js"]).toString("utf8").includes("translate.googleapis.com"))
assert.ok(!Buffer.from(files["float.js"]).toString("utf8").includes("translate.googleapis.com"))
for (const name of [
  manifest.action.default_popup,
  manifest.options_page,
  manifest.background.service_worker,
  ...Object.values(manifest.icons),
  ...Object.values(manifest.action.default_icon),
  ...manifest.content_scripts.flatMap((c) => c.js),
  ...manifest.web_accessible_resources.flatMap((c) => c.resources),
]) {
  assert.ok(files[name]?.length, "Missing " + name)
}
assert.ok(!manifest.externally_connectable)
assert.ok(
  !manifest.permissions.some((p) =>
    ["webRequest", "declarativeNetRequest", "cookies", "debugger", "history", "microphone"].includes(p),
  ),
)
const install = ".local/gates/zip-" + sha256.slice(0, 12)
await mkdir(install, { recursive: true })
for (const [path, bytes] of Object.entries(files)) {
  assert.ok(!path.includes("..") && !path.startsWith("/") && !path.includes("\\\\"))
  assert.deepEqual(Buffer.from(bytes), await readFile("dist/" + path), path + " differs")
  if (/^[^/]+\.(html|js|css|json)$/.test(path)) {
    const text = Buffer.from(bytes).toString("utf8")
    assert.doesNotMatch(
      text,
      /\/Users\/jacksonc|test-credential-123|\.local\/|sourceMappingURL=|127\.0\.0\.1:3425|gpt-6-luna/i,
    )
    if (path.endsWith(".html")) {
      assert.doesNotMatch(text, /(?:src|href)=["']https?:/i)
      for (const match of text.matchAll(/(?:src|href)=["']([^"']+)["']/g))
        assert.ok(files[match[1]], "Missing " + match[1])
    }
  }
  if (/^_locales\/[^/]+\/messages\.json$/.test(path)) {
    const messages = JSON.parse(Buffer.from(bytes).toString("utf8"))
    assert.ok(messages.extName?.message?.length > 0 && messages.extName.message.length <= 75)
    assert.ok(messages.extDescription?.message?.length > 0 && messages.extDescription.message.length <= 132)
  }
  if (path.endsWith(".png")) {
    const size = Number(path.split("/").at(-1).split(".")[0])
    assert.equal(Buffer.from(bytes).readUInt32BE(16), size)
    assert.equal(Buffer.from(bytes).readUInt32BE(20), size)
  }
  const dest = resolve(install, path)
  await mkdir(resolve(dest, ".."), { recursive: true })
  await writeFile(dest, bytes)
}
console.log(
  JSON.stringify(
    {
      version: pkg.version,
      sha256,
      size: data.length,
      files: local.length,
      startup: files["content.js"].length,
      floating: files["float.js"].length,
      extracted: install,
    },
    null,
    2,
  ),
)
