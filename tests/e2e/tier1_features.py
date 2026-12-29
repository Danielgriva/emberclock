"""
Tier 1 — Isolated Feature Coverage (30 Tests: 6 per Feature Area).

Feature Areas:
  - area_1_viewport_mobile  (6 tests)
  - area_2_gameplay_combat  (6 tests)
  - area_3_ui_story_modals  (6 tests)
  - area_4_rest_api         (6 tests)
  - area_5_agents_sdk       (6 tests)
"""

from __future__ import annotations

from datetime import datetime, timezone
import json
import math
import re
from typing import Any

from .harness import (
    DESKTOP_1280,
    MOBILE_LANDSCAPE,
    MOBILE_PORTRAIT,
    E2EContext,
    TestCase,
    extract_stream_text,
    find_revision_id,
    is_strict_int,
    make_valid_leaderboard_payload,
    make_valid_save_data,
    random_sync_code,
    rects_overlap,
    unique_tag,
)


# =============================================================================
# AREA 1 — DESKTOP & MOBILE VIEWPORT, RESPONSIVE & PWA SHELL (6 TESTS)
# =============================================================================


def t1_a1_desktop_1280x720_shell_canvas_zero_errors(ctx: E2EContext) -> None:
    with ctx.app_page(DESKTOP_1280) as app:
        assert app.is_visible("#title-screen"), "#title-screen should be visible on load"
        assert app.is_visible("#btn-new-chronicle"), "#btn-new-chronicle should be visible"
        heading = (app.page.text_content(".title-screen__heading") or "").strip()
        assert "EMBERCLOCK" in heading, f"Expected EMBERCLOCK heading, got {heading!r}"

        canvas_info = app.canvas_has_rendered_pixels()
        assert canvas_info["ok"], f"Canvas appears blank or collapsed: {canvas_info}"
        assert canvas_info["cssWidth"] >= 1200 and canvas_info["cssHeight"] >= 680, (
            f"Expected desktop canvas near 1280x720, got {canvas_info}"
        )

        app.assert_no_horizontal_overflow("desktop title 1280x720")
        app.assert_no_runtime_errors()


def t1_a1_mobile_portrait_390x844_touch_layout(ctx: E2EContext) -> None:
    with ctx.app_page(MOBILE_PORTRAIT) as app:
        assert app.is_visible("#title-screen"), "#title-screen should be visible in mobile portrait"
        app.assert_no_horizontal_overflow("mobile portrait title")

        st = app.start_new_chronicle(skip_intro=True)
        assert st["mode"] == "playing", f"Expected mode=playing, got {st['mode']}"
        assert st["touchControlsVisible"] is True, "Touch controls must be visible on 390x844 touch device"
        assert app.is_visible("#combat-hud"), "#combat-hud must be visible in gameplay"
        assert app.is_visible("#touch-controls"), "#touch-controls must be visible in mobile portrait"
        for sel in (
            "#touch-move-zone",
            "#touch-btn-attack",
            "#touch-btn-dash",
            "#touch-btn-parry",
            "#touch-btn-stasis",
            "#touch-btn-rewind",
        ):
            assert app.is_visible(sel), f"Mobile touch control {sel} should be visible"

        # D-14: Hidden mobile minimap must not retain an oversized 348x224 backing store
        mm_mob = app.page.evaluate(
            """() => {
              const c = document.getElementById('hud-minimap-canvas');
              const b = document.getElementById('hud-minimap-bezel');
              const bezelDisplay = b ? window.getComputedStyle(b).display : 'none';
              return {
                bezelDisplay,
                width: c ? c.width : 0,
                height: c ? c.height : 0,
              };
            }"""
        )
        if mm_mob["bezelDisplay"] == "none":
            assert mm_mob["width"] == 0 or mm_mob["height"] == 0 or (mm_mob["width"] * mm_mob["height"] <= 64), (
                f"Hidden mobile #hud-minimap-canvas retained oversized backing store (D-14): {mm_mob}"
            )

        # D-15: Mobile Portrait Timeline modal header non-truncation & selected node visible above inspector
        app.page.evaluate("() => window.__EMBERCLOCK__.openModal('timeline')")
        app.page.wait_for_timeout(200)
        tl_audit = app.page.evaluate(
            """() => {
              const m = document.getElementById('timeline-modal');
              if (!m) return { ok: false, reason: '#timeline-modal missing' };
              const hdr = m.querySelector('.ec-modal__header');
              const truncatedHdr = [];
              if (hdr) {
                for (const el of hdr.querySelectorAll('*')) {
                  const cs = window.getComputedStyle(el);
                  if (cs.display === 'none' || cs.visibility === 'hidden') continue;
                  if (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 2) {
                    truncatedHdr.push({
                      cls: el.className,
                      scrollWidth: el.scrollWidth,
                      clientWidth: el.clientWidth,
                      text: (el.textContent || '').trim().slice(0, 50),
                    });
                  }
                }
              }
              const sel = m.querySelector('.timeline-node.is-selected');
              const insp = document.getElementById('timeline-inspector');
              const sr = sel ? sel.getBoundingClientRect() : null;
              const ir = insp ? insp.getBoundingClientRect() : null;
              return {
                ok: true,
                truncatedHdr,
                selRect: sr ? { top: sr.top, bottom: sr.bottom, left: sr.left, right: sr.right } : null,
                inspRect: ir ? { top: ir.top, bottom: ir.bottom } : null,
              };
            }"""
        )
        assert tl_audit.get("ok"), f"Timeline mobile audit failed: {tl_audit}"
        assert not tl_audit["truncatedHdr"], (
            f"Mobile portrait Timeline header text truncated horizontally (D-15): {tl_audit['truncatedHdr']}"
        )
        if tl_audit["selRect"] and tl_audit["inspRect"]:
            assert tl_audit["selRect"]["bottom"] <= tl_audit["inspRect"]["top"] + 2, (
                f"Selected Timeline node is buried behind #timeline-inspector on mobile portrait (D-15): {tl_audit}"
            )
        app.page.click("#btn-timeline-close")
        app.page.wait_for_timeout(120)

        app.assert_no_horizontal_overflow("mobile portrait gameplay")
        app.assert_no_runtime_errors()


def t1_a1_mobile_landscape_844x390_touch_layout(ctx: E2EContext) -> None:
    with ctx.app_page(MOBILE_LANDSCAPE) as app:
        app.assert_no_horizontal_overflow("mobile landscape title")
        st = app.start_new_chronicle(skip_intro=True)
        assert st["mode"] == "playing"
        assert st["touchControlsVisible"] is True, "Touch controls must be visible on 844x390 landscape"
        assert app.is_visible("#combat-hud"), "#combat-hud must be visible in landscape"
        assert app.is_visible("#touch-controls"), "#touch-controls must be visible in landscape"
        app.assert_no_horizontal_overflow("mobile landscape gameplay")

        # Verify #btn-hud-mute is non-blank (icon <svg> OR innerText) and >= 44x44px in 844x390 landscape (D-06, D-09)
        mute_info = app.inspect_mute_button()
        assert mute_info.get("exists") and mute_info.get("visible"), f"#btn-hud-mute missing/hidden: {mute_info}"
        assert mute_info["width"] >= 43.5 and mute_info["height"] >= 43.5, (
            f"#btn-hud-mute smaller than 44x44px in landscape: {mute_info}"
        )
        assert mute_info["hasVisibleContent"], (
            f"#btn-hud-mute is visually blank in 844x390 landscape: {mute_info}"
        )

        # Also verify #btn-hud-mute remains non-blank (text OR <svg>) and >= 44x44px when touch controls are off (D-06)
        app.page.evaluate("() => window.__EMBERCLOCK__.setTouchControlsMode('off')")
        app.page.wait_for_timeout(120)
        mute_no_touch = app.inspect_mute_button()
        assert mute_no_touch.get("exists") and mute_no_touch.get("visible"), (
            f"#btn-hud-mute hidden in landscape no-touch mode: {mute_no_touch}"
        )
        assert mute_no_touch["hasVisibleContent"], (
            f"#btn-hud-mute becomes blank in 844x390 landscape when touch controls are off (D-06): {mute_no_touch}"
        )
        assert mute_no_touch["width"] >= 43.5 and mute_no_touch["height"] >= 43.5, (
            f"#btn-hud-mute smaller than 44x44px in landscape no-touch mode: {mute_no_touch}"
        )
        app.assert_no_runtime_errors()


