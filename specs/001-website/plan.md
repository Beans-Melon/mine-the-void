# Implementation Plan: Mine the Void website

## Summary

Package the existing Deep Excavation game as static HTML, CSS, and JavaScript. The root landing page links to `play.html` on the same origin. Keep the standalone build as a separate output.

## Technical design

- Use the bundled art and fonts. Keep all play assets relative to the website root.
- Use `saveTransfer.js` to serialize the existing versioned engine snapshot and camera view. Reuse the engine restore validator before replacing active game state.
- Retain the current browser storage key for updates. Import and export cover moves between origins, devices, and offline files.
- Build deployable static output into `dist`. Use a stable, owner-private hostname after a successful Sites deployment.

## Verification

Run JavaScript syntax checks, engine tests, save transfer tests, and both build scripts. Check relative assets, then verify browser play and save reload on desktop and touch once the hosted origin is available.
