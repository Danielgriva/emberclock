"""
Shared Opaque-Box E2E Test Harness for EMBERCLOCK v2.0.

Zero internal imports from src/ or worker/. Interacts exclusively through:
  - Real Playwright browser contexts (Desktop 1280x720, Retina DPR 2,
    Mobile Portrait 390x844, Mobile Landscape 844x390, Narrow 360x640)
  - Public DOM roles/IDs, keyboard/mouse/touch events, and localStorage
  - Canonical public QA hook `window.__EMBERCLOCK__`
  - Public HTTP REST endpoints (`/api/*`, `/manifest.webmanifest`, icons)
  - Browser-native WebSocket clients for Cloudflare Agents SDK (`/agents/*`)
"""

from __future__ import annotations

import asyncio
import contextlib
import http.client
import json
import os
import random
import re
import string
import time
import urllib.parse
from dataclasses import dataclass, field
from typing import Any, Callable, Iterator

from playwright.sync_api import Browser, BrowserContext, Page, Playwright, sync_playwright


# =============================================================================
# TEST CASE REGISTRY MODEL
# =============================================================================


@dataclass(frozen=True)
class TestCase:
    id: str
    tier: int
    area: str
    description: str
    fn: Callable[["E2EContext"], None]


# =============================================================================
# VIEWPORT PRESETS
# =============================================================================


@dataclass(frozen=True)
class ViewportPreset:
    name: str
    width: int
    height: int
    device_scale_factor: float = 1.0
    has_touch: bool = False
    is_mobile: bool = False
    user_agent: str | None = None


DESKTOP_1280 = ViewportPreset(
    name="desktop_1280",
    width=1280,
    height=720,
    device_scale_factor=1.0,
    has_touch=False,
    is_mobile=False,
)

DESKTOP_RETINA = ViewportPreset(
    name="desktop_retina",
    width=1280,
    height=720,
    device_scale_factor=2.0,
    has_touch=False,
    is_mobile=False,
)

MOBILE_PORTRAIT = ViewportPreset(
    name="mobile_portrait",
    width=390,
    height=844,
    device_scale_factor=2.0,
    has_touch=True,
    is_mobile=True,
    user_agent=(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) "
        "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 "
        "Mobile/15E148 Safari/604.1"
    ),
)

MOBILE_LANDSCAPE = ViewportPreset(
    name="mobile_landscape",
    width=844,
    height=390,
    device_scale_factor=2.0,
    has_touch=True,
    is_mobile=True,
    user_agent=(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) "
        "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 "
        "Mobile/15E148 Safari/604.1"
    ),
)

MOBILE_NARROW = ViewportPreset(
    name="mobile_narrow",
    width=360,
    height=640,
    device_scale_factor=2.0,
    has_touch=True,
    is_mobile=True,
    user_agent=(
        "Mozilla/5.0 (Linux; Android 14; Pixel 6) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 "
        "Mobile Safari/537.36"
    ),
)


# =============================================================================
# RAW HTTP CLIENT (STDLIB ONLY)
# =============================================================================


@dataclass
class HttpResponse:
    status: int
    headers: dict[str, str]
    body: bytes

    @property
    def text(self) -> str:
        return self.body.decode("utf-8", errors="replace")

    def json(self) -> Any:
        try:
            return json.loads(self.text)
        except json.JSONDecodeError as exc:
            raise AssertionError(
                f"Expected JSON response (HTTP {self.status}), got: {self.text[:240]!r}"
            ) from exc

    def header(self, name: str, default: str = "") -> str:
        return self.headers.get(name.lower(), default)


class HttpClient:
    """Thin stdlib HTTP/HTTPS client preserving exact status, headers, and bytes."""

    def __init__(self, base_url: str, timeout: float = 10.0) -> None:
        self.base_url = base_url.rstrip("/")
        self.parsed = urllib.parse.urlparse(self.base_url)
        if self.parsed.scheme not in ("http", "https"):
            raise ValueError(f"Unsupported base_url scheme: {base_url!r}")
        self.timeout = timeout

    def ws_url(self, path: str) -> str:
        ws_scheme = "wss" if self.parsed.scheme == "https" else "ws"
        norm_path = path if path.startswith("/") else f"/{path}"
        return f"{ws_scheme}://{self.parsed.netloc}{norm_path}"

    def request(
        self,
        method: str,
        path: str,
        body: bytes | None = None,
        headers: dict[str, str] | None = None,
        timeout: float | None = None,
    ) -> HttpResponse:
        norm_path = path if path.startswith("/") else f"/{path}"
        req_headers = {"Accept": "*/*"}
        if headers:
            req_headers.update(headers)
        if body is not None and "Content-Length" not in req_headers:
            req_headers["Content-Length"] = str(len(body))

        conn_cls = (
            http.client.HTTPSConnection
            if self.parsed.scheme == "https"
            else http.client.HTTPConnection
        )
        host = self.parsed.hostname or "127.0.0.1"
        port = self.parsed.port or (443 if self.parsed.scheme == "https" else 80)
        conn = conn_cls(host, port, timeout=timeout or self.timeout)
        try:
            conn.request(method.upper(), norm_path, body=body, headers=req_headers)
            resp = conn.getresponse()
            raw = resp.read()
            hdrs = {k.lower(): v for k, v in resp.getheaders()}
            return HttpResponse(status=resp.status, headers=hdrs, body=raw)
        finally:
            conn.close()

    def get(self, path: str, headers: dict[str, str] | None = None) -> HttpResponse:
        return self.request("GET", path, headers=headers)

    def options(self, path: str, headers: dict[str, str] | None = None) -> HttpResponse:
        return self.request("OPTIONS", path, headers=headers)

    def post_json(
        self,
        path: str,
        payload: Any,
        headers: dict[str, str] | None = None,
    ) -> HttpResponse:
        encoded = json.dumps(payload).encode("utf-8")
        merged = {"Content-Type": "application/json"}
        if headers:
            merged.update(headers)
        return self.request("POST", path, body=encoded, headers=merged)

    def post_raw(
        self,
        path: str,
        raw_bytes: bytes,
        content_type: str = "application/json",
        headers: dict[str, str] | None = None,
    ) -> HttpResponse:
        merged = {"Content-Type": content_type}
        if headers:
            merged.update(headers)
        return self.request("POST", path, body=raw_bytes, headers=merged)


# =============================================================================
# CANONICAL PAYLOAD FACTORIES
# =============================================================================

SYNC_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def random_sync_code() -> str:
    return "".join(random.choice(SYNC_CODE_ALPHABET) for _ in range(8))


def unique_tag(prefix: str = "E2E") -> str:
    suffix = "".join(random.choices(string.ascii_uppercase + string.digits, k=5))
    return f"{prefix}_{suffix}"[:24]


def make_valid_leaderboard_payload(
    *,
    player_name: str | None = None,
    mode: str = "campaign",
    score: int = 8500,
    time_ms: int = 125_000,
    grade: str = "A",
    ending: str = "ending_weaver",
    chapters_cleared: int = 5,
    relics_count: int = 4,
    chrono_path: str = "weaver",
) -> dict[str, Any]:
    return {
        "playerName": player_name or unique_tag("Runner"),
        "mode": mode,
        "score": score,
        "timeMs": time_ms,
        "grade": grade,
        "ending": ending,
        "chaptersCleared": chapters_cleared,
        "relicsCount": relics_count,
        "chronoPath": chrono_path,
    }


