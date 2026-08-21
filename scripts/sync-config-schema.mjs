import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE_URLS = [
  'https://developers.openai.com/codex/config-schema.json',
  'https://learn.chatgpt.com/docs/config-schema.json',
];
const SCHEMA_PATH = resolve(ROOT, 'schema/config.schema.json');
const META_PATH = resolve(ROOT, 'schema/config.schema.meta.json');
const KEYS_PATH = resolve(ROOT, 'packages/config-core/src/generated/config-keys.ts');
const FIELDS_PATH = resolve(ROOT, 'packages/config-core/src/generated/config-fields.ts');
const checkOnly = process.argv.includes('--check');

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function inspectSchema(schema) {
  if (!schema || schema.$schema !== 'http://json-schema.org/draft-07/schema#') {
    throw new Error('The official configuration schema is not JSON Schema Draft 7.');
  }
  if (!schema.properties || !schema.definitions || schema.additionalProperties !== false) {
    throw new Error('The official configuration schema is missing its strict root contract.');
  }
  const keys = Object.keys(schema.properties).sort((a, b) => a.localeCompare(b));
  const definitions = Object.keys(schema.definitions).sort((a, b) => a.localeCompare(b));
  const fields = collectFields(schema);
  return { keys, definitions, fields };
}

function resolvePointer(schema, pointer) {
  if (!pointer.startsWith('#/')) return null;
  return pointer
    .slice(2)
    .split('/')
    .map((part) => part.replaceAll('~1', '/').replaceAll('~0', '~'))
    .reduce((value, part) => value?.[part], schema);
}

function normalizedSchema(schema, node, refTrail = []) {
  if (!node || typeof node !== 'object') return {};
  if (node.$ref) {
    if (refTrail.includes(node.$ref)) return node;
    const target = resolvePointer(schema, node.$ref);
    return target
      ? { ...normalizedSchema(schema, target, [...refTrail, node.$ref]), ...node, $ref: node.$ref }
      : node;
  }
  if (node.allOf?.length) {
    const parts = node.allOf.map((part) => normalizedSchema(schema, part, refTrail));
    return parts.reduce((merged, part) => ({
      ...merged,
      ...part,
      properties: { ...(merged.properties ?? {}), ...(part.properties ?? {}) },
      required: [...new Set([...(merged.required ?? []), ...(part.required ?? [])])],
    }), { ...node, allOf: undefined });
  }
  const variants = node.anyOf ?? node.oneOf;
  if (!variants) return node;
  const concrete = variants
    .map((variant) => normalizedSchema(schema, variant, refTrail))
    .filter((variant) => variant.type !== 'null');
  if (concrete.length === 1) return { ...concrete[0], ...node, variants };
  return { ...node, variants: concrete };
}

function inferControl(path, node) {
  const lowerPath = path.toLowerCase();
  const variants = node.variants ?? [];
  const enumValues = node.enum ?? variants.flatMap((variant) => variant.enum ?? []) ?? [];
  if (enumValues.length) return 'enum';
  const concreteTypes = [...new Set([node.type, ...variants.map((variant) => variant.type)].filter((type) => type && type !== 'null'))];
  if (concreteTypes.length > 1) return 'variant';
  if (node.type === 'boolean') return 'switch';
  if (node.type === 'integer' || node.type === 'number') {
    return Number.isFinite(node.minimum) && Number.isFinite(node.maximum) ? 'slider-number' : 'number';
  }
  if (node.type === 'array') return node.items?.type === 'object' || node.items?.$ref ? 'table-array' : 'list';
  if (node.type === 'object' || node.properties || node.additionalProperties) {
    return node.additionalProperties && node.additionalProperties !== false ? 'map' : 'table';
  }
  if (node.format === 'uri' || node.format === 'url' || lowerPath.endsWith('_url')) return 'url';
  if (node.$ref?.toLowerCase().includes('path') || lowerPath.endsWith('_path') || lowerPath.endsWith('_dir')) return 'path';
  if (lowerPath.includes('timeout') || lowerPath.includes('duration') || lowerPath.endsWith('_ms')) return 'duration';
  if (lowerPath.includes('date') || lowerPath.includes('time')) return 'date-time';
  if (lowerPath.includes('instructions') || lowerPath.includes('prompt')) return 'multiline';
  return 'text';
}

