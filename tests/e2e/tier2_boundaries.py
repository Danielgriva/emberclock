"""
Tier 2 — Boundary Value Analysis, Edge Cases & Negative Testing (30 Tests: 6 per Feature Area).

Feature Areas:
  - area_1_viewport_mobile  (6 tests)
  - area_2_gameplay_combat  (6 tests)
  - area_3_ui_story_modals  (6 tests)
  - area_4_rest_api         (6 tests)
  - area_5_agents_sdk       (6 tests)
"""

from __future__ import annotations

import json
import math
import time
from typing import Any

from .harness import (
    DESKTOP_1280,
    DESKTOP_RETINA,
    MOBILE_LANDSCAPE,
    MOBILE_NARROW,
    MOBILE_PORTRAIT,
    E2EContext,
    TestCase,
    ViewportPreset,
    make_valid_leaderboard_payload,
    make_valid_save_data,
    random_sync_code,
    rects_overlap,
    unique_tag,
)


# =============================================================================
# AREA 1 — MOBILE & VIEWPORT BOUNDARIES (6 TESTS)
# =============================================================================


def t2_a1_portrait_touch_move_zone_no_hud_boss_overlap(ctx: E2EContext) -> None:
    # 1. Mobile Portrait (390x844): #touch-move-zone must not overlap #hud-vitals, .hud-objective-bar, or #hud-boss-bar (D-08)
    with ctx.app_page(MOBILE_PORTRAIT) as app:
        app.start_new_chronicle(skip_intro=True)
        app.trigger_boss_and_enter_fight()

        assert app.is_visible("#touch-move-zone"), "#touch-move-zone must be visible in portrait"
        assert app.is_visible("#hud-vitals"), "#hud-vitals must be visible in portrait"
        assert app.is_visible(".hud-objective-bar"), ".hud-objective-bar must be visible in portrait"
        assert app.is_visible("#hud-boss-bar"), "#hud-boss-bar must be visible during boss fight"

        move_rect = app.get_rect("#touch-move-zone")
        vitals_rect = app.get_rect("#hud-vitals")
        obj_rect = app.get_rect(".hud-objective-bar")
        boss_rect = app.get_rect("#hud-boss-bar")

        assert not rects_overlap(move_rect, vitals_rect, tolerance=2.0), (
            f"#touch-move-zone overlaps #hud-vitals in portrait (D-08): move={move_rect}, vitals={vitals_rect}"
        )
        assert not rects_overlap(move_rect, obj_rect, tolerance=2.0), (
            f"#touch-move-zone overlaps .hud-objective-bar in portrait (D-08): move={move_rect}, obj={obj_rect}"
        )
        assert not rects_overlap(move_rect, boss_rect, tolerance=2.0), (
            f"#touch-move-zone overlaps #hud-boss-bar in portrait (D-08): move={move_rect}, boss={boss_rect}"
        )
        app.assert_no_runtime_errors()

    # 2. Mobile Landscape (844x390): #touch-move-zone must ALSO not overlap #hud-vitals, .hud-objective-bar, or #hud-boss-bar (D-08)
    with ctx.app_page(MOBILE_LANDSCAPE) as app:
        app.start_new_chronicle(skip_intro=True)
        app.trigger_boss_and_enter_fight()

        assert app.is_visible("#touch-move-zone"), "#touch-move-zone must be visible in landscape"
        move_rect = app.get_rect("#touch-move-zone")
        vitals_rect = app.get_rect("#hud-vitals")
        obj_rect = app.get_rect(".hud-objective-bar")
        boss_rect = app.get_rect("#hud-boss-bar")

        assert not rects_overlap(move_rect, vitals_rect, tolerance=2.0), (
            f"#touch-move-zone overlaps #hud-vitals in landscape (D-08): move={move_rect}, vitals={vitals_rect}"
        )
        assert not rects_overlap(move_rect, obj_rect, tolerance=2.0), (
            f"#touch-move-zone overlaps .hud-objective-bar in landscape (D-08): move={move_rect}, obj={obj_rect}"
        )
        assert not rects_overlap(move_rect, boss_rect, tolerance=2.0), (
            f"#touch-move-zone overlaps #hud-boss-bar in landscape (D-08): move={move_rect}, boss={boss_rect}"
        )
        app.assert_no_runtime_errors()


def t2_a1_landscape_3choice_dialogue_no_clipping(ctx: E2EContext) -> None:
    with ctx.app_page(MOBILE_LANDSCAPE) as app:
        app.start_new_chronicle(skip_intro=True)
        app.empower_player_via_forge(shards=4000, cores=8)
        app.trigger_boss_and_enter_fight()
        app.defeat_active_boss_via_combat(max_seconds=16.0)

        app.wait_for_state("(s) => s.activeOverlay === 'dialogue'", timeout_ms=5000)
        choices = app.advance_dialogue_to_choices(max_steps=16)
        assert len(choices) == 3, f"Expected 3 Temporal Path choices after Ch1 boss, got {len(choices)}"

        # 1. Verify Landscape 844x390 dialogue box bounds, speaker/text visibility, 3 choices,
        #    toast non-overlap, elementFromPoint, and no mobile keycap leak (D-04, D-05, D-11)
        app.assert_dialogue_layout_and_no_toast_obstruction(
            844,
            390,
            "T2 landscape 844x390 3-choice dialogue",
            check_mobile_keycaps=True,
        )

        # 2. Rotate to Mobile Portrait 390x844 while 3-choice dialogue is open and verify
        #    no right-edge horizontal overflow or toast obstruction (D-03, D-05, D-11)
        app.page.set_viewport_size({"width": 390, "height": 844})
        app.page.evaluate("() => window.dispatchEvent(new Event('orientationchange'))")
        app.page.wait_for_timeout(180)
        app.assert_elements_within_viewport_x("#dialogue-box", "T2 portrait 390x844 3-choice dialogue")
        app.assert_dialogue_layout_and_no_toast_obstruction(
            390,
            844,
            "T2 portrait 390x844 3-choice dialogue",
            check_mobile_keycaps=True,
        )

        # Rotate back to landscape and verify 3rd choice is directly clickable
        app.page.set_viewport_size({"width": 844, "height": 390})
        app.page.evaluate("() => window.dispatchEvent(new Event('orientationchange'))")
        app.page.wait_for_timeout(150)
        app.page.locator("button.dialogue-choice-btn").nth(2).click()
        app.page.wait_for_timeout(150)
        assert app.page.locator("#dialogue-choices.is-hidden").count() == 1 or app.state()["chronoPath"] == "weaver"
        app.assert_no_runtime_errors()


def t2_a1_floating_joystick_edge_tap_zero_lurch(ctx: E2EContext) -> None:
    with ctx.app_page(MOBILE_PORTRAIT) as app:
        app.start_new_chronicle(skip_intro=True)
        zone = app.get_rect("#touch-move-zone")

        pos_before = app.state()["player"]["pos"]
        # Tap near the top-left corner of #touch-move-zone without dragging:
        # a properly anchored floating joystick must center at pointerdown and emit 0 movement.
        tap_x = zone["left"] + 12
        tap_y = zone["top"] + 12

        app.page.evaluate(
            """({ x, y }) => {
              const el = document.getElementById('touch-move-zone');
              el.dispatchEvent(new PointerEvent('pointerdown', {
                bubbles: true, cancelable: true, pointerId: 41, pointerType: 'touch',
                isPrimary: true, clientX: x, clientY: y,
              }));
            }""",
            {"x": tap_x, "y": tap_y},
        )
        app.page.wait_for_timeout(260)
        pos_after = app.state()["player"]["pos"]
        app.page.evaluate(
            """({ x, y }) => {
              const el = document.getElementById('touch-move-zone');
              el.dispatchEvent(new PointerEvent('pointerup', {
                bubbles: true, cancelable: true, pointerId: 41, pointerType: 'touch',
                isPrimary: true, clientX: x, clientY: y,
              }));
            }""",
            {"x": tap_x, "y": tap_y},
        )

        drift = math.hypot(pos_after["x"] - pos_before["x"], pos_after["y"] - pos_before["y"])
        assert drift <= 8.0, (
            f"Stationary edge tap on floating joystick caused unwanted lurch of {drift:.1f}px "
            f"(before={pos_before}, after={pos_after})"
        )
        app.assert_no_runtime_errors()


