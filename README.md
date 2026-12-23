# medpass-website

Website for [MedPass](https://github.com/hasanhimel/medpass), an open-source medication records backend that blocks double doses, flags missed ones, and catches caregiver notes that disagree with the record.

> Portfolio project with made-up data. MedPass is not a medical device and must not be used for real patient care. All interactive demos on the site run as browser simulations mirroring the backend rules.

## Stack

Plain static HTML, CSS, and ES modules JavaScript — no build step and no runtime framework dependencies.

- `index.html` — Eight-section shift handover opening, interactive simulations, architecture source excerpts, verification & honest limits, REST API reference, and local quick start
- `styles/` — Self-hosted `Public Sans` (`font.css` + `OFL.txt`), adaptive popover menu (`menu.css`), design tokens (`base.css`), track opening & asymmetric layout (`layout.css`), and interactive simulation instruments (`simulators.css`)
- `scripts/medpass-engine.js` — Client-side port of MedPass's rules (`DayChart.java`, `DoseService.java`, `RuleNoteReader.java`, `NoteChecker.java`, `SecurityConfig.java`, and `application.yml` defaults: `Asia/Dhaka`, 60m early window, 60m late window)
- `scripts/main.js` — Shift handover timeline scrubber and interactive simulations
- `scripts/menu.js` — Adaptive direct-link navigation folding on narrow viewports
- `assets/favicon.svg` — Site icon
- `.agents/skills/` — Installed design and audit skills (`design-taste-frontend`, `impeccable`, `web-design-guidelines`) with their upstream license files (excluded from static deploys via `.vercelignore`)

## Run locally

Serve the repository root with any static file server (ES modules require HTTP rather than `file://`):

```bash
python3 -m http.server 8000
```

Or with Node.js:

```bash
npx serve .
```

Then open `http://localhost:8000` (or the port shown by `serve`).

## License

[MIT](https://github.com/hasanhimel/medpass/blob/main/LICENSE) © Himel Hasan
