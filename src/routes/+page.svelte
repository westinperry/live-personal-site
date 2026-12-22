<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { env } from '$env/dynamic/public';
  import Header from '$lib/components/Header.svelte';
  import Trail from '$lib/pixel/Trail.svelte';
  import synth from '$lib/pixel/synth.png';
  import clock from '$lib/pixel/clock.png';

  let { data } = $props();
  let modal: HTMLDialogElement;
  let paused = $state(true);
  let selected = $state(-1);
  let now = $state<Date>();
  let audio: AudioContext | undefined;
  let activeNote = $state(-1);
  const enabled = env.PUBLIC_COMPANION !== 'off';
  let ready = $state(false);
  let hidden = $state(false);
  let failed = $state(false);
  const showAgent = $derived(enabled && !hidden);
  const still = env.PUBLIC_COMPANION === 'still';
  const notes = ['C', 'D', 'E', 'F', 'G', 'A', 'B', 'C'];
  const cities = [
    ['New York', 'America/New_York'], ['London', 'Europe/London'],
    ['Tokyo', 'Asia/Tokyo'], ['Sydney', 'Australia/Sydney']
  ];
  const projects = [
    { title: 'Bit Beats', description: 'A pocket-sized synth for 8-bit melodies.', image: synth },
    { title: 'Daylight', description: 'A live clock across four time zones.', image: clock }
  ];
  const photos = [
    { src: '/demo/road.png', title: 'On the road' },
    { src: '/demo/lake.png', title: 'By the water' },
    { src: '/demo/porch.png', title: 'On the porch' }
  ];
  function toggleAgent() {
    hidden = !hidden;
    failed = false;
    try { localStorage.setItem('companion-hidden', hidden ? '1' : '0'); } catch {}
  }
  onMount(() => {
    try { hidden = localStorage.getItem('companion-hidden') === '1'; } catch {}
    ready = true;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => { paused = reduced.matches; };
    update();
    reduced.addEventListener('change', update);
    return () => {
      reduced.removeEventListener('change', update);
      void audio?.close();
    };
  });
  $effect(() => {
    if (selected !== 1) return;
    now = new Date();
    const timer = setInterval(() => now = new Date(), 1000);
    return () => clearInterval(timer);
  });
  async function open(index: number) {
    selected = index;
    await tick();
    modal.showModal();
  }
  function play(i: number) {
    audio ??= new AudioContext();
    void audio.resume();
    const oscillator = audio.createOscillator();
    const volume = audio.createGain();
    oscillator.type = 'square';
    oscillator.frequency.value = 261.63 * 2 ** ([0, 2, 4, 5, 7, 9, 11, 12][i] / 12);
    const start = audio.currentTime;
    volume.gain.setValueAtTime(0.055, start);
    volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.45);
    oscillator.connect(volume).connect(audio.destination);
    oscillator.start();
    oscillator.stop(start + 0.46);
    activeNote = i;
    oscillator.onended = () => { if (activeNote === i) activeNote = -1; };
  }
</script>

<svelte:head>
  <title>Westin Perry</title>
  <meta name="description" content={data.about.intro} />
</svelte:head>