def t2_a1_desktop_mouse_auto_switch_not_trapped_in_touch(ctx: E2EContext) -> None:
    touch_laptop = ViewportPreset(
        name="desktop_touchscreen_laptop",
        width=1280,
        height=720,
        device_scale_factor=1.0,
        has_touch=True,
        is_mobile=False,
    )
    with ctx.app_page(touch_laptop) as app:
        app.start_new_chronicle(skip_intro=True)
        # Move real desktop mouse across canvas and press a desktop key
        app.page.mouse.move(420, 360)
        app.page.wait_for_timeout(80)
        app.page.mouse.move(760, 380)
        app.page.keyboard.press("KeyD")
        app.page.wait_for_timeout(220)

        st = app.state()
        assert st["touchControlsVisible"] is False, (
            "Touchscreen laptop (1280x720) in 'auto' mode remained trapped showing touch controls after desktop mouse/keyboard input"
        )
        app.assert_no_runtime_errors()


def t2_a1_hidpi_dpr2_canvas_and_postfx_alignment(ctx: E2EContext) -> None:
    with ctx.app_page(DESKTOP_RETINA) as app:
        app.start_new_chronicle(skip_intro=True)
        app.page.wait_for_timeout(200)

        sample_js = """() => {
          const canvas = document.getElementById('game-canvas');
          const rect = canvas.getBoundingClientRect();
          const w = canvas.width;
          const h = canvas.height;
          const ctx = canvas.getContext('2d');
          if (!ctx || w < 100 || h < 100) return { ok: false };
          const midX = Math.floor(w / 2);
          const midY = Math.floor(h / 2);
          const patchStats = (x, y, rw, rh) => {
            const d = ctx.getImageData(x, y, rw, rh).data;
            let lum = 0, rb = 0;
            const n = d.length / 4;
            for (let i = 0; i < d.length; i += 4) {
              const r = d[i], g = d[i + 1], b = d[i + 2];
              lum += 0.299 * r + 0.587 * g + 0.114 * b;
              rb += (r - b);
            }
            return { lum: lum / n, rb: rb / n };
          };
          return {
            ok: true,
            dpr: window.devicePixelRatio,
            width: w,
            height: h,
            cssWidth: rect.width,
            cssHeight: rect.height,
            q1: patchStats(40, 40, 80, 60),
            q2: patchStats(w - 120, 40, 80, 60),
            q3: patchStats(40, h - 100, 80, 60),
            q4: patchStats(w - 120, h - 100, 80, 60),
            leftSeam: patchStats(midX - 14, 40, 10, midY - 120),
            rightSeam: patchStats(midX + 4, 40, 10, midY - 120),
            aboveSeam: patchStats(16, midY - 14, 140, 10),
            belowSeam: patchStats(16, midY + 4, 140, 10),
          };
        }"""

        # Capture baseline static frame BEFORE Stasis, then IMMEDIATELY after Stasis (D-01)
        # Subtracting before from after isolates the post-FX amber tint from static Foundry world lighting!
        before = app.page.evaluate(sample_js)
        assert before.get("ok"), f"Could not inspect DPR=2 canvas before Stasis: {before}"
        assert before["width"] >= 2500 and before["height"] >= 1400, (
            f"Expected DPR=2 backing canvas (~2560x1440), got {before['width']}x{before['height']}"
        )

        app.page.keyboard.press("KeyQ")
        app.wait_for_state("(s) => s.activeStasisFields >= 1", timeout_ms=2000)
        app.page.wait_for_timeout(160)
        after = app.page.evaluate(sample_js)
        assert after.get("ok"), f"Could not inspect DPR=2 canvas after Stasis: {after}"

        d_rb = {
            k: after[k]["rb"] - before[k]["rb"]
            for k in ("q1", "q2", "q3", "q4", "leftSeam", "rightSeam", "aboveSeam", "belowSeam")
        }
        d_lum = {
            k: after[k]["lum"] - before[k]["lum"]
            for k in ("q1", "q2", "q3", "q4", "leftSeam", "rightSeam", "aboveSeam", "belowSeam")
        }

        seam_x_rb_jump = abs(d_rb["leftSeam"] - d_rb["rightSeam"])
        seam_x_lum_jump = abs(d_lum["leftSeam"] - d_lum["rightSeam"])
        seam_y_rb_jump = abs(d_rb["aboveSeam"] - d_rb["belowSeam"])
        seam_y_lum_jump = abs(d_lum["aboveSeam"] - d_lum["belowSeam"])
        quad_rb_spread = max(d_rb["q1"], d_rb["q2"], d_rb["q3"], d_rb["q4"]) - min(
            d_rb["q1"], d_rb["q2"], d_rb["q3"], d_rb["q4"]
        )

        assert seam_x_rb_jump < 8.0 and seam_x_lum_jump < 8.0, (
            f"HiDPI DPR=2 vertical mid-screen seam discontinuity (D-01)! "
            f"seam_x_rb_jump={seam_x_rb_jump:.2f}, seam_x_lum_jump={seam_x_lum_jump:.2f}, d_rb={d_rb}, d_lum={d_lum}"
        )
        assert seam_y_rb_jump < 8.0 and seam_y_lum_jump < 8.0, (
            f"HiDPI DPR=2 horizontal mid-screen seam discontinuity (D-01)! "
            f"seam_y_rb_jump={seam_y_rb_jump:.2f}, seam_y_lum_jump={seam_y_lum_jump:.2f}, d_rb={d_rb}, d_lum={d_lum}"
        )
        assert quad_rb_spread < 10.0, (
            f"HiDPI DPR=2 quadrant Stasis tint clipping detected (D-01)! "
            f"quad_rb_spread={quad_rb_spread:.2f}, d_rb={d_rb}"
        )

        # D-14: Desktop DPR=2 minimap backing store respects DPR scaling without clipping
        mm = app.page.evaluate(
            """() => {
              const c = document.getElementById('hud-minimap-canvas');
              if (!c) return { ok: false };
              const r = c.getBoundingClientRect();
              const dpr = window.devicePixelRatio || 1;
              return {
                ok: true,
                w: c.width,
                h: c.height,
                cssW: r.width,
                cssH: r.height,
                expectedW: Math.round(r.width * dpr),
                expectedH: Math.round(r.height * dpr),
              };
            }"""
        )
        assert mm.get("ok") and mm["w"] >= mm["expectedW"] - 8 and mm["h"] >= mm["expectedH"] - 8, (
            f"Desktop DPR=2 #hud-minimap-canvas backing store under-scaled (D-14): {mm}"
        )
        app.assert_no_runtime_errors()


