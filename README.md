# Mine the Void

Mine the Void is an endless browser game about launching ricocheting balls into solid fields of AMOLED-black pixels. Hits peel away layers and reveal color. Find hidden treasure, upgrade your shots, and clear every pixel to open the next field.

## Play locally

Download or clone this repository, then open [index.html](index.html) in a modern browser. The game runs on desktop and mobile using HTML, CSS, and JavaScript. No installation or build step is required.

## Controls

| Input | Action |
| --- | --- |
| Click or tap | Fire from the selected point in the current direction |
| Press, drag, and release | Aim and fire from the point where you started |
| W, A, S, D | Move the launch point with the game field focused |
| Left and right arrow keys | Rotate your aim |
| Space | Fire from the current launch point |
| Mouse wheel or on-screen + and − | Adjust the camera zoom |

## How mining works

- Each field starts with 2,160 solid black pixels. A pixel takes one to four hits to clear and changes color as it loses layers. The final hit reveals its permanent color, earns one charge, and lets future balls pass through.
- Every field hides three gold treasure tiles. Clear one to earn an upgrade point. Spend points on ball speed, fire rate, or ball life.
- Balls fade out after 12 seconds by default. Each Ball life upgrade adds six seconds to new shots and to balls already in play.
- The camera pulls back as you mine. Clear all the pixels to advance to the next field with your charge, treasure points, and upgrades.

## Shot types

| Shot | Cost | Effect |
| --- | --- | --- |
| Pulse | Free | Ricochets off solid pixels |
| Nova | 12 charge | Damages the struck pixel and its neighbors |
| Phase | 22 charge | Pierces pixels and removes one layer as it passes |
