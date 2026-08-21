# Codex Config Studio

Codex Config Studio is a local-first graphical editor for Codex configuration. It turns TOML values into switches, searchable choices, number controls, collections, dynamic maps, and structured tables while keeping raw source review-only.

**Project status:** the shared browser editor and Windows desktop core work locally. A public installer is not linked until the unsigned Squirrel.Windows release assets are independently verified.

- [Documentation](docs/README.md)
- [Roadmap](ROADMAP.md)
- [Security](SECURITY.md)
- [Changelog](CHANGELOG.md)
- [Build from a fresh Windows checkout](#build)

![Codex Config Studio editing the complete typed settings tree](docs/assets/captures/desktop-all-settings.png)

## What works now

- A pinned official Draft 7 configuration schema snapshot with 93 root properties and 155 definitions.
- A generated 1,301-record field and collection projection plus hand-maintained semantic metadata.
- A Rust/WASM `toml_edit` engine that preserves untouched text, comments, ordering, quoting, and LF/CRLF conventions during focused edits.
- A shared React renderer used by the browser companion and Windows desktop host.
- Fully interactive controls for present scalar values, arrays, tables, dynamic keys, and unknown future TOML values.
- Search with an adjacent guided JavaScript regular-expression builder.
- Semantic diff, read-only source review, schema feedback, local import/export, and browser File System Access support.
- A frameless desktop window with an isolated preload bridge, native file picker, validated atomic write, bounded Windows rename retry, and independent post-write re-read.
- Replacement-only treatment for secret-shaped fields; existing values are never intentionally shown by a control.
- An original local logo, multi-resolution Windows icon, and byte-identical social-preview copies.

<details>
<summary><strong>Verified desktop interaction</strong></summary>

The real built desktop host opened a synthetic TOML fixture, changed `features.multi_agent` from `true` to `false`, autosaved it, independently re-read it, and showed the same change in the semantic diff. The synthetic fixture contained no credentials or private configuration.

![Verified semantic diff after a real desktop autosave](docs/assets/captures/desktop-verified-diff.png)

This proves the focused open/edit/save/re-read/diff path. It does not claim that every planned source type, universal UI feature, installer flow, update path, or public deployment is finished.
</details>

<details>
<summary><strong>Configuration coverage</strong></summary>

The current registry covers the official `config.toml` schema and a hand-maintained subset of `requirements.toml`. The editor preserves and exposes unknown TOML values through inferred typed controls rather than hiding them. Work still in progress includes complete requirements coverage, every profile/project/hook/rule discovery path, managed-policy cloning, three-way external conflicts, and encrypted local Git recovery.
</details>

## Build

On Windows, use the root scripts. Each supports `/s`, `--silent`, or `SILENT=1`.

```bat
download-dependencies.bat /s
build.bat /s
build-installer.bat /s
```

The scripts obtain pinned user-scoped Node and Rust tooling when missing, verify recorded SHA-256 values, restore npm packages from the lockfile, materialize the Electron runtime, build the WASM engine and both renderers, and package genuine unsigned Squirrel.Windows artifacts. They never install or invoke code signing.

Generated installers are intentionally unsigned and can trigger an unknown-publisher warning. Building does not publish, tag, push, or create a release.

## Privacy boundary

Selected configuration bytes stay local. The browser companion has no upload endpoint, analytics, or configuration telemetry. Desktop writes are limited to opaque source capabilities created by the native picker. Ordinary source, history, exports, captures, and diagnostics must omit existing secret values.

See [Security](SECURITY.md) for the current guarantees and known incomplete hardening work.

## Human-effort estimate

The first release will publish the reproducible line-count table from `npm run count:lines`. The estimate will be calculated from hand-written, non-generated project lines at a stated 20–40 reviewed lines per person-day, with a separate multiplier for the lossless editor, desktop security boundary, accessibility, and packaging work. No unmeasured time figure is claimed before that committed counter runs against a release commit.

## License

[MIT](LICENSE)
