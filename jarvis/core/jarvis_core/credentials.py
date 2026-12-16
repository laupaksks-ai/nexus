"""Credenciales en el almacén seguro del sistema operativo.

En Windows ``keyring`` usa el **Administrador de credenciales** (DPAPI). Si el
sistema sólo ofrece un backend inseguro (texto plano) o ninguno, JARVIS se niega a
guardar la clave: el usuario puede usar la variable de entorno ``ANTHROPIC_API_KEY``.

Las claves nunca se registran en logs ni se devuelven por la API.
"""

from __future__ import annotations

import logging
import os
from dataclasses import dataclass
from typing import Literal

import keyring
import keyring.errors
from keyring.backend import KeyringBackend

log = logging.getLogger(__name__)

SERVICE = "JARVIS"
ANTHROPIC_KEY = "anthropic_api_key"
ANTHROPIC_ENV = "ANTHROPIC_API_KEY"

# Backends que guardan en claro o no guardan nada.
_INSECURE_BACKENDS = {
    "keyring.backends.fail.Keyring",
    "keyring.backends.null.Keyring",
    "keyrings.alt.file.PlaintextKeyring",
    "keyrings.alt.file.EncryptedKeyring",  # cifrado con contraseña en archivo, no apto sin interacción
}


class CredentialStoreError(RuntimeError):
    pass


@dataclass(frozen=True)
class CredentialStatus:
    configured: bool
    source: Literal["secure_store", "environment"] | None
    secure_store: str | None  # nombre del backend seguro, si existe

    def as_dict(self) -> dict:
        return {"configured": self.configured, "source": self.source, "secure_store": self.secure_store}


class CredentialStore:
    def __init__(self, backend: KeyringBackend | None = None) -> None:
        self._backend = backend

    @property
    def backend(self) -> KeyringBackend:
        return self._backend or keyring.get_keyring()

    def secure_backend_name(self) -> str | None:
        backend = self.backend
        name = f"{type(backend).__module__}.{type(backend).__name__}"
        if name in _INSECURE_BACKENDS or getattr(backend, "priority", 0) <= 0:
            return None
        # chainer: seguro si alguno de sus backends lo es
        return getattr(backend, "name", None) or name

    def _require_secure(self) -> KeyringBackend:
        if self.secure_backend_name() is None:
            raise CredentialStoreError(
                "No hay un almacén de credenciales seguro disponible. "
                f"Define la variable de entorno {ANTHROPIC_ENV} en su lugar."
            )
        return self.backend

    def get_anthropic_key(self) -> str | None:
        """Devuelve la clave (almacén seguro primero, luego entorno)."""
        if self.secure_backend_name() is not None:
            try:
                value = self.backend.get_password(SERVICE, ANTHROPIC_KEY)
            except keyring.errors.KeyringError as exc:
                log.warning("No se pudo leer el almacén de credenciales: %s", type(exc).__name__)
                value = None
            if value:
                return value
        env = os.environ.get(ANTHROPIC_ENV, "").strip()
        return env or None

    def status(self) -> CredentialStatus:
        secure = self.secure_backend_name()
        if secure is not None:
            try:
                if self.backend.get_password(SERVICE, ANTHROPIC_KEY):
                    return CredentialStatus(True, "secure_store", secure)
            except keyring.errors.KeyringError:
                pass
        if os.environ.get(ANTHROPIC_ENV, "").strip():
            return CredentialStatus(True, "environment", secure)
        return CredentialStatus(False, None, secure)

    def set_anthropic_key(self, value: str) -> None:
        value = value.strip()
        if not value or len(value) > 512 or any(c.isspace() for c in value):
            raise ValueError("Clave de API inválida")
        backend = self._require_secure()
        try:
            backend.set_password(SERVICE, ANTHROPIC_KEY, value)
        except keyring.errors.KeyringError as exc:
            raise CredentialStoreError(f"No se pudo guardar la clave: {type(exc).__name__}") from exc

    def delete_anthropic_key(self) -> bool:
        backend = self._require_secure()
        try:
            backend.delete_password(SERVICE, ANTHROPIC_KEY)
            return True
        except keyring.errors.PasswordDeleteError:
            return False
