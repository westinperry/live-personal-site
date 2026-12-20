<script lang="ts">
  import { Canvas } from '@threlte/core';
  import { NoToneMapping } from 'three';
  import Stage from './Stage.svelte';
  import type { Character, Choice, Phase } from './core.js';
  import type { PathLayout, Stop } from './anchors.js';
  let {
    actor,
    stop,
    walk,
    path,
    paused,
    status,
    fail
  }: {
    actor: Character;
    stop?: Stop;
    walk: boolean;
    path?: PathLayout;
    paused: boolean;
    status: (value: Phase) => void;
    fail: () => void;
  } = $props();
  let stage: ReturnType<typeof Stage>;
  export function play(choice: Choice) {
    return stage?.play(choice);
  }
</script>

<Canvas renderMode="on-demand" dpr={[1, 1.5]} shadows={false} toneMapping={NoToneMapping}>
  <Stage bind:this={stage} {actor} {stop} {walk} {path} {paused} {status} {fail} />
</Canvas>
