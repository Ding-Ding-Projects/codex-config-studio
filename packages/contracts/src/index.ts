import { z } from 'zod';

export const ConfigSourceKindSchema = z.enum([
  'user',
  'profile',
  'project',
  'system-requirements',
  'managed-bundle',
  'hooks',
  'rules',
  'instructions',
  'environment',
]);
export type ConfigSourceKind = z.infer<typeof ConfigSourceKindSchema>;

export const ConfigSourceSchema = z.object({
  id: z.string().min(1).max(128),
  kind: ConfigSourceKindSchema,
  label: z.string().min(1).max(256),
  path: z.string().max(32_768).optional(),
  writable: z.boolean(),
  precedence: z.number().int().min(0).max(10_000),
  trusted: z.boolean(),
  selected: z.boolean().default(false),
  exists: z.boolean().default(true),
  enforced: z.boolean().default(false),
  external: z.boolean().default(false),
});
export type ConfigSource = z.infer<typeof ConfigSourceSchema>;

export const SourceSpanSchema = z.object({
  startByte: z.number().int().nonnegative(),
  endByte: z.number().int().nonnegative(),
  startLine: z.number().int().positive(),
  startColumn: z.number().int().positive(),
  endLine: z.number().int().positive(),
  endColumn: z.number().int().positive(),
});
export type SourceSpan = z.infer<typeof SourceSpanSchema>;

export const SensitivitySchema = z.enum([
  'public',
  'private-path',
  'secret-shaped',
  'credential-reference',
  'managed',
]);
export type Sensitivity = z.infer<typeof SensitivitySchema>;

export const ValidationIssueSchema = z.object({
  id: z.string().min(1).max(256),
  path: z.string().max(16_384),
  severity: z.enum(['info', 'warning', 'error', 'blocking']),
  code: z.string().min(1).max(128),
  message: z.string().min(1).max(16_384),
  sourceId: z.string().max(128).optional(),
  span: SourceSpanSchema.optional(),
  recoveryAction: z.string().max(256).optional(),
});
export type ValidationIssue = z.infer<typeof ValidationIssueSchema>;

export const ProvenanceSchema = z.object({
  effectiveSourceId: z.string().max(128).nullable(),
  contributors: z.array(z.object({
    sourceId: z.string().max(128),
    state: z.enum(['effective', 'shadowed', 'ignored', 'enforced', 'default']),
    valueSummary: z.string().max(2_048),
  })).max(64),
  defaultValue: z.unknown().optional(),
  reason: z.string().max(4_096),
});
export type Provenance = z.infer<typeof ProvenanceSchema>;

export const ConfigNodeKindSchema = z.enum([
  'boolean',
  'integer',
  'float',
  'string',
  'enum',
  'path',
  'url',
  'duration',
  'date',
  'time',
  'date-time',
  'array',
  'inline-table',
  'table',
  'array-of-tables',
  'comment',
  'unknown',
]);
export type ConfigNodeKind = z.infer<typeof ConfigNodeKindSchema>;

export type ConfigNode = {
  id: string;
  path: string;
  key: string;
  kind: ConfigNodeKind;
  value?: unknown;
  children?: ConfigNode[];
  sourceId: string;
  span?: SourceSpan;
  sensitivity: Sensitivity;
  provenance?: Provenance;
  validation: ValidationIssue[];
  schemaPath?: string;
  unknown: boolean;
  order: number;
  comment?: string;
};

const ConfigValueSchema: z.ZodType<unknown> = z.unknown();
const CommandBaseSchema = z.object({
  id: z.string().min(1).max(128),
  sourceId: z.string().min(1).max(128),
  path: z.string().max(16_384),
  createdAt: z.string().datetime({ offset: true }),
});

export const ConfigCommandSchema = z.discriminatedUnion('type', [
  CommandBaseSchema.extend({ type: z.literal('add'), value: ConfigValueSchema, valueType: ConfigNodeKindSchema }),
  CommandBaseSchema.extend({ type: z.literal('change'), value: ConfigValueSchema, valueType: ConfigNodeKindSchema.optional() }),
  CommandBaseSchema.extend({ type: z.literal('rename'), nextKey: z.string().min(1).max(1_024) }),
  CommandBaseSchema.extend({ type: z.literal('move'), nextParentPath: z.string().max(16_384), index: z.number().int().nonnegative() }),
  CommandBaseSchema.extend({ type: z.literal('duplicate'), nextKey: z.string().min(1).max(1_024).optional() }),
  CommandBaseSchema.extend({ type: z.literal('remove') }),
  CommandBaseSchema.extend({ type: z.literal('reset') }),
  CommandBaseSchema.extend({ type: z.literal('migrate'), migrationId: z.string().min(1).max(256) }),
  CommandBaseSchema.extend({ type: z.literal('import'), format: z.enum(['toml', 'json', 'yaml']), value: ConfigValueSchema }),
  CommandBaseSchema.extend({ type: z.literal('resolve-conflict'), resolution: z.enum(['local', 'external', 'manual']), value: ConfigValueSchema.optional() }),
  CommandBaseSchema.extend({ type: z.literal('edit-comment'), comment: z.string().max(65_536) }),
]);
export type ConfigCommand = z.infer<typeof ConfigCommandSchema>;

export const ConfigSnapshotSchema = z.object({
  id: z.string().min(1).max(128),
  source: ConfigSourceSchema,
  sourceHash: z.string().regex(/^[a-f0-9]{64}$/),
  sourceByteLength: z.number().int().nonnegative(),
  lineEnding: z.enum(['lf', 'crlf', 'mixed', 'none']),
  capturedAt: z.string().datetime({ offset: true }),
  schemaHash: z.string().regex(/^[a-f0-9]{64}$/),
  valid: z.boolean(),
  issues: z.array(ValidationIssueSchema),
  precedence: z.number().int().nonnegative(),
  sensitivePaths: z.array(z.string().max(16_384)),
  root: z.unknown(),
});
export type ConfigSnapshot = z.infer<typeof ConfigSnapshotSchema>;

