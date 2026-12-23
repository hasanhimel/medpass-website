# medpass-website

Minimal website for [MedPass](https://github.com/hasanhimel/medpass), an open-source medication records backend that blocks double doses, flags missed ones, and checks caregiver notes for nurse approval.

> Portfolio project with made-up data. MedPass is not a medical device and must not be used for real patient care. Interactive demos run as browser simulations.

## Structure

Plain static HTML, CSS, and ES modules JavaScript — no build step and no runtime framework dependencies.

- `index.html` — Single-screen landing page with ambient dappled-light canvas
- `demo.html` & `scripts/demo.js` — Interactive browser simulations (`medpass-engine.js`)
- `how-it-works.html` — Architecture, PostgreSQL double-dose guard, 50-note benchmark, tests, and quick start
- `api.html` — REST endpoints, role permissions, and environment variables
- `limits.html` — Known limits and portfolio disclaimer
- `styles/fonts.css`, `styles/site.css`, `styles/demo.css` — Self-hosted `Newsreader`, `Geist`, and `Geist Mono` variable fonts (`assets/fonts/`) and light/dark palette
- `scripts/ambient-light.js` — Lightweight hatched canvas backdrop
- `scripts/medpass-engine.js` — Browser port of MedPass backend rules
- `.agents/skills/` — Installed design/audit skills (`design-taste-frontend`, `impeccable`, `web-design-guidelines`), excluded from static Vercel deploys via `.vercelignore`

## Run locally

```bash
python3 -m http.server 8000
```

## License

[MIT](https://github.com/hasanhimel/medpass/blob/main/LICENSE) © Himel Hasan
