# Lossless TOML engine

## Behavior

The Rust/WASM engine uses `toml_edit` to change a focused semantic path while preserving unrelated comments, blank lines, key spelling, ordering, and quoting. Untouched documents return their original bytes. Focused edits restore the source LF or CRLF convention before post-edit parsing.

Supported focused commands currently include add, change, remove, reset, rename, duplicate, and comment editing for table-backed values. More advanced ordering and conflict commands remain planned.

## Failure modes

The engine rejects oversized documents, NUL bytes, malformed TOML, invalid JSON Pointer paths, null values, excessive command counts, invalid date/time values, and a post-edit document that cannot be reparsed.

## Security

The engine performs no network or process execution. It receives bounded source text and typed command values. Sensitive-field presentation and export policy are enforced outside the parser by the semantic registry and runtime adapter.

## Verification

Five Rust tests currently cover exact untouched bytes, CRLF/comment preservation during a scalar edit, unknown nested-key add/remove, post-edit reparsing, and nested semantic projection.

## Suggested articles

- [Typed configuration editor](config-editor.md)
- [Desktop file bridge](desktop-file-bridge.md)