export const AutosaveStateSchema = z.enum([
  'draft',
  'validating',
  'awaiting-confirmation',
  'backing-up',
  'writing',
  'verifying',
  'committed',
  'rolled-back',
  'conflicted',
  'denied',
]);
export type AutosaveState = z.infer<typeof AutosaveStateSchema>;

export const AutosaveTransactionSchema = z.object({
  id: z.string().min(1).max(128),
  sourceId: z.string().min(1).max(128),
  state: AutosaveStateSchema,
  commands: z.array(ConfigCommandSchema).min(1).max(1_000),
  baselineHash: z.string().regex(/^[a-f0-9]{64}$/),
  draftHash: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
  issues: z.array(ValidationIssueSchema),
  recoveryRevision: z.string().max(128).optional(),
  error: z.string().max(8_192).optional(),
});
export type AutosaveTransaction = z.infer<typeof AutosaveTransactionSchema>;

export const EffectiveValueSchema = z.object({
  path: z.string().max(16_384),
  value: z.unknown(),
  provenance: ProvenanceSchema,
  validation: z.array(ValidationIssueSchema),
});
export type EffectiveValue = z.infer<typeof EffectiveValueSchema>;

export const ModelDescriptorSchema = z.object({
  id: z.string().min(1).max(512),
  displayName: z.string().min(1).max(512),
  provider: z.string().max(256),
  contextWindow: z.number().int().positive().optional(),
  reasoningEfforts: z.array(z.string().max(64)).optional(),
});
export type ModelDescriptor = z.infer<typeof ModelDescriptorSchema>;

export const McpStatusSchema = z.object({
  name: z.string().min(1).max(512),
  state: z.enum(['connected', 'starting', 'stopped', 'failed', 'unknown']),
  details: z.string().max(4_096).optional(),
});
export type McpStatus = z.infer<typeof McpStatusSchema>;

export type Unsubscribe = () => void;

export interface RuntimeAdapter {
  readonly kind: 'browser' | 'desktop';
  discoverSources(): Promise<ConfigSource[]>;
  openSource(sourceId: string): Promise<ConfigSnapshot>;
  chooseLocalSource(): Promise<ConfigSnapshot | null>;
  applyCommands(sourceId: string, baselineHash: string, commands: ConfigCommand[]): Promise<AutosaveTransaction>;
  readEffectiveState(paths?: string[]): Promise<EffectiveValue[]>;
  readRequirements(): Promise<ConfigSnapshot | null>;
  listModels(): Promise<ModelDescriptor[]>;
  inspectMcpStatus(): Promise<McpStatus[]>;
  reloadMcp(): Promise<McpStatus[]>;
  openPathPicker(options: { kind: 'file' | 'folder' | 'either'; title: string; extensions?: string[] }): Promise<string | null>;
  openExternalDocumentation(url: string): Promise<void>;
  watchSources(listener: (sources: ConfigSource[]) => void): Unsubscribe;
  watchTransactions(listener: (transaction: AutosaveTransaction) => void): Unsubscribe;
}

export const RuntimeRequestSchema = z.discriminatedUnion('method', [
  z.object({ method: z.literal('sources.discover') }),
  z.object({ method: z.literal('source.open'), sourceId: z.string().min(1).max(128) }),
  z.object({ method: z.literal('source.choose') }),
  z.object({ method: z.literal('source.write'), sourceId: z.string().min(1).max(128), baselineHash: z.string().regex(/^[a-f0-9]{64}$/), text: z.string().max(5 * 1024 * 1024) }),
  z.object({ method: z.literal('commands.apply'), sourceId: z.string().min(1).max(128), baselineHash: z.string().regex(/^[a-f0-9]{64}$/), commands: z.array(ConfigCommandSchema).min(1).max(1_000) }),
  z.object({ method: z.literal('effective.read'), paths: z.array(z.string().max(16_384)).max(2_000).optional() }),
  z.object({ method: z.literal('requirements.read') }),
  z.object({ method: z.literal('models.list') }),
  z.object({ method: z.literal('mcp.status') }),
  z.object({ method: z.literal('mcp.reload') }),
  z.object({ method: z.literal('path.choose'), kind: z.enum(['file', 'folder', 'either']), title: z.string().max(512), extensions: z.array(z.string().max(32)).max(64).optional() }),
  z.object({ method: z.literal('documentation.open'), url: z.string().url().max(4_096) }),
  z.object({ method: z.literal('window.minimize') }),
  z.object({ method: z.literal('window.toggle-maximize') }),
  z.object({ method: z.literal('window.close') }),
]);
export type RuntimeRequest = z.infer<typeof RuntimeRequestSchema>;

export const RuntimeResponseSchema = z.object({
  ok: z.boolean(),
  value: z.unknown().optional(),
  error: z.object({ code: z.string().max(128), message: z.string().max(4_096) }).optional(),
});
export type RuntimeResponse = z.infer<typeof RuntimeResponseSchema>;

export type CodexConfigStudioPreloadApi = Readonly<{
  invoke(request: RuntimeRequest): Promise<RuntimeResponse>;
  subscribe(channel: 'sources' | 'transactions', listener: (payload: unknown) => void): Unsubscribe;
}>;

declare global {
  interface Window {
    codexConfigStudio?: CodexConfigStudioPreloadApi;
  }
}
