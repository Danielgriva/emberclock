#!/usr/bin/env python3
"""
EMBERCLOCK v2.0 — Opaque-Box 4-Tier E2E Test Runner.

Usage:
  python3 tests/e2e/run_e2e.py --all
  python3 tests/e2e/run_e2e.py --tier 1
  python3 tests/e2e/run_e2e.py --tier 1,2 --area area_4_rest_api
  python3 tests/e2e/run_e2e.py --all --base-url http://127.0.0.1:8787
  python3 tests/e2e/run_e2e.py --all --base-url https://emberclock.danielgriva.workers.dev --json-report /tmp/report.json
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import time
import traceback
import urllib.parse
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

# Support both `python3 tests/e2e/run_e2e.py` and `python3 -m tests.e2e.run_e2e`
REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from tests.e2e.harness import E2EContext, HttpClient, TestCase
from tests.e2e.tier1_features import TIER1_TESTS
from tests.e2e.tier2_boundaries import TIER2_TESTS
from tests.e2e.tier3_pairwise import TIER3_TESTS
from tests.e2e.tier4_scenarios import TIER4_TESTS

ALL_TESTS_BY_TIER: dict[int, list[TestCase]] = {
    1: TIER1_TESTS,
    2: TIER2_TESTS,
    3: TIER3_TESTS,
    4: TIER4_TESTS,
}

VALID_AREAS = {
    "area_1_viewport_mobile",
    "area_2_gameplay_combat",
    "area_3_ui_story_modals",
    "area_4_rest_api",
    "area_5_agents_sdk",
}


class TestTimeoutError(RuntimeError):
    """Raised by the per-test watchdog timer."""


@dataclass
class TestResult:
    id: str
    tier: int
    area: str
    status: str  # "PASS" | "FAIL" | "ERROR"
    duration_ms: int
    message: str = ""
    traceback: str = ""


class ManagedWranglerServer:
    """Starts an isolated `npx wrangler dev` instance and tears down its entire process group."""

    def __init__(self, cwd: Path, startup_timeout_sec: float = 45.0) -> None:
        self.cwd = cwd
        self.startup_timeout_sec = startup_timeout_sec
        self.port = self._pick_free_port()
        self.base_url = f"http://127.0.0.1:{self.port}"
        self.persist_dir: str | None = None
        self.proc: subprocess.Popen[bytes] | None = None
        self._log_file: Any = None
        self._log_path: str | None = None

    @staticmethod
    def _pick_free_port() -> int:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            s.bind(("127.0.0.1", 0))
            return int(s.getsockname()[1])

    def start(self) -> str:
        self.persist_dir = tempfile.mkdtemp(prefix="emberclock_e2e_persist_")
        self._log_path = os.path.join(self.persist_dir, "wrangler_dev.log")
        self._log_file = open(self._log_path, "wb")

        cmd = [
            "npx",
            "wrangler",
            "dev",
            "--port",
            str(self.port),
            "--ip",
            "127.0.0.1",
            "--persist-to",
            self.persist_dir,
        ]
        env = os.environ.copy()
        env["CI"] = "true"
        env["WRANGLER_SEND_METRICS"] = "false"

        self.proc = subprocess.Popen(
            cmd,
            cwd=str(self.cwd),
            stdout=self._log_file,
            stderr=subprocess.STDOUT,
            stdin=subprocess.DEVNULL,
            start_new_session=True,
            env=env,
        )

        http = HttpClient(self.base_url, timeout=2.0)
        deadline = time.monotonic() + self.startup_timeout_sec
        last_err = ""
        while time.monotonic() < deadline:
            if self.proc.poll() is not None:
                log_tail = self._read_log_tail()
                raise RuntimeError(
                    f"wrangler dev exited prematurely (code {self.proc.returncode}).\nLog:\n{log_tail}"
                )
            try:
                resp = http.get("/api/health")
                if resp.status == 200:
                    return self.base_url
                last_err = f"HTTP {resp.status}"
            except Exception as exc:
                last_err = str(exc)
            time.sleep(0.35)

        log_tail = self._read_log_tail()
        self.stop()
        raise RuntimeError(
            f"Timed out after {self.startup_timeout_sec:.0f}s waiting for {self.base_url}/api/health "
            f"(last error: {last_err}).\nLog:\n{log_tail}"
        )

    def _read_log_tail(self, max_bytes: int = 3000) -> str:
        if not self._log_path or not os.path.exists(self._log_path):
            return ""
        try:
            with open(self._log_path, "rb") as f:
                data = f.read()
            return data[-max_bytes:].decode("utf-8", errors="replace")
        except Exception:
            return ""

    def stop(self) -> None:
        if self.proc is not None:
            pgid: int | None = None
            try:
                pgid = os.getpgid(self.proc.pid)
                os.killpg(pgid, signal.SIGTERM)
            except ProcessLookupError:
                pgid = None
            except Exception:
                pgid = None

            try:
                self.proc.wait(timeout=5.0)
            except subprocess.TimeoutExpired:
                if pgid is not None:
                    try:
                        os.killpg(pgid, signal.SIGKILL)
                    except ProcessLookupError:
                        pass
                else:
                    try:
                        self.proc.kill()
                    except Exception:
                        pass
                try:
                    self.proc.wait(timeout=3.0)
                except Exception:
                    pass
            except Exception:
                try:
                    self.proc.kill()
                except Exception:
                    pass

            # Wait until every member of the process group (wrangler, esbuild, workerd) exits
            if pgid is not None:
                deadline = time.monotonic() + 3.0
                while time.monotonic() < deadline:
                    try:
                        os.killpg(pgid, 0)
                    except ProcessLookupError:
                        break
                    except PermissionError:
                        break
                    time.sleep(0.05)
                else:
                    try:
                        os.killpg(pgid, signal.SIGKILL)
                    except ProcessLookupError:
                        pass
                    kill_deadline = time.monotonic() + 2.0
                    while time.monotonic() < kill_deadline:
                        try:
                            os.killpg(pgid, 0)
                        except ProcessLookupError:
                            break
                        except PermissionError:
                            break
                        time.sleep(0.05)

            self.proc = None

        if self._log_file is not None:
            try:
                self._log_file.close()
            except Exception:
                pass
            self._log_file = None

        if self.persist_dir and os.path.isdir(self.persist_dir):
            shutil.rmtree(self.persist_dir, ignore_errors=True)
            self.persist_dir = None


def parse_tiers(tier_args: list[str] | None, run_all: bool) -> list[int]:
    if run_all or not tier_args:
        return [1, 2, 3, 4]
    tiers: list[int] = []
    for raw in tier_args:
        for tok in raw.split(","):
            tok = tok.strip()
            if not tok:
                continue
            val = int(tok)
            if val not in (1, 2, 3, 4):
                raise ValueError(f"Invalid tier {val}; expected 1, 2, 3, or 4")
            if val not in tiers:
                tiers.append(val)
    tiers.sort()
    return tiers


def select_tests(
    tiers: list[int],
    area: str | None,
    test_substring: str | None,
) -> list[TestCase]:
    selected: list[TestCase] = []
    for t in tiers:
        for tc in ALL_TESTS_BY_TIER[t]:
            if area and tc.area != area:
                continue
            if test_substring and test_substring.lower() not in tc.id.lower():
                continue
            selected.append(tc)
    return selected


def run_single_test(tc: TestCase, ctx: E2EContext, timeout_sec: int) -> TestResult:
    start = time.monotonic()

    def _alarm_handler(_signum: int, _frame: Any) -> None:
        raise TestTimeoutError(f"Test exceeded watchdog timeout of {timeout_sec}s")

    prev_handler = signal.signal(signal.SIGALRM, _alarm_handler)
    signal.alarm(max(1, int(timeout_sec)))
    try:
        tc.fn(ctx)
        elapsed_ms = int((time.monotonic() - start) * 1000)
        return TestResult(
            id=tc.id,
            tier=tc.tier,
            area=tc.area,
            status="PASS",
            duration_ms=elapsed_ms,
        )
    except AssertionError as exc:
        elapsed_ms = int((time.monotonic() - start) * 1000)
        return TestResult(
            id=tc.id,
            tier=tc.tier,
            area=tc.area,
            status="FAIL",
            duration_ms=elapsed_ms,
            message=str(exc) or "AssertionError",
            traceback=traceback.format_exc(),
        )
    except TestTimeoutError as exc:
        elapsed_ms = int((time.monotonic() - start) * 1000)
        # Reset shared Playwright browser after SIGALRM interruption so greenlet state stays clean
        ctx.close()
        return TestResult(
            id=tc.id,
            tier=tc.tier,
            area=tc.area,
            status="ERROR",
            duration_ms=elapsed_ms,
            message=f"{type(exc).__name__}: {exc}",
            traceback=traceback.format_exc(),
        )
    except Exception as exc:
        elapsed_ms = int((time.monotonic() - start) * 1000)
        return TestResult(
            id=tc.id,
            tier=tc.tier,
            area=tc.area,
            status="ERROR",
            duration_ms=elapsed_ms,
            message=f"{type(exc).__name__}: {exc}",
            traceback=traceback.format_exc(),
        )
    finally:
        signal.alarm(0)
        signal.signal(signal.SIGALRM, prev_handler)


def build_arg_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        description="EMBERCLOCK v2.0 Opaque-Box 4-Tier E2E Test Suite Runner"
    )
    p.add_argument(
        "--tier",
        action="append",
        help="Tier(s) to execute: 1, 2, 3, 4 (repeatable or comma-separated)",
    )
    p.add_argument(
        "--all",
        action="store_true",
        help="Run all 4 tiers sequentially (Tiers 1 -> 2 -> 3 -> 4)",
    )
    p.add_argument(
        "--base-url",
        default=None,
        help="Target server base URL (overrides EMBERCLOCK_BASE_URL; auto-launches wrangler dev when omitted)",
    )
    p.add_argument(
        "--area",
        choices=sorted(VALID_AREAS),
        default=None,
        help="Filter tests to a single feature area",
    )
    p.add_argument(
        "--test",
        default=None,
        help="Filter tests whose ID contains this substring",
    )
    p.add_argument(
        "--browser",
        choices=["chromium", "webkit", "firefox"],
        default="chromium",
        help="Playwright browser engine (default: chromium)",
    )
    p.add_argument(
        "--timeout",
        type=int,
        default=30,
        help="Per-test watchdog timeout in seconds (default: 30)",
    )
    p.add_argument(
        "--json-report",
        default=None,
        help="Optional path to write structured JSON report",
    )
    p.add_argument(
        "--list",
        action="store_true",
        help="List selected test IDs and exit without executing",
    )
    return p


def main(argv: list[str] | None = None) -> int:
    parser = build_arg_parser()
    args = parser.parse_args(argv)

    if args.timeout < 1:
        parser.error("--timeout must be >= 1")

    try:
        tiers = parse_tiers(args.tier, args.all)
    except ValueError as exc:
        parser.error(str(exc))

    base_url = args.base_url or os.environ.get("EMBERCLOCK_BASE_URL")
    if base_url:
        parsed_url = urllib.parse.urlparse(base_url)
        if parsed_url.scheme not in ("http", "https") or not parsed_url.netloc:
            parser.error(
                f"Invalid --base-url {base_url!r}; must use http:// or https:// with a host"
            )

    tests = select_tests(tiers, args.area, args.test)

    if args.list:
        for tc in tests:
            print(f"T{tc.tier}  {tc.area:24s}  {tc.id}")
        print(f"Total selected: {len(tests)}")
        return 0

    if not tests:
        print("No tests matched the provided filters.", file=sys.stderr)
        return 1

    server: ManagedWranglerServer | None = None
    ctx: E2EContext | None = None
    signal_received = False

    def _cleanup_signal(signum: int, _frame: Any) -> None:
        nonlocal signal_received
        signal.alarm(0)
        if signal_received:
            if server is not None:
                server.stop()
            os._exit(128 + signum)
        signal_received = True
        raise SystemExit(128 + signum)

    signal.signal(signal.SIGINT, _cleanup_signal)
    signal.signal(signal.SIGTERM, _cleanup_signal)

    suite_start = time.monotonic()
    results: list[TestResult] = []

    try:
        if not base_url:
            server = ManagedWranglerServer(REPO_ROOT)
            print(
                f"[harness] Launching isolated local `wrangler dev` on {server.base_url} ...",
                flush=True,
            )
            base_url = server.start()
            print(f"[harness] Local server healthy at {base_url}", flush=True)
        else:
            base_url = base_url.rstrip("/")
            print(f"[harness] Targeting external server: {base_url}", flush=True)

        ctx = E2EContext(
            base_url=base_url,
            browser_name=args.browser,
            timeout_sec=float(args.timeout),
        )

        current_tier: int | None = None
        for tc in tests:
            if tc.tier != current_tier:
                current_tier = tc.tier
                print(f"\n=== TIER {current_tier} ===", flush=True)
            res = run_single_test(tc, ctx, args.timeout)
            results.append(res)
            tag = res.status.ljust(5)
            line = f"[{tag}] {res.id} ({res.duration_ms}ms)"
            if res.message:
                first_line = res.message.splitlines()[0][:180]
                line += f" — {first_line}"
            print(line, flush=True)

    finally:
        if ctx is not None:
            ctx.close()
        if server is not None:
            print("\n[harness] Stopping managed local `wrangler dev` ...", flush=True)
            server.stop()

    total_ms = int((time.monotonic() - suite_start) * 1000)

    # Per-tier summary
    print("\n================ E2E SUMMARY ================")
    tier_summaries: dict[str, dict[str, int]] = {}
    for t in tiers:
        t_res = [r for r in results if r.tier == t]
        if not t_res:
            continue
        p_cnt = sum(1 for r in t_res if r.status == "PASS")
        f_cnt = sum(1 for r in t_res if r.status == "FAIL")
        e_cnt = sum(1 for r in t_res if r.status == "ERROR")
        tier_summaries[f"tier_{t}"] = {
            "total": len(t_res),
            "passed": p_cnt,
            "failed": f_cnt,
            "errors": e_cnt,
        }
        print(
            f"  Tier {t}: {p_cnt:2d} PASS | {f_cnt:2d} FAIL | {e_cnt:2d} ERROR  (total {len(t_res)})"
        )

    passed = sum(1 for r in results if r.status == "PASS")
    failed = sum(1 for r in results if r.status == "FAIL")
    errors = sum(1 for r in results if r.status == "ERROR")
    print(f"---------------------------------------------")
    print(
        f"  TOTAL : {passed:2d} PASS | {failed:2d} FAIL | {errors:2d} ERROR  "
        f"(total {len(results)}, {total_ms / 1000:.1f}s)"
    )
    print("=============================================")

    if args.json_report:
        report_payload = {
            "baseUrl": base_url,
            "browser": args.browser,
            "tiers": tiers,
            "durationMs": total_ms,
            "summary": {
                "total": len(results),
                "passed": passed,
                "failed": failed,
                "errors": errors,
                "byTier": tier_summaries,
            },
            "results": [asdict(r) for r in results],
        }
        report_path = Path(args.json_report)
        report_path.parent.mkdir(parents=True, exist_ok=True)
        report_path.write_text(json.dumps(report_payload, indent=2), encoding="utf-8")
        print(f"[harness] Wrote JSON report to {report_path}")

    return 0 if (failed == 0 and errors == 0 and len(results) > 0) else 1


if __name__ == "__main__":
    sys.exit(main())
