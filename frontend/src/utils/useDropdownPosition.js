import { useCallback, useLayoutEffect, useRef, useState } from 'react'

function isTriggerClippedByAncestors(triggerEl, rect, viewportHeight, viewportWidth) {
  if (!triggerEl || !rect) return false
  if (rect.bottom <= 0 || rect.top >= viewportHeight || rect.right <= 0 || rect.left >= viewportWidth) {
    return true
  }
  let parent = triggerEl.parentElement
  while (parent && parent !== document.body && parent !== document.documentElement) {
    try {
      const style = window.getComputedStyle(parent)
      const overflowY = style.overflowY
      const overflowX = style.overflowX
      const isScrollableY = overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'hidden'
      const isScrollableX = overflowX === 'auto' || overflowX === 'scroll' || overflowX === 'hidden'
      if (isScrollableY || isScrollableX) {
        const pRect = parent.getBoundingClientRect()
        if (isScrollableY && (rect.bottom <= pRect.top + 4 || rect.top >= pRect.bottom - 4)) {
          return true
        }
        if (isScrollableX && (rect.right <= pRect.left + 4 || rect.left >= pRect.right - 4)) {
          return true
        }
      }
    } catch {
      break
    }
    parent = parent.parentElement
  }
  return false
}

function getAncestorVerticalBounds(triggerEl, viewportHeight, margin) {
  let top = margin
  let bottom = viewportHeight - margin
  if (!triggerEl) return { top, bottom }
  let parent = triggerEl.parentElement
  while (parent && parent !== document.body && parent !== document.documentElement) {
    try {
      const style = window.getComputedStyle(parent)
      const overflowY = style.overflowY
      if (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'hidden') {
        const pRect = parent.getBoundingClientRect()
        top = Math.max(top, pRect.top + 4)
        bottom = Math.min(bottom, pRect.bottom - 4)
      }
    } catch {
      break
    }
    parent = parent.parentElement
  }
  return { top, bottom }
}

/**
 * Positioning calculation for floating dropdown menus.
 * Opens directly below the trigger input when sufficient space is available;
 * flips upward when space below is tight and more space is available above.
 */
export function computeDropdownPosition({
  rect,
  viewportHeight,
  viewportWidth = 1280,
  maxMenuHeight = 240,
  minWidth = 0,
  gap = 4,
  margin = 8,
  boundaryTop = margin,
  boundaryBottom = viewportHeight - margin,
  placement = 'auto',
}) {
  const effectiveTop = Math.max(margin, boundaryTop)
  const effectiveBottom = Math.min(viewportHeight - margin, boundaryBottom)
  const spaceBelow = Math.max(0, effectiveBottom - rect.bottom - gap)
  const spaceAbove = Math.max(0, rect.top - effectiveTop - gap)

  const openUpward =
    placement !== 'bottom' &&
    spaceBelow < Math.min(maxMenuHeight, 160) &&
    spaceAbove > spaceBelow

  const width = Math.max(rect.width, minWidth)
  const clampedLeft = Math.max(
    margin,
    Math.min(rect.left, Math.max(margin, viewportWidth - width - margin)),
  )

  if (openUpward) {
    return {
      placement: 'top',
      top: undefined,
      bottom: Math.round(viewportHeight - rect.top + gap),
      left: Math.round(clampedLeft),
      width: Math.round(width),
      maxHeight: Math.round(Math.max(80, Math.min(maxMenuHeight, spaceAbove))),
    }
  }

  return {
    placement: 'bottom',
    top: Math.round(rect.bottom + gap),
    bottom: undefined,
    left: Math.round(clampedLeft),
    width: Math.round(width),
    maxHeight: Math.round(Math.max(80, Math.min(maxMenuHeight, spaceBelow))),
  }
}

export function useDropdownPosition({
  isOpen,
  triggerRef,
  menuRef,
  onClose,
  maxMenuHeight = 240,
  minWidth = 0,
  gap = 4,
  placement = 'auto',
}) {
  const [menuStyle, setMenuStyle] = useState({
    top: 0,
    left: 0,
    width: 220,
    maxHeight: maxMenuHeight,
  })

  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  const updatePosition = useCallback(() => {
    const triggerEl = triggerRef?.current
    if (!triggerEl || typeof triggerEl.getBoundingClientRect !== 'function') return false
    const rect = triggerEl.getBoundingClientRect()
    if (isTriggerClippedByAncestors(triggerEl, rect, window.innerHeight, window.innerWidth)) {
      onCloseRef.current?.()
      return false
    }
    const bounds = getAncestorVerticalBounds(triggerEl, window.innerHeight, 8)
    const menuHeight = menuRef?.current?.scrollHeight
      ? Math.min(maxMenuHeight, menuRef.current.scrollHeight)
      : Math.min(maxMenuHeight, 160)
    const next = computeDropdownPosition({
      rect,
      viewportHeight: window.innerHeight,
      viewportWidth: window.innerWidth,
      maxMenuHeight: menuHeight,
      minWidth,
      gap,
      boundaryTop: bounds.top,
      boundaryBottom: bounds.bottom,
      placement,
    })
    setMenuStyle((prev) => {
      if (
        prev.placement === next.placement &&
        prev.top === next.top &&
        prev.bottom === next.bottom &&
        prev.left === next.left &&
        prev.width === next.width &&
        prev.maxHeight === next.maxHeight
      ) {
        return prev
      }
      return next
    })
    return true
  }, [triggerRef, maxMenuHeight, minWidth, gap, placement])

  useLayoutEffect(() => {
    if (!isOpen) return undefined
    updatePosition()

    const handleScroll = (event) => {
      const menuEl = menuRef?.current
      if (menuEl && event?.target && typeof menuEl.contains === 'function') {
        try {
          if (menuEl.contains(event.target)) return
        } catch {
          // ignore non-Node targets
        }
      }
      updatePosition()
    }

    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', handleScroll, true)

    let resizeObserver = null
    if (typeof ResizeObserver !== 'undefined' && triggerRef?.current) {
      resizeObserver = new ResizeObserver(updatePosition)
      resizeObserver.observe(triggerRef.current)
    }

    return () => {
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', handleScroll, true)
      if (resizeObserver) resizeObserver.disconnect()
    }
  }, [isOpen, updatePosition, triggerRef, menuRef])

  return menuStyle
}
