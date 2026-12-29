import type {
  AmbientBark,
  AmbientBarkTrigger,
  BossId,
  ChapterId,
  ChronoPath,
  DialogueChoice,
  DialogueEmotion,
  DialogueLine,
  DialogueScene,
  DialogueTrigger,
  EndingDef,
  SpeakerId,
} from '../types';

export type EndingId = 'ending_preserver' | 'ending_breaker' | 'ending_weaver';

export interface SpeakerProfile {
  id: SpeakerId;
  name: string;
  title: string;
  accentColor: string;
  portraitKey: string | null;
}

export interface DialogueChoiceData extends DialogueChoice {
  previewText: string;
  unlockNodeId?: string;
  endingId?: EndingId;
}

export interface DialogueLineData extends DialogueLine {
  choices?: DialogueChoiceData[];
  requiresFlag?: string;
  requiresPath?: ChronoPath;
  /** True when this line ends a choice branch rather than falling through to array index + 1 */
  endScene?: boolean;
}

export interface DialogueSceneData extends DialogueScene {
  lines: DialogueLineData[];
  unlockNodeId?: string;
}

export interface EpilogueSlide {
  heading: string;
  caption: string;
  body: string;
  visualMood: 'golden_noon' | 'starlit_dawn' | 'braided_sky';
}

export interface EndingData extends EndingDef {
  id: EndingId;
  unlockNodeId: string;
  rewardShards: number;
  slides: readonly EpilogueSlide[];
}

export const SPEAKER_PROFILES: Readonly<Record<SpeakerId, SpeakerProfile>> = {
  kaelen: {
    id: 'kaelen',
    name: 'Kaelen',
    title: 'The Chrono-Smith',
    accentColor: '#E04F2E',
    portraitKey: 'kaelen',
  },
  lyra: {
    id: 'lyra',
    name: 'Archivist Lyra',
    title: 'Keeper of the Brass Ledger',
    accentColor: '#2E9E8F',
    portraitKey: 'lyra',
  },
  vulkan: {
    id: 'vulkan',
    name: 'Vulkan-09',
    title: 'The Kiln Warden',
    accentColor: '#F26430',
    portraitKey: 'vulkan',
  },
  maren: {
    id: 'maren',
    name: 'Sister Maren',
    title: 'Tide-Clock Oracle',
    accentColor: '#48C4B2',
    portraitKey: 'maren',
  },
  vex: {
    id: 'vex',
    name: 'Archon Vex',
    title: 'The Pendulum Knight',
    accentColor: '#D99B26',
    portraitKey: 'vex',
  },
  solis: {
    id: 'solis',
    name: 'Chronarch Solis',
    title: 'The Unwound God',
    accentColor: '#F2B830',
    portraitKey: 'solis',
  },
  narrator: {
    id: 'narrator',
    name: 'The Brass Ledger',
    title: 'Chronicle of Zero Hour',
    accentColor: '#C8A26A',
    portraitKey: null,
  },
};

function line(
  id: string,
  speaker: SpeakerId,
  emotion: DialogueEmotion,
  text: string,
  extra?: Partial<Omit<DialogueLineData, 'id' | 'speaker' | 'speakerName' | 'speakerTitle' | 'emotion' | 'text'>>,
): DialogueLineData {
  const profile = SPEAKER_PROFILES[speaker];
  return {
    id,
    speaker,
    speakerName: profile.name,
    speakerTitle: profile.title,
    emotion,
    text,
    ...extra,
  };
}

