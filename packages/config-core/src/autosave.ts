import type { AutosaveTransaction, ConfigCommand, RuntimeAdapter } from '@codex-config-studio/contracts';

type TransactionListener = (transaction: AutosaveTransaction) => void;

export class AutosaveCoordinator {
  readonly #adapter: RuntimeAdapter;
  readonly #listeners = new Set<TransactionListener>();
  readonly #pending = new Map<string, { baselineHash: string; commands: ConfigCommand[]; timer: ReturnType<typeof setTimeout> | null }>();
  readonly #queues = new Map<string, Promise<void>>();

  constructor(adapter: RuntimeAdapter) {
    this.#adapter = adapter;
  }

  subscribe(listener: TransactionListener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  stage(sourceId: string, baselineHash: string, command: ConfigCommand, mode: 'text' | 'immediate' = 'text'): void {
    const existing = this.#pending.get(sourceId);
    if (existing?.timer) clearTimeout(existing.timer);
    const commands = this.#coalesce([...(existing?.commands ?? []), command]);
    const pending = { baselineHash, commands, timer: null as ReturnType<typeof setTimeout> | null };
    this.#pending.set(sourceId, pending);
    if (mode === 'immediate') void this.flush(sourceId);
    else pending.timer = setTimeout(() => void this.flush(sourceId), 500);
  }

  async flush(sourceId: string): Promise<void> {
    const pending = this.#pending.get(sourceId);
    if (!pending || pending.commands.length === 0) return;
    if (pending.timer) clearTimeout(pending.timer);
    this.#pending.delete(sourceId);
    const previous = this.#queues.get(sourceId) ?? Promise.resolve();
    const next = previous.then(async () => {
      const transaction = await this.#adapter.applyCommands(sourceId, pending.baselineHash, pending.commands);
      this.#listeners.forEach((listener) => listener(transaction));
    }).finally(() => {
      if (this.#queues.get(sourceId) === next) this.#queues.delete(sourceId);
    });
    this.#queues.set(sourceId, next);
    await next;
  }

  #coalesce(commands: ConfigCommand[]): ConfigCommand[] {
    const output: ConfigCommand[] = [];
    for (const command of commands) {
      const previous = output.at(-1);
      if (command.type === 'change' && previous?.type === 'change' && previous.path === command.path && previous.sourceId === command.sourceId) {
        output[output.length - 1] = command;
      } else {
        output.push(command);
      }
    }
    return output;
  }
}
