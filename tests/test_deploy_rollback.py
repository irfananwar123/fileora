"""Phase 2: health-gated deployments and automatic Render rollback."""

from __future__ import annotations

import importlib.util
import io
import json
import os
import sys
import unittest
import urllib.error
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from fileora.deployment import (  # noqa: E402
    DeploymentError,
    RenderApiClient,
    RenderApiError,
    check_health,
    deploy_with_health_rollback,
    validate_health_url,
)

HEALTH_OK = {"ok": True, "status": 200, "detail": "ok"}
HEALTH_BAD = {"ok": False, "status": 503, "detail": "HTTP 503"}
API_KEY = "render-api-key-do-not-print-12345"


class FakeResponse:
    def __init__(self, payload, status: int = 200):
        if isinstance(payload, (dict, list)):
            payload = json.dumps(payload)
        self._body = payload.encode("utf-8") if isinstance(payload, str) else payload
        self.status = status

    def read(self, *_args):
        return self._body

    def getcode(self):
        return self.status

    def __enter__(self):
        return self

    def __exit__(self, *_exc):
        return False


class FakeClock:
    def __init__(self):
        self.value = 0.0
        self.sleeps = []

    def now(self) -> float:
        return self.value

    def sleep(self, seconds: float) -> None:
        self.sleeps.append(seconds)
        self.value += seconds


class FakeRenderClient:
    def __init__(
        self,
        *,
        live_deploy=None,
        deploy_id: str = "dep-new",
        deploy_statuses=None,
        rollback_id: str = "dep-rollback",
        rollback_statuses=None,
        trigger_error=None,
        rollback_error=None,
        get_errors=None,
    ):
        self.service_id = "srv-test"
        self.live_deploy = live_deploy
        self.deploy_id = deploy_id
        self.rollback_id = rollback_id
        self.statuses = {
            deploy_id: list(deploy_statuses or ["queued", "live"]),
            rollback_id: list(rollback_statuses or ["queued", "live"]),
        }
        self._get_errors = {key: list(value) for key, value in (get_errors or {}).items()}
        self.trigger_error = trigger_error
        self.rollback_error = rollback_error
        self.live_calls = 0
        self.trigger_calls = []
        self.rollback_calls = []
        self.get_calls = []

    def latest_live_deploy(self):
        self.live_calls += 1
        return dict(self.live_deploy) if self.live_deploy else None

    def trigger_deploy(self, *, commit_id=None, clear_cache=False):
        self.trigger_calls.append({"commit_id": commit_id, "clear_cache": clear_cache})
        if self.trigger_error:
            raise self.trigger_error
        return {"id": self.deploy_id, "status": "created"}

    def get_deploy(self, deploy_id: str):
        self.get_calls.append(deploy_id)
        errors = self._get_errors.get(deploy_id) or []
        if errors:
            error = errors.pop(0)
            if error is not None:
                raise error
        statuses = self.statuses.get(deploy_id, ["live"])
        status = statuses.pop(0) if len(statuses) > 1 else statuses[0]
        return {"id": deploy_id, "status": status}

    def rollback_to(self, deploy_id: str):
        self.rollback_calls.append(deploy_id)
        if self.rollback_error:
            raise self.rollback_error
        return {"id": self.rollback_id, "status": "created"}


def make_probe(*outcomes):
    calls = []

    def probe(url, *, timeout=None):
        calls.append({"url": url, "timeout": timeout})
        index = min(len(calls) - 1, len(outcomes) - 1)
        outcome = outcomes[index]
        if isinstance(outcome, Exception):
            raise outcome
        return dict(outcome)

    probe.calls = calls
    return probe


