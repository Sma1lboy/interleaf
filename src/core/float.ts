import type { Locale, Theme } from "./model"

export type FloatIntent =
  | { op: "init" | "page" | "captions" | "panel" | "hide" | "hide-all" | "show" }
  | { op: "move"; position: number }

export interface FloatConfig {
  hidden: boolean
  enabled: boolean
  position: number
  theme: Theme
  locale: Locale
  ready: boolean
}

export type FloatActivity = { page?: boolean; captions?: boolean; audio?: boolean }
export const defaultPosition = 0.56
