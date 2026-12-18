"""Runtime configuration read from environment variables.

No secret has a usable default in production: ``JWT_SECRET_KEY`` and
``DATA_ENCRYPTION_KEY`` must be set whenever ``ENVIRONMENT`` is ``production``.
"""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from functools import lru_cache


def _bool(name: str, default: bool) -> bool:
    raw = os.environ.get(name)
    if raw is None or raw.strip() == "":
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def _int(name: str, default: int) -> int:
    raw = os.environ.get(name, "").strip()
    return int(raw) if raw else default


def _list(name: str, default: list[str]) -> list[str]:
    raw = os.environ.get(name, "").strip()
    if not raw:
        return default
    return [item.strip() for item in raw.split(",") if item.strip()]


def normalize_database_url(url: str) -> str:
    """Render and Heroku hand out ``postgres://`` URLs; SQLAlchemy needs a driver."""
    if not url:
        return url
    if url.startswith("postgres://"):
        url = "postgresql://" + url[len("postgres://"):]
    if url.startswith("postgresql://"):
        url = "postgresql+psycopg://" + url[len("postgresql://"):]
    return url


_DEV_JWT_SECRET = "dev-only-insecure-jwt-secret-change-me-0123456789"
_DEV_ENCRYPTION_KEY = "ZGV2LW9ubHktaW5zZWN1cmUtZW5jcnlwdGlvbi1rZXk="  # base64("dev-only-insecure-encryption-key")


@dataclass(frozen=True)
class Settings:
    environment: str = "development"
    database_url: str = ""
    migration_database_url: str = ""
    db_app_role: str = "echoai_app"
    db_pool_size: int = 5
    db_max_overflow: int = 10

    jwt_secret_key: str = _DEV_JWT_SECRET
    jwt_algorithm: str = "HS256"
    jwt_issuer: str = "echoai"
    access_token_expire_minutes: int = 15
    refresh_token_expire_days: int = 14
    session_idle_timeout_minutes: int = 60 * 12

    max_failed_logins: int = 5
    lockout_minutes: int = 15

    frontend_url: str = "http://127.0.0.1:3000"
    allowed_origins: list[str] = field(default_factory=lambda: ["http://127.0.0.1:3000", "http://localhost:3000"])
    cookie_secure: bool = False
    cookie_samesite: str = "lax"
    cookie_domain: str | None = None

    data_encryption_key: str = _DEV_ENCRYPTION_KEY

    redis_url: str = ""

    storage_backend: str = "local"  # local | s3
    storage_local_root: str = ""
    storage_endpoint: str = ""
    storage_bucket: str = ""
    storage_access_key: str = ""
    storage_secret_key: str = ""
    storage_region: str = "auto"
    signed_url_ttl_seconds: int = 300
    max_upload_mb: int = 50

    smtp_host: str = ""
    smtp_port: int = 587
    smtp_username: str = ""
    smtp_password: str = ""
    smtp_from: str = "no-reply@echoai.local"

    razorpay_key_id: str = ""
    razorpay_key_secret: str = ""
    razorpay_webhook_secret: str = ""

    rate_limit_login_per_minute: int = 10
    rate_limit_default_per_minute: int = 600

    legacy_api_mode: str = "compat"  # compat | blocked

    @property
    def multi_tenant_enabled(self) -> bool:
        return bool(self.database_url)

    @property
    def is_production(self) -> bool:
        return self.environment.lower() == "production"

    def validate(self) -> None:
        if not self.is_production:
            return
        problems = []
        if self.jwt_secret_key == _DEV_JWT_SECRET or len(self.jwt_secret_key) < 32:
            problems.append("JWT_SECRET_KEY must be set to a random value of at least 32 characters")
        if self.data_encryption_key == _DEV_ENCRYPTION_KEY:
            problems.append("DATA_ENCRYPTION_KEY must be set (base64, 32 bytes)")
        if not self.cookie_secure:
            problems.append("COOKIE_SECURE must be true in production")
        if "*" in self.allowed_origins:
            problems.append("ALLOWED_ORIGINS must list explicit origins in production")
        if problems:
            raise RuntimeError("Invalid production configuration: " + "; ".join(problems))


