"""Create or promote a platform administrator (first-run setup, run from a trusted shell)."""
from __future__ import annotations

import uuid

from sqlalchemy import func, select

from app.core.exceptions import AppError
from app.core.security import hash_password, utcnow, validate_password_strength
from app.database.session import DbContext, db_session
from app.modules.audit import service as audit
from app.modules.auth.models import User

PLATFORM_ROLE_CODES = ("super_admin", "support_admin")


def create_platform_admin(email: str, password: str, full_name: str, role: str = "super_admin") -> uuid.UUID:
    if role not in PLATFORM_ROLE_CODES:
        raise AppError("Unknown platform role.", code="invalid_role", status_code=422)
    problems = validate_password_strength(password)
    if problems:
        raise AppError("Password is too weak: " + "; ".join(problems), code="weak_password", status_code=422)
    email = email.strip().lower()
    with db_session(DbContext(platform=True)) as db:
        user = db.scalars(select(User).where(func.lower(User.email) == email)).first()
        now = utcnow()
        if user is None:
            user = User(email=email, full_name=full_name.strip(), status="active", email_verified_at=now)
            db.add(user)
        user.platform_role = role
        user.password_hash = hash_password(password)
        user.password_changed_at = now
        user.status = "active"
        # A password reset from the trusted shell also lifts a lockout from earlier failed attempts.
        user.failed_login_count = 0
        user.locked_until = None
        db.flush()
        audit.record(db, action="platform.admin_bootstrapped", module="platform", user_id=user.id,
                     entity_type="user", entity_id=user.id, new_values={"platform_role": role})
        return user.id
