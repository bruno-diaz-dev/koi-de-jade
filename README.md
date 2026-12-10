# Koi de Jade

A free slot machine simulator built with PixiJS v7. It has five reels, three
rows and 20 paylines. The coin bonus plays on an extended screen that grows
from three to six rows. Three pots above the reels fill up with gems, and when
they open they add extra respins, a multiplier or a second screen.

> **Entertainment only.** Amounts are shown in Mexican pesos so the game
> feels like a real machine, but the money is fictitious and the balance can be
> refilled for free. There are no real bets, no purchases and no money prizes.
> Nothing in the game can be bought, sold or redeemed.

The theme, symbols, artwork and sounds are original: a moonlit koi pond with
pagodas, willows, cherry blossoms, sky lanterns and three porcelain pots. All
of it is generated in code, so the game needs no image or audio files. The
artwork is drawn on 2D canvases at start-up, and the sound effects and music
are synthesised with Web Audio. The two typefaces, Cinzel and Barlow
Condensed, are embedded in `css/fonts.css`.

The screen is laid out like a cabinet: the logo, the four jackpots and the
three pots above the reels, and a console docked at the bottom with the
balance, the bet, the spin button and the win display. The tool buttons sit in
the top right corner.

## Running it

Open `index.html` in a browser. Everything is local (PixiJS is vendored in
`vendor/`), so it works offline and from `file://`. It can also be served over
http:

```sh
python -m http.server 8000
# then open http://localhost:8000
```

The game needs WebGL. If the browser cannot start it, a message says so.

A start screen explains the features. Pressing **JUGAR** closes it and starts
the music, because browsers only allow audio after a user gesture.

## How to play

| Control | Action |
|---|---|
| **GIRAR** or the Space bar | Spin. While the reels spin, stop them at once. During a celebration, skip it. |
| **TURBO** | Faster spins and celebrations. |
| **AUTO** | 10, 25, 50 or 100 automatic spins. Press AUTO or GIRAR again to stop. |
| **Denominación** | Value of one credit: 5¢, 10¢, 25¢, 50¢ or $1. |
| **−** / **+** | Credits per spin: 50, 100, 150, 200, 250 or 500, over 20 lines. |
| **Recargar** | Adds $2,000.00 to the balance, for free. |
| **Probar funciones** | Forces the next spin to start the coin bonus (see below). |
| **Pagos** | Paytable: symbol pays for the current bet, the pots, the bonus rules, jackpots and the 20 line diagrams. |
| Note button | Music on or off. The choice is remembered. |
| Speaker button | Sound effects on or off. The choice is remembered. |
| Frame button | Full screen. |
| Click or tap the board | Stop the reels or skip a celebration. |

### Features

- **WILD** appears on reels 2 to 4 and substitutes for every symbol except the
  coin. Five WILDs on a line pay their own prize.
- **Moneda de la Fortuna (coin).** Each coin shows a credit value (1× to 15×
  the total bet) or a jackpot label: MINI, MINOR or MAJOR. Six or more coins
  anywhere on the board start the **coin bonus**.
- **The three pots.** In the base game a coin can carry a jade, ruby or
  sapphire gem. The gem flies into the pot of its colour and fills it by one;
  each pot holds 30 gems. When the coin bonus starts, each pot may open. The
  fuller it is, the likelier it opens, and a full pot always opens. An open pot
  empties; a closed one keeps its gems for the next bonus. More than one pot
  can open, including all three.
  - **Olla de Jade: extra respins.** The bonus starts with 5 respins instead
    of 3, and every new coin resets them to 5.
  - **Olla Roja: multiplier.** The whole bonus prize is multiplied by ×2, ×3
    or ×5. A roulette on the pot picks the value.
  - **Olla Azul: double screen.** A second screen unfolds next to the first,
    or below it on a phone, with a copy of the starting coins. It plays its own
    respins and unlocks its own rows.
- **Coin bonus on an extended screen:**
  - the board becomes the bottom three rows of a 5 × 6 screen; the coins that
    started the bonus lock, and the top three rows are sealed;
  - there are 3 respins, and each new coin locks and resets them;
  - 10, 14 and 19 coins on a screen break the seals over rows 4, 5 and 6. Each
    row that opens also resets the respins;
  - the bonus ends when every screen runs out of respins or fills all 30
    cells. Every coin is then collected, and filling all 30 cells of a screen
    adds the GRAND to that screen;
  - with two screens, each screen's total flies into the bonus total, and then
    the red pot's multiplier, if it opened, multiplies it.

### Testing the features

The **Probar funciones** menu in the top bar forces the next spin to land 6 or
7 coins and start the coin bonus:

- **Bono de monedas**: the pots open or stay closed according to their level,
  as in normal play.
- **Bono + Olla de Jade**, **Bono + Olla Roja**, **Bono + Olla Azul**: that
  pot opens.
- **Bono con las tres ollas**: all three pots open.

Forced spins cost a normal bet and are labelled as test spins. They are not
part of the RTP measurement.

The browser console also exposes `window.KoiDeJade` (`game`, `reels`, `pots`,
`playRound`, `startAuto`, `quickStop`, `closeSplash`) for manual testing.

## Game states

| State | Meaning |
|---|---|
| `IDLE` | Waiting for a spin. Bet, denomination, refill and test spins are available. |
| `SPINNING` | The reels are spinning. GIRAR or Space stops them. |
| `PAYOUT` | Gems drop into the pots, and wins are shown and credited. |
| `BONUS` | The pots decide and the coin bonus is running. |

