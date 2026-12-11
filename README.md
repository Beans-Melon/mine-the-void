# Mine the Void

![A luminous cyan ball ricochets through charcoal voxels and exposes neon crystals.](assets/void-key-art.webp)

An endless arcade game about firing neon balls into solid black fields. Peel away pixel layers, reveal a charcoal-gray pattern, and find hidden treasure. The continuous world is 600 × 360 tiles, with 216,000 pixels to clear.

## Play locally

Open [index.html](index.html) in a modern desktop or mobile browser. Scripts, fonts, and artwork are bundled locally. The game uses Canvas 2D and procedural Web Audio with no server, installation, or network connection required.

## Controls

| Input | Action |
| --- | --- |
| Click or tap | Fire from the selected point in the current direction |
| Press, drag, and release | Aim in any direction from the initial press point |
| Hold left click or Space | Fire repeatedly at the current fire rate |
| WASD and left/right arrows | Move the launch point and rotate the aim |
| 1, 2, 3 | Select Pulse, Nova, or Phase |
| Q, E, or right-click | Cycle through affordable shots |
| C | Open or close the Void Codex |
| Tab | Open or close the skill tree. Use arrow keys to navigate it and Enter to activate a button. |
| Mouse wheel, pinch, or + and − | Zoom. Select Map to show the entire world. |
| Shift-drag, middle-drag, or two-finger drag | Pan while zoomed in |

## Mining and progression

- A cleared tile reveals its final shade of gray and earns one charge. Tiles near the center are easier to mine. Tougher tiles and armored vaults appear farther out.
- The world holds 300 treasures. A treasure awards one point, which you can spend on speed, fire rate, or lifespan. The next level costs its level number in points. Each upgrade caps at level 12.
- Balls begin at 450 px/s with a 12-second lifespan and two shots per second. Kinetic improves speed, lifespan, and bounces. Ballistics adds spread, stray projectiles, and faster sustained fire. Arsenal upgrades Nova and Phase. Excavation improves charge, treasure detection, and late-game homing.
- At 98% cleared, wall bounces gently steer balls toward the remaining tiles. The game saves tile damage, treasure progress, charge, skill ranks, and camera position in the current browser. Restarting after mining asks before replacing the saved world.

| Shot | Cost | Effect |
| --- | --- | --- |
| Pulse | Free | Ricochets and strips one layer per impact |
| Nova | 12 charge | Strips one layer from the struck tile and its eight neighbors |
| Phase | 22 charge | Passes through solid tiles and loses 0.35 seconds of life per tile hit |

## Skill tree and saves

Only skills with their prerequisites unlocked can be ranked up. The overlay pauses the world while open. The inspector shows the current effect, the next rank, and the point cost.

Deep Void Battery awards one extra charge per rank on tiles with at least four starting layers. Golden Jackpot adds up to 100 treasures once per world. The added treasures stay in the world after a respec. Their shockwave requires the skill to be active. Saves from the previous upgrade system refund the old ranks as upgrade points.

## Buried elements and the Void Codex

- **Charge Capacitors** hold 20 extra charge. Cyan cracks mark tiles nearing exposure.
- **Volatile Mines** blast a 5 × 5 area. Nearby mines cleared by the blast detonate 60 ms later.
- **Prisms** stay on the surface after clearing. They split Pulse balls at opposing 30° angles with a short cooldown. Harmonic Core also lets Nova balls split once. The simulation supports up to 450 active balls.
- **Encrypted Vaults** have eight six- or eight-layer walls around a core worth two upgrade points.
- **Void Relics** occupy five 2 × 2 clusters at increasing distances from the center. Clear all four quadrants to unlock a passive ability. The Codex shows each discovery and gives hints for the ones still buried.

Relic discoveries persist across restarts. Older saves keep their tile damage, treasure, and skills when the new elements are added.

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
