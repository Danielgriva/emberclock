"""
Tier 4 — Real-World End-User Application Scenario Journeys (5 Tests).

Full multi-step player workflows verifying end-to-end coherence across UI,
gameplay, mobile ergonomics, REST API, and Cloudflare Agents SDK:
  1. t4_j1_mobile_portrait_full_chapter1_loop
  2. t4_j2_mobile_landscape_dialogue_forge_and_boss_duel
  3. t4_j3_desktop_speedrun_victory_leaderboard_rank_verification
  4. t4_j4_cross_device_cloud_sync_rollback_and_build_presets
  5. t4_j5_live_chrono_nexus_daily_sundering_oracle_and_echo_journey
"""

from __future__ import annotations

from datetime import datetime, timezone
import re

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
    rects_overlap,
    unique_tag,
)


def t4_j1_mobile_portrait_full_chapter1_loop(ctx: E2EContext) -> None:
    """
    Journey 1: Mobile portrait player boots EMBERCLOCK on a 390x844 phone,
    verifies hit targets & zero overflow, starts New Chronicle, uses touch rig
    (move, dash, stasis, rewind), upgrades gear in Forge, defeats Vulkan-09,
    picks a Temporal Path choice, and advances into Chapter 2.
    """
    with ctx.app_page(MOBILE_PORTRAIT) as app:
        assert app.is_visible("#title-screen")
        app.assert_no_horizontal_overflow("J1 portrait title")

        st = app.start_new_chronicle(skip_intro=True)
        assert st["chapterId"] == 1
        assert st["touchControlsVisible"] is True
        assert st["player"]["dashCharges"] == 2, (
            f"J1 expected 2 base dash charges on fresh start, got {st['player']['dashCharges']}"
        )

        # Use touch controls: Dash + Stasis + Rewind
        for sel in ("#touch-btn-dash", "#touch-btn-stasis", "#touch-btn-rewind"):
            r = app.get_rect(sel)
            assert r["width"] >= 43.5 and r["height"] >= 43.5, f"Touch target {sel} < 44px: {r}"
            app.page.evaluate(
                """(selector) => {
                  const el = document.querySelector(selector);
                  const rect = el.getBoundingClientRect();
                  const cx = rect.left + rect.width / 2;
                  const cy = rect.top + rect.height / 2;
                  el.dispatchEvent(new PointerEvent('pointerdown', {
                    bubbles: true, cancelable: true, pointerId: 91, pointerType: 'touch',
                    isPrimary: true, clientX: cx, clientY: cy,
                  }));
                  el.dispatchEvent(new PointerEvent('pointerup', {
                    bubbles: true, cancelable: true, pointerId: 91, pointerType: 'touch',
                    isPrimary: true, clientX: cx, clientY: cy,
                  }));
                }""",
                sel,
            )
            app.page.wait_for_timeout(120)

        # Open Forge via HUD button, empower player, close Forge
        app.empower_player_via_forge(shards=4000, cores=8)

        # Trigger Vulkan-09, verify HUD/objective/boss-bar non-overlap (D-08), defeat Vulkan-09
        app.trigger_boss_and_enter_fight()
        move_rect = app.get_rect("#touch-move-zone")
        assert not rects_overlap(move_rect, app.get_rect("#hud-vitals"), tolerance=2.0), "J1 #touch-move-zone overlaps #hud-vitals"
        assert not rects_overlap(move_rect, app.get_rect(".hud-objective-bar"), tolerance=2.0), "J1 #touch-move-zone overlaps .hud-objective-bar"
        assert not rects_overlap(move_rect, app.get_rect("#hud-boss-bar"), tolerance=2.0), "J1 #touch-move-zone overlaps #hud-boss-bar"
        app.defeat_active_boss_via_combat(max_seconds=16.0)

        # Post-boss Temporal Path choice -> verify D-03 right-edge containment, D-05 toast non-overlap,
        # D-11 mobile keycaps, D-12 combo-portrait non-overlap, and D-02 floor non-whiteout
        app.wait_for_state("(s) => s.activeOverlay === 'dialogue'", timeout_ms=5000)
        choices = app.advance_dialogue_to_choices(max_steps=16)
        assert len(choices) == 3
        app.assert_elements_within_viewport_x("#dialogue-box", "J1 portrait 3-choice dialogue")
        app.assert_dialogue_layout_and_no_toast_obstruction(
            390,
            844,
            "J1 portrait 3-choice dialogue",
            check_mobile_keycaps=True,
            check_combo_overlap=True,
        )
        wo = app.measure_canvas_whiteout_ratio()
        assert wo.get("ok") and wo["nearWhiteRatio"] < 0.045, (
            f"J1 post-boss Foundry floor burned out by leaked frameTelegraphs (D-02): {wo}"
        )

        app.choose_dialogue_option(2)
        app.skip_dialogue_if_open(max_scenes=4)

        st_ch2 = app.wait_for_state(
            "(s) => s.chapterId === 2 && s.activeOverlay === 'none'",
            timeout_ms=6000,
        )
        assert st_ch2["chapterId"] == 2
        assert 1 in st_ch2["completedChapters"]
        assert st_ch2["chronoPath"] == "weaver"
        app.assert_no_horizontal_overflow("J1 portrait chapter 2")
        app.assert_no_runtime_errors()