def make_valid_save_data(
    *,
    player_name: str = "Kaelen",
    current_chapter: int = 2,
    chrono_path: str = "weaver",
    ember_shards: int = 420,
    chrono_cores: int = 2,
    best_score: int = 5200,
    touch_controls_mode: str = "on",
    haptics_enabled: bool = False,
    unlocked_relics: list[str] | None = None,
    equipped_relics: list[str] | None = None,
    unlocked_chapters: list[int] | None = None,
    completed_chapters: list[int] | None = None,
    defeated_bosses: list[str] | None = None,
) -> dict[str, Any]:
    return {
        "version": 1,
        "slotId": 1,
        "playerName": player_name,
        "updatedAt": "2026-12-28T04:00:00.000Z",
        "currentChapter": current_chapter,
        "unlockedChapters": unlocked_chapters if unlocked_chapters is not None else [1, 2],
        "completedChapters": completed_chapters if completed_chapters is not None else [1],
        "chronoPath": chrono_path,
        "pathAffinity": {"preserver": 1, "breaker": 0, "weaver": 2},
        "emberShards": ember_shards,
        "chronoCores": chrono_cores,
        "upgrades": {
            "blade": 2,
            "astrolabe": 1,
            "plating": 1,
            "echoCore": 1,
            "stasisLens": 1,
        },
        "unlockedRelics": (
            unlocked_relics
            if unlocked_relics is not None
            else ["cinder_edge", "hourglass_heart"]
        ),
        "equippedRelics": (
            equipped_relics if equipped_relics is not None else ["cinder_edge"]
        ),
        "unlockedCodex": ["cinder_automaton", "gear_hound", "vulkan"],
        "unlockedAchievements": ["first_blood"],
        "defeatedBosses": defeated_bosses if defeated_bosses is not None else ["vulkan"],
        "storyFlags": {"intro_seen": True, "chapter_1_clear": True},
        "visitedTimelineNodes": ["node_dying_sun", "node_kaelen_gauntlet"],
        "unlockedEndings": [],
        "bestScore": best_score,
        "totalPlayTimeMs": 180_000,
        "settings": {
            "masterVolume": 0.75,
            "musicVolume": 0.6,
            "sfxVolume": 0.85,
            "muted": False,
            "screenShake": True,
            "reducedMotion": False,
            "showDamageNumbers": True,
            "showFps": True,
            "highContrastTelegraphs": False,
            "touchControlsMode": touch_controls_mode,
            "hapticsEnabled": haptics_enabled,
        },
    }


# =============================================================================
# GEOMETRY HELPERS
# =============================================================================


def is_strict_int(val: Any) -> bool:
    """Return True iff val is a true Python int (rejecting bool True/False)."""
    return isinstance(val, int) and not isinstance(val, bool)


def find_revision_id(
    revs: list[Any],
    *,
    note: str | None = None,
    ember_shards: int | None = None,
) -> Any:
    """Locate a specific revision ID by matching note or shard snapshot."""
    for rev in revs:
        if not isinstance(rev, dict):
            continue
        rev_note = rev.get("note")
        rev_shards = rev.get("emberShards")
        if rev_shards is None and isinstance(rev.get("save"), dict):
            rev_shards = rev["save"].get("emberShards")
        if note is not None and rev_note == note:
            return rev.get("id") or rev.get("revisionId")
        if ember_shards is not None and rev_shards == ember_shards:
            return rev.get("id") or rev.get("revisionId")
    raise AssertionError(
        f"Could not find revision matching note={note!r}, ember_shards={ember_shards!r} in {revs!r}"
    )


def extract_stream_text(chunks: list[Any], done_frame: dict[str, Any] | None = None) -> str:
    """Concatenate streaming RPC chunk payloads into text for non-empty verification."""
    parts: list[str] = []
    for frame in chunks:
        if isinstance(frame, dict):
            payload = frame.get("result")
        else:
            payload = frame
        if isinstance(payload, str):
            parts.append(payload)
        elif isinstance(payload, dict):
            for key in ("text", "chunk", "delta", "message", "advice", "summary", "content"):
                if isinstance(payload.get(key), str):
                    parts.append(payload[key])
                    break
            else:
                parts.append(json.dumps(payload))
        elif payload is not None:
            parts.append(str(payload))
    if not "".join(parts).strip() and isinstance(done_frame, dict):
        res = done_frame.get("result")
        if isinstance(res, str):
            parts.append(res)
        elif isinstance(res, dict):
            parts.append(json.dumps(res))
    return "".join(parts)


def rects_overlap(a: dict[str, float], b: dict[str, float], tolerance: float = 1.0) -> bool:
    """Return True if two DOM bounding boxes overlap by more than tolerance px."""
    x_overlap = min(a["right"], b["right"]) - max(a["left"], b["left"])
    y_overlap = min(a["bottom"], b["bottom"]) - max(a["top"], b["top"])
    return x_overlap > tolerance and y_overlap > tolerance


def rect_within_viewport(
    rect: dict[str, float],
    vw: float,
    vh: float,
    margin: float = 2.0,
) -> bool:
    return (
        rect["width"] > 0
        and rect["height"] > 0
        and rect["left"] >= -margin
        and rect["top"] >= -margin
        and rect["right"] <= vw + margin
        and rect["bottom"] <= vh + margin
    )


# =============================================================================
# PLAYWRIGHT APP SESSION
# =============================================================================


