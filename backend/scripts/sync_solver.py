"""Copy solver package into backend/src for SAM packaging."""
from __future__ import annotations
import shutil
from pathlib import Path

root = Path(__file__).resolve().parents[2]
src = root / "solver" / "shaadi_solver"
dst = root / "backend" / "src" / "shaadi_solver"
if dst.exists():
    shutil.rmtree(dst)
shutil.copytree(src, dst)
print(f"Copied {src} -> {dst}")