class DeploymentRollbackTests(unittest.TestCase):
    HEALTH_URL = "https://fileora.test/health"
    OLD_LIVE = {"id": "dep-old", "status": "live", "createdAt": "2026-12-01T00:00:00Z"}

    def run_deploy(self, client, probe=None, **kwargs):
        clock = FakeClock()
        options = {
            "deploy_timeout": 100,
            "deploy_poll_interval": 5,
            "health_timeout": 10,
            "health_interval": 5,
            "rollback_timeout": 50,
            "rollback_health_timeout": 10,
            "request_timeout": 2,
            "clock": clock.now,
            "sleep": clock.sleep,
            "health_probe": probe or make_probe(HEALTH_OK),
        }
        options.update(kwargs)
        summary = deploy_with_health_rollback(client, self.HEALTH_URL, **options)
        return summary, clock

    def test_successful_deploy_goes_live_and_passes_health(self):
        client = FakeRenderClient(live_deploy=self.OLD_LIVE)
        probe = make_probe(HEALTH_OK)
        summary, clock = self.run_deploy(
            client, probe, commit_id="abc1234", clear_cache=True
        )

        self.assertTrue(summary["ok"])
        self.assertTrue(summary["serviceHealthy"])
        self.assertFalse(summary["rolledBack"])
        self.assertEqual(summary["previousDeployId"], "dep-old")
        self.assertEqual(summary["deployId"], "dep-new")
        self.assertEqual(summary["deployStatus"], "live")
        self.assertTrue(summary["health"]["ok"])
        self.assertEqual(summary["health"]["attempts"], 1)
        self.assertIsNone(summary["error"])
        self.assertEqual(
            client.trigger_calls, [{"commit_id": "abc1234", "clear_cache": True}]
        )
        self.assertEqual(client.rollback_calls, [])
        self.assertEqual(probe.calls, [{"url": self.HEALTH_URL, "timeout": 2}])
        self.assertEqual(clock.sleeps, [5.0])

    def test_failed_deploy_keeps_previous_live_without_rollback(self):
        client = FakeRenderClient(
            live_deploy=self.OLD_LIVE,
            deploy_statuses=["queued", "build_in_progress", "build_failed"],
        )
        probe = make_probe(HEALTH_OK)
        summary, _ = self.run_deploy(client, probe)

        self.assertFalse(summary["ok"])
        self.assertFalse(summary["rolledBack"])
        self.assertFalse(summary["deployTimedOut"])
        self.assertEqual(summary["deployStatus"], "build_failed")
        self.assertIsNone(summary["health"])
        self.assertIsNone(summary["serviceHealthy"])
        self.assertEqual(probe.calls, [])
        self.assertEqual(client.rollback_calls, [])
        self.assertIn("kept the previous live deploy", summary["error"])

    def test_unhealthy_live_deploy_rolls_back_and_rechecks_health(self):
        client = FakeRenderClient(
            live_deploy=self.OLD_LIVE,
            deploy_statuses=["live"],
            rollback_statuses=["queued", "live"],
        )
        # Three failed probes exhaust the 10s health window (t=0, 5, 10).
        probe = make_probe(HEALTH_BAD, HEALTH_BAD, HEALTH_BAD, HEALTH_OK)
        summary, clock = self.run_deploy(client, probe)

        self.assertFalse(summary["ok"])
        self.assertTrue(summary["rolledBack"])
        self.assertEqual(summary["rollbackTargetDeployId"], "dep-old")
        self.assertEqual(summary["rollbackDeployId"], "dep-rollback")
        self.assertEqual(summary["rollbackStatus"], "live")
        self.assertFalse(summary["rollbackTimedOut"])
        self.assertEqual(summary["health"]["attempts"], 3)
        self.assertTrue(summary["finalHealth"]["ok"])
        self.assertEqual(summary["finalHealth"]["attempts"], 1)
        self.assertTrue(summary["serviceHealthy"])
        self.assertEqual(client.rollback_calls, ["dep-old"])
        self.assertEqual(len(probe.calls), 4)
        self.assertIn("Rolled back to dep-old", summary["error"])
        self.assertEqual(
            client.get_calls,
            ["dep-new", "dep-rollback", "dep-rollback"],
        )
        self.assertEqual(clock.sleeps, [5.0, 5.0, 5.0])

    def test_rollback_that_stays_unhealthy_reports_failure(self):
        client = FakeRenderClient(
            live_deploy=self.OLD_LIVE,
            deploy_statuses=["live"],
            rollback_statuses=["live"],
        )
        probe = make_probe(HEALTH_BAD)
        summary, _ = self.run_deploy(client, probe)

        self.assertFalse(summary["ok"])
        self.assertTrue(summary["rolledBack"])
        self.assertEqual(summary["rollbackStatus"], "live")
        self.assertFalse(summary["finalHealth"]["ok"])
        self.assertFalse(summary["serviceHealthy"])
        self.assertIn("still fails", summary["error"])
        self.assertEqual(client.rollback_calls, ["dep-old"])

    def test_rollback_without_previous_live_deploy_reports_error(self):
        client = FakeRenderClient(
            live_deploy=None, deploy_statuses=["live"], rollback_statuses=["live"]
        )
        summary, _ = self.run_deploy(client, make_probe(HEALTH_BAD))

        self.assertFalse(summary["ok"])
        self.assertFalse(summary["rolledBack"])
        self.assertIsNone(summary["previousDeployId"])
        self.assertEqual(client.rollback_calls, [])
        self.assertIn("No previous live deploy", summary["error"])

    def test_rollback_api_error_is_reported_without_raising(self):
        client = FakeRenderClient(
            live_deploy=self.OLD_LIVE,
            deploy_statuses=["live"],
            rollback_error=RenderApiError("Render API rollback rejected with HTTP 403", status=403),
        )
        summary, _ = self.run_deploy(client, make_probe(HEALTH_BAD))

        self.assertFalse(summary["ok"])
        self.assertFalse(summary["rolledBack"])
        self.assertIsNone(summary["rollbackDeployId"])
        self.assertIn("Rollback request failed", summary["error"])
        self.assertIn("HTTP 403", summary["error"])

    def test_deploy_timeout_does_not_rollback_or_probe_health(self):
        client = FakeRenderClient(
            live_deploy=self.OLD_LIVE,
            deploy_statuses=["update_in_progress"],
        )
        probe = make_probe(HEALTH_OK)
        summary, clock = self.run_deploy(
            client, probe, deploy_timeout=15, deploy_poll_interval=5
        )

        self.assertFalse(summary["ok"])
        self.assertTrue(summary["deployTimedOut"])
        self.assertEqual(summary["deployStatus"], "update_in_progress")
        self.assertIsNone(summary["health"])
        self.assertEqual(client.rollback_calls, [])
        self.assertEqual(probe.calls, [])
        self.assertIn("did not finish within 15s", summary["error"])
        self.assertEqual(clock.sleeps, [5.0, 5.0, 5.0])

    def test_deploy_poll_retries_transient_api_errors(self):
        client = FakeRenderClient(
            live_deploy=self.OLD_LIVE,
            deploy_statuses=["queued", "live"],
            get_errors={"dep-new": [RenderApiError("Render API GET failed: URLError", None)]},
        )
        summary, _ = self.run_deploy(client, make_probe(HEALTH_OK))

        self.assertTrue(summary["ok"])
        self.assertEqual(client.get_calls, ["dep-new", "dep-new", "dep-new"])

    def test_deploy_poll_does_not_retry_auth_error(self):
        client = FakeRenderClient(
            live_deploy=self.OLD_LIVE,
            get_errors={"dep-new": [RenderApiError("Render API GET failed with HTTP 401", 401)]},
        )
        summary, _ = self.run_deploy(client, make_probe(HEALTH_OK))

        self.assertFalse(summary["ok"])
        self.assertEqual(summary["deployStatus"], "created")
        self.assertEqual(client.get_calls, ["dep-new"])
        self.assertIn("Could not verify deploy status", summary["error"])
        self.assertIn("HTTP 401", summary["error"])

    def test_deploy_trigger_error_is_captured_in_summary(self):
        client = FakeRenderClient(
            live_deploy=self.OLD_LIVE,
            trigger_error=RenderApiError("Render API POST failed with HTTP 429", 429),
        )
        summary, _ = self.run_deploy(client, make_probe(HEALTH_OK))

        self.assertFalse(summary["ok"])
        self.assertEqual(summary["previousDeployId"], "dep-old")
        self.assertIsNone(summary["deployId"])
        self.assertIn("Could not trigger deploy", summary["error"])
        self.assertIn("HTTP 429", summary["error"])


