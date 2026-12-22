/** Canvas cannot use CSS variables, so resolve the theme tokens here. */
export function themeColor(token: string, alpha = 1): string {
  const rgb = getComputedStyle(document.documentElement).getPropertyValue(`--${token}`).trim().split(/\s+/).join(', ')
  return `rgba(${rgb}, ${alpha})`
}

export function chartTheme() {
  const label = { color: themeColor('muted'), labelBackgroundColor: themeColor('muted') }
  return {
    layout: { background: { color: themeColor('page') }, textColor: themeColor('muted') },
    grid: { vertLines: { visible: false }, horzLines: { color: themeColor('line', 0.6) } },
    crosshair: { vertLine: label, horzLine: label },
  }
}
