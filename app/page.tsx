'use client';

import { useMemo, useState } from 'react';

type Setting = {
  key: string;
  label: string;
  description: string;
  value: boolean;
  source: string;
  status: string;
};

const initialSettings: Setting[] = [
  {
    key: 'features.multi_agent',
    label: 'Multi-agent tools',
    description: 'Allow Codex to coordinate independent agent sessions.',
    value: true,
    source: 'User config',
    status: 'Effective',
  },
  {
    key: 'sandbox_workspace_write.network_access',
    label: 'Workspace network access',
    description: 'Permit outbound network access inside workspace-write mode.',
    value: false,
    source: 'Profile · deep-review',
    status: 'Overrides user config',
  },
  {
    key: 'history.persistence',
    label: 'Save session history',
    description: 'Persist local session transcripts to history.jsonl.',
    value: true,
    source: 'Built-in default',
    status: 'Inherited',
  },
];

const destinations = [
  'Overview',
  'All settings',
  'Models',
  'Providers',
  'Permissions',
  'Agents',
  'MCP servers',
  'Feature flags',
  'Profiles',
  'Requirements',
  'Documentation',
];

export default function Home() {
  const [active, setActive] = useState('All settings');
  const [query, setQuery] = useState('');
  const [settings, setSettings] = useState(initialSettings);
  const [language, setLanguage] = useState<'EN' | '廣' | 'EN + 廣'>('EN');
  const [diffOpen, setDiffOpen] = useState(false);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return settings;
    return settings.filter((setting) =>
      [setting.key, setting.label, setting.description, setting.source]
        .join(' ')
        .toLowerCase()
        .includes(needle),
    );
  }, [query, settings]);

  const toggle = (key: string) => {
    setSettings((current) =>
      current.map((setting) =>
        setting.key === key
          ? { ...setting, value: !setting.value, status: 'Draft autosave' }
          : setting,
      ),
    );
  };

  return (
    <main className="studio-shell">
      <header className="top-app-bar">
        <div className="brand-lockup" aria-label="Codex Config Studio">
          <span className="brand-mark" aria-hidden="true">C</span>
          <div>
            <strong>Codex Config Studio</strong>
            <span>Every setting. A real control.</span>
          </div>
        </div>

        <label className="global-search">
          <span className="search-icon" aria-hidden="true">⌕</span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search settings, sources, and documentation"
            aria-label="Search settings, sources, and documentation"
          />
          <button type="button" className="regex-button" title="Open regex builder" aria-label="Open regex builder">.*</button>
        </label>

        <div className="top-actions">
          <div className="language-switch" aria-label="Language mode">
            {(['EN', '廣', 'EN + 廣'] as const).map((item) => (
              <button
                key={item}
                type="button"
                className={language === item ? 'selected' : ''}
                onClick={() => setLanguage(item)}
                aria-pressed={language === item}
              >
                {item}
              </button>
            ))}
          </div>
          <button type="button" className="tonal-button" onClick={() => setDiffOpen((value) => !value)}>
            {diffOpen ? 'Close diff' : 'Review diff'}
          </button>
        </div>
      </header>

      <aside className="tab-rail" aria-label="Configuration destinations">
        <div className="source-card">
          <span className="source-dot" aria-hidden="true" />
          <div><strong>config.toml</strong><span>Watching · Autosave ready</span></div>
        </div>
        <nav>
          {destinations.map((destination) => (
            <button
              type="button"
              key={destination}
              className={active === destination ? 'active' : ''}
              onClick={() => setActive(destination)}
              aria-current={active === destination ? 'page' : undefined}
            >
              <span className="nav-dot" aria-hidden="true" />
              {destination}
            </button>
          ))}
        </nav>
        <button type="button" className="open-file-button">Open another configuration…</button>
      </aside>

      <section className="workspace" aria-labelledby="workspace-title">
        <div className="workspace-heading">
          <div>
            <p className="eyebrow">USER CONFIGURATION · 3 ACTIVE LAYERS</p>
            <h1 id="workspace-title">{active}</h1>
            <p>Change values with typed controls. Provenance, validation, and rollback stay visible.</p>
          </div>
          <div className="health-card" role="status">
            <span className="health-icon" aria-hidden="true">✓</span>
            <div><strong>Configuration valid</strong><span>93 schema groups indexed</span></div>
          </div>
        </div>

        <div className="summary-grid">
          <article><span>Effective model</span><strong>gpt-5.6-sol</strong><small>User config</small></article>
          <article><span>Permission profile</span><strong>:workspace</strong><small>Managed requirement</small></article>
          <article><span>Pending changes</span><strong>{settings.filter((item) => item.status === 'Draft autosave').length}</strong><small>500 ms autosave queue</small></article>
        </div>

        <div className="section-title">
          <div><h2>High-impact settings</h2><p>{filtered.length} matching controls</p></div>
          <button type="button" className="filter-button">Filter and group</button>
        </div>

        <div className="settings-list">
          {filtered.map((setting) => (
            <article className="setting-card" key={setting.key}>
              <div className="setting-copy">
                <div className="setting-title-row">
                  <h3>{setting.label}</h3>
                  <code>{setting.key}</code>
                </div>
                <p>{setting.description}</p>
                <div className="provenance-row"><span>{setting.source}</span><span>{setting.status}</span></div>
              </div>
              <button
                type="button"
                className={`switch ${setting.value ? 'on' : ''}`}
                role="switch"
                aria-checked={setting.value}
                aria-label={`${setting.label}: ${setting.value ? 'on' : 'off'}`}
                onClick={() => toggle(setting.key)}
              >
                <span />
              </button>
              <button type="button" className="more-button" aria-label={`More actions for ${setting.label}`}>⋮</button>
            </article>
          ))}
          {filtered.length === 0 && (
            <div className="empty-state">No settings match “{query}”. Clear the search or open the regex builder.</div>
          )}
        </div>
      </section>

      <aside className={`diff-panel ${diffOpen ? 'open' : ''}`} aria-hidden={!diffOpen}>
        <div className="panel-header">
          <div><span>Semantic diff</span><strong>Unsaved draft</strong></div>
          <button type="button" onClick={() => setDiffOpen(false)} aria-label="Close diff">×</button>
        </div>
        <div className="diff-body">
          {settings.filter((item) => item.status === 'Draft autosave').length === 0 ? (
            <p>No changes yet. Toggle a setting to exercise the autosave preview.</p>
          ) : settings.filter((item) => item.status === 'Draft autosave').map((item) => (
            <article key={item.key}><code>{item.key}</code><span>Changed to {String(item.value)}</span></article>
          ))}
        </div>
      </aside>
    </main>
  );
}
