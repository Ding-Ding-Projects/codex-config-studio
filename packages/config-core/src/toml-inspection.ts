import { parse, TomlDate, type TomlTable } from 'smol-toml';
import type { ConfigNode, ValidationIssue } from '@codex-config-studio/contracts';
import { resolveFieldDescriptor } from './field-registry';
import { validateConfig } from './schema-validator';

export const MAX_CONFIG_BYTES = 5 * 1024 * 1024;
export const MAX_CONFIG_DEPTH = 64;
export const MAX_CONFIG_NODES = 100_000;
export const MAX_CONFIG_LINE_BYTES = 256 * 1024;

export type InspectionDocument = {
  value: TomlTable | null;
  root: ConfigNode;
  issues: ValidationIssue[];
  lineEnding: 'lf' | 'crlf' | 'mixed' | 'none';
  byteLength: number;
  writable: false;
};

function lineEndingOf(text: string): InspectionDocument['lineEnding'] {
  const crlf = text.includes('\r\n');
  const lf = text.replaceAll('\r\n', '').includes('\n');
  if (crlf && lf) return 'mixed';
  if (crlf) return 'crlf';
  if (lf) return 'lf';
  return 'none';
}

function kindFor(value: unknown, path: string): ConfigNode['kind'] {
  const descriptor = resolveFieldDescriptor(path);
  if (descriptor?.control === 'path') return 'path';
  if (descriptor?.control === 'url') return 'url';
  if (descriptor?.control === 'duration') return 'duration';
  if (descriptor?.control === 'enum') return 'enum';
  if (typeof value === 'boolean') return 'boolean';
  if (typeof value === 'bigint') return 'integer';
  if (typeof value === 'number') return Number.isInteger(value) ? 'integer' : 'float';
  if (typeof value === 'string') return 'string';
  if (value instanceof TomlDate || value instanceof Date) return 'date-time';
  if (Array.isArray(value)) return value.some((item) => item && typeof item === 'object' && !Array.isArray(item)) ? 'array-of-tables' : 'array';
  if (value && typeof value === 'object') return 'table';
  return 'unknown';
}

function buildNode(sourceId: string, key: string, path: string, value: unknown, depth: number, counter: { value: number }, order: number): ConfigNode {
  if (depth > MAX_CONFIG_DEPTH) throw new Error(`Configuration nesting exceeds ${MAX_CONFIG_DEPTH} levels.`);
  counter.value += 1;
  if (counter.value > MAX_CONFIG_NODES) throw new Error(`Configuration exceeds ${MAX_CONFIG_NODES} nodes.`);
  const descriptor = resolveFieldDescriptor(path);
  let children: ConfigNode[] | undefined;
  if (Array.isArray(value)) {
    children = value.map((item, index) => buildNode(sourceId, String(index), `${path}[${index}]`, item, depth + 1, counter, index));
  } else if (value && typeof value === 'object' && !(value instanceof Date) && !(value instanceof TomlDate)) {
    children = Object.entries(value as Record<string, unknown>)
      .map(([childKey, childValue], index) => buildNode(sourceId, childKey, path ? `${path}.${childKey}` : childKey, childValue, depth + 1, counter, index));
  }
  return {
    id: `${sourceId}:${path || '$'}`,
    path,
    key,
    kind: kindFor(value, path),
    value: children ? undefined : value,
    children,
    sourceId,
    sensitivity: descriptor?.sensitivity ?? 'public',
    validation: [],
    schemaPath: descriptor?.path,
    unknown: !descriptor && Boolean(path),
    order,
  };
}

function syntaxIssue(message: string): ValidationIssue {
  return {
    id: 'toml-syntax',
    path: '',
    severity: 'blocking',
    code: 'toml.syntax',
    message,
    recoveryAction: 'Use the guided repair controls; the source review remains read-only.',
  };
}

export function parseTomlForInspection(sourceId: string, text: string): InspectionDocument {
  const byteLength = new TextEncoder().encode(text).byteLength;
  const emptyRoot = (): ConfigNode => ({
    id: `${sourceId}:$`, path: '', key: '$', kind: 'table', sourceId, sensitivity: 'public',
    validation: [], unknown: false, order: 0, children: [],
  });
  if (byteLength > MAX_CONFIG_BYTES) {
    const issue = syntaxIssue(`Configuration is ${byteLength} bytes; the limit is ${MAX_CONFIG_BYTES} bytes.`);
    return { value: null, root: { ...emptyRoot(), validation: [issue] }, issues: [issue], lineEnding: lineEndingOf(text), byteLength, writable: false };
  }
  if (text.includes('\0')) {
    const issue = syntaxIssue('Configuration contains a NUL character.');
    return { value: null, root: { ...emptyRoot(), validation: [issue] }, issues: [issue], lineEnding: lineEndingOf(text), byteLength, writable: false };
  }
  const tooLongLine = text.split(/\r\n|\n|\r/u).findIndex((line) => new TextEncoder().encode(line).byteLength > MAX_CONFIG_LINE_BYTES);
  if (tooLongLine >= 0) {
    const issue = syntaxIssue(`Line ${tooLongLine + 1} exceeds ${MAX_CONFIG_LINE_BYTES} bytes.`);
    return { value: null, root: { ...emptyRoot(), validation: [issue] }, issues: [issue], lineEnding: lineEndingOf(text), byteLength, writable: false };
  }
  try {
    const value = parse(text);
    const counter = { value: 0 };
    const root = buildNode(sourceId, '$', '', value, 0, counter, 0);
    const issues = validateConfig(value);
    root.validation = issues.filter((issue) => !issue.path);
    return { value, root, issues, lineEnding: lineEndingOf(text), byteLength, writable: false };
  } catch (error) {
    const issue = syntaxIssue(error instanceof Error ? error.message : 'The TOML parser rejected the document.');
    return { value: null, root: { ...emptyRoot(), validation: [issue] }, issues: [issue], lineEnding: lineEndingOf(text), byteLength, writable: false };
  }
}
