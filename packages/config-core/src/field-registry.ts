import { CONFIG_FIELDS, CONFIG_FIELD_SCHEMA_SHA256 } from './generated/config-fields';

export type ControlKind =
  | 'switch'
  | 'enum'
  | 'number'
  | 'slider-number'
  | 'text'
  | 'multiline'
  | 'path'
  | 'url'
  | 'duration'
  | 'date-time'
  | 'list'
  | 'map'
  | 'table'
  | 'table-array'
  | 'variant'
  | 'secret-replace';

export type ConfigFamily =
  | 'models'
  | 'providers'
  | 'permissions'
  | 'agents'
  | 'apps-plugins'
  | 'mcp'
  | 'features'
  | 'projects-trust'
  | 'profiles'
  | 'hooks-rules'
  | 'environment'
  | 'interface'
  | 'telemetry'
  | 'general';

export type MergeStrategy = 'replace' | 'merge-by-key' | 'append-restrictive' | 'most-restrictive';

export type FieldDescriptor = {
  path: string;
  key: string;
  parentPath: string | null;
  types: readonly string[];
  control: ControlKind;
  title: string;
  description: string;
  required: boolean;
  defaultValue: unknown;
  enumValues: readonly unknown[];
  minimum: number | null;
  maximum: number | null;
  pattern: string | null;
  format: string | null;
  ref: string | null;
  dynamicKeys: boolean;
  deprecated: boolean;
  source: 'config' | 'requirements';
  family: ConfigFamily;
  sensitivity: 'public' | 'private-path' | 'secret-shaped' | 'credential-reference' | 'managed';
  projectAllowed: boolean;
  startupOnly: boolean;
  mergeStrategy: MergeStrategy;
  minimumRuntimeVersion?: string;
  legacyAliases?: readonly string[];
};

type RequirementSeed = Pick<FieldDescriptor, 'path' | 'control' | 'title' | 'description'> & Partial<FieldDescriptor>;

const requirement = (seed: RequirementSeed): FieldDescriptor => ({
  key: seed.path.split('.').at(-1) ?? seed.path,
  parentPath: seed.path.includes('.') ? seed.path.slice(0, seed.path.lastIndexOf('.')) : null,
  types: seed.types ?? [],
  required: false,
  defaultValue: null,
  enumValues: [],
  minimum: null,
  maximum: null,
  pattern: null,
  format: null,
  ref: null,
  dynamicKeys: false,
  deprecated: false,
  source: 'requirements',
  family: 'permissions',
  sensitivity: 'managed',
  projectAllowed: false,
  startupOnly: true,
  mergeStrategy: 'replace',
  ...seed,
});