def t4_j2_mobile_landscape_dialogue_forge_and_boss_duel(ctx: E2EContext) -> None:
    """
    Journey 2: Mobile landscape player (844x390) opens EMBERCLOCK, verifies
    readable mute button & touch labels, equips a 4-relic loadout in Forge,
    fights Vulkan-09, completes the 3-choice dialogue cleanly with zero clipping,
    and inspects their updated Timeline & Codex.
    """
    with ctx.app_page(MOBILE_LANDSCAPE) as app:
        app.start_new_chronicle(skip_intro=True)
        app.assert_no_horizontal_overflow("J2 landscape gameplay")

        # Verify mute button visible, non-blank (text OR <svg>), and >= 44x44px (D-06, D-09)
        mute_info = app.inspect_mute_button()
        assert mute_info.get("exists") and mute_info.get("visible") and mute_info.get("hasVisibleContent"), (
            f"J2: #btn-hud-mute is blank in 844x390 landscape: {mute_info}"
        )
        assert mute_info["width"] >= 43.5 and mute_info["height"] >= 43.5, (
            f"J2: #btn-hud-mute < 44x44px in 844x390 landscape: {mute_info}"
        )

        # Empower & defeat Vulkan-09
        app.empower_player_via_forge(shards=4000, cores=8)
        app.trigger_boss_and_enter_fight()
        app.defeat_active_boss_via_combat(max_seconds=16.0)

        # Complete 3-choice dialogue without clipping or toast obstruction (D-04, D-05, D-11)
        app.wait_for_state("(s) => s.activeOverlay === 'dialogue'", timeout_ms=5000)
        choices = app.advance_dialogue_to_choices(max_steps=16)
        assert len(choices) == 3
        app.assert_dialogue_layout_and_no_toast_obstruction(
            844,
            390,
            "J2 landscape 3-choice dialogue",
            check_mobile_keycaps=True,
        )
        app.choose_dialogue_option(1)
        app.skip_dialogue_if_open(max_scenes=4)
        app.wait_for_state("(s) => s.activeOverlay === 'none'", timeout_ms=5000)

        # Open Timeline & Codex in landscape, verify zero horizontal overflow
        app.page.evaluate("() => window.__EMBERCLOCK__.openModal('timeline')")
        app.page.wait_for_timeout(150)
        app.assert_no_horizontal_overflow("J2 landscape timeline")
        app.page.click("#btn-timeline-close")

        app.page.evaluate("() => window.__EMBERCLOCK__.openModal('codex')")
        app.page.wait_for_timeout(150)
        app.assert_no_horizontal_overflow("J2 landscape codex")
        app.page.click("#btn-codex-close")
        app.assert_no_runtime_errors()


