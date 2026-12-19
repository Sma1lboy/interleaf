import { test } from "node:test"
import assert from "node:assert/strict"
import { layout, translateBlock } from "../../src/pdf/layout"
import { lineBoxes } from "../../src/pdf/raster-layout"
import { parseScan, scanRequest } from "../../src/pdf/scans"
import { localService } from "../../src/core/model"
import type { TextContent, TextItem } from "pdfjs-dist/types/src/display/api"
const item = (
  str: string,
  x: number,
  baseline: number,
  width: number,
  height = 11,
  font = "plain",
): TextItem => ({
  str,
  dir: "ltr",
  transform: [height, 0, 0, height, x, 800 - baseline],
  width,
  height,
  fontName: font,
  hasEOL: true,
})
const content = (items: TextItem[]): TextContent => ({
  items,
  styles: { plain: { ascent: 0.78, descent: -0.22, fontFamily: "serif", vertical: false } },
  lang: "en",
})
test("reconstruct multi-column reading regions, join hyphenated words and avoid numeric translation", () => {
  const doc = content([
    item("1. Introduction", 25, 60, 132, 19),
    item("Early in the morn-", 25, 90, 190),
    item("On the second page", 280, 90, 190),
    item("ing, we left.", 25, 103, 155),
    item("we found a photograph.", 280, 103, 175),
    item("42", 235, 720, 14),
  ])
  const blocks = layout(doc, [1, 0, 0, -1, 0, 800], 500, 800)
  assert.deepEqual(
    blocks.map((b) => b.text),
    ["1. Introduction", "Early in the morning, we left.", "On the second page we found a photograph.", "42"],
  )
  assert.equal(translateBlock(blocks[3]), false)
  assert.ok(blocks[1].maxWidth + blocks[1].x < blocks[2].x)
  assert.ok(blocks[0].y + blocks[0].maxHeight <= blocks[1].y)
})
test("superscripts stay on their own baseline and overlapping labels are not pasted on top of one another", () => {
  const doc = content([
    item("The value x", 10, 60, 60),
    item("2", 70, 57, 4, 7),
    item("was recorded.", 77, 60, 66),
  ])
  const blocks = layout(doc, [1, 0, 0, -1, 0, 800], 500, 800)
  assert.equal(blocks.length, 1)
  assert.equal(blocks[0].text, "The value x2 was recorded.")
})
test("scan data is rejected without an image-capable protocol, and every returned row has two texts", () => {
  const encoded = "data:image/jpeg;base64,cGFnZQ=="
  assert.throws(() => scanRequest({ ...localService, protocol: "list" }, "English", encoded), /params/)
  assert.throws(() => scanRequest(localService, "English", "data:application/pdf;base64,foo"), /params/)
  const request = scanRequest(localService, "French", encoded)
  assert.equal(JSON.parse(request.body).messages[0].content[1].image_url.url, encoded)
  assert.deepEqual(parseScan('[["cat","猫"]]'), [{ source: "cat", translation: "猫" }])
  assert.throws(() => parseScan("[null]"), /malformed/)
  assert.throws(() => parseScan("[]"), /nothing/)
})
test("a clean scan aligns to printed rows; ambiguous art or missing lines uses the reading pane", () => {
  const width = 300,
    height = 400
  const data = new Uint8ClampedArray(width * height * 4).fill(255)
  for (const y0 of [42, 120, 200]) {
    for (let y = y0; y < y0 + 14; y++)
      for (let x = 36; x < 170; x++)
        if (x % 8 < 3) {
          const k = 4 * (y * width + x)
          data[k] = data[k + 1] = data[k + 2] = 40
        }
  }
  const boxes = lineBoxes({ width, height, data }, 3)
  assert.equal(boxes?.length, 3)
  assert.equal(boxes?.[0].y, 42 / 400)
  assert.equal(lineBoxes({ width, height, data }, 2), null)
  data.fill(0)
  assert.equal(lineBoxes({ width, height, data }, 3), null)
})