class HealthProbeTests(unittest.TestCase):
    URL = "https://fileora.test/health"

    def test_validate_health_url_requires_https_and_no_credentials(self):
        self.assertEqual(validate_health_url(" https://fileora.test/health "), self.URL)
        for bad in (
            "http://fileora.test/health",
            "https://user:pass@fileora.test/health",
            "https:///health",
            "",
        ):
            with self.subTest(url=bad):
                with self.assertRaises(DeploymentError):
                    validate_health_url(bad)

    def test_check_health_accepts_only_the_fileora_contract(self):
        payload = b'{"ok": true, "service": "fileora", "database": "ok"}'
        with patch(
            "fileora.deployment.urllib.request.urlopen",
            return_value=FakeResponse(payload, 200),
        ) as mocked:
            result = check_health(self.URL, timeout=7)
        self.assertEqual(result, {"ok": True, "status": 200, "detail": "ok"})
        request = mocked.call_args.args[0]
        self.assertEqual(request.full_url, self.URL)
        self.assertEqual(mocked.call_args.kwargs["timeout"], 7.0)

    def test_check_health_rejects_errors_wrong_payload_and_timeouts(self):
        cases = [
            (
                urllib.error.HTTPError(self.URL, 503, "Unavailable", {}, io.BytesIO(b"")),
                "HTTP 503",
                503,
                True,
            ),
            (
                FakeResponse(b'{"ok": false, "service": "fileora", "database": "unavailable"}', 200),
                "health payload",
                200,
                False,
            ),
            (FakeResponse(b"not-json", 200), "invalid JSON", 200, False),
            (
                FakeResponse(b'{"ok": true, "service": "other", "database": "ok"}', 200),
                "health payload",
                200,
                False,
            ),
            (urllib.error.URLError("timed out"), "URLError", None, True),
        ]
        for outcome, detail, status, is_error in cases:
            patcher = (
                patch("fileora.deployment.urllib.request.urlopen", side_effect=outcome)
                if is_error
                else patch("fileora.deployment.urllib.request.urlopen", return_value=outcome)
            )
            with self.subTest(detail=detail), patcher:
                result = check_health(self.URL)
                self.assertFalse(result["ok"])
                self.assertIn(detail, result["detail"])
                self.assertEqual(result["status"], status)


