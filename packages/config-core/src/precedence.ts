import type { ConfigSource, EffectiveValue, Provenance, ValidationIssue } from '@codex-config-studio/contracts';

export type SourceValue = {
  source: ConfigSource;
  value: unknown;
  issues?: ValidationIssue[];
};

function valueSummary(value: unknown): string {
  if (value === undefined) return 'unset';
  if (value === null) return 'null';
  if (Array.isArray(value)) return `${value.length} items`;
  if (typeof value === 'object') return `${Object.keys(value as object).length} fields`;
  if (typeof value === 'string') return value.length > 80 ? `${value.slice(0, 77)}…` : value;
  return String(value);
}

function flatten(value: unknown, prefix = '', output = new Map<string, unknown>()): Map<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date)) {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      flatten(child, prefix ? `${prefix}.${key}` : key, output);
    }
  } else if (prefix) {
    output.set(prefix, value);
  }
  return output;
}

export function resolveEffectiveValues(sources: readonly SourceValue[], defaults: Record<string, unknown> = {}): EffectiveValue[] {
  const ordered = [...sources].sort((left, right) => right.source.precedence - left.source.precedence);
  const flattened = ordered.map((entry) => ({ ...entry, fields: flatten(entry.value) }));
  const defaultFields = flatten(defaults);
  const paths = new Set<string>(defaultFields.keys());
  flattened.forEach((entry) => entry.fields.forEach((_value, path) => paths.add(path)));
  return [...paths].sort().map((path) => {
    const contributors = flattened.filter((entry) => entry.fields.has(path));
    const enforced = contributors.find((entry) => entry.source.enforced);
    const effective = enforced ?? contributors[0];
    const provenance: Provenance = {
      effectiveSourceId: effective?.source.id ?? null,
      contributors: [
        ...contributors.map((entry) => ({
          sourceId: entry.source.id,
          state: (entry === effective ? (entry.source.enforced ? 'enforced' : 'effective') : 'shadowed') as 'effective' | 'shadowed' | 'enforced',
          valueSummary: valueSummary(entry.fields.get(path)),
        })),
        ...(defaultFields.has(path) ? [{ sourceId: 'built-in-defaults', state: 'default' as const, valueSummary: valueSummary(defaultFields.get(path)) }] : []),
      ],
      defaultValue: defaultFields.get(path),
      reason: effective
        ? `${effective.source.label} has the highest applicable${effective.source.enforced ? ' enforced' : ''} precedence.`
        : 'No source sets this value; the built-in default applies.',
    };
    return {
      path,
      value: effective ? effective.fields.get(path) : defaultFields.get(path),
      provenance,
      validation: effective?.issues?.filter((issue) => issue.path === path) ?? [],
    };
  });
}
