"""Build the appearance-only Windows release from an explicit file list."""

import argparse
import json
from pathlib import Path
import re
import tempfile
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

from build_payload import ASSET_KEYS, DEFAULT_MAX_DIM, build_payload


ROOT = Path(__file__).resolve().parents[1]
VERSION = "0.1.0-rc3"
FILES = (
    "LICENSE",
    "THIRD_PARTY_NOTICES.md",
    "README.md",
    "CHANGELOG.md",
    "assets/workshop.ico",
    "docs/screenshots/workshop-rc3.png",
    "references/theme-schema.md",
    "engine/core.js",
    "engine/workshop.js",
    "scripts/build_payload.py",
    "scripts/package_release.py",
    "scripts/install-win.ps1",
    "scripts/uninstall.js",
)


def release_themes() -> dict:
    branded = ROOT / "themes/release-themes.json"
    source = json.loads((ROOT / "themes/themes.json").read_text(encoding="utf-8"))
    if not branded.is_file():
        return source
    themes = json.loads(branded.read_text(encoding="utf-8"))
    for name, original in source.items():
        # Retain names and palettes referenced by older settings. The public
        # package uses its own backgrounds and contains no legacy media.
        compatible = dict(original)
        for key in ASSET_KEYS:
            compatible[key] = ""
        compatible.update(isOrnament=False, concept="兼容旧配色 · 可搭配你自己的壁纸")
        themes.setdefault(name, compatible)
    return themes


def add_file(archive: ZipFile, name: str, payload: bytes) -> None:
    artifact = ZipInfo(name)
    artifact.compress_type = ZIP_DEFLATED
    artifact.external_attr = 0o644 << 16
    archive.writestr(artifact, payload)


def package(output: Path) -> None:
    themes = release_themes()
    for name, preset in themes.items():
        if any(preset.get(key) for key in ASSET_KEYS):
            raise ValueError(f"Review and explicitly package media before distributing theme {name!r}.")
    with tempfile.TemporaryDirectory(prefix="agy-theme-release-") as work:
        stage = Path(work)
        themes_path = stage / "themes.json"
        themes_path.write_text(json.dumps(themes, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        payload = stage / "theme_payload.js"
        build_payload(themes_path, ROOT / "engine/core.js", payload, DEFAULT_MAX_DIM)
        files = [(name, ROOT / name) for name in FILES]
        files.extend(
            (file.relative_to(ROOT).as_posix(), file)
            for file in sorted((ROOT / "daemon").glob("*.js"))
        )
        files.extend([("themes/themes.json", themes_path), ("dist/theme_payload.js", payload)])
        for name, file in files:
            if not file.is_file():
                raise FileNotFoundError(f"Cannot package {name!r}: file missing")
        output.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=output.parent, suffix=".zip", delete=False) as file:
            pending = Path(file.name)
        try:
            with ZipFile(pending, "w") as archive:
                for name, file in sorted(files):
                    add_file(archive, name, file.read_bytes())
            pending.replace(output)
        finally:
            pending.unlink(missing_ok=True)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path)
    parser.add_argument("--version", default=VERSION)
    args = parser.parse_args()
    if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+(?:-[a-z0-9.-]+)?", args.version):
        parser.error("version must use a version number such as 0.1.0")
    output = args.out or ROOT / "dist" / f"Ludapao-Theme-Workshop-{args.version}-Windows.zip"
    package(output)
    print(output.resolve())


if __name__ == "__main__":
    main()