export const DIALOGUE_SCENES: readonly DialogueSceneData[] = [
  // =========================================================================
  // INTRO AWAKENING
  // =========================================================================
  {
    id: 'intro_awakening',
    title: '11:59:59 — The Sundering',
    chapter: 1,
    trigger: 'chapter_intro',
    onCompleteFlag: 'intro_seen',
    unlockNodeId: 'node_kaelen_gauntlet',
    lines: [
      line(
        'intro_1',
        'narrator',
        'solemn',
        'For twelve hundred years, Aethel-Vane knew no sunset. The Great Sundial pinned noon to the heavens—and paid for every golden hour in Cinder-Debt buried beneath the stone.',
      ),
      line(
        'intro_2',
        'narrator',
        'urgent',
        'At Zero Hour, Chronarch Solis turned the Main Escapement one tooth too far. The sky split into a burning bronze eclipse, five Resonant Gears tore free across the city, and time itself began to bleed.',
      ),
      line(
        'intro_3',
        'lyra',
        'urgent',
        'Easy, smith—don’t pull at your left bracer! That’s a live splinter of the First Mainspring fused straight into your wrist.',
      ),
      line(
        'intro_4',
        'kaelen',
        'determined',
        'It’s burning... no, it’s ticking. When I clench my fist, the sparks in the air stop falling.',
      ),
      line(
        'intro_5',
        'lyra',
        'neutral',
        'I am Archivist Lyra. That shard makes you the only soul in Aethel-Vane who can walk through broken seconds—freeze gears in Stasis, rewind your own footsteps, and reach the Zero Hour Sanctum.',
      ),
      line(
        'intro_6',
        'kaelen',
        'determined',
        'Then point me toward the first Resonant Gear. My falchion is still hot, and the Foundry shouldn’t be this quiet.',
      ),
    ],
  },

  // =========================================================================
  // CHAPTER 1: THE SUNLESS FOUNDRY
  // =========================================================================
  {
    id: 'ch1_arrival',
    title: 'The Sunless Foundry',
    chapter: 1,
    trigger: 'chapter_intro',
    lines: [
      line(
        'ch1_arr_1',
        'lyra',
        'neutral',
        'Crucible IV. The furnaces are inhaling their own smoke—time is running backward down here. Watch the slag-haulers; their directives cracked during the shockwave.',
      ),
      line(
        'ch1_arr_2',
        'kaelen',
        'determined',
        'Look at the Blast Gate ahead. The Crucible Pressure Plate controls the counterweights. Once I clear the floor, I can unseal the Kiln Chamber.',
      ),
      line(
        'ch1_arr_3',
        'lyra',
        'urgent',
        'Remember your gauntlet: Strike with your Emberblade, time an Escapement Parry to deflect heavy blows, cast Chrono Stasis to freeze targets, and drop an Echo Rewind anchor whenever the odds turn ugly.',
      ),
    ],
  },
  {
    id: 'ch1_shrine',
    title: 'Shrine of the First Forge',
    chapter: 1,
    trigger: 'shrine',
    onCompleteFlag: 'shrine_ch1',
    unlockNodeId: 'node_first_foundry',
    lines: [
      line(
        'ch1_shr_1',
        'narrator',
        'mystic',
        'You press your ember-lit gauntlet against the tarnished bronze plaque. An echo from -1140 CY blooms in golden dust.',
      ),
      line(
        'ch1_shr_2',
        'vulkan',
        'solemn',
        '[MEMORY ECHO — -1140 CY]: “Master Oren, the ninth crucible shudders. The rock beneath us weeps embers that turn forged steel back to sand.”',
      ),
      line(
        'ch1_shr_3',
        'narrator',
        'solemn',
        'Master Oren’s voice answers from the ash: “Seal the lower shaft, Vulkan-09. Whatever the Chronarch’s sun costs, never let the cold reach the city.”',
      ),
      line(
        'ch1_shr_4',
        'lyra',
        'solemn',
        'So the Foundry knew about Cinder-Debt from the very beginning—and buried the ledger under slag. I’ve logged this node in your Chronicle Timeline.',
      ),
    ],
  },
  {
    id: 'ch1_pre_boss',
    title: 'The Kiln Warden Awakens',
    chapter: 1,
    trigger: 'pre_boss',
    lines: [
      line(
        'ch1_pre_1',
        'vulkan',
        'wrath',
        'CRUCIBLE SEAL VIOLATED. THERMAL DROP DETECTED. STATE YOUR FOUNDRY WRIT, APPRENTICE.',
        { cameraShake: 6 },
      ),
      line(
        'ch1_pre_2',
        'kaelen',
        'determined',
        'The Sundial shattered, Vulkan! Your furnace is burning backward—you’re choking the whole district in slag!',
      ),
      line(
        'ch1_pre_3',
        'vulkan',
        'wrath',
        'NEGATIVE. COLD IS EXTINCTION. THE RESONANT GEAR STAYS INSIDE MY CHEST UNTIL MASTER OREN RETURNS. SURRENDER YOUR EMBER!',
      ),
      line(
        'ch1_pre_4',
        'lyra',
        'urgent',
        'His furnace grates flare white before he charges—hit him with Chrono Stasis or parry his hammer slam to crack his plating!',
      ),
    ],
  },
  {
    id: 'ch1_post_boss',
    title: 'Temporal Choice I — The Crucible’s Oath',
    chapter: 1,
    trigger: 'post_boss',
    onCompleteFlag: 'chapter_1_clear',
    unlockNodeId: 'node_cinder_debt',
    lines: [
      line(
        'ch1_post_1',
        'vulkan',
        'solemn',
        'Boiler pressure... failing. Forgive me, Master Oren. The frost... is finally coming through the grates...',
      ),
      line(
        'ch1_post_2',
        'kaelen',
        'solemn',
        'I have the First Resonant Gear. Wait—Vulkan’s core is still spinning inside the husk. One touch from my gauntlet will decide how it cools.',
      ),
      line(
        'ch1_post_3',
        'lyra',
        'neutral',
        'Every Resonant Gear bends the timeline to your intent, Kaelen. Tell me: what do you do with Vulkan’s beating Mainspring?',
        {
          choices: [
            {
              id: 'ch1_preserver',
              label: '[PRESERVER] Stabilize his core in gentle stasis so the Foundry stays warm',
              previewText: '+1 Preserver • +60 Shards • Grants Hourglass Heart relic',
              nextLineId: 'ch1_resp_pres_1',
              pathShift: { path: 'preserver', amount: 1 },
              setFlag: { key: 'ch1_vulkan_preserved', value: true },
              grantShards: 60,
              grantRelicId: 'hourglass_heart',
            },
            {
              id: 'ch1_breaker',
              label: '[BREAKER] Shatter the kiln core and drain its raw cinder into your blade',
              previewText: '+1 Breaker • +60 Shards • Grants Cinder-Whet Edge relic',
              nextLineId: 'ch1_resp_brk_1',
              pathShift: { path: 'breaker', amount: 1 },
              setFlag: { key: 'ch1_vulkan_shattered', value: true },
              grantShards: 60,
              grantRelicId: 'cinder_edge',
            },
            {
              id: 'ch1_weaver',
              label: '[WEAVER] Rewind his final memory so he sleeps believing Master Oren returned',
              previewText: '+1 Weaver • +60 Shards • Grants Wound Mainspring relic',
              nextLineId: 'ch1_resp_wvr_1',
              pathShift: { path: 'weaver', amount: 1 },
              setFlag: { key: 'ch1_vulkan_woven', value: true },
              grantShards: 60,
              grantRelicId: 'mainspring_coil',
            },
          ],
        },
      ),
      line(
        'ch1_resp_pres_1',
        'kaelen',
        'solemn',
        'Rest easy, Warden. I’m locking your firebox at a steady simmer—enough warmth for the lower tiers, no more slaughter.',
        { nextLineId: 'ch1_resp_pres_2' },
      ),
      line(
        'ch1_resp_pres_2',
        'lyra',
        'neutral',
        'Merciful, and orderly. You temper fire instead of extinguishing it. The Verdigris Aqueducts lie straight above us.',
        { endScene: true },
      ),
      line(
        'ch1_resp_brk_1',
        'kaelen',
        'wrath',
        'Twelve centuries of furnace slavery end tonight. Better cold iron than a cage that burns forever.',
        { nextLineId: 'ch1_resp_brk_2' },
      ),
      line(
        'ch1_resp_brk_2',
        'lyra',
        'solemn',
        'Fierce steel, Kaelen. The heat leapt straight into your falchion—let’s see if the Tide-Clock Choir above can cool it.',
        { endScene: true },
      ),
      line(
        'ch1_resp_wvr_1',
        'kaelen',
        'mystic',
        'A braided second—just enough for him to hear Oren say “well done, nine.” Now sleep.',
        { nextLineId: 'ch1_resp_wvr_2' },
      ),
      line(
        'ch1_resp_wvr_2',
        'lyra',
        'mystic',
        'You bent a dead memory without breaking the gear. Careful, Kaelen—rewriting grief is addictive. Onward to the Aqueducts.',
        { endScene: true },
      ),
    ],
  },

  // =========================================================================
  // CHAPTER 2: THE VERDIGRIS AQUEDUCTS
  // =========================================================================
  {
    id: 'ch2_arrival',
    title: 'The Verdigris Aqueducts',
    chapter: 2,
    trigger: 'chapter_intro',
    onCompleteFlag: 'chapter_2_start',
    unlockNodeId: 'node_aqueduct_charter',
    lines: [
      line(
        'ch2_arr_1',
        'lyra',
        'neutral',
        'Welcome to the Clepsydra Sluiceways. Every drop of water hanging in the air holds cooled temporal heat bled off the Great Sundial.',
      ),
      line(
        'ch2_arr_2a',
        'lyra',
        'solemn',
        'The Choir already heard Crucible IV go cold. Expect Sister Maren’s lancers to show zero patience for an ember-breaker.',
        { requiresFlag: 'ch1_vulkan_shattered' },
      ),
      line(
        'ch2_arr_2b',
        'lyra',
        'neutral',
        'Steady steam is still rising from the Foundry below—Maren may mistake you for a Preserver until you reach her sluice gate.',
        { requiresFlag: 'ch1_vulkan_preserved' },
      ),
      line(
        'ch2_arr_3',
        'kaelen',
        'determined',
        'See those twin copper gears flanking the Sluice Gate? They spin back as soon as you step away. If I freeze both in Chrono Stasis, the lock will hold open.',
      ),
    ],
  },
  {
    id: 'ch2_shrine',
    title: 'Shrine of the Drowned Second',
    chapter: 2,
    trigger: 'shrine',
    onCompleteFlag: 'shrine_ch2',
    unlockNodeId: 'node_clepsydra_choir',
    lines: [
      line(
        'ch2_shr_1',
        'narrator',
        'mystic',
        'Salt-green droplets lift off the limestone basin and spiral into a translucent chime from -740 CY.',
      ),
      line(
        'ch2_shr_2',
        'maren',
        'mystic',
        '[MEMORY ECHO — -740 CY]: “Sisters, do not weep for the minutes we pour into the canals. A rushing river erodes its banks; a still mirror keeps every face unwrinkled forever.”',
      ),
      line(
        'ch2_shr_3',
        'kaelen',
        'determined',
        'She really believed freezing people’s lives in glass was an act of kindness.',
      ),
      line(
        'ch2_shr_4',
        'lyra',
        'solemn',
        'When you have watched someone you love vanish in half a heartbeat, stillness starts to sound like mercy. Come—Maren waits beyond the sluice.',
      ),
    ],
  },
  {
    id: 'ch2_pre_boss',
    title: 'Oracle of Still Waters',
    chapter: 2,
    trigger: 'pre_boss',
    lines: [
      line(
        'ch2_pre_1',
        'maren',
        'mystic',
        'Footsteps on dry limestone. One wrist burning with stolen mainspring fire, one archivist counting sins behind brass glass.',
      ),
      line(
        'ch2_pre_2',
        'kaelen',
        'determined',
        'Hand over the Second Resonant Gear, Sister Maren. The canals are stagnating—half the lower wards are choking on frozen mist.',
      ),
      line(
        'ch2_pre_3',
        'maren',
        'solemn',
        'Let the ripples cease, young smith. Unbind the clock and grief returns—age, rot, farewells. I will drown your noisy pulse in calm!',
      ),
      line(
        'ch2_pre_4',
        'lyra',
        'urgent',
        'Parry her teal clepsydra orbs straight back into her astrolabe rings—it shatters her focus!',
      ),
    ],
  },
  {
    id: 'ch2_post_boss',
    title: 'Temporal Choice II — The Drowned Ledger',
    chapter: 2,
    trigger: 'post_boss',
    onCompleteFlag: 'boss_maren',
    unlockNodeId: 'node_maren_vow',
    lines: [
      line(
        'ch2_post_1',
        'maren',
        'solemn',
        'My mask... cracked. Ah—even the water falls downward again. How loud ordinary time sounds...',
      ),
      line(
        'ch2_post_2',
        'lyra',
        'urgent',
        'Kaelen, look into the Tide-Clock Reservoir! Centuries of bottled memories—laughter, vows, forgotten rainstorms—are surging against the copper sluice.',
      ),
      line(
        'ch2_post_3',
        'kaelen',
        'determined',
        'The Second Resonant Gear is ours. What becomes of the Choir’s reservoir?',
        {
          choices: [
            {
              id: 'ch2_preserver',
              label: '[PRESERVER] Seal the reservoir intact to safeguard the city’s stored memories',
              previewText: '+1 Preserver • +80 Shards • Grants Clepsydra Siphon relic',
              nextLineId: 'ch2_resp_pres_1',
              pathShift: { path: 'preserver', amount: 1 },
              setFlag: { key: 'ch2_reservoir_sealed', value: true },
              grantShards: 80,
              grantRelicId: 'stasis_siphon',
            },
            {
              id: 'ch2_breaker',
              label: '[BREAKER] Smash the floodgates so real rain falls on Aethel-Vane again',
              previewText: '+1 Breaker • +80 Shards • Grants Overdrive Pinion relic',
              nextLineId: 'ch2_resp_brk_1',
              pathShift: { path: 'breaker', amount: 1 },
              setFlag: { key: 'ch2_floodgates_broken', value: true },
              grantShards: 80,
              grantRelicId: 'clockwork_overdrive',
            },
            {
              id: 'ch2_weaver',
              label: '[WEAVER] Channel the liquid seconds into your Gauntlet’s Echo Loom',
              previewText: '+1 Weaver • +80 Shards • Grants Paradox Detonator relic',
              nextLineId: 'ch2_resp_wvr_1',
              pathShift: { path: 'weaver', amount: 1 },
              setFlag: { key: 'ch2_reservoir_siphoned', value: true },
              grantShards: 80,
              grantRelicId: 'echo_detonator',
            },
          ],
        },
      ),
      line(
        'ch2_resp_pres_1',
        'maren',
        'mystic',
        'Thank you, smith... not every century deserves to wash into the canyon.',
        { nextLineId: 'ch2_resp_pres_2' },
      ),
      line(
        'ch2_resp_pres_2',
        'lyra',
        'neutral',
        'Preserved to the last drop. Next ascent: the Obsidian Spire, where the Great Pendulum still swings.',
        { endScene: true },
      ),
      line(
        'ch2_resp_brk_1',
        'kaelen',
        'wrath',
        'Water belongs to the sky and the earth, not a jar. Let the canals roar!',
        { nextLineId: 'ch2_resp_brk_2' },
      ),
      line(
        'ch2_resp_brk_2',
        'lyra',
        'mystic',
        'Listen to that thunder—actual mist over the terraces. Climb fast; the Obsidian Spire looms ahead.',
        { endScene: true },
      ),
      line(
        'ch2_resp_wvr_1',
        'kaelen',
        'solemn',
        'No wasted seconds. I’ll carry their currents forward so nothing they lived gets lost in the Sundering.',
        { nextLineId: 'ch2_resp_wvr_2' },
      ),
      line(
        'ch2_resp_wvr_2',
        'lyra',
        'neutral',
        'Your Echo afterimage is humming twice as bright. You’ll need it—the Obsidian Spire ahead is wired for two.',
        { endScene: true },
      ),
    ],
  },

  // =========================================================================
  // CHAPTER 3: THE OBSIDIAN SPIRE
  // =========================================================================
  {
    id: 'ch3_arrival',
    title: 'The Obsidian Spire',
    chapter: 3,
    trigger: 'chapter_intro',
    onCompleteFlag: 'chapter_3_start',
    unlockNodeId: 'node_obsidian_spire',
    lines: [
      line(
        'ch3_arr_1',
        'lyra',
        'urgent',
        'Watch your step—the Great Pendulum’s counterweight blades sweep these basalt halls every three seconds. And Shielded Sentinels block frontal slashes outright.',
      ),
      line(
        'ch3_arr_2',
        'kaelen',
        'determined',
        'Flank the Sentinels with Dash or an Echo Clone—and ahead at the Parapet Gate, there are twin Balance Plates separated across the chamber.',
      ),
      line(
        'ch3_arr_3',
        'lyra',
        'neutral',
        'Exactly. Stand on one plate, trigger Echo Rewind, and hold the opposite plate with your Echo Clone to drop the Parapet Gate!',
      ),
    ],
  },
  {
    id: 'ch3_shrine',
    title: 'Shrine of the Severed Minute',
    chapter: 3,
    trigger: 'shrine',
    onCompleteFlag: 'shrine_ch3',
    unlockNodeId: 'node_vex_challenge',
    lines: [
      line(
        'ch3_shr_1',
        'narrator',
        'mystic',
        'A fractured crescent blade leans against the obsidian altar. Sparks leap backward into -42 CY.',
      ),
      line(
        'ch3_shr_2',
        'vex',
        'wrath',
        '[MEMORY ECHO — -42 CY]: “You promised to save us from frost, Solis—not embalm us in gold! Put down the Final Winding edict or draw your blade!”',
      ),
      line(
        'ch3_shr_3',
        'solis',
        'solemn',
        '[MEMORY ECHO — -42 CY]: “Oh, faithful Vex. If you love motion so dearly, I shall grant you twelve seconds of it—forever.”',
      ),
      line(
        'ch3_shr_4',
        'kaelen',
        'wrath',
        'Vex wasn’t Solis’s lapdog. He tried to stop this forty-two years ago... and Solis trapped him in a loop.',
      ),
    ],
  },
  {
    id: 'ch3_pre_boss',
    title: 'The Twelve-Second Duelist',
    chapter: 3,
    trigger: 'pre_boss',
    lines: [
      line(
        'ch3_pre_1',
        'vex',
        'wrath',
        'One... two... three—HALT! Another messenger from the Sanctum? No—that gauntlet burns with raw mainspring fire!',
      ),
      line(
        'ch3_pre_2',
        'kaelen',
        'determined',
        'Archon Vex! I know what Solis did to you in -42 CY. Lower your blade and help me finish what you started!',
      ),
      line(
        'ch3_pre_3',
        'vex',
        'solemn',
        'I CANNOT! Nine... ten... my limbs obey the twelve-second snare! If your steel is true, smith—cut through my beat and break the chain!',
      ),
      line(
        'ch3_pre_4',
        'lyra',
        'urgent',
        'His crescent combos strike in threes—parry the third beat, and watch out for his golden afterimage repeating his lunge!',
      ),
    ],
  },
  {
    id: 'ch3_post_boss',
    title: 'Temporal Choice III — The Knight’s Loop',
    chapter: 3,
    trigger: 'post_boss',
    onCompleteFlag: 'boss_vex',
    unlockNodeId: 'node_twelve_second_curse',
    lines: [
      line(
        'ch3_post_1',
        'vex',
        'solemn',
        'Thirteen... fourteen... fifteen! By the brass heavens, I can count past twelve again... Thank you, artisan.',
      ),
      line(
        'ch3_post_2',
        'kaelen',
        'solemn',
        'Your Resonant Gear is free—but the curse is unraveling fast. Forty-two missing years are rushing back toward your chest all at once.',
      ),
      line(
        'ch3_post_3',
        'vex',
        'determined',
        'Then make the cut cleanly, Chrono-Smith. How do you settle a knight’s overdue debt?',
        {
          choices: [
            {
              id: 'ch3_preserver',
              label: '[PRESERVER] Anchor his vitals in slow-time so he survives to guard the city',
              previewText: '+1 Preserver • +100 Shards • Grants Voltaic Escapement relic',
              nextLineId: 'ch3_resp_pres_1',
              pathShift: { path: 'preserver', amount: 1 },
              setFlag: { key: 'ch3_vex_anchored', value: true },
              grantShards: 100,
              grantRelicId: 'parry_lightning',
            },
            {
              id: 'ch3_breaker',
              label: '[BREAKER] Snap his pendulum collar so he dies a free mortal man, sword in hand',
              previewText: '+1 Breaker • +100 Shards • Grants Pendulum Metronome relic',
              nextLineId: 'ch3_resp_brk_1',
              pathShift: { path: 'breaker', amount: 1 },
              setFlag: { key: 'ch3_vex_freed', value: true },
              grantShards: 100,
              grantRelicId: 'pendulum_metronome',
            },
            {
              id: 'ch3_weaver',
              label: '[WEAVER] Splice his loop into a fresh timeline branch where his oath still holds',
              previewText: '+1 Weaver • +100 Shards • Grants Twin Escapement relic',
              nextLineId: 'ch3_resp_wvr_1',
              pathShift: { path: 'weaver', amount: 1 },
              setFlag: { key: 'ch3_vex_woven', value: true },
              grantShards: 100,
              grantRelicId: 'twin_escapement',
            },
          ],
        },
      ),
      line(
        'ch3_resp_pres_1',
        'vex',
        'mystic',
        'Steadied... like oil on a dry pivot. Take my Voltaic Coil, smith—and keep Aethel-Vane standing.',
        { nextLineId: 'ch3_resp_pres_2' },
      ),
      line(
        'ch3_resp_pres_2',
        'lyra',
        'neutral',
        'A living bulwark restored. Only two districts remain: the Shattered Observatory lies directly under the eclipse.',
        { endScene: true },
      ),
      line(
        'ch3_resp_brk_1',
        'vex',
        'solemn',
        'Ha... gray hair and real wind at last. Strike Solis once for me, Chrono-Smith... on the downbeat...',
        { nextLineId: 'ch3_resp_brk_2' },
      ),
      line(
        'ch3_resp_brk_2',
        'kaelen',
        'solemn',
        'Rest free, Captain. Next stop: the Shattered Observatory.',
        { endScene: true },
      ),
      line(
        'ch3_resp_wvr_1',
        'vex',
        'mystic',
        'Strange... I feel both young and tempered. You don’t merely break clocks, Kaelen—you rewrite their song.',
        { nextLineId: 'ch3_resp_wvr_2' },
      ),
      line(
        'ch3_resp_wvr_2',
        'lyra',
        'urgent',
        'Kaelen—if you can splice a forty-year trap like that... wait. Come with me to the Shattered Observatory. There is something I haven’t told you.',
        { endScene: true },
      ),
    ],
  },

  // =========================================================================
  // CHAPTER 4: THE SHATTERED OBSERVATORY
  // =========================================================================
  {
    id: 'ch4_arrival',
    title: 'The Shattered Observatory',
    chapter: 4,
    trigger: 'chapter_intro',
    onCompleteFlag: 'chapter_4_start',
    unlockNodeId: 'node_observatory_fracture',
    lines: [
      line(
        'ch4_arr_1',
        'lyra',
        'solemn',
        'Look up. The bronze moon is locked dead-center across the sun—held there by the Eclipse Engine just past this terrace.',
      ),
      line(
        'ch4_arr_2',
        'kaelen',
        'neutral',
        'You’ve been quiet since the Spire, Lyra. What happened to you up here before Zero Hour?',
      ),
      line(
        'ch4_arr_3',
        'lyra',
        'solemn',
        'Read the Shrine ahead if you want the truth from the stones. Right now, watch the Rift Stalkers—and freeze that Astrolabe Pinion while holding the Vault Plate to unseal the dome.',
      ),
    ],
  },
  {
    id: 'ch4_shrine',
    title: 'Shrine of the Stolen Noon',
    chapter: 4,
    trigger: 'shrine',
    onCompleteFlag: 'shrine_ch4',
    unlockNodeId: 'node_stolen_noon',
    lines: [
      line(
        'ch4_shr_1',
        'narrator',
        'mystic',
        'Cracked brass charts shimmer beneath your hand, projecting Lyra’s own handwriting from -3 CY across the sandstone.',
      ),
      line(
        'ch4_shr_2',
        'lyra',
        'solemn',
        'I proved the Sundial was stealing decades from unborn generations. When I tried to smuggle the proof out of the Observatory... the calibration arc misfired.',
      ),
      line(
        'ch4_shr_3',
        'lyra',
        'urgent',
        'My younger sister Sera pushed me clear of the stasis wave. She is still inside the Eclipse Engine’s amber field—smiling mid-sentence, frozen one second before the dome cracked.',
      ),
      line(
        'ch4_shr_4',
        'kaelen',
        'determined',
        'Then we don’t just take the Fourth Gear, Lyra. We shut down that Engine and face what’s inside together.',
      ),
    ],
  },
  {
    id: 'ch4_pre_boss',
    title: 'The Twin Cores of Totality',
    chapter: 4,
    trigger: 'pre_boss',
    lines: [
      line(
        'ch4_pre_1',
        'solis',
        'solemn',
        '[VOICE THROUGH THE ECLIPSE ENGINE]: Still climbing, little smith? And bringing my runaway Archivist back to the glass where she left her sister.',
      ),
      line(
        'ch4_pre_2',
        'lyra',
        'wrath',
        'Don’t listen to him, Kaelen! That’s Solis projecting through the orbital astrolabe—Sol-Core burns with solar lasers while Umbra-Core pulses stasis rings!',
      ),
      line(
        'ch4_pre_3',
        'solis',
        'wrath',
        '[VOICE THROUGH THE ECLIPSE ENGINE]: Break the alignment and you break the amber holding Sera’s breath. Let us see how steady your gauntlet stays now!',
        { cameraShake: 6 },
      ),
      line(
        'ch4_pre_4',
        'kaelen',
        'determined',
        'Use the pillars for cover, freeze one rhythm, and shatter both cores!',
      ),
    ],
  },
  {
    id: 'ch4_post_boss',
    title: 'Temporal Choice IV — The Astrolabe’s Verdict',
    chapter: 4,
    trigger: 'post_boss',
    onCompleteFlag: 'boss_eclipse_engine',
    unlockNodeId: 'node_sera_amber',
    lines: [
      line(
        'ch4_post_1',
        'narrator',
        'solemn',
        'The twin spheres crack apart in a shower of bronze sparks. At the center of the ruined astrolabe floats a single golden bubble—inside it, a laughing young woman frozen mid-step.',
      ),
      line(
        'ch4_post_2',
        'lyra',
        'urgent',
        'Sera! The containment field is collapsing, Kaelen! If the eclipse breaks violently, the backlash could scatter her second forever—tell me what to do!',
        {
          choices: [
            {
              id: 'ch4_preserver',
              label: '[PRESERVER] Lock Sera’s amber bubble safely inside the Fourth Gear until the Sundial is restored',
              previewText: '+1 Preserver • +125 Shards • Grants Heliostat Lens relic',
              nextLineId: 'ch4_resp_pres_1',
              pathShift: { path: 'preserver', amount: 1 },
              setFlag: { key: 'ch4_sera_preserved', value: true },
              grantShards: 125,
              grantRelicId: 'solar_lens',
            },
            {
              id: 'ch4_breaker',
              label: '[BREAKER] Shatter the Engine’s prism completely to end the Eclipse and free the sky',
              previewText: '+1 Breaker • +125 Shards • Grants Eclipse Prism relic',
              nextLineId: 'ch4_resp_brk_1',
              pathShift: { path: 'breaker', amount: 1 },
              setFlag: { key: 'ch4_eclipse_shattered', value: true },
              grantShards: 125,
              grantRelicId: 'eclipse_prism',
            },
            {
              id: 'ch4_weaver',
              label: '[WEAVER] Burn your own Echo charge to braid Sera’s frozen second straight into the present',
              previewText: '+1 Weaver • +125 Shards • Grants Spindle of Braided Seconds relic',
              nextLineId: 'ch4_resp_wvr_1',
              pathShift: { path: 'weaver', amount: 1 },
              setFlag: { key: 'ch4_sera_woven', value: true },
              grantShards: 125,
              grantRelicId: 'loom_thread',
            },
          ],
        },
      ),
      line(
        'ch4_resp_pres_1',
        'lyra',
        'solemn',
        'She’s safe inside the stasis locket... breathing slow, untouched. Help me stabilize the Sanctum above so I can finally wake her.',
        { nextLineId: 'ch4_resp_pres_2' },
      ),
      line(
        'ch4_resp_pres_2',
        'kaelen',
        'determined',
        'One more climb. The Zero Hour Sanctum hangs directly overhead.',
        { endScene: true },
      ),
      line(
        'ch4_resp_brk_1',
        'lyra',
        'solemn',
        'The amber dissolved... she took one warm breath, smiled at the real sky, and faded into peace. Thank you for not letting Solis hold her hostage anymore.',
        { nextLineId: 'ch4_resp_brk_2' },
      ),
      line(
        'ch4_resp_brk_2',
        'kaelen',
        'wrath',
        'Solis answers for every stolen second now. Let’s take the bridge to the Zero Hour Sanctum.',
        { endScene: true },
      ),
      line(
        'ch4_resp_wvr_1',
        'lyra',
        'mystic',
        'Sera—you’re warm! You’re breathing! Kaelen, you stitched a missing year without tearing her apart—stay back by the terrace, Sera, we have one god left to unwind!',
        { nextLineId: 'ch4_resp_wvr_2' },
      ),
      line(
        'ch4_resp_wvr_2',
        'kaelen',
        'determined',
        'My gauntlet can take one more miracle. Onward to the Zero Hour Sanctum!',
        { endScene: true },
      ),
    ],
  },

  // =========================================================================
  // CHAPTER 5: THE ZERO HOUR SANCTUM
  // =========================================================================
  {
    id: 'ch5_arrival',
    title: 'The Zero Hour Sanctum',
    chapter: 5,
    trigger: 'chapter_intro',
    onCompleteFlag: 'chapter_5_start',
    unlockNodeId: 'node_sanctum_ascent',
    lines: [
      line(
        'ch5_arr_1',
        'narrator',
        'solemn',
        'You step onto the colossal gilded face of the Great Sundial. Beneath the cracked Roman numerals churns an ocean of golden embers; ahead, the broken minute hand quivers at 11:59:59.',
      ),
      line(
        'ch5_arr_2p',
        'lyra',
        'urgent',
        'Four Resonant Gears humming in perfect harmony. Even Solis can feel how steadily you’ve carried Aethel-Vane’s balance.',
        { requiresPath: 'preserver' },
      ),
      line(
        'ch5_arr_2b',
        'lyra',
        'urgent',
        'Your Emberblade is glowing white-hot with broken chains, Kaelen. Solis knows you didn’t climb here to kneel.',
        { requiresPath: 'breaker' },
      ),
      line(
        'ch5_arr_2w',
        'lyra',
        'urgent',
        'The Sanctum air is bending around your Echo Loom—you’re carrying whole braided timelines in that gauntlet.',
        { requiresPath: 'weaver' },
      ),
      line(
        'ch5_arr_3',
        'kaelen',
        'determined',
        'Gilded Templars guard the Sanctum Gate. One last Meridian Gear, one last plate—then Chronarch Solis.',
      ),
    ],
  },
  {
    id: 'ch5_shrine',
    title: 'Shrine of the Last Second',
    chapter: 5,
    trigger: 'shrine',
    onCompleteFlag: 'shrine_ch5',
    lines: [
      line(
        'ch5_shr_1',
        'narrator',
        'mystic',
        'Etched into the underside of the XII numeral is a single trembling confession in Solis’s own hand, dated -1188 CY.',
      ),
      line(
        'ch5_shr_2',
        'solis',
        'solemn',
        '[MEMORY ECHO — -1188 CY]: “My daughter’s fever broke before dawn, and the sun was dying outside the window. If I must become brass and ember to keep winter from taking one more child, so be it.”',
      ),
      line(
        'ch5_shr_3',
        'kaelen',
        'solemn',
        'Twelve centuries ago he was just a terrified horologist trying to hold back the dark.',
      ),
      line(
        'ch5_shr_4',
        'lyra',
        'solemn',
        'And twelve centuries of gripping a clock hand turned love into tyranny. Mercy or ruin—it ends beyond that gate.',
      ),
    ],
  },
  {
    id: 'ch5_pre_boss',
    title: 'The Unwound God',
    chapter: 5,
    trigger: 'pre_boss',
    lines: [
      line(
        'ch5_pre_1',
        'solis',
        'solemn',
        'Four Resonant Gears returned to the Dial. And the fifth beats inside your own forearm, Kaelen of Crucible IV.',
      ),
      line(
        'ch5_pre_2p',
        'solis',
        'neutral',
        'You held Vulkan’s warmth and guarded the old seals. Perhaps you understand why a steady hand must rule the sky.',
        { requiresPath: 'preserver' },
      ),
      line(
        'ch5_pre_2b',
        'solis',
        'wrath',
        'Every ward behind you lies cracked open to storm and rot! Would you condemn a million souls to frost for the pride of calling it freedom?',
        { requiresPath: 'breaker' },
      ),
      line(
        'ch5_pre_2w',
        'solis',
        'solemn',
        'A weaver of loose threads... braiding moments like ribbon. Time is steel, child—not silk!',
        { requiresPath: 'weaver' },
      ),
      line(
        'ch5_pre_3',
        'kaelen',
        'determined',
        'No one gets to steal tomorrow from the living to pay for yesterday. Let go of the minute hand, Solis!',
      ),
      line(
        'ch5_pre_4',
        'solis',
        'wrath',
        'THEN PRY IT FROM MY FINGERS! WITNESS TWELVE CENTURIES OF NOON!',
        { cameraShake: 9 },
      ),
    ],
  },
  {
    id: 'ch5_post_boss',
    title: 'Temporal Choice V — The Zero Hour Reckoning',
    chapter: 5,
    trigger: 'ending',
    onCompleteFlag: 'boss_solis',
    lines: [
      line(
        'ch5_post_1',
        'solis',
        'solemn',
        'My halo... unwound at last. Look—there is blue beyond the bronze clouds. I had forgotten what color evening was...',
      ),
      line(
        'ch5_post_2',
        'lyra',
        'urgent',
        'The Heart of the Great Sundial is wide open, Kaelen! All five Resonant Gears are answering your gauntlet—one strike decides the next thousand years of Aethel-Vane!',
      ),
      line(
        'ch5_post_3',
        'kaelen',
        'mystic',
        '11:59:59. One breath before midnight. This is my answer:',
        {
          choices: [
            {
              id: 'ch5_ending_preserver',
              label: '[PRESERVER ENDING] Re-seat the Five Gears & Ascend as the Tempered Warden of Noon',
              previewText: 'Unlocks Ending I: The Gilded Meridian • +200 Shards',
              nextLineId: 'ch5_resp_pres_1',
              pathShift: { path: 'preserver', amount: 2 },
              setFlag: { key: 'ending_preserver', value: true },
              grantShards: 200,
              grantRelicId: 'verdigris_aegis',
              unlockNodeId: 'node_future_preserver',
              endingId: 'ending_preserver',
            },
            {
              id: 'ch5_ending_breaker',
              label: '[BREAKER ENDING] Shatter the Main Escapement & Free the Sun into True Night and Dawn',
              previewText: 'Unlocks Ending II: Ash & True Dawn • +200 Shards',
              nextLineId: 'ch5_resp_brk_1',
              pathShift: { path: 'breaker', amount: 2 },
              setFlag: { key: 'ending_breaker', value: true },
              grantShards: 200,
              grantRelicId: 'zero_hour_crown',
              unlockNodeId: 'node_future_breaker',
              endingId: 'ending_breaker',
            },
            {
              id: 'ch5_ending_weaver',
              label: '[WEAVER ENDING] Thread Your Emberclock into the Dial to Forge the Living Chrono-Loom',
              previewText: 'Unlocks Ending III: The Braided Hour • +200 Shards',
              nextLineId: 'ch5_resp_wvr_1',
              pathShift: { path: 'weaver', amount: 2 },
              setFlag: { key: 'ending_weaver', value: true },
              grantShards: 200,
              grantRelicId: 'zero_hour_crown',
              unlockNodeId: 'node_future_weaver',
              endingId: 'ending_weaver',
            },
          ],
        },
      ),
      line(
        'ch5_resp_pres_1',
        'kaelen',
        'mystic',
        'I will not burn the world to prove a point. I seat the Five Gears with lighter tension—no more Cinder-Debt, no more frost. Aethel-Vane endures.',
        { nextLineId: 'ch5_resp_pres_2' },
      ),
      line(
        'ch5_resp_pres_2',
        'solis',
        'solemn',
        'A gentler horologist than I ever was... keep the watch well, Chrono-Smith.',
        { endScene: true },
      ),
      line(
        'ch5_resp_brk_1',
        'kaelen',
        'wrath',
        'No more borrowed noon. No more brass cages over the sky. Break the Mainspring—let midnight strike!',
        { nextLineId: 'ch5_resp_brk_2' },
      ),
      line(
        'ch5_resp_brk_2',
        'lyra',
        'mystic',
        'Look up, Kaelen... stars. Real stars over Aethel-Vane for the first time in twelve hundred years!',
        { endScene: true },
      ),
      line(
        'ch5_resp_wvr_1',
        'kaelen',
        'mystic',
        'Neither cage nor ash. I braid my Emberclock straight into the Sanctum—let the sun travel freely, and let every lost second find its way home.',
        { nextLineId: 'ch5_resp_wvr_2' },
      ),
      line(
        'ch5_resp_wvr_2',
        'lyra',
        'mystic',
        'The chime isn’t iron anymore... it’s alive. You wrote a new century out of thin air, Kaelen.',
        { endScene: true },
      ),
    ],
  },
];

