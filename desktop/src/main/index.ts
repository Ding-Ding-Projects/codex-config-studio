import { app, BrowserWindow, dialog, ipcMain, session, shell, type IpcMainInvokeEvent } from 'electron';
import electronSquirrelStartup from 'electron-squirrel-startup';
import { createHash, randomUUID } from 'node:crypto';
import { constants as fsConstants } from 'node:fs';
import { access, lstat, open, readFile, realpath, rename, unlink } from 'node:fs/promises';
import { dirname, join, parse as parsePath, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseToml } from 'smol-toml';
import { RuntimeRequestSchema, type RuntimeRequest, type RuntimeResponse } from '@codex-config-studio/contracts';

const MAX_CONFIG_BYTES = 5 * 1024 * 1024;
const PRODUCT_NAME = 'Codex Config Studio';
const ALLOWED_EXTERNAL = [
  /^https:\/\/learn\.chatgpt\.com\/docs\//u,
  /^https:\/\/github\.com\/Ding-Ding-Projects\/codex-config-studio(?:\/|$)/u,
];
const __dirname = dirname(fileURLToPath(import.meta.url));

type SourceCapability = { path: string; canonicalPath: string; name: string; hash: string };
const sources = new Map<string, SourceCapability>();
let mainWindow: BrowserWindow | null = null;

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function response(value: unknown): RuntimeResponse {
  return { ok: true, value };
}

function failure(error: unknown): RuntimeResponse {
  const message = error instanceof Error ? error.message : 'The desktop operation failed.';
  return { ok: false, error: { code: 'DESKTOP_OPERATION_FAILED', message: message.slice(0, 4_096) } };
}

async function assertRegularPath(path: string): Promise<string> {
  const resolved = resolve(path);
  const root = parsePath(resolved).root;
  let current = root;
  for (const segment of resolved.slice(root.length).split(/[\\/]+/u).filter(Boolean)) {
    current = join(current, segment);
    const info = await lstat(current);
    if (info.isSymbolicLink()) throw new Error('Symbolic links and junction-like paths are not accepted.');
  }
  const info = await lstat(resolved);
  if (!info.isFile()) throw new Error('The selected source is not a regular file.');
  const canonical = await realpath(resolved);
  return canonical;
}

async function readValidated(path: string): Promise<{ text: string; hash: string; canonicalPath: string }> {
  const canonicalPath = await assertRegularPath(path);
  const bytes = await readFile(canonicalPath);
  if (bytes.byteLength > MAX_CONFIG_BYTES) throw new Error(`The selected file exceeds ${MAX_CONFIG_BYTES} bytes.`);
  if (bytes.includes(0)) throw new Error('The selected file contains a NUL byte.');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  parseToml(text);
  return { text, hash: sha256(text), canonicalPath };
}

async function replaceWithRetry(temporary: string, destination: string): Promise<void> {
  const delays = [8, 16, 32, 64, 128];
  for (let attempt = 0; ; attempt += 1) {
    try {
      await rename(temporary, destination);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (!['EPERM', 'EACCES', 'EBUSY'].includes(code ?? '') || attempt >= delays.length) throw error;
      await new Promise((resolveDelay) => setTimeout(resolveDelay, delays[attempt]));
    }
  }
}

