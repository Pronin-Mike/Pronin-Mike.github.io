const properties = ['position', 'top', 'left', 'right', 'width', 'overflow'] as const;
const owners = new Set<symbol>();
let snapshot: {
  x: number;
  y: number;
  styles: Array<{ property: string; value: string; priority: string }>;
} | null = null;

/** All overlays share one original page snapshot, regardless of mount/cleanup order. */
export function acquirePageScrollLock(): () => void {
  if (!owners.size) {
    const style = document.body.style;
    snapshot = {
      x: window.scrollX,
      y: window.scrollY,
      styles: properties.map(property => ({ property, value: style.getPropertyValue(property), priority: style.getPropertyPriority(property) }))
    };
    Object.assign(style, {
      position: 'fixed', top: `-${snapshot.y}px`, left: '0', right: '0', width: '100%', overflow: 'hidden'
    });
  }
  const owner = Symbol('page-scroll-lock');
  owners.add(owner);
  return () => {
    // React cleanup, including StrictMode, must never release another overlay's lock.
    if (!owners.delete(owner) || owners.size) return;
    const original = snapshot;
    snapshot = null;
    if (!original) return;
    for (const { property, value, priority } of original.styles) {
      if (value) document.body.style.setProperty(property, value, priority);
      else document.body.style.removeProperty(property);
    }
    if (window.scrollX !== original.x || window.scrollY !== original.y) {
      window.scrollTo({ left: original.x, top: original.y, behavior: 'auto' });
    }
  };
}