export const REQUIREMENTS_FIELDS: readonly FieldDescriptor[] = [
  requirement({ path: 'allow_appshots', types: ['boolean'], control: 'switch', title: 'Allow Appshots', description: 'Enforce whether managed users may use Appshots.' }),
  requirement({ path: 'allow_login_shell', types: ['boolean'], control: 'switch', title: 'Allow login shells', description: 'Enforce whether shell tools may start a login shell.' }),
  requirement({ path: 'allow_managed_hooks_only', types: ['boolean'], control: 'switch', title: 'Managed hooks only', description: 'Skip user, project, session, and plugin hooks while retaining managed hooks.', family: 'hooks-rules', mergeStrategy: 'most-restrictive' }),
  requirement({ path: 'allow_remote_control', types: ['boolean'], control: 'switch', title: 'Allow device remote control', description: 'Enforce whether managed users may use device remote control.' }),
  requirement({ path: 'allowed_approval_policies', types: ['array'], control: 'list', title: 'Allowed approval policies', description: 'Complete allowlist for approval_policy.', enumValues: ['untrusted', 'on-request', 'never', 'granular'], mergeStrategy: 'most-restrictive' }),
  requirement({ path: 'allowed_approvals_reviewers', types: ['array'], control: 'list', title: 'Allowed approval reviewers', description: 'Allowed approval review routes.', enumValues: ['user', 'auto_review'], mergeStrategy: 'most-restrictive' }),
  requirement({ path: 'allowed_permission_profiles', types: ['object'], control: 'map', title: 'Allowed permission profiles', description: 'Allow or deny built-in and custom permission profiles by name.', dynamicKeys: true, minimumRuntimeVersion: '0.138.0', mergeStrategy: 'merge-by-key' }),
  requirement({ path: 'allowed_permission_profiles.<name>', types: ['boolean'], control: 'switch', title: 'Permission profile allowed', description: 'Allow or deny the named permission profile.', dynamicKeys: true, minimumRuntimeVersion: '0.138.0', mergeStrategy: 'merge-by-key' }),
  requirement({ path: 'allowed_sandbox_modes', types: ['array'], control: 'list', title: 'Allowed sandbox modes', description: 'Legacy sandbox mode allowlist.', enumValues: ['read-only', 'workspace-write', 'danger-full-access'], mergeStrategy: 'most-restrictive' }),
  requirement({ path: 'allowed_web_search_modes', types: ['array'], control: 'list', title: 'Allowed web search modes', description: 'Allowed web search modes; disabled remains implicitly allowed.', enumValues: ['disabled', 'cached', 'indexed', 'live'], mergeStrategy: 'most-restrictive' }),
  requirement({ path: 'apps', types: ['object'], control: 'map', title: 'Managed apps', description: 'Managed app requirements keyed by app identifier.', dynamicKeys: true, family: 'apps-plugins', mergeStrategy: 'merge-by-key' }),
  requirement({ path: 'apps.<id>.enabled', types: ['boolean'], control: 'switch', title: 'App enabled', description: 'Allow or disable one managed app.', dynamicKeys: true, family: 'apps-plugins', mergeStrategy: 'most-restrictive' }),
  requirement({ path: 'apps.<id>.tools.<tool>.approval_mode', types: ['string'], control: 'enum', title: 'App tool approval mode', description: 'Managed approval behavior for one app tool.', enumValues: ['auto', 'prompt', 'writes', 'approve'], dynamicKeys: true, family: 'apps-plugins' }),
  requirement({ path: 'check_for_update_on_startup', types: ['boolean'], control: 'switch', title: 'Check for updates on startup', description: 'Enforce the startup update check.', family: 'general' }),
  requirement({ path: 'computer_use.allow_locked_computer_use', types: ['boolean'], control: 'switch', title: 'Allow locked computer use', description: 'Prevent computer use after a managed macOS device locks.' }),
  requirement({ path: 'default_permissions', types: ['string'], control: 'enum', title: 'Default permission profile', description: 'Managed default selected from the allowed permission profiles.', minimumRuntimeVersion: '0.138.0' }),
  requirement({ path: 'enforce_residency', types: ['string'], control: 'enum', title: 'Data residency', description: 'Require a supported Codex service data residency.', enumValues: ['us'], family: 'general' }),
  requirement({ path: 'experimental_network', types: ['object'], control: 'table', title: 'Managed network proxy', description: 'Administrator-managed sandbox networking requirements.', family: 'permissions', mergeStrategy: 'merge-by-key' }),
  ...['allow_local_binding', 'allow_upstream_proxy', 'dangerously_allow_all_unix_sockets', 'dangerously_allow_non_loopback_proxy', 'enabled', 'managed_allowed_domains_only'].map((name) => requirement({ path: `experimental_network.${name}`, types: ['boolean'], control: 'switch', title: name.replaceAll('_', ' '), description: 'Managed network-proxy boolean requirement.', mergeStrategy: name.startsWith('dangerously') ? 'most-restrictive' : 'replace' })),
  ...['allowed_domains', 'denied_domains'].map((name) => requirement({ path: `experimental_network.${name}`, types: ['array'], control: 'list', title: name.replaceAll('_', ' '), description: 'Managed domain patterns.', mergeStrategy: name === 'denied_domains' ? 'append-restrictive' : 'replace' })),
  requirement({ path: 'experimental_network.domains', types: ['object'], control: 'map', title: 'Managed domain decisions', description: 'Domain patterns mapped to allow or deny.', enumValues: ['allow', 'deny'], dynamicKeys: true, mergeStrategy: 'most-restrictive' }),
  ...['http_port', 'socks_port'].map((name) => requirement({ path: `experimental_network.${name}`, types: ['integer'], control: 'number', title: name.replaceAll('_', ' '), description: 'Managed loopback proxy port.', minimum: 1, maximum: 65_535 })),
  requirement({ path: 'experimental_network.unix_sockets', types: ['object'], control: 'map', title: 'Managed Unix sockets', description: 'Unix socket paths mapped to allow or deny.', enumValues: ['allow', 'deny'], dynamicKeys: true, mergeStrategy: 'most-restrictive' }),
  requirement({ path: 'features', types: ['object'], control: 'map', title: 'Pinned features', description: 'Pinned runtime and app features by canonical name.', dynamicKeys: true, family: 'features', mergeStrategy: 'merge-by-key' }),
  requirement({ path: 'features.<name>', types: ['boolean'], control: 'switch', title: 'Pinned feature state', description: 'Require a documented feature to stay enabled or disabled.', dynamicKeys: true, family: 'features', mergeStrategy: 'merge-by-key' }),
  ...['apps', 'browser_use', 'browser_use_external', 'browser_use_full_cdp_access', 'computer_use', 'fast_mode', 'guardian_approval', 'in_app_browser', 'in_app_updates', 'memories', 'multi_agent', 'plugin_sharing', 'plugins', 'remote_plugin', 'workspace_dependencies'].map((name) => requirement({ path: `features.${name}`, types: ['boolean'], control: 'switch', title: name.replaceAll('_', ' '), description: 'Pinned managed feature value.', family: 'features', mergeStrategy: 'merge-by-key' })),
  requirement({ path: 'feedback.enabled', types: ['boolean'], control: 'switch', title: 'Feedback enabled', description: 'Enforce whether users may submit feedback.', family: 'telemetry' }),
  requirement({ path: 'guardian_policy_config', types: ['string'], control: 'multiline', title: 'Automatic review policy', description: 'Managed Markdown policy instructions for automatic review.', family: 'permissions' }),
  requirement({ path: 'hooks', types: ['object'], control: 'map', title: 'Managed hooks', description: 'Admin-enforced lifecycle hooks.', dynamicKeys: true, family: 'hooks-rules', mergeStrategy: 'append-restrictive' }),
  requirement({ path: 'hooks.managed_dir', types: ['string'], control: 'path', title: 'Managed hooks directory', description: 'Absolute directory containing managed hook scripts.', family: 'hooks-rules', sensitivity: 'private-path' }),
  requirement({ path: 'hooks.windows_managed_dir', types: ['string'], control: 'path', title: 'Windows managed hooks directory', description: 'Windows absolute directory containing managed hook scripts.', family: 'hooks-rules', sensitivity: 'private-path' }),
  requirement({ path: 'mcp_servers', types: ['object'], control: 'map', title: 'Approved MCP servers', description: 'Approved MCP server identities by name.', dynamicKeys: true, family: 'mcp', mergeStrategy: 'merge-by-key' }),
  requirement({ path: 'permissions.filesystem.deny_read', types: ['array'], control: 'list', title: 'Deny read paths', description: 'Exact paths or glob patterns that managed users may not read.', family: 'permissions', sensitivity: 'private-path', mergeStrategy: 'append-restrictive' }),
  requirement({ path: 'remote_sandbox_config', types: ['array'], control: 'table-array', title: 'Host-specific sandbox requirements', description: 'First-match host rules that override allowed sandbox modes.', family: 'permissions', mergeStrategy: 'replace' }),
  requirement({ path: 'rules.prefix_rules', types: ['array'], control: 'table-array', title: 'Managed command rules', description: 'Prompt or forbidden prefix rules combined with regular rule files.', family: 'hooks-rules', mergeStrategy: 'append-restrictive' }),
];

