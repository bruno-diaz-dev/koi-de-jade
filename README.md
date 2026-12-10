# Koi de Jade

A free slot machine simulator built with PixiJS v7. It has five reels, three
rows and 20 paylines. The coin bonus plays on an extended screen that grows
from three to six rows. Three pots above the reels fill up with coloured coins, and
a full pot starts the bonus with extra spins, multiplier cells or a second
screen. Three Moon Gates award free games.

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
| **AUTO** | 10, 25, 50 or 100 automatic spins, or **Hasta una función**, which spins with no limit and stops by itself when a feature starts. Press AUTO or GIRAR again to stop. |
| **Denominación** | Value of one credit: 5¢, 10¢, 25¢, 50¢ or $1. |
| **−** / **+** | Credits per spin: 50, 100, 150, 200, 250 or 500, over 20 lines. |
| **Recargar** | Adds $2,000.00 to the balance, for free. |
| **Probar funciones** | Forces the next spin to start the free games, the coin bonus or a full pot (see below). |
| **Pagos** | Paytable: symbol pays for the current bet, the free games, the pots, the bonus rules, jackpots and the 20 line diagrams. |
| Note button | Music on or off. The choice is remembered. |
| Speaker button | Sound effects on or off. The choice is remembered. |
| Frame button | Full screen. |
| Click or tap the board | Stop the reels or skip a celebration. |

### Features

- **WILD** appears on reels 2 to 4 and substitutes for every symbol except the
  coin and the Moon Gate. Five WILDs on a line pay their own prize.
- **Puerta de la Luna (Moon Gate, the scatter).** At most one lands on each
  reel. Three, four or five anywhere pay 2×, 10× or 50× the total bet and
  award 8, 12 or 20 **free games**.
- **Free games** are played at the bet that won them and cost nothing:
  - their reels land more coins, and about a quarter of the coins are
    coloured, so the pots fill much faster;
  - line pays are doubled (×2);
  - three or more Moon Gates during free games add the same number of free
    games again;
  - the coin bonus can start during free games, and the free games resume
    after it;
  - a counter replaces the logo while they run, and a summary shows the total
    at the end.
- **Moneda de la Fortuna (coin).** Each coin shows a credit value (1× to 15×
  the total bet) or a jackpot label: MINI, MINOR or MAJOR. Six or more coins
  anywhere on the board start the **coin bonus**.
- **The three pots.** Most coins are gold, but some are jade, red or blue, the
  colour of a pot. When a coloured coin lands, its coloured disc flies into the
  pot of its colour and fills it by one, and a gold coin with the same value
  stays on the board. Each pot holds 40 coins. The pot shows how full it is
  with no numbers: it gulps every coin that drops in, its heap of coins
  rises out of the mouth, and it grows in four steps. Three quarters full,
  it trembles, glows and spills a coin now and then.
  - **A full pot starts the coin bonus** with its feature, and then empties.
    If there are fewer than 6 coins on the board, the pot tips over and pours
    gold coins until there are 6. Two or three pots that fill on the same spin
    combine their features in one bonus.
  - **Olla de Jade: extra spins.** The bonus brings 3 reserve spins, shown as
    gold lamps next to the respin lamps. When the 3 respins run out, a reserve
    spin is played instead, announced on screen and by a voice as
    **EXTRA SPIN**. If a coin lands on it, the respins return to 3.
  - **Olla Roja: multiplier cells.** Two empty cells of each screen carry a
    multiplier token: ×2, ×3, ×4, ×5 or ×10. A coin that lands on one is worth
    its prize times the multiplier and keeps a ×N badge. The token then jumps
    to another empty open cell with a new value. Multiplier cells land a coin
    more often than plain cells.
  - **Olla Azul: double screen.** A second screen unfolds next to the first,
    or below it on a phone, with a copy of the starting coins. It plays its own
    respins and unlocks its own rows.
- **Coin bonus on an extended screen:**
  - the board becomes the bottom three rows of a 5 × 6 screen; the coins that
    started the bonus lock, and the top three rows are sealed;
  - there are 3 respins, and each new coin locks and resets them;
  - every empty open cell spins like a small reel, with blanks and coins
    showing their values passing through it, and the cells stop column by
    column. A clack and a flash of the screen's edge mark the end of every
    respin, also in turbo;
  - 10, 14 and 19 coins on a screen break the seals over rows 4, 5 and 6. Each
    seal counts down the coins still missing to open it ("FALTAN 3 MONEDAS")
    and updates with a flash every time new coins land. Each row that opens
    also resets the respins;
  - the bonus ends when every screen runs out of respins and extra spins or
    fills all 30 cells. Every coin is then collected, and filling all 30 cells
    of a screen adds the GRAND to that screen;
  - with two screens, each screen's total flies into the bonus total.
