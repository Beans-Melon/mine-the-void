# Mine the Void

**[▶ Play in your browser](https://mine-the-void.vlmilan24.workers.dev/play.html)** · [Official website](https://mine-the-void.vlmilan24.workers.dev/) · [Controls](https://mine-the-void.vlmilan24.workers.dev/#controls)

An arcade mining game by **CodeLineCore**. Choose your first tile anywhere. After that, launch and place turrets only on cleared tiles. Carve a tunnel, bank a shot into buried gold, and put turrets to work in the pockets you open.

[![A cyan ball ricochets through dark voxels and exposes neon crystals.](assets/void-key-art.webp)](https://mine-the-void.vlmilan24.workers.dev/play.html)

## Your first run

1. **Start with Pulse.** Tap to fire, drag to aim, or hold to keep shooting. Pulse earns one Charge per ordinary tile it breaks. Tachyon costs 5 Charge per shot.
2. **Spend Charge where it counts.** Use Nova against a dense pocket or Phase to cut a route through solid rock.
3. **Place your first turret.** Choose Turrets, then tap the map. Tap the turret again to remove it. Your second slot unlocks at 500 cleared tiles.
4. **Spend gold in the Skill Web.** Pick a skill and check the lower-tier requirements. Reset Void refunds your points so you can try another build.

[![Pulse banks off walls, Nova blasts pockets, Phase cuts tunnels, and Tachyon skims tight corners.](https://mine-the-void.vlmilan24.workers.dev/assets/shot-guide.png)](https://mine-the-void.vlmilan24.workers.dev/#arsenal)

## Explore the live game

| Feature | How it works |
| --- | --- |
| Continuous world | Clear 216,000 tiles across a single 600 × 360 map. Zoom out to find untouched pockets. |
| 32 skills | Build around Kinetic, Ballistics, Arsenal, or Excavation. Kinetic includes Juggernaut Overdrive and Infinite Momentum. |
| Up to 8 turrets | Unlock more slots as you mine. Each turret sweeps its aim and fires automatically. |
| 5 relics | Excavate all four pieces of a relic to unlock its passive effect in the Void Codex. |
| Secret vaults | Break through armored walls to reach gold cores. Rare cores pay four upgrade points. |

## Live controls

| Input | Action |
| --- | --- |
| Tap, click or Space | Fire from the launch point |
| Drag and release | Aim in any direction |
| Hold | Fire repeatedly |
| 1–4 | Pulse, Nova, Phase, Tachyon |
| Q / E or right-click | Cycle available shots |
| T or Turrets | Toggle turret placement |
| Tab / C | Open the Skill Web or Void Codex |
| Wheel or pinch | Zoom |
| Shift-drag or two-finger drag | Pan |
| Map | Fit the entire world on screen |

Progress saves in your browser. Use **Export save** before switching devices, then **Import save** on the other device.

## Run the repository version

The public game is deployed separately. For the latest features, [play the live version](https://mine-the-void.vlmilan24.workers.dev/play.html). To run this branch locally, open [index.html](index.html) in a modern browser. The game bundles its fonts and artwork and generates sound with Web Audio.

## Build and verify

Use Node.js 18 or later for the optional standalone build and engine checks.

```sh
node scripts/build-offline.mjs "scratch/Mine the Void.html"
node --check skillTree.js
node --check skillMenu.js
node --check buried.js
node --check codexMenu.js
node --check engine.js
node --check audio.js
node --check game.js
node --test tests/engine.test.cjs
```

The build produces one HTML file containing the game and both fonts. Offline file-based saves depend on whether the browser lets local files use local storage. Font licenses are included in [fonts/](fonts/).
