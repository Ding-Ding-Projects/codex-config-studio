'use client';

import {
  CONFIG_FIELDS_REGISTRY,
  resolveFieldDescriptor,
  validateConfig,
  type ControlKind,
  type FieldDescriptor,
} from '@codex-config-studio/config-core';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { chooseTomlFile, downloadToml, writeTomlFile, type BrowserFileHandle } from './browser-files';
import {
  defaultFor,
  displayValue,
  flatValues,
  isSecretPath,
  pointerFor,
  safeJson,
  schemaPathFor,
  type FlatValue,
  type PathPart,
} from './document-state';
import { mutateTomlDocument, parseTomlDocument, prepareEngine, type EngineCommand } from './engine';
import appMark from './app-mark.png';
import './studio.css';

const appMarkValue = appMark as unknown as string | { src: string };
const appMarkUrl = typeof appMarkValue === 'string' ? appMarkValue : appMarkValue.src;

const EMPTY_DOCUMENT = `# Codex Config Studio keeps comments, ordering, and quoting intact.
model = "gpt-5.6-sol"
approval_policy = "on-request"
sandbox_mode = "workspace-write"

[features]
multi_agent = true
`;

const NAVIGATION = [
  ['Overview', null],
  ['All settings', null],
  ['Models', 'models'],
  ['Providers', 'providers'],
  ['Permissions', 'permissions'],
  ['Agents', 'agents'],
  ['Apps and plugins', 'apps-plugins'],
  ['MCP servers', 'mcp'],
  ['Feature flags', 'features'],
  ['Projects and trust', 'projects-trust'],
  ['Profiles', 'profiles'],
  ['Hooks and rules', 'hooks-rules'],
  ['Environment', 'environment'],
  ['Diff', null],
  ['Source review', null],
] as const;

type NavName = (typeof NAVIGATION)[number][0];
type Language = 'English' | '廣東話' | 'Bilingual';
type SaveState = 'loading' | 'ready' | 'draft' | 'saving' | 'saved' | 'paused' | 'error';

type DocumentModel = {
  name: string;
  text: string;
  baselineText: string;
  semantic: Record<string, unknown>;
  handle: BrowserFileHandle | null;
  saveState: SaveState;
  message: string;
};

type ChangeRecord = {
  pointer: string;
  label: string;
  before: string;
  after: string;
};

type Notice = { id: number; tone: 'info' | 'success' | 'error'; title: string; message: string };

function normalizeSemantic(value: unknown): unknown {
  if (typeof value === 'bigint') {
    const number = Number(value);
    return Number.isSafeInteger(number) ? number : value.toString();
  }
  if (Array.isArray(value)) return value.map(normalizeSemantic);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, child]) => [key, normalizeSemantic(child)]));
  }
  return value;
}

function valueAt(root: unknown, parts: readonly PathPart[]): unknown {
  return parts.reduce<unknown>((value, part) => value && typeof value === 'object'
    ? (value as Record<string | number, unknown>)[part]
    : undefined, root);
}

function controlFor(value: unknown, descriptor?: FieldDescriptor): ControlKind {
  if (descriptor) return descriptor.control;
  if (typeof value === 'boolean') return 'switch';
  if (typeof value === 'number' || typeof value === 'bigint') return 'number';
  if (Array.isArray(value)) return 'list';
  if (value && typeof value === 'object') return 'map';
  return 'text';
}

function fieldMatches(field: FieldDescriptor | undefined, schemaPath: string, family: string | null): boolean {
  if (!family) return true;
  return (field ?? resolveFieldDescriptor(schemaPath))?.family === family;
}

function useStoredSetting<T>(key: string, fallback: T): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => {
    if (typeof window === 'undefined') return fallback;
    try {
      const saved = window.localStorage.getItem(key);
      return saved === null ? fallback : JSON.parse(saved) as T;
    } catch {
      return fallback;
    }
  });
  const update = useCallback((next: T) => {
    setValue(next);
    try { window.localStorage.setItem(key, JSON.stringify(next)); } catch { /* Preference persistence is best effort. */ }
  }, [key]);
  return [value, update];
}

