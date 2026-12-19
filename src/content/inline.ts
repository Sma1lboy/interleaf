// Restore the site's exact inline style unless the site edited it while we were reading.
export function temporarily(el: HTMLElement, prop: "display" | "opacity", value: string) {
  const initial = el.getAttribute("style")
  const before = el.style.getPropertyValue(prop)
  const priority = el.style.getPropertyPriority(prop)
  el.style.setProperty(prop, value, "important")
  const applied = el.getAttribute("style")
  return () => {
    if (el.getAttribute("style") === applied) {
      if (initial === null) el.removeAttribute("style")
      else el.setAttribute("style", initial)
    } else if (
      el.style.getPropertyValue(prop) === value &&
      el.style.getPropertyPriority(prop) === "important"
    ) {
      el.style.setProperty(prop, before, priority)
      if (initial === null && el.getAttribute("style") === "") el.removeAttribute("style")
    }
  }
}
