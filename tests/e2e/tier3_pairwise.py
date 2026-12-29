"""
Tier 3 — Cross-Feature Pairwise Combination Tests (10 Tests).

Verifies real interactions across feature-area pairs:
  1. Mobile Portrait + Boss Combat + Touch Stasis + HUD Non-Overlap
  2. REST Cloud Save Mobile Settings + PlayerChronicleAgent Rollback
  3. Heavy Charge Cleave + Boss Stasis Shatter + Combo Rank Meter
  4. REST Leaderboard/Stats + ChronoNexusAgent Live Run Ingestion
  5. 3-Choice Path Dialogue + Codex Alignment + Ending Replay Exit
  6. Forge 4-Relic Loadout (Twin Escapement) + 2->3 Dash Charges
  7. Mobile Landscape Forge + Boss Duel + 3-Choice Dialogue Usability
  8. Two Concurrent Clients on ChronoNexusAgent (Presence + Echo Sync)
  9. Timeline Time-Jump to Ch3 + Stasis + KeyP Pause
  10. Mobile Combat Score + Local/Cloud Save + Reload Restoration
"""

from __future__ import annotations

import re

from .harness import (
    DESKTOP_1280,
    MOBILE_LANDSCAPE,
    MOBILE_PORTRAIT,
    E2EContext,
    TestCase,
    find_revision_id,
    is_strict_int,
    make_valid_leaderboard_payload,
    make_valid_save_data,
    rects_overlap,
    unique_tag,
)


def t3_p1_mobile_portrait_boss_stasis_hud_no_overlap(ctx: E2EContext) -> None:
    with ctx.app_page(MOBILE_PORTRAIT) as app:
        app.start_new_chronicle(skip_intro=True)
        app.trigger_boss_and_enter_fight()

        # Verify zero overlap between joystick zone, HUD vitals, objective bar, and boss bar (D-08)
        move_rect = app.get_rect("#touch-move-zone")
        vitals_rect = app.get_rect("#hud-vitals")
        obj_rect = app.get_rect(".hud-objective-bar")
        boss_rect = app.get_rect("#hud-boss-bar")
        assert not rects_overlap(move_rect, vitals_rect, tolerance=2.0), (
            f"Portrait #touch-move-zone overlaps #hud-vitals: {move_rect} vs {vitals_rect}"
        )
        assert not rects_overlap(move_rect, obj_rect, tolerance=2.0), (
            f"Portrait #touch-move-zone overlaps .hud-objective-bar: {move_rect} vs {obj_rect}"
        )
        assert not rects_overlap(move_rect, boss_rect, tolerance=2.0), (
            f"Portrait #touch-move-zone overlaps #hud-boss-bar: {move_rect} vs {boss_rect}"
        )

        # D-05: Verify visible toasts do not obstruct the center of the portrait boss arena
        center_toasts = app.page.evaluate(
            """() => {
              const vh = window.innerHeight;
              const bad = [];
              for (const t of document.querySelectorAll('.ec-toast')) {
                const cs = window.getComputedStyle(t);
                if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) <= 0.05) continue;
                const r = t.getBoundingClientRect();
                if (r.width <= 0 || r.height <= 0) continue;
                const cy = r.top + r.height / 2;
                if (cy >= vh * 0.30 && cy <= vh * 0.70) {
                  bad.push({ text: (t.textContent || '').trim().slice(0, 50), top: r.top, bottom: r.bottom });
                }
              }
              return bad;
            }"""
        )
        assert not center_toasts, (
            f"Toast notification(s) obstruct center of portrait boss arena (D-05): {center_toasts}"
        )

        # Trigger Stasis & Slash via real touch pointer events on touch rig buttons
        for btn_id in ("#touch-btn-stasis", "#touch-btn-attack"):
            app.page.evaluate(
                """(sel) => {
                  const el = document.querySelector(sel);
                  const r = el.getBoundingClientRect();
                  const cx = r.left + r.width / 2;
                  const cy = r.top + r.height / 2;
                  el.dispatchEvent(new PointerEvent('pointerdown', {
                    bubbles: true, cancelable: true, pointerId: 77, pointerType: 'touch',
                    isPrimary: true, clientX: cx, clientY: cy,
                  }));
                  el.dispatchEvent(new PointerEvent('pointerup', {
                    bubbles: true, cancelable: true, pointerId: 77, pointerType: 'touch',
                    isPrimary: true, clientX: cx, clientY: cy,
                  }));
                }""",
                btn_id,
            )
            app.page.wait_for_timeout(120)

        st = app.wait_for_state("(s) => s.activeStasisFields >= 1", timeout_ms=2000)
        assert st["activeStasisFields"] >= 1
        assert st["boss"] is not None
        app.assert_no_horizontal_overflow("portrait boss + touch stasis")
        app.assert_no_runtime_errors()


