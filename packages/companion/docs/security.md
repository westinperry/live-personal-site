# Security

## Models from other people

Use only models you made or trust. A model file tells the browser how much memory to set aside and what to draw, so a faulty or malicious file can slow down or crash the page.

`inspectGlb` and `ModelControls` reject files that:

- load anything from another address
- use Draco, Meshopt or KTX2 compression
- contain data after the end of the model
- are larger than 128 MB, or unpack to more than 256 MB of model data
- have more than 10,000 parts or 100,000 animation channels

They do not check everything. A small file can hold a very large texture, for example. If your visitors open their own models:

- Show a model only to the person who opened it, unless you have checked it.
- Call `inspectGlb` before `createGlbCharacter`. `WindingTrail` and `Companion` do not check a model for you.

A model opened from the visitor's device cannot send requests to other addresses.

## Links

`Companion` puts `link.href` on the page as you wrote it. Do not fill it with text from visitors.

## Content Security Policy

The package works under this policy when the page and the model come from the same site:

```
script-src 'self'; style-src 'self'; connect-src 'self' blob:; img-src 'self' blob: data:
```

| Value | Needed for |
| --- | --- |
| `connect-src blob:` | Textures inside a model, and models that a visitor opens. |
| `img-src blob:` | Textures inside a model, in browsers that load them as images. |
| `img-src data:` | A character whose `art` is a `data:` URL. |

If the model is on another host, add that host to `connect-src`. The package does not need `unsafe-inline` or `unsafe-eval`.

The policy blocks `style="..."` attributes in server-rendered HTML. The samples in these docs use them to stay short. Move those styles, such as `position: relative`, into a class.

SvelteKit adds its own inline script, which its [`csp` setting](https://svelte.dev/docs/kit/configuration) covers.
