# Football service

Private Python service for the portfolio's `/tools/football` screens. The domain code originated in the sibling `football` project. Source is packaged here so deploying the portfolio does not depend on a sibling checkout.

Only Sleeper player projections are registered. Custom player models, ML runtimes and automatic lineup recommendations are omitted. Bets retains its independent statistical baseline.

- API entry point: `football.api:create_app()` (Gunicorn WSGI).
- Durable import worker: `python -m football.jobs`.
- Storage root: required `FOOTBALL_ROOT`, with `data/football.db`, `data/jobs.db` and `raw/nflverse` below it.
- Service credential: required `FOOTBALL_SERVICE_KEY`, shared only with the SvelteKit server.
- MySQL personal profiles/drafts are owned by the portfolio, not this service.
- Every API route requires the service key and a server-derived user context. No local login or static server is provided.

Deployment, import, backup and key rotation: [deployment guide](../../docs/football-deployment.md).

Tests: install `pytest>=8.4,<9`, then run `python -m pytest -q` in this directory. Docker uses `requirements.txt` for the API runtime; `pyproject.toml` / `uv.lock` describe the engine/test environment.

Upstream data attribution: [nflverse](https://github.com/nflverse/nflverse-data), [Sleeper](https://docs.sleeper.com/), [Open-Meteo](https://open-meteo.com/). Sleeper projections use its app feed and may be unavailable independently of its public league API.