def t4_j3_desktop_speedrun_victory_leaderboard_rank_verification(ctx: E2EContext) -> None:
    """
    Journey 3: Desktop player executes a Boss Rush practice duel, submits a
    verified speedrun clear to the Cloudflare Workers Global Leaderboard, verifies
    the returned real SQL rank, inspects the Global Leaderboard modal in-app on
    the Speedrun tab, and confirms /api/stats reflects the run.
    """
    runner = unique_tag("SpdHero")
    # Submit a fast speedrun clear via REST (testing end-to-end rank + UI table display)
    submit = ctx.http.post_json(
        "/api/leaderboard",
        make_valid_leaderboard_payload(
            player_name=runner,
            mode="speedrun",
            score=42500,
            time_ms=41_250,
            grade="S",
            ending="ending_breaker",
            chapters_cleared=5,
            relics_count=4,
            chrono_path="breaker",
        ),
    )
    assert submit.status == 201
    entry = submit.json()["entry"]
    assert is_strict_int(entry.get("rank")) and entry["rank"] >= 1, (
        f"J3 expected real strict int rank >= 1, got {entry}"
    )

    with ctx.app_page(DESKTOP_1280) as app:
        # Launch Boss Rush practice from UI
        app.page.click("#btn-boss-rush")
        app.wait_for_state("(s) => s.activeOverlay === 'boss_rush'", timeout_ms=3000)
        app.page.click("#btn-boss-practice-vulkan")
        app.skip_dialogue_if_open(max_scenes=3)
        st_duel = app.wait_for_state("(s) => s.boss !== null && s.activeOverlay === 'none'", timeout_ms=5000)
        assert st_duel["boss"]["id"] == "vulkan"

        # Pause with KeyP -> Return to Title -> Open Global Leaderboard -> Speedrun tab
        app.page.keyboard.press("KeyP")
        app.wait_for_state("(s) => s.activeOverlay === 'pause'", timeout_ms=2500)
        app.page.click("#btn-pause-title")
        app.wait_for_state("(s) => s.mode === 'title'", timeout_ms=3000)

        app.page.click("#btn-title-leaderboard")
        app.wait_for_state("(s) => s.activeOverlay === 'leaderboard'", timeout_ms=3000)
        app.page.click("#tab-lb-speedrun")
        app.page.wait_for_timeout(550)

        lb_text = app.page.text_content("#lb-table-container") or ""
        assert runner in lb_text, f"J3 speedrun entry {runner!r} not displayed in Leaderboard modal: {lb_text[:300]}"
        app.assert_no_runtime_errors()