class AppSession:
    """Isolated Playwright BrowserContext + Page wrapper for opaque-box E2E tests."""

    def __init__(
        self,
        context: BrowserContext,
        page: Page,
        base_url: str,
        preset: ViewportPreset,
    ) -> None:
        self.context = context
        self.page = page
        self.base_url = base_url
        self.preset = preset
        self.page_errors: list[str] = []
        self.console_errors: list[str] = []

        page.on("pageerror", lambda err: self.page_errors.append(str(err)))
        page.on(
            "console",
            lambda msg: self.console_errors.append(msg.text)
            if msg.type == "error"
            else None,
        )

    def assert_no_runtime_errors(self, ignore_network: bool = False) -> None:
        assert not self.page_errors, f"Unhandled pageerror(s): {self.page_errors}"
        filtered = self.console_errors
        if ignore_network:
            filtered = [
                e
                for e in filtered
                if not any(
                    tok in e.lower()
                    for tok in (
                        "failed to load resource",
                        "net::err_",
                        "websocket",
                        "status of 404",
                        "status of 400",
                    )
                )
            ]
        assert not filtered, f"Unexpected console.error(s): {filtered}"

    def state(self) -> dict[str, Any]:
        val = self.page.evaluate("() => window.__EMBERCLOCK__.getState()")
        assert isinstance(val, dict), f"getState() did not return dict: {val!r}"
        return val

    def wait_for_state(
        self,
        js_predicate: str,
        timeout_ms: int = 5000,
        poll_ms: int = 50,
    ) -> dict[str, Any]:
        deadline = time.monotonic() + (timeout_ms / 1000.0)
        last_state: dict[str, Any] = {}
        while time.monotonic() < deadline:
            last_state = self.state()
            matched = self.page.evaluate(
                f"(s) => Boolean(({js_predicate})(s))",
                last_state,
            )
            if matched:
                return last_state
            self.page.wait_for_timeout(poll_ms)
        raise AssertionError(
            f"Timed out after {timeout_ms}ms waiting for state predicate `{js_predicate}`; "
            f"last state={json.dumps(last_state)[:500]}"
        )

    def is_visible(self, selector: str) -> bool:
        return bool(
            self.page.evaluate(
                """(sel) => {
                  const el = document.querySelector(sel);
                  if (!el) return false;
                  if (el.classList.contains('is-hidden')) return false;
                  const style = window.getComputedStyle(el);
                  if (style.display === 'none' || style.visibility === 'hidden') {
                    return false;
                  }
                  const r = el.getBoundingClientRect();
                  return r.width > 0 && r.height > 0;
                }""",
                selector,
            )
        )

    def get_rect(self, selector: str) -> dict[str, float]:
        rect = self.page.evaluate(
            """(sel) => {
              const el = document.querySelector(sel);
              if (!el) return null;
              const r = el.getBoundingClientRect();
              return {
                left: r.left,
                top: r.top,
                right: r.right,
                bottom: r.bottom,
                width: r.width,
                height: r.height,
                x: r.x,
                y: r.y,
              };
            }""",
            selector,
        )
        assert rect is not None, f"Element not found for rect measurement: {selector}"
        return rect

    def assert_no_horizontal_overflow(self, context_label: str = "") -> None:
        metrics = self.page.evaluate(
            """() => ({
              scrollWidth: document.documentElement.scrollWidth,
              clientWidth: document.documentElement.clientWidth,
              innerWidth: window.innerWidth,
            })"""
        )
        assert metrics["scrollWidth"] <= metrics["innerWidth"] + 1, (
            f"Horizontal overflow detected {context_label}: "
            f"scrollWidth={metrics['scrollWidth']} > innerWidth={metrics['innerWidth']}"
        )

    def assert_elements_within_viewport_x(
        self,
        container_selector: str,
        context_label: str = "",
        tolerance: float = 2.0,
    ) -> None:
        """
        Verify a modal/dialogue container AND its visible interactive/content children
        fit horizontally within [0, window.innerWidth], catching overflow masked by
        `overflow: hidden` on parent overlays (e.g., D-03 & 360x640 modals).
        """
        audit = self.page.evaluate(
            """({ sel, tol }) => {
              const container = document.querySelector(sel);
              if (!container) return { ok: false, reason: `Container not found: ${sel}` };
              const cStyle = window.getComputedStyle(container);
              if (cStyle.display === 'none' || cStyle.visibility === 'hidden' || container.classList.contains('is-hidden')) {
                return { ok: false, reason: `Container not visible: ${sel}` };
              }
              const vw = window.innerWidth;
              const offenders = [];

              const isInsideBoundedXScroll = (el) => {
                let p = el.parentElement;
                while (p && p !== document.body && p !== document.documentElement) {
                  const ps = window.getComputedStyle(p);
                  if (ps.overflowX === 'auto' || ps.overflowX === 'scroll') {
                    const pr = p.getBoundingClientRect();
                    if (pr.left >= -tol && pr.right <= vw + tol) {
                      return true;
                    }
                  }
                  p = p.parentElement;
                }
                return false;
              };

              const checkEl = (el, isRoot) => {
                const cs = window.getComputedStyle(el);
                if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return;
                if (el.closest('.is-hidden')) return;
                const r = el.getBoundingClientRect();
                if (r.width <= 0 || r.height <= 0) return;
                if (!isRoot && isInsideBoundedXScroll(el)) return;
                if (r.left < -tol || r.right > vw + tol) {
                  offenders.push({
                    tag: el.tagName.toLowerCase(),
                    id: el.id || '',
                    cls: typeof el.className === 'string' ? el.className.slice(0, 60) : '',
                    text: (el.textContent || '').trim().slice(0, 40),
                    left: Math.round(r.left * 10) / 10,
                    right: Math.round(r.right * 10) / 10,
                    vw,
                  });
                }
              };

              checkEl(container, true);
              const children = container.querySelectorAll(
                'button, a, input, select, .ec-tab, .dialogue-choice-btn, ' +
                '#dialogue-speaker, #dialogue-text, .ec-modal__header, .ec-modal__title, ' +
                '.ec-modal__footer, .ec-modal__dialog, .ec-modal__panel'
              );
              for (const child of children) {
                if (child.closest('.timeline-viewport, .timeline-canvas-wrap, .timeline-scroll, .timeline-graph-viewport')) {
                  continue;
                }
                checkEl(child, false);
              }
              return { ok: offenders.length === 0, vw, offenders };
            }""",
            {"sel": container_selector, "tol": tolerance},
        )
        assert audit.get("ok"), (
            f"Viewport horizontal containment failed ({context_label or container_selector}): {audit}"
        )

    def assert_dialogue_layout_and_no_toast_obstruction(
        self,
        vw: float,
        vh: float,
        context_label: str = "",
        *,
        check_mobile_keycaps: bool = False,
        check_combo_overlap: bool = False,
    ) -> list[dict[str, Any]]:
        """
        Comprehensive opaque-box dialogue verification covering:
          - D-03: #dialogue-box & choices horizontal containment (left >= -2, right <= vw + 2)
          - D-04: #dialogue-box vertical containment (top >= -2, bottom <= vh + 2) & speaker/text reachability
          - D-05: No visible .ec-toast overlapping #dialogue-choices/.dialogue-choice-btn AND
                  elementFromPoint(cx, cy) resolves to the choice button (or descendant)
          - D-11: Optional mobile keycap leak check (no [Space] or "(or press 1")
          - D-12: Optional combo badge non-overlap with #dialogue-portrait-frame
        """
        audit = self.page.evaluate(
            """({ vw, vh, checkMobileKeycaps, checkComboOverlap }) => {
              const box = document.getElementById('dialogue-box');
              if (!box) return { ok: false, reason: '#dialogue-box missing' };
              const boxStyle = window.getComputedStyle(box);
              const br = box.getBoundingClientRect();
              const isScrollableY = boxStyle.overflowY === 'auto' || boxStyle.overflowY === 'scroll';

              const speaker = document.getElementById('dialogue-speaker');
              const textEl = document.getElementById('dialogue-text');
              const sr = speaker ? speaker.getBoundingClientRect() : null;
              const tr = textEl ? textEl.getBoundingClientRect() : null;

              const choicesWrap = document.getElementById('dialogue-choices');
              const choiceBtns = choicesWrap
                ? Array.from(choicesWrap.querySelectorAll('button.dialogue-choice-btn'))
                : [];

              const choices = [];
              for (let idx = 0; idx < choiceBtns.length; idx++) {
                const b = choiceBtns[idx];
                if (isScrollableY) {
                  b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                }
                const r = b.getBoundingClientRect();
                const cx = Math.min(vw - 2, Math.max(2, r.left + r.width / 2));
                const cy = Math.min(vh - 2, Math.max(2, r.top + r.height / 2));
                const hit = document.elementFromPoint(cx, cy);
                const hitIsChoice = Boolean(hit && (hit === b || b.contains(hit)));
                const hitDesc = hit
                  ? `${hit.tagName.toLowerCase()}#${hit.id || ''}.${typeof hit.className === 'string' ? hit.className : ''}`
                  : 'null';
                choices.push({
                  index: idx,
                  id: b.id,
                  text: (b.textContent || '').trim(),
                  left: r.left, top: r.top, right: r.right, bottom: r.bottom,
                  width: r.width, height: r.height,
                  hitIsChoice,
                  hitDesc,
                });
              }

              // Visible toasts check (D-05): check overlap against #dialogue-choices and every choice button
              const overlay = document.getElementById('dialogue-overlay');
              const overlayZ = overlay ? (parseInt(window.getComputedStyle(overlay).zIndex, 10) || 0) : 0;
              const toastOverlaps = [];
              const toasts = Array.from(document.querySelectorAll('.ec-toast'));
              for (const t of toasts) {
                const ts = window.getComputedStyle(t);
                const tc = t.closest('.toast-container');
                const tcs = tc ? window.getComputedStyle(tc) : null;
                if (ts.display === 'none' || ts.visibility === 'hidden' || parseFloat(ts.opacity) <= 0.05) continue;
                if (tcs && (tcs.display === 'none' || tcs.visibility === 'hidden' || parseFloat(tcs.opacity) <= 0.05)) continue;
                const trct = t.getBoundingClientRect();
                if (trct.width <= 0 || trct.height <= 0) continue;
                const containerZ = tcs ? (parseInt(tcs.zIndex, 10) || 0) : 0;
                const toastZ = parseInt(ts.zIndex, 10) || containerZ;
                if (toastZ < overlayZ && overlayZ > 0) continue;
                for (const c of choices) {
                  const xo = Math.min(trct.right, c.right) - Math.max(trct.left, c.left);
                  const yo = Math.min(trct.bottom, c.bottom) - Math.max(trct.top, c.top);
                  if (xo > 1 && yo > 1) {
                    toastOverlaps.push({
                      toastText: (t.textContent || '').trim().slice(0, 60),
                      toastRect: { left: trct.left, top: trct.top, right: trct.right, bottom: trct.bottom },
                      choiceId: c.id,
                      toastZ,
                      overlayZ,
                    });
                  }
                }
              }

              // Keycap leakage check (D-11)
              const promptEl = document.getElementById('dialogue-advance-prompt') || box.querySelector('.dialogue-footer, .dialogue-hint');
              const promptText = promptEl ? (promptEl.textContent || '').trim() : '';
              const boxFooterText = (box.textContent || '');
              const leakedKeycaps = checkMobileKeycaps && (
                /\\[space\\]/i.test(promptText) ||
                /\\(or press 1/i.test(promptText) ||
                /\\[space\\]/i.test(boxFooterText) ||
                /\\(or press 1/i.test(boxFooterText)
              );

              // Combo badge vs portrait frame overlap (D-12)
              let comboPortraitOverlap = false;
              let comboInfo = null;
              if (checkComboOverlap) {
                const combo = document.getElementById('hud-combo-badge');
                const portrait = document.getElementById('dialogue-portrait-frame');
                if (combo && portrait) {
                  const cs = window.getComputedStyle(combo);
                  const ps = window.getComputedStyle(portrait);
                  const cr = combo.getBoundingClientRect();
                  const pr = portrait.getBoundingClientRect();
                  const comboVisible = !combo.classList.contains('is-hidden')
                    && cs.display !== 'none' && cs.visibility !== 'hidden'
                    && parseFloat(cs.opacity) > 0.05 && cr.width > 0 && cr.height > 0;
                  const portVisible = !portrait.classList.contains('is-hidden')
                    && ps.display !== 'none' && ps.visibility !== 'hidden'
                    && pr.width > 0 && pr.height > 0;
                  if (comboVisible && portVisible) {
                    const xo = Math.min(cr.right, pr.right) - Math.max(cr.left, pr.left);
                    const yo = Math.min(cr.bottom, pr.bottom) - Math.max(cr.top, pr.top);
                    if (xo > 1 && yo > 1) {
                      comboPortraitOverlap = true;
                      comboInfo = { comboRect: cr, portraitRect: pr };
                    }
                  }
                }
              }

              // Restore scrollTop to top after inspection if scrollable
              if (isScrollableY) box.scrollTop = 0;

              return {
                ok: true,
                boxRect: { left: br.left, top: br.top, right: br.right, bottom: br.bottom, width: br.width, height: br.height },
                isScrollableY,
                speakerRect: sr ? { left: sr.left, top: sr.top, right: sr.right, bottom: sr.bottom } : null,
                textRect: tr ? { left: tr.left, top: tr.top, right: tr.right, bottom: tr.bottom } : null,
                choices,
                toastOverlaps,
                leakedKeycaps,
                promptText,
                comboPortraitOverlap,
                comboInfo,
              };
            }""",
            {
                "vw": vw,
                "vh": vh,
                "checkMobileKeycaps": check_mobile_keycaps,
                "checkComboOverlap": check_combo_overlap,
            },
        )
        assert audit.get("ok"), f"Dialogue layout audit failed ({context_label}): {audit}"
        br = audit["boxRect"]
        assert br["left"] >= -2 and br["right"] <= vw + 2, (
            f"[{context_label}] #dialogue-box overflows viewport horizontally (D-03): "
            f"left={br['left']:.1f}, right={br['right']:.1f}, vw={vw}"
        )
        assert br["top"] >= -2 and br["bottom"] <= vh + 2, (
            f"[{context_label}] #dialogue-box clipped vertically outside viewport (D-04): "
            f"top={br['top']:.1f}, bottom={br['bottom']:.1f}, vh={vh}"
        )
        sr = audit["speakerRect"]
        tr = audit["textRect"]
        if sr is not None:
            assert sr["top"] >= -2 and sr["left"] >= -2 and sr["right"] <= vw + 2, (
                f"[{context_label}] #dialogue-speaker pushed off-screen (D-04): {sr}"
            )
        if tr is not None:
            assert tr["top"] >= -2 and tr["left"] >= -2 and tr["right"] <= vw + 2, (
                f"[{context_label}] #dialogue-text pushed off-screen (D-04): {tr}"
            )

        choices = audit["choices"]
        clipped = [
            c
            for c in choices
            if c["left"] < -2
            or c["right"] > vw + 2
            or c["top"] < -2
            or c["bottom"] > vh + 2
            or c["height"] < 28
        ]
        assert not clipped, (
            f"[{context_label}] Dialogue choice button(s) clipped outside {vw}x{vh}: {clipped}"
        )
        blocked_hits = [c for c in choices if not c["hitIsChoice"]]
        assert not blocked_hits, (
            f"[{context_label}] Dialogue choice button(s) obstructed by another element (elementFromPoint): {blocked_hits}"
        )
        assert not audit["toastOverlaps"], (
            f"[{context_label}] Toast notification(s) overlap #dialogue-choices (D-05): {audit['toastOverlaps']}"
        )
        if check_mobile_keycaps:
            assert not audit["leakedKeycaps"], (
                f"[{context_label}] Desktop keycap prompt leaked on mobile dialogue (D-11): {audit['promptText']!r}"
            )
        if check_combo_overlap:
            assert not audit["comboPortraitOverlap"], (
                f"[{context_label}] #hud-combo-badge overlaps #dialogue-portrait-frame (D-12): {audit['comboInfo']}"
            )
        return choices

    def inspect_mute_button(self) -> dict[str, Any]:
        """Inspect #btn-hud-mute size and visible text or <svg> icon content (D-06)."""
        return self.page.evaluate(
            """() => {
              const btn = document.getElementById('btn-hud-mute');
              if (!btn) return { exists: false };
              const cs = window.getComputedStyle(btn);
              const r = btn.getBoundingClientRect();
              const visibleChildren = Array.from(btn.querySelectorAll('*')).filter((el) => {
                const ecs = window.getComputedStyle(el);
                if (ecs.display === 'none' || ecs.visibility === 'hidden' || parseFloat(ecs.opacity) === 0) return false;
                const cr = el.getBoundingClientRect();
                const tag = (el.tagName || '').toUpperCase();
                return cr.width > 0 && cr.height > 0 && ((el.textContent || '').trim().length > 0 || tag === 'SVG');
              });
              const innerText = (btn.innerText || '').trim();
              return {
                exists: true,
                visible: cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0,
                width: r.width,
                height: r.height,
                innerText,
                visibleContentCount: visibleChildren.length,
                hasVisibleContent: innerText.length > 0 || visibleChildren.length > 0,
              };
            }"""
        )

    def measure_effective_touch_labels(self) -> list[dict[str, Any]]:
        """
        Compute transform-aware effective rendered font size (px) of all
        #touch-controls .touch-btn__label elements, walking ancestor CSS
        `transform: scale(...)` matrices via DOMMatrix (D-10).
        """
        return self.page.evaluate(
            """() => {
              const getEffectiveScale = (el) => {
                let scale = 1.0;
                let cur = el;
                while (cur && cur.nodeType === 1) {
                  const tf = window.getComputedStyle(cur).transform;
                  if (tf && tf !== 'none') {
                    try {
                      const m = new DOMMatrix(tf);
                      const sx = Math.hypot(m.a, m.b);
                      const sy = Math.hypot(m.c, m.d);
                      const s = Math.min(sx, sy);
                      if (Number.isFinite(s) && s > 0) scale *= s;
                    } catch {}
                  }
                  cur = cur.parentElement;
                }
                return scale;
              };
              const labels = Array.from(document.querySelectorAll('#touch-controls .touch-btn__label'));
              return labels.map((el) => {
                const rawFontSize = parseFloat(window.getComputedStyle(el).fontSize || '0');
                const scale = getEffectiveScale(el);
                return {
                  text: (el.textContent || '').trim(),
                  rawFontSize: Math.round(rawFontSize * 100) / 100,
                  scale: Math.round(scale * 1000) / 1000,
                  effectiveFontSize: Math.round(rawFontSize * scale * 100) / 100,
                };
              });
            }"""
        )

    def measure_canvas_whiteout_ratio(self) -> dict[str, Any]:
        """
        Sample the central arena of #game-canvas to detect unbounded frameTelegraphs
        white/peach burn-in (D-02).
        """
        return self.page.evaluate(
            """() => {
              const c = document.getElementById('game-canvas');
              if (!c || c.width === 0 || c.height === 0) return { ok: false, nearWhiteRatio: 0 };
              const tmp = document.createElement('canvas');
              tmp.width = 160;
              tmp.height = 90;
              const tctx = tmp.getContext('2d');
              tctx.drawImage(c, 0, 0, 160, 90);
              const d = tctx.getImageData(16, 12, 128, 66).data;
              let nearWhite = 0;
              const total = d.length / 4;
              for (let i = 0; i < d.length; i += 4) {
                const r = d[i], g = d[i + 1], b = d[i + 2];
                if (r >= 230 && g >= 195 && b >= 160) {
                  nearWhite++;
                }
              }
              return {
                ok: true,
                nearWhitePixels: nearWhite,
                totalPixels: total,
                nearWhiteRatio: total > 0 ? nearWhite / total : 0,
              };
            }"""
        )

    def get_combo_rank(self) -> str | None:
        """
        Read current Combo Rank ('D'|'C'|'B'|'A'|'S'|'SSS') via optional
        window.__EMBERCLOCK__.getComboRank() hook OR visible HUD combo rank badge.
        """
        val = self.page.evaluate(
            """() => {
              if (window.__EMBERCLOCK__ && typeof window.__EMBERCLOCK__.getComboRank === 'function') {
                return String(window.__EMBERCLOCK__.getComboRank() || '').trim().toUpperCase();
              }
              const candidates = [
                document.querySelector('#hud-combo-rank'),
                document.querySelector('[id*="combo-rank"]'),
                document.querySelector('.hud-combo__rank, .combo-rank'),
                document.getElementById('hud-combo-badge'),
              ].filter(Boolean);
              for (const el of candidates) {
                const txt = (el.textContent || '').trim().toUpperCase();
                const m = txt.match(/\\b(SSS|S|A|B|C|D)\\b/);
                if (m) return m[1];
              }
              return null;
            }"""
        )
        return val if val in ("D", "C", "B", "A", "S", "SSS") else None

    def open_chrono_nexus_panel(self) -> str | None:
        """Click a visible Chrono Nexus button (not a modal div!) or fall back to openChronoNexus()."""
        return self.page.evaluate(
            """() => {
              const btns = Array.from(document.querySelectorAll(
                'button#btn-title-nexus, button#btn-hud-nexus, button[id*="chrono-nexus"], button[id*="nexus"]'
              ));
              for (const btn of btns) {
                const cs = window.getComputedStyle(btn);
                const r = btn.getBoundingClientRect();
                if (!btn.classList.contains('is-hidden') && cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0) {
                  btn.click();
                  return 'button:' + btn.id;
                }
              }
              if (window.__EMBERCLOCK__ && typeof window.__EMBERCLOCK__.openChronoNexus === 'function') {
                window.__EMBERCLOCK__.openChronoNexus();
                return 'hook';
              }
              return null;
            }"""
        )

    def canvas_has_rendered_pixels(self) -> dict[str, Any]:
        """Verify #game-canvas has non-zero dimensions and varied non-blank pixels."""
        return self.page.evaluate(
            """() => {
              const canvas = document.getElementById('game-canvas');
              if (!canvas) return { ok: false, reason: 'missing canvas' };
              const w = canvas.width;
              const h = canvas.height;
              const rect = canvas.getBoundingClientRect();
              if (w === 0 || h === 0 || rect.width === 0 || rect.height === 0) {
                return { ok: false, reason: `zero size ${w}x${h}` };
              }
              const tmp = document.createElement('canvas');
              tmp.width = 64;
              tmp.height = 36;
              const ctx = tmp.getContext('2d');
              ctx.drawImage(canvas, 0, 0, 64, 36);
              const data = ctx.getImageData(0, 0, 64, 36).data;
              const buckets = new Set();
              let nonBlack = 0;
              for (let i = 0; i < data.length; i += 4) {
                const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
                if (a > 0 && (r + g + b) > 15) nonBlack++;
                buckets.add(`${r >> 4},${g >> 4},${b >> 4}`);
              }
              return {
                ok: nonBlack > 40 && buckets.size >= 3,
                width: w,
                height: h,
                cssWidth: rect.width,
                cssHeight: rect.height,
                nonBlack,
                distinctColors: buckets.size,
              };
            }"""
        )

    def skip_dialogue_if_open(self, max_scenes: int = 4) -> None:
        """
        Cleanly skip any open non-choice dialogue scenes (handles intro + ch1_arrival).
        Invokes the Skip button directly via DOM click so overlaid toasts cannot steal
        pointer coordinates, and falls back to Space if lines remain.
        """
        for _ in range(max_scenes):
            self.page.wait_for_timeout(100)
            st = self.state()
            if st.get("activeOverlay") != "dialogue":
                return
            has_choices = self.page.evaluate(
                """() => {
                  const wrap = document.getElementById('dialogue-choices');
                  return Boolean(wrap && !wrap.classList.contains('is-hidden') &&
                    wrap.querySelectorAll('button.dialogue-choice-btn').length > 0);
                }"""
            )
            if has_choices:
                return
            clicked = self.page.evaluate(
                """() => {
                  const b = document.getElementById('btn-dialogue-skip');
                  if (b && !b.disabled && !b.classList.contains('is-hidden')) {
                    b.click();
                    return true;
                  }
                  return false;
                }"""
            )
            if not clicked:
                self.page.keyboard.press("Space")
            self.page.wait_for_timeout(140)
            if self.state().get("activeOverlay") == "dialogue":
                # Fallback advance in case skip was blocked on a final non-choice line
                self.page.keyboard.press("Space")
                self.page.wait_for_timeout(100)

    def start_new_chronicle(self, skip_intro: bool = True) -> dict[str, Any]:
        """Click #btn-new-chronicle and optionally skip intro dialogue(s) into live play."""
        self.page.click("#btn-new-chronicle")
        self.page.wait_for_timeout(180)
        if skip_intro:
            self.skip_dialogue_if_open(max_scenes=4)
            return self.wait_for_state(
                "(s) => s.mode === 'playing' && s.activeOverlay === 'none'",
                timeout_ms=6000,
            )
        return self.state()

    def trigger_boss_and_enter_fight(self) -> dict[str, Any]:
        """Trigger current chapter boss and skip pre-boss dialogue into active boss fight."""
        self.page.evaluate("() => window.__EMBERCLOCK__.triggerChapterBoss()")
        self.page.wait_for_timeout(220)
        self.skip_dialogue_if_open(max_scenes=3)
        return self.wait_for_state(
            "(s) => s.boss !== null && s.activeOverlay === 'none'",
            timeout_ms=6000,
        )

    def advance_dialogue_to_choices(self, max_steps: int = 18) -> list[dict[str, Any]]:
        """Advance an open dialogue until .dialogue-choice-btn buttons appear."""
        for _ in range(max_steps):
            choices_visible = self.page.evaluate(
                """() => {
                  const wrap = document.getElementById('dialogue-choices');
                  if (!wrap || wrap.classList.contains('is-hidden')) return [];
                  const btns = Array.from(wrap.querySelectorAll('button.dialogue-choice-btn'));
                  return btns.map((b, idx) => {
                    const r = b.getBoundingClientRect();
                    return {
                      index: idx,
                      id: b.id,
                      text: (b.textContent || '').trim(),
                      left: r.left,
                      top: r.top,
                      right: r.right,
                      bottom: r.bottom,
                      width: r.width,
                      height: r.height,
                      disabled: b.disabled,
                    };
                  });
                }"""
            )
            if choices_visible:
                return choices_visible
            self.page.keyboard.press("Space")
            self.page.wait_for_timeout(110)
        raise AssertionError("Dialogue did not present choices within step limit")

    def buy_and_equip_relic(self, relic_id: str) -> None:
        """Purchase a relic (if unowned) and ensure it is equipped (accounting for auto-equip)."""
        btn = self.page.locator(f"#btn-relic-action-{relic_id}")
        assert btn.count() > 0, f"Relic action button #btn-relic-action-{relic_id} not found"
        txt = (btn.text_content() or "").strip().lower()
        if txt.startswith("buy"):
            assert not btn.is_disabled(), f"Cannot buy relic {relic_id}: button disabled ({txt!r})"
            btn.click()
            self.page.wait_for_timeout(70)
            txt = (btn.text_content() or "").strip().lower()
        if txt == "equip":
            assert not btn.is_disabled(), f"Cannot equip relic {relic_id}: button disabled"
            btn.click()
            self.page.wait_for_timeout(70)

    def choose_dialogue_option(self, index: int) -> None:
        """Click the Nth visible dialogue choice button and wait for choices panel to close."""
        btn = self.page.locator("button.dialogue-choice-btn").nth(index)
        assert btn.count() > 0, f"Dialogue choice index {index} not found"
        btn.click()
        self.page.wait_for_function(
            """() => {
              const el = document.getElementById('dialogue-choices');
              return !el || el.classList.contains('is-hidden');
            }""",
            timeout=3000,
        )
        self.page.wait_for_timeout(120)

    def empower_player_via_forge(self, shards: int = 4000, cores: int = 8) -> None:
        """Grant resources via QA hook and purchase blade/plating upgrades + damage relics via Forge UI."""
        self.page.evaluate(
            f"() => window.__EMBERCLOCK__.grantResources({int(shards)}, {int(cores)})"
        )
        self.page.evaluate("() => window.__EMBERCLOCK__.openModal('forge')")
        self.page.wait_for_timeout(120)
        # Max blade & plating tracks via real button clicks
        for track in ("blade", "plating", "astrolabe"):
            for _ in range(5):
                btn = self.page.locator(f"#btn-upgrade-{track}")
                if btn.count() == 0 or btn.is_disabled():
                    break
                btn.click()
                self.page.wait_for_timeout(40)
        # Switch to Relics tab and buy + equip combat relics
        self.page.click("#tab-forge-relics")
        self.page.wait_for_timeout(80)
        for relic_id in ("cinder_edge", "clockwork_overdrive", "pendulum_metronome", "hourglass_heart"):
            self.buy_and_equip_relic(relic_id)
        self.page.click("#btn-forge-close")
        self.page.wait_for_timeout(120)

    def defeat_active_boss_via_combat(self, max_seconds: float = 16.0) -> dict[str, Any]:
        """
        Genuinely fight and defeat the currently active chapter boss using real
        keyboard movement, Chrono Stasis (Q), Overdrive (R), and Emberblade slashes (J).
        Steers dynamically toward boss.pos (when exposed) with tight attack cadence.
        """
        deadline = time.monotonic() + max_seconds
        step = 0
        while time.monotonic() < deadline:
            st = self.state()
            if st["activeOverlay"] in ("dialogue", "victory", "gameover"):
                return st
            boss = st.get("boss")
            if boss is None:
                return st
            px = st["player"]["pos"]["x"]
            py = st["player"]["pos"]["y"]

            bpos = boss.get("pos") if isinstance(boss, dict) else None
            tx = float(bpos["x"]) if isinstance(bpos, dict) and "x" in bpos else 1350.0
            ty = float(bpos["y"]) if isinstance(bpos, dict) and "y" in bpos else 500.0

            keys_to_hold: list[str] = []
            if px < tx - 55:
                keys_to_hold.append("KeyD")
            elif px > tx + 55:
                keys_to_hold.append("KeyA")
            if py < ty - 50:
                keys_to_hold.append("KeyS")
            elif py > ty + 50:
                keys_to_hold.append("KeyW")

            for k in keys_to_hold:
                self.page.keyboard.down(k)

            if step % 5 == 0 and st["player"]["chrono"] >= 30:
                self.page.keyboard.press("KeyQ")
            if step % 8 == 0 and st["player"]["chrono"] >= 90:
                self.page.keyboard.press("KeyR")

            # Rapid 3-hit combo bursts
            for _ in range(3):
                self.page.keyboard.press("KeyJ")
                self.page.wait_for_timeout(65)

            for k in keys_to_hold:
                self.page.keyboard.up(k)

            step += 1

        final_st = self.state()
        raise AssertionError(
            f"Boss was not defeated within {max_seconds:.1f}s; "
            f"boss={final_st.get('boss')}, player_hp={final_st.get('player', {}).get('hp')}, "
            f"overlay={final_st.get('activeOverlay')}"
        )

    # -------------------------------------------------------------------------
    # BROWSER-NATIVE WEBSOCKET AGENTS SDK CLIENT
    # -------------------------------------------------------------------------

    def agents_ws_session(
        self,
        ws_url: str,
        *,
        wait_initial_state: bool = True,
        rpcs: list[dict[str, Any]] | None = None,
        streaming_rpc: dict[str, Any] | None = None,
        spoof_state_write: dict[str, Any] | None = None,
        timeout_ms: int = 4500,
    ) -> dict[str, Any]:
        """
        Execute a real browser WebSocket session against a Cloudflare Agents SDK
        endpoint using the official JSON wire protocol:
          - Server frames: cf_agent_identity, cf_agent_state, cf_agent_state_error, rpc
          - Client RPC: { type: 'rpc', id, method, args }
          - Streaming RPC: { type: 'rpc', id, success: true, result, done: false } ... done: true
          - Spoofed state write: { type: 'cf_agent_state', state: ... }
        """
        payload = {
            "wsUrl": ws_url,
            "waitInitialState": wait_initial_state,
            "rpcs": rpcs or [],
            "streamingRpc": streaming_rpc,
            "spoofStateWrite": spoof_state_write,
            "timeoutMs": timeout_ms,
        }
        return self.page.evaluate(
            """(cfg) => new Promise((resolve) => {
              const result = {
                opened: false,
                errored: false,
                closed: false,
                closeCode: null,
                closeReason: '',
                timedOut: false,
                identity: null,
                initialState: null,
                latestState: null,
                stateUpdates: [],
                stateErrors: [],
                rpcResults: {},
                streamChunks: [],
                streamDone: null,
                rawFrames: [],
              };

              let settled = false;
              let ws = null;
              const finish = (timedOut = false) => {
                if (settled) return;
                settled = true;
                result.timedOut = timedOut;
                try {
                  if (ws && ws.readyState === WebSocket.OPEN) {
                    ws.close(1000, 'e2e_done');
                  }
                } catch {}
                resolve(result);
              };

              const timer = setTimeout(() => finish(true), cfg.timeoutMs);

              let rpcIdx = 0;
              let inFlightRpcId = null;
              let streamId = null;
              let streamStarted = false;
              let spoofSent = false;
              let waitingSpoofAck = false;
              let actionsStarted = false;
              let finishScheduled = false;

              const maybeFinishIfDone = () => {
                if (!actionsStarted || finishScheduled) return;
                if (cfg.waitInitialState && result.initialState === null) return;
                if (rpcIdx < cfg.rpcs.length || inFlightRpcId !== null) return;
                if (cfg.streamingRpc && result.streamDone === null) return;
                if (cfg.spoofStateWrite !== null && cfg.spoofStateWrite !== undefined && (!spoofSent || waitingSpoofAck)) return;
                finishScheduled = true;
                clearTimeout(timer);
                setTimeout(() => finish(false), 60);
              };

              const sendNextAction = () => {
                if (!ws || ws.readyState !== WebSocket.OPEN) return;

                // Strictly sequential RPC dispatch: await reply for rpc[i] before sending rpc[i+1]
                if (rpcIdx < cfg.rpcs.length) {
                  if (inFlightRpcId !== null) return;
                  const idx = rpcIdx++;
                  const call = cfg.rpcs[idx];
                  const id = call.id || `rpc_${idx}_${Date.now()}`;
                  inFlightRpcId = id;
                  ws.send(JSON.stringify({
                    type: 'rpc',
                    id,
                    method: call.method,
                    args: call.args || [],
                  }));
                  return;
                }

                if (inFlightRpcId !== null) return;

                if (cfg.streamingRpc && !streamStarted) {
                  streamStarted = true;
                  streamId = cfg.streamingRpc.id || `stream_${Date.now()}`;
                  ws.send(JSON.stringify({
                    type: 'rpc',
                    id: streamId,
                    method: cfg.streamingRpc.method,
                    args: cfg.streamingRpc.args || [],
                  }));
                  return;
                }

                if (streamId !== null && result.streamDone === null) return;

                if (cfg.spoofStateWrite !== null && cfg.spoofStateWrite !== undefined && !spoofSent) {
                  spoofSent = true;
                  waitingSpoofAck = true;
                  ws.send(JSON.stringify({
                    type: 'cf_agent_state',
                    state: cfg.spoofStateWrite,
                  }));
                  // Give server up to 900ms to send cf_agent_state_error or close
                  setTimeout(() => {
                    waitingSpoofAck = false;
                    maybeFinishIfDone();
                  }, 900);
                  return;
                }

                maybeFinishIfDone();
              };

              const startActions = () => {
                if (actionsStarted || !ws || ws.readyState !== WebSocket.OPEN) return;
                actionsStarted = true;
                sendNextAction();
              };

              try {
                ws = new WebSocket(cfg.wsUrl);
              } catch (err) {
                result.errored = true;
                result.closeReason = String(err);
                clearTimeout(timer);
                return finish(false);
              }

              ws.addEventListener('open', () => {
                result.opened = true;
                if (!cfg.waitInitialState) {
                  startActions();
                } else {
                  setTimeout(() => {
                    if (!actionsStarted && result.initialState !== null) {
                      startActions();
                    }
                  }, 150);
                }
              });

              ws.addEventListener('message', (ev) => {
                let msg;
                try {
                  msg = JSON.parse(String(ev.data));
                } catch {
                  result.rawFrames.push(String(ev.data).slice(0, 200));
                  return;
                }
                result.rawFrames.push(msg);

                if (msg.type === 'cf_agent_identity') {
                  result.identity = msg;
                } else if (msg.type === 'cf_agent_state') {
                  if (result.initialState === null) {
                    result.initialState = msg.state;
                  }
                  result.latestState = msg.state;
                  result.stateUpdates.push(msg.state);
                  if (!actionsStarted) {
                    startActions();
                  }
                } else if (msg.type === 'cf_agent_state_error') {
                  result.stateErrors.push(msg);
                  waitingSpoofAck = false;
                } else if (msg.type === 'rpc') {
                  if (streamId !== null && msg.id === streamId) {
                    if (msg.done === true || msg.success === false) {
                      result.streamDone = msg;
                      sendNextAction();
                    } else {
                      result.streamChunks.push(msg);
                    }
                  } else if (inFlightRpcId !== null && msg.id === inFlightRpcId) {
                    result.rpcResults[msg.id] = msg;
                    inFlightRpcId = null;
                    sendNextAction();
                  }
                }

                maybeFinishIfDone();
              });

              ws.addEventListener('error', () => {
                result.errored = true;
              });

              ws.addEventListener('close', (ev) => {
                result.closed = true;
                result.closeCode = ev.code;
                result.closeReason = ev.reason || '';
                clearTimeout(timer);
                finish(false);
              });
            })""",
            payload,
        )

    def agents_two_socket_sync(
        self,
        ws_url: str,
        *,
        client1_rpcs: list[dict[str, Any]],
        client2_rpcs: list[dict[str, Any]] | None = None,
        timeout_ms: int = 5500,
    ) -> dict[str, Any]:
        """Open two concurrent browser WebSockets to verify live presence & broadcast."""
        payload = {
            "wsUrl": ws_url,
            "client1Rpcs": client1_rpcs,
            "client2Rpcs": client2_rpcs or [],
            "timeoutMs": timeout_ms,
        }
        return self.page.evaluate(
            """(cfg) => new Promise((resolve) => {
              const out = {
                c1Opened: false,
                c2Opened: false,
                c1States: [],
                c2States: [],
                c1Rpcs: {},
                c2Rpcs: {},
                errors: [],
                timedOut: false,
              };
              let settled = false;
              let ws1 = null, ws2 = null;
              const finish = (timedOut = false) => {
                if (settled) return;
                settled = true;
                out.timedOut = timedOut;
                try { if (ws1 && ws1.readyState === WebSocket.OPEN) ws1.close(1000); } catch {}
                try { if (ws2 && ws2.readyState === WebSocket.OPEN) ws2.close(1000); } catch {}
                resolve(out);
              };
              const timer = setTimeout(() => finish(true), cfg.timeoutMs);

              let idx1 = 0, idx2 = 0;
              let inFlight1 = null, inFlight2 = null;
              let rpcsStarted = false;
              let doneScheduled = false;

              const sendNext1 = () => {
                if (!ws1 || ws1.readyState !== WebSocket.OPEN) return;
                if (inFlight1 !== null || idx1 >= cfg.client1Rpcs.length) return;
                const i = idx1++;
                const r = cfg.client1Rpcs[i];
                const id = r.id || `c1_rpc_${i}`;
                inFlight1 = id;
                ws1.send(JSON.stringify({ type: 'rpc', id, method: r.method, args: r.args || [] }));
              };

              const sendNext2 = () => {
                if (!ws2 || ws2.readyState !== WebSocket.OPEN) return;
                if (inFlight2 !== null || idx2 >= cfg.client2Rpcs.length) return;
                const i = idx2++;
                const r = cfg.client2Rpcs[i];
                const id = r.id || `c2_rpc_${i}`;
                inFlight2 = id;
                ws2.send(JSON.stringify({ type: 'rpc', id, method: r.method, args: r.args || [] }));
              };

              const startRpcsIfReady = () => {
                if (rpcsStarted || !out.c1Opened || !out.c2Opened) return;
                rpcsStarted = true;
                sendNext1();
                sendNext2();
                checkDone();
              };

              const checkDone = () => {
                if (!rpcsStarted || doneScheduled) return;
                const c1Done = idx1 >= cfg.client1Rpcs.length && inFlight1 === null;
                const c2Done = idx2 >= cfg.client2Rpcs.length && inFlight2 === null;
                if (c1Done && c2Done && out.c1States.length > 0 && out.c2States.length > 0) {
                  doneScheduled = true;
                  // Allow brief broadcast propagation to socket 2
                  setTimeout(() => {
                    clearTimeout(timer);
                    finish(false);
                  }, 300);
                }
              };

              const attach = (which) => {
                const ws = new WebSocket(cfg.wsUrl);
                ws.addEventListener('open', () => {
                  if (which === 1) out.c1Opened = true;
                  else out.c2Opened = true;
                  startRpcsIfReady();
                });
                ws.addEventListener('message', (ev) => {
                  let msg;
                  try { msg = JSON.parse(String(ev.data)); } catch { return; }
                  if (msg.type === 'cf_agent_state') {
                    if (which === 1) out.c1States.push(msg.state);
                    else out.c2States.push(msg.state);
                  } else if (msg.type === 'rpc') {
                    if (which === 1 && inFlight1 !== null && msg.id === inFlight1) {
                      out.c1Rpcs[msg.id] = msg;
                      inFlight1 = null;
                      sendNext1();
                    } else if (which === 2 && inFlight2 !== null && msg.id === inFlight2) {
                      out.c2Rpcs[msg.id] = msg;
                      inFlight2 = null;
                      sendNext2();
                    }
                  }
                  checkDone();
                });
                ws.addEventListener('error', () => {
                  out.errors.push(`ws${which}_error`);
                });
                ws.addEventListener('close', (ev) => {
                  if (!settled && ev.code !== 1000) {
                    out.errors.push(`ws${which}_close_${ev.code}`);
                    if (!out.c1Opened && !out.c2Opened) {
                      clearTimeout(timer);
                      finish(false);
                    }
                  }
                });
                return ws;
              };

              ws1 = attach(1);
              ws2 = attach(2);
            })""",
            payload,
        )