The state is not shown on screen; it drives which controls are enabled.

## Money and bets

The balance starts at $2,000.00. Every amount is stored in whole centavos and
shown with the `es-MX` peso format (`$2,050.00`).

As on a real machine, a spin costs a number of credits and each credit is worth
the chosen denomination:

| Denomination | Cheapest spin (50 credits) | Dearest spin (500 credits) |
|---|---|---|
| 5¢ | $2.50 | $25.00 |
| 10¢ | $5.00 | $50.00 |
| 25¢ | $12.50 | $125.00 |
| 50¢ | $25.00 | $250.00 |
| $1 | $50.00 | $500.00 |

The bet is split over the 20 lines. Every `PAYTABLE` value is even, which keeps
every line pay a whole number of centavos. The denomination and the credits can
only change between spins.

The pot levels do not depend on the bet. Gems collected at one bet still count
after the bet changes.

## Mathematics

Every outcome is decided by `js/engine.js` before the reels move; the
animation only presents it. Play uses `crypto.getRandomValues`.
`tools/simulate.js` runs the same engine with a seeded generator and carries
the pot levels from spin to spin, as in play, so the simulated RTP is the RTP
of the game on screen.

```sh
node tools/simulate.js 3000000 7
```

With the current configuration (3,000,000 spins, seed 7):

| Measure | Value |
|---|---|
| Simulated RTP | 96.72% |
| Base game lines | 56.47% |
| Coin bonus | 40.24% |
| Hit frequency | 26.60% of spins |
| Coin bonus | 1 in 149 spins, 60.1× the total bet on average |
| Bonus with no pot open | 45.5% of bonuses, 28.4× on average |
| One, two or three pots open | 35.8%, 14.3% and 4.5% of bonuses |
| Each pot opens | about 26% of bonuses |
| Red pot multiplier | ×2 66%, ×3 26%, ×5 8% |
| Rows reached per screen | 3 rows 66.0%, 4 rows 18.4%, 5 rows 8.4%, 6 rows 7.3% |
| Full screen (GRAND) | 1 in 125,000 spins |
| Largest win | 3,513× the total bet |

Neither the bet nor the denomination changes the RTP, because every pay scales
with the bet.

### Tuning

Every parameter lives in `js/config.js`. Run the simulator again after each
change.

| Parameter | Effect |
|---|---|
| `PAYTABLE` | Line pays, in multiples of the line bet. Raising them raises the base game RTP. Keep them even so line pays stay in whole centavos. |
| `BASE_WEIGHTS` | Chance of each symbol in each cell, per reel. More high symbols or WILDs pay more; a higher `COIN` weight makes the bonus more frequent. |
| `COIN.values` | Coin values (multiples of the total bet) and their weights, including the jackpot coins. |
| `COIN.colors` | Chance that a base game coin carries a jade, ruby or sapphire gem. Higher values fill the pots faster. |
| `POTS.capacity` | Gems that fill a pot (30). |
| `POTS.base`, `POTS.curve` | Chance that a pot opens: `base + (1 − base) × (level / capacity)^curve`. |
| `POTS.multipliers` | Red pot multipliers and their weights. |
| `BONUS.trigger` | Coins needed to start the bonus (6). |
| `BONUS.respins`, `BONUS.extraRespins` | Respins granted and restored by each new coin (3), or with the jade pot open (5). |
| `BONUS.rows`, `BONUS.startRows`, `BONUS.unlock` | Size of the extended screen, rows open at the start, and the coins that unlock each further row (10, 14, 19). |
| `BONUS.respinChance` | Chance that an empty open cell lands a coin on a respin. The strongest lever for bonus RTP and full screens. |
| `JACKPOTS` | MINI, MINOR, MAJOR and GRAND, in multiples of the total bet. |
| `DEMO` | Starting balance and refill (in centavos), denominations, credits per spin, auto spin counts and the big win threshold. |

## Project structure

| Path | Contents |
|---|---|
| `index.html` | Page, console, start screen and paytable dialog. |
| `css/styles.css` | Layout, console and the responsive rules for mobile and desktop. |
| `css/fonts.css` | Cinzel and Barlow Condensed (Latin subset), embedded as data URLs so they also load from `file://`. |
| `js/config.js` | Symbols, pays, weights, coins, pots, the bonus, jackpots, paylines, denominations and bets. |
| `js/engine.js` | Pure game logic shared by the browser and the simulator: spins, line pays, gems, pot openings and the extended-screen bonus. |
| `js/art.js` | Procedural artwork drawn on 2D canvases: symbols, coins and gems, the jade, red and blue porcelain pots with their heaps of coins, the seals, the night sky, the pond with pagodas, willows and cherry blossoms, swimming koi, lanterns, frame, reel drums, plaques and logo. |
| `js/audio.js` | Web Audio sound effects and generative music (base and bonus moods), with reverb, delay and ducking. |
| `js/game.js` | PixiJS scene, reels, particles, gems flying into the pots, the pot ceremony, the extended and double screens, win presentation, start screen, state machine and input. |
| `tools/simulate.js` | RTP simulator (Node.js). |
| `vendor/pixi.min.js` | PixiJS 7.4.2 (MIT licence, see `vendor/PIXI-LICENSE.txt`). |
| `vendor/fonts/` | SIL Open Font License texts for Cinzel and Barlow Condensed. |
