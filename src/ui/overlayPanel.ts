export class OverlayController {
  readonly backdropEl: HTMLElement;
  readonly panelEl: HTMLElement;
  private isOpen = false;

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && this.isOpen) {
      e.preventDefault();
      this.close();
    }
  };

  private readonly handleBackdropClick = (e: MouseEvent): void => {
    const target = e.target;
    if (target === this.backdropEl) {
      this.close();
      return;
    }
    if (target instanceof Element && target.closest('[data-action="close"]')) {
      this.close();
    }
  };

  private readonly handleAnimationEnd = (): void => {
    this.panelEl.classList.remove('is-opening');
  };

  constructor(backdropEl: HTMLElement, panelEl: HTMLElement) {
    this.backdropEl = backdropEl;
    this.panelEl = panelEl;

    this.backdropEl.addEventListener('click', this.handleBackdropClick);
    this.panelEl.addEventListener('animationend', this.handleAnimationEnd);
  }

  open(): void {
    this.isOpen = true;
    this.backdropEl.classList.remove('hidden');
    this.panelEl.classList.remove('is-opening');
    void this.panelEl.offsetWidth;
    this.panelEl.classList.add('is-opening');
    window.addEventListener('keydown', this.handleKeyDown);
  }

  close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.panelEl.classList.remove('is-opening');
    this.backdropEl.classList.add('hidden');
    window.removeEventListener('keydown', this.handleKeyDown);
  }

  getIsOpen(): boolean {
    return this.isOpen;
  }

  destroy(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    this.backdropEl.removeEventListener('click', this.handleBackdropClick);
    this.panelEl.removeEventListener('animationend', this.handleAnimationEnd);
  }
}
