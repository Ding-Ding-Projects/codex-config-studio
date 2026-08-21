# Repository instructions

This public file is a sanitized project-specific mirror. Shared agent policies are maintained outside this repository.

## Product boundaries

- The shared React renderer is the only UI implementation for the browser and Windows desktop surfaces.
- Raw TOML is review-only. Known values use semantic controls; unknown values use an inferred typed editor.
- Existing secret values must not be displayed, logged, exported, captured, or committed.
- Configuration bytes stay local and never enter analytics or telemetry.
- Code signing is prohibited. Squirrel.Windows artifacts are explicitly unsigned.

## Development

- Use the root dependency, build, and installer scripts.
- Preserve schema snapshots, comments, ordering, quoting, line endings, and unknown keys.
- Keep runtime-specific privileges outside the renderer.
- Validate preload requests and responses, authorize senders, and use opaque file capabilities.
- Keep fixtures synthetic and public-safe.
- Update README, categorized documentation, ROADMAP, HANDOFF, and CHANGELOG with each behavior change.

## Verification

- Distinguish source tests, browser rendering, desktop runtime interaction, packaged artifacts, and public deployment evidence.
- Never claim an installer, release, deployment, update, or interaction that was not independently verified.
- GitHub Actions builds and packages only; tests and lint are local-only checks.