def t2_a1_narrow_360x640_modals_zero_overflow(ctx: E2EContext) -> None:
    with ctx.app_page(MOBILE_NARROW) as app:
        app.assert_no_horizontal_overflow("360x640 title")
        app.start_new_chronicle(skip_intro=True)
        app.assert_no_horizontal_overflow("360x640 gameplay")

        for modal in ("forge", "timeline", "codex", "settings", "leaderboard"):
            app.page.evaluate(f"() => window.__EMBERCLOCK__.openModal('{modal}')")
            app.page.wait_for_timeout(160)
            app.assert_no_horizontal_overflow(f"360x640 modal={modal}")
            app.assert_elements_within_viewport_x(
                f"#{modal}-modal",
                f"360x640 modal={modal} bounding-box check",
            )
            app.page.keyboard.press("Escape")
            app.page.wait_for_timeout(100)

        app.assert_no_runtime_errors()


# =============================================================================
# AREA 2 — GAMEPLAY & COMBAT BOUNDARIES (6 TESTS)
# =============================================================================


def t2_a2_boss_arena_left_boundary_clamping(ctx: E2EContext) -> None:
    with ctx.app_page(DESKTOP_1280) as app:
        # D-18: Calling practiceBoss('vulkan') from title must hide #title-screen & clear activeOverlay from 'title'
        app.page.evaluate("() => window.__EMBERCLOCK__.practiceBoss('vulkan')")
        app.page.wait_for_timeout(200)
        app.skip_dialogue_if_open(max_scenes=3)
        st_enter = app.wait_for_state("(s) => s.boss !== null && s.activeOverlay === 'none'", timeout_ms=5000)
        assert not app.is_visible("#title-screen"), (
            "window.__EMBERCLOCK__.practiceBoss('vulkan') left #title-screen visible (D-18)"
        )
        assert st_enter["activeOverlay"] != "title"

        # Attempt to walk and dash west past bossArena.x (1080) to cheese the boss
        app.page.keyboard.down("KeyA")
        for _ in range(4):
            app.page.keyboard.press("Space")
            app.page.wait_for_timeout(280)
        app.page.keyboard.up("KeyA")

        st = app.state()
        px = st["player"]["pos"]["x"]
        assert px >= 1075, (
            f"Player escaped left out of boss arena (bossArena.x=1080)! Got player.pos.x={px}"
        )
        app.assert_no_runtime_errors()


def t2_a2_boss_stasis_stacking_and_freeze(ctx: E2EContext) -> None:
    with ctx.app_page(DESKTOP_1280) as app:
        app.start_new_chronicle(skip_intro=True)
        app.trigger_boss_and_enter_fight()

        # Walk up to Vulkan-09 inside boss arena
        app.page.keyboard.down("KeyD")
        app.page.wait_for_timeout(700)
        app.page.keyboard.up("KeyD")
        app.page.mouse.move(980, 360)

        # Cast Chrono Stasis on Vulkan-09 and strike 3 times while frozen to stack kinetic damage
        app.page.keyboard.press("KeyQ")
        app.wait_for_state("(s) => s.activeStasisFields >= 1", timeout_ms=2000)

        for _ in range(3):
            app.page.keyboard.press("KeyJ")
            app.page.wait_for_timeout(140)

        st_mid = app.state()
        assert st_mid["boss"] is not None, "Boss disappeared unexpectedly"
        hp_before_shatter = st_mid["boss"]["hp"]

        # Wait for the Stasis bubble to expire and detonate its stored kinetic shatter damage
        st_after = app.wait_for_state(
            "(s) => s.activeStasisFields === 0 || s.boss === null",
            timeout_ms=6000,
        )
        hp_after_shatter = st_after["boss"]["hp"] if st_after["boss"] else 0
        shatter_dmg = hp_before_shatter - hp_after_shatter
        assert shatter_dmg >= 15, (
            f"Expected Chrono Stasis shatter burst on Vulkan-09 to deal >=15 stacked kinetic damage "
            f"upon expiry, got delta={shatter_dmg} (before={hp_before_shatter}, after={hp_after_shatter})"
        )

        # D-02: Verify arena floor is not burned out to solid white/peach by leaked frameTelegraphs
        wo = app.measure_canvas_whiteout_ratio()
        assert wo.get("ok") and wo["nearWhiteRatio"] < 0.045, (
            f"Arena floor saturated by leaked frameTelegraphs burn-in (D-02): {wo}"
        )
        app.assert_no_runtime_errors()


def t2_a2_echo_rewind_corner_wall_clamping(ctx: E2EContext) -> None:
    with ctx.app_page(DESKTOP_1280) as app:
        app.start_new_chronicle(skip_intro=True)

        # 1. Top-left perimeter corner walls
        app.page.keyboard.down("KeyW")
        app.page.keyboard.down("KeyA")
        app.page.wait_for_timeout(850)
        app.page.keyboard.up("KeyW")
        app.page.keyboard.up("KeyA")

        app.page.keyboard.press("KeyE")
        app.page.wait_for_timeout(180)
        st1 = app.state()
        x1, y1 = st1["player"]["pos"]["x"], st1["player"]["pos"]["y"]
        assert math.isfinite(x1) and math.isfinite(y1), f"Non-finite coords after TL rewind: {st1['player']['pos']}"
        assert 36 <= x1 <= 1564 and 36 <= y1 <= 964, (
            f"Player rewound outside top-left arena perimeter walls: ({x1}, {y1})"
        )

        # 2. Bottom-right boss-arena boundary & interior obstacle check (Feature #13 double-clamping & resolveCircleObstacles)
        app.trigger_boss_and_enter_fight()
        app.page.keyboard.down("KeyS")
        app.page.keyboard.down("KeyD")
        for _ in range(3):
            app.page.keyboard.press("Space")
            app.page.wait_for_timeout(240)
        app.page.wait_for_timeout(400)
        app.page.keyboard.up("KeyS")
        app.page.keyboard.up("KeyD")

        app.page.keyboard.press("KeyE")
        app.page.wait_for_timeout(200)
        st2 = app.state()
        x2, y2 = st2["player"]["pos"]["x"], st2["player"]["pos"]["y"]
        assert math.isfinite(x2) and math.isfinite(y2), f"Non-finite coords after BR rewind: {st2['player']['pos']}"
        assert 36 <= x2 <= 1564 and 36 <= y2 <= 964, (
            f"Player rewound outside bottom-right arena perimeter walls: ({x2}, {y2})"
        )

        # Verify player is not wedged inside any obstacle/wall after rewind (can move northwest cleanly)
        app.page.keyboard.down("KeyW")
        app.page.keyboard.down("KeyA")
        app.page.wait_for_timeout(300)
        app.page.keyboard.up("KeyW")
        app.page.keyboard.up("KeyA")
        st3 = app.state()
        moved = math.hypot(st3["player"]["pos"]["x"] - x2, st3["player"]["pos"]["y"] - y2)
        assert moved >= 15, (
            f"Player appeared stuck/wedged in obstacle or wall after Echo Rewind: ({x2},{y2}) -> {st3['player']['pos']}"
        )
        assert st3["player"]["alive"] is True
        app.assert_no_runtime_errors()