export const DIALOGUE_SCENE_BY_ID: Readonly<Record<string, DialogueSceneData>> = Object.fromEntries(
  DIALOGUE_SCENES.map((s) => [s.id, s]),
);

export const ENDINGS: Readonly<Record<EndingId, EndingData>> = {
  ending_preserver: {
    id: 'ending_preserver',
    path: 'preserver',
    title: 'The Gilded Meridian',
    subtitle: 'Ending I — Path of the Preserver',
    narrationQuote: '“Order tempered by mercy outlasts the storm.”',
    themeColor: '#D99B26',
    badgeLabel: 'WARDEN OF NOON',
    unlockNodeId: 'node_future_preserver',
    rewardShards: 250,
    epilogueLines: [
      'With a single measured strike of your gauntlet, the Five Resonant Gears click home. The burning bronze eclipse dissolves into calm, honeyed amber light across the terraced canyon.',
      'Cinder-Debt vents are opened and cooled by flowing verdigris waters. The city’s furnaces burn forward once more, warming forge and greenhouse without devouring unborn years.',
      'Archivist Lyra unseals the forbidden ledgers so Aethel-Vane never forgets the cost of eternity. Beneath the gilded canopy, generations live in luminous safety.',
      'You remain at the Sanctum rail, brass cloak catching the noon breeze. Time still answers the dial—yet for the first time in twelve centuries, the clock serves the city, not its jailer.',
    ],
    slides: [
      {
        heading: 'The Five Gears Align',
        caption: '0 CY — The Zero Hour Sanctum',
        body: 'With a single measured strike of your gauntlet, the Five Resonant Gears click home. The burning bronze eclipse dissolves into calm, honeyed amber light across the terraced canyon.',
        visualMood: 'golden_noon',
      },
      {
        heading: 'A Gentler Mainspring',
        caption: 'The Sunless Foundry & Aqueducts',
        body: 'Cinder-Debt vents are opened and cooled by flowing verdigris waters. The city’s furnaces burn forward once more, warming forge and greenhouse without devouring unborn years.',
        visualMood: 'golden_noon',
      },
      {
        heading: 'The Ledger Reopened',
        caption: 'Hall of Pendulums',
        body: 'Archivist Lyra unseals the forbidden ledgers so Aethel-Vane never forgets the cost of eternity. Beneath the gilded canopy, generations live in luminous safety.',
        visualMood: 'golden_noon',
      },
      {
        heading: 'The New Horologist',
        caption: 'Chronicle Complete — Preserver',
        body: 'You remain at the Sanctum rail, brass cloak catching the noon breeze. Time still answers the dial—yet for the first time in twelve centuries, the clock serves the city, not its jailer.',
        visualMood: 'golden_noon',
      },
    ],
  },

  ending_breaker: {
    id: 'ending_breaker',
    path: 'breaker',
    title: 'Ash & True Dawn',
    subtitle: 'Ending II — Path of the Breaker',
    narrationQuote: '“No tomorrow is free while another holds its spring.”',
    themeColor: '#E04F2E',
    badgeLabel: 'SHATTERER OF CHAINS',
    unlockNodeId: 'node_future_breaker',
    rewardShards: 250,
    epilogueLines: [
      'Your Emberblade cleaves the Main Escapement in two. A resonant boom rolls across the valley as the minute hand drops past XII—and the brass collar around the sun falls away into dust.',
      'Indigo twilight pours over copper rooftops. Citizens spill onto balconies pointing at silver constellations their ancestors only knew from faded murals, breathing cool wind heavy with real rain.',
      'Automaton legions settle quietly into cold bronze statues. Without stolen time, seasons return—sharp winters, mud-slick springs, and harvests earned by sweat rather than debt.',
      'At the eastern parapet, you and Lyra watch the first true sunrise in 1,200 years paint the canyon vermilion. Your gauntlet is silent, ordinary iron—and every second ahead belongs solely to the living.',
    ],
    slides: [
      {
        heading: 'Midnight Strikes at Last',
        caption: '0 CY — The Shattering of the Dial',
        body: 'Your Emberblade cleaves the Main Escapement in two. A resonant boom rolls across the valley as the minute hand drops past XII—and the brass collar around the sun falls away into dust.',
        visualMood: 'starlit_dawn',
      },
      {
        heading: 'The First Real Night',
        caption: 'Aethel-Vane Terraces',
        body: 'Indigo twilight pours over copper rooftops. Citizens spill onto balconies pointing at silver constellations their ancestors only knew from faded murals, breathing cool wind heavy with real rain.',
        visualMood: 'starlit_dawn',
      },
      {
        heading: 'Iron Learns to Rust',
        caption: 'The Sunless Foundry',
        body: 'Automaton legions settle quietly into cold bronze statues. Without stolen time, seasons return—sharp winters, mud-slick springs, and harvests earned by sweat rather than debt.',
        visualMood: 'starlit_dawn',
      },
      {
        heading: 'Unchained Horizon',
        caption: 'Chronicle Complete — Breaker',
        body: 'At the eastern parapet, you and Lyra watch the first true sunrise in 1,200 years paint the canyon vermilion. Your gauntlet is silent, ordinary iron—and every second ahead belongs solely to the living.',
        visualMood: 'starlit_dawn',
      },
    ],
  },

  ending_weaver: {
    id: 'ending_weaver',
    path: 'weaver',
    title: 'The Braided Hour',
    subtitle: 'Ending III — Path of the Weaver',
    narrationQuote: '“Time is neither iron nor ash—it is a loom we mend together.”',
    themeColor: '#2E9E8F',
    badgeLabel: 'ARCHITECT OF THE LOOM',
    unlockNodeId: 'node_future_weaver',
    rewardShards: 250,
    epilogueLines: [
      'You press the Emberclock Gauntlet directly into the fractured mainspring. Threads of gold and verdigris weave outward across the cracked dial, transforming Solis’s rigid cage into a breathing astronomical loom.',
      'Trapped echoes across every district unwind gently into the present. Frozen cascades resume their music, cursed loops release their prisoners, and stolen moments settle back where they belong.',
      'The sun now sails naturally from crimson dawn to starlit evening—yet whenever a killing frost threatens the valley, the Loom hums softly, lending an extra golden hour to bring the harvest home.',
      'Lyra closes the Brass Ledger and opens a blank parchment volume titled “Year One.” Somewhere ahead, every possible future shimmers in copper and gold—unwritten, unchained, and waiting.',
    ],
    slides: [
      {
        heading: 'The Living Loom',
        caption: '0 CY — Convergence of the Five Gears',
        body: 'You press the Emberclock Gauntlet directly into the fractured mainspring. Threads of gold and verdigris weave outward across the cracked dial, transforming Solis’s rigid cage into a breathing astronomical loom.',
        visualMood: 'braided_sky',
      },
      {
        heading: 'Return of Lost Seconds',
        caption: 'The Shattered Observatory',
        body: 'Trapped echoes across every district unwind gently into the present. Frozen cascades resume their music, cursed loops release their prisoners, and stolen moments settle back where they belong.',
        visualMood: 'braided_sky',
      },
      {
        heading: 'Dawn, Dusk, and Shelter',
        caption: 'Aethel-Vane Valley',
        body: 'The sun now sails naturally from crimson dawn to starlit evening—yet whenever a killing frost threatens the valley, the Loom hums softly, lending an extra golden hour to bring the harvest home.',
        visualMood: 'braided_sky',
      },
      {
        heading: 'Architect of Tomorrow',
        caption: 'Chronicle Complete — Weaver',
        body: 'Lyra closes the Brass Ledger and opens a blank parchment volume titled “Year One.” Somewhere ahead, every possible future shimmers in copper and gold—unwritten, unchained, and waiting.',
        visualMood: 'braided_sky',
      },
    ],
  },
};

