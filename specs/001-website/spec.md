# Feature Specification: Mine the Void website

## User scenarios and testing

### P1 · Open and play

A player opens the site at a stable address, sees what the game is, and selects **Play Mine the Void**. The game opens at the same origin without a download. The latest build offers Pulse, Nova, Phase, and Tachyon.

### P1 · Transfer progress

A player exports a JSON save from one build and imports it into another. Tile damage, charge, skills, discovered relics, and camera position are restored. An invalid or unsupported file leaves the active run intact. A valid import prompts before replacing an active run.

### P2 · Return after an update

A player reloads the same play address after a deployment. The saved run is restored from the browser using the stable storage key. The standalone HTML remains available from the offline build.

## Requirements

- FR-001: Provide a responsive landing page with the existing artwork, gameplay information, and a clear play link.
- FR-002: Preserve the existing engine, input controls, mine world, progression, and offline support.
- FR-003: Provide explicit export and import controls. Persist valid imports when browser storage is available.
- FR-004: Keep initial hosting owner-private and retain stable routes and a stable save key across releases.

## Success criteria

- SC-001: From `index.html`, Play opens `play.html` using packaged assets. The player can start mining on desktop and touch.
- SC-002: A round-trip export restores damage, charge, skills, relics, and camera position. Malformed saves leave an existing world intact.
- SC-003: Both the hosted package and standalone player build from GitHub source. A hosted redeployment preserves browser progress.
