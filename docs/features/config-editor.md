# Typed configuration editor

## Behavior

The editor parses a selected TOML document and renders every present value as a live semantic control. Booleans use switches, enums use searchable choice surfaces, numbers use numeric controls, arrays use ordered collection controls, tables use nested editors, and dynamic maps expose key and type creation controls. Unknown future keys remain visible and editable.

The source view is synchronized and read-only. Every normal change flows through the lossless engine and appears in the semantic diff.

## Configuration

The field registry is generated from the pinned official Draft 7 schema and enriched by a reviewed semantic registry. `scripts/sync-config-schema.mjs` updates the snapshot only through an explicit command. `scripts/generate-schema-validator.mjs` emits a standalone validator so the desktop renderer keeps a strict Content Security Policy without runtime code generation.

## Failure modes

- Malformed TOML is rejected before controls replace the current document.
- Schema issues pause in-place autosave but do not hide the draft.
- A desktop save is rejected when the source hash no longer matches the opened baseline.
- A failed post-write re-read is reported as a save failure.
- Unsupported browsers use import plus validated download rather than claiming an in-place write.

## Security

Secret-shaped fields use replacement and clear actions. Existing values are not intentionally rendered, copied, exported, or placed in browser storage. The complete raw source necessarily exists in memory while a user-selected browser file is edited; it is not uploaded.

## Verification

The focused desktop interaction described in [runtime evidence](../verification/core-runtime.md) exercises a real native picker, switch edit, autosave, independent re-read, and semantic diff.

## Suggested articles

- [Lossless TOML engine](lossless-toml.md)
- [Desktop file bridge](desktop-file-bridge.md)
