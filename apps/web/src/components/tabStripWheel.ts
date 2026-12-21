export function attachTabStripWheel(viewport: HTMLElement, onScroll?: () => void) {
  const handleWheel = (event: WheelEvent) => {
    if (event.ctrlKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
    let delta = event.deltaY;
    if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) delta *= 16;
    if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) delta *= viewport.clientWidth;

    const previousScrollLeft = viewport.scrollLeft;
    viewport.scrollLeft += delta;
    if (viewport.scrollLeft === previousScrollLeft) return;
    event.preventDefault();
    onScroll?.();
  };
  viewport.addEventListener("wheel", handleWheel, { passive: false });
  return () => viewport.removeEventListener("wheel", handleWheel);
}
