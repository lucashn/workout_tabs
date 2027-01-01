import type { PickedFileEntry } from '../storage/backingTrackStore';

interface DataTransferItemWithFsHandle extends DataTransferItem {
  getAsFileSystemHandle?: () => Promise<FileSystemHandle | null>;
}

async function collectFilesFromDirectory(
  dir: FileSystemDirectoryHandle,
  out: PickedFileEntry[],
  maxDepth = 4,
  budget = { remaining: 500 }
): Promise<void> {
  if (maxDepth < 0 || budget.remaining <= 0) return;
  if (typeof dir.values !== 'function') return;

  try {
    for await (const entry of dir.values()) {
      budget.remaining -= 1;
      if (budget.remaining <= 0) break;

      if (entry.kind === 'file') {
        const fh = entry as FileSystemFileHandle;
        const file = await fh.getFile();
        out.push({ file, handle: fh });
      } else if (entry.kind === 'directory' && maxDepth > 0) {
        await collectFilesFromDirectory(entry as FileSystemDirectoryHandle, out, maxDepth - 1, budget);
      }
    }
  } catch {
    // ignore unreadable entries
  }
}

async function extractDroppedEntries(dataTransfer: DataTransfer): Promise<PickedFileEntry[]> {
  const items = Array.from(dataTransfer.items ?? []);
  const supportsHandle = items.some(
    (item) => typeof (item as DataTransferItemWithFsHandle).getAsFileSystemHandle === 'function'
  );

  if (supportsHandle) {
    // Must initiate getAsFileSystemHandle synchronously within the drop event before awaiting
    const handlePromises = items
      .filter((item) => item.kind === 'file')
      .map((item) =>
        (item as DataTransferItemWithFsHandle).getAsFileSystemHandle?.().catch(() => null) ??
        Promise.resolve(null)
      );

    const handles = await Promise.all(handlePromises);
    const results: PickedFileEntry[] = [];
    for (const handle of handles) {
      if (!handle) continue;
      if (handle.kind === 'file') {
        const fh = handle as FileSystemFileHandle;
        const file = await fh.getFile();
        results.push({ file, handle: fh });
      } else if (handle.kind === 'directory') {
        await collectFilesFromDirectory(handle as FileSystemDirectoryHandle, results);
      }
    }
    if (results.length > 0) return results;
  }

  return Array.from(dataTransfer.files ?? []).map((file) => ({ file }));
}

export function bindGlobalDragAndDrop(
  overlayEl: HTMLElement,
  onFiles: (entries: PickedFileEntry[]) => void,
  isEnabled: () => boolean = () => true
): () => void {
  let dragCounter = 0;

  const onDragEnter = (e: DragEvent) => {
    if (!isEnabled() || !e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    dragCounter += 1;
    overlayEl.classList.remove('hidden');
  };

  const onDragOver = (e: DragEvent) => {
    if (!isEnabled() || !e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
  };

  const onDragLeave = () => {
    dragCounter = Math.max(0, dragCounter - 1);
    if (dragCounter === 0) {
      overlayEl.classList.add('hidden');
    }
  };

  const onDrop = (e: DragEvent) => {
    dragCounter = 0;
    overlayEl.classList.add('hidden');
    if (!isEnabled() || !e.dataTransfer) return;
    e.preventDefault();
    void extractDroppedEntries(e.dataTransfer).then((entries) => {
      if (entries.length > 0 && isEnabled()) onFiles(entries);
    });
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

export function setupFileHandlingLaunchQueue(onFiles: (entries: PickedFileEntry[]) => void): void {
  const win = window as unknown as {
    launchQueue?: {
      setConsumer: (
        consumer: (params: { files?: FileSystemFileHandle[] }) => void
      ) => void;
    };
  };
  if (!win.launchQueue) return;

  win.launchQueue.setConsumer((launchParams) => {
    const handles = launchParams.files;
    if (!handles || handles.length === 0) return;
    void Promise.all(
      handles.map(async (handle) => ({
        file: await handle.getFile(),
        handle,
      }))
    ).then((entries) => {
      if (entries.length > 0) onFiles(entries);
    });
  });
}
