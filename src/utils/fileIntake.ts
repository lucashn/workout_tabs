export function bindGlobalDragAndDrop(
  overlayEl: HTMLElement,
  onFile: (file: File) => void
): () => void {
  let dragCounter = 0;

  const onDragEnter = (e: DragEvent) => {
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    dragCounter += 1;
    overlayEl.classList.remove('hidden');
  };

  const onDragOver = (e: DragEvent) => {
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
  };

  const onDragLeave = () => {
    dragCounter = Math.max(0, dragCounter - 1);
    if (dragCounter === 0) {
      overlayEl.classList.add('hidden');
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    dragCounter = 0;
    overlayEl.classList.add('hidden');
    const file = e.dataTransfer?.files?.[0];
    if (file) onFile(file);
  };

  window.addEventListener('dragenter', onDragEnter);
  window.addEventListener('dragover', onDragOver);
  window.addEventListener('dragleave', onDragLeave);
  window.addEventListener('drop', onDrop);

  return () => {
    window.removeEventListener('dragenter', onDragEnter);
    window.removeEventListener('dragover', onDragOver);
    window.removeEventListener('dragleave', onDragLeave);
    window.removeEventListener('drop', onDrop);
  };
}

export function setupFileHandlingLaunchQueue(onFile: (file: File) => void): void {
  const win = window as unknown as {
    launchQueue?: {
      setConsumer: (
        consumer: (params: { files?: Array<{ getFile: () => Promise<File> }> }) => void
      ) => void;
    };
  };
  if (!win.launchQueue) return;

  win.launchQueue.setConsumer((launchParams) => {
    const firstHandle = launchParams.files?.[0];
    if (!firstHandle) return;
    void firstHandle.getFile().then(onFile);
  });
}
