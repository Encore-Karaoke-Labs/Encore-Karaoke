const SCROLL_EDGE_TOLERANCE = 1;

const attachedScrims = new WeakMap();

/**
 * Wraps a scrollable element and adds top/bottom gradient scrims that show
 * when more content exists past that edge.
 *
 * @param {HTMLElement | { elm: HTMLElement }} target - Scroll element or Html wrapper.
 * @param {Object} [options]
 * @param {(container: HTMLElement) => number} [options.getTopOffset] - Returns the top inset for the top scrim in pixels.
 * @returns {{ update: () => void, scheduleUpdate: () => void, destroy: () => void } | null}
 */
export default function attachScrollScrim(target, options = {}) {
  const elm = target?.elm ?? target;
  if (!elm || !elm.parentNode) return null;

  if (attachedScrims.has(elm)) return attachedScrims.get(elm);

  const wrap = document.createElement("div");
  wrap.className = "scroll-scrim-wrap";
  elm.parentNode.insertBefore(wrap, elm);
  wrap.appendChild(elm);

  const createScrim = (side) => {
    const scrim = document.createElement("div");
    scrim.className = `scroll-scrim scroll-scrim-${side}`;
    scrim.setAttribute("aria-hidden", "true");
    wrap.appendChild(scrim);
    return scrim;
  };

  const topScrim = createScrim("top");
  const bottomScrim = createScrim("bottom");

  let frameId = null;

  const update = () => {
    frameId = null;
    if (typeof options.getTopOffset === "function") {
      topScrim.style.top = `${Math.max(0, options.getTopOffset(elm))}px`;
    }
    const maxScroll = Math.max(0, elm.scrollHeight - elm.clientHeight);
    const canScroll = maxScroll > SCROLL_EDGE_TOLERANCE;
    const atTop = elm.scrollTop <= SCROLL_EDGE_TOLERANCE;
    const atBottom = elm.scrollTop >= maxScroll - SCROLL_EDGE_TOLERANCE;
    topScrim.classList.toggle("visible", canScroll && !atTop);
    bottomScrim.classList.toggle("visible", canScroll && !atBottom);
  };

  const scheduleUpdate = () => {
    if (frameId != null) return;
    frameId = requestAnimationFrame(update);
  };

  elm.addEventListener("scroll", scheduleUpdate, { passive: true });

  const resizeObserver = new ResizeObserver(scheduleUpdate);
  resizeObserver.observe(elm);

  const mutationObserver = new MutationObserver(scheduleUpdate);
  mutationObserver.observe(elm, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["style"],
  });

  const handle = {
    update,
    scheduleUpdate,
    destroy() {
      if (frameId != null) cancelAnimationFrame(frameId);
      elm.removeEventListener("scroll", scheduleUpdate);
      resizeObserver.disconnect();
      mutationObserver.disconnect();
      attachedScrims.delete(elm);
    },
  };

  attachedScrims.set(elm, handle);
  update();
  return handle;
}