function SearchRegexBuilder({
  mode,
  pattern,
  flags,
  onMode,
  onPattern,
  onFlags,
  onClose,
  label,
}: {
  mode: 'plain' | 'regex';
  pattern: string;
  flags: string;
  onMode: (value: 'plain' | 'regex') => void;
  onPattern: (value: string) => void;
  onFlags: (value: string) => void;
  onClose: () => void;
  label: string;
}) {
  const error = useMemo(() => {
    if (mode !== 'regex' || !pattern) return '';
    try { new RegExp(pattern, flags); return ''; } catch (reason) { return reason instanceof Error ? reason.message : 'Invalid expression'; }
  }, [flags, mode, pattern]);
  return (
    <section className="regex-popover" aria-label={`${label} regex builder`}>
      <div className="popover-title"><strong>Regex builder</strong><button type="button" onClick={onClose} aria-label="Close regex builder">×</button></div>
      <div className="segmented" aria-label="Search mode">
        <button type="button" aria-pressed={mode === 'plain'} onClick={() => onMode('plain')}>Plain text</button>
        <button type="button" aria-pressed={mode === 'regex'} onClick={() => onMode('regex')}>Regular expression</button>
      </div>
      <label><span>Pattern</span><input value={pattern} onChange={(event) => onPattern(event.target.value)} spellCheck={false} /></label>
      <fieldset>
        <legend>JavaScript RegExp flags</legend>
        {['i', 'm', 's', 'u'].map((flag) => (
          <label key={flag} className="check-row"><input type="checkbox" checked={flags.includes(flag)} onChange={(event) => onFlags(event.target.checked ? `${flags}${flag}` : flags.replaceAll(flag, ''))} /><span>{flag}</span></label>
        ))}
      </fieldset>
      <div className="builder-blocks" aria-label="Guided pattern blocks">
        {[
          ['Start', '^'], ['End', '$'], ['Digits', '\\d+'], ['Word', '\\w+'],
          ['Group', '(value)'], ['Either', '(one|two)'], ['Optional', '?'], ['Any count', '*'],
        ].map(([name, fragment]) => <button type="button" key={name} onClick={() => onPattern(`${pattern}${fragment}`)}>{name}</button>)}
      </div>
      <p className={error ? 'field-error' : 'field-help'}>{error || 'Engine: JavaScript RegExp. Evaluation is local and limited to visible labels and descriptions.'}</p>
    </section>
  );
}

function matchesQuery(text: string, query: string, mode: 'plain' | 'regex', pattern: string, flags: string): boolean {
  if (mode === 'plain') return !query || text.toLocaleLowerCase().includes(query.toLocaleLowerCase());
  if (!pattern) return true;
  try { return new RegExp(pattern, flags).test(text); } catch { return false; }
}

function SearchableEnum({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: unknown;
  options: readonly unknown[];
  onChange: (value: unknown) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [builder, setBuilder] = useState(false);
  const [mode, setMode] = useState<'plain' | 'regex'>('plain');
  const [pattern, setPattern] = useState('');
  const [flags, setFlags] = useState('iu');
  const visible = options.filter((option) => matchesQuery(String(option), query, mode, pattern, flags));
  return (
    <div className="enum-picker">
      <button type="button" className="outlined-control" onClick={() => setOpen((current) => !current)} aria-expanded={open}>{displayValue(value)} <span aria-hidden="true">▾</span></button>
      {open && (
        <div className="menu-surface" role="dialog" aria-label={`${label} choices`}>
          <label className="mini-search"><span className="sr-only">Filter {label} choices</span><input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Filter choices" /><button type="button" onClick={() => setBuilder((current) => !current)} aria-label={`Open regex builder for ${label} choices`}>.*</button></label>
          {builder && <SearchRegexBuilder mode={mode} pattern={pattern} flags={flags} onMode={setMode} onPattern={setPattern} onFlags={setFlags} onClose={() => setBuilder(false)} label={label} />}
          <div role="listbox" aria-label={label}>
            {visible.map((option) => <button type="button" role="option" aria-selected={Object.is(option, value)} key={String(option)} onClick={() => { onChange(option); setOpen(false); }}>{String(option)}</button>)}
            {visible.length === 0 && <p className="no-match">No matching choices.</p>}
          </div>
        </div>
      )}
    </div>
  );
}

function DraftTextControl({ value, type, onCommit, multiline = false, label }: { value: unknown; type: 'string' | 'number'; onCommit: (value: unknown) => void; multiline?: boolean; label: string }) {
  const [draft, setDraft] = useState(String(value ?? ''));
  useEffect(() => setDraft(String(value ?? '')), [value]);
  const commit = () => {
    if (type === 'number') {
      if (!draft.trim() || !Number.isFinite(Number(draft))) return;
      onCommit(Number(draft));
    } else onCommit(draft);
  };
  if (multiline) return <textarea aria-label={label} value={draft} onChange={(event) => setDraft(event.target.value)} onBlur={commit} onKeyDown={(event) => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) commit(); }} />;
  return <input aria-label={label} type={type === 'number' ? 'number' : 'text'} value={draft} onChange={(event) => setDraft(event.target.value)} onBlur={commit} onKeyDown={(event) => { if (event.key === 'Enter') { commit(); event.currentTarget.blur(); } }} />;
}

function SensitiveControl({ label, onReplace, onClear }: { label: string; onReplace: (value: string) => void; onClear: () => void }) {
  const [editing, setEditing] = useState(false);
  const [replacement, setReplacement] = useState('');
  return (
    <div className="sensitive-control">
      <span>Configured value hidden</span>
      {editing ? (
        <form onSubmit={(event) => { event.preventDefault(); if (replacement) { onReplace(replacement); setReplacement(''); setEditing(false); } }}>
          <label><span className="sr-only">Replacement for {label}</span><input type="password" autoComplete="new-password" value={replacement} onChange={(event) => setReplacement(event.target.value)} /></label>
          <button type="submit" disabled={!replacement}>Replace</button>
          <button type="button" onClick={() => { setReplacement(''); setEditing(false); }}>Cancel</button>
        </form>
      ) : (
        <div><button type="button" onClick={() => setEditing(true)}>Replace</button><button type="button" onClick={onClear}>Clear</button></div>
      )}
    </div>
  );
}