def t2_a2_zero_chrono_ability_exhaustion_floor(ctx: E2EContext) -> None:
    with ctx.app_page(DESKTOP_1280) as app:
        app.start_new_chronicle(skip_intro=True)

        # Drain Chrono completely via Overdrive + rapid Stasis / Rewind spam
        app.page.keyboard.press("KeyR")
        for _ in range(6):
            app.page.keyboard.press("KeyQ")
            app.page.keyboard.press("KeyE")
            app.page.wait_for_timeout(50)

        st = app.state()
        chrono = st["player"]["chrono"]
        assert isinstance(chrono, (int, float)) and math.isfinite(chrono), f"Invalid chrono: {chrono!r}"
        assert chrono >= 0, f"Chrono energy went negative: {chrono}"
        app.assert_no_runtime_errors()


def t2_a2_rapid_dash_exhaustion_floor_and_recovery(ctx: E2EContext) -> None:
    with ctx.app_page(DESKTOP_1280) as app:
        app.start_new_chronicle(skip_intro=True)

        # Spam Space 8 times
        for _ in range(8):
            app.page.keyboard.press("Space")
            app.page.wait_for_timeout(60)

        st_low = app.state()
        assert st_low["player"]["dashCharges"] >= 0, (
            f"dashCharges went negative: {st_low['player']['dashCharges']}"
        )

        # Wait for full recovery back to >= 2 base charges
        st_rec = app.wait_for_state("(s) => s.player.dashCharges >= 2", timeout_ms=4500)
        assert st_rec["player"]["dashCharges"] >= 2, (
            f"Expected dashCharges to recover to >=2, got {st_rec['player']['dashCharges']}"
        )
        app.assert_no_runtime_errors()


def t2_a2_combo_rank_bounds_and_decay(ctx: E2EContext) -> None:
    with ctx.app_page(DESKTOP_1280) as app:
        app.start_new_chronicle(skip_intro=True)

        # Verify v2 Combo Rank Meter via optional getComboRank() hook OR visible HUD combo rank badge (Feature #18)
        base_rank = app.get_combo_rank()
        assert base_rank in ("D", "C", "B", "A", "S", "SSS"), (
            f"Expected valid Combo Rank ('D'..'SSS') from getComboRank() or HUD rank badge, got {base_rank!r}"
        )

        # Fight Vulkan-09 briefly to build combo >= 2, then pause attacking so combo decays to 0
        app.trigger_boss_and_enter_fight()
        app.page.keyboard.down("KeyD")
        app.page.wait_for_timeout(650)
        app.page.keyboard.up("KeyD")
        app.page.mouse.move(980, 360)
        for _ in range(4):
            app.page.keyboard.press("KeyJ")
            app.page.wait_for_timeout(130)

        st_peak = app.state()
        assert st_peak["player"]["comboCount"] >= 1, f"Expected combo >= 1 after striking boss: {st_peak['player']}"

        # Move away and wait for combo timer decay
        app.page.keyboard.down("KeyA")
        app.page.wait_for_timeout(450)
        app.page.keyboard.up("KeyA")
        st_decayed = app.wait_for_state("(s) => s.player.comboCount === 0", timeout_ms=6500)
        assert st_decayed["player"]["comboCount"] == 0
        app.assert_no_runtime_errors()


# =============================================================================
# AREA 3 — UI, STORY, MODALS & CONTROLS BOUNDARIES (6 TESTS)
# =============================================================================


def t2_a3_codex_ending_replay_clean_exit_no_softlock(ctx: E2EContext) -> None:
    seed = {
        "emberclock_v1_global_profile": {
            "version": 1,
            "settings": make_valid_save_data()["settings"],
            "unlockedAchievements": [],
            "discoveredBestiary": ["vulkan"],
            "unlockedEndings": ["ending_preserver"],
            "bestChapterRecords": {},
            "localLeaderboardCache": [],
            "updatedAt": "2026-12-28T04:00:00.000Z",
        }
    }
    with ctx.app_page(DESKTOP_1280, pre_init_storage=seed) as app:
        app.start_new_chronicle(skip_intro=True)
        app.page.keyboard.press("KeyC")
        app.wait_for_state("(s) => s.activeOverlay === 'codex'", timeout_ms=3000)

        app.page.click("#tab-codex-endings")
        app.page.wait_for_timeout(100)
        app.page.click("#btn-replay-ending_preserver")
        app.page.wait_for_timeout(150)
        assert app.is_visible("#victory-modal"), "#victory-modal should open for epilogue replay"

        # Click Next Slide through all slides until Close Epilogue closes the modal
        for _ in range(8):
            if not app.is_visible("#victory-modal"):
                break
            app.page.click("#btn-epilogue-next")
            app.page.wait_for_timeout(100)

        assert not app.is_visible("#victory-modal"), "#victory-modal failed to close after epilogue replay"
        st_after = app.state()
        assert st_after["activeOverlay"] != "victory", (
            f"Soft-lock detected! activeOverlay stayed stuck at 'victory' after closing Codex ending replay: {st_after}"
        )

        # Verify keyboard shortcuts still work (not permanently blocked by stuck 'victory' overlay)
        app.page.keyboard.press("Escape")
        app.page.wait_for_timeout(150)
        if app.state()["activeOverlay"] != "none":
            app.page.keyboard.press("Escape")
            app.page.wait_for_timeout(150)
        app.page.keyboard.press("KeyT")
        st_tl = app.wait_for_state("(s) => s.activeOverlay === 'timeline'", timeout_ms=2500)
        assert st_tl["activeOverlay"] == "timeline"
        app.assert_no_runtime_errors()


def t2_a3_leaderboard_rapid_tab_switch_race(ctx: E2EContext) -> None:
    # Seed recognizable Campaign vs Speedrun entries on live backend
    camp_name = unique_tag("RaceCamp")
    sr_name = unique_tag("RaceSpd")
    assert ctx.http.post_json(
        "/api/leaderboard",
        make_valid_leaderboard_payload(player_name=camp_name, mode="campaign", score=995000),
    ).status == 201
    assert ctx.http.post_json(
        "/api/leaderboard",
        make_valid_leaderboard_payload(player_name=sr_name, mode="speedrun", time_ms=25_000),
    ).status == 201

    with ctx.app_page(DESKTOP_1280) as app:
        # Delay ONLY the Campaign fetch asynchronously inside the browser (non-blocking, hitting the real Worker)
        # so rapid tab switches occur while mode=campaign is genuinely in-flight!
        app.page.evaluate(
            """() => {
              const origFetch = window.fetch.bind(window);
              window.__e2eCampaignDelayed = false;
              window.fetch = async (input, init) => {
                const url = typeof input === 'string' ? input : (input && input.url) || '';
                const resp = await origFetch(input, init);
                if (url.includes('/api/leaderboard') && url.includes('mode=campaign')) {
                  window.__e2eCampaignDelayed = true;
                  await new Promise((r) => setTimeout(r, 700));
                }
                return resp;
              };
            }"""
        )

        app.page.click("#btn-title-leaderboard")
        app.page.wait_for_timeout(80)
        # Rapidly switch tabs while delayed campaign fetch is genuinely in-flight
        app.page.click("#tab-lb-boss_rush")
        app.page.wait_for_timeout(40)
        app.page.click("#tab-lb-speedrun")

        # Wait for delayed campaign request to finish and verify it did NOT clobber speedrun tab!
        app.page.wait_for_timeout(1000)
        was_delayed = app.page.evaluate("() => Boolean(window.__e2eCampaignDelayed)")
        assert was_delayed, "Expected mode=campaign leaderboard fetch to be asynchronously delayed"
        speedrun_active = app.page.evaluate(
            "() => document.getElementById('tab-lb-speedrun')?.classList.contains('is-active') ?? false"
        )
        assert speedrun_active, "#tab-lb-speedrun should remain active"
        table_text = app.page.text_content("#lb-table-container") or ""
        assert sr_name in table_text, (
            f"Expected Speedrun entry {sr_name!r} in #lb-table-container, got: {table_text[:300]!r}"
        )
        assert camp_name not in table_text, (
            f"Stale delayed Campaign response ({camp_name!r}) overwrote active Speedrun tab!"
        )
        app.assert_no_runtime_errors()