def t3_p2_cloud_save_mobile_settings_player_chronicle_rollback(ctx: E2EContext) -> None:
    # Step 1: Create a cloud save via REST with explicit mobile settings
    v1_save = make_valid_save_data(
        player_name="PairSync",
        ember_shards=350,
        current_chapter=1,
        touch_controls_mode="on",
        haptics_enabled=False,
    )
    post = ctx.http.post_json("/api/save", {"save": v1_save})
    assert post.status == 201
    code = post.json()["code"]
    assert post.json()["save"]["settings"].get("touchControlsMode") == "on", (
        f"POST /api/save stripped touchControlsMode='on': {post.json()['save']['settings']}"
    )
    assert post.json()["save"]["settings"].get("hapticsEnabled") is False, (
        f"POST /api/save stripped hapticsEnabled=False: {post.json()['save']['settings']}"
    )

    # Step 2: Sync 2 revisions via PlayerChronicleAgent, then roll back to revision 1
    v2_save = make_valid_save_data(
        player_name="PairSync",
        ember_shards=999,
        current_chapter=4,
        touch_controls_mode="off",
        haptics_enabled=True,
    )
    ws_url = ctx.http.ws_url(f"/agents/player-chronicle-agent/{code}")
    with ctx.app_page(DESKTOP_1280) as app:
        res1 = app.agents_ws_session(
            ws_url,
            wait_initial_state=True,
            rpcs=[
                {"id": "s1", "method": "syncSaveSlot", "args": [v1_save, "Mobile Preset V1"]},
                {"id": "s2", "method": "syncSaveSlot", "args": [v2_save, "Desktop Push V2"]},
                {"id": "revs", "method": "listRevisions", "args": []},
            ],
            timeout_ms=5500,
        )
        assert res1["opened"], f"PlayerChronicleAgent WS connect failed: {res1}"
        revs = res1["rpcResults"].get("revs", {}).get("result")
        assert isinstance(revs, list) and len(revs) >= 2, f"Expected >=2 revisions, got {revs}"
        rev1_id = find_revision_id(revs, note="Mobile Preset V1", ember_shards=350)

        res2 = app.agents_ws_session(
            ws_url,
            wait_initial_state=True,
            rpcs=[{"id": "rb", "method": "restoreRevision", "args": [rev1_id]}],
            timeout_ms=5000,
        )
        assert res2["rpcResults"]["rb"].get("success") is True, f"Rollback failed: {res2['rpcResults']}"

    # Step 3: Verify REST /api/save/:code mirrors the rolled-back mobile settings & shards!
    rest = ctx.http.get(f"/api/save/{code}")
    assert rest.status == 200
    restored = rest.json()["save"]
    assert restored["emberShards"] == 350, f"Expected restored 350 shards, got {restored['emberShards']}"
    assert restored["settings"].get("touchControlsMode") == "on"
    assert restored["settings"].get("hapticsEnabled") is False


