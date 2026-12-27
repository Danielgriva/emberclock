export type MusicMood =
  | 'title'
  | 'explore'
  | 'combat'
  | 'boss'
  | 'victory'
  | 'silent';

export type SfxId =
  | 'slash_1'
  | 'slash_2'
  | 'slash_3'
  | 'heavy_slash'
  | 'dash'
  | 'dash_whoosh'
  | 'parry_clang'
  | 'parry_perfect'
  | 'parry_reflect'
  | 'hit_enemy'
  | 'hit_crit'
  | 'hit_player'
  | 'enemy_windup'
  | 'enemy_death'
  | 'projectile_fire'
  | 'projectile_deflect'
  | 'stasis_cast'
  | 'stasis_tick'
  | 'stasis_shatter'
  | 'rewind_anchor'
  | 'rewind_trigger'
  | 'echo_spawn'
  | 'echo_strike'
  | 'echo_rewind'
  | 'overdrive_activate'
  | 'boss_roar'
  | 'boss_phase'
  | 'boss_telegraph'
  | 'boss_slam'
  | 'boss_laser'
  | 'boss_defeat'
  | 'plate_press'
  | 'gear_turn'
  | 'gear_lock'
  | 'gate_open'
  | 'shrine_chime'
  | 'anvil_forge'
  | 'forge_hammer'
  | 'pickup_shard'
  | 'pickup_relic'
  | 'relic_pickup'
  | 'shard_pickup'
  | 'heal_chime'
  | 'footstep'
  | 'ui_hover'
  | 'ui_click'
  | 'ui_open'
  | 'ui_close'
  | 'dialogue_blip'
  | 'timeline_jump'
  | 'achievement_unlock'
  | 'chapter_clear'
  | 'victory_fanfare'
  | 'gameover_toll'
  | 'game_over';

export interface AudioMixerSettings {
  masterVolume: number;
  musicVolume: number;
  sfxVolume: number;
  muted: boolean;
}

export interface IAudioEngine {
  unlock(): Promise<void>;
  playSfx(id: SfxId, volume?: number, pitchJitter?: number): void;
  setMusicMood(mood: MusicMood, fadeSec?: number): void;
  getMusicMood(): MusicMood;
  setSettings(settings: Partial<AudioMixerSettings>): void;
  getSettings(): AudioMixerSettings;
  duckMusic(durationSec?: number, factor?: number): void;
  setTimeWarp?(intensity: number): void;
  triggerRewindWarp?(): void;
  playDialogueBlip?(speakerId: string): void;
  dispose(): void;
}
