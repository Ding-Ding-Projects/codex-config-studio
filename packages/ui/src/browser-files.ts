export type BrowserFileHandle = {
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(data: Blob | BufferSource | string): Promise<void>; close(): Promise<void>; abort?(): Promise<void> }>;
  queryPermission?(options: { mode: 'readwrite' }): Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?(options: { mode: 'readwrite' }): Promise<'granted' | 'denied' | 'prompt'>;
};

type PickerWindow = Window & {
  showOpenFilePicker?: (options: { multiple: false; types: Array<{ description: string; accept: Record<string, string[]> }> }) => Promise<BrowserFileHandle[]>;
};

export async function chooseTomlFile(): Promise<{ handle: BrowserFileHandle; text: string } | null> {
  if (window.codexConfigStudio) {
    const response = await window.codexConfigStudio.invoke({ method: 'source.choose' });
    if (!response.ok) throw new Error(response.error?.message ?? 'The desktop file picker failed.');
    if (response.value === null || response.value === undefined) return null;
    const selected = response.value as { sourceId: string; name: string; text: string; hash: string };
    let currentText = selected.text;
    let baselineHash = selected.hash;
    const handle: BrowserFileHandle = {
      name: selected.name,
      async getFile() { return new File([currentText], selected.name, { type: 'application/toml' }); },
      async createWritable() {
        let pending = currentText;
        return {
          async write(data) {
            pending = typeof data === 'string' ? data : await new Blob([data]).text();
          },
          async close() {
            const result = await window.codexConfigStudio!.invoke({ method: 'source.write', sourceId: selected.sourceId, baselineHash, text: pending });
            if (!result.ok) throw new Error(result.error?.message ?? 'The desktop write failed.');
            const written = result.value as { hash: string; text: string };
            currentText = written.text;
            baselineHash = written.hash;
          },
        };
      },
      async queryPermission() { return 'granted'; },
      async requestPermission() { return 'granted'; },
    };
    return { handle, text: selected.text };
  }
  const picker = (window as PickerWindow).showOpenFilePicker;
  if (!picker) return null;
  try {
    const [handle] = await picker({
      multiple: false,
      types: [{ description: 'TOML configuration', accept: { 'application/toml': ['.toml'] } }],
    });
    if (!handle) return null;
    const file = await handle.getFile();
    return { handle, text: await file.text() };
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return null;
    throw error;
  }
}

export async function writeTomlFile(handle: BrowserFileHandle, text: string): Promise<void> {
  let permission = await handle.queryPermission?.({ mode: 'readwrite' });
  if (permission !== 'granted') permission = await handle.requestPermission?.({ mode: 'readwrite' });
  if (permission !== undefined && permission !== 'granted') throw new Error('Write permission was not granted.');
  const writable = await handle.createWritable();
  try {
    await writable.write(text);
    await writable.close();
  } catch (error) {
    await writable.abort?.().catch(() => undefined);
    throw error;
  }
  const verified = await (await handle.getFile()).text();
  if (verified !== text) throw new Error('The independent post-write read did not match the validated draft.');
}

export function downloadToml(fileName: string, text: string): void {
  const blob = new Blob([text], { type: 'application/toml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName.endsWith('.toml') ? fileName : `${fileName}.toml`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
