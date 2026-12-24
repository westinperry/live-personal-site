<script lang="ts">
  let { contact, links }: {
    contact?: string;
    links: { label: string; url: string }[];
  } = $props();
  const email = $derived(contact?.replace(/^mailto:/i, ''));
</script>

<div class="postcard">
  <div class="stamp" aria-hidden="true">
    <svg viewBox="0 0 58 32" fill="none" stroke="currentColor" stroke-width="1.2">
      <circle cx="41" cy="16" r="14"/>
      <circle cx="41" cy="16" r="11"/>
      <path d="M2 10q6-4 12 0t12 0t12 0M2 16q6-4 12 0t12 0t12 0M2 22q6-4 12 0t12 0t12 0"/>
    </svg>
  </div>
  <strong>Say hello!</strong>
  <p>I’d love to hear what you’re working on or see a photo you’re proud of.</p>
  <div class="links">
    {#if contact && /^https?:\/\//i.test(contact)}
      <a href={contact} target="_blank" rel="noreferrer">Get in touch ↗</a>
    {:else if email}
      <a href={'mailto:' + email}>{email}</a>
    {/if}
    {#each links as link}
      {#if link.url !== contact}
        <a href={link.url} target="_blank" rel="me noreferrer">{link.label} ↗</a>
      {/if}
    {/each}
  </div>
</div>

<style>
  .postcard {
    padding:clamp(20px,3vw,40px); border-radius:16px; background:var(--panel);
    border:1px solid var(--border); display:flow-root;
  }
  strong { font-size:clamp(22px,2vw,28px); letter-spacing:-.03em; }
  p { margin:4px 0 20px; color:var(--muted); text-wrap:balance; }
  .links { display:flex; flex-wrap:wrap; gap:12px 24px; }
  a { font-weight:600; color:var(--violet); overflow-wrap:anywhere; text-decoration:none; padding-block:5px; }
  a:hover { color:var(--hover); text-decoration:underline; }
  .stamp {
    float:right; position:relative; width:clamp(88px,11vw,136px); aspect-ratio:1.18;
    margin:8px 8px 12px 12%; transform:rotate(8deg); image-rendering:pixelated;
    border:6px solid #fff0cd; outline:5px dashed #fff0cd;
    background-image:var(--land);
    background-position:83% center;
    background-size:auto 100%;
    filter:drop-shadow(1px 3px 1px #160c3233);
  }
  .stamp svg { position:absolute; width:132%; left:-89%; top:32%; transform:rotate(-19deg); color:var(--ink); opacity:.5; }
  @media(max-width:680px) {
    .stamp { width:54px; margin:0 0 15px 8px; border-width:3px; outline-width:3px; }
    .stamp svg { width:100%; left:-52%; top:50%; }
    p { clear:both; }
    .postcard { font-size:14px; }
    .links { gap:4px 18px; }
  }
</style>
