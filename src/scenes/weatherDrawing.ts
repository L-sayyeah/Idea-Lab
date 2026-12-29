// Reserve room for the strongest preset before applying intensity. Capping
// the final count instead made medium, heavy and storm identical on large
// screens, especially when two layers shared the drawing budget.
export function particleCount(kind: string, rate: number, amount: number, area: number, layers: number) {
  const budget = Math.floor(502 / Math.sqrt(Math.max(1, layers)))
  if (kind !== "rain" && kind !== "snow") return Math.min(budget, Math.round(rate * area * amount))
  const max = Math.min(budget, rate * area * 2.2)
  const fraction = Math.min(1, amount / 2.4)
  return Math.round(max * (.8 * fraction + .2 * Math.sqrt(fraction)))
}

// Integrate the change in the layer clock. Re-scaling elapsed time would
// teleport every visible drop when the user changes intensity.
export function fallRate(kind: string, amount: number) {
  if (kind === "rain") return .60 + .40 * Math.sqrt(amount)
  if (kind === "snow") return .82 + .18 * Math.sqrt(amount)
  return 1
}
