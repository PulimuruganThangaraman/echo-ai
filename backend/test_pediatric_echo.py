"""Pediatric and Adult report persistence. Run: python test_pediatric_echo.py (works on a temporary copy of echo.db)."""
import json
import os
import shutil
import tempfile
from unittest.mock import MagicMock

_tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
os.environ['DB_PATH'] = os.path.join(_tmp.name, 'test.db')
os.environ['UPLOADS_DIR'] = os.path.join(_tmp.name, 'uploads')

shutil.copy2(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'echo.db'), os.environ['DB_PATH'])

import main  # noqa: E402

TYPE = 'Pediatric Echo'


def payload(report_type, scan_id, findings, **extra):
    return {'patient_id': 1, 'scan_id': scan_id, 'visit_id': 1, 'scan_type': report_type, 'report_title': 'R',
            'findings': json.dumps(findings), 'conclusion': '', 'status': 'In Progress', 'data': findings,
            'role': 'Doctor', **extra}


def run(report_type):
    main.init_db()
    conn = main.get_db()
    cur = conn.cursor()
    cur.execute('INSERT INTO scans (patient_id, scan_type, visit_id) VALUES (1, ?, 990077)', (report_type,))
    scan_id = cur.lastrowid
    conn.commit()
    conn.close()
    req = MagicMock()
    req.headers = {}

    findings = {'pedSchemaVersion': 2, 'mpa': '1.4', 'pdTvE': '0.6', 'imageMeta': {'1': {'view': 'Subcostal'}}}
    report_id = main.create_report(payload(report_type, scan_id, findings), req)['data']['id']
    unlinked_id = main.create_report(payload(report_type, None, findings), req)['data']['id']

    rows = {r['id']: r for r in main.get_reports(patient_id=1, scan_type=report_type, registered_only=False)['data']}
    assert rows[report_id]['visit_id'] == 990077, 'visit must come from the linked scan'
    assert rows[unlinked_id]['visit_id'] is None
    assert json.loads(rows[report_id]['findings']) == findings

    # A cleared report must not keep old values.
    main.update_report(report_id, payload(report_type, scan_id, {'pedSchemaVersion': 2}), req)
    assert json.loads(main.get_report(report_id)['data']['findings']) == {'pedSchemaVersion': 2}

    # Selecting Report Done = Completed without finalizing must keep status In Progress and allow further edits.
    unfinalized = {'pedSchemaVersion': 2, 'reportDone': 'Completed', 'isFinalized': False}
    res_unfinalized = main.update_report(report_id, payload(report_type, scan_id, unfinalized, status='Completed'), req)
    assert res_unfinalized['data']['status'] == 'In Progress', f"Expected In Progress, got {res_unfinalized['data']['status']}"
    assert not main._is_report_finalized(res_unfinalized['data'])

    # Explicit finalization by Doctor sets Completed and locks against further edits.
    finalized_payload = {'pedSchemaVersion': 2, 'reportDone': 'Completed', 'isFinalized': True, 'finalized': True}
    res_finalized = main.update_report(report_id, payload(report_type, scan_id, finalized_payload, is_finalized=True), req)
    assert res_finalized['data']['status'] == 'Completed'
    assert main._is_report_finalized(res_finalized['data'])
    try:
        main.update_report(report_id, payload(report_type, scan_id, finalized_payload), req)
        raise AssertionError('Expected 403 when updating finalized report')
    except main.HTTPException as exc:
        assert exc.status_code == 403

    # Both query variants must work.
    main.get_reports(patient_id=None, scan_type=None, registered_only=True)
    print(f'{report_type} backend tests passed')


if __name__ == '__main__':
    run('Pediatric Echo')
    run('Adult Echo')
    run('Fetal Echo')