def t1_a1_mobile_hit_targets_44px_and_touch_protection(ctx: E2EContext) -> None:
    required_hud_and_touch = [
        "#btn-hud-timeline",
        "#btn-hud-forge",
        "#btn-hud-codex",
        "#btn-hud-pause",
        "#btn-hud-mute",
        "#touch-btn-attack",
        "#touch-btn-dash",
        "#touch-btn-parry",
        "#touch-btn-stasis",
        "#touch-btn-rewind",
        "#touch-btn-overdrive",
    ]
    touch_only_sels = [
        "#touch-btn-attack",
        "#touch-btn-dash",
        "#touch-btn-parry",
        "#touch-btn-stasis",
        "#touch-btn-rewind",
        "#touch-btn-overdrive",
    ]

    def _audit_targets(app: Any, required_sels: list[str], optional_sels: list[str]) -> list[dict[str, Any]]:
        return app.page.evaluate(
            """({ req, opt }) => {
              const all = [...req.map((s) => ({ s, required: true })), ...opt.map((s) => ({ s, required: false }))];
              return all.map(({ s, required }) => {
                const el = document.querySelector(s);
                if (!el) return { sel: s, required, present: false, visible: false };
                const cs = window.getComputedStyle(el);
                const r = el.getBoundingClientRect();
                const visible = !el.classList.contains('is-hidden')
                  && cs.display !== 'none'
                  && cs.visibility !== 'hidden'
                  && r.width > 0 && r.height > 0;
                return {
                  sel: s,
                  required,
                  present: true,
                  visible,
                  width: Math.round(r.width * 100) / 100,
                  height: Math.round(r.height * 100) / 100,
                  touchAction: cs.touchAction,
                  callout: cs.getPropertyValue('-webkit-touch-callout'),
                  userSelect: cs.userSelect || cs.getPropertyValue('-webkit-user-select'),
                  text: (el.textContent || '').trim(),
                };
              });
            }""",
            {"req": required_sels, "opt": optional_sels},
        )

    # 1. Mobile Portrait (390x844): hit targets, touch protection, effective label size, cooldown collision, interact pill & modals
    with ctx.app_page(MOBILE_PORTRAIT) as app:
        app.start_new_chronicle(skip_intro=True)
        targets = _audit_targets(app, required_hud_and_touch, ["#btn-hud-fullscreen"])

        missing_req = [t for t in targets if t["required"] and not (t["present"] and t["visible"])]
        assert not missing_req, f"Required mobile portrait controls missing/hidden: {missing_req}"

        too_small = [
            t
            for t in targets
            if t["visible"] and (t["width"] < 43.5 or t["height"] < 43.5)
        ]
        assert not too_small, (
            f"Mobile portrait interactive controls smaller than 44x44px minimum (D-09): {too_small}"
        )

        # Verify touch-action protection on #game-canvas and all touch buttons + user-select: none
        canvas_ta = app.page.evaluate(
            "() => window.getComputedStyle(document.getElementById('game-canvas')).touchAction"
        )
        assert canvas_ta in ("none", "manipulation"), (
            f"Expected touch-action none/manipulation on #game-canvas, got {canvas_ta!r}"
        )
        for sel in touch_only_sels:
            t = next(x for x in targets if x["sel"] == sel)
            assert t["touchAction"] in ("none", "manipulation"), (
                f"Expected touch-action none/manipulation on {sel}, got {t['touchAction']!r}"
            )
            assert t["userSelect"] == "none", (
                f"Expected user-select: none on {sel}, got {t['userSelect']!r}"
            )

        # D-10: Transform-aware effective touch label font size >= 10px in portrait
        portrait_labels = app.measure_effective_touch_labels()
        assert len(portrait_labels) >= 4, f"Expected touch button labels in portrait, got {portrait_labels}"
        tiny_portrait = [lbl for lbl in portrait_labels if lbl["effectiveFontSize"] < 9.9]
        assert not tiny_portrait, (
            f"Portrait touch button labels below 10px effective rendered size (D-10): {tiny_portrait}"
        )

        # D-10: Trigger #touch-btn-stasis cooldown and verify cooldown text does not collide with visible icon/label
        app.page.keyboard.press("KeyQ")
        app.page.wait_for_timeout(150)
        cd_audit = app.page.evaluate(
            """() => {
              const btn = document.getElementById('touch-btn-stasis');
              if (!btn) return { ok: false, reason: 'missing #touch-btn-stasis' };
              const isVis = (el) => {
                if (!el) return false;
                const cs = window.getComputedStyle(el);
                const r = el.getBoundingClientRect();
                return cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity) > 0.1 && r.width > 0 && r.height > 0;
              };
              const icon = btn.querySelector('.touch-btn__icon');
              const label = btn.querySelector('.touch-btn__label');
              const cdEl = btn.querySelector('.touch-btn__cd, .touch-btn__cooldown, [class*="cd"], [class*="cooldown"]');
              const cdText = cdEl ? (cdEl.textContent || '').trim() : '';
              if (!cdEl || !isVis(cdEl) || !cdText) {
                return { ok: true, cdVisible: false };
              }
              const cr = cdEl.getBoundingClientRect();
              const overlaps = (a, b) => {
                const xo = Math.min(a.right, b.right) - Math.max(a.left, b.left);
                const yo = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
                return xo > 1 && yo > 1;
              };
              const iconCollision = isVis(icon) && overlaps(cr, icon.getBoundingClientRect());
              const labelCollision = isVis(label) && overlaps(cr, label.getBoundingClientRect());
              return {
                ok: !iconCollision && !labelCollision,
                cdVisible: true,
                cdText,
                iconCollision,
                labelCollision,
              };
            }"""
        )
        assert cd_audit.get("ok"), (
            f"#touch-btn-stasis cooldown number collides with visible icon or label (D-10): {cd_audit}"
        )

        # D-09 & D-11 & D-12: Walk near Ch1 Crucible Forge Anvil so #touch-btn-interact appears
        app.page.keyboard.down("KeyD")
        app.page.wait_for_timeout(520)
        app.page.keyboard.up("KeyD")
        app.page.keyboard.down("KeyW")
        for _ in range(8):
            app.page.wait_for_timeout(100)
            if app.is_visible("#touch-btn-interact"):
                break
        app.page.keyboard.up("KeyW")

        assert app.is_visible("#touch-btn-interact"), (
            f"Expected #touch-btn-interact visible near Ch1 Crucible Forge Anvil (pos={app.state()['player']['pos']})"
        )
        interact_rect = app.get_rect("#touch-btn-interact")
        assert interact_rect["width"] >= 43.5 and interact_rect["height"] >= 43.5, (
            f"#touch-btn-interact smaller than 44px minimum height/width (D-09): {interact_rect}"
        )
        interact_text = (app.page.text_content("#touch-btn-interact") or "").strip()
        assert "[f]" not in interact_text.lower(), (
            f"Desktop keycap [F] leaked into mobile #touch-btn-interact (D-11): {interact_text!r}"
        )
        if app.is_visible("#hud-combo-badge"):
            combo_rect = app.get_rect("#hud-combo-badge")
            assert not rects_overlap(combo_rect, interact_rect, tolerance=2.0), (
                f"#hud-combo-badge overlaps #touch-btn-interact in mobile portrait (D-12): "
                f"combo={combo_rect}, interact={interact_rect}"
            )

        # D-09 & D-11: Mobile Timeline modal controls >= 44px and no [ESC] desktop keycap
        app.page.evaluate("() => window.__EMBERCLOCK__.openModal('timeline')")
        app.page.wait_for_timeout(150)
        tl_targets = _audit_targets(
            app,
            ["#btn-timeline-close", "#btn-timeline-zoom-in", "#btn-timeline-zoom-out", "#btn-timeline-zoom-reset"],
            [],
        )
        tl_small = [t for t in tl_targets if not t["visible"] or t["width"] < 43.5 or t["height"] < 43.5]
        assert not tl_small, f"Mobile Timeline controls smaller than 44x44px (D-09): {tl_small}"
        tl_close_txt = next(t["text"] for t in tl_targets if t["sel"] == "#btn-timeline-close")
        assert "[esc]" not in tl_close_txt.lower(), (
            f"Desktop [ESC] keycap leaked on mobile #btn-timeline-close (D-11): {tl_close_txt!r}"
        )
        app.page.click("#btn-timeline-close")
        app.page.wait_for_timeout(100)

        # D-09 & D-11: Mobile Settings modal controls >= 44px and no [ESC] desktop keycap
        app.page.evaluate("() => window.__EMBERCLOCK__.openModal('settings')")
        app.page.wait_for_timeout(150)
        set_targets = _audit_targets(
            app,
            ["#btn-settings-close", "#setting-touch-mode", "#btn-settings-fullscreen", "#btn-settings-reset"],
            [],
        )
        set_small = [t for t in set_targets if not t["visible"] or t["width"] < 43.5 or t["height"] < 43.5]
        assert not set_small, f"Mobile Settings controls smaller than 44x44px (D-09): {set_small}"
        set_close_txt = next(t["text"] for t in set_targets if t["sel"] == "#btn-settings-close")
        assert "[esc]" not in set_close_txt.lower(), (
            f"Desktop [ESC] keycap leaked on mobile #btn-settings-close (D-11): {set_close_txt!r}"
        )
        app.page.click("#btn-settings-close")
        app.assert_no_runtime_errors()

    # 2. Mobile Landscape (844x390): >= 44x44px ALL HUD & touch targets + transform-aware >= 10px labels (D-09, D-10)
    with ctx.app_page(MOBILE_LANDSCAPE) as app:
        app.start_new_chronicle(skip_intro=True)
        land_targets = _audit_targets(app, required_hud_and_touch, ["#btn-hud-fullscreen"])
        missing_land = [t for t in land_targets if t["required"] and not (t["present"] and t["visible"])]
        assert not missing_land, f"Required mobile landscape controls missing/hidden: {missing_land}"

        small_land = [
            t
            for t in land_targets
            if t["visible"] and (t["width"] < 43.5 or t["height"] < 43.5)
        ]
        assert not small_land, (
            f"Mobile landscape interactive controls smaller than 44x44px minimum (D-09): {small_land}"
        )

        land_labels = app.measure_effective_touch_labels()
        assert len(land_labels) >= 4, f"Expected touch button labels in landscape, got {land_labels}"
        tiny_land = [lbl for lbl in land_labels if lbl["effectiveFontSize"] < 9.9]
        assert not tiny_land, (
            f"Landscape touch button labels below 10px effective rendered size (D-10): {tiny_land}"
        )
        app.assert_no_runtime_errors()


def t1_a1_pwa_manifest_and_icons_192_512(ctx: E2EContext) -> None:
    resp = ctx.http.get("/manifest.webmanifest")
    assert resp.status == 200, f"GET /manifest.webmanifest expected 200, got {resp.status}"
    manifest = resp.json()
    assert isinstance(manifest, dict), "manifest.webmanifest must be a JSON object"
    assert manifest.get("name"), "manifest missing `name`"
    assert manifest.get("short_name"), "manifest missing `short_name`"
    assert manifest.get("display") in ("standalone", "fullscreen", "minimal-ui"), (
        f"Unexpected manifest display mode: {manifest.get('display')!r}"
    )

    icons = manifest.get("icons")
    assert isinstance(icons, list) and len(icons) >= 2, f"Expected manifest icons array, got {icons!r}"
    sizes_present = {str(ic.get("sizes", "")).strip() for ic in icons if isinstance(ic, dict)}
    assert any("192x192" in s for s in sizes_present), (
        f"PWA manifest missing required 192x192 icon (found sizes: {sorted(sizes_present)})"
    )
    assert any("512x512" in s for s in sizes_present), (
        f"PWA manifest missing required 512x512 icon (found sizes: {sorted(sizes_present)})"
    )

    for ic in icons:
        src = ic.get("src")
        assert isinstance(src, str) and src.startswith("/"), f"Invalid icon src: {src!r}"
        img_resp = ctx.http.get(src)
        assert img_resp.status == 200, f"Icon {src} returned HTTP {img_resp.status}"
        ctype = img_resp.header("content-type")
        assert ctype.startswith("image/"), f"Icon {src} returned non-image Content-Type {ctype!r}"
        assert len(img_resp.body) > 100, f"Icon {src} body unexpectedly small ({len(img_resp.body)} bytes)"