async function atomicWrite(capability: SourceCapability, baselineHash: string, text: string): Promise<{ hash: string; text: string }> {
  if (Buffer.byteLength(text, 'utf8') > MAX_CONFIG_BYTES) throw new Error('The draft exceeds the configuration byte limit.');
  parseToml(text);
  const current = await readValidated(capability.canonicalPath);
  if (current.hash !== baselineHash || current.hash !== capability.hash) throw new Error('The file changed outside Codex Config Studio. Reopen it before saving.');
  const temporary = `${capability.canonicalPath}.${process.pid}.${randomUUID()}.writing`;
  const handle = await open(temporary, 'wx', 0o600);
  try {
    await handle.writeFile(text, 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
  try {
    await replaceWithRetry(temporary, capability.canonicalPath);
    const verified = await readValidated(capability.canonicalPath);
    if (verified.text !== text || verified.hash !== sha256(text)) throw new Error('The independent post-write verification did not match the validated draft.');
    capability.hash = verified.hash;
    return { hash: verified.hash, text: verified.text };
  } catch (error) {
    await unlink(temporary).catch(() => undefined);
    throw error;
  }
}

function assertAuthorized(event: IpcMainInvokeEvent): void {
  if (!mainWindow || event.sender.id !== mainWindow.webContents.id || event.senderFrame !== mainWindow.webContents.mainFrame) {
    throw new Error('Unauthorized renderer request.');
  }
  const url = event.senderFrame.url;
  if (!url.startsWith('file://')) throw new Error('Unexpected renderer origin.');
}

async function handleRequest(event: IpcMainInvokeEvent, payload: unknown): Promise<RuntimeResponse> {
  try {
    assertAuthorized(event);
    const request: RuntimeRequest = RuntimeRequestSchema.parse(payload);
    if (request.method === 'source.choose') {
      const picked = await dialog.showOpenDialog(mainWindow!, { properties: ['openFile'], filters: [{ name: 'TOML configuration', extensions: ['toml'] }] });
      if (picked.canceled || picked.filePaths.length === 0) return response(null);
      const selected = await readValidated(picked.filePaths[0]);
      const sourceId = randomUUID();
      const capability = { path: picked.filePaths[0], canonicalPath: selected.canonicalPath, name: picked.filePaths[0].split(/[\\/]/u).at(-1) ?? 'config.toml', hash: selected.hash };
      sources.set(sourceId, capability);
      return response({ sourceId, name: capability.name, text: selected.text, hash: selected.hash });
    }
    if (request.method === 'source.write') {
      const capability = sources.get(request.sourceId);
      if (!capability) throw new Error('The source capability is missing or expired.');
      return response(await atomicWrite(capability, request.baselineHash, request.text));
    }
    if (request.method === 'window.minimize') { mainWindow?.minimize(); return response(null); }
    if (request.method === 'window.toggle-maximize') { mainWindow?.isMaximized() ? mainWindow.unmaximize() : mainWindow?.maximize(); return response(null); }
    if (request.method === 'window.close') { mainWindow?.close(); return response(null); }
    if (request.method === 'documentation.open') {
      if (!ALLOWED_EXTERNAL.some((pattern) => pattern.test(request.url))) throw new Error('That external documentation origin is not allowed.');
      await shell.openExternal(request.url);
      return response(null);
    }
    throw new Error(`Desktop method is not implemented yet: ${request.method}`);
  } catch (error) {
    return failure(error);
  }
}

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 360,
    minHeight: 640,
    show: false,
    frame: false,
    titleBarStyle: 'hidden',
    title: PRODUCT_NAME,
    backgroundColor: '#fff8ff',
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });
  window.removeMenu();
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (ALLOWED_EXTERNAL.some((pattern) => pattern.test(url))) void shell.openExternal(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event, url) => { if (url !== window.webContents.getURL()) event.preventDefault(); });
  window.once('ready-to-show', () => window.show());
  void window.loadFile(join(__dirname, '../renderer/index.html'));
  window.on('closed', () => { if (mainWindow === window) mainWindow = null; });
  return window;
}

if (electronSquirrelStartup) {
  app.quit();
} else {
  app.setName(PRODUCT_NAME);
  const locked = app.requestSingleInstanceLock();
  if (!locked) app.quit();
  else {
    app.on('second-instance', () => { if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.show(); mainWindow.focus(); } });
    app.whenReady().then(() => {
      session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
      session.defaultSession.webRequest.onHeadersReceived((details, callback) => callback({ responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': ["default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"] } }));
      ipcMain.handle('studio:invoke', handleRequest);
      mainWindow = createWindow();
      app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) mainWindow = createWindow(); });
    });
    app.on('window-all-closed', () => app.quit());
    app.on('before-quit', () => { ipcMain.removeHandler('studio:invoke'); sources.clear(); });
  }
}
