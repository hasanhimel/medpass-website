# medpass-website

Website for [MedPass](https://github.com/hasanhimel/medpass), an open-source medication records backend that blocks double doses, flags missed ones, and catches caregiver notes that disagree with the record.

> Portfolio project with made-up data. MedPass is not a medical device and must not be used for real patient care. All interactive demos on the site run as browser simulations mirroring the backend rules.

## Stack

Plain static HTML, CSS, and ES modules JavaScript — no build step and no runtime framework dependencies.

- `index.html` — Page structure, diagrams, API reference, verification notes, and interactive simulation workbench
- `styles/` — Design tokens (`base.css`), adaptive layout & responsive tables (`layout.css`), and workbench styles (`simulators.css`)
- `scripts/medpass-engine.js` — Client-side port of MedPass's rules (`DayChart.java`, `DoseService.java`, `RuleNoteReader.java`, `NoteChecker.java`, `SecurityConfig.java`, and `application.yml` defaults: `Asia/Dhaka`, 60m early window, 60m late window)
- `scripts/main.js` — Adaptive popover navigation, accessible tabs, and interactive simulations
- `assets/` — Custom SVG architectural diagrams and favicon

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
