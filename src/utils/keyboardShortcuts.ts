export interface ShortcutHandlers {
  isActive: () => boolean;
  onPlayPause: () => void;
  onRewind: () => void;
  onPrevBar: () => void;
  onNextBar: () => void;
  onSpeedUp: () => void;
  onSpeedDown: () => void;
  onToggleLoop: () => void;
  onToggleMetronome: () => void;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  return (
    tag === 'input' ||
    tag === 'textarea' ||
    tag === 'select' ||
    target.isContentEditable
  );
}

export function attachKeyboardShortcuts(handlers: ShortcutHandlers): () => void {
  const onKeyDown = (event: KeyboardEvent) => {
    if (!handlers.isActive()) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (isEditableElement(event.target)) return;

    switch (event.code) {
      case 'Space':
        event.preventDefault();
        handlers.onPlayPause();
        break;
      case 'Home':
        event.preventDefault();
        handlers.onRewind();
        break;
      case 'ArrowLeft':
        event.preventDefault();
        handlers.onPrevBar();
        break;
      case 'ArrowRight':
        event.preventDefault();
        handlers.onNextBar();
        break;
      case 'ArrowUp':
      case 'Equal':
      case 'NumpadAdd':
        event.preventDefault();
        handlers.onSpeedUp();
        break;
      case 'ArrowDown':
      case 'Minus':
      case 'NumpadSubtract':
        event.preventDefault();
        handlers.onSpeedDown();
        break;
      case 'KeyL':
        event.preventDefault();
        handlers.onToggleLoop();
        break;
      case 'KeyM':
        event.preventDefault();
        handlers.onToggleMetronome();
        break;
      default:
        break;
    }
  };

  window.addEventListener('keydown', onKeyDown);
  return () => window.removeEventListener('keydown', onKeyDown);
}
