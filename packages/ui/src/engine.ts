import init, {
  apply_commands as applyCommands,
  parse_document as parseDocument,
} from '@codex-config-studio/config-engine-wasm';
import wasmUrl from '@codex-config-studio/config-engine-wasm/wasm?url';

export type ParsedDocument = {
  semantic: Record<string, unknown>;
  line_ending: 'lf' | 'crlf' | 'mixed' | 'none';
  source_byte_length: number;
  untouched_round_trip: boolean;
};

export type EngineCommand = {
  type: 'add' | 'change' | 'remove' | 'reset' | 'rename' | 'duplicate' | 'edit-comment';
  path: string;
  value?: unknown;
  valueType?: string;
  nextKey?: string;
  comment?: string;
};

let ready: Promise<void> | undefined;

export async function prepareEngine(): Promise<void> {
  ready ??= init(wasmUrl).then(() => undefined);
  await ready;
}

export async function parseTomlDocument(source: string): Promise<ParsedDocument> {
  await prepareEngine();
  return parseDocument(source) as ParsedDocument;
}

export async function mutateTomlDocument(source: string, commands: readonly EngineCommand[]): Promise<string> {
  await prepareEngine();
  return applyCommands(source, commands);
}