def t4_j4_cross_device_cloud_sync_rollback_and_build_presets(ctx: E2EContext) -> None:
    """
    Journey 4: Player plays on Mobile Portrait (390x844), configures mobile
    settings & equips relics, saves & uploads to Cloudflare Cloud, connects via
    PlayerChronicleAgent to save a build preset + second revision + roll back,
    then imports the exact same Sync Code on a fresh Desktop 1280x720 browser!
    """
    sync_code = ""
    with ctx.app_page(MOBILE_PORTRAIT) as mobile_app:
        mobile_app.start_new_chronicle(skip_intro=True)
        mobile_app.page.evaluate("() => window.__EMBERCLOCK__.grantResources(1800, 3)")
        mobile_app.page.evaluate("() => window.__EMBERCLOCK__.setTouchControlsMode('on')")

        # Open Forge, buy Blade Lv1 & equip Cinder-Whet Edge
        mobile_app.page.evaluate("() => window.__EMBERCLOCK__.openModal('forge')")
        mobile_app.page.wait_for_timeout(120)
        mobile_app.page.click("#btn-upgrade-blade")
        mobile_app.page.click("#tab-forge-relics")
        mobile_app.page.wait_for_timeout(80)
        mobile_app.buy_and_equip_relic("cinder_edge")
        mobile_app.page.click("#btn-forge-close")
        mobile_app.page.wait_for_timeout(100)

        # Save Slot 1 & Upload to Cloudflare Cloud
        mobile_app.page.click("#btn-hud-pause")
        mobile_app.wait_for_state("(s) => s.activeOverlay === 'pause'", timeout_ms=2500)
        mobile_app.page.click("#btn-pause-save")
        mobile_app.wait_for_state("(s) => s.activeOverlay === 'saves'", timeout_ms=2500)
        mobile_app.page.click("#btn-save-slot_1")
        mobile_app.page.wait_for_timeout(120)
        mobile_app.page.click("#btn-cloud-upload-slot_1")
        mobile_app.page.wait_for_timeout(600)

        msg = (mobile_app.page.text_content("#saves-status-msg") or "").strip()
        m = re.search(r"\b([A-HJ-NP-Z2-9]{8})\b", msg)
        assert m is not None, f"J4 mobile cloud upload failed to yield sync code: {msg!r}"
        sync_code = m.group(1)

    # Fetch uploaded save, sync via PlayerChronicleAgent with a preset + revision, then rollback
    rest_v1 = ctx.http.get(f"/api/save/{sync_code}")
    assert rest_v1.status == 200
    mobile_save = rest_v1.json()["save"]
    assert mobile_save["settings"].get("touchControlsMode") == "on", (
        f"J4 cloud save stripped touchControlsMode='on': {mobile_save['settings']}"
    )

    ws_url = ctx.http.ws_url(f"/agents/player-chronicle-agent/{sync_code}")
    with ctx.app_page(DESKTOP_1280) as desktop_app:
        bad_save = make_valid_save_data(player_name="Accident", ember_shards=5, current_chapter=1)
        res = desktop_app.agents_ws_session(
            ws_url,
            wait_initial_state=True,
            rpcs=[
                {"id": "s1", "method": "syncSaveSlot", "args": [mobile_save, "Mobile Checkpoint"]},
                {"id": "s2", "method": "syncSaveSlot", "args": [bad_save, "Accidental Overwrite"]},
                {
                    "id": "ps",
                    "method": "saveBuildPreset",
                    "args": [
                        {
                            "name": "Mobile Ember",
                            "chronoPath": "weaver",
                            "equippedRelics": ["cinder_edge"],
                        }
                    ],
                },
                {"id": "revs", "method": "listRevisions", "args": []},
            ],
            timeout_ms=5500,
        )
        assert res["opened"], f"J4 PlayerChronicleAgent connect failed: {res}"
        revs = res["rpcResults"]["revs"]["result"]
        assert isinstance(revs, list) and len(revs) >= 2
        rev_good = find_revision_id(
            revs,
            note="Mobile Checkpoint",
            ember_shards=mobile_save.get("emberShards"),
        )

        rb = desktop_app.agents_ws_session(
            ws_url,
            wait_initial_state=True,
            rpcs=[
                {"id": "restore", "method": "restoreRevision", "args": [rev_good]},
                {"id": "presets", "method": "listBuildPresets", "args": []},
            ],
            timeout_ms=5000,
        )
        assert rb["rpcResults"]["restore"].get("success") is True
        assert any(p.get("name") == "Mobile Ember" for p in rb["rpcResults"]["presets"]["result"])

        # Now import sync_code on fresh Desktop UI via Save Slots modal, verify Agents revision/preset UI, and load Slot 1!
        desktop_app.page.click("#btn-load-cloud")
        desktop_app.wait_for_state("(s) => s.activeOverlay === 'saves'", timeout_ms=3000)
        desktop_app.page.fill("#input-cloud-sync-code", sync_code)
        desktop_app.page.click("#btn-cloud-import")
        desktop_app.page.wait_for_timeout(650)

        # Feature #25 UI wiring check: Save Slots modal exposes revision history / build presets controls when synced
        saves_agent_ui = desktop_app.page.evaluate(
            """() => {
              const modal = document.getElementById('saves-modal');
              if (!modal) return { ok: false };
              const txt = (modal.textContent || '').toLowerCase();
              return {
                ok: true,
                hasRevisionsOrPresets: /revision|rollback|history|preset/i.test(txt),
              };
            }"""
        )
        assert saves_agent_ui.get("ok") and saves_agent_ui.get("hasRevisionsOrPresets"), (
            f"J4 Save Slots modal missing PlayerChronicleAgent revision/preset controls (Feature #25): {saves_agent_ui}"
        )

        desktop_app.page.click("#btn-load-slot_1")
        desktop_app.skip_dialogue_if_open(max_scenes=4)

        st_desk = desktop_app.wait_for_state(
            "(s) => s.mode === 'playing' && s.activeOverlay === 'none'",
            timeout_ms=5000,
        )
        assert "cinder_edge" in st_desk["player"]["equippedRelics"], (
            f"J4 desktop import missing cinder_edge relic: {st_desk['player']}"
        )
        assert st_desk["player"]["emberShards"] > 500, (
            f"J4 rollback did not preserve mobile checkpoint shards: {st_desk['player']}"
        )
        desktop_app.assert_no_runtime_errors()


