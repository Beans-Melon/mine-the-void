# Mine the Void

![A luminous cyan ball ricochets through charcoal voxels and exposes neon crystals.](assets/void-key-art.webp)

An endless arcade game about firing neon balls into solid black fields. Peel away pixel layers, reveal neon artwork, and find hidden treasure. The continuous world is 600 × 360 tiles, with 216,000 pixels to clear.

## Play locally

Open [index.html](index.html) for the website or [play.html](play.html) to launch the game directly. Scripts, fonts, and artwork are bundled locally. The game uses Canvas 2D and procedural Web Audio with no server, installation, or network connection required.

## Move a save

Open the version with your progress and choose **Export save**. In the destination build, select **Import save** and choose the JSON file. Older versions without an export button need the updated standalone HTML at the original local path, where the browser allows local-file storage.

## Controls

| Input | Action |
| --- | --- |
| Click or tap | Fire from the selected point in the current direction |
| Press, drag, and release | Aim in any direction from the initial press point |
| Hold left click or Space | Fire repeatedly at the current fire rate |
| WASD and left/right arrows | Move the launch point and rotate the aim |
| 1, 2, 3, 4 | Select Pulse, Nova, Phase, or Tachyon |
| Q, E, or right-click | Cycle through affordable shots |
| C | Open or close the Void Codex |
| Tab | Open the Skill Web. Use the arrow keys to select a skill, Enter to buy a rank, and Esc to close. |
| Mouse wheel, pinch, or + and − | Zoom. Select Map to show the entire world. |
| Shift-drag, middle-drag, or two-finger drag | Pan while zoomed in |

## Mining and progression

- Standard tiles have 20 HP and shift from black through indigo and violet toward cyan as they take damage. Each 10 HP of actual damage earns one charge. Each cleared tile earns another charge and reveals the underlying artwork.
- The world starts with 300 regular treasures and 33 double-value vault cores. Spend treasure points in the skill tree.
- Balls begin at 450 px/s with a 12-second lifespan and two shots per second. Kinetic improves speed, lifespan, and bounces. Ballistics adds spread, stray projectiles, and faster sustained fire. Arsenal upgrades Nova and Phase. Excavation improves charge, treasure detection, and late-game homing.
- At 98% cleared, wall bounces gently steer balls toward the remaining tiles. The game saves tile damage, treasure progress, charge, skill ranks, and camera position in the current browser. Restarting after mining asks before replacing the saved world.

| Shot | Cost | Effect |
| --- | --- | --- |
| Pulse | Free | Ricochets for 2 HP per impact |
| Nova | 12 charge | Deals 6 HP to the struck tile and 4 HP to each neighbor |
| Phase | 22 charge | Pierces for 5 HP per tile and loses 0.35 seconds of life per hit |
| Tachyon | Free | Ricochets at 3.2× Pulse speed, dealing 0.5 HP per hit |

## Skill Web and saves

The radial Skill Web has 160 skills across eight constellations. Drag to pan, scroll or pinch to zoom, and use the constellation tabs to jump. Search by skill or constellation, or enable Affordable only. Select a node to see its requirements, rank effects, and cost. Shift-click or use Buy max to buy all affordable ranks. The world pauses while the web is open.

Tier 3 bridges open paths between constellations. Standard prices rise by rank, capstones cost 15 points, and uncapped Prestige starts at 10 points with a 3-point increase per rank. Reset Void refunds exactly what you paid, including purchases from older saves.

Deep Void Battery awards one extra charge on tiles starting above 20 HP. Golden Jackpot adds up to 100 treasures once per world. The added treasures stay in the world after a respec. Their shockwave requires the skill to be active. Saves from the previous upgrade system refund the old ranks as upgrade points.

## Buried elements and the Void Codex

- **Charge Capacitors** hold 20 extra charge. Cyan cracks mark tiles nearing exposure.
- **Volatile Mines** blast a 5 × 5 area. Nearby mines cleared by the blast detonate 60 ms later.
- **Prisms** stay on the surface after clearing. They split Pulse balls at opposing 30° angles with a short cooldown. Harmonic Core also lets Nova balls split once. Automatic spawns stop at 200 total active and queued balls. At that limit, a spawn grants an existing ball +1 HP damage on its next hit. Player shots can use up to 280 slots. At 280, the shot replaces the shortest-lived Pulse first, then another automatic ball or the shortest-lived player special if needed.
- **Encrypted Vaults** have eight walls with 35–50 HP around a core worth two upgrade points.
- **Void Relics** occupy five 2 × 2 clusters at increasing distances from the center. Clear all four quadrants to unlock a passive ability. The Codex shows each discovery and gives hints for the ones still buried.

Relic discoveries persist across restarts. Older saves preserve cleared tiles, treasure, and skills. Partially mined tiles keep approximately the same percentage of damage when health is converted to half-HP units.

## Build and verify

Use Node.js 18 or later for the optional standalone build and engine checks.

```sh
node scripts/build-site.mjs dist
node scripts/build-offline.mjs "scratch/Mine the Void.html"
node --check skillTree.js
node --check skillMenu.js
node --check buried.js
node --check codexMenu.js
node --check engine.js
node --check audio.js
node --check game.js
node --check saveTransfer.js
node --test tests/*.test.cjs
```

The build produces one HTML file containing the game and both fonts. Offline file-based saves depend on whether the browser lets local files use local storage. Font licenses are included in [fonts/](fonts/).
