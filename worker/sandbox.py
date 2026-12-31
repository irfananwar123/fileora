"""Sandboxed per-job directories and upload validation.

Every job gets a unique directory, strict magic-byte checks and guaranteed
cleanup. CLI engines always run with a timeout inside this directory.
"""

from __future__ import annotations

import shutil
import subprocess
import uuid
from pathlib import Path

ALLOWED_MAGIC: dict[str, tuple[bytes, ...]] = {
    ".pdf": (b"%PDF",),
    ".png": (b"\x89PNG\r\n\x1a\n",),
    ".jpg": (b"\xff\xd8\xff",),
    ".jpeg": (b"\xff\xd8\xff",),
    ".webp": (b"RIFF",),
    ".xlsx": (b"PK",),
    ".docx": (b"PK",),
    ".pptx": (b"PK",),
    ".zip": (b"PK",),
    ".csv": (),
    ".txt": (),
    ".md": (),
    ".html": (),
    ".dxf": (),
    ".tif": (b"II*\x00", b"MM\x00*"),
    ".tiff": (b"II*\x00", b"MM\x00*"),
    ".bmp": (b"BM",),
}


def safe_name(name: str) -> str:
    base = Path(str(name or "file")).name
    cleaned = "".join(ch for ch in base if ch.isalnum() or ch in "._- ").strip() or "file"
    return cleaned[:120]


def validate_bytes(name: str, data: bytes) -> str | None:
    if not data:
        return f"{name}: the file is empty."
    extension = Path(name).suffix.lower()
    signatures = ALLOWED_MAGIC.get(extension)
    if signatures is None:
        return f"{name}: unsupported file type ({extension or 'no extension'})."
    if signatures and not any(data.startswith(signature) for signature in signatures):
        return f"{name}: the contents do not match the {extension} extension."
    return None


class Sandbox:
    """A unique directory for one job; always removed by the caller."""

    def __init__(self, root: Path):
        self.path = Path(root) / f"job_{uuid.uuid4().hex}"
        self.path.mkdir(parents=True, exist_ok=False)

    def write(self, filename: str, data: bytes) -> Path:
        target = self.path / safe_name(filename)
        target.write_bytes(data)
        return target

    def run(self, args: list[str], timeout: int = 60) -> subprocess.CompletedProcess:
        """Run a CLI engine with a hard timeout and captured output."""
        return subprocess.run(
            args,
            cwd=self.path,
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )

    def cleanup(self) -> None:
        shutil.rmtree(self.path, ignore_errors=True)