def t1_a1_dynamic_input_switching_and_orientation_resize(ctx: E2EContext) -> None:
    with ctx.app_page(MOBILE_PORTRAIT) as app:
        st = app.start_new_chronicle(skip_intro=True)
        assert st["touchControlsVisible"] is True

        # Rotate portrait -> landscape
        app.page.set_viewport_size({"width": 844, "height": 390})
        app.page.evaluate("() => window.dispatchEvent(new Event('orientationchange'))")
        app.page.wait_for_timeout(250)
        app.assert_no_horizontal_overflow("after portrait->landscape rotation")
        land_dims = app.page.evaluate(
            "() => { const c = document.getElementById('game-canvas'); return { w: c.width, h: c.height }; }"
        )
        assert land_dims["w"] > land_dims["h"], f"Expected landscape canvas dims, got {land_dims}"

        # Rotate back landscape -> portrait
        app.page.set_viewport_size({"width": 390, "height": 844})
        app.page.evaluate("() => window.dispatchEvent(new Event('orientationchange'))")
        app.page.wait_for_timeout(250)
        app.assert_no_horizontal_overflow("after landscape->portrait rotation")
        port_dims = app.page.evaluate(
            "() => { const c = document.getElementById('game-canvas'); return { w: c.width, h: c.height }; }"
        )
        assert port_dims["h"] > port_dims["w"], f"Expected portrait canvas dims, got {port_dims}"

        # Two-way dynamic input switching in 'auto' mode (Feature #24):
        # mouse input hides touch rig, then touch pointerdown brings touch rig back!
        app.page.evaluate("() => window.__EMBERCLOCK__.setTouchControlsMode('auto')")
        app.page.wait_for_timeout(80)
        app.page.mouse.move(120, 320)
        app.page.wait_for_timeout(60)
        app.page.mouse.move(240, 360)
        app.page.evaluate(
            """() => {
              const canvas = document.getElementById('game-canvas');
              canvas.dispatchEvent(new PointerEvent('pointermove', {
                bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse',
                isPrimary: true, clientX: 240, clientY: 360,
              }));
            }"""
        )
        app.page.keyboard.press("KeyD")
        app.page.wait_for_timeout(180)
        assert app.state()["touchControlsVisible"] is False, (
            "Dynamic input switching failed: desktop mouse+keyboard input did not hide touch controls in 'auto' mode"
        )

        # Touch pointerdown must restore touch controls dynamically
        app.page.evaluate(
            """() => {
              const canvas = document.getElementById('game-canvas');
              canvas.dispatchEvent(new PointerEvent('pointerdown', {
                bubbles: true, cancelable: true, pointerId: 55, pointerType: 'touch',
                isPrimary: true, clientX: 195, clientY: 500,
              }));
              canvas.dispatchEvent(new PointerEvent('pointerup', {
                bubbles: true, cancelable: true, pointerId: 55, pointerType: 'touch',
                isPrimary: true, clientX: 195, clientY: 500,
              }));
            }"""
        )
        app.page.wait_for_timeout(180)
        assert app.state()["touchControlsVisible"] is True, (
            "Dynamic input switching failed: touch pointerdown did not restore touch controls in 'auto' mode"
        )

        # Explicit touch mode toggles via public API
        app.page.evaluate("() => window.__EMBERCLOCK__.setTouchControlsMode('off')")
        app.page.wait_for_timeout(100)
        assert app.state()["touchControlsVisible"] is False, "setTouchControlsMode('off') should hide touch rig"

        app.page.evaluate("() => window.__EMBERCLOCK__.setTouchControlsMode('on')")
        app.page.wait_for_timeout(100)
        assert app.state()["touchControlsVisible"] is True, "setTouchControlsMode('on') should show touch rig"

        app.page.evaluate("() => window.__EMBERCLOCK__.setTouchControlsMode('auto')")
        app.page.wait_for_timeout(100)
        assert app.state()["touchControlsVisible"] is True, "setTouchControlsMode('auto') should keep touch rig active after touch"
        app.assert_no_runtime_errors()


# =============================================================================
# AREA 2 — CORE GAMEPLAY, COMBAT & GO-WILD MECHANICS (6 TESTS)
# =============================================================================


def t1_a2_movement_and_three_hit_combo(ctx: E2EContext) -> None:
    with ctx.app_page(DESKTOP_1280) as app:
        st0 = app.start_new_chronicle(skip_intro=True)
        x0, y0 = st0["player"]["pos"]["x"], st0["player"]["pos"]["y"]

        app.page.keyboard.down("KeyD")
        app.page.wait_for_timeout(380)
        app.page.keyboard.up("KeyD")
        st1 = app.state()
        assert st1["player"]["pos"]["x"] >= x0 + 25, (
            f"Expected KeyD movement east: x0={x0}, x1={st1['player']['pos']['x']}"
        )

        app.page.keyboard.down("KeyS")
        app.page.wait_for_timeout(300)
        app.page.keyboard.up("KeyS")
        st2 = app.state()
        assert st2["player"]["pos"]["y"] >= y0 + 15, (
            f"Expected KeyS movement south: y0={y0}, y2={st2['player']['pos']['y']}"
        )

        # Engage Vulkan-09 / Ch1 enemies and execute 3-hit Emberblade combo (verifying real damage & combo hit)
        app.trigger_boss_and_enter_fight()
        boss_hp_before = app.state()["boss"]["hp"]
        app.page.keyboard.down("KeyD")
        app.page.wait_for_timeout(650)
        app.page.keyboard.up("KeyD")
        app.page.mouse.move(980, 360)
        max_combo = 0
        for _ in range(3):
            app.page.keyboard.press("KeyJ")
            app.page.wait_for_timeout(160)
            max_combo = max(max_combo, app.state()["player"]["comboCount"])

        st3 = app.state()
        boss_hp_after = st3["boss"]["hp"] if st3.get("boss") else 0
        assert st3["player"]["alive"] is True
        assert max_combo >= 1 or boss_hp_after < boss_hp_before, (
            f"Expected 3-hit KeyJ combo to hit target (max_combo={max_combo}, "
            f"boss_hp {boss_hp_before} -> {boss_hp_after})"
        )
        assert app.canvas_has_rendered_pixels()["ok"]
        app.assert_no_runtime_errors()


def t1_a2_heavy_charge_cleave_hold(ctx: E2EContext) -> None:
    with ctx.app_page(DESKTOP_1280) as app:
        app.start_new_chronicle(skip_intro=True)
        app.trigger_boss_and_enter_fight()

        # Walk close to Vulkan-09 inside boss arena so a 150px wide Heavy Charge Cleave connects
        app.page.keyboard.down("KeyD")
        app.page.wait_for_timeout(650)
        app.page.keyboard.up("KeyD")
        # Move mouse right of canvas center so aim faces boss
        app.page.mouse.move(960, 360)
        app.page.wait_for_timeout(120)

        # Hold KeyJ >= 550ms to charge Crucible Heavy Cleave, record boss HP just before release,
        # then release KeyJ and verify Heavy Charge Cleave fires on release and deals heavy damage.
        app.page.keyboard.down("KeyJ")
        app.page.wait_for_timeout(560)
        hp_before_release = app.state()["boss"]["hp"]
        app.page.keyboard.up("KeyJ")
        app.page.wait_for_timeout(220)
        after_st = app.state()
        boss_after = after_st.get("boss")
        hp_after_release = boss_after["hp"] if boss_after else 0

        dmg_on_release = hp_before_release - hp_after_release
        assert dmg_on_release >= 30, (
            f"Expected Heavy Charge Cleave on KeyJ release (>=550ms hold) to deal >=30 damage "
            f"to Vulkan-09, got delta={dmg_on_release} (before={hp_before_release}, after={hp_after_release})"
        )
        app.assert_no_runtime_errors()


def t1_a2_chrono_dash_two_charges_and_recharge(ctx: E2EContext) -> None:
    with ctx.app_page(DESKTOP_1280) as app:
        st0 = app.start_new_chronicle(skip_intro=True)
        assert st0["player"]["dashCharges"] == 2, (
            f"Expected fresh Chapter 1 start to have 2 base dash charges, got {st0['player']['dashCharges']}"
        )

        x0 = st0["player"]["pos"]["x"]
        app.page.keyboard.down("KeyD")
        app.page.keyboard.press("Space")
        app.page.wait_for_timeout(150)
        st1 = app.state()
        assert st1["player"]["dashCharges"] == 1, (
            f"Expected 1 dash charge remaining after 1st dash, got {st1['player']['dashCharges']}"
        )
        assert st1["player"]["pos"]["x"] > x0 + 25, (
            f"Expected dash displacement east: x0={x0}, x1={st1['player']['pos']['x']}"
        )

        # Spend 2nd dash charge
        app.page.wait_for_timeout(160)
        app.page.keyboard.press("Space")
        app.page.keyboard.up("KeyD")
        app.page.wait_for_timeout(140)
        st2 = app.state()
        assert st2["player"]["dashCharges"] == 0, (
            f"Expected 0 dash charges after 2nd consecutive dash, got {st2['player']['dashCharges']}"
        )

        # Wait for recharge
        st_recharged = app.wait_for_state("(s) => s.player.dashCharges >= 1", timeout_ms=3000)
        assert st_recharged["player"]["dashCharges"] >= 1
        app.assert_no_runtime_errors()


def t1_a2_timed_parry_and_overdrive(ctx: E2EContext) -> None:
    with ctx.app_page(DESKTOP_1280) as app:
        st0 = app.start_new_chronicle(skip_intro=True)
        assert st0["player"]["chrono"] >= 90

        # Desktop HUD must expose Overdrive [R] indicator/gauge (Feature #23)
        overdrive_el = app.page.evaluate(
            """() => {
              const hud = document.getElementById('combat-hud');
              if (!hud) return { found: false };
              const candidates = Array.from(hud.querySelectorAll('*')).filter((el) => {
                const id = (el.id || '').toLowerCase();
                const cls = (typeof el.className === 'string' ? el.className : '').toLowerCase();
                const txt = (el.textContent || '').toLowerCase();
                const matches = id.includes('overdrive') || cls.includes('overdrive') ||
                  (txt.includes('overdrive') && el.children.length <= 3);
                if (!matches) return false;
                const cs = window.getComputedStyle(el);
                const r = el.getBoundingClientRect();
                return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0;
              });
              return { found: candidates.length > 0, count: candidates.length };
            }"""
        )
        assert overdrive_el["found"], (
            "Desktop #combat-hud must display a visible Overdrive [R] gauge/control"
        )

        # Activate Timed Parry (KeyK) and verify HUD parry slot enters active/cooldown visual state
        parry_before = app.page.evaluate(
            """() => {
              const el = document.getElementById('hud-ability-parry') || document.getElementById('hud-slot-parry');
              return el ? el.className : null;
            }"""
        )
        assert parry_before is not None, "Expected #hud-ability-parry (or #hud-slot-parry) in desktop HUD"
        app.page.keyboard.press("KeyK")
        app.page.wait_for_timeout(90)
        parry_after = app.page.evaluate(
            """() => {
              const el = document.getElementById('hud-ability-parry') || document.getElementById('hud-slot-parry');
              return el ? { cls: el.className, active: el.classList.contains('is-active') || el.classList.contains('is-cooldown') } : null;
            }"""
        )
        assert parry_after and (parry_after["active"] or parry_after["cls"] != parry_before), (
            f"Expected KeyK Timed Parry to trigger active/cooldown visual state on parry HUD slot "
            f"(before={parry_before!r}, after={parry_after!r})"
        )

        # Activate Chrono Overdrive (KeyR) at full Chrono
        chrono_before = app.state()["player"]["chrono"]
        app.page.keyboard.press("KeyR")
        app.page.wait_for_timeout(200)
        chrono_after = app.state()["player"]["chrono"]
        assert chrono_after < chrono_before, (
            f"Expected KeyR Overdrive to consume Chrono energy (before={chrono_before}, after={chrono_after})"
        )
        app.assert_no_runtime_errors()