class RenderApiClientTests(unittest.TestCase):
    def test_trigger_deploy_sends_auth_header_and_payload(self):
        client = RenderApiClient(API_KEY, "srv-test", timeout=7)
        with patch(
            "fileora.deployment.urllib.request.urlopen",
            return_value=FakeResponse({"id": "dep-1", "status": "created"}, 201),
        ) as mocked:
            deploy = client.trigger_deploy(commit_id="abc1234", clear_cache=True)
        self.assertEqual(deploy, {"id": "dep-1", "status": "created"})
        request = mocked.call_args.args[0]
        self.assertEqual(request.get_method(), "POST")
        self.assertEqual(
            request.full_url, "https://api.render.com/v1/services/srv-test/deploys"
        )
        self.assertEqual(request.get_header("Authorization"), f"Bearer {API_KEY}")
        self.assertEqual(
            json.loads(request.data.decode("utf-8")),
            {"commitId": "abc1234", "clearCache": "clear"},
        )
        self.assertEqual(mocked.call_args.kwargs["timeout"], 7.0)

    def test_rollback_posts_target_deploy_and_redacts_key_in_errors(self):
        client = RenderApiClient(API_KEY, "srv-test")
        with patch(
            "fileora.deployment.urllib.request.urlopen",
            return_value=FakeResponse({"id": "dep-rb", "status": "created"}, 201),
        ) as mocked:
            rollback = client.rollback_to("dep-old")
        self.assertEqual(rollback["id"], "dep-rb")
        request = mocked.call_args.args[0]
        self.assertEqual(
            request.full_url, "https://api.render.com/v1/services/srv-test/rollback"
        )
        self.assertEqual(json.loads(request.data.decode("utf-8")), {"deployId": "dep-old"})

        error = urllib.error.HTTPError(
            request.full_url,
            401,
            "Unauthorized",
            {},
            io.BytesIO(
                json.dumps({"message": f"invalid token {API_KEY}"}).encode("utf-8")
            ),
        )
        with patch("fileora.deployment.urllib.request.urlopen", side_effect=error):
            with self.assertRaises(RenderApiError) as caught:
                client.rollback_to("dep-old")
        self.assertEqual(caught.exception.status, 401)
        self.assertNotIn(API_KEY, str(caught.exception))
        self.assertIn("***", str(caught.exception))

    def test_latest_live_deploy_selects_newest_live_record(self):
        payload = [
            {"deploy": {"id": "dep-old", "status": "live", "createdAt": "2026-01-01T00:00:00Z"}},
            {"deploy": {"id": "dep-new", "status": "live", "createdAt": "2026-01-02T00:00:00Z"}},
            {"deploy": {"id": "dep-failed", "status": "build_failed"}},
        ]
        client = RenderApiClient(API_KEY, "srv-test")
        with patch(
            "fileora.deployment.urllib.request.urlopen",
            return_value=FakeResponse(payload, 200),
        ) as mocked:
            live = client.latest_live_deploy()
        self.assertEqual(live["id"], "dep-new")
        self.assertTrue(
            mocked.call_args.args[0].full_url.endswith("/deploys?limit=20&status=live")
        )

    def test_empty_deploy_creation_response_is_an_error(self):
        client = RenderApiClient(API_KEY, "srv-test")
        with patch(
            "fileora.deployment.urllib.request.urlopen",
            return_value=FakeResponse(b"", 202),
        ):
            with self.assertRaises(RenderApiError) as caught:
                client.trigger_deploy()
        self.assertIn("without returning a deploy id", str(caught.exception))


class DeployCliTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        spec = importlib.util.spec_from_file_location("fileora_deploy_cli", ROOT / "scripts" / "deploy.py")
        cls.module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(cls.module)

    def test_missing_config_exits_2_without_traceback(self):
        with patch.dict(os.environ, {}, clear=True), redirect_stderr(io.StringIO()) as err:
            code = self.module.main([])
        self.assertEqual(code, 2)
        self.assertIn("RENDER_API_KEY", err.getvalue())

    def test_invalid_health_url_or_commit_exits_2(self):
        env = {
            "RENDER_API_KEY": API_KEY,
            "RENDER_SERVICE_ID": "srv-test",
            "FILEORA_HEALTH_URL": "http://fileora.test/health",
        }
        with patch.dict(os.environ, env, clear=True), redirect_stderr(io.StringIO()):
            self.assertEqual(self.module.main([]), 2)
        env["FILEORA_HEALTH_URL"] = "https://fileora.test/health"
        with patch.dict(os.environ, env, clear=True), redirect_stderr(io.StringIO()):
            self.assertEqual(self.module.main(["--commit", "not-a-sha"]), 2)

    def test_cli_output_and_exit_codes_never_print_api_key(self):
        env = {
            "RENDER_API_KEY": API_KEY,
            "RENDER_SERVICE_ID": "srv-test",
            "FILEORA_HEALTH_URL": "https://fileora.test/health",
        }
        healthy = {"ok": True, "deployId": "dep-new", "serviceHealthy": True}
        with patch.dict(os.environ, env, clear=True), patch.object(
            self.module, "RenderApiClient"
        ) as client_cls, patch.object(
            self.module, "deploy_with_health_rollback", return_value=healthy
        ), redirect_stdout(io.StringIO()) as out:
            code = self.module.main([])
        self.assertEqual(code, 0)
        self.assertEqual(json.loads(out.getvalue()), healthy)
        self.assertNotIn(API_KEY, out.getvalue())
        self.assertEqual(client_cls.call_args.args, (API_KEY, "srv-test"))

        rolled_back = {
            "ok": False,
            "deployId": "dep-new",
            "rolledBack": True,
            "serviceHealthy": True,
        }
        with patch.dict(os.environ, env, clear=True), patch.object(
            self.module, "RenderApiClient"
        ), patch.object(
            self.module, "deploy_with_health_rollback", return_value=rolled_back
        ), redirect_stdout(io.StringIO()) as out:
            code = self.module.main([])
        self.assertEqual(code, 1)
        self.assertTrue(json.loads(out.getvalue())["rolledBack"])
        self.assertNotIn(API_KEY, out.getvalue())


if __name__ == "__main__":
    unittest.main()
