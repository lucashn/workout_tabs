async function readWithFallback<T>(
  nativeRead: () => Promise<T>,
  startReader: (reader: FileReader) => void,
  isValidResult: (value: unknown) => value is T,
  errorMsg: string
): Promise<T> {
  try {
    return await nativeRead();
  } catch {
    // Fallback to FileReader for mobile/Drive content providers
  }
  return new Promise<T>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (isValidResult(reader.result)) resolve(reader.result);
      else reject(new Error(errorMsg));
    };
    reader.onerror = () => reject(reader.error ?? new Error('Erro ao ler o arquivo.'));
    startReader(reader);
  });
}

export function readFileAsArrayBuffer(file: File): Promise<ArrayBuffer> {
  return readWithFallback(
    () =>
      typeof file.arrayBuffer === 'function'
        ? file.arrayBuffer()
        : Promise.reject(new Error('arrayBuffer indisponível')),
    (r) => r.readAsArrayBuffer(file),
    (v): v is ArrayBuffer => v instanceof ArrayBuffer,
    'Não foi possível ler o conteúdo do arquivo.'
  );
}

export function readFileAsText(file: File): Promise<string> {
  return readWithFallback(
    () =>
      typeof file.text === 'function'
        ? file.text()
        : Promise.reject(new Error('text indisponível')),
    (r) => r.readAsText(file),
    (v): v is string => typeof v === 'string',
    'Não foi possível ler o texto do arquivo.'
  );
}
