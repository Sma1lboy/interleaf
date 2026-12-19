import { readFileSync, writeFileSync, existsSync } from "node:fs"
import { createHash } from "node:crypto"
const take = (p) => JSON.parse(readFileSync(p, "utf8"))
const local = (name) => take(".local/metrics/" + name + ".json")
const median = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)]
const range = (a) => [Math.min(...a), Math.max(...a)]
function bench(which) {
  const samples = Array.from({ length: 5 }, (_, i) => local("chrome159-" + which + "-" + (i + 1)))
  const rows = samples.map((trial) => ({
    firstMS: trial.firstMs,
    restoreMS: trial.restoreMs,
    initialTexts: trial.initial.texts,
    submittedTexts: trial.final.texts,
    requests: trial.final.api,
    layoutsAtEndOfScroll: trial.end.metrics.LayoutCount,
    frameP95MS: trial.translatedScroll.p95,
    framesOver50MS: trial.translatedScroll.over50,
    jsHeapAtEndOfScrollBytes: trial.end.metrics.JSHeapUsedSize,
    longTasks: trial.final.tasks.count,
  }))
  const medians = Object.fromEntries(Object.keys(rows[0]).map((k) => [k, median(rows.map((row) => row[k]))]))
  return {
    chrome: samples[0].browser,
    paragraphs: samples[0].paragraphs,
    bootBytes: samples[0].bundle,
    samples: rows,
    medians,
  }
}
function duration(name) {
  const path = ".local/metrics/" + name + ".jsonl"
  if (!existsSync(path)) return null
  const rows = readFileSync(path, "utf8")
    .trim()
    .split("\n")
    .map((s) => JSON.parse(s))
  const end = rows.at(-1)
  if (!end.passed && !end.restored) return null
  const samples = rows.filter((row) => row.round)
  const players = !!end.restored
  const common = {
    from: rows[0].at || rows[0].date,
    to: end.at || end.date,
    browser: rows[0].browser || rows[0].version,
    durationMS: end.durationMS || end.elapsedMS,
    errors: end.errors,
  }
  if (name === "audio-playback-release") {
    return {
      ...common,
      sourceBundle: rows[0].bundle,
      segments: end.passed,
      captured: end.captured,
      translated: end.translations,
      clipPeakBytes: end.peakBytes,
      stopped: end.stopped,
      observedMedianMS: end.medianMS,
      observedP95MS: end.p95MS,
    }
  }
  if (name === "idle-input-release") {
    return {
      ...common,
      sourceBundle: rows[0].bundle,
      cycles: end.passed,
      inputs: end.inputs,
      idlePerRoundSeconds: rows[0].seconds,
      extraRequestsWhileIdle: samples.reduce((a, s) => a + s.idleRequests, 0),
      medianInputWithLocalFixtureMS: median(samples.map((s) => s.latencyMS)),
    }
  }
  if (name.startsWith("pdf-study-")) {
    const pages = rows.filter((row) => row.page)
    return {
      ...common,
      sourceBundle: rows[0].bundle,
      pages: end.passed,
      dwellMS: rows[0].dwellMS,
      maxBitmaps: end.maxBitmaps,
      maxPixels: end.maxPixels,
      avgReadyMS: end.avgReadyMS,
      jsHeapKB: range(pages.map((r) => r.jsKB)),
      bufferKB: pages[0].bufferKB ? range(pages.map((r) => r.bufferKB)) : undefined,
      eventListeners: range(pages.map((r) => r.listeners)),
    }
  }
  if (players)
    return {
      ...common,
      playbackRate: rows[0].speed,
      clipSeconds: rows[0].duration,
      iterations: rows[0].loops,
      pairs: end.ok,
      submittedTexts: samples.at(-1).items,
      requests: samples.at(-1).api,
      nodes: range(samples.map((r) => r.nodes)),
      eventListeners: range(samples.map((r) => r.events)),
      restored: end.restored,
    }
  return {
    ...common,
    sourceBundle:
      name === "endurance-release"
        ? "zip-d360405bf961"
        : name === "endurance-handoff"
          ? "zip-3c309cbca7d3"
          : "development",
    cycles: end.passed,
    idleMS: rows[0].idle,
    extraRequestsWhileIdle: samples.reduce((a, s) => a + s.extra, 0),
    maxBitmaps: Math.max(...samples.map((s) => s.bitmaps)),
    jsHeapKB: [end.minKB, end.maxKB],
    nodes: range(samples.map((r) => r.mem.nodes)),
    eventListeners: range(samples.map((r) => r.mem.events)),
  }
}
function pdfMemory(tag) {
  const rows = readFileSync(".local/metrics/pdf-study-" + tag + "-memory.jsonl", "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line))
  const all = rows.filter((r) => r.bitmaps === 6)
  if (rows.at(-1).passed !== 180 || all.length !== 17) throw Error("Incomplete memory benchmark")
  return {
    pages: 180,
    stableSamples: all.length,
    medianBufferKiB: median(all.map((r) => r.backingKB)),
    medianEventListeners: median(all.map((r) => r.listeners)),
    meanReadyMS: rows.at(-1).avgReadyMS,
  }
}
const zip = "artifacts/rove-translate-" + take("package.json").version + ".zip"
const packed = readFileSync(zip)
const reuse = local("reuse-initial")
const speech = local("live-speech-release")
const video = take(".local/real-media.json")
const normal = take(".local/live/results.json")
const metrics = {
  package: { bytes: packed.length, sha256: createHash("sha256").update(packed).digest("hex") },
  screenScales: local("scales").map((r) => ({
    dpr: r.scale,
    popupWidth: r.popupSize[1],
    popupDocumentWidth: r.popupSize[3],
    heightRounding: Math.abs(r.popupSize[2] - r.popupSize[4]),
    pageYDifference: r.dims.y,
    pageHeightDifference: r.dims.height,
    clippedBlocks: r.dims.clip,
  })),
  slowProvider: take(".local/slow-api.log"),
  syntheticScroll: { before: bench("first"), after: bench("tuned") },
  pdfMemory: { before: pdfMemory("sample"), after: pdfMemory("improved") },
  repeatedToggles: {
    browser: reuse.browser,
    count: reuse.rounds,
    after10: reuse.samples[1],
    last: reuse.samples.at(-1),
    errors: reuse.errors.length,
  },
  realEndpoints: {
    sample: {
      browser: normal.version,
      date: normal.date,
      configuredModel: normal.model,
      pageMS: normal.page.time,
      pageBlocks: normal.page.text.length,
      inputMS: normal.input.time,
      pdfMS: normal.pdf.time,
      pdfBlocks: normal.pdf.blocks.length,
      nativeMS: normal.native.time,
    },
    noCC: {
      browser: speech.version,
      clipSeconds: 26.008,
      timeFromPlayMS: speech.pairs.filter((c) => c.target).map((c) => c.time),
      firstTranscriptMS: speech.pairs[0].time,
      cleanStop: speech.stopped,
    },
    youTube: {
      browser: video.browser,
      duration: video.player.duration,
      tracks: video.player.tracks,
      firstTranscriptMS: video.original,
      pairTimesMS: video.captions.map((c) => c.at),
      cleanStop: video.stopped,
    },
  },
  endurance: Object.fromEntries(
    [
      "endurance-first",
      "endurance-medium",
      "playback-continuous",
      "endurance-release",
      "idle-input-release",
      "pdf-study-sustained",
      "pdf-study-release",
      "audio-playback-release",
      "endurance-handoff",
    ]
      .map((n) => [n, duration(n)])
      .filter(([, r]) => r),
  ),
}
writeFileSync("docs/evidence/measurements.json", JSON.stringify(metrics, null, 2) + "\n")
console.log("Metrics included", Object.keys(metrics.endurance))