def t3_p3_heavy_charge_cleave_stasis_shatter_combo_rank(ctx: E2EContext) -> None:
    with ctx.app_page(DESKTOP_1280) as app:
        app.start_new_chronicle(skip_intro=True)
        app.trigger_boss_and_enter_fight()

        # Walk up to Vulkan-09
        app.page.keyboard.down("KeyD")
        app.page.wait_for_timeout(680)
        app.page.keyboard.up("KeyD")
        app.page.mouse.move(980, 360)

        # Freeze Vulkan-09 in Stasis, then hold KeyJ >= 550ms and release Heavy Charge Cleave
        app.page.keyboard.press("KeyQ")
        app.wait_for_state("(s) => s.activeStasisFields >= 1", timeout_ms=2000)

        app.page.keyboard.down("KeyJ")
        app.page.wait_for_timeout(560)
        hp_before = app.state()["boss"]["hp"]
        app.page.keyboard.up("KeyJ")
        app.page.wait_for_timeout(240)

        st_after = app.state()
        hp_after = st_after["boss"]["hp"] if st_after["boss"] else 0
        delta = hp_before - hp_after
        assert delta >= 35, (
            f"Expected Heavy Charge Cleave + Stasis shatter to deal >=35 damage on release, got {delta}"
        )

        # Verify Combo Rank via optional getComboRank() hook OR visible HUD combo rank badge
        rank = app.get_combo_rank()
        assert rank in ("D", "C", "B", "A", "S", "SSS"), f"Expected valid Combo Rank, got {rank!r}"
        app.assert_no_runtime_errors()


def t3_p4_agents_live_run_rest_leaderboard_stats_consistency(ctx: E2EContext) -> None:
    runner = unique_tag("CrossRun")
    payload = make_valid_leaderboard_payload(
        player_name=runner,
        mode="campaign",
        score=54321,
        time_ms=84_000,
        grade="S",
        ending="ending_weaver",
        chrono_path="weaver",
    )
    post = ctx.http.post_json("/api/leaderboard", payload)
    assert post.status == 201
    entry = post.json()["entry"]
    assert is_strict_int(entry.get("rank")) and entry["rank"] >= 1, (
        f"Expected real strict int rank on REST submission, got {entry}"
    )

    stats = ctx.http.get("/api/stats").json()
    assert stats["totalRuns"] >= 1 and stats["topScore"] >= 54321

    # Verify ChronoNexusAgent ingested the external REST leaderboard run
    ws_url = ctx.http.ws_url("/agents/chrono-nexus-agent/aethel-vane")
    with ctx.app_page(DESKTOP_1280) as app:
        res = app.agents_ws_session(ws_url, wait_initial_state=True, timeout_ms=5000)
        assert res["opened"] and isinstance(res["initialState"], dict), (
            f"ChronoNexusAgent unavailable: {res}"
        )
        ns = res["initialState"]
        assert ns.get("totalLiveRuns", 0) >= 1, f"ChronoNexusAgent did not ingest REST run: {ns}"
        assert ns.get("topScore", 0) >= 54321, f"ChronoNexusAgent topScore behind REST leaderboard: {ns}"


def t3_p5_dialogue_path_choice_codex_ending_replay(ctx: E2EContext) -> None:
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
        app.empower_player_via_forge(shards=4000, cores=8)
        app.trigger_boss_and_enter_fight()
        app.defeat_active_boss_via_combat(max_seconds=18.0)

        app.wait_for_state("(s) => s.activeOverlay === 'dialogue'", timeout_ms=5000)
        choices = app.advance_dialogue_to_choices(max_steps=16)
        assert len(choices) == 3

        # Choose [BREAKER] (2nd choice, index 1)
        app.choose_dialogue_option(1)
        app.skip_dialogue_if_open(max_scenes=4)

        st_post = app.wait_for_state(
            "(s) => s.activeOverlay === 'none' && s.chronoPath === 'breaker'",
            timeout_ms=5000,
        )
        assert st_post["chronoPath"] == "breaker"

        # Open Codex -> Endings tab -> verify Breaker alignment & replay ending_preserver cleanly
        app.page.keyboard.press("KeyC")
        app.wait_for_state("(s) => s.activeOverlay === 'codex'", timeout_ms=3000)
        app.page.click("#tab-codex-endings")
        app.page.wait_for_timeout(100)
        codex_text = (app.page.text_content("#codex-modal") or "").lower()
        assert "dominant: breaker" in codex_text, f"Expected Dominant: breaker in Codex, got {codex_text[:300]}"

        app.page.click("#btn-replay-ending_preserver")
        app.page.wait_for_timeout(120)
        for _ in range(8):
            if not app.is_visible("#victory-modal"):
                break
            app.page.click("#btn-epilogue-next")
            app.page.wait_for_timeout(90)

        assert app.state()["activeOverlay"] != "victory", (
            "Soft-lock after replaying ending from Codex!"
        )
        app.assert_no_runtime_errors()


