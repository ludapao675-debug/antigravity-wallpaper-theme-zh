#!/usr/bin/env python3
"""
Compile themes/themes.json + engine/core.js into dist/theme_payload.js.
Stages file-backed wallpapers on the local media server. Small ornaments and
avatars stay embedded in the theme script.
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import io
import json
import mimetypes
import sys
import tempfile
import urllib.parse
from pathlib import Path

ASSET_KEYS = ("wallpaper", "sticker", "cornerSvg", "userAvatar", "agentAvatar")
AVATAR_KEYS = {"userAvatar", "agentAvatar"}
AVATAR_MAX_DIM = 256
PLACEHOLDER = "/*__THEMES_PLACEHOLDER__*/{}"
DEFAULT_MAX_DIM = 2560
WEBP_QUALITY = 88
WALLPAPER_EXTENSIONS = {"image/webp": ".webp", "image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif"}


def encode_svg(svg_path: Path) -> str:
    svg_text = svg_path.read_text(encoding="utf-8")
    return "data:image/svg+xml," + urllib.parse.quote(svg_text)


def encode_raster(img_path: Path, max_dim: int) -> str:
    try:
        from PIL import Image, ImageOps
    except ImportError:
        raw = img_path.read_bytes()
        mime, _ = mimetypes.guess_type(str(img_path))
        if not mime:
            mime = "image/png"
        if len(raw) > 2 * 1024 * 1024:
            print(
                f"[build_payload] Warning: Pillow not installed; embedding raw {img_path.name} "
                f"({len(raw) // 1024} KB). Install Pillow to auto-compress to 2K WebP.",
                file=sys.stderr,
            )
        return f"data:{mime};base64,{base64.b64encode(raw).decode('ascii')}"

    with Image.open(img_path) as img:
        img = ImageOps.exif_transpose(img)
        has_alpha = img.mode in ("RGBA", "LA", "PA") or (
            img.mode == "P" and "transparency" in img.info
        )
        img = img.convert("RGBA" if has_alpha else "RGB")

        w, h = img.size
        longest = max(w, h)
        if max_dim > 0 and longest > max_dim:
            scale = max_dim / float(longest)
            new_size = (max(1, int(round(w * scale))), max(1, int(round(h * scale))))
            resample = getattr(getattr(Image, "Resampling", Image), "LANCZOS")
            img = img.resize(new_size, resample)

        # Keep existing small WebP bytes untouched if already within budget and not resized.
        if img_path.suffix.lower() == ".webp" and longest <= max_dim:
            raw = img_path.read_bytes()
            if len(raw) <= 1.2 * 1024 * 1024:
                return f"data:image/webp;base64,{base64.b64encode(raw).decode('ascii')}"

        buf = io.BytesIO()
        img.save(buf, format="WEBP", quality=WEBP_QUALITY, method=4)
        encoded = base64.b64encode(buf.getvalue()).decode("ascii")
        return f"data:image/webp;base64,{encoded}"


def resolve_asset_value(value: object, themes_dir: Path, max_dim: int) -> object:
    if not isinstance(value, str):
        return value
    trimmed = value.strip()
    if (
        not trimmed
        or trimmed.startswith("data:")
        or trimmed.startswith("http://")
        or trimmed.startswith("https://")
    ):
        return trimmed

    asset_path = Path(trimmed)
    if not asset_path.is_absolute():
        asset_path = (themes_dir / asset_path).resolve()
    if not asset_path.is_file():
        raise FileNotFoundError(f"Theme asset not found: {trimmed} (resolved: {asset_path})")

    if asset_path.suffix.lower() == ".svg":
        return encode_svg(asset_path)
    return encode_raster(asset_path, max_dim)


def stage_wallpaper(value: object, original: object, output: Path) -> object:
    if not isinstance(original, str) or not original or original.startswith(("data:", "http://", "https://")):
        return value
    if not isinstance(value, str):
        return value
    header, delimiter, encoded = value.partition(",")
    mime = header.removeprefix("data:").removesuffix(";base64")
    extension = WALLPAPER_EXTENSIONS.get(mime)
    if not delimiter or not header.endswith(";base64") or not extension:
        return value
    image = base64.b64decode(encoded, validate=True)
    name = f"wallpaper-{hashlib.sha256(image).hexdigest()[:16]}{extension}"
    assets = output.parent / "assets"
    assets.mkdir(parents=True, exist_ok=True)
    target = assets / name
    if not target.is_file() or target.read_bytes() != image:
        with tempfile.NamedTemporaryFile(dir=assets, delete=False) as stream:
            temporary = Path(stream.name)
            stream.write(image)
        try:
            temporary.replace(target)
        finally:
            temporary.unlink(missing_ok=True)
    return f"agy-asset:{name}"


def build_payload(
    themes_path: Path,
    engine_path: Path,
    out_path: Path,
    max_dim: int,
    include_effort_slider: bool = False,
) -> None:
    if not themes_path.is_file():
        raise FileNotFoundError(f"themes.json not found: {themes_path}")
    if not engine_path.is_file():
        raise FileNotFoundError(f"core.js not found: {engine_path}")

    themes_raw = json.loads(themes_path.read_text(encoding="utf-8"))
    if not isinstance(themes_raw, dict) or not themes_raw:
        raise ValueError("themes.json must be a non-empty JSON object keyed by theme name.")

    themes_dir = themes_path.parent
    resolved_themes: dict[str, dict] = {}
    for name, cfg in themes_raw.items():
        if not isinstance(cfg, dict):
            raise ValueError(f"Theme '{name}' must be a JSON object.")
        copied = dict(cfg)
        for key in ASSET_KEYS:
            if key in copied:
                target_dim = min(max_dim, AVATAR_MAX_DIM) if key in AVATAR_KEYS else max_dim
                original = copied[key]
                resolved = resolve_asset_value(original, themes_dir, target_dim)
                copied[key] = stage_wallpaper(resolved, original, out_path) if key == "wallpaper" else resolved
        resolved_themes[name] = copied

    engine_src = engine_path.read_text(encoding="utf-8")
    count = engine_src.count(PLACEHOLDER)
    if count != 1:
        raise ValueError(
            f"Expected exactly 1 '{PLACEHOLDER}' placeholder in {engine_path}, found {count}."
        )

    themes_json = json.dumps(resolved_themes, ensure_ascii=False)
    compiled = engine_src.replace(PLACEHOLDER, themes_json, 1)

    workshop = engine_path.with_name("workshop.js")
    if workshop.is_file():
        compiled = workshop.read_text(encoding="utf-8") + "\n;\n" + compiled

    addons_loaded: list[str] = []
    if include_effort_slider:
        addons_dir = engine_path.parent / "addons"
        core_addon = addons_dir / "effort_slider_core.js"
        coexist_addon = addons_dir / "effort_slider_coexist.js"
        boot_addon = addons_dir / "effort_slider_boot.js"
        if core_addon.is_file() and coexist_addon.is_file() and boot_addon.is_file():
            # 在 IIFE 内加载并禁用 upstream 自动启动，交由带节流的 coexist 控制器托管以保证热重载幂等
            addon_bundle = "\n;\n".join(
                [
                    "(() => { try { window.__agCodexEffortSliderDisableAutoBoot = true; } catch (_) {} })();",
                    core_addon.read_text(encoding="utf-8"),
                    coexist_addon.read_text(encoding="utf-8"),
                    boot_addon.read_text(encoding="utf-8"),
                ]
            )
            compiled = compiled.rstrip() + "\n;\n" + addon_bundle + "\n"
            addons_loaded.append("effort-slider")
        else:
            raise FileNotFoundError("The optional effort slider source is not included in this checkout.")

    out_path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", newline="\n", dir=out_path.parent, delete=False) as stream:
        temporary = Path(stream.name)
        stream.write(compiled)
    try:
        temporary.replace(out_path)
    finally:
        temporary.unlink(missing_ok=True)

    size_kb = out_path.stat().st_size / 1024.0
    addon_note = f", addons=[{', '.join(addons_loaded)}]" if addons_loaded else ""
    print(
        f"[build_payload] Built {out_path} ({size_kb:.1f} KB{addon_note}) with {len(resolved_themes)} theme(s): "
        + ", ".join(resolved_themes.keys())
    )


def main() -> int:
    repo_root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(description="Compile themes.json + engine/core.js -> dist/theme_payload.js")
    parser.add_argument("--themes", type=Path, default=repo_root / "themes" / "themes.json")
    parser.add_argument("--engine", type=Path, default=repo_root / "engine" / "core.js")
    parser.add_argument("--out", type=Path, default=repo_root / "dist" / "theme_payload.js")
    parser.add_argument("--max-dim", type=int, default=DEFAULT_MAX_DIM)
    addon = parser.add_mutually_exclusive_group()
    addon.add_argument("--with-effort-slider", action="store_true", help="Include the optional effort slider")
    addon.add_argument("--no-effort-slider", action="store_true", help="Keep the default appearance-only bundle")
    args = parser.parse_args()

    build_payload(
        args.themes,
        args.engine,
        args.out,
        args.max_dim,
        include_effort_slider=args.with_effort_slider,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