function familyFor(path: string): ConfigFamily {
  const root = path.split('.')[0];
  if (root === 'model' || root === 'models') return 'models';
  if (root === 'model_providers' || path.includes('provider')) return 'providers';
  if (['approval_policy', 'approvals_reviewer', 'sandbox_mode', 'sandbox_workspace_write', 'permissions', 'default_permissions'].includes(root)) return 'permissions';
  if (root === 'agents') return 'agents';
  if (['apps', 'plugins', 'marketplaces'].includes(root)) return 'apps-plugins';
  if (root === 'mcp_servers' || path.includes('mcp_')) return 'mcp';
  if (root === 'features') return 'features';
  if (['projects', 'project_doc_fallback_filenames', 'trust'].includes(root)) return 'projects-trust';
  if (root === 'profile' || root === 'profiles') return 'profiles';
  if (root === 'hooks' || root === 'rules') return 'hooks-rules';
  if (root === 'shell_environment_policy' || root === 'windows') return 'environment';
  if (root === 'tui' || root === 'desktop' || root === 'audio') return 'interface';
  if (root === 'otel' || root === 'analytics' || root === 'feedback') return 'telemetry';
  return 'general';
}

const SECRET_SEGMENT = /(?:^|[._-])(api[_-]?key|bearer|credential|password|private[_-]?key|secret|token)(?:$|[._-])/i;
const PROJECT_BLOCKED_ROOTS = new Set([
  'openai_base_url', 'chatgpt_base_url', 'apps_mcp_product_sku', 'model_provider', 'model_providers',
  'notify', 'profile', 'profiles', 'experimental_realtime_ws_base_url', 'otel',
]);

