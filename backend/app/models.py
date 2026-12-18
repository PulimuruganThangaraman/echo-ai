"""Import every model so ``Base.metadata`` is complete (used by Alembic and tests)."""
from app.database.base import Base  # noqa: F401
from app.modules.audit.models import AuditLog, SecurityEvent  # noqa: F401
from app.modules.auth.models import (  # noqa: F401
    BranchMembership, EmailVerificationToken, LoginHistory, MembershipRole, PasswordResetToken, Permission,
    RefreshToken, Role, RolePermission, TenantMembership, User, UserInvitation, UserSession,
)
from app.modules.billing.models import (  # noqa: F401
    InvoiceItem, PatientInvoice, PatientPayment, Refund, ServiceCatalog, ServicePrice,
)
from app.modules.doctors.models import Doctor, DoctorSchedule  # noqa: F401
from app.modules.files.models import StoredFile  # noqa: F401
from app.modules.notifications.models import Notification, NotificationTemplate  # noqa: F401
from app.modules.patients.models import Patient, PatientConsent, PatientContact  # noqa: F401
from app.modules.platform.models import (  # noqa: F401
    Announcement, BackgroundJob, MigrationIdMap, MigrationQuarantine, MigrationRun, PlatformSetting, SavedQuery,
)
from app.modules.referrals.models import ReferralDoctor, ReferralInstitute  # noqa: F401
from app.modules.reports.models import (  # noqa: F401
    DisclaimerTemplate, ImpressionTemplate, MedicalReport, ReportApproval,
    ReportShareToken, ReportSignature, ReportTemplate, ReportVersion,
)
from app.modules.scans.models import (  # noqa: F401
    EchoScan, FetalEchoDetails, FetalEchoFetus, ScanMeasurement, ScanObservation, ScanReview, ScanVersion,
)
from app.modules.subscriptions.models import (  # noqa: F401
    FeatureFlag, PaymentWebhookEvent, PlanFeature, SubscriptionInvoice, SubscriptionPayment, SubscriptionPlan,
    TenantFeatureOverride, TenantSubscription, UsageCounter,
)
from app.modules.support.models import SupportAccessGrant, SupportMessage, SupportTicket  # noqa: F401
from app.modules.tenants.models import (  # noqa: F401
    Branch, CustomOption, Department, HospitalSettings, LookupOption, NumberingSequence, Tenant, TenantBranding,
    TenantDomain, ZScoreReference,
)
from app.modules.visits.models import Appointment, Visit  # noqa: F401

metadata = Base.metadata


def tenant_scoped_tables() -> list[str]:
    """Tables whose rows always belong to exactly one tenant (tenant_id NOT NULL)."""
    names = []
    for table in metadata.sorted_tables:
        col = table.c.get("tenant_id")
        if col is not None and not col.nullable:
            names.append(table.name)
    return names