def t3_p6_forge_four_relics_and_dash_charges_synergy(ctx: E2EContext) -> None:
    with ctx.app_page(DESKTOP_1280) as app:
        st0 = app.start_new_chronicle(skip_intro=True)
        assert st0["player"]["dashCharges"] == 2, (
            f"Expected 2 base dash charges before relics, got {st0['player']['dashCharges']}"
        )

        app.page.evaluate("() => window.__EMBERCLOCK__.grantResources(3000, 4)")
        app.page.keyboard.press("Tab")
        app.wait_for_state("(s) => s.activeOverlay === 'forge'", timeout_ms=3000)
        app.page.click("#tab-forge-relics")
        app.page.wait_for_timeout(100)

        # Equip Twin Escapement (+1 dash charge) + 3 other relics (4/4)
        for rid in ("twin_escapement", "cinder_edge", "hourglass_heart", "mainspring_coil"):
            app.buy_and_equip_relic(rid)

        app.page.click("#btn-forge-close")
        app.wait_for_state("(s) => s.activeOverlay === 'none'", timeout_ms=2500)

        # Wait briefly for extra dash charge to fill/sync -> should reach 3!
        st_full = app.wait_for_state("(s) => s.player.dashCharges >= 3", timeout_ms=3500)
        assert st_full["player"]["dashCharges"] == 3, (
            f"Expected 3 dash charges with Twin Escapement (2 base + 1 bonus), got {st_full['player']['dashCharges']}"
        )
        assert len(st_full["player"]["equippedRelics"]) == 4

        # Spend 3 consecutive dashes
        for expected_remaining in (2, 1, 0):
            app.page.keyboard.press("Space")
            app.page.wait_for_timeout(170)
            assert app.state()["player"]["dashCharges"] == expected_remaining
        app.assert_no_runtime_errors()


def t3_p7_mobile_landscape_dialogue_and_forge_modal_usability(ctx: E2EContext) -> None:
    with ctx.app_page(MOBILE_LANDSCAPE) as app:
        app.start_new_chronicle(skip_intro=True)
        app.assert_no_horizontal_overflow("landscape gameplay")

        # Open Forge in 844x390 landscape, verify zero overflow, empower player
        app.page.evaluate("() => window.__EMBERCLOCK__.grantResources(4000, 8)")
        app.page.evaluate("() => window.__EMBERCLOCK__.openModal('forge')")
        app.page.wait_for_timeout(140)
        app.assert_no_horizontal_overflow("landscape forge modal")
        app.page.click("#btn-forge-close")
        app.page.wait_for_timeout(100)

        app.empower_player_via_forge(shards=4000, cores=8)
        app.trigger_boss_and_enter_fight()
        app.defeat_active_boss_via_combat(max_seconds=18.0)

        app.wait_for_state("(s) => s.activeOverlay === 'dialogue'", timeout_ms=5000)
        choices = app.advance_dialogue_to_choices(max_steps=16)
        assert len(choices) == 3
        app.assert_dialogue_layout_and_no_toast_obstruction(
            844,
            390,
            "T3 P7 landscape 3-choice dialogue",
            check_mobile_keycaps=True,
        )
        app.choose_dialogue_option(0)
        app.skip_dialogue_if_open(max_scenes=4)
        assert app.state()["chronoPath"] == "preserver"
        app.assert_no_runtime_errors()