const legacyAliases = new Map<string, readonly string[]>([
  ['agents.max_concurrent_threads_per_session', ['agents.max_threads']],
  ['hooks.<Event>[].hooks[].commandWindows', ['hooks.<Event>[].hooks[].command_windows']],
]);

function enrichGenerated(field: (typeof CONFIG_FIELDS)[number]): FieldDescriptor {
  const path = field.path;
  const pathLike = field.control === 'path';
  const credentialReference = path.includes('credentials_store') || path.includes('env_key');
  const secret = SECRET_SEGMENT.test(path) && !credentialReference;
  return {
    ...field,
    control: secret ? 'secret-replace' : field.control as ControlKind,
    source: 'config',
    family: familyFor(path),
    sensitivity: secret ? 'secret-shaped' : credentialReference ? 'credential-reference' : pathLike ? 'private-path' : 'public',
    projectAllowed: !PROJECT_BLOCKED_ROOTS.has(path.split('.')[0]),
    startupOnly: ['model_provider', 'model_providers', 'forced_login_method', 'forced_chatgpt_workspace_id'].includes(path.split('.')[0]),
    mergeStrategy: field.dynamicKeys || field.control === 'table' || field.control === 'map' ? 'merge-by-key' : 'replace',
    legacyAliases: legacyAliases.get(path),
  };
}

export const CONFIG_FIELDS_REGISTRY: readonly FieldDescriptor[] = [
  ...CONFIG_FIELDS.map(enrichGenerated),
  ...REQUIREMENTS_FIELDS,
];

export const CONFIG_REGISTRY_SCHEMA_SHA256 = CONFIG_FIELD_SCHEMA_SHA256;
export const CONFIG_FIELD_BY_PATH = new Map(CONFIG_FIELDS_REGISTRY.map((field) => [`${field.source}:${field.path}`, field]));

export function resolveFieldDescriptor(path: string, source: 'config' | 'requirements' = 'config'): FieldDescriptor | undefined {
  const exact = CONFIG_FIELD_BY_PATH.get(`${source}:${path}`);
  if (exact) return exact;
  const candidates = CONFIG_FIELDS_REGISTRY.filter((field) => field.source === source && field.path.includes('<'));
  return candidates.find((field) => {
    const pattern = field.path
      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      .replace(/\\<[^>]+\\>/g, '[^.\\[\\]]+')
      .replaceAll('\\[\\]', '\\[\\d+\\]');
    return new RegExp(`^${pattern}$`, 'u').test(path);
  });
}