def t2_a3_forge_fifth_relic_rejection_and_zero_shards_guard(ctx: E2EContext) -> None:
    with ctx.app_page(DESKTOP_1280) as app:
        app.start_new_chronicle(skip_intro=True)
        assert app.state()["player"]["emberShards"] == 0

        app.page.keyboard.press("Tab")
        app.wait_for_state("(s) => s.activeOverlay === 'forge'", timeout_ms=3000)
        assert app.page.locator("#btn-upgrade-blade").is_disabled(), (
            "#btn-upgrade-blade should be disabled when player has 0 shards"
        )
        assert app.state()["player"]["emberShards"] == 0

        # Grant shards, buy 5 relics, equip 4 -> 5th must be rejected with Slots Full (4/4)
        app.page.evaluate("() => window.__EMBERCLOCK__.grantResources(3000, 5)")
        app.page.click("#tab-forge-relics")
        app.page.wait_for_timeout(100)

        five = ("cinder_edge", "hourglass_heart", "mainspring_coil", "verdigris_aegis", "parry_lightning")
        for rid in five[:4]:
            app.buy_and_equip_relic(rid)

        # Buy 5th relic (cannot auto-equip because 4/4 slots are full)
        app.page.click(f"#btn-relic-action-{five[4]}")
        app.page.wait_for_timeout(80)

        fifth_btn = app.page.locator(f"#btn-relic-action-{five[4]}")
        assert fifth_btn.is_disabled(), "5th relic Equip button must be disabled when 4/4 slots are full"
        assert "4/4" in (fifth_btn.text_content() or ""), (
            f"Expected Slots Full (4/4) label on 5th relic button, got {fifth_btn.text_content()!r}"
        )
        assert len(app.state()["player"]["equippedRelics"]) == 4
        app.assert_no_runtime_errors()


def t2_a3_dialogue_scrim_tap_advance_and_skip_blocked_on_choice(ctx: E2EContext) -> None:
    with ctx.app_page(DESKTOP_1280) as app:
        app.page.click("#btn-new-chronicle")
        app.wait_for_state("(s) => s.activeOverlay === 'dialogue'", timeout_ms=3000)

        # Complete typewriter reveal of line 1 via Space so text is stable,
        # then tap the outer #dialogue-overlay scrim (top-center outside #dialogue-box)
        # and verify it advances to line 2!
        app.page.keyboard.press("Space")
        app.page.wait_for_timeout(120)
        line_1 = (app.page.text_content("#dialogue-text") or "").strip()
        assert len(line_1) > 20, f"Expected full line 1 text, got {line_1!r}"

        app.page.mouse.click(640, 60)
        app.page.wait_for_timeout(200)
        line_2 = (app.page.text_content("#dialogue-text") or "").strip()
        assert line_2 != line_1 and not line_2.startswith(line_1[:24]), (
            "Clicking outer #dialogue-overlay scrim failed to advance dialogue to line 2 (Feature #24 full-scrim tap)"
        )

        # Enter gameplay, defeat Ch1 boss to reach 3-choice dialogue, verify Skip does NOT bypass choice
        app.skip_dialogue_if_open(max_scenes=3)
        app.empower_player_via_forge(shards=4000, cores=8)
        app.trigger_boss_and_enter_fight()
        app.defeat_active_boss_via_combat(max_seconds=18.0)

        app.wait_for_state("(s) => s.activeOverlay === 'dialogue'", timeout_ms=5000)
        choices = app.advance_dialogue_to_choices(max_steps=16)
        assert len(choices) == 3

        # Clicking Skip Scene while choices are presented must NOT skip/close the mandatory choice
        if app.is_visible("#btn-dialogue-skip") and not app.page.locator("#btn-dialogue-skip").is_disabled():
            app.page.click("#btn-dialogue-skip")
            app.page.wait_for_timeout(150)
        assert app.state()["activeOverlay"] == "dialogue", (
            "Skip Scene bypassed mandatory Temporal Path choice dialogue!"
        )
        assert app.page.locator("button.dialogue-choice-btn").count() == 3
        app.assert_no_runtime_errors()


def t2_a3_invalid_cloud_sync_code_ui_error_handling(ctx: E2EContext) -> None:
    with ctx.app_page(DESKTOP_1280) as app:
        app.page.click("#btn-load-cloud")
        app.wait_for_state("(s) => s.activeOverlay === 'saves'", timeout_ms=3000)
        app.page.fill("#input-cloud-sync-code", "BAD01IO!")
        app.page.click("#btn-cloud-import")
        app.page.wait_for_timeout(450)

        status_text = (app.page.text_content("#saves-status-msg") or "").strip()
        is_error_cls = app.page.evaluate(
            "() => document.getElementById('saves-status-msg')?.classList.contains('is-error') ?? false"
        )
        assert is_error_cls or "fail" in status_text.lower() or "invalid" in status_text.lower(), (
            f"Expected clear error message for invalid sync code, got text={status_text!r}, is_error={is_error_cls}"
        )
        app.assert_no_runtime_errors(ignore_network=True)


def t2_a3_offline_network_fallback_zero_page_errors(ctx: E2EContext) -> None:
    with ctx.app_page(DESKTOP_1280, block_api=True, block_agents=True) as app:
        assert app.is_visible("#title-screen")

        # Open Leaderboard offline -> should degrade gracefully with zero uncaught pageerror
        app.page.click("#btn-title-leaderboard")
        app.page.wait_for_timeout(350)
        assert app.is_visible("#leaderboard-modal")
        app.page.click("#btn-lb-close")
        app.page.wait_for_timeout(120)

        # Start gameplay offline -> plays cleanly
        st = app.start_new_chronicle(skip_intro=True)
        assert st["mode"] == "playing"
        app.page.keyboard.press("KeyD")
        app.page.keyboard.press("KeyJ")
        app.page.wait_for_timeout(120)
        app.assert_no_runtime_errors(ignore_network=True)


# =============================================================================
# AREA 4 — REST API BOUNDARY & NEGATIVE TESTS (6 TESTS)
# =============================================================================


def t2_a4_api_unknown_route_404(ctx: E2EContext) -> None:
    r_get = ctx.http.get("/api/does-not-exist-e2e")
    assert r_get.status == 404, f"Expected 404 for unknown GET /api route, got {r_get.status}"
    assert r_get.json().get("ok") is False

    r_post = ctx.http.post_json("/api/does-not-exist-e2e", {"x": 1})
    assert r_post.status == 404, f"Expected 404 for unknown POST /api route, got {r_post.status}"
    assert r_post.json().get("ok") is False


