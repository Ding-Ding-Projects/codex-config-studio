# Desktop file bridge

## Behavior

The frameless Windows desktop host exposes one frozen preload namespace. The renderer asks for named, runtime-validated operations. The main process owns the native TOML picker and registers an opaque source capability; writes reference that capability rather than an arbitrary path.

Before writing, the host reparses the draft, re-reads the current source, checks its baseline hash, writes a unique same-directory temporary file, flushes it, replaces the target with bounded sharing-violation retries, and independently re-reads the result.

## Failure modes

- Unexpected renderer senders or frames are rejected.
- Missing or expired source capabilities are rejected.
- Symbolic-link and non-regular selected sources are rejected.
- External baseline changes require reopening the source.
- Only `EPERM`, `EACCES`, and `EBUSY` replacement failures are retried, for a total delay below 300 ms.

## Security

The renderer has no Node integration and uses context isolation, sandboxing, sender checks, and a narrow preload API. New windows, navigation, and permissions are denied by default. The desktop build uses a standalone schema validator to avoid weakening its script policy.

Encrypted local Git recovery, complete reparse-point coverage, App Server integration, and three-way external conflict handling remain incomplete and are tracked explicitly.

## Suggested articles

- [Typed configuration editor](config-editor.md)
- [Lossless TOML engine](lossless-toml.md)
