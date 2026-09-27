<script lang="ts">
  import { onMount } from 'svelte';
  import { beforeNavigate, goto } from '$app/navigation';
  import { screenRuntime } from './runtime.js';
  let { markup, mount }: { markup: string; mount: (scope: ReturnType<typeof screenRuntime>) => void } = $props();
  let root: HTMLDivElement;
  let active: (ReturnType<typeof screenRuntime> & { pending?: () => boolean; flush?: () => Promise<unknown> }) | undefined;
  beforeNavigate((navigation) => {
    if (active?.pending?.() && navigation.to?.url && !navigation.willUnload) {
      navigation.cancel();
      const destination = navigation.to.url;
      void active.flush?.().then(() => goto(destination));
    }
  });
  onMount(() => {
    const scope = screenRuntime(root);
    active = scope;
    try { mount(scope); } catch (error) { scope.dispose(); throw error; }
    return () => { active = undefined; scope.dispose(); };
  });
</script>
<div bind:this={root}>{@html markup}</div>