def t1_a2_chrono_stasis_and_echo_rewind(ctx: E2EContext) -> None:
    with ctx.app_page(DESKTOP_1280) as app:
        st0 = app.start_new_chronicle(skip_intro=True)
        chrono0 = st0["player"]["chrono"]

        # Cast Chrono Stasis (KeyQ)
        app.page.keyboard.press("KeyQ")
        st_stasis = app.wait_for_state("(s) => s.activeStasisFields >= 1", timeout_ms=1500)
        assert st_stasis["activeStasisFields"] >= 1
        assert st_stasis["player"]["chrono"] < chrono0, (
            f"Expected Chrono Stasis to spend Chrono: before={chrono0}, after={st_stasis['player']['chrono']}"
        )

        # Move east to build echo trail, then cast Echo Rewind (KeyE)
        app.page.keyboard.down("KeyD")
        app.page.wait_for_timeout(550)
        app.page.keyboard.up("KeyD")
        pos_before = app.state()["player"]["pos"]

        app.page.keyboard.press("KeyE")
        st_echo = app.wait_for_state("(s) => s.activeEchoClones >= 1", timeout_ms=1500)
        assert st_echo["activeEchoClones"] >= 1
        pos_after = st_echo["player"]["pos"]
        dist = math.hypot(pos_after["x"] - pos_before["x"], pos_after["y"] - pos_before["y"])
        assert dist >= 15, (
            f"Expected Echo Rewind to blink player back along trail: before={pos_before}, after={pos_after}"
        )
        app.assert_no_runtime_errors()


def t1_a2_boss_fight_and_boss_rush_launch(ctx: E2EContext) -> None:
    with ctx.app_page(DESKTOP_1280) as app:
        app.start_new_chronicle(skip_intro=True)
        st_boss = app.trigger_boss_and_enter_fight()
        assert st_boss["boss"] is not None
        assert st_boss["boss"]["id"] == "vulkan", f"Expected Ch1 boss vulkan, got {st_boss['boss']}"
        assert st_boss["boss"]["hp"] > 0 and st_boss["boss"]["maxHp"] >= st_boss["boss"]["hp"]
        assert app.is_visible("#hud-boss-bar"), "#hud-boss-bar must be visible during boss fight"
        bar_text = (app.page.text_content("#hud-boss-bar") or "").upper()
        assert "VULKAN" in bar_text, f"Expected Vulkan in #hud-boss-bar, got {bar_text!r}"

        # Launch Boss Rush gauntlet
        app.page.evaluate("() => window.__EMBERCLOCK__.startBossRush()")
        app.page.wait_for_timeout(200)
        app.skip_dialogue_if_open(max_scenes=3)
        st_rush = app.wait_for_state(
            "(s) => s.bossRushActive === true && s.boss !== null",
            timeout_ms=5000,
        )
        assert st_rush["bossRushActive"] is True
        assert st_rush["bossRushIndex"] == 0
        assert not app.is_visible("#title-screen"), "startBossRush() must keep #title-screen hidden (D-18)"
        app.assert_no_runtime_errors()


# =============================================================================
# AREA 3 — UI MODALS, STORY, TIMELINE, FORGE, CODEX & CONTROLS (6 TESTS)
# =============================================================================


def t1_a3_title_and_dialogue_advance_skip(ctx: E2EContext) -> None:
    with ctx.app_page(DESKTOP_1280) as app:
        for sel in (
            "#btn-new-chronicle",
            "#btn-load-cloud",
            "#btn-boss-rush",
            "#btn-title-timeline",
            "#btn-title-leaderboard",
            "#btn-title-settings",
        ):
            assert app.is_visible(sel), f"Expected title button {sel} to be visible"

        # Click New Chronicle -> opens intro dialogue
        app.page.click("#btn-new-chronicle")
        app.wait_for_state("(s) => s.activeOverlay === 'dialogue'", timeout_ms=4000)
        assert app.is_visible("#dialogue-overlay"), "#dialogue-overlay should open on New Chronicle"

        # Advance line via Space
        app.page.keyboard.press("Space")
        app.page.wait_for_timeout(120)
        app.page.keyboard.press("Space")
        app.page.wait_for_timeout(120)

        # Skip Scene -> cleanly enters Ch1 gameplay
        app.skip_dialogue_if_open(max_scenes=3)
        st = app.wait_for_state(
            "(s) => s.mode === 'playing' && s.activeOverlay === 'none'",
            timeout_ms=4000,
        )
        assert st["chapterId"] == 1
        assert not app.is_visible("#dialogue-overlay")
        app.assert_no_runtime_errors()


def t1_a3_timeline_zoom_pan_inspect_and_timejump(ctx: E2EContext) -> None:
    # Seed save with chapters 1 & 2 unlocked so Time-Jump to Ch2 works
    seed = {
        "emberclock_v1_autosave": make_valid_save_data(
            current_chapter=1,
            unlocked_chapters=[1, 2],
            completed_chapters=[1],
        ),
    }
    with ctx.app_page(DESKTOP_1280, pre_init_storage=seed) as app:
        app.page.click("#btn-continue")
        app.skip_dialogue_if_open(max_scenes=3)
        app.wait_for_state("(s) => s.mode === 'playing' && s.activeOverlay === 'none'", timeout_ms=5000)

        # Open Timeline via keyboard shortcut KeyT
        app.page.keyboard.press("KeyT")
        app.wait_for_state("(s) => s.activeOverlay === 'timeline'", timeout_ms=3000)
        assert app.is_visible("#timeline-modal")

        # Zoom in / out / reset
        app.page.click("#btn-timeline-zoom-in")
        app.page.wait_for_timeout(80)
        zoom_in_text = app.page.text_content("#timeline-modal .timeline-toolbar__controls .ec-tag") or ""
        assert "115%" in zoom_in_text or "120%" in zoom_in_text or zoom_in_text.strip() != "100%", (
            f"Expected zoom-in to change zoom indicator from 100%, got {zoom_in_text!r}"
        )
        app.page.click("#btn-timeline-zoom-out")
        app.page.click("#btn-timeline-zoom-reset")
        app.page.wait_for_timeout(80)
        zoom_reset_text = (
            app.page.text_content("#timeline-modal .timeline-toolbar__controls .ec-tag") or ""
        ).strip()
        assert zoom_reset_text == "100%", f"Expected reset zoom to be 100%, got {zoom_reset_text!r}"

        # Select an unlocked story node and click its Replay Scene/Dialogue button (Feature #22)
        story_node = app.page.locator("#timeline-node-node_kaelen_gauntlet, [data-node-id='node_kaelen_gauntlet'], .timeline-node").first
        assert story_node.count() > 0, "Expected timeline nodes rendered in #timeline-modal"
        replay_clicked = app.page.evaluate(
            """() => {
              const nodes = Array.from(document.querySelectorAll('#timeline-modal button.timeline-node'));
              for (const n of nodes.slice(0, 12)) {
                n.click();
                const insp = document.getElementById('timeline-inspector');
                if (!insp) continue;
                const btns = Array.from(insp.querySelectorAll('button'));
                const replayBtn = btns.find(
                  (b) => !b.disabled && (/replay|scene|dialogue/i.test(b.textContent || '') || /replay/i.test(b.id || ''))
                );
                if (replayBtn) {
                  replayBtn.click();
                  return true;
                }
              }
              return false;
            }"""
        )
        assert replay_clicked, (
            "Expected Timeline inspector to offer an enabled Replay Scene/Dialogue button on unlocked story nodes (Feature #22)"
        )
        app.wait_for_state("(s) => s.activeOverlay === 'dialogue'", timeout_ms=2500)
        assert app.is_visible("#dialogue-overlay"), "Clicking Replay Scene from Timeline did not open #dialogue-overlay"
        app.skip_dialogue_if_open(max_scenes=3)
        app.wait_for_state("(s) => s.activeOverlay !== 'dialogue'", timeout_ms=3000)

        # Re-open Timeline if replaying scene closed it, then Time-Jump to Chapter 2
        if app.state()["activeOverlay"] != "timeline":
            app.page.keyboard.press("KeyT")
            app.wait_for_state("(s) => s.activeOverlay === 'timeline'", timeout_ms=3000)

        # Select a Chapter 2 node and Time-Jump to Chapter 2
        jumped = app.page.evaluate(
            """() => {
              const nodes = Array.from(document.querySelectorAll('#timeline-modal button.timeline-node'));
              for (const n of nodes) {
                if ((n.textContent || '').includes('CH. 2')) {
                  n.click();
                  const jumpBtn = document.getElementById('btn-timeline-jump');
                  if (jumpBtn && !jumpBtn.disabled) {
                    jumpBtn.click();
                    return true;
                  }
                }
              }
              return false;
            }"""
        )
        assert jumped, "Could not select Chapter 2 node and click enabled #btn-timeline-jump"
        app.skip_dialogue_if_open(max_scenes=3)
        st_ch2 = app.wait_for_state("(s) => s.chapterId === 2", timeout_ms=4000)
        assert st_ch2["chapterId"] == 2
        app.assert_no_runtime_errors()


def t1_a3_forge_upgrades_and_four_relic_sockets(ctx: E2EContext) -> None:
    with ctx.app_page(DESKTOP_1280) as app:
        app.start_new_chronicle(skip_intro=True)
        app.page.evaluate("() => window.__EMBERCLOCK__.grantResources(2500, 5)")

        app.page.keyboard.press("Tab")
        app.wait_for_state("(s) => s.activeOverlay === 'forge'", timeout_ms=3000)
        assert app.is_visible("#forge-modal")

        shards_before = app.state()["player"]["emberShards"]
        app.page.click("#btn-upgrade-blade")
        app.page.wait_for_timeout(100)
        shards_after = app.state()["player"]["emberShards"]
        assert shards_after < shards_before, (
            f"Expected Blade upgrade to deduct shards: before={shards_before}, after={shards_after}"
        )

        # Switch to Relics tab, purchase & equip 4 relics (handling auto-equip cleanly)
        app.page.click("#tab-forge-relics")
        app.page.wait_for_timeout(100)
        relic_ids = ("cinder_edge", "hourglass_heart", "mainspring_coil", "verdigris_aegis")
        for rid in relic_ids:
            app.buy_and_equip_relic(rid)

        equipped = app.state()["player"]["equippedRelics"]
        assert len(equipped) == 4, f"Expected 4 equipped relics, got {equipped}"
        assert set(equipped) == set(relic_ids)

        app.page.click("#btn-forge-close")
        app.wait_for_state("(s) => s.activeOverlay === 'none'", timeout_ms=2500)
        app.assert_no_runtime_errors()


