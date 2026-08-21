import type { ConfigCommand } from '@codex-config-studio/contracts';

const PATH_PART = /([^.[\]]+)|\[(\d+)\]/gu;

function partsOf(path: string): Array<string | number> {
  const parts: Array<string | number> = [];
  for (const match of path.matchAll(PATH_PART)) parts.push(match[2] === undefined ? match[1] : Number(match[2]));
  return parts;
}

function parentAt(root: unknown, path: string): { parent: Record<string, unknown> | unknown[]; key: string | number } {
  const parts = partsOf(path);
  const key = parts.pop();
  if (key === undefined) throw new Error('A root-level replacement must use a concrete field path.');
  let current: unknown = root;
  for (const part of parts) {
    if (!current || typeof current !== 'object') throw new Error(`The parent of ${path} does not exist.`);
    current = (current as Record<string | number, unknown>)[part];
  }
  if (!current || typeof current !== 'object') throw new Error(`The parent of ${path} does not exist.`);
  return { parent: current as Record<string, unknown> | unknown[], key };
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

export function applyDraftCommand<T>(value: T, command: ConfigCommand): T {
  const draft = clone(value);
  const { parent, key } = parentAt(draft, command.path);
  if (command.type === 'add' || command.type === 'change' || command.type === 'import') {
    (parent as Record<string | number, unknown>)[key] = clone(command.value);
  } else if (command.type === 'remove' || command.type === 'reset') {
    if (Array.isArray(parent) && typeof key === 'number') parent.splice(key, 1);
    else delete (parent as Record<string | number, unknown>)[key];
  } else if (command.type === 'rename') {
    if (Array.isArray(parent)) throw new Error('Array entries cannot be renamed.');
    const existing = parent[key as string];
    delete parent[key as string];
    parent[command.nextKey] = existing;
  } else if (command.type === 'duplicate') {
    if (Array.isArray(parent)) parent.splice(Number(key) + 1, 0, clone(parent[Number(key)]));
    else parent[command.nextKey ?? `${String(key)}_copy`] = clone(parent[key as string]);
  } else if (command.type === 'edit-comment') {
    throw new Error('Comment editing requires the lossless TOML engine.');
  } else if (command.type === 'move' || command.type === 'migrate' || command.type === 'resolve-conflict') {
    throw new Error(`${command.type} requires the transaction coordinator.`);
  }
  return draft;
}

export function applyDraftCommands<T>(value: T, commands: readonly ConfigCommand[]): T {
  return commands.reduce((draft, command) => applyDraftCommand(draft, command), value);
}
