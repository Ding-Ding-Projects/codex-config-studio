# Codex Config Studio

Codex Config Studio is a local-first graphical editor for Codex configuration. It turns TOML values into switches, searchable choices, number controls, collections, dynamic maps, and structured tables while keeping raw source review-only.

**Project status:** the shared browser editor and Windows desktop core are working, packaged, and published. The installer is intentionally unsigned and may trigger an unknown-publisher warning. The broader roadmap remains active.

- [Open the public web companion and documentation](https://ding-ding-projects.github.io/codex-config-studio/)
- [Download the unsigned Windows installer (v0.1.0-build.4.1)](https://github.com/Ding-Ding-Projects/codex-config-studio/releases/download/v0.1.0-build.4.1/Setup.exe)
- [Release notes](https://github.com/Ding-Ding-Projects/codex-config-studio/releases/tag/v0.1.0-build.5.1)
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

This proves the focused open/edit/save/re-read/diff path. It does not claim that every planned source type, universal UI feature, or update path is finished.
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

The committed counter at `1b5e42b` reports:

| Measure | Total | Non-blank |
|---|---:|---:|
| Project code and documentation, excluding generated output | 4,214 | 3,810 |
| Generated schema and validator output | 34,116 | 34,116 |
| Grand counted total | 38,330 | 37,926 |

Surviving-line attribution is 4,214 agent-authored project lines and 0 other-authored project lines, using the Git author identity `Claude Fable 5` as the attribution rule. Generated files are excluded from attribution.

Estimated human implementation effort is **135–270 person-days**. Method: 3,588 non-blank hand-written source, test, and style lines ÷ 40–20 reviewed lines per person-day × a 1.5 complexity multiplier for the lossless editor, desktop security boundary, accessibility, and packaging work. Dependencies, lockfiles, build output, generated files, and documentation are excluded. This is an estimate, not measured time.

## License

[MIT](LICENSE)

## Dim Sum condition

The dim sum code (the dim sum surprise, its switch and the dim sum release code
names) can never be turned off and may not be modified, removed or bypassed
without written permission. See `LICENSE`.

## Feature conditions

Each feature the software ships is protected by its own condition in `LICENSE`. No one may modify,
remove, disable or bypass a protected feature without written permission.