function SuperConfirmation({ action, onCancel, onConfirm }: { action: string; onCancel: () => void; onConfirm: () => void }) {
  const [keyA, setKeyA] = useState(false);
  const [keyB, setKeyB] = useState(false);
  const [slider, setSlider] = useState(0);
  const ready = keyA && keyB && slider === 100;
  return (
    <div className="dialog-scrim" role="presentation">
      <section className="super-dialog" role="alertdialog" aria-modal="true" aria-labelledby="super-title" aria-describedby="super-description">
        <p className="eyebrow">DESTRUCTIVE ACTION</p>
        <h2 id="super-title">Super confirmation</h2>
        <p id="super-description">This will {action}. The current draft stays recoverable until the save is verified.</p>
        <div className="key-grid">
          <button type="button" aria-pressed={keyA} onClick={() => setKeyA((value) => !value)}>Key one {keyA ? 'armed' : 'not armed'}</button>
          <button type="button" aria-pressed={keyB} onClick={() => setKeyB((value) => !value)}>Key two {keyB ? 'armed' : 'not armed'}</button>
        </div>
        <label><span>Final authorization: {slider}%</span><input type="range" min="0" max="100" value={slider} disabled={!keyA || !keyB} onChange={(event) => setSlider(Number(event.target.value))} /></label>
        <div className="dialog-actions"><button type="button" onClick={onCancel}>Emergency exit</button><button type="button" className="danger-button" disabled={!ready} onClick={onConfirm}>Authorize removal</button></div>
      </section>
    </div>
  );
}

