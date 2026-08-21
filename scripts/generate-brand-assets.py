from __future__ import annotations

import hashlib
import json
from pathlib import Path

from PIL import Image


ROOT = Path(__file__).resolve().parents[1]
MASTER = ROOT / "social-preview.png"
SERVED = ROOT / "public" / "social-preview.png"
PUBLIC_MARK = ROOT / "public" / "app-mark.png"
UI_MARK = ROOT / "packages" / "ui" / "src" / "app-mark.png"
DESKTOP_ASSETS = ROOT / "desktop" / "assets"
DESKTOP_MARK = DESKTOP_ASSETS / "app-mark.png"
DESKTOP_ICON = DESKTOP_ASSETS / "codex-config-studio.ico"
MANIFEST = ROOT / "assets" / "brand-manifest.json"


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main() -> None:
    if not MASTER.is_file():
        raise SystemExit(f"Brand master is missing: {MASTER}")
    DESKTOP_ASSETS.mkdir(parents=True, exist_ok=True)
    MANIFEST.parent.mkdir(parents=True, exist_ok=True)
    SERVED.parent.mkdir(parents=True, exist_ok=True)

    master_bytes = MASTER.read_bytes()
    SERVED.write_bytes(master_bytes)
    if digest(MASTER) != digest(SERVED):
        raise SystemExit("The root and served social previews are not byte-identical.")

    with Image.open(MASTER) as source:
        source.load()
        if source.size != (1280, 640):
            raise SystemExit(f"Expected a 1280x640 social master, got {source.size}.")
        mark = source.crop((640, 0, 1280, 640)).convert("RGBA").resize((512, 512), Image.Resampling.LANCZOS)
        mark.save(PUBLIC_MARK, format="PNG", optimize=True)
        mark.save(UI_MARK, format="PNG", optimize=True)
        mark.save(DESKTOP_MARK, format="PNG", optimize=True)
        mark.save(DESKTOP_ICON, format="ICO", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])

    with Image.open(DESKTOP_ICON) as icon:
        if icon.format != "ICO":
            raise SystemExit("The generated desktop icon is not an ICO container.")

    files = [MASTER, SERVED, PUBLIC_MARK, UI_MARK, DESKTOP_MARK, DESKTOP_ICON]
    manifest = {
        "schemaVersion": 1,
        "source": MASTER.relative_to(ROOT).as_posix(),
        "socialCopiesByteIdentical": digest(MASTER) == digest(SERVED),
        "files": [
            {
                "path": path.relative_to(ROOT).as_posix(),
                "bytes": path.stat().st_size,
                "sha256": digest(path),
            }
            for path in files
        ],
    }
    MANIFEST.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(manifest, separators=(",", ":")))


if __name__ == "__main__":
    main()