- **Jackpot cinematic.** Every jackpot that is collected takes over the
  screen: the lights go down over a drum roll, then its plaque slams in with
  the announcer ("Major jackpot!"), rays, fireworks and a rain of coins while
  the prize counts up. Each level lasts longer and makes more noise than the
  one below. The GRAND adds a fanfare with gongs, colour flashes, shock waves,
  non-stop fireworks and a crowd cheer. A click skips it.

The announcer's voice is a set of recorded clips in `js/voice.js`: "Extra
spin!", "Extra spins!", "Multipliers!", "Double screen!", "Free games!" and
"More free games!", and "Mini jackpot!", "Minor jackpot!", "Major jackpot!"
and "Grand jackpot!". They were generated with the Microsoft neural voice
`en-US-GuyNeural`, slightly faster and higher than normal, and are embedded
as base64 MP3 so they also play from a local file. They play over a crowd
cheer with a presence boost, a short echo and the hall reverb, and follow the
sound effects switch. Any other text, or a browser that cannot decode the
clips, falls back to the browser's speech synthesis.

During free games each game starts with the counter jumping and ends with a
clack, and turbo keeps a short pause between games so each one can be told
apart.

### Testing the features

The **Probar funciones** menu in the top bar forces the next spin:

- **Giros gratis**: three Moon Gates land and the free games start.
- **Bono de monedas**: 6 or 7 coins land and start the coin bonus; the pots
  keep their level.
- **Llenar la Olla de Jade**, **Llenar la Olla Roja**, **Llenar la Olla
  Azul**: that pot is one coin from full and a coin of its colour lands, so it
  fills and starts the bonus with its feature.
- **Llenar las tres ollas**: one coin of each colour fills all three pots.

Forcing a feature costs a multiple of the total bet, set in
`DEMO.forceCost`, and each button shows its price for the current bet. With
the cheapest bet ($2.50):

| Forced feature | Price |
|---|---|
| Giros gratis | 50 × bet ($125.00) |
| Bono de monedas | 40 × bet ($100.00) |
| Llenar una olla (any of the three) | 60 × bet ($150.00) |
| Llenar las tres ollas | 80 × bet ($200.00) |

Forced spins are labelled as test spins and are not part of the RTP
measurement.

The same menu also has **Ver jackpot MAJOR** and **Ver jackpot GRAND**, which
play the jackpot cinematic on its own. They cost and pay nothing.

The browser console also exposes `window.KoiDeJade` (`game`, `reels`, `pots`,
`playRound`, `startAuto`, `quickStop`, `closeSplash`, `previewJackpot`) for manual testing.

## Game states

| State | Meaning |
|---|---|
| `IDLE` | Waiting for a spin. Bet, denomination, refill and test spins are available. |
| `SPINNING` | The reels are spinning. GIRAR or Space stops them. |
| `PAYOUT` | Coloured coins drop into the pots, and wins are shown and credited. |
| `BONUS` | A full pot is celebrated, the coin bonus is running, or the free games start or end. Each free game spins through `SPINNING` and `PAYOUT`. |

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

The pot levels do not depend on the bet. Coins collected at one bet still
count after the bet changes.

## Mathematics

Every outcome is decided by `js/engine.js` before the reels move; the
animation only presents it. Play uses `crypto.getRandomValues`.
`tools/simulate.js` runs the same engine with a seeded generator, carries the
pot levels from spin to spin and plays every free game, as in play, so the
simulated RTP is the RTP of the game on screen.

```sh
node tools/simulate.js 3000000 7
```

With the current configuration (3,000,000 spins, seed 7):

| Measure | Value |
|---|---|
| Simulated RTP | 96.61% |
| Base game lines | 52.90% |
| Coin bonus (base game) | 36.98% |
| Free games (everything won in them, coin bonuses included) | 6.73% |
| Hit frequency | 25.64% of spins |
| Free games | 1 in 282 spins, 8.3 games and 18.9× the total bet on average |
| Coin bonus | 1 in 94 spins, 34.8× the total bet on average |
| Bonus started by coins / by a full pot | 1 in 158 / 1 in 234 spins |
| Each pot fills | about 1 in 685 spins |
| Bonus with no pot, jade, red, blue | 27.9×, 37.9×, 68.5× and 53.7× on average |
| Multiplier coins per red bonus | 3.05 (×2 40%, ×3 27%, ×4 16%, ×5 12%, ×10 5%) |
| Rows reached per screen | 3 rows 68.8%, 4 rows 18.4%, 5 rows 7.8%, 6 rows 5.0% |
| Full screen (GRAND) | 1 in 93,750 spins |
| Largest win | 1,322× the total bet |