def t2_a4_api_leaderboard_invalid_bounds_and_enums_400(ctx: E2EContext) -> None:
    # Bad query params
    assert ctx.http.get("/api/leaderboard?mode=invalid_mode").status == 400
    assert ctx.http.get("/api/leaderboard?mode=campaign&limit=0").status == 400
    assert ctx.http.get("/api/leaderboard?mode=campaign&limit=500").status == 400
    assert ctx.http.get("/api/leaderboard?mode=campaign&limit=abc").status == 400

    # Bad POST bodies
    bad_cases = [
        ("negative score", make_valid_leaderboard_payload(score=-1)),
        ("huge score", make_valid_leaderboard_payload(score=99_999_999)),
        ("timeMs below 1000", make_valid_leaderboard_payload(time_ms=500)),
        ("invalid grade", make_valid_leaderboard_payload(grade="Z")),
        ("invalid chronoPath", make_valid_leaderboard_payload(chrono_path="chaos")),
        ("chaptersCleared > 5", make_valid_leaderboard_payload(chapters_cleared=6)),
        ("blank playerName", make_valid_leaderboard_payload(player_name="   ")),
        ("invalid ending id", make_valid_leaderboard_payload(ending="ending_bogus_fake")),
    ]
    for label, payload in bad_cases:
        resp = ctx.http.post_json("/api/leaderboard", payload)
        assert resp.status == 400, (
            f"POST /api/leaderboard ({label}) expected HTTP 400, got {resp.status}: {resp.text[:200]}"
        )
        assert resp.json().get("ok") is False


def t2_a4_api_leaderboard_payload_over_16kib_413(ctx: E2EContext) -> None:
    oversized = {
        **make_valid_leaderboard_payload(),
        "padding": "X" * 17_500,
    }
    resp = ctx.http.post_json("/api/leaderboard", oversized)
    assert resp.status == 413, f"Expected HTTP 413 for >16 KiB leaderboard payload, got {resp.status}"


def t2_a4_api_save_payload_over_128kib_413_and_malformed_json_400(ctx: E2EContext) -> None:
    oversized = json.dumps({"save": make_valid_save_data(), "blob": "A" * 135_000}).encode("utf-8")
    r_big = ctx.http.post_raw("/api/save", oversized)
    assert r_big.status == 413, f"Expected HTTP 413 for >128 KiB save payload, got {r_big.status}"

    r_bad_json = ctx.http.post_raw("/api/save", b"{malformed-json")
    assert r_bad_json.status == 400, f"Expected HTTP 400 for malformed JSON, got {r_bad_json.status}"

    r_empty = ctx.http.post_raw("/api/save", b"")
    assert r_empty.status == 400, f"Expected HTTP 400 for empty POST /api/save, got {r_empty.status}"


def t2_a4_api_save_invalid_sync_code_400_and_missing_404(ctx: E2EContext) -> None:
    for bad_code in ("BAD01IOX", "SHORT", "12345678", "LOWER_XX"):
        r = ctx.http.get(f"/api/save/{bad_code}")
        assert r.status == 400, f"GET /api/save/{bad_code} expected 400, got {r.status}"

    r_post_bad = ctx.http.post_json("/api/save", {"code": "00001111", "save": make_valid_save_data()})
    assert r_post_bad.status == 400, f"POST /api/save with invalid code expected 400, got {r_post_bad.status}"

    missing_code = random_sync_code()
    r_missing = ctx.http.get(f"/api/save/{missing_code}")
    assert r_missing.status == 404, f"GET /api/save/{missing_code} expected 404, got {r_missing.status}"


def t2_a4_api_save_array_deduplication_and_settings_sanitization(ctx: E2EContext) -> None:
    dirty = make_valid_save_data(
        unlocked_chapters=[1, 1, 2, 2, 3, 99],  # type: ignore[arg-type]
        completed_chapters=[1, 1, 2, 2],
        defeated_bosses=["vulkan", "vulkan", "not_a_boss"],
        unlocked_relics=["cinder_edge", "cinder_edge", "hourglass_heart", "hourglass_heart"],
        equipped_relics=["cinder_edge", "cinder_edge"],
    )
    dirty["settings"]["masterVolume"] = 9.9
    dirty["settings"]["touchControlsMode"] = "bogus_mode"

    resp = ctx.http.post_json("/api/save", {"save": dirty})
    assert resp.status == 201, f"Expected 201 for sanitized save, got {resp.status}: {resp.text}"
    saved = resp.json()["save"]

    assert saved["unlockedChapters"] == [1, 2, 3], (
        f"Expected deduplicated/filtered unlockedChapters [1, 2, 3], got {saved['unlockedChapters']}"
    )
    assert saved["completedChapters"] == [1, 2], (
        f"Expected deduplicated completedChapters [1, 2], got {saved['completedChapters']}"
    )
    assert saved["defeatedBosses"] == ["vulkan"], (
        f"Expected deduplicated/filtered defeatedBosses ['vulkan'], got {saved['defeatedBosses']}"
    )
    assert len(saved["unlockedRelics"]) == len(set(saved["unlockedRelics"])) == 2, (
        f"Expected deduplicated unlockedRelics, got {saved['unlockedRelics']}"
    )
    assert len(saved["equippedRelics"]) == len(set(saved["equippedRelics"])) == 1, (
        f"Expected deduplicated equippedRelics, got {saved['equippedRelics']}"
    )
    assert 0.0 <= saved["settings"]["masterVolume"] <= 1.0
    assert saved["settings"].get("touchControlsMode") == "auto", (
        f"Expected invalid touchControlsMode sanitized to 'auto', got {saved['settings']}"
    )


# =============================================================================
# AREA 5 — CLOUDFLARE AGENTS SDK BOUNDARY & SECURITY TESTS (6 TESTS)
# =============================================================================


def t2_a5_chrono_nexus_invalid_shard_name_404(ctx: E2EContext) -> None:
    resp = ctx.http.get("/agents/chrono-nexus-agent/invalid-shard-xyz")
    assert resp.status == 404, (
        f"Expected HTTP 404 for unauthorized ChronoNexusAgent shard name, got {resp.status} "
        f"(content-type={resp.header('content-type')!r})"
    )


def t2_a5_player_chronicle_invalid_sync_code_400(ctx: E2EContext) -> None:
    for bad in ("BAD_01IO", "SHORT", "00001111"):
        resp = ctx.http.get(f"/agents/player-chronicle-agent/{bad}")
        assert resp.status == 400, (
            f"Expected HTTP 400 for invalid PlayerChronicleAgent code {bad!r}, got {resp.status} "
            f"(content-type={resp.header('content-type')!r})"
        )


def t2_a5_chrono_nexus_spoofed_client_state_write_rejected(ctx: E2EContext) -> None:
    ws_url = ctx.http.ws_url("/agents/chrono-nexus-agent/aethel-vane")
    with ctx.app_page(DESKTOP_1280) as app:
        res = app.agents_ws_session(
            ws_url,
            wait_initial_state=True,
            spoof_state_write={
                "version": 999,
                "onlineCount": 999999,
                "totalLiveRuns": 999999,
                "topScore": 9_876_543,
            },
            timeout_ms=5000,
        )
        assert res["opened"], f"Failed to connect to ChronoNexusAgent: {res}"
        rejected = len(res["stateErrors"]) >= 1 or (res["closed"] and res["closeCode"] != 1000)
        assert rejected, (
            f"ChronoNexusAgent did NOT reject client spoofed cf_agent_state write! res={res}"
        )

        # Re-read state on a fresh connection to guarantee server state was NOT mutated
        verify = app.agents_ws_session(ws_url, wait_initial_state=True, timeout_ms=4500)
        assert verify["opened"] and isinstance(verify["initialState"], dict)
        assert verify["initialState"].get("topScore") != 9_876_543, (
            "SECURITY FAILURE: spoofed client state write mutated ChronoNexusAgent topScore!"
        )
        assert verify["initialState"].get("totalLiveRuns") != 999999, (
            "SECURITY FAILURE: spoofed client state write mutated ChronoNexusAgent totalLiveRuns!"
        )


