export const cueList = [
  [0.35, 4.55, "The morning train crosses the river at sunrise."],
  [5.2, 9.65, "A thin line of mist still hangs above the water."],
  [10.7, 14.35, "All the windows are open."],
  [15.2, 19.8, "From here, the old road looks like a silver thread."],
  [20.6, 25.7, "In a moment, the mountains will be behind us."],
]
const { sin, cos, PI } = Math
const fix = (n) => Math.round(n * 10) / 10
function rng(seed) {
  let s = seed
  return () => (s = (Math.imul(1664525, s) + 1013904223) >>> 0) / 4294967296
}
function repeat(n, draw) {
  return Array.from({ length: n }, (_, i) => draw(i)).join("")
}
function ridge(n, y, color, extra = "") {
  const random = rng(124 + n)
  let points = ""
  for (let x = -40; x <= 1320; x += 8) {
    const u = x * 0.004
    const dy = sin(u * 3.6 + n * 4) * 16 + sin(u * 5.4 - n) * 9 + sin(u * 12.5 - n) * 4 + random() * 6
    points += `L${x} ${fix(y + dy + sin(u + n * 3) * 32)} `
  }
  return `<path d="M-40 740 ${points} L1320 740Z" fill="${color}" ${extra}/>`
}
function pine(x, y, h, color, lean = 0) {
  const rnd = rng(127 + Math.floor(x * 152))
  const branch = (side) =>
    repeat(10, (i) => {
      const r = 0.03 + i * 0.0105 + rnd() * 0.023
      const k = i * 0.078
      return `L${fix(side * r * 100)} ${fix((k + 0.175) * 100)} L${fix(side * r * 41)} ${fix((k + 0.151) * 100)} `
    })
  return `<g transform="translate(${fix(x)} ${fix(y - h)}) scale(${h / 100}) rotate(${lean} 0 100)" fill="${color}">
 <path d="M-1.7 100 L0 9 1.7 100Z M0 0 ${branch(-1)}L0 88Z M0 0 ${branch(1)}L0 88Z"/></g>`
}
function forest(x, y, d, max, n, c) {
  const r = rng(Math.round(x + y + d))
  return repeat(n, () => pine(x + r() * d, y + r() * 12, (0.32 + r() * 0.68) * max, c, r() * 6 - 3))
}
function bridge() {
  const span = 146
  const piers = repeat(
    8,
    (i) => `<g transform="translate(${70 + i * span} 0)">
 <path d="M-4 404H150V549L135 550V496Q135 441 73 435Q11 441 11 496V550L-5 550Z" fill="#49524e"/>
 <path d="M-4 400H150V547L139 548V493C139 454 113 430 73 428C33 430 7 455 7 493V548H-4Z" fill="#746958"/>
 <path d="M1 544V494C1 453 34 424 73 424C112 424 145 453 145 494V544" fill="none" stroke="#b49a73" stroke-width="4"/>
 <path d="M-4 548V481H6V548Z" fill="#bf9a70"/>
 <path d="M-11 550L-7 511H7L13 550Z" fill="#766c5c"/>
 <path d="M-11 550L-7 511H-3L-6 550Z" fill="#c1a982"/>
 <path d="M-13 551H14" stroke="#40504b" stroke-width="4"/>
 <path d="M-10 480H9M-10 510H9M-10 416H9" stroke="#3e4a44" stroke-width="3"/>
 <path d="M9 422H46M125 424H104M31 434H13M106 432H132M4 495H-4M-1 532H8" stroke="#b19a78" stroke-width="1.2"/>
 </g>`,
  )
  return `${piers}<path d="M0 397H1280V408H0Z" fill="#514c42"/>
 <path d="M0 402H1280" stroke="#c2a37e" stroke-width="3"/>
 <path d="M0 396H1280" stroke="#343f3f" stroke-width="3"/>`
}
function train() {
  const cars = repeat(4, (i) => {
    const cab = i === 3
    return `<g transform="translate(${i * 134} 0)">
   <rect y="-5" x="-5" width="140" height="5" fill="#2a393a"/>
   <path d="M0 -3 V-29 Q0 -34 6 -34 H119 ${cab ? "Q131 -34 143 -13 Q149 -3 139 -3Z" : "Q130 -34 130 -29V-3Z"}" fill="#b3492f"/>
   <path d="M0 -26 H${cab ? 133 : 130} L${cab ? 141 : 130} -13H0Z" fill="#fae7bd"/>
   <path d="M0 -7H${cab ? 144 : 130}" stroke="#e48b54" stroke-width="2"/>
   <path d="M5 -34 H120" stroke="#743629" stroke-width="3"/>
   <rect x="26" y="-38" width="61" height="3" rx="1.2" fill="#5d4b3c"/>
   ${repeat(8, (j) => `<rect x="${9 + j * 13}" y="-24" width="10" height="9" rx="1.35" fill="${(i + j) % 5 === 0 ? "#6f6651" : "#334347"}"/>`)}
   <rect x="115" y="-26" width="8" height="22" rx="1.5" fill="#943522"/><rect x="116" y="-24" width="6" height="9" fill="#3a4641"/>
   ${cab ? '<path d="M127 -25 L134 -24 140 -15H127Z" fill="#273b40"/>' : ""}
   <path d="M10 0H28M102 0H120" stroke="#263537" stroke-width="5"/>
   </g>`
  })
  return `<g>${cars}<path d="M296 -38l11 -12 -18 -6h28" fill="none" stroke="#3a4543" stroke-width="2"/></g>`
}
const random = rng(319)
const glints = Array.from({ length: 100 }, (_, i) => [
  random() * 1280,
  466 + random() * 244,
  6 + random() * 89,
  i * 0.95,
])
const staticSky = `
<rect width="1280" height="720" fill="#eec397"/>
<path d="M0 162H1280V345H0Z" fill="#f6ce99"/>
<circle cx="881" cy="206" r="95" fill="#ffebbb"/>
<path d="M0 135H540M682 157h114M644 163H906M1073 186H1280M10 203H285" stroke="#fbe1ac" stroke-width="3"/>
<path d="M103 182Q178 174 264 175H383Q361 167 306 169Q285 159 265 166Q210 130 176 165Q147 158 103 182Z" fill="#f8dba8"/>
<path d="M907 228L1280 218V210C1198 211 1193 179 1141 204C1108 188 1083 217 1047 211Z" fill="#fce1ad"/>
${ridge(1, 275, "#cd9572")}
${ridge(2, 301, "#b68665")}
${ridge(3, 339, "#8d8070")}
${ridge(4, 379, "#6e7667")}
<path d="M0 389C235 407 470 388 663 409C841 424 986 378 1280 389V545H0Z" fill="#b5a385"/>
${forest(0, 455, 1300, 54, 180, "#767966")}
<path d="M0 431C334 457 490 452 755 451C906 451 1100 435 1280 460V720H0Z" fill="#6f9391"/>
<path d="M0 456Q546 471 1280 464L1280 537Q661 515 0 522Z" fill="#b3b49b"/>
<path d="M835 451L939 452 1090 698 691 698Z" fill="#e1c38d" opacity=".73"/>
<path d="M0 504H1280M13 540H797M923 514H1194" stroke="#d8c698" stroke-width="2"/>
<g opacity=".34" transform="translate(0 1104) scale(1 -1)">${bridge()}</g>
${bridge()}`
const banks = `<path d="M0 349Q167 442 302 514L462 554 0 575ZM1280 380L1092 480 1015 494 921 525 1280 539Z" fill="#465f54"/>
${forest(0, 435, 170, 190, 34, "#43584c")}
${forest(1082, 463, 208, 163, 41, "#465d50")}
${forest(992, 494, 241, 86, 36, "#465d50")}
${forest(2, 496, 287, 121, 61, "#354e49")}
<path d="M0 447Q149 527 295 516L486 562 0 570ZM1280 464Q1132 504 1005 507L913 535 1280 539Z" fill="#354e49"/>
<path d="M0 567L489 561 429 571 31 593ZM1280 534L907 535 1007 546H1280Z" fill="#557973"/>
<path d="M0 566Q280 557 434 559M926 535L1241 533" stroke="#c0b387" stroke-width="3"/>
<path d="M0 720L0 589Q251 590 389 663L735 720ZM1280 590L1065 626Q863 688 735 720H1280Z" fill="#243e3c"/>
${forest(-10, 635, 230, 273, 20, "#233f3b")}
${forest(1025, 680, 270, 275, 24, "#243e3c")}
${forest(35, 671, 348, 129, 31, "#243e3c")}
${forest(955, 690, 231, 136, 25, "#243e3c")}
${pine(80, 710, 545, "#203635", 3)}${pine(1200, 735, 518, "#203635", -4)}
<path d="M0 603Q182 629 297 690L528 720H0ZM1280 622L927 720H1280Z" fill="#203635"/>`
const cars = train()
export function view(time = 0) {
  const blink = repeat(glints.length, (i) => {
    const [x, y, w, phase] = glints[i]
    const light = sin(phase + time * 2.4 + y * 0.035)
    return `<path d="M${fix(x + 8 * sin(phase + time))} ${fix(y)} h${fix(w * (1.1 + light * 0.17))}" opacity="${fix(0.45 + light * 0.35)}" stroke="${x > 710 && x < 1030 ? "#ffebbb" : i % 3 ? "#d9d3af" : "#4f7c7d"}" stroke-width="${(i % 3) + 1}"/>`
  })
  const flock = repeat(7, (i) => {
    const wing = sin(time * 4.1 + i * 0.7) * 5
    const x = 418 + i * 23 + time * 13
    const y = 160 + Math.abs(i - 3) * 9 + sin(time * 0.4 + i) * 3
    return `<path d="M${fix(x - 8)} ${fix(y - wing)}q5 -1 8 ${fix(wing + 1)} q4 ${fix(-wing - 2)} 8 ${fix(-wing - 1)}" fill="none" stroke="#655c4c" stroke-width="1.7" stroke-linecap="round"/>`
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720">
 ${staticSky}
 ${blink}${flock}
 <g transform="translate(${fix(32 + time * 43)} 393)">${cars}</g>
 <path d="M0 338H1280M0 324Q160 338 320 324Q480 338 640 324Q800 338 960 324Q1120 338 1280 324" stroke="#4b5146" stroke-width="1.1" fill="none"/>
 ${repeat(5, (i) => `<path d="M${183 + i * 267} 398v-78m-8 3h30m-22 2l20 12" stroke="#414d47" stroke-width="3" fill="none"/>`)}
 ${banks}</svg>`
}
