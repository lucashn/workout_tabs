export type ToastVariant = 'default' | 'success' | 'error' | 'accent';

let containerEl: HTMLDivElement | null = null;

function ensureContainer(): HTMLDivElement {
  if (!containerEl || !document.body.contains(containerEl)) {
    containerEl = document.createElement('div');
    containerEl.className = 'toast-container';
    containerEl.setAttribute('role', 'status');
    containerEl.setAttribute('aria-live', 'polite');
    document.body.appendChild(containerEl);
  }
  return containerEl;
}

export function showToast(
  message: string,
  variant: ToastVariant = 'default',
  durationMs = 3600
): void {
  const container = ensureContainer();
  const toast = document.createElement('div');
  toast.className = `toast${variant !== 'default' ? ` is-${variant}` : ''}`;
  toast.textContent = message;
  container.appendChild(toast);

  window.setTimeout(() => {
    toast.remove();
  }, durationMs);
}
