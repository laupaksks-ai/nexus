# -*- mode: python ; coding: utf-8 -*-
# Empaqueta JARVIS CORE en una carpeta (onedir) para el instalador de Windows.
#   cd jarvis/core && pyinstaller --noconfirm packaging/jarvis-core.spec
# Resultado: dist/jarvis-core/jarvis-core(.exe). Los modelos de Whisper y de
# embeddings NO se incluyen: se descargan la primera vez que se usan.
import sys
from pathlib import Path

from PyInstaller.utils.hooks import collect_all

datas, binaries, hiddenimports = [], [], []

# Paquetes con importaciones dinámicas, datos o bibliotecas nativas.
for pkg in ("uvicorn", "faster_whisper", "ctranslate2", "fastembed", "onnxruntime", "tokenizers",
            "anthropic", "keyring", "mss", "send2trash", "jsonschema", "jsonschema_specifications"):
    d, b, h = collect_all(pkg)
    datas += d
    binaries += b
    hiddenimports += h

# Módulos propios: se recorren a mano (con la instalación editable, PyInstaller no los ve).
ROOT = Path(SPECPATH).parent
hiddenimports += [
    ".".join(f.relative_to(ROOT).with_suffix("").parts).removesuffix(".__init__")
    for f in (ROOT / "jarvis_core").rglob("*.py")
]
if sys.platform == "win32":
    hiddenimports += ["keyring.backends.Windows", "pycaw", "comtypes", "comtypes.stream"]

a = Analysis(
    ["entry.py"],
    pathex=[str(ROOT)],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    excludes=["tkinter", "matplotlib", "pytest", "IPython"],
    noarchive=False,
)
pyz = PYZ(a.pure)
exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="jarvis-core",
    console=True,  # la app lo lanza oculto (windowsHide) y lee su salida de errores
    upx=False,
)
coll = COLLECT(exe, a.binaries, a.datas, strip=False, upx=False, name="jarvis-core")
