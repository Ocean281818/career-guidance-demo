from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
import time
from collections import deque
from threading import Lock
from typing import Any

from .config import settings


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1)
    return f"scrypt${base64.urlsafe_b64encode(salt).decode()}${base64.urlsafe_b64encode(digest).decode()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        _, salt_text, digest_text = stored.split("$", 2)
        salt = base64.urlsafe_b64decode(salt_text.encode())
        expected = base64.urlsafe_b64decode(digest_text.encode())
        actual = hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1)
        return hmac.compare_digest(actual, expected)
    except (ValueError, TypeError):
        return False


def issue_token(user_id: int, role: str) -> str:
    payload = {"sub": user_id, "role": role, "exp": int(time.time()) + 60 * 60 * 24 * 7}
    encoded = base64.urlsafe_b64encode(json.dumps(payload, separators=(",", ":")).encode()).decode().rstrip("=")
    signature = hmac.new(settings.app_secret.encode(), encoded.encode(), hashlib.sha256).hexdigest()
    return f"{encoded}.{signature}"


def decode_token(token: str) -> dict[str, Any] | None:
    try:
        encoded, signature = token.split(".", 1)
        expected = hmac.new(settings.app_secret.encode(), encoded.encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(signature, expected):
            return None
        payload = json.loads(base64.urlsafe_b64decode((encoded + "===").encode()))
        if int(payload.get("exp", 0)) < int(time.time()):
            return None
        return payload
    except (ValueError, TypeError, json.JSONDecodeError):
        return None


def generate_invite_code() -> str:
    return "JX-" + "-".join(secrets.token_hex(3).upper() for _ in range(4))


def hash_invite_code(code: str) -> str:
    return hashlib.sha256(code.strip().upper().encode()).hexdigest()


def redact(text: str, max_length: int = 12000) -> str:
    return text[:max_length]


class AuthThrottle:
    """Cap password and invitation checks, including concurrent requests."""

    def __init__(self) -> None:
        self.lock = Lock()
        self.global_attempts: deque[float] = deque()
        self.attempts: dict[str, deque[float]] = {}

    def reserve(self, subject: str) -> bool:
        now = time.monotonic()
        with self.lock:
            while self.global_attempts and self.global_attempts[0] <= now - 60:
                self.global_attempts.popleft()
            for key, queue in list(self.attempts.items()):
                while queue and queue[0] <= now - 300:
                    queue.popleft()
                if not queue:
                    del self.attempts[key]
            queue = self.attempts.get(subject)
            if len(self.global_attempts) >= 90 or (queue is not None and len(queue) >= 8):
                return False
            self.global_attempts.append(now)
            self.attempts.setdefault(subject, deque()).append(now)
            return True

    def clear(self, subject: str) -> None:
        with self.lock:
            self.attempts.pop(subject, None)