def t2_a5_player_chronicle_spoofed_client_state_write_rejected(ctx: E2EContext) -> None:
    code = random_sync_code()
    ws_url = ctx.http.ws_url(f"/agents/player-chronicle-agent/{code}")
    with ctx.app_page(DESKTOP_1280) as app:
        res = app.agents_ws_session(
            ws_url,
            wait_initial_state=True,
            spoof_state_write={
                "syncCode": code,
                "playerName": "HACKER",
                "emberShards": 9_999_999,
                "bestScore": 9_999_999,
            },
            timeout_ms=5000,
        )
        assert res["opened"], f"Failed to connect to PlayerChronicleAgent: {res}"
        rejected = len(res["stateErrors"]) >= 1 or (res["closed"] and res["closeCode"] != 1000)
        assert rejected, (
            f"PlayerChronicleAgent did NOT reject client spoofed cf_agent_state write! res={res}"
        )

        verify = app.agents_ws_session(ws_url, wait_initial_state=True, timeout_ms=4500)
        assert verify["opened"] and isinstance(verify["initialState"], dict)
        assert verify["initialState"].get("emberShards") != 9_999_999
        assert verify["initialState"].get("bestScore") != 9_999_999


def t2_a5_player_chronicle_caps_10_revisions_6_presets_invalid_restore(ctx: E2EContext) -> None:
    code = random_sync_code()
    ws_url = ctx.http.ws_url(f"/agents/player-chronicle-agent/{code}")

    rpcs: list[dict[str, Any]] = []
    # 12 sequential save syncs -> must cap at 10 revisions
    for i in range(1, 13):
        rpcs.append(
            {
                "id": f"sync_{i}",
                "method": "syncSaveSlot",
                "args": [make_valid_save_data(ember_shards=100 * i), f"Rev {i}"],
            }
        )
    rpcs.append({"id": "list_revs", "method": "listRevisions", "args": []})

    # 7 build presets -> must enforce 6-preset cap
    for i in range(1, 8):
        rpcs.append(
            {
                "id": f"preset_{i}",
                "method": "saveBuildPreset",
                "args": [
                    {
                        "name": f"Preset {i}",
                        "chronoPath": "weaver",
                        "equippedRelics": ["cinder_edge"],
                    }
                ],
            }
        )
    rpcs.append({"id": "list_presets", "method": "listBuildPresets", "args": []})
    rpcs.append({"id": "bad_restore", "method": "restoreRevision", "args": ["nonexistent_rev_999"]})

    with ctx.app_page(DESKTOP_1280) as app:
        res = app.agents_ws_session(ws_url, wait_initial_state=True, rpcs=rpcs, timeout_ms=6500)
        assert res["opened"], f"WS connect failed: {res}"

        revs_rpc = res["rpcResults"].get("list_revs")
        assert revs_rpc and revs_rpc.get("success") is True, f"listRevisions failed: {revs_rpc}"
        revs = revs_rpc["result"]
        assert isinstance(revs, list) and len(revs) == 10, (
            f"Expected revision history capped at exactly 10 after 12 syncs, got {len(revs) if isinstance(revs, list) else revs}"
        )

        presets_rpc = res["rpcResults"].get("list_presets")
        assert presets_rpc and presets_rpc.get("success") is True
        presets = presets_rpc["result"]
        assert isinstance(presets, list) and len(presets) == 6, (
            f"Expected build presets capped at exactly 6 after 7 attempts, got {len(presets) if isinstance(presets, list) else presets}"
        )

        bad_restore = res["rpcResults"].get("bad_restore")
        assert bad_restore is not None and bad_restore.get("success") is False, (
            f"Expected restoreRevision with nonexistent ID to return structured RPC error, got {bad_restore}"
        )


def t2_a5_agents_invalid_rpc_args_and_unknown_method_resilience(ctx: E2EContext) -> None:
    ws_url = ctx.http.ws_url("/agents/chrono-nexus-agent/aethel-vane")
    with ctx.app_page(DESKTOP_1280) as app:
        res = app.agents_ws_session(
            ws_url,
            wait_initial_state=True,
            rpcs=[
                {"id": "bad_method", "method": "definitelyUnknownRpcMethod_xyz", "args": []},
                {
                    "id": "bad_echo",
                    "method": "leaveChronoEcho",
                    "args": [{"playerName": "", "chapter": 99, "x": -999, "y": -999, "message": ""}],
                },
                {
                    "id": "good_oracle",
                    "method": "consultChronoOracle",
                    "args": [{"chapter": 2, "bossId": "maren", "chronoPath": "preserver"}],
                },
            ],
            timeout_ms=5000,
        )
        assert res["opened"], f"WS connect failed: {res}"
        bad_m = res["rpcResults"].get("bad_method")
        assert bad_m and bad_m.get("success") is False, f"Unknown method should return success=false: {bad_m}"
        bad_e = res["rpcResults"].get("bad_echo")
        assert bad_e and bad_e.get("success") is False, f"Invalid echo args should return success=false: {bad_e}"

        # Socket must stay healthy and serve valid RPC afterward
        good = res["rpcResults"].get("good_oracle")
        assert good and good.get("success") is True, (
            f"Socket failed to process valid RPC after invalid calls: {good}"
        )


# =============================================================================
# TIER 2 EXPORTED TEST REGISTRY (30 TESTS)
# =============================================================================

