"""Echo AI multi-tenant platform package.

The legacy single-tenant API lives in ``backend/main.py`` and keeps working
unchanged when ``DATABASE_URL`` is not set. When it is set, ``main.py`` calls
:func:`app.integration.install_multitenant`, which mounts the versioned
``/api/v1`` API and routes the legacy ``/api/*`` paths through the
tenant-aware compatibility layer.
"""
