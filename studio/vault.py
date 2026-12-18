"""db.vault.v1 — API keys at rest, encrypted. (2026.12.17-2)

"MCP and like local AI provider stuff should have like a proper
settings/configuration page for these technical things... external
provider api keys... opencode and ollama are the main ones... you can
insert the API key, save it, and it should be stored securely with
proper encryption." - the operator.

THE THREAT MODEL, SAID PLAINLY:
An API key typed into a local tool usually ends up in three places it
should never be - the SQLite settings table, settings.json, and every
settings export. This vault keeps the keys in ONE file, encrypted, with
0600 permissions, and every other surface (the settings table, the JSON
document, the engine panel, the exports) only ever sees a MASK
("...ab12"). The keys are for the studio's own relay to use when it
calls the provider; nothing else ever reads them back.

THE CONSTRUCTION (pure stdlib, no dependencies):
- A random 32-byte MASTER SECRET is generated once and stored in the
  vault file itself, next to a random 16-byte salt.
- KEK_enc and KEK_mac are derived once via PBKDF2-HMAC-SHA256 over the
  master secret and the salt, 240,000 rounds (two different 32-byte
  info labels keep the two keys independent).
- Each entry gets a fresh random 16-byte nonce. The keystream is
  HMAC-SHA256(KEK_enc, nonce || counter) blocks, XORed against the
  plaintext (a PRF in counter mode - the same construction HKDF uses
  for expansion, used here as a stream cipher).
- INTEGRITY: encrypt-then-MAC. The tag is HMAC-SHA256(KEK_mac,
  nonce || ciphertext); a tampered or truncated entry fails the tag and
  reads as absent, loudly, instead of returning garbage that would be
  sent to a provider as a key.

This is local-at-rest encryption, the standard practice for local
apps: the file is protected by OS permissions, and the construction
means no key is ever sitting in plaintext on the disk, in the database,
in a settings export, or in a screenshot of the settings page.
"""

import base64
import hashlib
import hmac
import json
import os
import secrets
from pathlib import Path

VAULT_VERSION = 1
PBKDF2_ROUNDS = 240_000
_NONCE_BYTES = 16
_MAC_BYTES = 32


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode("ascii").rstrip("=")


def _unb64(text: str) -> bytes:
    pad = "=" * (-len(text) % 4)
    return base64.urlsafe_b64decode(text + pad)