def t1_a3_codex_bestiary_achievements_and_ending_replay(ctx: E2EContext) -> None:
    with ctx.app_page(DESKTOP_1280) as app:
        app.start_new_chronicle(skip_intro=True)
        # Trigger real partial achievement progress: cast Chrono Stasis & kill/attack or earn shards
        app.page.evaluate("() => window.__EMBERCLOCK__.grantResources(250, 0)")
        app.page.keyboard.press("KeyQ")
        app.page.wait_for_timeout(150)

        # Open Codex via KeyC
        app.page.keyboard.press("KeyC")
        app.wait_for_state("(s) => s.activeOverlay === 'codex'", timeout_ms=3000)
        assert app.is_visible("#codex-modal")

        # Bestiary tab: 15 entries (10 enemies + 5 bosses)
        bestiary_count = app.page.locator("#codex-modal .bestiary-item").count()
        assert bestiary_count == 15, f"Expected 15 bestiary entries in Codex, found {bestiary_count}"

        # Achievements tab: verify locked achievements show non-zero partial progress (Feature #23 bugfix: ach.id vs conditionKey)
        app.page.click("#tab-codex-achievements")
        app.page.wait_for_timeout(100)
        ach_progress = app.page.evaluate(
            """() => {
              const cards = Array.from(document.querySelectorAll('#codex-modal .achievement-card'));
              const lockedNonZero = [];
              for (const card of cards) {
                if (card.classList.contains('is-unlocked')) continue;
                const fill = card.querySelector('.achievement-progress-fill');
                const w = fill ? parseFloat(fill.style.width || '0') : 0;
                const txt = card.textContent || '';
                const m = txt.match(/(\\d+)\\s*\\/\\s*(\\d+)/);
                const cur = m ? Number(m[1]) : 0;
                if (w > 0 || cur > 0) {
                  lockedNonZero.push({ id: card.id, width: w, cur });
                }
              }
              return { total: cards.length, lockedNonZero };
            }"""
        )
        assert ach_progress["total"] >= 10, f"Expected >=10 achievement cards, got {ach_progress}"
        assert len(ach_progress["lockedNonZero"]) >= 1, (
            f"Expected at least 1 locked achievement to display non-zero partial progress "
            f"(e.g. shard hoarder / stasis count), but all locked achievements showed 0%: {ach_progress}"
        )

        # Endings tab: verify all 3 endings listed
        app.page.click("#tab-codex-endings")
        app.page.wait_for_timeout(100)
        for ending_id in ("ending_preserver", "ending_breaker", "ending_weaver"):
            assert app.page.locator(f"#codex-ending-{ending_id}").count() == 1, (
                f"Missing ending card #codex-ending-{ending_id}"
            )
        app.assert_no_runtime_errors()


def t1_a3_pause_p_shortcut_settings_and_tab_accessibility(ctx: E2EContext) -> None:
    with ctx.app_page(DESKTOP_1280) as app:
        app.start_new_chronicle(skip_intro=True)

        # Press KeyP -> MUST open Pause modal (Feature #23)
        app.page.keyboard.press("KeyP")
        app.page.wait_for_timeout(200)
        st = app.state()
        assert st["activeOverlay"] == "pause" and app.is_visible("#pause-modal"), (
            f"Expected KeyP to open Pause modal, got activeOverlay={st['activeOverlay']!r}"
        )

        # Open Settings from Pause modal
        app.page.click("#btn-pause-settings")
        app.wait_for_state("(s) => s.activeOverlay === 'settings'", timeout_ms=2500)
        assert app.is_visible("#settings-modal")

        # Verify Gamepad Parry / Interact controls copy matches actual InputManager mapping (Y=Parry, B=Interact)
        controls_rows = app.page.evaluate(
            """() => Array.from(document.querySelectorAll('#settings-modal .controls-row')).map((r) => (r.textContent || '').trim())"""
        )
        parry_row = next((r for r in controls_rows if "parry" in r.lower()), "")
        interact_row = next((r for r in controls_rows if "interact" in r.lower()), "")
        assert "gamepad y" in parry_row.lower(), (
            f"Expected Parry binding copy to reference Gamepad Y (not swapped B), got: {parry_row!r}"
        )
        assert "gamepad b" in interact_row.lower(), (
            f"Expected Interact binding copy to reference Gamepad B (not swapped Y), got: {interact_row!r}"
        )

        # Verify Tab key moves focus inside open Settings modal instead of being swallowed by preventDefault()
        app.page.locator("#btn-settings-close").focus()
        focused_before = app.page.evaluate("() => document.activeElement?.id || document.activeElement?.tagName")
        app.page.keyboard.press("Tab")
        app.page.wait_for_timeout(80)
        focused_after = app.page.evaluate("() => document.activeElement?.id || document.activeElement?.tagName")
        assert focused_after != focused_before, (
            f"Expected Tab key to move focus inside open modal (stuck on {focused_before!r})"
        )
        assert app.is_visible("#settings-modal"), "Tab inside Settings modal should not close Settings or open Forge"
        app.assert_no_runtime_errors()


def t1_a3_save_slots_local_persistence_and_score(ctx: E2EContext) -> None:
    with ctx.app_page(DESKTOP_1280) as app:
        app.start_new_chronicle(skip_intro=True)
        # Grant shards & trigger boss to earn real score/progress, or seed score via combat + save
        app.page.evaluate("() => window.__EMBERCLOCK__.grantResources(650, 2)")
        # Update mobile settings via Settings modal
        app.page.evaluate("() => window.__EMBERCLOCK__.setTouchControlsMode('on')")
        app.page.evaluate("() => window.__EMBERCLOCK__.openModal('settings')")
        app.page.wait_for_timeout(120)
        haptics = app.page.locator("#setting-haptics")
        if haptics.is_checked():
            haptics.uncheck()
        app.page.click("#btn-settings-close")
        app.page.wait_for_timeout(100)

        # Pause -> Save Slots -> Save to Slot 1
        app.page.keyboard.press("Escape")
        app.wait_for_state("(s) => s.activeOverlay === 'pause'", timeout_ms=2500)
        app.page.click("#btn-pause-save")
        app.wait_for_state("(s) => s.activeOverlay === 'saves'", timeout_ms=2500)
        app.page.click("#btn-save-slot_1")
        app.page.wait_for_timeout(150)

        raw_slot1 = app.page.evaluate("() => window.localStorage.getItem('emberclock_v1_slot_1')")
        assert raw_slot1 is not None, "emberclock_v1_slot_1 not written to localStorage"
        slot1 = json.loads(raw_slot1)
        assert slot1["emberShards"] >= 650
        assert slot1["settings"]["touchControlsMode"] == "on"
        assert slot1["settings"]["hapticsEnabled"] is False

        # Set a known bestScore in slot_1 to verify score restoration after reload (Feature #15 bugfix)
        slot1["bestScore"] = 4321
        app.page.evaluate(
            "(s) => window.localStorage.setItem('emberclock_v1_slot_1', JSON.stringify(s))",
            slot1,
        )

        # Reload page, load Slot 1 via UI, verify shards, settings, AND score restored!
        app.page.reload(wait_until="domcontentloaded")
        app.page.wait_for_function("() => Boolean(window.__EMBERCLOCK__ && document.getElementById('title-screen'))")
        app.page.click("#btn-load-cloud")
        app.wait_for_state("(s) => s.activeOverlay === 'saves'", timeout_ms=3000)
        app.page.click("#btn-load-slot_1")
        app.skip_dialogue_if_open(max_scenes=3)
        st = app.wait_for_state("(s) => s.mode === 'playing' && s.activeOverlay === 'none'", timeout_ms=4000)

        assert st["player"]["emberShards"] >= 650, f"Shards not restored: {st['player']}"
        assert st["touchControlsVisible"] is True, "touchControlsMode='on' not restored from Slot 1"
        assert st["player"]["score"] == 4321, (
            f"Expected saved bestScore (4321) to be restored on save load, got {st['player']['score']}"
        )
        app.assert_no_runtime_errors()


# =============================================================================
# AREA 4 — REST API (`/api/*`) BACKWARD COMPATIBILITY & BUG FIXES (6 TESTS)
# =============================================================================


def t1_a4_api_health_v2_and_cors(ctx: E2EContext) -> None:
    resp = ctx.http.get("/api/health")
    assert resp.status == 200, f"GET /api/health expected 200, got {resp.status}"
    data = resp.json()
    assert data.get("ok") is True, f"Expected ok=true, got {data}"
    assert data.get("service") == "emberclock", f"Unexpected service: {data}"
    assert data.get("version") == "2.0.0", f"Expected version='2.0.0', got {data.get('version')!r}"
    assert data.get("agentsEnabled") is True, f"Expected agentsEnabled=true, got {data}"
    assert isinstance(data.get("timestamp"), str) and len(data["timestamp"]) >= 10

    assert "no-store" in resp.header("cache-control").lower(), (
        f"Expected Cache-Control: no-store, got {resp.header('cache-control')!r}"
    )
    assert resp.header("access-control-allow-origin") == "*", (
        f"Expected CORS ACAO *, got {resp.header('access-control-allow-origin')!r}"
    )

    opt = ctx.http.options("/api/health")
    assert opt.status == 204, f"OPTIONS /api/health expected 204, got {opt.status}"
    assert opt.header("access-control-allow-origin") == "*"


def t1_a4_api_leaderboard_post_returns_real_rank(ctx: E2EContext) -> None:
    high_name = unique_tag("RankHi")
    low_name = unique_tag("RankLo")
    high_payload = make_valid_leaderboard_payload(
        player_name=high_name,
        mode="campaign",
        score=91234,
        time_ms=88_000,
        grade="S",
        ending="ending_weaver",
        chapters_cleared=5,
        relics_count=4,
        chrono_path="weaver",
    )
    low_payload = make_valid_leaderboard_payload(
        player_name=low_name,
        mode="campaign",
        score=41234,
        time_ms=112_000,
        grade="A",
        ending="ending_weaver",
        chapters_cleared=5,
        relics_count=4,
        chrono_path="weaver",
    )

    # Submit high score FIRST then lower score SECOND so neither shifts the earlier entry's rank
    post_hi = ctx.http.post_json("/api/leaderboard", high_payload)
    assert post_hi.status == 201, f"POST /api/leaderboard (high) expected 201, got {post_hi.status}: {post_hi.text}"
    body_hi = post_hi.json()
    assert body_hi.get("ok") is True
    high_entry = body_hi.get("entry")
    assert isinstance(high_entry, dict), f"Missing high entry object: {body_hi}"
    assert high_entry.get("playerName") == high_name
    assert is_strict_int(high_entry.get("rank")) and high_entry["rank"] >= 1, (
        f"Expected POST /api/leaderboard to return strict int entry.rank >= 1, got {high_entry.get('rank')!r}"
    )

    post_lo = ctx.http.post_json("/api/leaderboard", low_payload)
    assert post_lo.status == 201, f"POST /api/leaderboard (low) expected 201, got {post_lo.status}: {post_lo.text}"
    body_lo = post_lo.json()
    assert body_lo.get("ok") is True
    low_entry = body_lo.get("entry")
    assert isinstance(low_entry, dict), f"Missing low entry object: {body_lo}"
    assert low_entry.get("playerName") == low_name
    assert is_strict_int(low_entry.get("rank")) and low_entry["rank"] >= 1, (
        f"Expected POST /api/leaderboard (low) strict int rank >= 1, got {low_entry.get('rank')!r}"
    )
    assert high_entry["rank"] < low_entry["rank"], (
        f"Higher score entry must strictly outrank lower score entry: "
        f"high_rank={high_entry['rank']}, low_rank={low_entry['rank']}"
    )

    # Verify BOTH entries exist in GET /api/leaderboard and match exact tie-aware rank bounds
    get = ctx.http.get("/api/leaderboard?mode=campaign&limit=100")
    assert get.status == 200
    lb = get.json()
    assert lb.get("ok") is True and lb.get("mode") == "campaign"
    assert is_strict_int(lb.get("total")) and lb["total"] >= 2, f"Invalid leaderboard total: {lb}"
    entries = lb.get("entries", [])
    assert isinstance(entries, list) and len(entries) >= 2

    for label, entry in (("high", high_entry), ("low", low_entry)):
        assert 1 <= entry["rank"] <= lb["total"], (
            f"Reported {label} rank {entry['rank']} exceeds leaderboard total {lb['total']}"
        )
        idx = next((i for i, e in enumerate(entries) if e.get("id") == entry["id"]), -1)
        assert idx >= 0, f"Submitted {label} entry {entry['id']} not found in GET /api/leaderboard"
        tie_indices = [i for i, e in enumerate(entries) if e.get("score") == entry["score"]]
        assert tie_indices, f"No entries matching {label} score {entry['score']}"
        first_tie_rank = tie_indices[0] + 1
        last_tie_rank = tie_indices[-1] + 1
        assert first_tie_rank <= entry["rank"] <= last_tie_rank, (
            f"Reported {label} rank {entry['rank']} outside exact tie-aware bounds "
            f"[{first_tie_rank}, {last_tie_rank}] (idx={idx}, score={entry['score']})"
        )