function RowMenu({ label, onComment, onDuplicate, onRename, onRemove }: { label: string; onComment: (comment: string) => void; onDuplicate: () => void; onRename: (name: string) => void; onRemove: () => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [builder, setBuilder] = useState(false);
  const [mode, setMode] = useState<'plain' | 'regex'>('plain');
  const [pattern, setPattern] = useState('');
  const [flags, setFlags] = useState('iu');
  const actions = [
    ['Edit comment', () => { const value = window.prompt(`Comment for ${label}`); if (value !== null) onComment(value); }],
    ['Duplicate', onDuplicate],
    ['Rename', () => { const value = window.prompt(`New key for ${label}`); if (value?.trim()) onRename(value.trim()); }],
    ['Remove', onRemove],
  ] as const;
  const visible = actions.filter(([name]) => matchesQuery(name, query, mode, pattern, flags));
  return (
    <div className="row-menu">
      <button type="button" className="icon-button" onClick={() => setOpen((value) => !value)} aria-label={`Actions for ${label}`} aria-expanded={open}>⋮</button>
      {open && <div className="menu-surface row-menu-surface" role="menu" aria-label={`${label} actions`}>
        <label className="mini-search"><span className="sr-only">Filter actions</span><input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Filter actions" /><button type="button" onClick={() => setBuilder((value) => !value)} aria-label="Open action regex builder">.*</button></label>
        {builder && <SearchRegexBuilder mode={mode} pattern={pattern} flags={flags} onMode={setMode} onPattern={setPattern} onFlags={setFlags} onClose={() => setBuilder(false)} label={`${label} actions`} />}
        {visible.map(([name, action]) => <button type="button" role="menuitem" key={name} onClick={() => { action(); setOpen(false); }}>{name}</button>)}
        {visible.length === 0 && <p className="no-match">No matching actions.</p>}
      </div>}
    </div>
  );
}

function ValueControl({ row, onChange, onClear }: { row: FlatValue; onChange: (value: unknown, valueType?: string) => void; onClear: () => void }) {
  const control = controlFor(row.value, row.descriptor);
  const secret = isSecretPath(row.parts);
  if (secret || control === 'secret-replace') return <SensitiveControl label={row.label} onReplace={(value) => onChange(value, 'string')} onClear={onClear} />;
  if (control === 'switch' || typeof row.value === 'boolean') {
    return <button type="button" role="switch" className={`switch-control ${row.value ? 'on' : ''}`} aria-checked={Boolean(row.value)} aria-label={`${row.label}: ${row.value ? 'on' : 'off'}`} onClick={() => onChange(!row.value, 'boolean')}><span /></button>;
  }
  if (control === 'enum' && row.descriptor?.enumValues.length) return <SearchableEnum label={row.label} value={row.value} options={row.descriptor.enumValues} onChange={(value) => onChange(value, typeof value)} />;
  if (control === 'number' || control === 'slider-number' || control === 'duration' || typeof row.value === 'number' || typeof row.value === 'bigint') {
    return <DraftTextControl label={row.label} value={row.value} type="number" onCommit={(value) => onChange(value, Number.isInteger(Number(value)) ? 'integer' : 'float')} />;
  }
  if (control === 'multiline') return <DraftTextControl label={row.label} value={row.value} type="string" multiline onCommit={(value) => onChange(value, 'string')} />;
  return <DraftTextControl label={row.label} value={row.value} type="string" onCommit={(value) => onChange(value, 'string')} />;
}

function ArrayEditor({ parts, value, descriptor, onChange }: { parts: PathPart[]; value: unknown[]; descriptor?: FieldDescriptor; onChange: (value: unknown[]) => void }) {
  const [newType, setNewType] = useState<'string' | 'integer' | 'boolean' | 'table'>('string');
  const add = () => onChange([...value, newType === 'string' ? '' : newType === 'integer' ? 0 : newType === 'boolean' ? false : {}]);
  return (
    <div className="collection-editor">
      {value.map((item, index) => {
        const row: FlatValue = { pointer: pointerFor([...parts, index]), parts: [...parts, index], schemaPath: `${schemaPathFor(parts)}[]`, label: `Item ${index + 1}`, value: item, descriptor, depth: parts.length + 1 };
        return <div className="collection-row" key={row.pointer}><span className="drag-handle" aria-label={`Reorder item ${index + 1}`}>⠿</span><ValueControl row={row} onChange={(next) => onChange(value.map((current, currentIndex) => currentIndex === index ? next : current))} onClear={() => onChange(value.filter((_current, currentIndex) => currentIndex !== index))} /><div className="collection-actions"><button type="button" disabled={index === 0} onClick={() => { const copy = [...value]; [copy[index - 1], copy[index]] = [copy[index], copy[index - 1]]; onChange(copy); }} aria-label={`Move item ${index + 1} up`}>↑</button><button type="button" disabled={index === value.length - 1} onClick={() => { const copy = [...value]; [copy[index], copy[index + 1]] = [copy[index + 1], copy[index]]; onChange(copy); }} aria-label={`Move item ${index + 1} down`}>↓</button><button type="button" onClick={() => onChange(value.filter((_current, currentIndex) => currentIndex !== index))} aria-label={`Remove item ${index + 1}`}>×</button></div></div>;
      })}
      <div className="add-row"><SearchableEnum label="New item type" value={newType} options={['string', 'integer', 'boolean', 'table']} onChange={(value) => setNewType(value as typeof newType)} /><button type="button" onClick={add}>Add item</button></div>
    </div>
  );
}

function ObjectEditor({ parts, value, mutate, remove }: { parts: PathPart[]; value: Record<string, unknown>; mutate: (parts: PathPart[], value: unknown, valueType?: string) => void; remove: (parts: PathPart[]) => void }) {
  const [key, setKey] = useState('');
  const [kind, setKind] = useState<'string' | 'integer' | 'boolean' | 'array' | 'table'>('string');
  const add = () => {
    const trimmed = key.trim();
    if (!trimmed || Object.hasOwn(value, trimmed)) return;
    const next = kind === 'string' ? '' : kind === 'integer' ? 0 : kind === 'boolean' ? false : kind === 'array' ? [] : {};
    mutate([...parts, trimmed], next, kind);
    setKey('');
  };
  return (
    <div className="object-editor">
      {Object.entries(value).map(([childKey, childValue]) => <SettingNode key={childKey} parts={[...parts, childKey]} value={childValue} mutate={mutate} remove={remove} />)}
      <div className="dynamic-add"><label><span>New key</span><input value={key} onChange={(event) => setKey(event.target.value)} /></label><SearchableEnum label="New value type" value={kind} options={['string', 'integer', 'boolean', 'array', 'table']} onChange={(value) => setKind(value as typeof kind)} /><button type="button" disabled={!key.trim() || Object.hasOwn(value, key.trim())} onClick={add}>Add key</button></div>
    </div>
  );
}

function SettingNode({ parts, value, mutate, remove }: { parts: PathPart[]; value: unknown; mutate: (parts: PathPart[], value: unknown, valueType?: string) => void; remove: (parts: PathPart[]) => void }) {
  const [expanded, setExpanded] = useState(true);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const schemaPath = schemaPathFor(parts);
  const descriptor = resolveFieldDescriptor(schemaPath);
  const label = descriptor?.title ?? String(parts.at(-1) ?? '').replaceAll('_', ' ');
  if (Array.isArray(value)) {
    return <article className="setting-group"><header><button type="button" className="disclosure" aria-expanded={expanded} onClick={() => setExpanded((current) => !current)}>{expanded ? '▾' : '▸'}</button><div><h3>{label}</h3><code>{schemaPath}</code><p>{descriptor?.description || 'Ordered TOML collection. Add, remove, and reorder every item with controls.'}</p></div><RowMenu label={label} onComment={(comment) => mutate(parts, value, `comment:${comment}`)} onDuplicate={() => undefined} onRename={() => undefined} onRemove={() => setConfirmRemove(true)} /></header>{expanded && <ArrayEditor parts={parts} value={value} descriptor={descriptor} onChange={(next) => mutate(parts, next, 'array')} />}{confirmRemove && <SuperConfirmation action={`remove ${schemaPath} and its ${value.length} items`} onCancel={() => setConfirmRemove(false)} onConfirm={() => { remove(parts); setConfirmRemove(false); }} />}</article>;
  }
  if (value && typeof value === 'object') {
    return <article className="setting-group"><header><button type="button" className="disclosure" aria-expanded={expanded} onClick={() => setExpanded((current) => !current)}>{expanded ? '▾' : '▸'}</button><div><h3>{label}</h3><code>{schemaPath}</code><p>{descriptor?.description || 'Typed TOML table. Every nested key is editable.'}</p></div><RowMenu label={label} onComment={(comment) => mutate(parts, value, `comment:${comment}`)} onDuplicate={() => undefined} onRename={() => undefined} onRemove={() => setConfirmRemove(true)} /></header>{expanded && <ObjectEditor parts={parts} value={value as Record<string, unknown>} mutate={mutate} remove={remove} />}{confirmRemove && <SuperConfirmation action={`remove table ${schemaPath}`} onCancel={() => setConfirmRemove(false)} onConfirm={() => { remove(parts); setConfirmRemove(false); }} />}</article>;
  }
  const row: FlatValue = { pointer: pointerFor(parts), parts, schemaPath, label, value, descriptor, depth: parts.length };
  return (
    <article className="setting-row">
      <div className="setting-copy"><div className="title-line"><h3>{label}</h3><code>{schemaPath}</code></div><p>{descriptor?.description || 'Unknown future TOML key; its inferred type remains fully editable.'}</p><div className="meta-row"><span>{descriptor ? 'Official schema' : 'Unknown key'}</span><span>{descriptor?.projectAllowed === false ? 'User source only' : 'Editable source'}</span><span>{descriptor?.startupOnly ? 'Restart required' : 'Live/reloadable'}</span></div></div>
      <ValueControl row={row} onChange={(next, type) => mutate(parts, next, type)} onClear={() => setConfirmRemove(true)} />
      <RowMenu label={label} onComment={(comment) => mutate(parts, value, `comment:${comment}`)} onDuplicate={() => undefined} onRename={() => undefined} onRemove={() => setConfirmRemove(true)} />
      {confirmRemove && <SuperConfirmation action={`remove ${schemaPath}`} onCancel={() => setConfirmRemove(false)} onConfirm={() => { remove(parts); setConfirmRemove(false); }} />}
    </article>
  );
}

function AddSettingDialog({ existingPaths, onAdd, onClose }: { existingPaths: Set<string>; onAdd: (field: FieldDescriptor) => void; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [builder, setBuilder] = useState(false);
  const [mode, setMode] = useState<'plain' | 'regex'>('plain');
  const [pattern, setPattern] = useState('');
  const [flags, setFlags] = useState('iu');
  const candidates = useMemo(() => CONFIG_FIELDS_REGISTRY
    .filter((field) => field.source === 'config' && !field.path.includes('<') && !field.path.includes('[]') && !existingPaths.has(field.path))
    .filter((field) => matchesQuery(`${field.path} ${field.title} ${field.description}`, query, mode, pattern, flags))
    .slice(0, 150), [existingPaths, flags, mode, pattern, query]);
  return <div className="dialog-scrim"><section className="add-dialog" role="dialog" aria-modal="true" aria-labelledby="add-title"><div className="popover-title"><div><p className="eyebrow">COMPLETE OFFICIAL REGISTRY</p><h2 id="add-title">Add a setting</h2></div><button type="button" onClick={onClose} aria-label="Close add-setting dialog">×</button></div><label className="dialog-search"><span>Search 1,301 field and collection records</span><div><input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Try model, timeout, provider, hook…" /><button type="button" onClick={() => setBuilder((value) => !value)} aria-label="Open add-setting regex builder">.*</button></div></label>{builder && <SearchRegexBuilder mode={mode} pattern={pattern} flags={flags} onMode={setMode} onPattern={setPattern} onFlags={setFlags} onClose={() => setBuilder(false)} label="Add setting" />}<div className="registry-list" role="listbox" aria-label="Available settings">{candidates.map((field) => <button type="button" role="option" key={field.path} onClick={() => onAdd(field)}><div><strong>{field.title}</strong><code>{field.path}</code><p>{field.description || `${field.control} control`}</p></div><span>{field.control}</span></button>)}{candidates.length === 0 && <p className="no-match">No available settings match this search.</p>}</div><p className="field-help">At most 150 matching rows render at once. Refine the search to reach an exact field without instantiating thousands of controls.</p></section></div>;
}

function DesktopTitleBar() {
  const invoke = (method: 'window.minimize' | 'window.toggle-maximize' | 'window.close') => void window.codexConfigStudio?.invoke({ method });
  return <header className="desktop-title-bar"><div><span className="desktop-app-dot" aria-hidden="true" /><strong>Codex Config Studio</strong></div><div className="window-actions"><button type="button" onClick={() => invoke('window.minimize')} aria-label="Minimize window">—</button><button type="button" onClick={() => invoke('window.toggle-maximize')} aria-label="Maximize or restore window">□</button><button type="button" className="window-close" onClick={() => invoke('window.close')} aria-label="Close window">×</button></div></header>;
}

export function ConfigStudio() {
  const [active, setActive] = useState<NavName>('All settings');
  const [language, setLanguage] = useStoredSetting<Language>('codex-config-studio.language', 'English');
  const [query, setQuery] = useState('');
  const [searchMode, setSearchMode] = useState<'plain' | 'regex'>('plain');
  const [pattern, setPattern] = useState('');
  const [flags, setFlags] = useState('iu');
  const [regexOpen, setRegexOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [changes, setChanges] = useState<ChangeRecord[]>([]);
  const [issues, setIssues] = useState<ReturnType<typeof validateConfig>>([]);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [documentModel, setDocumentModel] = useState<DocumentModel>({ name: 'config.toml', text: EMPTY_DOCUMENT, baselineText: EMPTY_DOCUMENT, semantic: {}, handle: null, saveState: 'loading', message: 'Loading the lossless engine…' });
  const [engineError, setEngineError] = useState('');
  const [desktopRuntime, setDesktopRuntime] = useState(false);
  const fallbackInput = useRef<HTMLInputElement>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mutationTail = useRef<Promise<void>>(Promise.resolve());
  const modelRef = useRef(documentModel);
  modelRef.current = documentModel;
  const noticeId = useRef(1);

  const notify = useCallback((tone: Notice['tone'], title: string, message: string) => {
    const id = noticeId.current++;
    setNotices((current) => [...current.slice(-4), { id, tone, title, message }]);
    if (tone !== 'error') setTimeout(() => setNotices((current) => current.filter((notice) => notice.id !== id)), 5_000);
  }, []);

  const loadText = useCallback(async (name: string, text: string, handle: BrowserFileHandle | null) => {
    try {
      const parsed = await parseTomlDocument(text);
      const semantic = normalizeSemantic(parsed.semantic) as Record<string, unknown>;
      const validation = validateConfig(semantic);
      setIssues(validation);
      setChanges([]);
      setDocumentModel({ name, text, baselineText: text, semantic, handle, saveState: 'ready', message: handle ? 'File selected; autosave will verify every write.' : 'Local draft; export or choose a writable file.' });
      setEngineError('');
      notify('success', 'Configuration loaded', `${name} parsed with ${flatValues(semantic).length} editable leaf values.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'The TOML engine rejected the document.';
      setEngineError(message);
      notify('error', 'Configuration not loaded', message);
    }
  }, [notify]);

  useEffect(() => {
    setDesktopRuntime(Boolean(window.codexConfigStudio));
    void prepareEngine().then(() => loadText('config.toml', EMPTY_DOCUMENT, null)).catch((error) => setEngineError(error instanceof Error ? error.message : 'WASM engine failed to load.'));
  }, [loadText]);

  const saveValidated = useCallback(async (model: DocumentModel) => {
    if (!model.handle) return;
    const validation = validateConfig(model.semantic);
    if (validation.some((issue) => issue.severity === 'error' || issue.severity === 'blocking')) {
      setDocumentModel((current) => ({ ...current, saveState: 'paused', message: 'Autosave paused until schema errors are resolved.' }));
      return;
    }
    setDocumentModel((current) => ({ ...current, saveState: 'saving', message: 'Writing and independently verifying…' }));
    try {
      await writeTomlFile(model.handle, model.text);
      setDocumentModel((current) => ({ ...current, baselineText: current.text, saveState: 'saved', message: 'Saved and independently verified.' }));
      notify('success', 'Saved', `${model.name} was re-read and matched the validated draft.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'The file write failed.';
      setDocumentModel((current) => ({ ...current, saveState: 'error', message }));
      notify('error', 'Save failed', message);
    }
  }, [notify]);

  const scheduleSave = useCallback((model: DocumentModel) => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    if (!model.handle) return;
    saveTimer.current = setTimeout(() => void saveValidated(modelRef.current), 500);
  }, [saveValidated]);

  const executeCommand = useCallback((command: EngineCommand, label: string, before: unknown, after: unknown) => {
    mutationTail.current = mutationTail.current.then(async () => {
      const current = modelRef.current;
      try {
        const nextText = await mutateTomlDocument(current.text, [command]);
        const parsed = await parseTomlDocument(nextText);
        const semantic = normalizeSemantic(parsed.semantic) as Record<string, unknown>;
        const validation = validateConfig(semantic);
        const next: DocumentModel = { ...current, text: nextText, semantic, saveState: 'draft', message: current.handle ? 'Draft queued for 500 ms autosave.' : 'Draft ready to export.' };
        setIssues(validation);
        setChanges((records) => [...records.filter((record) => record.pointer !== command.path), { pointer: command.path, label, before: displayValue(before, isSecretPath(command.path.split('/').slice(1))), after: displayValue(after, isSecretPath(command.path.split('/').slice(1))) }]);
        setDocumentModel(next);
        modelRef.current = next;
        scheduleSave(next);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'The lossless engine rejected the change.';
        setDocumentModel((model) => ({ ...model, saveState: 'paused', message }));
        notify('error', 'Edit paused', message);
      }
    });
  }, [notify, scheduleSave]);

  const mutate = useCallback((parts: PathPart[], value: unknown, valueType?: string) => {
    const pointer = pointerFor(parts);
    const before = valueAt(modelRef.current.semantic, parts);
    if (valueType?.startsWith('comment:')) {
      executeCommand({ type: 'edit-comment', path: pointer, comment: valueType.slice('comment:'.length) }, schemaPathFor(parts), before, before);
    } else {
      executeCommand({ type: before === undefined ? 'add' : 'change', path: pointer, value, valueType }, schemaPathFor(parts), before, value);
    }
  }, [executeCommand]);

  const remove = useCallback((parts: PathPart[]) => {
    const before = valueAt(modelRef.current.semantic, parts);
    executeCommand({ type: 'remove', path: pointerFor(parts) }, schemaPathFor(parts), before, undefined);
  }, [executeCommand]);

  const openFile = async () => {
    try {
      const selected = await chooseTomlFile();
      if (selected) await loadText(selected.handle.name, selected.text, selected.handle);
      else fallbackInput.current?.click();
    } catch (error) {
      notify('error', 'Open failed', error instanceof Error ? error.message : 'The browser refused the file picker.');
    }
  };

  const importFallback = async (file: File | undefined) => {
    if (!file) return;
    await loadText(file.name, await file.text(), null);
  };

  const currentFamily = NAVIGATION.find(([name]) => name === active)?.[1] ?? null;
  const roots = Object.entries(documentModel.semantic).filter(([key, value]) => {
    const schemaPath = key;
    const descriptor = resolveFieldDescriptor(schemaPath);
    const familyMatch = fieldMatches(descriptor, schemaPath, currentFamily);
    const text = `${key} ${descriptor?.title ?? ''} ${descriptor?.description ?? ''} ${displayValue(value, isSecretPath([key]))}`;
    return familyMatch && matchesQuery(text, query, searchMode, pattern, flags);
  });
  const allFlat = flatValues(documentModel.semantic);
  const existingPaths = new Set(allFlat.map((row) => row.schemaPath));
  const blockingIssues = issues.filter((issue) => issue.severity === 'error' || issue.severity === 'blocking');

  const addField = (field: FieldDescriptor) => {
    const parts = field.path.split('.');
    mutate(parts, defaultFor(field), field.types[0] ?? undefined);
    setAddOpen(false);
    notify('info', 'Setting added', `${field.path} is now a live ${field.control} control.`);
  };

  return (
    <main className={`studio-shell ${desktopRuntime ? 'desktop-runtime' : ''}`}>
      {desktopRuntime && <DesktopTitleBar />}
      <header className="top-app-bar">
        <div className="brand-lockup"><img className="brand-mark" src={appMarkUrl} alt="Codex Config Studio abstract violet configuration controls" /><div><strong>Codex Config Studio</strong><span>Every value is a live typed control</span></div></div>
        <div className="search-anchor"><label className="global-search"><span aria-hidden="true">⌕</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search settings, values, and explanations" aria-label="Search settings, values, and explanations" /><button type="button" onClick={() => setRegexOpen((value) => !value)} aria-label="Open search regex builder">.*</button></label>{regexOpen && <SearchRegexBuilder mode={searchMode} pattern={pattern} flags={flags} onMode={setSearchMode} onPattern={setPattern} onFlags={setFlags} onClose={() => setRegexOpen(false)} label="Global settings search" />}</div>
        <div className="top-actions"><div className="segmented language" aria-label="Language mode">{(['English', '廣東話', 'Bilingual'] as const).map((item) => <button type="button" key={item} aria-pressed={language === item} onClick={() => setLanguage(item)}>{item}</button>)}</div><button type="button" className="filled-button" onClick={() => setAddOpen(true)}>Add setting</button></div>
      </header>

      <aside className="tab-rail"><div className="source-card"><span className={`source-status ${documentModel.saveState}`} aria-hidden="true" /><div><strong>{documentModel.name}</strong><span>{documentModel.message}</span></div></div><nav role="tablist" aria-orientation="vertical" aria-label="Configuration destinations">{NAVIGATION.map(([name]) => <button type="button" role="tab" key={name} aria-selected={active === name} tabIndex={active === name ? 0 : -1} className={active === name ? 'active' : ''} onClick={() => setActive(name)}><span className="nav-glyph" aria-hidden="true" />{name}</button>)}</nav><button type="button" className="open-button" onClick={openFile}>Open configuration…</button><input ref={fallbackInput} className="sr-only" type="file" accept=".toml,application/toml,text/plain" onChange={(event) => void importFallback(event.target.files?.[0])} /></aside>

      <section className="workspace" role="tabpanel" aria-label={active}>
        {!desktopRuntime && <div className="browser-boundary"><strong>Local browser companion</strong><span>This page edits only files you explicitly choose. It is not the installed desktop runtime, and selected configuration bytes are not uploaded.</span></div>}
        <div className="workspace-heading"><div><p className="eyebrow">LOCAL-FIRST CONFIGURATION EDITOR</p><h1>{active}</h1><p>{active === 'Source review' ? 'The synchronized TOML source is review-only. Use typed controls for every change.' : 'Change the complete semantic tree with controls; unknown future keys stay visible and editable.'}</p></div><div className={`validation-card ${blockingIssues.length ? 'invalid' : ''}`} role="status"><strong>{blockingIssues.length ? `${blockingIssues.length} blocking issue${blockingIssues.length === 1 ? '' : 's'}` : 'Configuration valid'}</strong><span>{issues.length ? `${issues.length} schema message${issues.length === 1 ? '' : 's'}` : `${allFlat.length} live leaf controls`}</span></div></div>

        <div className="action-bar"><button type="button" onClick={openFile}>Open</button><button type="button" onClick={() => void saveValidated(documentModel)} disabled={!documentModel.handle || documentModel.saveState === 'saving'}>Save now</button><button type="button" onClick={() => downloadToml(documentModel.name, documentModel.text)}>Export TOML</button><button type="button" onClick={() => { if (documentModel.text !== documentModel.baselineText) downloadToml(`${documentModel.name.replace(/\.toml$/u, '')}-draft.toml`, documentModel.text); void loadText('config.toml', EMPTY_DOCUMENT, null); }}>New</button><span className={`save-chip ${documentModel.saveState}`}>{documentModel.saveState}</span></div>

        {engineError && <div className="error-banner"><strong>Lossless engine unavailable</strong><p>{engineError}</p></div>}
        {blockingIssues.length > 0 && <details className="issues-panel" open><summary>Validation messages</summary>{blockingIssues.slice(0, 20).map((issue) => <p key={issue.id}><code>{issue.path || 'configuration'}</code> {issue.message}</p>)}</details>}

        {active === 'Overview' && <section className="overview-grid"><article><span>Source</span><strong>{documentModel.name}</strong><small>{documentModel.handle ? 'Writable selected handle' : 'Import/export draft'}</small></article><article><span>Editable values</span><strong>{allFlat.length}</strong><small>Known and future TOML keys</small></article><article><span>Current changes</span><strong>{changes.length}</strong><small>Semantic mutations in this draft</small></article><article><span>Schema inventory</span><strong>1,301</strong><small>93 root properties · 155 definitions</small></article></section>}

        {active === 'Diff' && <section className="diff-list">{changes.length === 0 ? <div className="empty-state">No semantic changes in this draft.</div> : changes.map((change) => <article key={change.pointer}><code>{change.label}</code><div><span className="before">{change.before}</span><span aria-hidden="true">→</span><span className="after">{change.after}</span></div></article>)}</section>}

        {active === 'Source review' && <section className="source-review"><div><span>Read-only synchronized source</span><button type="button" onClick={() => navigator.clipboard.writeText(documentModel.text).then(() => notify('success', 'Copied', 'The synchronized TOML source was copied.')).catch(() => notify('error', 'Copy failed', 'Clipboard access was unavailable.'))}>Copy source</button></div><pre tabIndex={0}>{documentModel.text}</pre></section>}

        {!['Overview', 'Diff', 'Source review'].includes(active) && <section className="settings-tree"><div className="tree-heading"><div><h2>{roots.length} top-level group{roots.length === 1 ? '' : 's'} shown</h2><p>{allFlat.length} editable leaf values in the current document</p></div><button type="button" className="filled-button" onClick={() => setAddOpen(true)}>Add from schema</button></div>{roots.map(([key, value]) => <SettingNode key={key} parts={[key]} value={value} mutate={mutate} remove={remove} />)}{roots.length === 0 && <div className="empty-state">No current values match this destination and search. Add a setting from the complete registry.</div>}</section>}
      </section>

      <aside className="notification-stack" aria-label="Notifications" aria-live="polite">{notices.map((notice) => <article key={notice.id} className={notice.tone}><div><strong>{notice.title}</strong><p>{notice.message}</p></div><button type="button" onClick={() => setNotices((current) => current.filter((item) => item.id !== notice.id))} aria-label={`Dismiss ${notice.title}`}>×</button></article>)}</aside>
      {addOpen && <AddSettingDialog existingPaths={existingPaths} onAdd={addField} onClose={() => setAddOpen(false)} />}
    </main>
  );
}
