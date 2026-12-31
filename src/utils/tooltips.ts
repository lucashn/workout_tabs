const SELECTOR = 'button[title], button[data-tooltip], select[title], select[data-tooltip]';
const SHOW_DELAY_MS = 150;
const GAP_PX = 8;
const VIEWPORT_MARGIN = 8;

export function setElementTooltip(el: HTMLElement, text: string): void {
  el.setAttribute('title', text);
  if (el.hasAttribute('data-tooltip')) {
    el.setAttribute('data-tooltip', text);
  }
}

export function initGlobalTooltips(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  const supportsHover = window.matchMedia?.('(hover: hover) and (pointer: fine)').matches ?? true;
  if (!supportsHover) {
    return () => {};
  }

  const tooltipEl = document.createElement('div');
  tooltipEl.className = 'app-tooltip';
  tooltipEl.setAttribute('role', 'tooltip');
  document.body.appendChild(tooltipEl);

  let activeTarget: HTMLElement | null = null;
  let showTimer: number | null = null;

  const clearTimer = () => {
    if (showTimer !== null) {
      window.clearTimeout(showTimer);
      showTimer = null;
    }
  };

  const hide = () => {
    clearTimer();
    tooltipEl.classList.remove('is-visible');
    activeTarget = null;
  };

  const findTarget = (node: EventTarget | null): HTMLElement | null => {
    if (!(node instanceof Element)) return null;
    return node.closest<HTMLElement>(SELECTOR);
  };

  const extractTooltipText = (target: HTMLElement): string => {
    const title = target.getAttribute('title');
    if (title !== null && title.trim() !== '') {
      target.setAttribute('data-tooltip', title);
      target.removeAttribute('title');
      return title;
    }
    return target.getAttribute('data-tooltip')?.trim() ?? '';
  };

  const position = (target: HTMLElement) => {
    const rect = target.getBoundingClientRect();
    const tipRect = tooltipEl.getBoundingClientRect();

    let left = rect.left + rect.width / 2 - tipRect.width / 2;
    left = Math.max(VIEWPORT_MARGIN, Math.min(window.innerWidth - tipRect.width - VIEWPORT_MARGIN, left));

    let top = rect.top - tipRect.height - GAP_PX;
    if (top < VIEWPORT_MARGIN) {
      top = Math.min(window.innerHeight - tipRect.height - VIEWPORT_MARGIN, rect.bottom + GAP_PX);
    }

    tooltipEl.style.left = `${Math.round(left)}px`;
    tooltipEl.style.top = `${Math.round(top)}px`;
  };

  const show = (target: HTMLElement) => {
    if (!document.body.contains(target)) {
      hide();
      return;
    }
    const text = extractTooltipText(target);
    if (!text) {
      hide();
      return;
    }
    activeTarget = target;
    tooltipEl.textContent = text;
    // Measure before fading in
    tooltipEl.style.left = '-9999px';
    tooltipEl.style.top = '-9999px';
    position(target);
    tooltipEl.classList.add('is-visible');
  };

  const scheduleShow = (target: HTMLElement) => {
    if (activeTarget === target) return;
    hide();
    // Move title -> data-tooltip immediately so native browser tooltip does not race/duplicate
    extractTooltipText(target);
    activeTarget = target;
    showTimer = window.setTimeout(() => {
      showTimer = null;
      if (activeTarget === target) {
        show(target);
      }
    }, SHOW_DELAY_MS);
  };

  const onMouseOver = (e: MouseEvent) => {
    const target = findTarget(e.target);
    if (!target) return;
    scheduleShow(target);
  };

  const onMouseOut = (e: MouseEvent) => {
    if (!activeTarget) return;
    const related = e.relatedTarget;
    if (related instanceof Node && activeTarget.contains(related)) return;
    const target = findTarget(e.target);
    if (target === activeTarget) {
      hide();
    }
  };

  const onFocusIn = (e: FocusEvent) => {
    const target = findTarget(e.target);
    if (!target) return;
    scheduleShow(target);
  };

  const onFocusOut = () => {
    hide();
  };

  const onPointerDown = () => {
    hide();
  };

  const onScroll = () => {
    if (activeTarget) hide();
  };

  document.addEventListener('mouseover', onMouseOver);
  document.addEventListener('mouseout', onMouseOut);
  document.addEventListener('focusin', onFocusIn);
  document.addEventListener('focusout', onFocusOut);
  document.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('scroll', onScroll, true);

  return () => {
    hide();
    document.removeEventListener('mouseover', onMouseOver);
    document.removeEventListener('mouseout', onMouseOut);
    document.removeEventListener('focusin', onFocusIn);
    document.removeEventListener('focusout', onFocusOut);
    document.removeEventListener('pointerdown', onPointerDown, true);
    document.removeEventListener('scroll', onScroll, true);
    tooltipEl.remove();
  };
}