def t1_a4_api_leaderboard_modes_sorting(ctx: E2EContext) -> None:
    # Submit two boss_rush runs with distinct scores -> verify both present & score DESC
    low_br = make_valid_leaderboard_payload(
        player_name=unique_tag("BR_Lo"), mode="boss_rush", score=12000, time_ms=95_000
    )
    high_br = make_valid_leaderboard_payload(
        player_name=unique_tag("BR_Hi"), mode="boss_rush", score=48000, time_ms=110_000
    )
    assert ctx.http.post_json("/api/leaderboard", low_br).status == 201
    assert ctx.http.post_json("/api/leaderboard", high_br).status == 201

    br_resp = ctx.http.get("/api/leaderboard?mode=boss_rush&limit=50")
    assert br_resp.status == 200
    br_entries = br_resp.json()["entries"]
    assert isinstance(br_entries, list) and len(br_entries) >= 2, (
        f"Expected >=2 boss_rush entries after submitting 2 runs, got {br_entries}"
    )
    idx_hi_br = next((i for i, e in enumerate(br_entries) if e.get("playerName") == high_br["playerName"]), -1)
    idx_lo_br = next((i for i, e in enumerate(br_entries) if e.get("playerName") == low_br["playerName"]), -1)
    assert idx_hi_br >= 0 and idx_lo_br >= 0, (
        f"Submitted boss_rush runs missing from GET /api/leaderboard: hi={idx_hi_br}, lo={idx_lo_br}"
    )
    assert idx_hi_br < idx_lo_br, (
        f"Expected higher boss_rush score to precede lower score: idx_hi={idx_hi_br}, idx_lo={idx_lo_br}"
    )
    scores = [e["score"] for e in br_entries]
    assert scores == sorted(scores, reverse=True), f"boss_rush not sorted score DESC: {scores}"

    # Submit two speedrun runs with distinct times -> verify both present & timeMs ASC
    slow_sr = make_valid_leaderboard_payload(
        player_name=unique_tag("SR_Slow"), mode="speedrun", score=15000, time_ms=220_000
    )
    fast_sr = make_valid_leaderboard_payload(
        player_name=unique_tag("SR_Fast"), mode="speedrun", score=14000, time_ms=61_500
    )
    assert ctx.http.post_json("/api/leaderboard", slow_sr).status == 201
    assert ctx.http.post_json("/api/leaderboard", fast_sr).status == 201

    sr_resp = ctx.http.get("/api/leaderboard?mode=speedrun&limit=50")
    assert sr_resp.status == 200
    sr_entries = sr_resp.json()["entries"]
    assert isinstance(sr_entries, list) and len(sr_entries) >= 2, (
        f"Expected >=2 speedrun entries after submitting 2 runs, got {sr_entries}"
    )
    idx_fast_sr = next((i for i, e in enumerate(sr_entries) if e.get("playerName") == fast_sr["playerName"]), -1)
    idx_slow_sr = next((i for i, e in enumerate(sr_entries) if e.get("playerName") == slow_sr["playerName"]), -1)
    assert idx_fast_sr >= 0 and idx_slow_sr >= 0, (
        f"Submitted speedrun runs missing from GET /api/leaderboard: fast={idx_fast_sr}, slow={idx_slow_sr}"
    )
    assert idx_fast_sr < idx_slow_sr, (
        f"Expected faster speedrun to precede slower speedrun: idx_fast={idx_fast_sr}, idx_slow={idx_slow_sr}"
    )
    times = [e["timeMs"] for e in sr_entries]
    assert times == sorted(times), f"speedrun not sorted timeMs ASC: {times}"


def t1_a4_api_stats_aggregation(ctx: E2EContext) -> None:
    before = ctx.http.get("/api/stats")
    assert before.status == 200
    b_data = before.json()
    assert b_data.get("ok") is True
    before_fastest = b_data.get("fastestClearMs", 0)
    before_preserver = b_data.get("pathDistribution", {}).get("preserver", 0)
    before_ending = b_data.get("endingDistribution", {}).get("ending_preserver", 0)

    # Submit a known run
    payload = make_valid_leaderboard_payload(
        player_name=unique_tag("StatRun"),
        mode="campaign",
        score=27500,
        time_ms=72_000,
        ending="ending_preserver",
        chrono_path="preserver",
    )
    assert ctx.http.post_json("/api/leaderboard", payload).status == 201

    after = ctx.http.get("/api/stats")
    assert after.status == 200
    a_data = after.json()
    assert a_data.get("ok") is True
    assert is_strict_int(a_data.get("totalRuns")) and a_data["totalRuns"] >= b_data["totalRuns"] + 1
    assert is_strict_int(a_data.get("topScore")) and a_data["topScore"] >= 27500
    assert is_strict_int(a_data.get("fastestClearMs")) and a_data["fastestClearMs"] > 0, (
        f"Expected positive strict int fastestClearMs after submitting 72000ms run, got {a_data.get('fastestClearMs')!r}"
    )
    expected_max_fastest = (
        min(72_000, before_fastest)
        if (is_strict_int(before_fastest) and before_fastest > 0)
        else 72_000
    )
    assert a_data["fastestClearMs"] <= expected_max_fastest, (
        f"fastestClearMs {a_data['fastestClearMs']} exceeded expected bound {expected_max_fastest}"
    )
    for key in ("endingDistribution", "pathDistribution", "modeDistribution"):
        assert isinstance(a_data.get(key), dict), f"Missing {key} dict in /api/stats"
    assert a_data["pathDistribution"].get("preserver", 0) >= before_preserver + 1, (
        f"pathDistribution.preserver did not increment: before={before_preserver}, after={a_data['pathDistribution']}"
    )
    assert a_data["endingDistribution"].get("ending_preserver", 0) >= before_ending + 1, (
        f"endingDistribution.ending_preserver did not increment: before={before_ending}, after={a_data['endingDistribution']}"
    )


def t1_a4_api_save_roundtrip_preserves_mobile_settings(ctx: E2EContext) -> None:
    save_data = make_valid_save_data(
        player_name="MobileKaelen",
        touch_controls_mode="on",
        haptics_enabled=False,
        ember_shards=777,
    )
    post = ctx.http.post_json("/api/save", {"save": save_data})
    assert post.status == 201, f"POST /api/save expected 201, got {post.status}: {post.text}"
    created = post.json()
    assert created.get("ok") is True
    code = created.get("code")
    assert isinstance(code, str) and re.fullmatch(r"[A-HJ-NP-Z2-9]{8}", code), (
        f"Invalid generated sync code: {code!r}"
    )

    # Verify POST response itself preserved mobile settings
    post_settings = created["save"]["settings"]
    assert post_settings.get("touchControlsMode") == "on", (
        f"POST /api/save stripped touchControlsMode: {post_settings}"
    )
    assert post_settings.get("hapticsEnabled") is False, (
        f"POST /api/save stripped hapticsEnabled: {post_settings}"
    )

    # Verify GET /api/save/:code also returns preserved mobile settings
    get = ctx.http.get(f"/api/save/{code}")
    assert get.status == 200, f"GET /api/save/{code} expected 200, got {get.status}"
    fetched = get.json()
    assert fetched["code"] == code
    assert fetched["save"]["emberShards"] == 777
    assert fetched["save"]["settings"].get("touchControlsMode") == "on", (
        f"GET /api/save/{code} lost touchControlsMode: {fetched['save']['settings']}"
    )
    assert fetched["save"]["settings"].get("hapticsEnabled") is False, (
        f"GET /api/save/{code} lost hapticsEnabled: {fetched['save']['settings']}"
    )


def t1_a4_api_save_update_existing_code(ctx: E2EContext) -> None:
    save_v1 = make_valid_save_data(player_name="SyncV1", ember_shards=100, current_chapter=1)
    r1 = ctx.http.post_json("/api/save", {"save": save_v1})
    assert r1.status == 201
    code = r1.json()["code"]

    save_v2 = make_valid_save_data(
        player_name="SyncV2",
        ember_shards=950,
        current_chapter=4,
        touch_controls_mode="off",
        haptics_enabled=True,
    )
    r2 = ctx.http.post_json("/api/save", {"code": code, "save": save_v2})
    assert r2.status == 200, f"Updating existing sync code expected HTTP 200, got {r2.status}"
    b2 = r2.json()
    assert b2["code"] == code
    assert b2["save"]["playerName"] == "SyncV2"
    assert b2["save"]["emberShards"] == 950
    assert b2["save"]["currentChapter"] == 4

    r3 = ctx.http.get(f"/api/save/{code}")
    assert r3.status == 200
    assert r3.json()["save"]["emberShards"] == 950
    assert r3.json()["save"]["settings"].get("touchControlsMode") == "off", (
        f"Updated cloud save lost touchControlsMode='off': {r3.json()['save']['settings']}"
    )


# =============================================================================
# AREA 5 — CLOUDFLARE AGENTS SDK (`/agents/*`) REAL-TIME & PERSISTENCE (6 TESTS)
# =============================================================================


def t1_a5_chrono_nexus_ws_connect_and_initial_state(ctx: E2EContext) -> None:
    ws_url = ctx.http.ws_url("/agents/chrono-nexus-agent/aethel-vane")
    with ctx.app_page(DESKTOP_1280) as app:
        res = app.agents_ws_session(ws_url, wait_initial_state=True, timeout_ms=4500)
        assert res["opened"], f"Failed to open WebSocket to {ws_url}: {res}"
        ident = res["identity"]
        assert isinstance(ident, dict) and ident.get("agent") and ident.get("name"), (
            f"Expected populated cf_agent_identity frame (agent & name), got {ident!r}"
        )
        state = res["initialState"]
        assert isinstance(state, dict), (
            f"Expected initial cf_agent_state object from ChronoNexusAgent, got: {res}"
        )
        for field in (
            "onlineCount",
            "activeRift",
            "dailySundering",
            "worldAlignment",
            "recentFeed",
            "totalLiveRuns",
        ):
            assert field in state, f"ChronoNexusState missing required field `{field}`: {list(state.keys())}"
        assert is_strict_int(state["onlineCount"]) and state["onlineCount"] >= 1, (
            f"Expected strict int onlineCount >= 1, got {state['onlineCount']!r}"
        )
        assert isinstance(state["activeRift"], dict)
        assert isinstance(state["dailySundering"], dict)