TIER2_TESTS: list[TestCase] = [
    # Area 1 (6)
    TestCase(
        "t2_a1_portrait_touch_move_zone_no_hud_boss_overlap",
        2,
        "area_1_viewport_mobile",
        "Portrait #touch-move-zone does not overlap #hud-vitals or #hud-boss-bar during boss fight",
        t2_a1_portrait_touch_move_zone_no_hud_boss_overlap,
    ),
    TestCase(
        "t2_a1_landscape_3choice_dialogue_no_clipping",
        2,
        "area_1_viewport_mobile",
        "844x390 landscape 3-choice dialogue fits within viewport with all 3 choices clickable",
        t2_a1_landscape_3choice_dialogue_no_clipping,
    ),
    TestCase(
        "t2_a1_floating_joystick_edge_tap_zero_lurch",
        2,
        "area_1_viewport_mobile",
        "Stationary edge tap on floating joystick produces zero unwanted character lurch",
        t2_a1_floating_joystick_edge_tap_zero_lurch,
    ),
    TestCase(
        "t2_a1_desktop_mouse_auto_switch_not_trapped_in_touch",
        2,
        "area_1_viewport_mobile",
        "Touch-capable 1280x720 desktop switches out of touch controls upon mouse/keyboard input",
        t2_a1_desktop_mouse_auto_switch_not_trapped_in_touch,
    ),
    TestCase(
        "t2_a1_hidpi_dpr2_canvas_and_postfx_alignment",
        2,
        "area_1_viewport_mobile",
        "DPR=2 HiDPI canvas and Stasis full-screen post-FX render cleanly without 1x quadrant clipping",
        t2_a1_hidpi_dpr2_canvas_and_postfx_alignment,
    ),
    TestCase(
        "t2_a1_narrow_360x640_modals_zero_overflow",
        2,
        "area_1_viewport_mobile",
        "Narrow 360x640 mobile viewport maintains zero horizontal overflow across all modals",
        t2_a1_narrow_360x640_modals_zero_overflow,
    ),
    # Area 2 (6)
    TestCase(
        "t2_a2_boss_arena_left_boundary_clamping",
        2,
        "area_2_gameplay_combat",
        "Player is clamped to boss arena left boundary (x >= 1080) during active boss fight",
        t2_a2_boss_arena_left_boundary_clamping,
    ),
    TestCase(
        "t2_a2_boss_stasis_stacking_and_freeze",
        2,
        "area_2_gameplay_combat",
        "Chrono Stasis freezes Vulkan-09 and detonates stacked kinetic shatter damage on expiry",
        t2_a2_boss_stasis_stacking_and_freeze,
    ),
    TestCase(
        "t2_a2_echo_rewind_corner_wall_clamping",
        2,
        "area_2_gameplay_combat",
        "Echo Rewind near corner walls stays finite and strictly within arena bounds",
        t2_a2_echo_rewind_corner_wall_clamping,
    ),
    TestCase(
        "t2_a2_zero_chrono_ability_exhaustion_floor",
        2,
        "area_2_gameplay_combat",
        "Exhausting Chrono energy never drops below 0 or causes NaN",
        t2_a2_zero_chrono_ability_exhaustion_floor,
    ),
    TestCase(
        "t2_a2_rapid_dash_exhaustion_floor_and_recovery",
        2,
        "area_2_gameplay_combat",
        "Rapid Dash spam never drops dashCharges below 0 and recovers back to >=2 base charges",
        t2_a2_rapid_dash_exhaustion_floor_and_recovery,
    ),
    TestCase(
        "t2_a2_combo_rank_bounds_and_decay",
        2,
        "area_2_gameplay_combat",
        "Combo Rank Meter hook reports valid ranks and decays cleanly back to 0 when idle",
        t2_a2_combo_rank_bounds_and_decay,
    ),
    # Area 3 (6)
    TestCase(
        "t2_a3_codex_ending_replay_clean_exit_no_softlock",
        2,
        "area_3_ui_story_modals",
        "Closing Codex Ending Replay restores overlay cleanly without permanent victory soft-lock",
        t2_a3_codex_ending_replay_clean_exit_no_softlock,
    ),
    TestCase(
        "t2_a3_leaderboard_rapid_tab_switch_race",
        2,
        "area_3_ui_story_modals",
        "Rapid Leaderboard tab switching ignores stale delayed responses from previous tabs",
        t2_a3_leaderboard_rapid_tab_switch_race,
    ),
    TestCase(
        "t2_a3_forge_fifth_relic_rejection_and_zero_shards_guard",
        2,
        "area_3_ui_story_modals",
        "Forge disables upgrades at 0 shards and blocks equipping a 5th relic when 4/4 full",
        t2_a3_forge_fifth_relic_rejection_and_zero_shards_guard,
    ),
    TestCase(
        "t2_a3_dialogue_scrim_tap_advance_and_skip_blocked_on_choice",
        2,
        "area_3_ui_story_modals",
        "Tapping dialogue scrim advances lines and Skip Scene cannot bypass mandatory 3-choice prompt",
        t2_a3_dialogue_scrim_tap_advance_and_skip_blocked_on_choice,
    ),
    TestCase(
        "t2_a3_invalid_cloud_sync_code_ui_error_handling",
        2,
        "area_3_ui_story_modals",
        "Importing invalid cloud sync code displays clear UI error status with zero page errors",
        t2_a3_invalid_cloud_sync_code_ui_error_handling,
    ),
    TestCase(
        "t2_a3_offline_network_fallback_zero_page_errors",
        2,
        "area_3_ui_story_modals",
        "Blocking /api/* and /agents/* degrades gracefully offline with zero unhandled page errors",
        t2_a3_offline_network_fallback_zero_page_errors,
    ),
    # Area 4 (6)
    TestCase(
        "t2_a4_api_unknown_route_404",
        2,
        "area_4_rest_api",
        "Unknown /api/* GET and POST routes return HTTP 404 JSON errors",
        t2_a4_api_unknown_route_404,
    ),
    TestCase(
        "t2_a4_api_leaderboard_invalid_bounds_and_enums_400",
        2,
        "area_4_rest_api",
        "Leaderboard rejects invalid query params, bounds, enums, and bogus ending IDs with 400",
        t2_a4_api_leaderboard_invalid_bounds_and_enums_400,
    ),
    TestCase(
        "t2_a4_api_leaderboard_payload_over_16kib_413",
        2,
        "area_4_rest_api",
        "POST /api/leaderboard rejects payloads exceeding 16 KiB with HTTP 413",
        t2_a4_api_leaderboard_payload_over_16kib_413,
    ),
    TestCase(
        "t2_a4_api_save_payload_over_128kib_413_and_malformed_json_400",
        2,
        "area_4_rest_api",
        "POST /api/save rejects >128 KiB with 413 and malformed/empty JSON with 400",
        t2_a4_api_save_payload_over_128kib_413_and_malformed_json_400,
    ),
    TestCase(
        "t2_a4_api_save_invalid_sync_code_400_and_missing_404",
        2,
        "area_4_rest_api",
        "Cloud save rejects invalid sync code formats with 400 and nonexistent codes with 404",
        t2_a4_api_save_invalid_sync_code_400_and_missing_404,
    ),
    TestCase(
        "t2_a4_api_save_array_deduplication_and_settings_sanitization",
        2,
        "area_4_rest_api",
        "POST /api/save deduplicates save arrays and sanitizes out-of-range/invalid settings",
        t2_a4_api_save_array_deduplication_and_settings_sanitization,
    ),
    # Area 5 (6)
    TestCase(
        "t2_a5_chrono_nexus_invalid_shard_name_404",
        2,
        "area_5_agents_sdk",
        "Unauthorized ChronoNexusAgent shard name returns HTTP 404",
        t2_a5_chrono_nexus_invalid_shard_name_404,
    ),
    TestCase(
        "t2_a5_player_chronicle_invalid_sync_code_400",
        2,
        "area_5_agents_sdk",
        "Invalid PlayerChronicleAgent sync code format returns HTTP 400",
        t2_a5_player_chronicle_invalid_sync_code_400,
    ),
    TestCase(
        "t2_a5_chrono_nexus_spoofed_client_state_write_rejected",
        2,
        "area_5_agents_sdk",
        "Spoofed client cf_agent_state write is rejected by ChronoNexusAgent without state mutation",
        t2_a5_chrono_nexus_spoofed_client_state_write_rejected,
    ),
    TestCase(
        "t2_a5_player_chronicle_spoofed_client_state_write_rejected",
        2,
        "area_5_agents_sdk",
        "Spoofed client cf_agent_state write is rejected by PlayerChronicleAgent without state mutation",
        t2_a5_player_chronicle_spoofed_client_state_write_rejected,
    ),
    TestCase(
        "t2_a5_player_chronicle_caps_10_revisions_6_presets_invalid_restore",
        2,
        "area_5_agents_sdk",
        "PlayerChronicleAgent enforces 10-revision cap, 6-preset cap, and rejects invalid restoreRevision",
        t2_a5_player_chronicle_caps_10_revisions_6_presets_invalid_restore,
    ),
    TestCase(
        "t2_a5_agents_invalid_rpc_args_and_unknown_method_resilience",
        2,
        "area_5_agents_sdk",
        "Unknown RPC method and invalid args return structured errors without crashing WebSocket",
        t2_a5_agents_invalid_rpc_args_and_unknown_method_resilience,
    ),
]
