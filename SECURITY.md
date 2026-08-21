# Security policy

## Reporting

Please report security issues privately through GitHub Security Advisories rather than a public issue. Do not include real credentials or configuration files in a report.

## Current boundaries

- Configuration files remain local to the selected browser or desktop source.
- The desktop renderer has no Node integration and uses context isolation, sandboxing, sender checks, and a narrow preload API.
- Native writes use an opaque picker-created source capability, baseline hash checks, unique same-directory temporary files, flush, bounded retry, parse validation, and independent re-read.
- Secret-shaped settings are replacement-only in the UI; existing values are not intentionally displayed or exported.
- Code signing is intentionally prohibited. Future Squirrel.Windows assets remain unsigned and must be described as such.

## Known incomplete hardening

The current baseline does not yet implement encrypted local Git recovery, complete Windows reparse-point inspection, App Server response validation, a protected elevated helper, three-way external conflict handling, or the full security mutation matrix. These are release-relevant roadmap items and must not be described as complete.
