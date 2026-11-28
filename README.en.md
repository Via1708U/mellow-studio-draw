# Mellow Studio · 慢慢画室

A gentle digital space for collage, drawing, mandala and tangle-inspired practice. Designed for desktop, tablet and mobile browsers, with a pastel paper palette and quiet interaction motion.

**Private repository for backup and invited collaboration. No project-wide open-source license has been granted.**

[中文完整说明](README.md)

![Studio home](docs/images/home.png)

## Features

- Draggable collage desk; image import, local background removal and manual edge repair.
- Text formatting, layers, drawing presets, symmetry, undo and redo.
- Eight mandala and eight tangle designs, each with three variants.
- Guided exercises, first-use tour and replay from settings.
- Local project library; PNG/JPG and editable `.mellow` exports.
- Account sign-up, sign-in and sign-out with Supabase Auth (email + password); the library and studio require a signed-in session.
- Synthesized rain, ocean and mellow music; volume and sleep timer.
- Reduced-motion support and gentle interface transitions.

## Run locally

From the repository root, with Python 3 installed:

```sh
python3 -m http.server 4173 --bind 127.0.0.1 --directory dist
```

Open <http://127.0.0.1:4173>. The app is fully static and needs no build step or custom backend. Sign-in uses Supabase Auth: create a Supabase project, then put its Project URL and anon key into `dist/supabase-config.js` (see [deployment](docs/DEPLOYMENT.md)). Without that configuration, public pages still work and the login page reports that Supabase is not configured.

## Limits and data

Projects live in browser IndexedDB, not in this repository. Export `.mellow` files separately for backup or device transfer. Changing origin or clearing browser data can make projects unavailable. First use of background removal loads the bundled U²-NetP model and ONNX runtime.

Accounts only control access and are hosted by Supabase Auth: the project stores the email, the password hash and an optional display name, while images and projects remain in the current browser. There is no password-reset UI or third-party sign-in; email confirmation is controlled by the Supabase project settings. GitHub Pages can host the whole app, including login, because the browser talks to Supabase directly.

Live AI image generation is not connected. Brushes use a fixed user-selected width, not actual stylus pressure. Offline support depends on previously cached resources. Device compatibility has not been exhaustively tested. This is a standalone web app, not a published component library or a clinical treatment service.

See [development](docs/DEVELOPMENT.md), [deployment](docs/DEPLOYMENT.md), [contributing](CONTRIBUTING.md), [rights](RIGHTS.md) and [third-party notices](dist/THIRD_PARTY.md). Some art assets were generated with an image-generation tool; audio is procedurally synthesized.
