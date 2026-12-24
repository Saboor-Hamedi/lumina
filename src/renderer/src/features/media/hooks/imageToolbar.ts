/**
 * =========================================================================================
 * Unified Image Action Panel (`imageToolbar.ts`)
 * =========================================================================================
 *
 * Single source of truth for the floating frosted-glass top action panel
 * (`.image-widget-toolbar`) shared across:
 * - Standalone images (`imageExtension.ts`)
 * - Grouped image carousels (`imageCarouselWidget.ts`)
 * - Side-by-side column grids (`imageGridWidget.ts`)
 * =========================================================================================
 */

export const IMAGE_TOOLBAR_ICONS = {
  alignLeft: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="17" y1="12" x2="3" y2="12"/><polyline points="8 7 3 12 8 17"/><line x1="21" y1="19" x2="21" y2="5"/></svg>`,
  alignCenter: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="21" y1="12" x2="3" y2="12"/><polyline points="8 7 3 12 8 17"/><polyline points="16 17 21 12 16 7"/></svg>`,
  alignRight: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="7" y1="12" x2="21" y2="12"/><polyline points="16 7 21 12 16 17"/><line x1="3" y1="19" x2="3" y2="5"/></svg>`,
  add: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
  layers: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="13" height="13" rx="2"/><path d="M8 21h10a3 3 0 0 0 3-3V8"/></svg>`,
  columns: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="7.5" height="16" rx="1.5"/><rect x="13.5" y="4" width="7.5" height="16" rx="1.5"/></svg>`,
  stack: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="7" rx="1.5"/><rect x="4" y="14" width="16" height="7" rx="1.5"/></svg>`,
  separate: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>`,
  edit: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>`,
  copy: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`,
  check: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`,
  remove: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
  trash: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>`
} as const

/** Creates the shared floating top action panel container (`.image-widget-toolbar`). */
export function createImageToolbar(extraClassName?: string): HTMLDivElement {
  const toolbar = document.createElement('div')
  toolbar.className = extraClassName
    ? `image-widget-toolbar ${extraClassName}`
    : 'image-widget-toolbar'
  toolbar.setAttribute('contenteditable', 'false')
  return toolbar
}

/** Creates a hairline vertical divider inside the Image Action Panel. */
export function createImageToolbarDivider(): HTMLSpanElement {
  const divider = document.createElement('span')
  divider.className = 'image-widget-toolbar-divider'
  return divider
}

export interface CreateImageToolbarButtonOptions {
  icon: string
  label: string
  onClick?: (e: MouseEvent, btn: HTMLButtonElement) => void
  active?: boolean
  danger?: boolean
}

/** Creates a consistent circular icon button inside the Image Action Panel. */
export function createImageToolbarButton({
  icon,
  label,
  onClick,
  active,
  danger
}: CreateImageToolbarButtonOptions): HTMLButtonElement {
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.className = [
    'image-widget-btn',
    active ? 'active' : '',
    danger ? 'delete' : ''
  ]
    .filter(Boolean)
    .join(' ')
  if (label) {
    btn.setAttribute('data-lumina-tooltip', label)
    btn.setAttribute('aria-label', label)
  }
  btn.innerHTML = icon
  btn.onmousedown = (e) => {
    e.preventDefault()
    e.stopPropagation()
  }
  btn.onclick = (e) => {
    e.preventDefault()
    e.stopPropagation()
    onClick?.(e, btn)
  }
  return btn
}