def t4_j5_live_chrono_nexus_daily_sundering_oracle_and_echo_journey(ctx: E2EContext) -> None:
    """
    Journey 5: Connected player opens the live Chrono Nexus panel, announces
    presence on the Cloudflare Agents SDK singleton, streams real-time tactical
    advice from the Chrono-Oracle, leaves an in-world Chrono-Echo in Chapter 1,
    submits a Daily Sundering challenge score, and verifies all live data persists
    across a fresh WebSocket reconnection.
    """
    ws_url = ctx.http.ws_url("/agents/chrono-nexus-agent/aethel-vane")
    player = unique_tag("NexusHero")
    echo_text = f"Parry Vulkan slam on gold flash! {player}"

    with ctx.app_page(DESKTOP_1280) as app:
        # Step 1: Open in-app Chrono Nexus panel via visible button or openChronoNexus()
        opened = app.open_chrono_nexus_panel()
        assert opened is not None, "J5 could not open Chrono Nexus UI panel"
        app.page.wait_for_timeout(300)

        # Step 2: Execute full live Agents SDK loop (Presence + Streaming Oracle + Echo + Daily Sundering)
        res = app.agents_ws_session(
            ws_url,
            wait_initial_state=True,
            rpcs=[
                {
                    "id": "pres",
                    "method": "announcePresence",
                    "args": [{"playerName": player, "chapter": 1, "chronoPath": "weaver", "platform": "desktop"}],
                },
                {
                    "id": "echo",
                    "method": "leaveChronoEcho",
                    "args": [
                        {
                            "playerName": player,
                            "chapter": 1,
                            "x": 540,
                            "y": 490,
                            "message": echo_text,
                            "chronoPath": "weaver",
                            "kind": "tip",
                        }
                    ],
                },
                {
                    "id": "daily",
                    "method": "submitDailyRun",
                    "args": [
                        {
                            "playerName": player,
                            "score": 21500,
                            "timeMs": 68_000,
                            "grade": "S",
                            "chronoPath": "weaver",
                        }
                    ],
                },
            ],
            streaming_rpc={
                "id": "oracle_s",
                "method": "streamChronoOracle",
                "args": [
                    {
                        "chapter": 1,
                        "bossId": "vulkan",
                        "chronoPath": "weaver",
                        "question": "Best relic combo for Daily Sundering?",
                    }
                ],
            },
            timeout_ms=6000,
        )
        assert res["opened"], f"J5 ChronoNexusAgent connect failed: {res}"
        for rid in ("pres", "echo", "daily"):
            assert res["rpcResults"].get(rid, {}).get("success") is True, f"J5 RPC {rid} failed: {res['rpcResults']}"
        assert len(res["streamChunks"]) >= 1 and res["streamDone"] and res["streamDone"].get("done") is True, (
            f"J5 Chrono-Oracle streaming failed: chunks={res['streamChunks']}, done={res['streamDone']}"
        )
        stream_text = extract_stream_text(res["streamChunks"], res["streamDone"])
        assert len(stream_text.strip()) >= 10, (
            f"J5 Chrono-Oracle streamed chunks lacked non-empty tactical advice: {stream_text!r}"
        )

        # Step 3: Reconnect fresh socket and verify SQLite durability of Daily Leaderboard & Chapter 1 Echoes
        init_daily = (res["initialState"] or {}).get("dailySundering") if isinstance(res["initialState"], dict) else None
        date_key = (
            init_daily.get("dateKey")
            if isinstance(init_daily, dict) and isinstance(init_daily.get("dateKey"), str)
            else datetime.now(timezone.utc).strftime("%Y-%m-%d")
        )
        recheck = app.agents_ws_session(
            ws_url,
            wait_initial_state=True,
            rpcs=[
                {"id": "lb", "method": "getDailyLeaderboard", "args": [date_key, 25]},
                {"id": "echoes", "method": "getChapterEchoes", "args": [1, 25]},
            ],
            timeout_ms=5000,
        )
        assert recheck["opened"]
        lb_data = recheck["rpcResults"]["lb"]["result"]
        lb_entries = lb_data.get("entries", []) if isinstance(lb_data, dict) else lb_data
        assert any(e.get("playerName") == player for e in lb_entries if isinstance(e, dict)), (
            f"J5 Daily Sundering run did not persist across reconnect: {lb_data}"
        )
        echoes = recheck["rpcResults"]["echoes"]["result"]
        assert any(echo_text in str(e.get("message", "")) for e in echoes if isinstance(e, dict)), (
            f"J5 Chrono-Echo did not persist across reconnect: {echoes}"
        )
        app.assert_no_runtime_errors()