<div class="home" id="about">
  <div class="land"></div>
  <Header about={() => open(5)} />
  <div class="sections">
    <section class="hero">
      <div class="intro">
        <div class="hello"><span></span> Hey, I’m</div>
        <h1>Westin Perry<span>.</span></h1>
        <p>I build things for the web and take photos of the world around me.</p>
        <div class="location">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22S4 14 4 9a8 8 0 1 1 16 0c0 5-8 13-8 13Z"/><circle cx="12" cy="9" r="2.7"/></svg>
          Western New York
        </div>
      </div>
      <div class="track" data-trail>
        {#if showAgent && !still && !failed}
        <button disabled={!ready} class="transport" type="button" aria-label={paused ? 'Play walk' : 'Pause walk'}
          title={paused ? 'Play walk' : 'Pause walk'} onclick={() => paused = !paused}>
          <svg viewBox="0 0 20 20" aria-hidden="true">
            {#if paused}<path d="M6 3v14l11-7Z"/>{:else}<path d="M5 4h3v12H5zm7 0h3v12h-3z"/>{/if}
          </svg>
        </button>
        {/if}
      </div>
    </section>

    <section class="projects" aria-labelledby="projects">
      <h2 id="projects">
        <svg viewBox="0 0 28 24" aria-hidden="true">
          <path d="M1 3h11v3h13v3h2v12H1z" fill="#8761d8"/>
          <path d="M1 9h26v12H1z" fill="#bfa4ff"/><path d="M3 7h19v2H3z" fill="#efe8ff"/>
        </svg>
        Projects
      </h2>
      <div class="cards">
        {#each projects as project, i}
          <button disabled={!ready} class="project" onclick={() => open(i)}>
            <img src={project.image} alt="" />
            <span class="project-info">
              <strong>{project.title}</strong>
              {project.description}
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 16 16 4M5 4h11v11"/></svg>
            </span>
          </button>
        {/each}
      </div>
      <div class="track" data-trail></div>
    </section>

    <section class="photos" aria-labelledby="photos">
      <h2 id="photos">
        <svg viewBox="0 0 28 24" aria-hidden="true">
          <path d="M1 6h7V3h11v3h8v16H1z" fill="#baa0ff"/><path d="M9 10h3V8h5v2h3v7h-3v2h-5v-2H9z" fill="#512f98"/>
          <path d="M12 11h5v5h-5zm10-3h3v2h-3z" fill="#efe8ff"/>
        </svg>
        Photos
      </h2>
      <div class="gallery">
        {#each photos as photo, i}
          <button disabled={!ready} type="button" onclick={() => open(i + 2)}><img src={photo.src} alt={photo.title} loading="lazy" /></button>
        {/each}
      </div>
      <div class="track" data-trail></div>
    </section>
  </div>
  <footer>
    <span>© {new Date().getFullYear()} Westin Perry</span>
    {#if enabled}
      <button disabled={!ready} onclick={toggleAgent}>{hidden ? 'Show' : 'Hide'} companion</button>
    {/if}
    <a href="#about">Back to top ↑</a>
  </footer>
  {#key showAgent}
    <Trail {showAgent} {still} bind:failed paused={paused || selected >= 0} />
  {/key}

  <dialog bind:this={modal} onclose={() => selected = -1} aria-labelledby="detail">
    <button class="close" aria-label="Close" onclick={() => modal.close()}>×</button>
    {#if selected === 0}
      <h2 id="detail">Bit Beats</h2>
      <p>Tap the keys to play a melody.</p>
      <div class="keys">
        {#each notes as note, i}
          <button class:playing={i === activeNote} onclick={() => play(i)}>{note}</button>
        {/each}
      </div>
    {:else if selected === 1}
      <h2 id="detail">Daylight</h2>
      {#each cities as [city, timeZone]}
        <div class="city"><span>{city}</span><time>{now?.toLocaleTimeString('en-US', { timeZone })}</time></div>
      {/each}
    {:else if selected === 5}
      <h2 id="detail">About me</h2>
      {#if data.about.portrait_key}
        <img class="portrait" src={'/media/' + encodeURIComponent(data.about.portrait_key)} alt={data.about.portrait_alt ?? ''} />
      {/if}
      <p>{data.about.intro}</p>
      {#if data.about.extended_text}<p>{data.about.extended_text}</p>{/if}
      <div class="links">
        {#if data.about.footer_contact}
          {@const contact = data.about.footer_contact}
          <a href={contact.includes('@') ? 'mailto:' + contact : contact}>{contact}</a>
        {/if}
        {#each data.about.links as link}
          <a href={link.url} rel="me noreferrer" target="_blank">{link.label} ↗</a>
        {/each}
      </div>
    {:else if selected >= 2}
      {@const photo = photos[selected - 2]}
      <h2 id="detail">{photo.title}</h2>
      <img class="enlarged" src={photo.src} alt={photo.title}/>
    {/if}
  </dialog>
</div>

<style>
  .home {
    --rail: max(4.4vw, (100% - 1260px) / 2);
    --sky: clamp(510px, 41vw, 680px);
    position: relative;
    isolation: isolate;
    background: var(--paper);
    color: var(--ink);
    font-family: var(--sans);
    min-height: 100vh;
    overflow: clip;
  }
  .land {
    position:absolute;
    z-index: -1;
    inset:0 0 auto;
    height: var(--sky);
    background-image: var(--land);
    background-size: 100% 100%;
    image-rendering: pixelated;
  }
  a { color: inherit; text-decoration:none; }
  a:hover, button:hover { color: var(--hover); }
  button { padding: 0; background:none; color:inherit; border:none; }
  :is(a,button):focus-visible { outline-color:var(--violet); }
  footer, .links, .hello, .location, h2, .city { display:flex; align-items:center; }
  footer { padding-inline:var(--pad); justify-content:space-between; }
  .links { overflow-wrap:anywhere; flex-wrap:wrap; gap:20px; color:var(--violet); }
  .portrait { max-width:100%; max-height:30vh; }
  .project-info svg, .location svg {
    height:16px; width:16px; fill:none; stroke:currentColor; stroke-width:1.8;
    stroke-linejoin:round; stroke-linecap:round;
  }
  .hero { height:calc(var(--sky) - var(--header)); display:flex; align-items:center; padding-bottom:48px; }
  .hello { font: 600 18px var(--mono); color: var(--violet); gap: 14px; }
  .hello span { background:currentColor; width:32px; height:2px; }
  h1,h2 { font-family:inherit; color:inherit; font-weight:700; }
  h1 { font-size: clamp(60px, 7vw, 114px); line-height:1.06; letter-spacing:-.055em; margin:12px 0 20px; }
  h1 span { color:var(--violet); }
  .intro p { color:var(--muted); font-size:clamp(18px, 1.48vw, 23px); max-width: 37ch; line-height:1.55; margin-bottom:22px; text-wrap:balance; }
  .location { gap:8px; font: 14px var(--mono); color:var(--muted); }
  .location svg { color:var(--violet); width:18px; height:18px; }
  section { position:relative; padding: 74px var(--pad) 175px; }
  .hero { padding-top:0; }
  .track { position:absolute; bottom:0; height:0; left:var(--rail); right:var(--rail); }
  .transport {
    width:34px; height:34px; transform:translateY(-50%);
    border-radius:50%; display:grid; place-items:center;
    border:1px solid var(--violet); color:var(--violet); background:var(--panel); position:relative; z-index:4;
  }
  .transport:hover { background:var(--border); }
  .transport svg { width:18px; fill:currentColor; }
  h2 { font-size:clamp(30px,3vw,44px); letter-spacing:-.044em; gap:16px; margin: 0 0 30px; }
  h2 svg { width:32px; }
  section h2 { scroll-margin-top:25px; }
  .cards,.gallery { display:grid; grid-template-columns:repeat(2,1fr); gap:clamp(16px,2vw,32px); }
  .project,.gallery button {
    text-align:left; border-radius:16px; overflow:hidden; background:var(--panel);
    border:1px solid var(--border); transition: transform .2s, border-color .2s;
  }
  .project:hover,.gallery button:hover { transform: translateY(-4px); border-color:var(--violet); }
  .project img { display:block; width:100%; aspect-ratio:2.8; image-rendering:pixelated; }
  .project-info { position:relative; display:block; padding:20px 24px 24px; color:var(--muted); font-size:15px; }
  .project-info strong { display:block; color:var(--ink); font-size:22px; margin-bottom:4px; letter-spacing:-.03em; }
  .project-info svg { position:absolute; right:24px; top:27px; color:var(--violet); width:20px; height:20px; }
  .gallery { grid-template-columns:repeat(3,1fr); }
  .gallery img { display:block; width:100%; aspect-ratio:1.3; object-fit:cover; }
  footer { margin:0; border:none; color:var(--muted); font-size:14px; padding-block:48px; }
  dialog { width:min(90vw,640px); border:1px solid #615186; background:var(--panel); border-radius:20px; padding:clamp(22px,4vw,44px); color:var(--ink); }
  dialog:has(.enlarged) { width: min(95vw,1000px); }
  dialog::backdrop { background:#050618cd; backdrop-filter:blur(6px); }
  dialog h2 { padding-right:24px; }
  .close { position:absolute; right:18px; top:16px; width:36px; font-size:28px; }
  .enlarged { display:block; width:100%; max-height:65vh; object-fit:contain; }
  .keys { display:grid; grid-template-columns:repeat(8,1fr); gap:4px; }
  .keys button { background:#f6f5ff; color:#261c39; height:130px; padding-top:72px; border-radius:5px; }
  .keys button:hover,.keys .playing { background:var(--violet); }
  .city { justify-content:space-between; padding-block:14px; border-top:1px solid var(--border); }
  time { color:var(--violet); font:16px var(--mono); }
  @media (max-width: 900px) {
    .home { --rail: 4vw; --sky:480px; }
    .intro p { max-width: 32ch; }
    .land { background-size:110% 100%; background-position:64% center; }
    .projects, .photos { padding-inline: max(var(--pad), var(--rail) + 30px); }
    .project-info { padding:14px 18px 18px; }
    .project-info svg { top:21px; right:17px; }
  }
  @media (max-width: 680px) {
    .home { --rail: max(22px, 5vw); --sky: 605px; --header:72px; }

    .land { height:365px; top:calc(var(--sky) - 365px); background-size:auto 100%; background-position:84% center; mask-image:linear-gradient(transparent,black 26%); }
    .hero { align-items:flex-start; padding-top:40px; }
    .hello { font-size:15px; gap:10px; }
    h1 { font-size:clamp(39px,12.5vw,68px); margin:10px 0 16px; }
    .intro p { font-size:16px; max-width:36ch; margin-bottom:15px; }
    .location { font-size:12px; }
    section { padding-block:65px 125px; }
    .projects, .photos { padding-inline: calc(var(--rail) + 25px); }
    h2 { margin-bottom:22px; gap:12px; }
    h2 svg { width:26px; }
    .cards,.gallery { grid-template-columns:1fr; }
    .project-info { font-size:14px; }
    .project-info strong { font-size:20px; }
    .gallery img { aspect-ratio:1.65; }
    footer { font-size:12px; flex-wrap:wrap; row-gap:16px; }
    footer button { order:1; width:100%; }
  }
  @media(prefers-reduced-motion:reduce) {
    .project,.gallery button { transition:none; }
    .project:hover,.gallery button:hover { transform:none; }
  }
</style>
