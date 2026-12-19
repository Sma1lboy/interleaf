import { PDFDocument } from "pdf-lib"
import type { Page } from "@playwright/test"
export async function scannedPDF(testPage: Page) {
  const image = await testPage.evaluate(() => {
    const canvas = document.createElement("canvas")
    canvas.width = 960
    canvas.height = 1160
    const g = canvas.getContext("2d")!
    g.fillStyle = "#fffdf8"
    g.fillRect(0, 0, 960, 1160)
    g.fillStyle = "#ac5132"
    g.fillRect(80, 115, 800, 3)
    g.font = "bold 48px Georgia"
    g.fillStyle = "#252421"
    g.fillText("The morning train", 80, 204)
    g.font = "28px system-ui"
    g.fillText("We left the station just before sunrise.", 80, 308)
    g.fillText("The fields were still covered in mist.", 80, 370)
    g.fillText("We watched the hills turn gold.", 80, 432)
    return canvas.toDataURL("image/png")
  })
  const pdf = await PDFDocument.create()
  const embedded = await pdf.embedPng(image)
  const page = pdf.addPage([480, 580])
  page.drawImage(embedded, { x: 0, y: 0, width: 480, height: 580 })
  return Buffer.from(await pdf.save())
}
