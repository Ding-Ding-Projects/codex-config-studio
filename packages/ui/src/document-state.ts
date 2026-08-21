import { resolveFieldDescriptor, type FieldDescriptor } from '@codex-config-studio/config-core';

export type PathPart = string | number;

export type FlatValue = {
  pointer: string;
  parts: PathPart[];
  schemaPath: string;
  label: string;
  value: unknown;
  descriptor?: FieldDescriptor;
  depth: number;
};

const SECRET_NAME = /(?:^|[._-])(api[_-]?key|bearer|credential|password|private[_-]?key|secret|token)(?:$|[._-])/iu;

export function pointerFor(parts: readonly PathPart[]): string {
  return `/${parts.map((part) => String(part).replaceAll('~', '~0').replaceAll('/', '~1')).join('/')}`;
}

export function schemaPathFor(parts: readonly PathPart[]): string {
  return parts.map((part) => typeof part === 'number' ? '[]' : part).join('.').replaceAll('.[]', '[]');
}

export function isSecretPath(parts: readonly PathPart[]): boolean {
  const schemaPath = schemaPathFor(parts);
  const descriptor = resolveFieldDescriptor(schemaPath);
  return descriptor?.sensitivity === 'secret-shaped' || parts.some((part) => typeof part === 'string' && SECRET_NAME.test(part));
}

export function displayValue(value: unknown, secret = false): string {
  if (secret) return 'Existing sensitive value is hidden';
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'string') return value;
  if (value === null) return 'null';
  if (Array.isArray(value)) return `${value.length} items`;
  if (value && typeof value === 'object') return `${Object.keys(value as object).length} fields`;
  return String(value);
}

export function flatValues(value: unknown, parts: PathPart[] = [], depth = 0, output: FlatValue[] = []): FlatValue[] {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      flatValues(child, [...parts, key], depth + 1, output);
    }
    return output;
  }
  const schemaPath = schemaPathFor(parts);
  const descriptor = resolveFieldDescriptor(schemaPath);
  output.push({
    pointer: pointerFor(parts),
    parts,
    schemaPath,
    label: descriptor?.title ?? String(parts.at(-1) ?? 'configuration').replaceAll('_', ' '),
    value,
    descriptor,
    depth,
  });
  return output;
}

export function defaultFor(field: FieldDescriptor): unknown {
  if (field.defaultValue !== null && field.defaultValue !== undefined) return field.defaultValue;
  if (field.enumValues.length) return field.enumValues[0];
  if (field.control === 'switch') return false;
  if (field.control === 'number' || field.control === 'slider-number' || field.control === 'duration') return field.minimum ?? 0;
  if (field.control === 'list' || field.control === 'table-array') return [];
  if (field.control === 'table' || field.control === 'map') return {};
  return '';
}

export function safeJson(value: unknown): string {
  return JSON.stringify(value, (_key, item) => typeof item === 'bigint' ? item.toString() : item, 2);
}