Neither the bet nor the denomination changes the RTP, because every pay scales
with the bet.

### Tuning

Every parameter lives in `js/config.js`. Run the simulator again after each
change.

| Parameter | Effect |
|---|---|
| `PAYTABLE` | Line pays, in multiples of the line bet. Raising them raises the base game RTP. Keep them even so line pays stay in whole centavos. |
| `BASE_WEIGHTS` | Chance of each symbol in each cell, per reel. More high symbols or WILDs pay more; a higher `COIN` weight makes the bonus more frequent, and a higher `SCATTER` weight the free games. |
| `COIN.values` | Coin values (multiples of the total bet) and their weights, including the jackpot coins. |
| `COIN.colors` | Chance that a base game coin is jade, red or blue instead of gold. Higher values fill the pots faster. |
| `POTS.capacity` | Coins that fill a pot (40). |
| `POTS.reserveSpins` | Extra spins brought by the jade pot (3). |
| `POTS.markers`, `POTS.markerChance` | Multiplier cells per screen with the red pot (2), and the chance that one lands a coin on a respin. |
| `POTS.multipliers` | Values of the multiplier cells and their weights. |
| `FREE_GAMES.awards`, `FREE_GAMES.pays` | Free games and pay (multiples of the total bet) for 3, 4 and 5 Moon Gates. |
| `FREE_GAMES.weights`, `FREE_GAMES.colors` | Reel weights and coin colours during free games. |
| `FREE_GAMES.lineMultiplier` | Multiplier on line pays during free games (×2). |
| `BONUS.trigger` | Coins needed to start the bonus (6), and the coins a full pot completes. |
| `BONUS.respins` | Respins granted and restored by each new coin (3). |
| `BONUS.rows`, `BONUS.startRows`, `BONUS.unlock` | Size of the extended screen, rows open at the start, and the coins that unlock each further row (10, 14, 19). |
| `BONUS.respinChance` | Chance that an empty open cell lands a coin on a respin. The strongest lever for bonus RTP and full screens. |
| `JACKPOTS` | MINI, MINOR, MAJOR and GRAND, in multiples of the total bet. |
| `DEMO` | Starting balance and refill (in centavos), denominations, credits per spin, auto spin counts, the big win threshold and the price of forced test spins (`forceCost`). |

## Project structure

| Path | Contents |
|---|---|
| `index.html` | Page, console, start screen and paytable dialog. |
| `css/styles.css` | Layout, console and the responsive rules for mobile and desktop. |
| `css/fonts.css` | Cinzel and Barlow Condensed (Latin subset), embedded as data URLs so they also load from `file://`. |
| `js/config.js` | Symbols, pays, weights, free games, coins, pots, the bonus, jackpots, paylines, denominations and bets. |
| `js/engine.js` | Pure game logic shared by the browser and the simulator: spins, line and scatter pays, pot filling, coin pouring, multiplier cells, extra spins and the extended-screen bonus. |
| `js/art.js` | Procedural artwork drawn on 2D canvases: symbols, the Moon Gate, gold and coloured coins, the multiplier token, the jade, red and blue porcelain pots with their heaps of coins, the seals, the night sky, the pond with pagodas, willows and cherry blossoms, swimming koi, lanterns, frame, reel drums, plaques and logo. |
| `js/voice.js` | The announcer's recorded voice clips. |
| `js/audio.js` | Web Audio sound effects and generative music (base and bonus moods), with reverb, delay and ducking, and the spoken announcements. |
| `js/game.js` | PixiJS scene, reels, particles, coins flying into the pots, the full-pot ceremony, free games, the extended and double screens, multiplier cells and extra spins, win presentation, start screen, state machine and input. |
| `tools/simulate.js` | RTP simulator (Node.js). |
| `vendor/pixi.min.js` | PixiJS 7.4.2 (MIT licence, see `vendor/PIXI-LICENSE.txt`). |
| `vendor/fonts/` | SIL Open Font License texts for Cinzel and Barlow Condensed. |