def t3_p8_two_clients_chrono_nexus_live_presence_and_echo_sync(ctx: E2EContext) -> None:
    ws_url = ctx.http.ws_url("/agents/chrono-nexus-agent/aethel-vane")
    p1 = unique_tag("DualA")
    p2 = unique_tag("DualB")
    echo_msg = f"Pairwise echo sync {p1}"

    with ctx.app_page(DESKTOP_1280) as app:
        res = app.agents_two_socket_sync(
            ws_url,
            client1_rpcs=[
                {
                    "id": "p1_pres",
                    "method": "announcePresence",
                    "args": [{"playerName": p1, "chapter": 2, "chronoPath": "preserver", "platform": "mobile"}],
                },
                {
                    "id": "p1_echo",
                    "method": "leaveChronoEcho",
                    "args": [
                        {
                            "playerName": p1,
                            "chapter": 2,
                            "x": 620,
                            "y": 480,
                            "message": echo_msg,
                            "chronoPath": "preserver",
                            "kind": "tip",
                        }
                    ],
                },
            ],
            client2_rpcs=[
                {
                    "id": "p2_pres",
                    "method": "announcePresence",
                    "args": [{"playerName": p2, "chapter": 2, "chronoPath": "weaver", "platform": "desktop"}],
                },
            ],
            timeout_ms=6000,
        )
        assert res["c1Opened"] and res["c2Opened"], f"Dual WS sockets failed to open: {res}"
        assert res["c1Rpcs"].get("p1_echo", {}).get("success") is True, f"Client 1 echo failed: {res['c1Rpcs']}"

        max_online = max(
            [s.get("onlineCount", 0) for s in (res["c1States"] + res["c2States"]) if isinstance(s, dict)],
            default=0,
        )
        assert max_online >= 2, f"Expected onlineCount >= 2 with 2 simultaneous WS clients, got {max_online}"

        # Confirm client 2 can read client 1's echo via RPC
        verify = app.agents_ws_session(
            ws_url,
            wait_initial_state=True,
            rpcs=[{"id": "get_e", "method": "getChapterEchoes", "args": [2, 25]}],
            timeout_ms=4500,
        )
        echoes = verify["rpcResults"].get("get_e", {}).get("result")
        assert isinstance(echoes, list) and any(
            echo_msg in str(e.get("message", "")) for e in echoes if isinstance(e, dict)
        ), f"Client 2 did not observe Client 1's Chrono-Echo: {echoes}"


def t3_p9_timeline_timejump_ch3_pendulum_stasis_and_pause_p(ctx: E2EContext) -> None:
    seed = {
        "emberclock_v1_autosave": make_valid_save_data(
            current_chapter=1,
            unlocked_chapters=[1, 2, 3],
            completed_chapters=[1, 2],
        )
    }
    with ctx.app_page(DESKTOP_1280, pre_init_storage=seed) as app:
        app.page.click("#btn-continue")
        app.skip_dialogue_if_open(max_scenes=3)
        app.wait_for_state("(s) => s.mode === 'playing' && s.activeOverlay === 'none'", timeout_ms=4000)

        # Open Timeline, Time-Jump to Chapter 3 (Obsidian Spire with Pendulum hazards)
        app.page.keyboard.press("KeyT")
        app.wait_for_state("(s) => s.activeOverlay === 'timeline'", timeout_ms=3000)
        jumped = app.page.evaluate(
            """() => {
              const nodes = Array.from(document.querySelectorAll('#timeline-modal button.timeline-node'));
              for (const n of nodes) {
                if ((n.textContent || '').includes('CH. 3')) {
                  n.click();
                  const btn = document.getElementById('btn-timeline-jump');
                  if (btn && !btn.disabled) {
                    btn.click();
                    return true;
                  }
                }
              }
              return false;
            }"""
        )
        assert jumped, "Failed to Time-Jump to Chapter 3 from Timeline modal"
        app.skip_dialogue_if_open(max_scenes=3)
        st_ch3 = app.wait_for_state(
            "(s) => s.chapterId === 3 && s.activeOverlay === 'none'",
            timeout_ms=5000,
        )
        assert st_ch3["chapterId"] == 3

        # Walk east toward Ch3 pendulum area & cast Chrono Stasis
        app.page.keyboard.down("KeyD")
        app.page.wait_for_timeout(450)
        app.page.keyboard.up("KeyD")
        app.page.keyboard.press("KeyQ")
        st_ch3_stasis = app.wait_for_state("(s) => s.activeStasisFields >= 1", timeout_ms=2000)
        assert st_ch3_stasis["activeStasisFields"] >= 1
        assert st_ch3_stasis["player"]["alive"] is True, "Player should survive Ch3 pendulum stasis window"
        assert app.canvas_has_rendered_pixels()["ok"], "Canvas must keep rendering cleanly in Ch3"

        # Pause with KeyP shortcut
        app.page.keyboard.press("KeyP")
        app.page.wait_for_timeout(180)
        assert app.state()["activeOverlay"] == "pause" and app.is_visible("#pause-modal"), (
            "Expected KeyP to open Pause modal in Chapter 3"
        )
        app.assert_no_runtime_errors()