# =============================================================================
# SHARED E2E EXECUTION CONTEXT
# =============================================================================


class E2EContext:
    """Shared context across a test run with lazy single-Browser reuse and isolated contexts."""

    def __init__(
        self,
        base_url: str,
        browser_name: str = "chromium",
        timeout_sec: float = 30.0,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.browser_name = browser_name
        self.timeout_sec = timeout_sec
        self.http = HttpClient(self.base_url, timeout=min(12.0, timeout_sec))
        self._playwright: Playwright | None = None
        self._browser: Browser | None = None

    def _ensure_browser(self) -> Browser:
        if self._browser is not None:
            return self._browser
        if "PLAYWRIGHT_BROWSERS_PATH" not in os.environ and os.path.isdir("/opt/ms-playwright"):
            os.environ["PLAYWRIGHT_BROWSERS_PATH"] = "/opt/ms-playwright"
        self._playwright = sync_playwright().start()
        launcher = getattr(self._playwright, self.browser_name)
        launch_args = (
            ["--disable-gpu", "--disable-dev-shm-usage"]
            if self.browser_name == "chromium"
            else []
        )
        self._browser = launcher.launch(headless=True, args=launch_args)
        return self._browser

    def close(self) -> None:
        if self._browser is not None:
            try:
                self._browser.close()
            except (Exception, asyncio.CancelledError):
                pass
            self._browser = None
        if self._playwright is not None:
            try:
                self._playwright.stop()
            except (Exception, asyncio.CancelledError):
                pass
            self._playwright = None

    @contextlib.contextmanager
    def app_page(
        self,
        preset: ViewportPreset = DESKTOP_1280,
        *,
        pre_init_storage: dict[str, Any] | None = None,
        block_api: bool = False,
        block_agents: bool = False,
        wait_ready: bool = True,
    ) -> Iterator[AppSession]:
        """Yield a clean isolated browser context + loaded EMBERCLOCK page."""
        browser = self._ensure_browser()
        ctx_kwargs: dict[str, Any] = {
            "viewport": {"width": preset.width, "height": preset.height},
            "device_scale_factor": preset.device_scale_factor,
            "has_touch": preset.has_touch,
            "is_mobile": preset.is_mobile,
        }
        if preset.user_agent:
            ctx_kwargs["user_agent"] = preset.user_agent

        context = browser.new_context(**ctx_kwargs)
        try:
            if pre_init_storage:
                serialized = json.dumps(pre_init_storage)
                context.add_init_script(
                    f"""(() => {{
                      const seed = {serialized};
                      for (const [k, v] of Object.entries(seed)) {{
                        window.localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
                      }}
                    }})();"""
                )

            page = context.new_page()
            timeout_ms = int(min(10.0, self.timeout_sec) * 1000)
            page.set_default_timeout(timeout_ms)

            if block_api:
                page.route("**/api/**", lambda route: route.abort())
            if block_agents:
                page.route("**/agents/**", lambda route: route.abort())

            session = AppSession(context, page, self.base_url, preset)
            page.goto(self.base_url, wait_until="domcontentloaded")
            if wait_ready:
                page.wait_for_function(
                    "() => Boolean(window.__EMBERCLOCK__ && document.getElementById('title-screen'))",
                    timeout=timeout_ms,
                )
                page.wait_for_timeout(150)
            yield session
        finally:
            if self._browser is not None:
                try:
                    context.close()
                except (Exception, asyncio.CancelledError):
                    pass
