export function downloadTextFile(
  content: string,
  filename: string,
  mimeType: string,
): boolean {
  if (typeof document === 'undefined') {
    return false;
  }
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return true;
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (error: unknown) {
    return false;
  }
  return false;
}

const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024;

export function pickTextFile(
  accept: string,
): Promise<{ name: string; content: string } | null> {
  if (typeof document === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    let settled = false;
    const finishResolve = (value: { name: string; content: string } | null) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const finishReject = (error: Error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    input.addEventListener('cancel', () => finishResolve(null));
    input.onchange = (event: Event) => {
      const target = event.target as HTMLInputElement | null;
      const file = target?.files?.[0];
      if (!file) {
        finishResolve(null);
        return;
      }
      if (file.size > MAX_IMPORT_FILE_BYTES) {
        finishReject(new Error('Backup file exceeds the 5 MB size limit.'));
        return;
      }
      const reader = new FileReader();
      reader.onload = (loadEvent: ProgressEvent<FileReader>) => {
        const result = loadEvent.target?.result;
        if (typeof result === 'string') {
          finishResolve({ name: file.name, content: result });
        } else {
          finishResolve(null);
        }
      };
      reader.onerror = () => finishResolve(null);
      reader.readAsText(file);
    };
    input.click();
  });
}