def t1_a5_chrono_nexus_presence_and_live_run_rpc(ctx: E2EContext) -> None:
    ws_url = ctx.http.ws_url("/agents/chrono-nexus-agent/aethel-vane")
    player = unique_tag("NexusAgent")
    with ctx.app_page(DESKTOP_1280) as app:
        res = app.agents_ws_session(
            ws_url,
            wait_initial_state=True,
            rpcs=[
                {
                    "id": "pres_1",
                    "method": "announcePresence",
                    "args": [{"playerName": player, "chapter": 2, "chronoPath": "weaver", "platform": "desktop"}],
                },
                {
                    "id": "run_1",
                    "method": "recordLiveRun",
                    "args": [
                        make_valid_leaderboard_payload(
                            player_name=player,
                            mode="campaign",
                            score=19800,
                            time_ms=94_000,
                            ending="ending_weaver",
                            chrono_path="weaver",
                        )
                    ],
                },
            ],
            timeout_ms=5000,
        )
        assert res["opened"], f"WS connect failed: {res}"
        pres = res["rpcResults"].get("pres_1")
        assert pres and pres.get("success") is True, f"announcePresence RPC failed: {pres}"
        run_rpc = res["rpcResults"].get("run_1")
        assert run_rpc and run_rpc.get("success") is True, f"recordLiveRun RPC failed: {run_rpc}"
        latest = res["latestState"]
        assert isinstance(latest, dict) and latest.get("totalLiveRuns", 0) >= 1, (
            f"Expected ChronoNexusState totalLiveRuns >= 1 after recordLiveRun: {latest}"
        )


def t1_a5_chrono_nexus_daily_sundering_and_echoes_rpc(ctx: E2EContext) -> None:
    ws_url = ctx.http.ws_url("/agents/chrono-nexus-agent/aethel-vane")
    player = unique_tag("EchoRunner")
    echo_msg = f"Watch the kiln grates! {player}"
    today_utc = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    with ctx.app_page(DESKTOP_1280) as app:
        res = app.agents_ws_session(
            ws_url,
            wait_initial_state=True,
            rpcs=[
                {
                    "id": "daily_sub",
                    "method": "submitDailyRun",
                    "args": [
                        {
                            "playerName": player,
                            "score": 16400,
                            "timeMs": 77_500,
                            "grade": "S",
                            "chronoPath": "breaker",
                        }
                    ],
                },
                {"id": "daily_lb", "method": "getDailyLeaderboard", "args": [today_utc, 20]},
                {
                    "id": "echo_leave",
                    "method": "leaveChronoEcho",
                    "args": [
                        {
                            "playerName": player,
                            "chapter": 1,
                            "x": 450,
                            "y": 500,
                            "message": echo_msg,
                            "chronoPath": "breaker",
                            "kind": "tip",
                        }
                    ],
                },
                {"id": "echo_list", "method": "getChapterEchoes", "args": [1, 20]},
            ],
            timeout_ms=5000,
        )
        assert res["opened"], f"WS connect failed: {res}"
        for rid in ("daily_sub", "daily_lb", "echo_leave", "echo_list"):
            r = res["rpcResults"].get(rid)
            assert r and r.get("success") is True, f"RPC {rid} failed: {r}"

        lb_result = res["rpcResults"]["daily_lb"]["result"]
        lb_entries = lb_result.get("entries", []) if isinstance(lb_result, dict) else lb_result
        assert isinstance(lb_entries, list) and any(
            e.get("playerName") == player for e in lb_entries if isinstance(e, dict)
        ), f"Submitted Daily Sundering run not found in getDailyLeaderboard: {lb_result}"

        echoes = res["rpcResults"]["echo_list"]["result"]
        assert isinstance(echoes, list) and any(
            echo_msg in str(e.get("message", "")) for e in echoes if isinstance(e, dict)
        ), f"Left Chrono-Echo not returned by getChapterEchoes(1): {echoes}"


def t1_a5_chrono_nexus_oracle_rpc_and_streaming(ctx: E2EContext) -> None:
    ws_url = ctx.http.ws_url("/agents/chrono-nexus-agent/aethel-vane")
    oracle_ctx = {
        "chapter": 1,
        "bossId": "vulkan",
        "chronoPath": "weaver",
        "hpRatio": 0.45,
        "equippedRelics": ["cinder_edge"],
        "question": "How do I interrupt Vulkan-09?",
    }
    with ctx.app_page(DESKTOP_1280) as app:
        res = app.agents_ws_session(
            ws_url,
            wait_initial_state=True,
            rpcs=[{"id": "oracle_1", "method": "consultChronoOracle", "args": [oracle_ctx]}],
            streaming_rpc={"id": "oracle_stream", "method": "streamChronoOracle", "args": [oracle_ctx]},
            timeout_ms=5500,
        )
        assert res["opened"], f"WS connect failed: {res}"

        oracle = res["rpcResults"].get("oracle_1")
        assert oracle and oracle.get("success") is True, f"consultChronoOracle RPC failed: {oracle}"
        o_res = oracle.get("result")
        assert isinstance(o_res, dict) and len(json.dumps(o_res)) > 40, (
            f"Expected structured tactical guidance from consultChronoOracle, got {o_res!r}"
        )

        # Streaming RPC verification: >=1 chunk with done: false, followed by terminal done: true & non-empty text
        assert len(res["streamChunks"]) >= 1, (
            f"Expected >=1 streaming chunks from streamChronoOracle, got {res['streamChunks']}"
        )
        assert res["streamDone"] is not None and res["streamDone"].get("done") is True, (
            f"Expected terminal done=true frame from streamChronoOracle, got {res['streamDone']}"
        )
        assert res["streamDone"].get("success") is True, f"streamChronoOracle errored: {res['streamDone']}"
        combined_text = extract_stream_text(res["streamChunks"], res["streamDone"])
        assert len(combined_text.strip()) >= 10, (
            f"Expected streamed Chrono-Oracle chunks to concatenate to >=10 chars of advice, got {combined_text!r}"
        )


def t1_a5_player_chronicle_sync_revisions_presets_journal(ctx: E2EContext) -> None:
    code = random_sync_code()
    ws_url = ctx.http.ws_url(f"/agents/player-chronicle-agent/{code}")
    save1 = make_valid_save_data(player_name="ChronSmith", ember_shards=300, current_chapter=1)
    save2 = make_valid_save_data(player_name="ChronSmith", ember_shards=888, current_chapter=3)
    preset = {
        "name": "Kiln Breaker",
        "chronoPath": "breaker",
        "equippedRelics": ["cinder_edge", "clockwork_overdrive"],
        "notes": "Burst build for Vulkan-09",
    }
    run_summary = {
        "mode": "campaign",
        "score": 14200,
        "timeMs": 102_000,
        "grade": "A",
        "ending": "ending_breaker",
        "chronoPath": "breaker",
        "chaptersCleared": 5,
    }

    with ctx.app_page(DESKTOP_1280) as app:
        res1 = app.agents_ws_session(
            ws_url,
            wait_initial_state=True,
            rpcs=[
                {"id": "sync1", "method": "syncSaveSlot", "args": [save1, "Before Forge"]},
                {"id": "sync2", "method": "syncSaveSlot", "args": [save2, "Chapter 3 Push"]},
                {"id": "latest", "method": "getLatestSave", "args": []},
                {"id": "revs", "method": "listRevisions", "args": []},
                {"id": "preset_save", "method": "saveBuildPreset", "args": [preset]},
                {"id": "preset_list", "method": "listBuildPresets", "args": []},
                {"id": "journal_rec", "method": "recordPersonalRun", "args": [run_summary]},
                {"id": "journal_get", "method": "getPersonalJournal", "args": [10]},
            ],
            timeout_ms=5500,
        )
        assert res1["opened"], f"Failed to open PlayerChronicleAgent WS at {ws_url}: {res1}"
        for rid in (
            "sync1",
            "sync2",
            "latest",
            "revs",
            "preset_save",
            "preset_list",
            "journal_rec",
            "journal_get",
        ):
            r = res1["rpcResults"].get(rid)
            assert r and r.get("success") is True, f"PlayerChronicleAgent RPC {rid} failed: {r}"

        revs = res1["rpcResults"]["revs"]["result"]
        assert isinstance(revs, list) and len(revs) >= 2, f"Expected >=2 revisions, got {revs}"
        presets = res1["rpcResults"]["preset_list"]["result"]
        assert isinstance(presets, list) and any(p.get("name") == "Kiln Breaker" for p in presets), (
            f"Saved build preset missing: {presets}"
        )
        journal = res1["rpcResults"]["journal_get"]["result"]
        assert isinstance(journal, list) and len(journal) >= 1, f"Personal journal empty: {journal}"

        # Locate exact revision matching "Before Forge" / 300 shards, restore it, and delete created preset
        rev1_id = find_revision_id(revs, note="Before Forge", ember_shards=300)
        kiln_preset = next((p for p in presets if isinstance(p, dict) and p.get("name") == "Kiln Breaker"), None)
        assert kiln_preset is not None, f"Saved preset 'Kiln Breaker' not found in {presets}"
        preset_id = kiln_preset.get("id")
        res2 = app.agents_ws_session(
            ws_url,
            wait_initial_state=True,
            rpcs=[
                {"id": "restore", "method": "restoreRevision", "args": [rev1_id]},
                {"id": "latest_after", "method": "getLatestSave", "args": []},
                {"id": "preset_del", "method": "deleteBuildPreset", "args": [preset_id]},
                {"id": "presets_after", "method": "listBuildPresets", "args": []},
            ],
            timeout_ms=5500,
        )
        for rid in ("restore", "latest_after", "preset_del", "presets_after"):
            r = res2["rpcResults"].get(rid)
            assert r and r.get("success") is True, f"PlayerChronicleAgent RPC {rid} failed: {r}"

        latest_payload = res2["rpcResults"]["latest_after"]["result"]
        latest_save = latest_payload.get("save") if isinstance(latest_payload, dict) and "save" in latest_payload else latest_payload
        assert isinstance(latest_save, dict), f"getLatestSave after restore returned unexpected payload: {latest_payload}"
        assert latest_save.get("emberShards") == 300 and latest_save.get("currentChapter") == 1, (
            f"restoreRevision did not revert getLatestSave to 300 shards / Ch1: {latest_save}"
        )

        presets_after = res2["rpcResults"]["presets_after"]["result"]
        assert isinstance(presets_after, list) and not any(
            isinstance(p, dict) and p.get("name") == "Kiln Breaker" for p in presets_after
        ), f"deleteBuildPreset did not remove 'Kiln Breaker': {presets_after}"

    # Verify mirroring to REST /api/save/:code reflects the restored revision (300 shards, Ch1)
    rest = ctx.http.get(f"/api/save/{code}")
    assert rest.status == 200, (
        f"Expected PlayerChronicleAgent to mirror latest save to GET /api/save/{code}, got HTTP {rest.status}"
    )
    rest_body = rest.json()
    assert rest_body["code"] == code
    assert rest_body["save"]["emberShards"] == 300 and rest_body["save"]["currentChapter"] == 1, (
        f"REST /api/save/{code} did not mirror restored revision (300 shards, Ch1): {rest_body['save']}"
    )