function collectFields(schema) {
  const fields = new Map();
  const controlPriority = new Map([
    ['text', 0], ['multiline', 1], ['date-time', 2], ['duration', 3], ['url', 4], ['path', 5],
    ['number', 6], ['slider-number', 7], ['switch', 8], ['list', 9], ['map', 10], ['table', 11],
    ['table-array', 12], ['enum', 13], ['variant', 14],
  ]);
  const mergeField = (path, key, node, required, dynamicKeys) => {
    const normalized = normalizedSchema(schema, node);
    const variants = normalized.variants ?? [];
    const next = {
      path,
      key,
      parentPath: path.includes('.') ? path.slice(0, path.lastIndexOf('.')) : null,
      types: [...new Set([normalized.type, ...variants.map((variant) => variant.type)].filter(Boolean))],
      control: inferControl(path, normalized),
      title: normalized.title ?? key.replaceAll('_', ' '),
      description: normalized.description ?? '',
      required,
      defaultValue: normalized.default ?? null,
      enumValues: [...new Set([...(normalized.enum ?? []), ...variants.flatMap((variant) => variant.enum ?? [])])],
      minimum: Number.isFinite(normalized.minimum) ? normalized.minimum : null,
      maximum: Number.isFinite(normalized.maximum) ? normalized.maximum : null,
      pattern: normalized.pattern ?? null,
      format: normalized.format ?? null,
      ref: normalized.$ref ?? null,
      dynamicKeys,
      deprecated: Boolean(normalized.deprecated),
    };
    const previous = fields.get(path);
    if (!previous) {
      fields.set(path, next);
      return;
    }
    fields.set(path, {
      ...previous,
      ...next,
      control: (controlPriority.get(next.control) ?? 0) > (controlPriority.get(previous.control) ?? 0) ? next.control : previous.control,
      types: [...new Set([...previous.types, ...next.types])],
      enumValues: [...new Set([...previous.enumValues, ...next.enumValues])],
      description: previous.description || next.description,
      title: previous.title || next.title,
      required: previous.required || next.required,
      dynamicKeys: previous.dynamicKeys || next.dynamicKeys,
      deprecated: previous.deprecated || next.deprecated,
    });
  };

  const visit = (node, path, key, required = false, refTrail = [], dynamicKeys = false) => {
    if (!node || typeof node !== 'object') return;
    let current = node;
    let nextTrail = refTrail;
    if (node.$ref) {
      if (refTrail.includes(node.$ref)) {
        if (path) mergeField(path, key, node, required, dynamicKeys);
        return;
      }
      const target = resolvePointer(schema, node.$ref);
      if (target) {
        current = { ...target, ...node };
        nextTrail = [...refTrail, node.$ref];
      }
    }
    if (path) mergeField(path, key, current, required, dynamicKeys);

    for (const composition of ['allOf', 'anyOf', 'oneOf']) {
      for (const variant of current[composition] ?? []) visit(variant, path, key, required, nextTrail, dynamicKeys);
    }

    const requiredChildren = new Set(current.required ?? []);
    for (const [childKey, childNode] of Object.entries(current.properties ?? {})) {
      visit(childNode, path ? `${path}.${childKey}` : childKey, childKey, requiredChildren.has(childKey), nextTrail, false);
    }

    if (current.items && path) visit(current.items, `${path}[]`, '[]', false, nextTrail, false);

    if (current.additionalProperties && current.additionalProperties !== true && path) {
      visit(current.additionalProperties, `${path}.<key>`, '<key>', false, nextTrail, true);
    }
    for (const patternNode of Object.values(current.patternProperties ?? {})) {
      if (path) visit(patternNode, `${path}.<key>`, '<key>', false, nextTrail, true);
    }
  };

  const rootRequired = new Set(schema.required ?? []);
  for (const [key, node] of Object.entries(schema.properties ?? {})) visit(node, key, key, rootRequired.has(key));
  return [...fields.values()].sort((left, right) => left.path.localeCompare(right.path));
}

function generatedKeysSource(keys, definitions, digest) {
  return `// Generated by scripts/sync-config-schema.mjs. Do not edit by hand.\n`
    + `export const CONFIG_SCHEMA_SHA256 = '${digest}' as const;\n`
    + `export const CONFIG_TOP_LEVEL_KEYS = ${JSON.stringify(keys, null, 2)} as const;\n`
    + `export const CONFIG_DEFINITION_COUNT = ${definitions.length} as const;\n`
    + `export type ConfigTopLevelKey = (typeof CONFIG_TOP_LEVEL_KEYS)[number];\n`;
}

