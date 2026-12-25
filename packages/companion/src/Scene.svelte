<script lang="ts">
  import { Canvas } from '@threlte/core';
  import { NoToneMapping } from 'three';
  import type { Crop, Resting } from './crop.js';
  import type { Entrance } from './entrance.js';
  import Stage from './Stage.svelte';
  import type { Character, Choice, Phase } from './core.js';
  import type { PathLayout, Stop } from './anchors.js';
  let {
    actor,
    stop,
    walk,
    path,
    entry,
    crop,
    entered,
    rested,
    paused,
    status,
    fail
  }: {
    actor: Character;
    stop?: Stop;
    walk: boolean;
    path?: PathLayout;
    entry?: Entrance;
    crop?: Crop;
    entered: () => void;
    rested: (value: Resting | undefined) => void;
    paused: boolean;
    status: (value: Phase) => void;
    fail: (error: unknown) => void;
  } = $props();
  let stage: ReturnType<typeof Stage>;
  export function play(choice: Choice) {
    return stage?.play(choice);
  }
</script>

<Canvas renderMode="on-demand" dpr={[1, 1.5]} shadows={false} toneMapping={NoToneMapping}>
  <Stage bind:this={stage} {actor} {stop} {walk} {path} {entry} {crop} {entered} {rested} {paused} {status} {fail} />
</Canvas>
