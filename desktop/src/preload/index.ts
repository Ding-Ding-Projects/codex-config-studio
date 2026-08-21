import { contextBridge, ipcRenderer } from 'electron';
import {
  RuntimeRequestSchema,
  RuntimeResponseSchema,
  type CodexConfigStudioPreloadApi,
  type RuntimeRequest,
  type RuntimeResponse,
} from '@codex-config-studio/contracts';

const api: CodexConfigStudioPreloadApi = Object.freeze({
  async invoke(request: RuntimeRequest): Promise<RuntimeResponse> {
    const validated = RuntimeRequestSchema.parse(request);
    const response = await ipcRenderer.invoke('studio:invoke', validated);
    return RuntimeResponseSchema.parse(response);
  },
  subscribe(channel, listener) {
    const ipcChannel = channel === 'sources' ? 'studio:sources' : 'studio:transactions';
    const handler = (_event: Electron.IpcRendererEvent, payload: unknown) => listener(payload);
    ipcRenderer.on(ipcChannel, handler);
    return () => ipcRenderer.removeListener(ipcChannel, handler);
  },
});

contextBridge.exposeInMainWorld('codexConfigStudio', api);