export function getDialogueSceneById(id: string): DialogueSceneData | undefined {
  return DIALOGUE_SCENE_BY_ID[id];
}

export function getEndingByPath(path: ChronoPath): EndingData {
  if (path === 'preserver') return ENDINGS.ending_preserver;
  if (path === 'breaker') return ENDINGS.ending_breaker;
  return ENDINGS.ending_weaver;
}

export function resolveEndingId(
  pathScores: Readonly<Record<ChronoPath, number>>,
  finalChoicePath?: ChronoPath,
): EndingId {
  if (finalChoicePath) {
    return getEndingByPath(finalChoicePath).id;
  }
  const { preserver, breaker, weaver } = pathScores;
  if (preserver >= breaker && preserver >= weaver) return 'ending_preserver';
  if (breaker >= preserver && breaker >= weaver) return 'ending_breaker';
  return 'ending_weaver';
}

export const AMBIENT_BARKS: readonly AmbientBark[] = [
  // Chapter entrances (Lyra & Kaelen non-blocking ambient lore)
  {
    id: 'bark_ch1_enter',
    speaker: 'lyra',
    speakerName: 'Archivist Lyra',
    chapter: 1,
    trigger: 'chapter_enter',
    text: 'Crucible IV is still white-hot. Freeze the gears with Stasis—your gauntlet can hold time longer than iron.',
    durationSec: 4.8,
    accentColor: '#48D1BE',
  },
  {
    id: 'bark_ch2_enter',
    speaker: 'lyra',
    speakerName: 'Archivist Lyra',
    chapter: 2,
    trigger: 'chapter_enter',
    text: 'Half the Verdigris canals are frozen mid-spill. Sister Maren keeps the Choir’s silence sharp.',
    durationSec: 4.8,
    accentColor: '#48D1BE',
  },
  {
    id: 'bark_ch3_enter',
    speaker: 'kaelen',
    speakerName: 'Kaelen',
    chapter: 3,
    trigger: 'chapter_enter',
    text: 'Every pendulum here ticks to Vex’s twelve-second duel. Stay inside the rhythm—or break it.',
    durationSec: 4.6,
    accentColor: '#E04F2E',
  },
  {
    id: 'bark_ch4_enter',
    speaker: 'lyra',
    speakerName: 'Archivist Lyra',
    chapter: 4,
    trigger: 'chapter_enter',
    text: 'The Observatory dome is buckling under borrowed centuries. Watch the Eclipse shadows on the floor.',
    durationSec: 4.8,
    accentColor: '#F2C04B',
  },
  {
    id: 'bark_ch5_enter',
    speaker: 'kaelen',
    speakerName: 'Kaelen',
    chapter: 5,
    trigger: 'chapter_enter',
    text: 'The face of the Great Sundial. Four gears seated—one chronarch left between us and dawn.',
    durationSec: 5.0,
    accentColor: '#F2C04B',
  },
  // Puzzle & combat tactical barks
  {
    id: 'bark_puzzle_plate',
    speaker: 'lyra',
    speakerName: 'Archivist Lyra',
    chapter: 1,
    trigger: 'puzzle_hint',
    contextKey: 'pressure_plate',
    text: 'Two plates, one smith—leave an Echo Clone on the brass pad before crossing!',
    durationSec: 4.4,
    accentColor: '#48D1BE',
  },
  {
    id: 'bark_puzzle_pendulum',
    speaker: 'lyra',
    speakerName: 'Archivist Lyra',
    chapter: 3,
    trigger: 'puzzle_hint',
    contextKey: 'hazard_pendulum',
    text: 'Drop a Chrono Stasis field over the sweeping scythe to freeze it dead in mid-arc!',
    durationSec: 4.4,
    accentColor: '#F2C04B',
  },
  {
    id: 'bark_combat_heavy',
    speaker: 'kaelen',
    speakerName: 'Kaelen',
    chapter: 1,
    trigger: 'combat_hint',
    contextKey: 'heavy_cleave',
    text: 'Hold blade strike to charge Crucible Cleave—it cracks Sentinel shields and shatters Stasis!',
    durationSec: 4.6,
    accentColor: '#E04F2E',
  },
  {
    id: 'bark_combat_riposte',
    speaker: 'lyra',
    speakerName: 'Archivist Lyra',
    chapter: 2,
    trigger: 'combat_hint',
    contextKey: 'riposte',
    text: 'Clean parry! Strike immediately while the golden riposte spark holds!',
    durationSec: 4.0,
    accentColor: '#F2C04B',
  },
  // Boss phase & low-HP barks
  {
    id: 'bark_vulkan_p2',
    speaker: 'vulkan',
    speakerName: 'Vulkan-09',
    chapter: 1,
    bossId: 'vulkan',
    trigger: 'boss_phase_2',
    text: 'FURNACE PRESSURE CRITICAL—ALL VALVES OPEN! NO COLD SHALL PASS!',
    durationSec: 4.5,
    accentColor: '#F26430',
  },
  {
    id: 'bark_vulkan_low',
    speaker: 'vulkan',
    speakerName: 'Vulkan-09',
    chapter: 1,
    bossId: 'vulkan',
    trigger: 'boss_low_hp',
    text: 'My rivets yield... is that warmth or sunset on your blade, apprentice?',
    durationSec: 4.5,
    accentColor: '#F26430',
  },
  {
    id: 'bark_maren_p2',
    speaker: 'maren',
    speakerName: 'Sister Maren',
    chapter: 2,
    bossId: 'maren',
    trigger: 'boss_phase_2',
    text: 'Step into the undertow, little smith—let the drowned seconds hold your ankles still.',
    durationSec: 4.6,
    accentColor: '#48C4B2',
  },
  {
    id: 'bark_maren_low',
    speaker: 'maren',
    speakerName: 'Sister Maren',
    chapter: 2,
    bossId: 'maren',
    trigger: 'boss_low_hp',
    text: 'The sluice remembers how to run... perhaps stillness was only fear.',
    durationSec: 4.6,
    accentColor: '#48C4B2',
  },
  {
    id: 'bark_vex_p2',
    speaker: 'vex',
    speakerName: 'Archon Vex',
    chapter: 3,
    bossId: 'vex',
    trigger: 'boss_phase_2',
    text: 'Watch my crimson guard! Strike rashly and my blade answers before you blink!',
    durationSec: 4.5,
    accentColor: '#D99B26',
  },
  {
    id: 'bark_vex_low',
    speaker: 'vex',
    speakerName: 'Archon Vex',
    chapter: 3,
    bossId: 'vex',
    trigger: 'boss_low_hp',
    text: 'Thirteen... I hear a thirteenth second! Finish the cut, artisan!',
    durationSec: 4.5,
    accentColor: '#D99B26',
  },
  {
    id: 'bark_eclipse_p2',
    speaker: 'solis',
    speakerName: 'Solis via Engine',
    chapter: 4,
    bossId: 'eclipse_engine',
    trigger: 'boss_phase_2',
    text: 'Overclock tether engaged—Sol and Umbra shall erase your shadow from the dial!',
    durationSec: 4.6,
    accentColor: '#E04F2E',
  },
  {
    id: 'bark_eclipse_low',
    speaker: 'lyra',
    speakerName: 'Archivist Lyra',
    chapter: 4,
    bossId: 'eclipse_engine',
    trigger: 'boss_low_hp',
    text: 'The twin cores are desynchronizing—freeze one orb in Stasis to crack its casing!',
    durationSec: 4.5,
    accentColor: '#48D1BE',
  },
  {
    id: 'bark_solis_p2',
    speaker: 'solis',
    speakerName: 'Chronarch Solis',
    chapter: 5,
    bossId: 'solis',
    trigger: 'boss_phase_2',
    text: 'Behold every second I spared this city—face the fractured minutes of eternity!',
    durationSec: 4.8,
    accentColor: '#F2C04B',
  },
  {
    id: 'bark_solis_p3',
    speaker: 'solis',
    speakerName: 'Chronarch Solis',
    chapter: 5,
    bossId: 'solis',
    trigger: 'boss_phase_3',
    text: 'ELEVEN FIFTY-NINE! Step inside the eye of Zero Hour or be turned to ash!',
    durationSec: 5.0,
    accentColor: '#FFF1B8',
  },
  {
    id: 'bark_solis_low',
    speaker: 'solis',
    speakerName: 'Chronarch Solis',
    chapter: 5,
    bossId: 'solis',
    trigger: 'boss_low_hp',
    text: 'I only wanted to keep the frost out... will your dawn be kinder than my noon?',
    durationSec: 5.0,
    accentColor: '#F2C04B',
  },
  // Secret Echo whispers
  {
    id: 'bark_secret_echo',
    speaker: 'narrator',
    speakerName: 'Chrono-Echo',
    trigger: 'secret_echo',
    text: 'A traveler from another branch left embers humming here...',
    durationSec: 3.8,
    accentColor: '#48D1BE',
  },
];

export function getAmbientBarks(filter: {
  trigger?: AmbientBarkTrigger;
  chapter?: ChapterId;
  bossId?: BossId;
  contextKey?: string;
}): readonly AmbientBark[] {
  return AMBIENT_BARKS.filter((b) => {
    if (filter.trigger && b.trigger !== filter.trigger) return false;
    if (filter.chapter !== undefined && b.chapter !== undefined && b.chapter !== filter.chapter) {
      return false;
    }
    if (filter.bossId !== undefined && b.bossId !== filter.bossId) return false;
    if (filter.contextKey !== undefined && b.contextKey !== filter.contextKey) return false;
    return true;
  });
}

export type {
  AmbientBark,
  AmbientBarkTrigger,
  BossId,
  ChapterId,
  ChronoPath,
  DialogueChoice,
  DialogueEmotion,
  DialogueLine,
  DialogueScene,
  DialogueTrigger,
  EndingDef,
  SpeakerId,
};