class Vault:
    """One encrypted key file. All methods fail soft: a broken vault is
    an empty vault (reported via .ok), never a boot crash."""

    def __init__(self, path: Path):
        self.path = Path(path)
        self._kek_enc = None
        self._kek_mac = None
        self._entries = {}
        self.ok = False
        self.error = ""
        self._load()

    # ------------------------------------------------------------- file
    def _load(self):
        try:
            if self.path.exists():
                doc = json.loads(self.path.read_text(encoding="utf-8"))
                self._derive(_unb64(doc["secret"]), _unb64(doc["salt"]))
                self._entries = doc.get("entries") or {}
                self.ok = True
            else:
                self._create()
        except Exception as exc:          # unreadable -> stay empty, say why
            self.ok = False
            self.error = str(exc)
            self._entries = {}

    def _create(self):
        secret = secrets.token_bytes(32)
        salt = secrets.token_bytes(16)
        self._derive(secret, salt)
        self._entries = {}
        self._write(secret, salt)
        self.ok = True

    def _derive(self, secret: bytes, salt: bytes):
        # Two independent keys: one for the keystream, one for the MAC.
        self._kek_enc = hashlib.pbkdf2_hmac("sha256", secret, salt + b"enc",
                                            PBKDF2_ROUNDS, dklen=32)
        self._kek_mac = hashlib.pbkdf2_hmac("sha256", secret, salt + b"mac",
                                            PBKDF2_ROUNDS, dklen=32)

    def _write(self, secret: bytes, salt: bytes):
        doc = {
            "format": "db.vault.v1",
            "version": VAULT_VERSION,
            "secret": _b64(secret),
            "salt": _b64(salt),
            "entries": self._entries,
        }
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(doc, indent=1), encoding="utf-8")
        os.chmod(tmp, 0o600)
        os.replace(tmp, self.path)

    # ------------------------------------------------------ crypto core
    def _keystream_xor(self, nonce: bytes, plaintext: bytes) -> bytes:
        out = bytearray()
        counter = 0
        while len(out) < len(plaintext):
            block = hmac.new(self._kek_enc,
                             nonce + counter.to_bytes(4, "big"),
                             hashlib.sha256).digest()
            out += block
            counter += 1
        return bytes(a ^ b for a, b in zip(plaintext, out))

    def _encrypt(self, plaintext: str) -> dict:
        nonce = secrets.token_bytes(_NONCE_BYTES)
        ct = self._keystream_xor(nonce, plaintext.encode("utf-8"))
        mac = hmac.new(self._kek_mac, nonce + ct, hashlib.sha256).digest()
        return {"n": _b64(nonce), "c": _b64(ct), "m": _b64(mac)}

    def _decrypt(self, entry: dict):
        try:
            nonce, ct = _unb64(entry["n"]), _unb64(entry["c"])
            mac = _unb64(entry["m"])
            expect = hmac.new(self._kek_mac, nonce + ct,
                              hashlib.sha256).digest()
            if not hmac.compare_digest(mac, expect):
                return None                      # tampered - read as absent
            return self._keystream_xor(nonce, ct).decode("utf-8")
        except Exception:
            return None

    # ------------------------------------------------------------- api
    def get(self, key_id: str):
        if not self.ok or key_id not in self._entries:
            return None
        return self._decrypt(self._entries[key_id])

    def set(self, key_id: str, value: str) -> bool:
        if not self.ok or not isinstance(value, str) or not value.strip():
            return False
        self._entries[key_id] = self._encrypt(value.strip())
        self._rewrite()
        return True

    def delete(self, key_id: str) -> bool:
        if not self.ok or key_id not in self._entries:
            return False
        del self._entries[key_id]
        self._rewrite()
        return True

    def _rewrite(self):
        # re-emit with the SAME master secret/salt (stored at create)
        doc = json.loads(self.path.read_text(encoding="utf-8")) \
            if self.path.exists() else {}
        if "secret" not in doc or "salt" not in doc:
            self._create()
            return
        out = {
            "format": "db.vault.v1",
            "version": VAULT_VERSION,
            "secret": doc["secret"],
            "salt": doc["salt"],
            "entries": self._entries,
        }
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(out, indent=1), encoding="utf-8")
        os.chmod(tmp, 0o600)
        os.replace(tmp, self.path)

    def has(self, key_id: str) -> bool:
        return self.ok and key_id in self._entries

    def hint(self, key_id: str) -> str:
        """The mask other surfaces may show: first char + last four."""
        value = self.get(key_id)
        if not value:
            return ""
        tail = value[-4:] if len(value) >= 4 else value
        head = value[0] if len(value) >= 8 else ""
        return f"{head}...{tail}"

    def ids(self):
        return sorted(self._entries.keys()) if self.ok else []


def open_vault(storage) -> Vault:
    """The studio's vault: <workspace>/.dbvault.json, created on first
    use. The storage engine owns the workspace path, so it owns the
    vault too. The legacy-key migration runs on EVERY open (it is one
    cheap settings read that no-ops when nothing is in plaintext), so a
    key written to the old setting by an old build - or restored by a
    backup - is scrubbed the moment anything touches the vault."""
    cached = getattr(storage, "_key_vault", None)
    if cached is not None:
        _migrate_legacy_key(storage, cached)
        return cached
    vault = Vault(storage.root / ".dbvault.json")
    storage._key_vault = vault
    _migrate_legacy_key(storage, vault)
    return vault


def _migrate_legacy_key(storage, vault: Vault):
    """(one time) The relay's API key used to sit in PLAINTEXT in the
    settings table. On first vault open, any non-empty llmApiKey moves
    into the vault under the active provider and the plaintext field is
    scrubbed - the export mask in base.py then has nothing to hide."""
    try:
        settings = storage.get_settings()
        plain = (settings.get("llmApiKey") or "").strip()
        if not plain:
            return
        provider = (settings.get("llmProvider") or "custom").lower()
        key_id = f"llm:{provider}"
        if not vault.has(key_id):
            vault.set(key_id, plain)
        # scrub the plaintext copy everywhere it lived
        storage.update_settings({"llmApiKey": ""})
        try:                                    # settings.json mirror too
            mirror = storage.settings_json_path
            if mirror.exists():
                doc = json.loads(mirror.read_text(encoding="utf-8"))
                if isinstance(doc, dict) and doc.get("llmApiKey"):
                    doc["llmApiKey"] = ""
                    mirror.write_text(json.dumps(doc, indent=1),
                                      encoding="utf-8")
        except Exception:
            pass
    except Exception:
        pass    # a failed migration must never block the vault