def load_settings() -> Settings:
    frontend_url = os.environ.get("FRONTEND_URL", "http://127.0.0.1:3000").rstrip("/")
    database_url = normalize_database_url(os.environ.get("DATABASE_URL", "").strip())
    settings = Settings(
        environment=os.environ.get("ENVIRONMENT", "development"),
        database_url=database_url,
        migration_database_url=normalize_database_url(os.environ.get("MIGRATION_DATABASE_URL", "").strip()) or database_url,
        db_app_role=os.environ.get("DB_APP_ROLE", "echoai_app").strip(),
        db_pool_size=_int("DB_POOL_SIZE", 5),
        db_max_overflow=_int("DB_MAX_OVERFLOW", 10),
        jwt_secret_key=os.environ.get("JWT_SECRET_KEY", _DEV_JWT_SECRET),
        access_token_expire_minutes=_int("ACCESS_TOKEN_EXPIRE_MINUTES", 15),
        refresh_token_expire_days=_int("REFRESH_TOKEN_EXPIRE_DAYS", 14),
        session_idle_timeout_minutes=_int("SESSION_IDLE_TIMEOUT_MINUTES", 60 * 12),
        max_failed_logins=_int("MAX_FAILED_LOGINS", 5),
        lockout_minutes=_int("LOCKOUT_MINUTES", 15),
        frontend_url=frontend_url,
        allowed_origins=_list("ALLOWED_ORIGINS", [frontend_url, "http://localhost:3000", "http://127.0.0.1:3000"]),
        cookie_secure=_bool("COOKIE_SECURE", False),
        cookie_samesite=os.environ.get("COOKIE_SAMESITE", "lax").lower(),
        cookie_domain=os.environ.get("COOKIE_DOMAIN") or None,
        data_encryption_key=os.environ.get("DATA_ENCRYPTION_KEY", _DEV_ENCRYPTION_KEY),
        redis_url=os.environ.get("REDIS_URL", ""),
        storage_backend=os.environ.get("STORAGE_BACKEND", "s3" if os.environ.get("STORAGE_BUCKET") else "local"),
        storage_local_root=os.environ.get("STORAGE_LOCAL_ROOT", ""),
        storage_endpoint=os.environ.get("STORAGE_ENDPOINT", ""),
        storage_bucket=os.environ.get("STORAGE_BUCKET", ""),
        storage_access_key=os.environ.get("STORAGE_ACCESS_KEY", ""),
        storage_secret_key=os.environ.get("STORAGE_SECRET_KEY", ""),
        storage_region=os.environ.get("STORAGE_REGION", "auto"),
        signed_url_ttl_seconds=_int("SIGNED_URL_TTL_SECONDS", 300),
        max_upload_mb=_int("MAX_UPLOAD_MB", 50),
        smtp_host=os.environ.get("SMTP_HOST", ""),
        smtp_port=_int("SMTP_PORT", 587),
        smtp_username=os.environ.get("SMTP_USERNAME", ""),
        smtp_password=os.environ.get("SMTP_PASSWORD", ""),
        smtp_from=os.environ.get("SMTP_FROM", "no-reply@echoai.local"),
        razorpay_key_id=os.environ.get("RAZORPAY_KEY_ID", ""),
        razorpay_key_secret=os.environ.get("RAZORPAY_KEY_SECRET", ""),
        razorpay_webhook_secret=os.environ.get("RAZORPAY_WEBHOOK_SECRET", ""),
        rate_limit_login_per_minute=_int("RATE_LIMIT_LOGIN_PER_MINUTE", 10),
        rate_limit_default_per_minute=_int("RATE_LIMIT_DEFAULT_PER_MINUTE", 600),
        legacy_api_mode=os.environ.get("LEGACY_API_MODE", "compat").lower(),
    )
    settings.validate()
    return settings


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return load_settings()


def reset_settings_cache() -> None:
    get_settings.cache_clear()
