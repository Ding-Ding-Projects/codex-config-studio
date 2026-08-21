import { describe, expect, it } from 'vitest';
import type { ConfigCommand, ConfigSource } from '@codex-config-studio/contracts';
import {
  CONFIG_FIELDS,
  CONFIG_FIELDS_REGISTRY,
  applyDraftCommands,
  parseTomlForInspection,
  resolveEffectiveValues,
  resolveFieldDescriptor,
  validateConfig,
} from './index';

describe('generated configuration registry', () => {
  it('pins the complete current schema projection', () => {
    expect(CONFIG_FIELDS).toHaveLength(1_301);
    expect(CONFIG_FIELDS_REGISTRY.length).toBeGreaterThan(CONFIG_FIELDS.length);
    expect(resolveFieldDescriptor('features.multi_agent', 'config')).toMatchObject({
      path: 'features.multi_agent',
      control: 'switch',
      source: 'config',
    });
    expect(resolveFieldDescriptor('features.multi_agent', 'requirements')).toMatchObject({
      path: 'features.multi_agent',
      control: 'switch',
      source: 'requirements',
    });
  });
});

describe('TOML inspection and schema validation', () => {
  it('parses known and unknown values without hiding either', () => {
    const document = parseTomlForInspection('fixture', 'model = "gpt-test"\nfuture_key = true\n');
    expect(document.value).toMatchObject({ model: 'gpt-test', future_key: true });
    expect(document.root.children?.map((node) => [node.path, node.unknown])).toContainEqual(['future_key', true]);
  });

  it('reports an unknown root property as a schema issue', () => {
    expect(validateConfig({ future_key: true }).some((issue) => issue.code === 'schema.additionalProperties')).toBe(true);
  });
});

describe('draft commands and precedence', () => {
  it('applies typed commands to nested values', () => {
    const command: ConfigCommand = {
      id: 'change-1',
      sourceId: 'user',
      path: 'features.multi_agent',
      createdAt: '2026-08-21T20:00:00.000Z',
      type: 'change',
      value: false,
      valueType: 'boolean',
    };
    expect(applyDraftCommands({ features: { multi_agent: true } }, [command])).toEqual({ features: { multi_agent: false } });
  });

  it('keeps every contributor in effective-value provenance', () => {
    const source = (id: string, precedence: number): ConfigSource => ({
      id, kind: id === 'project' ? 'project' : 'user', label: id, writable: true,
      precedence, trusted: true, selected: false, exists: true, enforced: false, external: false,
    });
    const resolved = resolveEffectiveValues([
      { source: source('user', 10), value: { model: 'user-model' } },
      { source: source('project', 20), value: { model: 'project-model' } },
    ]);
    expect(resolved.find((entry) => entry.path === 'model')).toMatchObject({
      value: 'project-model',
      provenance: { effectiveSourceId: 'project' },
    });
    expect(resolved.find((entry) => entry.path === 'model')?.provenance.contributors).toHaveLength(2);
  });
});