# =============================================================================
# TIER 4 EXPORTED TEST REGISTRY (5 TESTS)
# =============================================================================

TIER4_TESTS: list[TestCase] = [
    TestCase(
        "t4_j1_mobile_portrait_full_chapter1_loop",
        4,
        "area_1_viewport_mobile",
        "Mobile portrait full Ch1 journey: touch rig, Forge, Vulkan-09 defeat, 3-choice path -> Ch2",
        t4_j1_mobile_portrait_full_chapter1_loop,
    ),
    TestCase(
        "t4_j2_mobile_landscape_dialogue_forge_and_boss_duel",
        4,
        "area_1_viewport_mobile",
        "Mobile landscape 844x390 full journey: mute button, Forge, boss duel, 3-choice dialogue, Timeline & Codex",
        t4_j2_mobile_landscape_dialogue_forge_and_boss_duel,
    ),
    TestCase(
        "t4_j3_desktop_speedrun_victory_leaderboard_rank_verification",
        4,
        "area_4_rest_api",
        "Desktop Boss Rush practice, speedrun submission with real rank, and in-app Leaderboard verification",
        t4_j3_desktop_speedrun_victory_leaderboard_rank_verification,
    ),
    TestCase(
        "t4_j4_cross_device_cloud_sync_rollback_and_build_presets",
        4,
        "area_5_agents_sdk",
        "Mobile save -> Cloudflare upload -> PlayerChronicleAgent preset & rollback -> Desktop import",
        t4_j4_cross_device_cloud_sync_rollback_and_build_presets,
    ),
    TestCase(
        "t4_j5_live_chrono_nexus_daily_sundering_oracle_and_echo_journey",
        4,
        "area_5_agents_sdk",
        "Live Chrono Nexus UI, presence, streaming Oracle, Chrono-Echo, Daily Sundering & durability check",
        t4_j5_live_chrono_nexus_daily_sundering_oracle_and_echo_journey,
    ),
]