function generatedFieldsSource(fields, digest) {
  return `// Generated by scripts/sync-config-schema.mjs. Do not edit by hand.\n`
    + `export const CONFIG_FIELD_SCHEMA_SHA256 = '${digest}' as const;\n`
    + `export const CONFIG_FIELDS = ${JSON.stringify(fields, null, 2)} as const;\n`
    + `export const CONFIG_FIELD_COUNT = ${fields.length} as const;\n`
    + `export type GeneratedConfigField = (typeof CONFIG_FIELDS)[number];\n`;
}

async function checkLocal() {
  const [schemaBytes, metaBytes, keysSource, fieldsSource] = await Promise.all([
    readFile(SCHEMA_PATH),
    readFile(META_PATH, 'utf8'),
    readFile(KEYS_PATH, 'utf8'),
    readFile(FIELDS_PATH, 'utf8'),
  ]);
  const schema = JSON.parse(schemaBytes.toString('utf8'));
  const meta = JSON.parse(metaBytes);
  const { keys, definitions, fields } = inspectSchema(schema);
  const canonicalSchemaText = `${JSON.stringify(schema, null, 2)}\n`;
  const digest = sha256(Buffer.from(canonicalSchemaText, 'utf8'));
  const expectedSource = generatedKeysSource(keys, definitions, digest);
  const expectedFieldsSource = generatedFieldsSource(fields, digest);
  const normalizeLineEndings = (value) => value.replaceAll('\r\n', '\n').replaceAll('\r', '\n');
  if (normalizeLineEndings(schemaBytes.toString('utf8')) !== canonicalSchemaText) {
    throw new Error('The bundled schema is not in canonical pretty-printed JSON form.');
  }
  if (meta.sha256 !== digest) throw new Error('The bundled schema digest does not match its metadata.');
  if (meta.topLevelPropertyCount !== keys.length || meta.definitionCount !== definitions.length) {
    throw new Error('The bundled schema counts do not match its metadata.');
  }
  if (meta.fieldCount !== fields.length) throw new Error('The bundled schema field count is stale.');
  if (normalizeLineEndings(keysSource) !== expectedSource) throw new Error('The generated configuration key inventory is stale.');
  if (normalizeLineEndings(fieldsSource) !== expectedFieldsSource) throw new Error('The generated configuration field registry is stale.');
  process.stdout.write(`Schema verified: ${keys.length} top-level keys, ${definitions.length} definitions, ${fields.length} fields, SHA-256 ${digest}.\n`);
}

async function fetchOfficialSchema() {
  const failures = [];
  for (const sourceUrl of SOURCE_URLS) {
    try {
      const response = await fetch(sourceUrl, { headers: { accept: 'application/json' } });
      if (!response.ok) {
        failures.push(`${sourceUrl}: HTTP ${response.status}`);
        continue;
      }
      return { response, sourceUrl };
    } catch (error) {
      failures.push(`${sourceUrl}: ${error instanceof Error ? error.message : 'request failed'}`);
    }
  }
  throw new Error(`Official schema requests failed. ${failures.join('; ')}`);
}

async function sync() {
  const { response, sourceUrl } = await fetchOfficialSchema();
  const schema = await response.json();
  const { keys, definitions, fields } = inspectSchema(schema);
  const schemaText = `${JSON.stringify(schema, null, 2)}\n`;
  const schemaBytes = Buffer.from(schemaText, 'utf8');
  const digest = sha256(schemaBytes);
  const meta = {
    schemaVersion: 1,
    sourceUrl,
    retrievedAt: new Date().toISOString(),
    sha256: digest,
    jsonSchemaDraft: 'draft-07',
    topLevelPropertyCount: keys.length,
    definitionCount: definitions.length,
    fieldCount: fields.length,
  };
  await Promise.all([
    mkdir(dirname(SCHEMA_PATH), { recursive: true }),
    mkdir(dirname(KEYS_PATH), { recursive: true }),
    mkdir(dirname(FIELDS_PATH), { recursive: true }),
  ]);
  await Promise.all([
    writeFile(SCHEMA_PATH, schemaBytes),
    writeFile(META_PATH, `${JSON.stringify(meta, null, 2)}\n`),
    writeFile(KEYS_PATH, generatedKeysSource(keys, definitions, digest)),
    writeFile(FIELDS_PATH, generatedFieldsSource(fields, digest)),
  ]);
  process.stdout.write(`Schema synchronized: ${keys.length} top-level keys, ${definitions.length} definitions, ${fields.length} fields, SHA-256 ${digest}.\n`);
}

await (checkOnly ? checkLocal() : sync());