def t3_p10_save_load_reload_preserves_score_relics_and_settings(ctx: E2EContext) -> None:
    with ctx.app_page(MOBILE_PORTRAIT) as app:
        app.start_new_chronicle(skip_intro=True)
        app.empower_player_via_forge(shards=4000, cores=8)
        app.trigger_boss_and_enter_fight()
        app.defeat_active_boss_via_combat(max_seconds=18.0)

        app.wait_for_state("(s) => s.activeOverlay === 'dialogue'", timeout_ms=5000)
        app.advance_dialogue_to_choices(max_steps=16)
        app.choose_dialogue_option(0)
        app.skip_dialogue_if_open(max_scenes=4)

        st_earned = app.wait_for_state(
            "(s) => s.activeOverlay === 'none' && s.player.score > 0",
            timeout_ms=5000,
        )
        earned_score = st_earned["player"]["score"]
        equipped_before = list(st_earned["player"]["equippedRelics"])
        assert earned_score > 0 and len(equipped_before) >= 2

        # Save to Slot 1 and upload to Cloudflare Cloud
        app.page.click("#btn-hud-pause")
        app.wait_for_state("(s) => s.activeOverlay === 'pause'", timeout_ms=2500)
        app.page.click("#btn-pause-save")
        app.wait_for_state("(s) => s.activeOverlay === 'saves'", timeout_ms=2500)
        app.page.click("#btn-save-slot_1")
        app.page.wait_for_timeout(150)
        app.page.click("#btn-cloud-upload-slot_1")
        app.page.wait_for_timeout(600)

        status_msg = (app.page.text_content("#saves-status-msg") or "").strip()
        m = re.search(r"\b([A-HJ-NP-Z2-9]{8})\b", status_msg)
        assert m is not None, f"Cloud upload did not display 8-char sync code: {status_msg!r}"
        sync_code = m.group(1)

        # Verify cloud save API kept score, relics, and mobile settings
        cloud = ctx.http.get(f"/api/save/{sync_code}")
        assert cloud.status == 200
        c_save = cloud.json()["save"]
        assert c_save["bestScore"] >= earned_score
        assert "touchControlsMode" in c_save["settings"] and "hapticsEnabled" in c_save["settings"], (
            f"Cloud save stripped mobile settings: {c_save['settings']}"
        )

        # Reload browser and load Slot 1 -> verify score & relics restored!
        app.page.reload(wait_until="domcontentloaded")
        app.page.wait_for_function("() => Boolean(window.__EMBERCLOCK__ && document.getElementById('title-screen'))")
        app.page.click("#btn-load-cloud")
        app.wait_for_state("(s) => s.activeOverlay === 'saves'", timeout_ms=3000)
        app.page.click("#btn-load-slot_1")
        app.skip_dialogue_if_open(max_scenes=4)
        st_reloaded = app.wait_for_state(
            "(s) => s.mode === 'playing' && s.activeOverlay === 'none'",
            timeout_ms=5000,
        )
        assert st_reloaded["player"]["score"] >= earned_score, (
            f"Expected reloaded score >= {earned_score}, got {st_reloaded['player']['score']}"
        )
        assert set(st_reloaded["player"]["equippedRelics"]) == set(equipped_before)
        app.assert_no_runtime_errors()


