"""Entrada del núcleo congelado con PyInstaller (equivale a ``python -m jarvis_core``)."""

import multiprocessing
import sys

from jarvis_core.__main__ import main

if __name__ == "__main__":
    multiprocessing.freeze_support()  # Windows: procesos hijos dentro del ejecutable
    sys.exit(main())
