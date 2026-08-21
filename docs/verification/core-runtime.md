# Focused runtime evidence

## Built desktop flow

The unpacked application from the verified Squirrel.Windows staging directory was launched on an isolated hidden Windows desktop. The test used a synthetic file containing public-safe values only.

1. The main process opened the native file picker.
2. The exact synthetic fixture path was entered into the real system dialog.
3. The shared renderer showed four editable values.
4. The `features.multi_agent` switch changed from `true` to `false`.
5. The UI reported `saved` and “Saved and independently verified.”
6. A separate filesystem read found the leading comment intact and `multi_agent = false`.
7. The resulting file SHA-256 was `71d44b2cdc4a87d07b33eb5d6353a1d0c7e09bcb4768f7b7da1a3d0ec8d45dc4`.
8. The built semantic diff displayed `true → false`.

## Evidence files

- [`desktop-all-settings.png`](../assets/captures/desktop-all-settings.png)
- [`desktop-verified-diff.png`](../assets/captures/desktop-verified-diff.png)

These captures prove the focused packaged-desktop flow from the unpacked Squirrel staging output. They do not prove a completed installer execution, public deployment, updater, every configuration source, every control family, or the full universal-feature inventory.