# =============================================================================
# TIER 3 EXPORTED TEST REGISTRY (10 TESTS)
# =============================================================================

TIER3_TESTS: list[TestCase] = [
    TestCase(
        "t3_p1_mobile_portrait_boss_stasis_hud_no_overlap",
        3,
        "area_1_viewport_mobile",
        "Mobile portrait boss fight: touch stasis & attack work with zero HUD/joystick overlap",
        t3_p1_mobile_portrait_boss_stasis_hud_no_overlap,
    ),
    TestCase(
        "t3_p2_cloud_save_mobile_settings_player_chronicle_rollback",
        3,
        "area_5_agents_sdk",
        "Cloud save mobile settings survive PlayerChronicleAgent revision rollback & REST mirroring",
        t3_p2_cloud_save_mobile_settings_player_chronicle_rollback,
    ),
    TestCase(
        "t3_p3_heavy_charge_cleave_stasis_shatter_combo_rank",
        3,
        "area_2_gameplay_combat",
        "Heavy Charge Cleave detonates frozen boss Stasis with burst damage & Combo Rank tracking",
        t3_p3_heavy_charge_cleave_stasis_shatter_combo_rank,
    ),
    TestCase(
        "t3_p4_agents_live_run_rest_leaderboard_stats_consistency",
        3,
        "area_4_rest_api",
        "REST leaderboard submission updates rank, /api/stats, and ChronoNexusAgent synced live state",
        t3_p4_agents_live_run_rest_leaderboard_stats_consistency,
    ),
    TestCase(
        "t3_p5_dialogue_path_choice_codex_ending_replay",
        3,
        "area_3_ui_story_modals",
        "Ch1 boss 3-choice path shift updates Codex alignment and replays ending without soft-lock",
        t3_p5_dialogue_path_choice_codex_ending_replay,
    ),
    TestCase(
        "t3_p6_forge_four_relics_and_dash_charges_synergy",
        3,
        "area_2_gameplay_combat",
        "Equipping 4 relics including Twin Escapement boosts 2 base dash charges to 3 spendable charges",
        t3_p6_forge_four_relics_and_dash_charges_synergy,
    ),
    TestCase(
        "t3_p7_mobile_landscape_dialogue_and_forge_modal_usability",
        3,
        "area_1_viewport_mobile",
        "Mobile landscape 844x390 Forge modal, boss duel, and 3-choice dialogue work with zero clipping",
        t3_p7_mobile_landscape_dialogue_and_forge_modal_usability,
    ),
    TestCase(
        "t3_p8_two_clients_chrono_nexus_live_presence_and_echo_sync",
        3,
        "area_5_agents_sdk",
        "Two simultaneous WebSocket clients sync live presence (onlineCount >= 2) and Chrono-Echoes",
        t3_p8_two_clients_chrono_nexus_live_presence_and_echo_sync,
    ),
    TestCase(
        "t3_p9_timeline_timejump_ch3_pendulum_stasis_and_pause_p",
        3,
        "area_3_ui_story_modals",
        "Timeline Time-Jump to Chapter 3, Chrono Stasis cast, and KeyP Pause shortcut",
        t3_p9_timeline_timejump_ch3_pendulum_stasis_and_pause_p,
    ),
    TestCase(
        "t3_p10_save_load_reload_preserves_score_relics_and_settings",
        3,
        "area_3_ui_story_modals",
        "Mobile Ch1 boss clear -> local & cloud save -> reload restores score, relics, and settings",
        t3_p10_save_load_reload_preserves_score_relics_and_settings,
    ),
]