def t1_a5_in_app_chrono_nexus_ui_panel(ctx: E2EContext) -> None:
    with ctx.app_page(DESKTOP_1280) as app:
        # Open Chrono Nexus via visible button (targeting <button>, not modal <div>) or openChronoNexus()
        opened_via = app.open_chrono_nexus_panel()
        assert opened_via is not None, (
            "Neither a Chrono Nexus UI button nor window.__EMBERCLOCK__.openChronoNexus() exists"
        )
        app.page.wait_for_timeout(350)

        panel_check = app.page.evaluate(
            """() => {
              const modal = document.querySelector('#chrono-nexus-modal, [aria-label*="Chrono Nexus" i], [id*="nexus-modal"]');
              if (!modal || modal.classList.contains('is-hidden')) {
                return { visible: false };
              }
              const txt = (modal.textContent || '').toLowerCase();
              return {
                visible: true,
                id: modal.id,
                hasPresence: /online|chronomancer|presence|active/i.test(txt),
                hasRift: /rift|mutator/i.test(txt),
                hasDaily: /daily|sundering/i.test(txt),
                hasOracle: /oracle/i.test(txt),
                hasFeedOrEcho: /feed|chronicle|echo/i.test(txt),
              };
            }"""
        )
        assert panel_check.get("visible"), f"Chrono Nexus modal did not become visible: {panel_check}"
        assert panel_check["hasPresence"], f"Chrono Nexus modal missing live presence section: {panel_check}"
        assert panel_check["hasRift"], f"Chrono Nexus modal missing Active Chrono-Rift section: {panel_check}"
        assert panel_check["hasDaily"], f"Chrono Nexus modal missing Daily Sundering section: {panel_check}"
        assert panel_check["hasOracle"], f"Chrono Nexus modal missing Chrono-Oracle controls: {panel_check}"
        assert panel_check["hasFeedOrEcho"], f"Chrono Nexus modal missing Chronicle feed / Echoes section: {panel_check}"
        app.assert_no_runtime_errors()


# =============================================================================
# TIER 1 EXPORTED TEST REGISTRY (30 TESTS)
# =============================================================================

TIER1_TESTS: list[TestCase] = [
    # Area 1 (6)
    TestCase(
        "t1_a1_desktop_1280x720_shell_canvas_zero_errors",
        1,
        "area_1_viewport_mobile",
        "Desktop 1280x720 title shell, non-blank canvas, zero overflow, zero console/page errors",
        t1_a1_desktop_1280x720_shell_canvas_zero_errors,
    ),
    TestCase(
        "t1_a1_mobile_portrait_390x844_touch_layout",
        1,
        "area_1_viewport_mobile",
        "Mobile portrait 390x844 touch start, touch controls & HUD visible, zero horizontal overflow",
        t1_a1_mobile_portrait_390x844_touch_layout,
    ),
    TestCase(
        "t1_a1_mobile_landscape_844x390_touch_layout",
        1,
        "area_1_viewport_mobile",
        "Mobile landscape 844x390 touch controls, zero overflow, non-blank mute button",
        t1_a1_mobile_landscape_844x390_touch_layout,
    ),
    TestCase(
        "t1_a1_mobile_hit_targets_44px_and_touch_protection",
        1,
        "area_1_viewport_mobile",
        "Mobile interactive hit targets >= 44x44px, >= 10px landscape labels, touch-action protections",
        t1_a1_mobile_hit_targets_44px_and_touch_protection,
    ),
    TestCase(
        "t1_a1_pwa_manifest_and_icons_192_512",
        1,
        "area_1_viewport_mobile",
        "Valid PWA manifest.webmanifest with reachable 192x192 and 512x512 image icons",
        t1_a1_pwa_manifest_and_icons_192_512,
    ),
    TestCase(
        "t1_a1_dynamic_input_switching_and_orientation_resize",
        1,
        "area_1_viewport_mobile",
        "Portrait/landscape orientation resize without overflow and touch controls mode switching",
        t1_a1_dynamic_input_switching_and_orientation_resize,
    ),
    # Area 2 (6)
    TestCase(
        "t1_a2_movement_and_three_hit_combo",
        1,
        "area_2_gameplay_combat",
        "WASD movement updates player coordinates and 3-hit Emberblade combo executes cleanly",
        t1_a2_movement_and_three_hit_combo,
    ),
    TestCase(
        "t1_a2_heavy_charge_cleave_hold",
        1,
        "area_2_gameplay_combat",
        "Holding attack >= 550ms and releasing executes Heavy Charge Cleave with heavy damage",
        t1_a2_heavy_charge_cleave_hold,
    ),
    TestCase(
        "t1_a2_chrono_dash_two_charges_and_recharge",
        1,
        "area_2_gameplay_combat",
        "Fresh Chapter 1 start has 2 base Dash charges, spends 2->1->0, and recharges",
        t1_a2_chrono_dash_two_charges_and_recharge,
    ),
    TestCase(
        "t1_a2_timed_parry_and_overdrive",
        1,
        "area_2_gameplay_combat",
        "Timed Parry (KeyK) and Overdrive (KeyR) work and desktop HUD renders Overdrive control",
        t1_a2_timed_parry_and_overdrive,
    ),
    TestCase(
        "t1_a2_chrono_stasis_and_echo_rewind",
        1,
        "area_2_gameplay_combat",
        "Chrono Stasis (KeyQ) spawns field & spends Chrono; Echo Rewind (KeyE) spawns clone & blinks",
        t1_a2_chrono_stasis_and_echo_rewind,
    ),
    TestCase(
        "t1_a2_boss_fight_and_boss_rush_launch",
        1,
        "area_2_gameplay_combat",
        "Ch1 boss Vulkan-09 spawns with HUD boss bar; Boss Rush launches with bossRushActive=true",
        t1_a2_boss_fight_and_boss_rush_launch,
    ),
    # Area 3 (6)
    TestCase(
        "t1_a3_title_and_dialogue_advance_skip",
        1,
        "area_3_ui_story_modals",
        "Title actions present, New Chronicle opens dialogue, advance + Skip Scene enters Ch1",
        t1_a3_title_and_dialogue_advance_skip,
    ),
    TestCase(
        "t1_a3_timeline_zoom_pan_inspect_and_timejump",
        1,
        "area_3_ui_story_modals",
        "Timeline modal zoom/reset, node inspection, story replay button, and Time-Jump to Ch2",
        t1_a3_timeline_zoom_pan_inspect_and_timejump,
    ),
    TestCase(
        "t1_a3_forge_upgrades_and_four_relic_sockets",
        1,
        "area_3_ui_story_modals",
        "Forge upgrades deduct shards and Relics tab purchases & equips 4 sockets",
        t1_a3_forge_upgrades_and_four_relic_sockets,
    ),
    TestCase(
        "t1_a3_codex_bestiary_achievements_and_ending_replay",
        1,
        "area_3_ui_story_modals",
        "Codex renders 15 bestiary entries, non-zero locked achievement progress, and 3 endings",
        t1_a3_codex_bestiary_achievements_and_ending_replay,
    ),
    TestCase(
        "t1_a3_pause_p_shortcut_settings_and_tab_accessibility",
        1,
        "area_3_ui_story_modals",
        "KeyP opens Pause, Settings displays accurate Gamepad Y/B copy, Tab moves modal focus",
        t1_a3_pause_p_shortcut_settings_and_tab_accessibility,
    ),
    TestCase(
        "t1_a3_save_slots_local_persistence_and_score",
        1,
        "area_3_ui_story_modals",
        "Saving Slot 1 persists mobile settings & bestScore and restores them after page reload",
        t1_a3_save_slots_local_persistence_and_score,
    ),
    # Area 4 (6)
    TestCase(
        "t1_a4_api_health_v2_and_cors",
        1,
        "area_4_rest_api",
        "GET /api/health returns v2.0.0, agentsEnabled=true, Cache-Control no-store, CORS; OPTIONS 204",
        t1_a4_api_health_v2_and_cors,
    ),
    TestCase(
        "t1_a4_api_leaderboard_post_returns_real_rank",
        1,
        "area_4_rest_api",
        "POST /api/leaderboard returns 201 with integer entry.rank >= 1 matching GET listing",
        t1_a4_api_leaderboard_post_returns_real_rank,
    ),
    TestCase(
        "t1_a4_api_leaderboard_modes_sorting",
        1,
        "area_4_rest_api",
        "Leaderboard sorts campaign/boss_rush by score DESC and speedrun by timeMs ASC",
        t1_a4_api_leaderboard_modes_sorting,
    ),
    TestCase(
        "t1_a4_api_stats_aggregation",
        1,
        "area_4_rest_api",
        "GET /api/stats aggregates runs, topScore, fastestClearMs, and path/ending distributions",
        t1_a4_api_stats_aggregation,
    ),
    TestCase(
        "t1_a4_api_save_roundtrip_preserves_mobile_settings",
        1,
        "area_4_rest_api",
        "POST /api/save -> GET /api/save/:code preserves touchControlsMode and hapticsEnabled",
        t1_a4_api_save_roundtrip_preserves_mobile_settings,
    ),
    TestCase(
        "t1_a4_api_save_update_existing_code",
        1,
        "area_4_rest_api",
        "POST /api/save with existing code returns 200 and persists updated payload",
        t1_a4_api_save_update_existing_code,
    ),
    # Area 5 (6)
    TestCase(
        "t1_a5_chrono_nexus_ws_connect_and_initial_state",
        1,
        "area_5_agents_sdk",
        "ChronoNexusAgent WebSocket connects and delivers initial cf_agent_state snapshot",
        t1_a5_chrono_nexus_ws_connect_and_initial_state,
    ),
    TestCase(
        "t1_a5_chrono_nexus_presence_and_live_run_rpc",
        1,
        "area_5_agents_sdk",
        "ChronoNexusAgent announcePresence & recordLiveRun RPCs succeed and update synced state",
        t1_a5_chrono_nexus_presence_and_live_run_rpc,
    ),
    TestCase(
        "t1_a5_chrono_nexus_daily_sundering_and_echoes_rpc",
        1,
        "area_5_agents_sdk",
        "ChronoNexusAgent Daily Sundering & Chrono-Echoes RPCs persist and query SQLite data",
        t1_a5_chrono_nexus_daily_sundering_and_echoes_rpc,
    ),
    TestCase(
        "t1_a5_chrono_nexus_oracle_rpc_and_streaming",
        1,
        "area_5_agents_sdk",
        "ChronoNexusAgent consultChronoOracle & streaming streamChronoOracle return tactical guidance",
        t1_a5_chrono_nexus_oracle_rpc_and_streaming,
    ),
    TestCase(
        "t1_a5_player_chronicle_sync_revisions_presets_journal",
        1,
        "area_5_agents_sdk",
        "PlayerChronicleAgent syncs saves, revisions/rollback, build presets, journal & mirrors REST",
        t1_a5_player_chronicle_sync_revisions_presets_journal,
    ),
    TestCase(
        "t1_a5_in_app_chrono_nexus_ui_panel",
        1,
        "area_5_agents_sdk",
        "In-app Chrono Nexus UI panel opens and renders presence, Rift, Daily Sundering & Oracle",
        t1_a5_in_app_chrono_nexus_ui_panel,
    ),
]
