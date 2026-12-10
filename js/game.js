/*
 * Koi de Jade: presentation and game flow (PixiJS v7).
 *
 * The engine (engine.js) decides every outcome before the reels move; this
 * file only animates it. States: IDLE, SPINNING, PAYOUT and BONUS.
 * Entertainment only: the money shown is fictitious.
 */
(async function () {
    "use strict";

    // The canvases are painted with the embedded fonts, so wait for them.
    if (document.fonts && document.fonts.load) {
        await Promise.all(["700 40px Cinzel", "900 40px Cinzel", "600 40px 'Barlow Condensed'",
            "700 40px 'Barlow Condensed'", "800 40px 'Barlow Condensed'"].map((font) => document.fonts.load(font)))
            .catch(() => {});
    }

    const CONFIG = window.SLOT_CONFIG;
    const Engine = window.SlotEngine;
    const Sound = window.SlotAudio;
    const { DISPLAY_FONT, UI_FONT } = window.SlotArt;
    const { REELS, ROWS, SYMBOLS, PAYTABLE, PAYLINES, JACKPOTS, DEMO, COIN, POTS, BONUS, FREE_GAMES } = CONFIG;
    const BONUS_CELLS = Engine.BONUS_CELLS;
    const ROW_OFFSET = Engine.ROW_OFFSET;

    // ------------------------------------------------------------ layout

    const CELL = 160;
    const SYMBOL_DISPLAY = 146;
    const FRAME_PAD = 22;
    const BOARD_W = REELS * CELL;
    const BOARD_H = ROWS * CELL;
    const FRAME_W = BOARD_W + FRAME_PAD * 2;
    const FRAME_H = BOARD_H + FRAME_PAD * 2;
    const BONUS_BOARD_H = BONUS.rows * CELL;
    const BONUS_FRAME_H = BONUS_BOARD_H + FRAME_PAD * 2;
    // Cabinet layout, top to bottom: logo, jackpots, pots, reels and the win ribbon.
    const LOGO_Y = 50;
    const LOGO_SCALE = 0.32;
    const PLAQUE_Y = 128;
    const POT_Y = 226;
    const POT_SCALE = 0.44;
    const POT_SPACING = 280;
    const FRAME_Y = 304;
    const DESIGN = { wide: { w: 1040, h: 888 }, compact: { w: 900, h: 900 } };
    const SLOTS = ROWS + 1; // sprites per reel: three visible rows plus one entering from above
    const JACKPOT_ORDER = ["MINI", "MINOR", "MAJOR", "GRAND"];
    const JACKPOT_TINT = { GRAND: 0xff5a3a, MAJOR: 0xc07aff, MINOR: 0x5ab8ff, MINI: 0x5aff9a };
    const TIERS = [
        { multiple: DEMO.bigWinMultiple, title: "GRAN GANANCIA", tint: 0xffc640 },
        { multiple: 40, title: "MEGA GANANCIA", tint: 0xff6a3a },
        { multiple: 100, title: "GANANCIA ÉPICA", tint: 0x3affb0 },
    ];
    const COIN_TINT = { gold: 0xffc040, jade: 0x3aff9a, red: 0xff4a3a, blue: 0x4aa0ff, jackpot: 0xc070ff };
    const POT_TINT = { jade: 0x3aff9a, red: 0xff4a3a, blue: 0x4aa0ff };
    const POT_NAMES = { jade: "OLLA DE JADE", red: "OLLA ROJA", blue: "OLLA AZUL" };
    const POT_LABELS = { jade: "EXTRA SPINS", red: "MULTIPLICADORES", blue: "DOBLE PANTALLA" };
    const FREE_TINT = 0x9a8aff;
    const FREE_LOOK = 0.5; // blend of the night towards the bonus palette during free games
    const LOW_SYMBOLS = new Set(["A", "K", "Q", "J"]);
    const LINE_COLORS = PAYLINES.map((_, index) => hslToHex((index * 137.5 + 40) % 360, 0.9, 0.62));
    const reducedMotion = Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

    function hslToHex(h, s, l) {
        const a = s * Math.min(l, 1 - l);
        const f = (n) => {
            const k = (n + h / 30) % 12;
            return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
        };
        return (f(0) << 16) | (f(8) << 8) | f(4);
    }

    function lerpColor(from, to, t) {
        const r = ((from >> 16) & 255) + (((to >> 16) & 255) - ((from >> 16) & 255)) * t;
        const g = ((from >> 8) & 255) + (((to >> 8) & 255) - ((from >> 8) & 255)) * t;
        const b = (from & 255) + ((to & 255) - (from & 255)) * t;
        return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b);
    }

    // ------------------------------------------------------------ helpers

    // Every amount is kept in centavos and shown in pesos.
    const moneyFormat = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN", currencyDisplay: "narrowSymbol" });
    const fmt = (centavos) => moneyFormat.format(Math.round(centavos) / 100);
    const pesoNumber = new Intl.NumberFormat("es-MX", { maximumFractionDigits: 2 });

    // Short form for the coins: $25, $12.50, $1.5K, $12K.
    function fmtShort(centavos) {
        const pesos = Math.round(centavos) / 100;
        if (pesos >= 10000) return `$${Math.round(pesos / 1000)}K`;
        if (pesos >= 1000) return `$${pesoNumber.format(Math.round(pesos / 100) / 10)}K`;
        return Number.isInteger(pesos) ? `$${pesos}` : fmt(centavos);
    }

    function denominationLabel(centavos) {
        return centavos >= 100 ? `$${centavos / 100}` : `${centavos}¢`;
    }

    const easeLinear = (p) => p;
    const easeOutQuad = (p) => 1 - (1 - p) * (1 - p);
    const easeInQuad = (p) => p * p;
    const easeOutCubic = (p) => 1 - Math.pow(1 - p, 3);
    const easeInOutQuad = (p) => (p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2);
    const easeInOutSine = (p) => -(Math.cos(Math.PI * p) - 1) / 2;
    const easeOutBack = (p) => {
        const c1 = 1.70158;
        const c3 = c1 + 1;
        return 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2);
    };

    const $ = (id) => document.getElementById(id);

    // ------------------------------------------------------------ state

    const rng = Engine.createPlayRng();
    const game = {
        state: "IDLE",
        balance: DEMO.startingBalance,
        denomIndex: Math.max(0, DEMO.denominations.indexOf(DEMO.defaultDenomination)),
        betIndex: Math.max(0, DEMO.betCredits.indexOf(DEMO.defaultBetCredits)),
        pots: Engine.emptyPots(),
        mode: "base", // "free" while free games run
        free: null,
        turbo: false,
        autoLeft: 0,
        roundWin: 0,
        quickStop: false,
        busy: false,
        inBonus: false,
        introDone: false,
    };
    const denomination = () => DEMO.denominations[game.denomIndex];
    const bet = () => denomination() * DEMO.betCredits[game.betIndex];
    const speed = () => (game.turbo ? 0.45 : 1);

    // ------------------------------------------------------------ pixi

    const host = $("stage");
    let app;
    try {
        app = new PIXI.Application({
            width: Math.max(320, host.clientWidth),
            height: Math.max(240, host.clientHeight),
            backgroundColor: 0x020d0c,
            antialias: true,
            autoDensity: true,
            resolution: Math.min(window.devicePixelRatio || 1, 2),
        });
    } catch (error) {
        $("message").textContent = "Tu navegador no pudo iniciar WebGL. Activa la aceleración por hardware o prueba otro navegador.";
        $("message").dataset.tone = "warn";
        throw error;
    }
    host.appendChild(app.view);
    app.view.setAttribute("aria-label", "Tablero de 5 rodillos y 3 filas");

    const TEXT_RESOLUTION = Math.min(3, (window.devicePixelRatio || 1) * 1.6);
    function makeText(value, style) {
        const text = new PIXI.Text(value, style);
        text.resolution = TEXT_RESOLUTION;
        text.anchor.set(0.5);
        return text;
    }

    function makeVignette() {
        const canvas = document.createElement("canvas");
        canvas.width = 512;
        canvas.height = 512;
        const ctx = canvas.getContext("2d");
        const gradient = ctx.createRadialGradient(256, 236, 120, 256, 256, 380);
        gradient.addColorStop(0, "rgba(0,8,8,0)");
        gradient.addColorStop(0.65, "rgba(0,8,8,0.35)");
        gradient.addColorStop(1, "rgba(0,8,8,0.85)");
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, 512, 512);
        return canvas;
    }

    // The three pots side by side, coins heaped in their mouths, for the
    // splash screen and the paytable.
    function potsPreview() {
        const size = art.pots.jade.width;
        const canvas = document.createElement("canvas");
        canvas.width = size * 3;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        POTS.order.forEach((kind, index) => {
            ctx.drawImage(art.heaps[kind], index * size, -size * 0.2);
            ctx.save();
            ctx.globalCompositeOperation = "destination-out";
            ctx.fillRect(index * size, size * 0.235, size, size);
            ctx.restore();
        });
        POTS.order.forEach((kind, index) => ctx.drawImage(art.pots[kind], index * size, 0));
        return canvas;
    }

    const art = window.SlotArt.createArt();
    const tex = (canvas) => PIXI.Texture.from(canvas);
    const TEX = {
        symbols: {},
        coins: {},
        pots: {},
        heaps: {},
        orbHalo: tex(art.orbHalo),
        glow: tex(art.glow),
        spark: tex(art.spark),
        coin: tex(art.coin),
        multToken: tex(art.multToken),
        shard: tex(art.shard),
        petal: tex(art.petal),
        lantern: tex(art.skyLantern),
        ripple: tex(art.ripple),
        rays: tex(art.rays),
        shine: tex(art.shine),
        beam: tex(art.beam),
        rune: tex(art.rune),
        ribbon: tex(art.ribbonBackdrop),
        divider: tex(art.divider),
        pillar: tex(art.pillar),
        sky: tex(art.sky),
        skyBonus: tex(art.skyBonus),
        landscape: tex(art.landscape),
        landscapeBonus: tex(art.landscapeBonus),
        mist: tex(art.mist),
        vignette: tex(makeVignette()),
        pondKoi: Object.values(art.pondKoi).map(tex),
    };
    Object.keys(art.symbols).forEach((id) => { TEX.symbols[id] = tex(art.symbols[id]); });
    Object.keys(art.coins).forEach((kind) => { TEX.coins[kind] = tex(art.coins[kind]); });
    POTS.order.forEach((kind) => {
        TEX.pots[kind] = tex(art.pots[kind]);
        TEX.heaps[kind] = tex(art.heaps[kind]);
    });

    // Paytable thumbnails are the art canvases themselves (or a URL for an
    // external sprite). They are copied with drawImage when the paytable
    // opens: encoding them with toDataURL would stall start-up for seconds.
    const thumbnails = {};
    Object.keys(art.symbols).forEach((id) => { thumbnails[id] = art.symbols[id]; });
    thumbnails.COIN = art.coinPreview;
    thumbnails.COIN_JACKPOT = art.coinPreviewJackpot;
    thumbnails.POTS = potsPreview();
    POTS.order.forEach((kind) => { thumbnails[`POT_${kind.toUpperCase()}`] = art.pots[kind]; });

    function paintCanvas(target, source) {
        target.width = source.width;
        target.height = source.height;
        target.getContext("2d").drawImage(source, 0, 0);
    }
    ["brandLogo", "splashLogo"].forEach((id) => { const target = $(id); if (target) paintCanvas(target, art.logo); });
    document.querySelectorAll(".feature-icon[data-art]").forEach((target) => paintCanvas(target, thumbnails[target.dataset.art]));

    const gold = (stroke) => ({ fill: ["#ffffff", "#fff2c0", "#ffc640"], fillGradientStops: [0, 0.5, 1], stroke, lineJoin: "round" });
    const STYLES = {
        coin: new PIXI.TextStyle({
            fontFamily: UI_FONT, fontSize: 38, fontWeight: "800", ...gold("#2a1002"), strokeThickness: 7,
            dropShadow: true, dropShadowColor: "#000000", dropShadowBlur: 4, dropShadowDistance: 2, dropShadowAlpha: 0.7,
        }),
        coinJackpot: new PIXI.TextStyle({
            fontFamily: UI_FONT, fontSize: 28, fontWeight: "800", letterSpacing: 2, ...gold("#2a0440"), strokeThickness: 7,
            dropShadow: true, dropShadowColor: "#000000", dropShadowBlur: 4, dropShadowDistance: 2, dropShadowAlpha: 0.7,
        }),
        plaqueLabel: new PIXI.TextStyle({
            fontFamily: UI_FONT, fontSize: 15, fontWeight: "800", fill: "#fff1c4",
            letterSpacing: 5, stroke: "#200a02", strokeThickness: 4,
        }),
        plaqueLabelSmall: new PIXI.TextStyle({
            fontFamily: UI_FONT, fontSize: 13, fontWeight: "800", fill: "#fff1c4",
            letterSpacing: 4, stroke: "#200a02", strokeThickness: 3,
        }),
        plaqueValue: new PIXI.TextStyle({
            fontFamily: UI_FONT, fontSize: 25, fontWeight: "800", letterSpacing: 1,
            fill: ["#ffffff", "#ffe27a"], stroke: "#200a02", strokeThickness: 5, lineJoin: "round",
        }),
        plaqueValueSmall: new PIXI.TextStyle({
            fontFamily: UI_FONT, fontSize: 20, fontWeight: "800", letterSpacing: 1,
            fill: ["#ffffff", "#ffe27a"], stroke: "#200a02", strokeThickness: 4, lineJoin: "round",
        }),
        potLabel: new PIXI.TextStyle({
            fontFamily: UI_FONT, fontSize: 13, fontWeight: "800", fill: "#fff1c4",
            letterSpacing: 2.5, stroke: "#03140f", strokeThickness: 3,
        }),
        boostBadge: new PIXI.TextStyle({
            fontFamily: UI_FONT, fontSize: 22, fontWeight: "900", fill: ["#ffffff", "#ffe07a"],
            stroke: "#3a0402", strokeThickness: 5, lineJoin: "round",
        }),
        markerValue: new PIXI.TextStyle({
            fontFamily: DISPLAY_FONT, fontSize: 50, fontWeight: "bold", ...gold("#3a0402"), strokeThickness: 8,
            dropShadow: true, dropShadowColor: "#000000", dropShadowBlur: 6, dropShadowDistance: 2, dropShadowAlpha: 0.8,
        }),
        announce: new PIXI.TextStyle({
            fontFamily: DISPLAY_FONT, fontSize: 76, fontWeight: "bold",
            fill: ["#ffffff", "#c8ffe6", "#3affb0", "#0a7a4c"], fillGradientStops: [0, 0.35, 0.7, 1],
            stroke: "#02140c", strokeThickness: 9, lineJoin: "round",
            dropShadow: true, dropShadowColor: "#3affb0", dropShadowBlur: 22, dropShadowDistance: 0, dropShadowAlpha: 0.9,
        }),
        potFeature: new PIXI.TextStyle({
            fontFamily: DISPLAY_FONT, fontSize: 36, fontWeight: "bold", ...gold("#2a0a02"), strokeThickness: 7,
            dropShadow: true, dropShadowColor: "#000000", dropShadowBlur: 8, dropShadowDistance: 3, dropShadowAlpha: 0.7,
        }),
        meter: new PIXI.TextStyle({
            fontFamily: UI_FONT, fontSize: 16, fontWeight: "800", fill: "#fff3cf",
            letterSpacing: 3, stroke: "#03140f", strokeThickness: 4,
        }),
        meterNumber: new PIXI.TextStyle({
            fontFamily: UI_FONT, fontSize: 22, fontWeight: "900",
            fill: ["#ffffff", "#ffd24d"], stroke: "#03140f", strokeThickness: 4,
        }),
        sealSmall: new PIXI.TextStyle({
            fontFamily: UI_FONT, fontSize: 14, fontWeight: "800", fill: "#bfffe0", letterSpacing: 4,
            stroke: "#02140c", strokeThickness: 3,
        }),
        sealCount: new PIXI.TextStyle({
            fontFamily: UI_FONT, fontSize: 30, fontWeight: "900", letterSpacing: 2, ...gold("#02140c"), strokeThickness: 6,
        }),
        multiplier: new PIXI.TextStyle({
            fontFamily: DISPLAY_FONT, fontSize: 58, fontWeight: "bold", ...gold("#3a0402"), strokeThickness: 8,
            dropShadow: true, dropShadowColor: "#000000", dropShadowBlur: 8, dropShadowDistance: 3, dropShadowAlpha: 0.8,
        }),
        bannerKicker: new PIXI.TextStyle({
            fontFamily: UI_FONT, fontSize: 20, fontWeight: "800", fill: "#ffe9b0", letterSpacing: 8,
            stroke: "#03140f", strokeThickness: 5,
        }),
        bannerTitle: new PIXI.TextStyle({
            fontFamily: DISPLAY_FONT, fontSize: 86, fontWeight: "bold",
            fill: ["#fffbe6", "#ffe07a", "#f0a020", "#a85a06"], fillGradientStops: [0, 0.38, 0.72, 1],
            stroke: "#2a0a02", strokeThickness: 9, lineJoin: "round", align: "center",
            dropShadow: true, dropShadowColor: "#000000", dropShadowBlur: 14, dropShadowDistance: 6, dropShadowAlpha: 0.65,
        }),
        bannerSubtitle: new PIXI.TextStyle({
            fontFamily: UI_FONT, fontSize: 25, fontWeight: "600", fill: "#eafff4",
            stroke: "#03140f", strokeThickness: 5, align: "center", wordWrap: true, wordWrapWidth: 780,
        }),
        bannerAmount: new PIXI.TextStyle({
            fontFamily: UI_FONT, fontSize: 76, fontWeight: "900", letterSpacing: 2,
            fill: ["#ffffff", "#fff0b0", "#ffc640"], fillGradientStops: [0, 0.45, 1],
            stroke: "#2a0a02", strokeThickness: 9, lineJoin: "round",
            dropShadow: true, dropShadowColor: "#ffb020", dropShadowBlur: 20, dropShadowDistance: 0, dropShadowAlpha: 0.75,
        }),
        totalLabel: new PIXI.TextStyle({
            fontFamily: UI_FONT, fontSize: 18, fontWeight: "800", fill: "#ffe9b0", letterSpacing: 8,
            stroke: "#03140f", strokeThickness: 5,
        }),
        total: new PIXI.TextStyle({
            fontFamily: UI_FONT, fontSize: 58, fontWeight: "900",
            fill: ["#ffffff", "#fff0b0", "#ffc640"], stroke: "#03140f", strokeThickness: 9, lineJoin: "round",
            dropShadow: true, dropShadowColor: "#ff9a2a", dropShadowBlur: 18, dropShadowDistance: 0, dropShadowAlpha: 0.8,
        }),
        ribbonLabel: new PIXI.TextStyle({
            fontFamily: UI_FONT, fontSize: 12, fontWeight: "800", fill: "#ffd98a", letterSpacing: 6,
        }),
        ribbonAmount: new PIXI.TextStyle({
            fontFamily: UI_FONT, fontSize: 30, fontWeight: "900",
            fill: ["#ffffff", "#ffe27a"], stroke: "#1a0604", strokeThickness: 5, lineJoin: "round",
        }),
    };

    // ------------------------------------------------------------ tweens and timers

    const tweens = new Set();
    const timers = new Set();

    // Resolves after `duration` ms; `tag` lets skip(tag) finish it at once.
    function tween(duration, onUpdate, ease, tag) {
        return new Promise((resolve) => {
            if (duration <= 0) { onUpdate(1); resolve(); return; }
            tweens.add({ elapsed: 0, duration, onUpdate, ease: ease || easeOutQuad, resolve, tag });
        });
    }

    function wait(ms, tag) {
        return new Promise((resolve) => {
            if (ms <= 0) { resolve(); return; }
            timers.add({ left: ms, resolve, tag });
        });
    }

    function skip(tag) {
        for (const item of tweens) {
            if (item.tag === tag) {
                tweens.delete(item);
                try { item.onUpdate(1); } catch (error) { console.error(error); }
                item.resolve();
            }
        }
        for (const timer of timers) {
            if (timer.tag === tag) { timers.delete(timer); timer.resolve(); }
        }
    }

    // A tween whose update throws (for example on an object destroyed in the
    // meantime) is dropped and resolved, so one broken animation can never
    // stop the frame loop and freeze the game.
    function stepTimeline(ms) {
        for (const item of tweens) {
            item.elapsed += ms;
            const progress = Math.min(1, item.elapsed / item.duration);
            try {
                item.onUpdate(item.ease(progress));
            } catch (error) {
                console.error(error);
                tweens.delete(item);
                item.resolve();
                continue;
            }
            if (progress >= 1) { tweens.delete(item); item.resolve(); }
        }
        for (const timer of timers) {
            timer.left -= ms;
            if (timer.left <= 0) { timers.delete(timer); timer.resolve(); }
        }
    }

    // ------------------------------------------------------------ backdrop (screen space)

    const backdrop = new PIXI.Container();
    const sky = new PIXI.Sprite(TEX.sky);
    const skyBonus = new PIXI.Sprite(TEX.skyBonus);
    skyBonus.alpha = 0;
    const lanterns = new PIXI.Container();
    const landscape = new PIXI.Sprite(TEX.landscape);
    const landscapeBonus = new PIXI.Sprite(TEX.landscapeBonus);
    landscapeBonus.alpha = 0;
    // Koi swimming in the pond, in landscape canvas coordinates.
    const pond = new PIXI.Container();
    const mistBack = new PIXI.Sprite(TEX.mist);
    const mistFront = new PIXI.Sprite(TEX.mist);
    [mistBack, mistFront].forEach((sprite) => sprite.anchor.set(0.5, 1));
    const petals = new PIXI.ParticleContainer(60, { vertices: true, position: true, rotation: true, tint: true }, 60, false);
    const vignette = new PIXI.Sprite(TEX.vignette);
    backdrop.addChild(sky, skyBonus, lanterns, mistBack, landscape, landscapeBonus, pond, petals, mistFront, vignette);

    const world = new PIXI.Container();
    const flashOverlay = new PIXI.Graphics();
    flashOverlay.alpha = 0;
    app.stage.addChild(backdrop, world, flashOverlay);

    // ------------------------------------------------------------ world (design space)

    // Side columns: taller than the frame, standing on the ground below it.
    const pillarScale = FRAME_H / TEX.pillar.height * 1.18;
    const pillarPole = TEX.pillar.width * pillarScale * art.pillarPole;
    const pillarLeft = new PIXI.Sprite(TEX.pillar);
    const pillarRight = new PIXI.Sprite(TEX.pillar);
    pillarLeft.anchor.set(0.5, 1);
    pillarRight.anchor.set(0.5, 1);
    pillarLeft.scale.set(pillarScale);
    pillarRight.scale.set(-pillarScale, pillarScale);
    world.addChild(pillarLeft, pillarRight);

    const logoGroup = new PIXI.Container();
    const logoTexture = tex(art.logo);
    const logoSprite = new PIXI.Sprite(logoTexture);
    logoSprite.anchor.set(0.5);
    logoSprite.scale.set(LOGO_SCALE);
    logoGroup.addChild(logoSprite);
    const logoShine = attachShine(logoGroup);
    logoShine.setTexture(logoTexture, LOGO_SCALE);
    world.addChild(logoGroup);

    const plaqueRow = new PIXI.Container();
    world.addChild(plaqueRow);

    const potRow = new PIXI.Container();
    world.addChild(potRow);

    const board = new PIXI.Container();
    world.addChild(board);

    const boardShadow = new PIXI.Sprite(TEX.glow);
    boardShadow.anchor.set(0.5);
    boardShadow.tint = 0x000000;
    boardShadow.alpha = 0.85;
    boardShadow.scale.set((FRAME_W * 1.35) / 64, (FRAME_H * 1.45) / 64);
    boardShadow.position.set(FRAME_W / 2, FRAME_H / 2 + 18);
    const boardAura = new PIXI.Sprite(TEX.glow);
    boardAura.anchor.set(0.5);
    boardAura.blendMode = PIXI.BLEND_MODES.ADD;
    boardAura.tint = 0x2affb0;
    boardAura.alpha = 0.3;
    boardAura.scale.set((FRAME_W * 1.5) / 64, (FRAME_H * 1.6) / 64);
    boardAura.position.set(FRAME_W / 2, FRAME_H / 2);
    const frameArt = art.frame(FRAME_W, FRAME_H, FRAME_PAD, 2);
    const frameSprite = new PIXI.Sprite(tex(frameArt.canvas));
    frameSprite.scale.set(0.5);
    frameSprite.position.set(-frameArt.margin, -frameArt.margin);
    board.addChild(boardShadow, boardAura, frameSprite);

    const inner = new PIXI.Container();
    inner.position.set(FRAME_PAD, FRAME_PAD);
    board.addChild(inner);
    inner.addChild(new PIXI.Sprite(tex(art.reelBack(BOARD_W, BOARD_H, REELS))));

    function addDividers(target, height) {
        for (let reel = 1; reel < REELS; reel += 1) {
            const divider = new PIXI.Sprite(TEX.divider);
            divider.anchor.set(0.5, 0);
            divider.scale.set(1, height / TEX.divider.height);
            divider.position.set(reel * CELL, 0);
            divider.alpha = 0.9;
            target.addChild(divider);
        }
    }
    addDividers(inner, BOARD_H);

    const anticipationLayer = new PIXI.Container();
    inner.addChild(anticipationLayer);
    const anticipationGlows = [];
    for (let reel = 0; reel < REELS; reel += 1) {
        const glow = new PIXI.Graphics();
        glow.beginFill(0xffb040, 0.2);
        glow.drawRoundedRect(reel * CELL + 4, 4, CELL - 8, BOARD_H - 8, 16);
        glow.endFill();
        glow.lineStyle({ width: 10, color: 0xffd24d, alpha: 0.25 });
        glow.drawRoundedRect(reel * CELL + 4, 4, CELL - 8, BOARD_H - 8, 16);
        glow.lineStyle({ width: 3.5, color: 0xffe9a0, alpha: 1 });
        glow.drawRoundedRect(reel * CELL + 4, 4, CELL - 8, BOARD_H - 8, 16);
        glow.blendMode = PIXI.BLEND_MODES.ADD;
        glow.visible = false;
        anticipationLayer.addChild(glow);
        anticipationGlows.push(glow);
    }

    const reelArea = new PIXI.Container();
    const reelsLayer = new PIXI.Container();
    const reelsMask = new PIXI.Graphics();
    reelsMask.beginFill(0xffffff);
    reelsMask.drawRect(0, 0, BOARD_W, BOARD_H);
    reelsMask.endFill();
    reelArea.addChild(reelsLayer);
    reelArea.mask = reelsMask;
    inner.addChild(reelArea, reelsMask);
    inner.addChild(new PIXI.Sprite(tex(art.reelShade(BOARD_W, BOARD_H))));

    const highlightGlow = new PIXI.Container();
    const highlightLayer = new PIXI.Graphics();
    const linesLayer = new PIXI.Graphics();
    const fxLayer = new PIXI.Container();
    inner.addChild(highlightGlow, highlightLayer, linesLayer, fxLayer);

    // The coin bonus boards (one, or two with the blue pot).
    const bonusRoot = new PIXI.Container();
    world.addChild(bonusRoot);

    // ------------------------------------------------------------ banners, ribbon, particles

    const bannerRoot = new PIXI.Container();
    world.addChild(bannerRoot);

    const ribbon = new PIXI.Container();
    const ribbonBg = new PIXI.Sprite(TEX.ribbon);
    ribbonBg.anchor.set(0.5);
    ribbonBg.scale.set(0.56);
    const ribbonLabel = makeText("GANANCIA", STYLES.ribbonLabel);
    ribbonLabel.y = -15;
    const ribbonAmount = makeText("0", STYLES.ribbonAmount);
    ribbonAmount.y = 7;
    ribbon.addChild(ribbonBg, ribbonLabel, ribbonAmount);
    ribbon.alpha = 0;
    ribbon.visible = false;
    world.addChild(ribbon);

    const fxWorld = new PIXI.Container();
    const particleOptions = { vertices: true, position: true, rotation: true, tint: true };
    const coinParticles = new PIXI.ParticleContainer(420, particleOptions, 16384, false);
    const shardParticles = new PIXI.ParticleContainer(240, particleOptions, 16384, false);
    const glowParticles = new PIXI.ParticleContainer(700, particleOptions, 16384, false);
    const sparkParticles = new PIXI.ParticleContainer(900, particleOptions, 16384, false);
    glowParticles.blendMode = PIXI.BLEND_MODES.ADD;
    sparkParticles.blendMode = PIXI.BLEND_MODES.ADD;
    fxWorld.addChild(coinParticles, shardParticles, glowParticles, sparkParticles);
    world.addChild(fxWorld);
    // In front of the particles: the plaque and prize of a jackpot cinematic,
    // so its rain of coins falls behind them.
    const cinemaFront = new PIXI.Container();
    world.addChild(cinemaFront);

    const designSize = { w: DESIGN.wide.w, h: DESIGN.wide.h };

    function cellCenter(reel, row) {
        return { x: reel * CELL + CELL / 2, y: row * CELL + CELL / 2 };
    }

    function innerToWorld(x, y) {
        return { x: board.x + FRAME_PAD + x, y: board.y + FRAME_PAD + y };
    }

    function cellWorld(reel, row) {
        const { x, y } = cellCenter(reel, row);
        return innerToWorld(x, y);
    }

    // A point of any display object, in world (design) coordinates.
    function toWorld(object, x, y) {
        const point = world.toLocal(object.toGlobal(new PIXI.Point(x || 0, y || 0)));
        return { x: point.x, y: point.y };
    }

    // ------------------------------------------------------------ shine sweep

    // A bright band that sweeps across a sprite, clipped to its own alpha.
    function attachShine(parent) {
        const mask = new PIXI.Sprite(PIXI.Texture.EMPTY);
        mask.anchor.set(0.5);
        const sprite = new PIXI.Sprite(TEX.shine);
        sprite.anchor.set(0.5);
        sprite.blendMode = PIXI.BLEND_MODES.ADD;
        sprite.rotation = 0.42;
        sprite.visible = false;
        parent.addChild(mask, sprite);
        sprite.mask = mask;
        const shine = {
            width: 0,
            running: false,
            setTexture(texture, scale) {
                mask.texture = texture;
                mask.scale.set(scale);
                this.width = texture.width * scale;
                const height = texture.height * scale;
                sprite.scale.set(Math.max(0.7, this.width / 140), (height * 1.6) / TEX.shine.height);
            },
            sweep(duration) {
                if (this.running || !this.width) return Promise.resolve();
                this.running = true;
                sprite.visible = true;
                const span = this.width;
                return tween(duration, (p) => {
                    sprite.x = -span * 0.85 + span * 1.7 * p;
                    sprite.alpha = Math.sin(p * Math.PI) * 0.9;
                }, easeInOutQuad).then(() => {
                    sprite.visible = false;
                    this.running = false;
                });
            },
        };
        return shine;
    }

    // ------------------------------------------------------------ symbols

    const coinViews = new Set();

    function coinKind(cell) {
        if (cell.value && cell.value.jackpot) return "jackpot";
        return cell.color || "gold";
    }

    function coinLabel(value, boost) {
        return value.jackpot ? value.jackpot : fmtShort(Engine.coinCredits(value, bet(), boost));
    }

    function fitScale(texture, size) {
        return (size || SYMBOL_DISPLAY) / Math.max(texture.width, texture.height, 1);
    }

    class SymbolView extends PIXI.Container {
        constructor() {
            super();
            this.halo = new PIXI.Sprite(TEX.orbHalo);
            this.halo.anchor.set(0.5);
            this.halo.blendMode = PIXI.BLEND_MODES.ADD;
            this.halo.visible = false;
            this.sprite = new PIXI.Sprite();
            this.sprite.anchor.set(0.5);
            this.label = makeText("", STYLES.coin);
            this.label.y = 3;
            this.addChild(this.halo, this.sprite);
            this.shine = attachShine(this);
            // A coin multiplied by the red pot wears its multiplier as a badge.
            this.badge = new PIXI.Container();
            const badgeToken = new PIXI.Sprite(TEX.multToken);
            badgeToken.anchor.set(0.5);
            badgeToken.scale.set(48 / TEX.multToken.width);
            this.badgeText = makeText("", STYLES.boostBadge);
            this.badge.addChild(badgeToken, this.badgeText);
            this.badge.position.set(SYMBOL_DISPLAY * 0.36, -SYMBOL_DISPLAY * 0.34);
            this.badge.visible = false;
            this.addChild(this.label, this.badge);
            this.cell = null;
            this.kind = null;
            this.phase = Math.random() * Math.PI * 2;
        }

        // `kindOverride` shows a coloured coin as gold once its colour has flown to the pot.
        set(cell, kindOverride) {
            this.cell = cell;
            if (cell.id === "COIN") {
                const kind = kindOverride || coinKind(cell);
                this.kind = kind;
                this.sprite.texture = TEX.coins[kind];
                this.halo.tint = COIN_TINT[kind];
                this.halo.scale.set(fitScale(TEX.orbHalo));
                this.halo.visible = true;
                const jackpot = Boolean(cell.value.jackpot);
                this.label.style = jackpot ? STYLES.coinJackpot : STYLES.coin;
                const boost = cell.boost || 1;
                this.label.text = coinLabel(cell.value, boost);
                this.badge.visible = boost > 1;
                this.badgeText.text = `×${boost}`;
                // Keep the value inside the coin's glass window.
                this.label.scale.set(1);
                this.label.scale.set(Math.min(1, (SYMBOL_DISPLAY * 0.6) / Math.max(1, this.label.width)));
                this.label.visible = true;
                coinViews.add(this);
            } else {
                this.kind = null;
                this.sprite.texture = TEX.symbols[cell.id];
                this.halo.visible = false;
                this.label.visible = false;
                this.badge.visible = false;
                coinViews.delete(this);
            }
            const scale = fitScale(this.sprite.texture);
            this.sprite.scale.set(scale);
            this.shine.setTexture(this.sprite.texture, scale);
        }

        // The colour of the coin flies into its pot; a gold coin stays behind.
        takeGem() {
            if (this.cell && this.cell.id === "COIN") this.set(this.cell, "gold");
        }

        refresh() { if (this.cell) this.set(this.cell, this.kind && this.kind !== coinKind(this.cell) ? this.kind : null); }

        destroy(options) {
            coinViews.delete(this);
            super.destroy(options);
        }
    }

    function randomCell(reel) {
        const id = Engine.randomSymbol(reel, rng, game.mode);
        return id === "COIN" ? Engine.makeCoin(rng, null, game.mode) : { id };
    }

    // ------------------------------------------------------------ reels

    class Reel {
        constructor(index) {
            this.index = index;
            this.container = new PIXI.Container();
            this.container.x = index * CELL;
            this.views = [];
            for (let i = 0; i < SLOTS; i += 1) {
                const view = new SymbolView();
                view.x = CELL / 2;
                this.container.addChild(view);
                this.views.push(view);
            }
            this.pos = 0;
            this.speed = 0;
            this.spinning = false;
            this.target = null;
            this.result = null;
            this.cycles = new Array(SLOTS).fill(0);
            this.blur = new PIXI.BlurFilter(0, 4);
            this.blur.blurX = 0;
            reelsLayer.addChild(this.container);
        }

        // Show a column at rest: sprite i sits in slot i (slot 0 is hidden above).
        show(column) {
            this.pos = 0;
            this.target = null;
            this.result = column;
            this.views.forEach((view, i) => {
                this.cycles[i] = 0;
                view.set(i >= 1 ? column[i - 1] : randomCell(this.index));
            });
            this.place();
        }

        viewAt(row) {
            const base = this.target === null ? this.pos : this.target;
            const index = (((row + 1 - Math.round(base)) % SLOTS) + SLOTS) % SLOTS;
            return this.views[index];
        }

        place() {
            this.views.forEach((view, i) => {
                const value = this.pos + i;
                const cycle = Math.floor(value / SLOTS);
                if (cycle > this.cycles[i]) {
                    this.cycles[i] = cycle;
                    this.wrap(i, cycle);
                }
                const slot = value - cycle * SLOTS;
                view.y = (slot - 1) * CELL + CELL / 2;
            });
        }

        // A sprite re-entered from the top. On its last pass before the stop
        // target it receives the result symbol for the row it will land on.
        wrap(i, cycle) {
            const wrapPoint = cycle * SLOTS - i;
            if (this.target !== null && this.target - wrapPoint < SLOTS) {
                const slot = (this.target + i) % SLOTS;
                this.views[i].set(slot >= 1 ? this.result[slot - 1] : randomCell(this.index));
            } else {
                this.views[i].set(randomCell(this.index));
            }
        }

        start() {
            this.spinning = true;
            this.target = null;
            this.container.filters = [this.blur];
            const top = game.turbo ? 40 : 27;
            tween(150, (p) => { this.container.y = -22 * Math.sin(p * Math.PI); }, easeLinear);
            return tween(260, (p) => { this.speed = top * p; }, easeInQuad);
        }

        update(dt) {
            if (this.spinning && this.target === null) this.pos += this.speed * dt;
            this.blur.blurY = Math.min(5, this.speed * 0.18);
            this.place();
        }

        // Decelerate to an integer position SLOTS + 1 cells ahead, so every
        // sprite wraps at least once after the target is known.
        stop(column) {
            this.result = column;
            const from = this.pos;
            const startSpeed = Math.max(this.speed, 10);
            const target = Math.ceil(from) + SLOTS + 1;
            this.target = target;
            const distance = target - from;
            const duration = (2 * distance / startSpeed) * 1000;
            return tween(duration, (p) => {
                this.pos = from + distance * p;
                this.speed = startSpeed * (1 - p);
            }, easeOutQuad).then(() => {
                this.pos = target;
                this.place();
                this.spinning = false;
                this.speed = 0;
                this.container.filters = null;
                tween(220, (p) => { this.container.y = 16 * Math.sin(p * Math.PI); }, easeOutQuad);
                for (let row = 0; row < ROWS; row += 1) {
                    const view = this.viewAt(row);
                    tween(300, (p) => view.scale.set(1.07 - 0.07 * p, 0.88 + 0.12 * p), easeOutBack);
                }
            });
        }

        refresh() {
            this.views.forEach((view) => view.refresh());
        }
    }

    const reels = [];
    for (let reel = 0; reel < REELS; reel += 1) reels.push(new Reel(reel));
    let currentGrid = Engine.spinGrid(rng);
    reels.forEach((reel, index) => reel.show(currentGrid[index]));

    // ------------------------------------------------------------ particles

    const particles = [];
    const particlePools = { glow: [], spark: [], coin: [], shard: [] };
    const particleContainers = { glow: glowParticles, spark: sparkParticles, coin: coinParticles, shard: shardParticles };
    const particleTextures = { glow: TEX.glow, spark: TEX.spark, coin: TEX.coin, shard: TEX.shard };
    const particleLimit = { glow: 700, spark: 900, coin: 420, shard: 240 };

    // Coordinates are in world (design) space.
    function emit(kind, x, y, options) {
        const container = particleContainers[kind];
        const pool = particlePools[kind];
        let sprite = pool.pop();
        if (!sprite) {
            if (container.children.length >= particleLimit[kind]) return;
            sprite = new PIXI.Sprite(particleTextures[kind]);
            sprite.anchor.set(0.5);
            container.addChild(sprite);
        }
        const angle = options.angle ?? Math.random() * Math.PI * 2;
        const velocity = options.speed ?? 200;
        const solid = kind === "coin" || kind === "shard";
        sprite.position.set(x, y);
        sprite.tint = options.tint ?? 0xffffff;
        sprite.rotation = kind === "coin" ? (Math.random() - 0.5) * 0.6 : Math.random() * Math.PI * 2;
        sprite.alpha = 1;
        const life = options.life ?? 0.8;
        particles.push({
            sprite, kind,
            vx: Math.cos(angle) * velocity,
            vy: Math.sin(angle) * velocity,
            gravity: options.gravity ?? 300,
            drag: options.drag ?? 0.985,
            spin: kind === "coin" ? (Math.random() - 0.5) * 3 : (Math.random() - 0.5) * (kind === "shard" ? 14 : 8),
            flip: kind === "coin" ? 6 + Math.random() * 10 : 0,
            phase: Math.random() * Math.PI * 2,
            life, max: life,
            scale0: options.scale ?? 0.5,
            scale1: options.scaleEnd ?? (solid ? options.scale ?? 0.5 : 0.05),
            fade: options.fade ?? (solid ? 0.25 : 1),
        });
    }

    function updateParticles(dt) {
        for (let i = particles.length - 1; i >= 0; i -= 1) {
            const particle = particles[i];
            particle.life -= dt;
            const { sprite } = particle;
            if (particle.life <= 0) {
                sprite.alpha = 0;
                sprite.scale.set(0);
                particlePools[particle.kind].push(sprite);
                particles.splice(i, 1);
                continue;
            }
            particle.vy += particle.gravity * dt;
            particle.vx *= particle.drag;
            particle.vy *= particle.drag;
            sprite.x += particle.vx * dt;
            sprite.y += particle.vy * dt;
            sprite.rotation += particle.spin * dt;
            const progress = 1 - particle.life / particle.max;
            const scale = particle.scale0 + (particle.scale1 - particle.scale0) * progress;
            if (particle.kind === "coin" || particle.kind === "shard") {
                particle.phase += (particle.flip || 4) * dt;
                sprite.scale.set(scale * (particle.kind === "coin" ? Math.cos(particle.phase) : 1), scale);
                const left = particle.life / particle.max;
                sprite.alpha = left < particle.fade ? left / particle.fade : 1;
            } else {
                sprite.alpha = Math.min(1, (1 - progress) * 1.6);
                sprite.scale.set(scale);
            }
        }
    }

    function burst(x, y, tint, count) {
        const total = reducedMotion ? Math.ceil(count / 2) : count;
        for (let i = 0; i < total; i += 1) {
            emit("spark", x, y, { tint, speed: 180 + Math.random() * 380, life: 0.5 + Math.random() * 0.6, scale: 0.35 + Math.random() * 0.4, gravity: 420 });
        }
        for (let i = 0; i < Math.ceil(total / 3); i += 1) {
            emit("glow", x, y, { tint, speed: 60 + Math.random() * 160, life: 0.5 + Math.random() * 0.4, scale: 0.9 + Math.random() * 0.8, gravity: 0, drag: 0.94 });
        }
    }

    function ring(x, y, tint, count, radius) {
        for (let i = 0; i < count; i += 1) {
            const angle = (Math.PI * 2 * i) / count;
            emit("spark", x + Math.cos(angle) * radius * 0.3, y + Math.sin(angle) * radius * 0.3, {
                tint, angle, speed: radius * 3.2, life: 0.55, scale: 0.45, gravity: 0, drag: 0.92,
            });
        }
    }

    function coinBurst(x, y, count, spread) {
        for (let i = 0; i < count; i += 1) {
            emit("coin", x, y, {
                angle: -Math.PI / 2 + (Math.random() - 0.5) * (spread || 2.4),
                speed: 380 + Math.random() * 520, life: 1.6 + Math.random() * 0.6,
                scale: 0.3 + Math.random() * 0.22, gravity: 900, drag: 0.992,
            });
        }
    }

    // A flash of light at a cell of `layer`, in that layer's coordinates.
    function flashIn(layer, x, y, tint, size) {
        const glow = new PIXI.Sprite(TEX.glow);
        glow.anchor.set(0.5);
        glow.position.set(x, y);
        glow.tint = tint;
        glow.blendMode = PIXI.BLEND_MODES.ADD;
        layer.addChild(glow);
        const scale = (size || CELL) / 64;
        tween(520, (p) => {
            glow.scale.set(scale * (0.6 + p * 1.8));
            glow.alpha = 1 - p;
        }, easeOutCubic).then(() => glow.destroy());
        const plate = new PIXI.Graphics();
        plate.beginFill(0xffffff, 1);
        plate.drawRoundedRect(-CELL / 2 + 6, -CELL / 2 + 6, CELL - 12, CELL - 12, 18);
        plate.endFill();
        plate.position.set(x, y);
        plate.blendMode = PIXI.BLEND_MODES.ADD;
        layer.addChild(plate);
        tween(280, (p) => { plate.alpha = 0.7 * (1 - p); }, easeOutQuad).then(() => plate.destroy());
    }
    const flash = (x, y, tint, size) => flashIn(fxLayer, x, y, tint, size);

    // A shaft of light dropping onto a cell of `layer`.
    function beamIn(layer, x, y, tint) {
        const beam = new PIXI.Sprite(TEX.beam);
        beam.anchor.set(0.5, 1);
        beam.position.set(x, y + CELL * 0.45);
        beam.tint = tint;
        beam.blendMode = PIXI.BLEND_MODES.ADD;
        layer.addChild(beam);
        tween(460, (p) => {
            beam.scale.set(1.15 - p * 0.6, Math.min(1, p * 4) * 1.1);
            beam.alpha = p < 0.25 ? 1 : 1 - (p - 0.25) / 0.75;
        }, easeLinear).then(() => beam.destroy());
    }

    let fountainRate = 0;
    function updateFountain(dt) {
        if (fountainRate <= 0) return;
        const rate = reducedMotion ? fountainRate / 2 : fountainRate;
        const count = rate * dt + Math.random();
        for (let i = 0; i < Math.floor(count); i += 1) {
            const x = designSize.w * (0.2 + Math.random() * 0.6);
            emit("coin", x, designSize.h + 40, {
                angle: -Math.PI / 2 + (Math.random() - 0.5) * 0.8,
                speed: 760 + Math.random() * 420, life: 2.1, scale: 0.32 + Math.random() * 0.26, gravity: 820, drag: 0.996,
            });
            if (Math.random() < 0.5) {
                emit("spark", x, designSize.h + 20, {
                    tint: Math.random() < 0.6 ? 0xffd24d : (Math.random() < 0.5 ? 0xff6a3a : 0x3affb0),
                    angle: -Math.PI / 2 + (Math.random() - 0.5) * 0.9,
                    speed: 600 + Math.random() * 360, life: 1.4, scale: 0.4 + Math.random() * 0.4, gravity: 620, drag: 0.995,
                });
            }
        }
    }

    // A comet that flies from one world point to another, leaving sparks.
    function comet(from, to, tint, duration, options) {
        const o = options || {};
        const head = new PIXI.Sprite(TEX.glow);
        head.anchor.set(0.5);
        head.blendMode = PIXI.BLEND_MODES.ADD;
        head.tint = tint;
        const size = o.size || 0.9;
        head.scale.set(size);
        const core = new PIXI.Sprite(TEX.spark);
        core.anchor.set(0.5);
        core.blendMode = PIXI.BLEND_MODES.ADD;
        core.scale.set(size * 0.6);
        fxWorld.addChild(head, core);
        const lift = o.lift ?? 90;
        const control = { x: (from.x + to.x) / 2 + (Math.random() - 0.5) * 120, y: Math.min(from.y, to.y) - lift };
        return tween(duration, (p) => {
            const q = 1 - p;
            head.x = q * q * from.x + 2 * q * p * control.x + p * p * to.x;
            head.y = q * q * from.y + 2 * q * p * control.y + p * p * to.y;
            core.position.copyFrom(head.position);
            core.rotation += 0.3;
            head.scale.set(size * (1 + p * 0.5));
            if (p < 1) emit("spark", head.x, head.y, { tint, speed: 30, life: 0.35, scale: 0.4, gravity: 0, drag: 0.9 });
        }, easeInOutQuad, o.tag || "banner").then(() => { head.destroy(); core.destroy(); });
    }

    // ------------------------------------------------------------ screen effects

    let shakePower = 0;
    let shakeDecay = 0;
    function shake(power, ms) {
        if (reducedMotion) return;
        if (power < shakePower) return;
        shakePower = power;
        shakeDecay = power / ((ms || 400) / 1000);
    }

    function flashScreen(strength, tint) {
        flashOverlay.tint = tint || 0xffffff;
        const peak = reducedMotion ? strength * 0.4 : strength;
        tween(380, (p) => { flashOverlay.alpha = peak * (1 - p); }, easeOutQuad);
    }

    // ------------------------------------------------------------ pond, lanterns and petals

    const koiData = [];
    for (let i = 0; i < 7; i += 1) {
        const sprite = new PIXI.Sprite(TEX.pondKoi[i % TEX.pondKoi.length]);
        sprite.anchor.set(0.5);
        pond.addChild(sprite);
        const size = 0.55 + Math.random() * 0.5;
        koiData.push({
            sprite, x: Math.random() * 1920, y: 1080 * (0.76 + Math.random() * 0.2), dir: Math.random() < 0.5 ? 1 : -1,
            speed: 30 + Math.random() * 40, size, phase: Math.random() * Math.PI * 2,
        });
    }

    const lanternData = [];
    for (let i = 0; i < 10; i += 1) {
        const sprite = new PIXI.Sprite(TEX.lantern);
        sprite.anchor.set(0.5);
        lanterns.addChild(sprite);
        lanternData.push({ sprite, x: Math.random(), y: Math.random() * 1.1, size: 0.12 + Math.random() * 0.22, phase: Math.random() * Math.PI * 2, rise: 0.008 + Math.random() * 0.012 });
    }

    const petalData = [];
    for (let i = 0; i < 40; i += 1) {
        const sprite = new PIXI.Sprite(TEX.petal);
        sprite.anchor.set(0.5);
        petals.addChild(sprite);
        petalData.push({
            sprite, x: Math.random(), y: Math.random(), phase: Math.random() * Math.PI * 2,
            fall: 0.025 + Math.random() * 0.04, drift: 0.01 + Math.random() * 0.02, size: 0.22 + Math.random() * 0.32, spin: (Math.random() - 0.5) * 3,
        });
    }

    const look = { bonus: 0 }; // 0..1 blend towards the bonus palette
    const parallax = { x: 0, y: 0, tx: 0, ty: 0 };
    const backdropBase = { cover: 1, x: 0, y: 0, w: 0, h: 0 };
    window.addEventListener("pointermove", (event) => {
        if (reducedMotion) return;
        parallax.tx = (event.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
        parallax.ty = (event.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
    });

    function updateBackdrop(time, dt) {
        const blend = Math.min(1, dt * 2.5);
        parallax.x += (parallax.tx - parallax.x) * blend;
        parallax.y += (parallax.ty - parallax.y) * blend;
        const { cover, x, y, w, h } = backdropBase;
        const px = parallax.x;
        const py = parallax.y;
        sky.position.set(x - px * 6, y - py * 4);
        skyBonus.position.copyFrom(sky.position);
        skyBonus.alpha = look.bonus;
        landscape.position.set(x - px * 22, y - py * 10);
        landscapeBonus.position.copyFrom(landscape.position);
        landscapeBonus.alpha = look.bonus;
        pond.position.copyFrom(landscape.position);
        pond.scale.set(cover);
        koiData.forEach((koi) => {
            koi.x += koi.dir * koi.speed * dt;
            if (koi.x > 2120) { koi.x = 2100; koi.dir = -1; koi.y = 1080 * (0.76 + Math.random() * 0.2); }
            if (koi.x < -200) { koi.x = -180; koi.dir = 1; koi.y = 1080 * (0.76 + Math.random() * 0.2); }
            const sway = Math.sin(time * 0.0016 + koi.phase);
            koi.sprite.position.set(koi.x, koi.y + sway * 6);
            koi.sprite.rotation = sway * 0.05;
            // Farther koi (higher on the pond) look smaller.
            const depth = 0.6 + ((koi.y / 1080) - 0.76) * 2;
            koi.sprite.scale.set(koi.dir * koi.size * depth, koi.size * depth * (0.92 + 0.08 * Math.sin(time * 0.006 + koi.phase)));
            koi.sprite.alpha = 0.38 + 0.12 * Math.sin(time * 0.0008 + koi.phase);
        });
        mistBack.position.set(w / 2 + Math.sin(time * 0.00009) * 80 * cover - px * 26, h * 0.86 + 10 * cover);
        mistFront.position.set(w / 2 + Math.sin(time * 0.00007 + 1.7) * 120 * cover - px * 34, h + 40 * cover);
        mistBack.alpha = 0.45;
        mistFront.alpha = 0.3 + 0.1 * Math.sin(time * 0.0005);
        vignette.alpha = 0.85 + look.bonus * 0.15;
        boardAura.tint = lerpColor(0x2affb0, 0xffa040, look.bonus);
        boardAura.alpha = 0.28 + 0.1 * Math.sin(time * 0.0012);
        lanternData.forEach((lantern) => {
            lantern.y -= lantern.rise * dt * (1 + look.bonus);
            if (lantern.y < -0.1) { lantern.y = 1.1; lantern.x = Math.random(); }
            lantern.sprite.x = (lantern.x + Math.sin(time * 0.0003 + lantern.phase) * 0.02) * w - px * 12;
            lantern.sprite.y = lantern.y * h * 0.75;
            lantern.sprite.scale.set(lantern.size * cover * 1.4);
            lantern.sprite.alpha = 0.5 + 0.3 * Math.sin(time * 0.002 + lantern.phase);
            lantern.sprite.rotation = Math.sin(time * 0.0009 + lantern.phase) * 0.08;
        });
        petalData.forEach((petal) => {
            petal.y += petal.fall * dt;
            petal.x += petal.drift * dt;
            if (petal.y > 1.05) { petal.y = -0.05; petal.x = Math.random() * 1.1 - 0.1; }
            if (petal.x > 1.05) petal.x = -0.05;
            petal.sprite.x = (petal.x + Math.sin(time * 0.0012 + petal.phase) * 0.02) * w - px * 40;
            petal.sprite.y = petal.y * h;
            petal.sprite.rotation += petal.spin * dt;
            petal.sprite.scale.set(petal.size * Math.max(0.6, cover) * Math.cos(time * 0.003 + petal.phase), petal.size * Math.max(0.6, cover));
            petal.sprite.alpha = 0.85;
            petal.sprite.tint = look.bonus > 0.5 ? 0xffd0a0 : 0xffffff;
        });
    }

    function setLook(value, duration) {
        const from = look.bonus;
        return tween(duration, (p) => { look.bonus = from + (value - from) * p; }, easeInOutSine);
    }

    // ------------------------------------------------------------ jackpot plaques

    const plaques = {};
    function plaqueSpec(level) {
        const big = level === "GRAND";
        return compact ? { w: big ? 236 : 190, h: big ? 50 : 42, big } : { w: big ? 270 : 214, h: big ? 54 : 46, big };
    }

    function buildPlaques() {
        plaqueRow.removeChildren().forEach((child) => child.destroy({ children: true }));
        const gap = compact ? 10 : 14;
        const specs = JACKPOT_ORDER.map(plaqueSpec);
        const width = specs.reduce((sum, spec) => sum + spec.w, 0) + gap * (specs.length - 1);
        let x = -width / 2;
        JACKPOT_ORDER.forEach((level, index) => {
            const spec = specs[index];
            const plaque = new PIXI.Container();
            const glow = new PIXI.Sprite(TEX.glow);
            glow.anchor.set(0.5);
            glow.tint = JACKPOT_TINT[level];
            glow.blendMode = PIXI.BLEND_MODES.ADD;
            glow.scale.set((spec.w * 1.3) / 64, (spec.h * 2.4) / 64);
            glow.alpha = 0.18;
            const texture = tex(art.plaque(level, spec.w, spec.h, 2));
            const sprite = new PIXI.Sprite(texture);
            sprite.scale.set(0.5);
            sprite.anchor.set(0.5);
            plaque.addChild(glow, sprite);
            const shine = attachShine(plaque);
            shine.setTexture(texture, 0.5);
            const label = makeText(level, spec.big ? STYLES.plaqueLabel : STYLES.plaqueLabelSmall);
            label.y = spec.big ? -12 : -10;
            const value = makeText("", spec.big ? STYLES.plaqueValue : STYLES.plaqueValueSmall);
            value.y = spec.big ? 9 : 7;
            plaque.addChild(label, value);
            plaque.position.set(x + spec.w / 2, 0);
            x += spec.w + gap;
            plaqueRow.addChild(plaque);
            const previous = plaques[level];
            plaques[level] = { plaque, glow, value, shine, phase: previous ? previous.phase : Math.random() * Math.PI * 2, boost: 0 };
        });
        updatePlaques();
    }

    function updatePlaques() {
        Object.keys(plaques).forEach((level) => { plaques[level].value.text = fmt(JACKPOTS[level] * bet()); });
    }

    function flashPlaque(level) {
        const entry = plaques[level];
        if (!entry) return;
        tween(1000, (p) => {
            entry.boost = Math.sin(p * Math.PI);
            entry.plaque.scale.set(1 + 0.14 * Math.sin(p * Math.PI));
        }, easeLinear);
        entry.shine.sweep(600);
        const { x, y } = toWorld(entry.plaque);
        burst(x, y, JACKPOT_TINT[level], 34);
        ring(x, y, 0xffffff, 18, 80);
    }

    // ------------------------------------------------------------ pots

    /*
     * The three pots above the reels. The colour of each coloured coin that
     * lands flies into the pot of that colour; the coins heaped inside rise out of the mouth as the pot
     * fills. The body and the heap are separate sprites: the heap sits behind
     * the body and is clipped at the mouth.
     */
    const POT_PX = TEX.pots.jade.width * POT_SCALE;
    const potY = (unit) => (unit - 50) / 100 * POT_PX;
    const MOUTH_Y = potY(22.4);
    const HEAP_TOP = 0.33; // first row of coins in the heap texture, as a fraction of its height

    class Pot {
        constructor(kind) {
            this.kind = kind;
            this.shown = 0;
            this.container = new PIXI.Container();
            this.rays = new PIXI.Sprite(TEX.rays);
            this.rays.anchor.set(0.5);
            this.rays.blendMode = PIXI.BLEND_MODES.ADD;
            this.rays.tint = POT_TINT[kind];
            this.rays.alpha = 0;
            this.rays.scale.set(0.5);
            this.rays.y = MOUTH_Y;
            this.glow = new PIXI.Sprite(TEX.glow);
            this.glow.anchor.set(0.5);
            this.glow.blendMode = PIXI.BLEND_MODES.ADD;
            this.glow.tint = POT_TINT[kind];
            this.glow.scale.set(POT_PX * 1.7 / 64);
            this.glow.y = -6;
            // `grower` swells the pot from its foot as it fills; `holder`
            // squashes, tips and trembles around its middle.
            this.grower = new PIXI.Container();
            this.grower.pivot.y = POT_PX / 2;
            this.grower.y = POT_PX / 2;
            this.holder = new PIXI.Container();
            this.heap = new PIXI.Sprite(TEX.heaps[kind]);
            this.heap.anchor.set(0.5, 0);
            this.heap.scale.set(POT_SCALE * 1.4, POT_SCALE * 0.8); // a wide mound of coins
            // The heap sits in front of the pot, cut to the opening: inside the
            // mouth it fills the dark hole, and above the rim it is a mound.
            this.heapMask = new PIXI.Graphics();
            this.heapMask.beginFill(0xffffff);
            this.heapMask.drawRect(-POT_PX, -POT_PX * 2, POT_PX * 2, POT_PX * 2 + MOUTH_Y);
            this.heapMask.drawEllipse(0, MOUTH_Y, 0.195 * POT_PX * 0.97, 0.038 * POT_PX);
            this.heapMask.endFill();
            this.heap.mask = this.heapMask;
            this.body = new PIXI.Sprite(TEX.pots[kind]);
            this.body.anchor.set(0.5);
            this.body.scale.set(POT_SCALE);
            this.holder.addChild(this.body, this.heap, this.heapMask);
            this.shine = attachShine(this.holder);
            this.shine.setTexture(TEX.pots[kind], POT_SCALE);
            // Name plate of the pot's feature, resting on the frame's top edge.
            // The pot itself shows how full it is: no numbers.
            this.plate = new PIXI.Container();
            this.plate.y = POT_PX / 2 + 4;
            const plateBg = new PIXI.Graphics();
            plateBg.beginFill(0x000000, 0.45);
            plateBg.drawRoundedRect(-79, -12, 158, 28, 12);
            plateBg.endFill();
            plateBg.lineStyle({ width: 2.5, color: 0x8a5a12, alpha: 1 });
            plateBg.beginFill(0x052019, 0.97);
            plateBg.drawRoundedRect(-77, -13, 154, 26, 11);
            plateBg.endFill();
            plateBg.lineStyle({ width: 1.2, color: POT_TINT[kind], alpha: 0.9 });
            plateBg.drawRoundedRect(-74, -10, 148, 20, 8);
            this.label = makeText(POT_LABELS[kind], STYLES.potLabel);
            this.plate.addChild(plateBg, this.label);
            this.feature = makeText("", STYLES.potFeature);
            this.feature.y = 6;
            this.feature.visible = false;
            this.grower.addChild(this.rays, this.glow, this.holder);
            this.container.addChild(this.grower, this.plate, this.feature);
            this.phase = Math.random() * Math.PI * 2;
            this.squash = 1;
            this.draw();
        }

        fraction() { return Math.min(1, this.shown / POTS.capacity); }

        // Stage of the pot (0 to 4): it changes size and heap in steps too, so
        // progress is easy to read at a glance.
        stage() { return Math.min(4, Math.floor(this.fraction() * 4 + 1e-6)); }

        draw() {
            const f = this.fraction();
            // The heap of coins rises out of the mouth as the pot fills; an
            // empty pot shows none.
            const rise = f <= 0 ? -10 : 8 + f * 32;
            const top = MOUTH_Y + 4 - rise;
            this.heap.y = top - HEAP_TOP * TEX.heaps[this.kind].height * this.heap.scale.y;
            this.heap.visible = f > 0;
            // The pot swells from 80% to 118% of its size, in four steps
            // with a smooth slope between them.
            const swell = 0.8 + 0.3 * (this.stage() / 4) + 0.08 * f;
            this.grower.scale.set(swell * (this.squash || 1), swell / (this.squash || 1));
        }

        setLevel(level, duration) {
            const from = this.shown;
            return tween(duration || 0, (p) => { this.shown = from + (level - from) * p; this.draw(); }, easeOutCubic);
        }

        update(time) {
            const f = this.fraction();
            const hot = Math.max(0, (f - 0.75) / 0.25);
            this.glow.alpha = 0.14 + 0.42 * f + (0.06 + 0.22 * hot) * Math.sin(time * (0.003 + 0.006 * hot) + this.phase);
            // A pot three quarters full trembles, harder as it nears the top.
            if (!this.busy) {
                this.holder.rotation = f >= 0.6 ? Math.sin(time * (0.03 + 0.03 * hot) + this.phase) * (0.012 + 0.05 * hot) : 0;
            }
            if (f > 0.3 && Math.random() < 0.03 * f + 0.06 * hot && this.container.worldAlpha > 0.5) {
                const point = toWorld(this.holder, (Math.random() - 0.5) * 30, MOUTH_Y - 8 - 30 * f);
                emit("spark", point.x, point.y, { tint: POT_TINT[this.kind], angle: -Math.PI / 2, speed: 40 + Math.random() * 60, life: 0.7, scale: 0.28, gravity: -30, drag: 0.97 });
            }
            // A nearly full pot spills a coin over its rim now and then.
            if (hot > 0 && !this.busy && Math.random() < 0.012 * hot && this.container.worldAlpha > 0.5) {
                const side = Math.random() < 0.5 ? -1 : 1;
                const point = toWorld(this.holder, side * 18, MOUTH_Y - 4);
                emit("coin", point.x, point.y, { angle: -Math.PI / 2 + side * 0.9, speed: 90 + Math.random() * 60, life: 0.9, scale: 0.09, gravity: 700 });
            }
            if (this.rays.alpha > 0) this.rays.rotation += 0.01;
        }

        mouth() { return toWorld(this.holder, 0, MOUTH_Y); }

        // A coin drops in: the pot gulps it (squash, then stretch).
        gulp() {
            return tween(380, (p) => {
                this.squash = 1 + 0.16 * Math.sin(p * Math.PI * 2) * (1 - p);
                this.draw();
            }, easeLinear).then(() => { this.squash = 1; this.draw(); });
        }

        // The pot reaches a new stage: it grows with a pop of light.
        levelUp() {
            const point = this.mouth();
            Sound.play("potLevel", this.stage());
            ring(point.x, point.y, POT_TINT[this.kind], 18, 80);
            burst(point.x, point.y, 0xffe9a0, 18);
            coinBurst(point.x, point.y - 6, 6, 1.0);
            this.shine.sweep(420);
            tween(520, (p) => { this.glow.scale.set(POT_PX * (1.7 + 0.9 * Math.sin(p * Math.PI)) / 64); }, easeLinear);
        }

        // The last coin fills the pot: it glows, trembles and shouts.
        brim() {
            const point = this.mouth();
            Sound.play("potFull", this.kind);
            flashScreen(0.25, POT_TINT[this.kind]);
            shake(6, 420);
            ring(point.x, point.y, POT_TINT[this.kind], 22, 90);
            burst(point.x, point.y, 0xffe9a0, 26);
            coinBurst(point.x, point.y, 10, 1.2);
            this.shine.sweep(500);
            tween(900, (p) => { this.rays.alpha = Math.min(0.6, p * 2); this.rays.scale.set(0.4 + 0.5 * easeOutCubic(p)); }, easeLinear);
            this.showFeature("¡LLENA!");
        }

        // Tip the pot towards the board while it pours coins.
        tip(direction, duration) {
            this.busy = true;
            return tween(duration, (p) => {
                this.holder.rotation = direction * 0.55 * Math.sin(p * Math.PI);
                this.holder.y = -10 * Math.sin(p * Math.PI);
            }, easeInOutSine).then(() => {
                this.holder.rotation = 0;
                this.holder.y = 0;
                this.busy = false;
            });
        }

        // The pot bursts: rays, a fountain of coins, and its level drains.
        async open(featureText) {
            const point = this.mouth();
            Sound.play("potOpen", this.kind);
            flashScreen(0.35, POT_TINT[this.kind]);
            shake(9, 520);
            ring(point.x, point.y, POT_TINT[this.kind], 26, 110);
            burst(point.x, point.y, 0xffe9a0, 30);
            coinBurst(point.x, point.y, 22, 1.4);
            this.shine.sweep(500);
            tween(1400, (p) => { this.rays.alpha = Math.min(0.75, p * 3); this.rays.scale.set(0.5 + 0.9 * easeOutCubic(p)); }, easeLinear);
            tween(420, (p) => this.holder.scale.set(1 + 0.25 * Math.sin(p * Math.PI)), easeLinear);
            this.setLevel(0, 1400);
            if (featureText) this.showFeature(featureText);
            await wait(700 * speed(), "banner");
        }

        showFeature(text) {
            this.feature.text = text;
            this.feature.visible = true;
            this.feature.alpha = 1;
            tween(420, (p) => this.feature.scale.set(0.3 + 0.7 * easeOutBack(p)), easeLinear);
        }

        hideFeature() {
            if (!this.feature.visible) return Promise.resolve();
            return tween(300, (p) => { this.feature.alpha = 1 - p; this.rays.alpha = Math.min(this.rays.alpha, 0.75 * (1 - p)); }, easeLinear)
                .then(() => { this.feature.visible = false; this.rays.alpha = 0; });
        }
    }

    const pots = {};
    POTS.order.forEach((kind) => {
        pots[kind] = new Pot(kind);
        potRow.addChild(pots[kind].container);
    });

    // ------------------------------------------------------------ layout

    let compact = false;
    let builtCompact = null;
    const worldBase = { x: 0, y: 0 };
    const screenSize = { w: 0, h: 0 };
    const BONUS_PLAQUE_Y = 36;
    const cabinet = { bonus: 0, free: 0 }; // 0..1: logo away and jackpots moved up for the bonus; free games counter in

    // Free games counter, in place of the logo while they run.
    const freePlate = new PIXI.Container();
    const freeGlow = new PIXI.Sprite(TEX.glow);
    freeGlow.anchor.set(0.5);
    freeGlow.blendMode = PIXI.BLEND_MODES.ADD;
    freeGlow.tint = FREE_TINT;
    freeGlow.alpha = 0.55;
    freeGlow.scale.set(640 / 64, 150 / 64);
    const freeBg = new PIXI.Graphics();
    freeBg.beginFill(0x000000, 0.45);
    freeBg.drawRoundedRect(-282, -32, 564, 70, 34);
    freeBg.endFill();
    freeBg.lineStyle({ width: 3, color: 0xc8902a, alpha: 1 });
    freeBg.beginFill(0x0c0830, 0.96);
    freeBg.drawRoundedRect(-280, -35, 560, 70, 33);
    freeBg.endFill();
    freeBg.lineStyle({ width: 1.6, color: FREE_TINT, alpha: 1 });
    freeBg.drawRoundedRect(-275, -30, 550, 60, 28);
    freeBg.lineStyle(0);
    freeBg.beginFill(0xffffff, 0.08);
    freeBg.drawRoundedRect(-262, -27, 524, 24, 12);
    freeBg.endFill();
    const freeTitle = makeText("GIROS GRATIS", STYLES.meter);
    freeTitle.position.set(-150, -12);
    const freeCount = makeText("", STYLES.meterNumber);
    freeCount.position.set(-150, 13);
    const freeWonLabel = makeText("GANADO", STYLES.meter);
    freeWonLabel.position.set(150, -12);
    const freeWon = makeText("", STYLES.meterNumber);
    freeWon.position.set(150, 13);
    const freeDivider = new PIXI.Graphics();
    freeDivider.beginFill(0xc8902a, 0.8);
    freeDivider.drawRect(-1, -22, 2, 44);
    freeDivider.endFill();
    freePlate.addChild(freeGlow, freeBg, freeDivider, freeTitle, freeCount, freeWonLabel, freeWon);
    freePlate.visible = false;
    world.addChildAt(freePlate, world.getChildIndex(logoGroup) + 1);

    function updateFreePlate() {
        if (!game.free) return;
        freeCount.text = `${game.free.played} DE ${game.free.total}`;
        freeWon.text = fmt(game.free.won);
    }

    // The counter jumps when a new free game starts.
    function popFreePlate() {
        Sound.play("respin");
        tween(320, (p) => freeCount.scale.set(1 + 0.3 * Math.sin(p * Math.PI)), easeLinear);
        tween(420, (p) => { freeGlow.alpha = 0.55 + 0.4 * Math.sin(p * Math.PI); }, easeLinear);
    }

    function placeCabinet() {
        logoGroup.alpha = (1 - cabinet.bonus) * (1 - cabinet.free);
        freePlate.alpha = cabinet.free * (1 - cabinet.bonus);
        freePlate.visible = freePlate.alpha > 0.01;
        plaqueRow.y = PLAQUE_Y + (BONUS_PLAQUE_Y - PLAQUE_Y) * cabinet.bonus;
        plaqueRow.alpha = bonusLayout.hidePlaques ? 1 - cabinet.bonus : 1;
    }

    function layout() {
        const width = Math.max(320, host.clientWidth);
        const height = Math.max(240, host.clientHeight);
        screenSize.w = width;
        screenSize.h = height;
        app.renderer.resize(width, height);
        compact = width < 760 || width / height < 1.25;
        const design = compact ? DESIGN.compact : DESIGN.wide;
        designSize.w = design.w;
        designSize.h = design.h;
        const scale = Math.min(width / design.w, height / design.h);
        world.scale.set(scale);
        worldBase.x = (width - design.w * scale) / 2;
        worldBase.y = (height - design.h * scale) / 2;
        world.position.set(worldBase.x, worldBase.y);
        const frameX = (design.w - FRAME_W) / 2;
        board.position.set(frameX, FRAME_Y);
        logoGroup.position.set(design.w / 2, LOGO_Y);
        freePlate.position.set(design.w / 2, LOGO_Y);
        if (builtCompact !== compact) {
            builtCompact = compact;
            buildPlaques();
        }
        plaqueRow.x = design.w / 2;
        potRow.position.set(design.w / 2, POT_Y);
        const spacing = compact ? 272 : POT_SPACING;
        POTS.order.forEach((kind, index) => { pots[kind].container.x = (index - 1) * spacing; });
        pillarLeft.visible = !compact;
        pillarRight.visible = !compact;
        // Beside the frame, but never with the pole cut by the screen edge.
        const visible = worldBase.x / scale;
        const pillarOffset = Math.min(frameArt.margin + pillarPole / 2 - 12, frameX + visible - pillarPole / 2 - 4);
        const pillarBottom = FRAME_Y + FRAME_H + 44;
        pillarLeft.position.set(frameX - pillarOffset, pillarBottom);
        pillarRight.position.set(frameX + FRAME_W + pillarOffset, pillarBottom);
        bannerRoot.position.set(design.w / 2, FRAME_Y + FRAME_H / 2 - 40);
        bannerRoot.designWidth = design.w;
        ribbon.position.set(design.w / 2, FRAME_Y + FRAME_H + 2);

        const cover = Math.max(width / TEX.sky.width, height / TEX.sky.height) * 1.06;
        backdropBase.cover = cover;
        backdropBase.w = width;
        backdropBase.h = height;
        backdropBase.x = (width - TEX.sky.width * cover) / 2;
        backdropBase.y = (height - TEX.sky.height * cover) / 2;
        [sky, skyBonus, landscape, landscapeBonus].forEach((sprite) => sprite.scale.set(cover));
        mistBack.scale.set(Math.max(width / TEX.mist.width, cover) * 1.5);
        mistFront.scale.set(Math.max(width / TEX.mist.width, cover) * 1.8, Math.max(width / TEX.mist.width, cover) * 1.2);
        vignette.width = width;
        vignette.height = height;
        flashOverlay.clear();
        flashOverlay.beginFill(0xffffff, 1);
        flashOverlay.drawRect(0, 0, width, height);
        flashOverlay.endFill();
        if (bonusLayout.boards.length) layoutBonus();
        placeCabinet();
    }

    // ------------------------------------------------------------ bonus layout

    // The bonus boards are fitted to the screen area below the jackpots: one
    // board, or two side by side or stacked, whichever lets them be larger.
    const BOARD_BOX = { w: FRAME_W + 44, h: BONUS_FRAME_H + 60, gap: 34 };
    const bonusLayout = { boards: [], hidePlaques: false, stacked: false, scale: 1 };

    function layoutBonus() {
        const count = bonusLayout.boards.length;
        if (!count) return;
        const scale = world.scale.x;
        bonusLayout.hidePlaques = compact && count > 1;
        const topWorld = bonusLayout.hidePlaques ? -worldBase.y / scale + 6 : BONUS_PLAQUE_Y + plaqueSpec("GRAND").h / 2 + 10;
        const top = worldBase.y + topWorld * scale;
        const rect = { x: 8, y: top, w: screenSize.w - 16, h: screenSize.h - top - 8 };
        const { w, h, gap } = BOARD_BOX;
        const side = Math.min(rect.w / (count * w + (count - 1) * gap), rect.h / h);
        const stack = Math.min(rect.w / w, rect.h / (count * h + (count - 1) * gap));
        const stacked = count > 1 && stack > side;
        const screenScale = Math.min(stacked ? stack : side, scale * 1.15);
        const local = screenScale / scale;
        bonusLayout.stacked = stacked;
        bonusLayout.scale = local;
        const totalW = stacked ? w : count * w + (count - 1) * gap;
        const totalH = stacked ? count * h + (count - 1) * gap : h;
        bonusLayout.boards.forEach((entry, index) => {
            entry.root.position.set(
                (stacked ? 0 : index * (w + gap)) + 22,
                (stacked ? index * (h + gap) : 0) + 30,
            );
        });
        const centerX = (rect.x + rect.w / 2 - worldBase.x) / scale;
        const centerY = (rect.y + rect.h / 2 - worldBase.y) / scale;
        bonusRoot.scale.set(local);
        bonusRoot.position.set(centerX - (totalW * local) / 2, centerY - (totalH * local) / 2);
        bonusLayout.center = { x: centerX, y: centerY };
        bonusLayout.boards.forEach((entry) => entry.placeOverlays && entry.placeOverlays());
        placeSum();
    }

    new ResizeObserver(layout).observe(host);
    window.addEventListener("orientationchange", () => setTimeout(layout, 200));

    // ------------------------------------------------------------ ticker

    const pulsing = new Map(); // display object -> base scale
    const anticipating = new Set();
    let elapsedTime = 0;
    let idleClock = 0;
    let plaqueClock = 0;
    let plaqueTurn = 0;
    const tickers = new Set(); // per-frame callbacks of the bonus boards

    app.ticker.add(() => {
        const ms = Math.min(app.ticker.deltaMS, 100);
        const dt = ms / 1000;
        elapsedTime += ms;
        stepTimeline(ms);
        reels.forEach((reel) => reel.update(dt));
        updateParticles(dt);
        updateFountain(dt);
        updateBackdrop(elapsedTime, dt);
        Object.values(pots).forEach((pot) => pot.update(elapsedTime));
        tickers.forEach((callback) => {
            try { callback(dt, elapsedTime); } catch (error) { console.error(error); tickers.delete(callback); }
        });

        const pulse = 1 + 0.075 * Math.sin(elapsedTime * 0.012);
        pulsing.forEach((base, object) => object.scale.set(base.x * pulse, base.y * pulse));
        coinViews.forEach((view) => {
            view.halo.rotation = elapsedTime * 0.0007 + view.phase;
            const gem = view.kind && view.kind !== "gold";
            view.halo.alpha = (gem ? 0.85 : 0.7) + (gem ? 0.15 : 0.25) * Math.sin(elapsedTime * (gem ? 0.008 : 0.004) + view.phase);
        });
        Object.values(plaques).forEach((entry) => {
            entry.glow.alpha = 0.16 + 0.1 * Math.sin(elapsedTime * 0.002 + entry.phase) + entry.boost * 0.8;
        });

        anticipating.forEach((reel) => {
            anticipationGlows[reel].alpha = 0.55 + 0.45 * Math.sin(elapsedTime * 0.02);
            if (Math.random() < 0.7) {
                const side = Math.random() < 0.5 ? 4 : CELL - 4;
                const point = innerToWorld(reel * CELL + side, BOARD_H * Math.random());
                emit("spark", point.x, point.y, { tint: Math.random() < 0.5 ? 0xffd24d : 0x3affb0, angle: -Math.PI / 2, speed: 120 + Math.random() * 120, life: 0.6, scale: 0.3, gravity: -60, drag: 0.98 });
            }
        });

        // Idle attract: an occasional shine on a high symbol, a pot and the jackpots.
        idleClock += ms;
        plaqueClock += ms;
        if (idleClock > 2300) {
            idleClock = 0;
            if (game.state === "IDLE" && !game.busy && !bannerOpen && game.introDone) attract();
        }
        if (plaqueClock > 3400) {
            plaqueClock = 0;
            const entry = plaques[JACKPOT_ORDER[(JACKPOT_ORDER.length - 1) - (plaqueTurn % JACKPOT_ORDER.length)]];
            if (entry) entry.shine.sweep(900);
            if (plaqueTurn % 3 === 0 && !game.inBonus) logoShine.sweep(1300);
            plaqueTurn += 1;
        }

        let offsetX = 0;
        let offsetY = 0;
        if (shakePower > 0) {
            shakePower = Math.max(0, shakePower - shakeDecay * dt);
            offsetX = (Math.random() - 0.5) * 2 * shakePower;
            offsetY = (Math.random() - 0.5) * 2 * shakePower;
        }
        world.position.set(worldBase.x + offsetX * world.scale.x, worldBase.y + offsetY * world.scale.y);
    });

    let attractTurn = 0;
    function attract() {
        attractTurn += 1;
        if (attractTurn % 3 === 0) {
            const kind = POTS.order[Math.floor(Math.random() * POTS.order.length)];
            pots[kind].shine.sweep(800);
            return;
        }
        const candidates = [];
        reels.forEach((reel) => {
            for (let row = 0; row < ROWS; row += 1) {
                const view = reel.viewAt(row);
                if (view.cell && !LOW_SYMBOLS.has(view.cell.id)) candidates.push(view);
            }
        });
        if (!candidates.length) return;
        const view = candidates[Math.floor(Math.random() * candidates.length)];
        view.shine.sweep(750);
    }

    // ------------------------------------------------------------ DOM / HUD

    const dom = {
        body: document.body,
        balance: $("balance"),
        bet: $("bet"),
        win: $("win"),
        message: $("message"),
        spin: $("spinBtn"),
        spinLabel: $("spinLabel"),
        turbo: $("turboBtn"),
        auto: $("autoBtn"),
        autoMenu: $("autoMenu"),
        betDown: $("betDown"),
        betUp: $("betUp"),
        denom: $("denomBtn"),
        denomValue: $("denomValue"),
        denomMenu: $("denomMenu"),
        refill: $("refillBtn"),
        demo: $("demoBtn"),
        demoMenu: $("demoMenu"),
        forceButtons: {
            bonus: $("forceBonusBtn"),
            jade: $("forceJadeBtn"),
            red: $("forceRedBtn"),
            blue: $("forceBlueBtn"),
            all: $("forceAllBtn"),
            free: $("forceFreeBtn"),
        },
        previewButtons: {
            MAJOR: $("previewMajorBtn"),
            GRAND: $("previewGrandBtn"),
        },
        mute: $("muteBtn"),
        music: $("musicBtn"),
        fullscreen: $("fullscreenBtn"),
        paytableBtn: $("paytableBtn"),
        paytable: $("paytable"),
        paytableBody: $("paytableBody"),
        paytableClose: $("paytableClose"),
        splash: $("splash"),
        play: $("playBtn"),
    };

    const IDLE_MESSAGE = "¡Buena suerte!";

    function setMessage(text, tone) {
        dom.message.textContent = text;
        dom.message.dataset.tone = tone || "";
    }

    function setState(state) {
        game.state = state;
        dom.body.dataset.state = state;
        updateControls();
    }

    function updateControls() {
        const idle = game.state === "IDLE" && !game.busy;
        const auto = game.autoLeft > 0;
        dom.spin.disabled = false;
        dom.spinLabel.textContent = auto ? `PARAR (${game.autoLeft === Infinity ? "∞" : game.autoLeft})`
            : (game.state === "SPINNING" ? "PARAR" : (idle ? "GIRAR" : "SALTAR"));
        dom.spin.classList.toggle("is-stop", auto || game.state === "SPINNING");
        dom.spin.classList.toggle("is-idle", idle && !auto);
        const betLocked = !idle || auto;
        dom.betDown.disabled = betLocked || game.betIndex === 0;
        dom.betUp.disabled = betLocked || game.betIndex === DEMO.betCredits.length - 1;
        dom.denom.disabled = betLocked;
        if (betLocked) closeDenomMenu();
        dom.refill.disabled = !idle;
        Object.entries(dom.forceButtons).forEach(([kind, button]) => {
            button.disabled = !idle || auto;
            const price = button.querySelector(".force-cost");
            if (price) price.textContent = `Cuesta ${fmt(spinCost(kind))}`;
        });
        Object.values(dom.previewButtons).forEach((button) => { button.disabled = !idle || auto; });
        dom.demo.disabled = !idle || auto;
        if (dom.demo.disabled) closeDemoMenu();
        dom.auto.disabled = !auto && !idle;
        dom.auto.classList.toggle("is-on", auto);
        dom.auto.setAttribute("aria-pressed", String(auto));
        dom.turbo.setAttribute("aria-pressed", String(game.turbo));
    }

    function updateHUD() {
        dom.balance.textContent = fmt(game.balance);
        dom.bet.textContent = fmt(bet());
        dom.denomValue.textContent = denominationLabel(denomination());
        dom.win.textContent = fmt(game.roundWin);
        updatePlaques();
        updateControls();
    }

    function credit(amount) {
        if (amount <= 0) return;
        game.balance += amount;
        game.roundWin += amount;
        dom.balance.textContent = fmt(game.balance);
        dom.balance.classList.remove("is-bump");
        void dom.balance.offsetWidth;
        dom.balance.classList.add("is-bump");
    }

    // ------------------------------------------------------------ win ribbon

    let ribbonToken = 0;

    function ribbonShow(from, to, duration) {
        ribbonToken += 1;
        ribbon.visible = true;
        ribbonAmount.text = fmt(from);
        tween(220, (p) => {
            ribbon.alpha = Math.max(ribbon.alpha, p);
            ribbon.scale.set(0.85 + 0.15 * easeOutBack(p));
        }, easeLinear);
        let lastTick = 0;
        const count = duration > 0 && to > from
            ? tween(duration, (p) => {
                ribbonAmount.text = fmt(from + (to - from) * p);
                dom.win.textContent = fmt(from + (to - from) * p);
                if (elapsedTime - lastTick > 65 && p < 1) { lastTick = elapsedTime; Sound.play("tick"); }
            }, easeOutQuad, "banner")
            : Promise.resolve();
        return count.then(() => {
            ribbonAmount.text = fmt(to);
            dom.win.textContent = fmt(to);
            tween(260, (p) => ribbonAmount.scale.set(1 + 0.25 * Math.sin(p * Math.PI)), easeLinear);
        });
    }

    function ribbonHide() {
        if (!ribbon.visible) return;
        const token = ribbonToken;
        tween(200, (p) => { if (token === ribbonToken) ribbon.alpha = Math.min(ribbon.alpha, 1 - p); }, easeLinear)
            .then(() => { if (token === ribbonToken) ribbon.visible = false; });
    }

    // ------------------------------------------------------------ win display

    let cycleToken = null;

    function clearPulsing() {
        pulsing.forEach((base, object) => { if (!object.destroyed) object.scale.set(base.x, base.y); });
        pulsing.clear();
    }

    function clearHighlight() {
        highlightLayer.clear();
        highlightGlow.removeChildren().forEach((child) => child.destroy());
        clearPulsing();
    }

    function clearWinDisplay() {
        cycleToken = null;
        skip("cycle");
        linesLayer.clear();
        clearHighlight();
        reels.forEach((reel) => reel.views.forEach((view) => { view.alpha = 1; }));
    }

    function drawLines(lineWins) {
        linesLayer.clear();
        lineWins.forEach((win) => {
            const color = LINE_COLORS[win.line];
            const points = PAYLINES[win.line].map((row, reel) => cellCenter(reel, row));
            points[0] = { x: -12, y: points[0].y };
            points[points.length - 1] = { x: BOARD_W + 12, y: points[points.length - 1].y };
            [[18, color, 0.16], [8, color, 0.5], [4.5, color, 1], [1.6, 0xffffff, 0.9]].forEach(([width, tint, alpha]) => {
                linesLayer.lineStyle({ width, color: tint, alpha, join: PIXI.LINE_JOIN.ROUND, cap: PIXI.LINE_CAP.ROUND });
                linesLayer.moveTo(points[0].x, points[0].y);
                for (let i = 1; i < points.length; i += 1) linesLayer.lineTo(points[i].x, points[i].y);
            });
        });
        linesLayer.lineStyle(0);
    }

    function pulseObject(object) {
        if (pulsing.has(object)) return;
        pulsing.set(object, { x: object.scale.x, y: object.scale.y });
    }

    function highlightCells(cells, color) {
        clearHighlight();
        const tint = color || 0xffd24d;
        const keys = new Set(cells.map(([reel, row]) => `${reel}-${row}`));
        reels.forEach((reel, reelIndex) => {
            for (let row = 0; row < ROWS; row += 1) {
                const view = reel.viewAt(row);
                const lit = keys.has(`${reelIndex}-${row}`);
                view.alpha = lit ? 1 : 0.36;
                if (lit) pulseObject(view);
            }
        });
        cells.forEach(([reel, row]) => {
            const x = reel * CELL;
            const y = row * CELL;
            const glow = new PIXI.Sprite(TEX.glow);
            glow.anchor.set(0.5);
            glow.blendMode = PIXI.BLEND_MODES.ADD;
            glow.tint = tint;
            glow.alpha = 0.45;
            glow.scale.set((CELL * 1.25) / 64);
            glow.position.set(x + CELL / 2, y + CELL / 2);
            highlightGlow.addChild(glow);
            highlightLayer.lineStyle({ width: 12, color: tint, alpha: 0.22 });
            highlightLayer.drawRoundedRect(x + 6, y + 6, CELL - 12, CELL - 12, 18);
            highlightLayer.lineStyle({ width: 4, color: tint, alpha: 1 });
            highlightLayer.drawRoundedRect(x + 6, y + 6, CELL - 12, CELL - 12, 18);
            highlightLayer.lineStyle({ width: 1.4, color: 0xffffff, alpha: 0.8 });
            highlightLayer.drawRoundedRect(x + 9, y + 9, CELL - 18, CELL - 18, 15);
        });
        highlightLayer.lineStyle(0);
    }

    function uniqueCells(list) {
        const seen = new Map();
        list.forEach(([reel, row]) => seen.set(`${reel}-${row}`, [reel, row]));
        return Array.from(seen.values());
    }

    function describeLine(win) {
        const name = SYMBOLS[win.symbol].name.replace(/ \(.*\)$/, "");
        return `Línea ${win.line + 1}: ${win.count}× ${name} · ${fmt(win.pay)}${win.multiplier > 1 ? ` (×${win.multiplier})` : ""}`;
    }

    function shineCells(cells) {
        cells.forEach(([reelIndex, row]) => reels[reelIndex].viewAt(row).shine.sweep(650));
    }

    async function startLineCycle(lineWins) {
        if (lineWins.length < 2) return;
        const token = {};
        cycleToken = token;
        await wait(900, "cycle");
        let index = 0;
        while (cycleToken === token) {
            const win = lineWins[index % lineWins.length];
            drawLines([win]);
            highlightCells(win.cells, LINE_COLORS[win.line]);
            shineCells(win.cells);
            setMessage(describeLine(win), "win");
            index += 1;
            await wait(1400, "cycle");
        }
    }

    async function presentWins(result) {
        const scatterPay = result.scatter && result.scatter.pay ? result.scatter : null;
        const lit = uniqueCells(result.lineWins.flatMap((win) => win.cells).concat(scatterPay ? scatterPay.cells : []));
        highlightCells(lit);
        drawLines(result.lineWins);
        shineCells(lit);
        lit.forEach(([reel, row]) => {
            const { x, y } = cellWorld(reel, row);
            burst(x, y, 0xffd24d, 9);
        });
        Sound.play("win");
        const best = result.lineWins.slice().sort((a, b) => b.pay - a.pay)[0];
        const parts = [];
        if (best) parts.push(`${describeLine(best)}${result.lineWins.length > 1 ? ` · ${result.lineWins.length} líneas` : ""}`);
        if (scatterPay) parts.push(`${scatterPay.count}× ${SYMBOLS.SCATTER.name} · ${fmt(scatterPay.pay)}`);
        setMessage(`Ganaste ${fmt(result.total)} · ${parts.join(" · ")}`, "win");
        const from = game.roundWin - result.total;
        if (result.total >= DEMO.bigWinMultiple * bet()) {
            await bigWin(result.total);
            await ribbonShow(game.roundWin, game.roundWin, 0);
        } else {
            const multiple = result.total / bet();
            if (multiple >= 5) shake(3, 300);
            const duration = Math.min(1500, 380 + multiple * 140) * speed();
            await ribbonShow(from, game.roundWin, duration);
            await wait((game.autoLeft ? 450 : 650) * speed(), "banner");
        }
    }

    // ------------------------------------------------------------ banners

    let bannerOpen = false;

    function bannerLayer(tint) {
        const layer = new PIXI.Container();
        bannerRoot.addChild(layer);
        const shade = new PIXI.Graphics();
        shade.beginFill(0x010806, 0.72);
        shade.drawRect(-1600, -1400, 3200, 2800);
        shade.endFill();
        shade.alpha = 0;
        const raysBack = new PIXI.Sprite(TEX.rays);
        raysBack.anchor.set(0.5);
        raysBack.tint = tint;
        raysBack.blendMode = PIXI.BLEND_MODES.ADD;
        raysBack.scale.set(2.3);
        raysBack.alpha = 0.4;
        const raysFront = new PIXI.Sprite(TEX.rays);
        raysFront.anchor.set(0.5);
        raysFront.tint = 0xffffff;
        raysFront.blendMode = PIXI.BLEND_MODES.ADD;
        raysFront.scale.set(1.6);
        raysFront.alpha = 0.22;
        const halo = new PIXI.Sprite(TEX.glow);
        halo.anchor.set(0.5);
        halo.tint = tint;
        halo.blendMode = PIXI.BLEND_MODES.ADD;
        halo.scale.set(12, 6.5);
        halo.alpha = 0.55;
        const content = new PIXI.Container();
        layer.addChild(shade, halo, raysBack, raysFront, content);
        const spin = (delta) => {
            raysBack.rotation += delta * 0.006;
            raysFront.rotation -= delta * 0.009;
        };
        app.ticker.add(spin);
        return {
            layer, shade, raysBack, raysFront, halo, content,
            close() {
                app.ticker.remove(spin);
                layer.destroy({ children: true });
                bannerOpen = bannerRoot.children.length > 0;
            },
        };
    }

    function fitTitle(text) {
        const maxWidth = (bannerRoot.designWidth || 1000) - 80;
        const scale = text.width > maxWidth ? maxWidth / text.width : 1;
        text.scale.set(scale);
        return scale;
    }

    async function banner(options) {
        const { title, subtitle, kicker = null, amount = null, duration = 1800, fountain = false, sound = null, tint = 0xffd24d } = options;
        bannerOpen = true;
        const parts = bannerLayer(tint);
        const { content, shade } = parts;
        let y = amount === null ? -24 : -62;
        if (kicker) {
            const kickerText = makeText(kicker, STYLES.bannerKicker);
            kickerText.y = y - 66;
            content.addChild(kickerText);
        }
        const titleText = makeText(title, STYLES.bannerTitle);
        titleText.y = y;
        fitTitle(titleText);
        content.addChild(titleText);
        if (subtitle) {
            const subtitleText = makeText(subtitle, STYLES.bannerSubtitle);
            subtitleText.y = amount === null ? 52 : 8;
            content.addChild(subtitleText);
        }
        let amountText = null;
        if (amount !== null) {
            amountText = makeText("0", STYLES.bannerAmount);
            amountText.y = 82;
            content.addChild(amountText);
        }
        Sound.play("whoosh");
        if (sound) Sound.play(sound);
        flashScreen(0.28, tint);
        if (fountain) fountainRate = 80;
        await tween(340, (p) => {
            shade.alpha = p;
            content.scale.set(0.35 + 0.65 * easeOutBack(p));
            content.alpha = Math.min(1, p * 2);
        }, easeLinear);
        if (amountText) {
            let lastTick = 0;
            await tween(Math.min(2400, 900 + (amount / bet()) * 25) * speed(), (p) => {
                amountText.text = fmt(amount * p);
                if (elapsedTime - lastTick > 70 && p < 1) { lastTick = elapsedTime; Sound.play(Math.random() < 0.3 ? "coin" : "tick"); }
            }, easeOutCubic, "banner");
            amountText.text = fmt(amount);
            tween(320, (p) => amountText.scale.set(1 + 0.22 * Math.sin(p * Math.PI)), easeLinear);
        }
        await wait(duration * (game.autoLeft || game.turbo ? 0.6 : 1), "banner");
        fountainRate = 0;
        await tween(240, (p) => { parts.layer.alpha = 1 - p; }, easeLinear);
        parts.close();
    }

    // Tiered big win: the counter climbs and the title upgrades on the way.
    async function bigWin(amount) {
        bannerOpen = true;
        const reached = TIERS.filter((tier) => amount >= tier.multiple * bet());
        const parts = bannerLayer(reached[0].tint);
        const { content, shade, raysBack, halo } = parts;
        const titleText = makeText(reached[0].title, STYLES.bannerTitle);
        titleText.y = -40;
        let titleScale = fitTitle(titleText);
        const amountText = makeText("0", STYLES.bannerAmount);
        amountText.y = 62;
        content.addChild(titleText, amountText);
        Sound.play("bigwin");
        flashScreen(0.5, 0xffe9a0);
        shake(8, 500);
        fountainRate = 70;
        const center = { x: bannerRoot.x, y: bannerRoot.y };
        coinBurst(center.x, center.y + 40, 26);
        await tween(380, (p) => {
            shade.alpha = p;
            content.scale.set(0.3 + 0.7 * easeOutBack(p));
            content.alpha = Math.min(1, p * 2);
        }, easeLinear);

        let tierIndex = 0;
        const upgrade = (index) => {
            tierIndex = index;
            const tier = TIERS[index];
            titleText.text = tier.title;
            titleScale = fitTitle(titleText);
            raysBack.tint = tier.tint;
            halo.tint = tier.tint;
            Sound.play("tier", index);
            flashScreen(0.45, tier.tint);
            shake(9 + index * 4, 650);
            fountainRate = 70 + index * 55;
            coinBurst(center.x, center.y + 40, 30 + index * 10);
            ring(center.x, center.y - 40, tier.tint, 28, 140);
            tween(460, (p) => titleText.scale.set(titleScale * (1.45 - 0.45 * p)), easeOutBack);
        };
        const duration = (2600 + (reached.length - 1) * 1900) * (game.turbo || game.autoLeft ? 0.6 : 1);
        let lastTick = 0;
        const winBase = game.roundWin - amount;
        await tween(duration, (p) => {
            const shown = amount * p;
            amountText.text = fmt(shown);
            dom.win.textContent = fmt(winBase + shown);
            let target = tierIndex;
            while (target + 1 < reached.length && shown >= TIERS[target + 1].multiple * bet()) target += 1;
            if (target !== tierIndex) upgrade(target);
            if (elapsedTime - lastTick > 70 && p < 1) { lastTick = elapsedTime; Sound.play(Math.random() < 0.35 ? "coin" : "tick"); }
        }, easeInOutSine, "banner");
        amountText.text = fmt(amount);
        dom.win.textContent = fmt(game.roundWin);
        tween(360, (p) => amountText.scale.set(1 + 0.25 * Math.sin(p * Math.PI)), easeLinear);
        await wait(1900 * (game.turbo || game.autoLeft ? 0.6 : 1), "banner");
        fountainRate = 0;
        await tween(260, (p) => { parts.layer.alpha = 1 - p; }, easeLinear);
        parts.close();
    }

    // ------------------------------------------------------------ anticipation

    const anticipationStops = new Map();

    function startAnticipation(reel) {
        anticipationGlows[reel].visible = true;
        anticipating.add(reel);
        anticipationStops.set(reel, Sound.anticipation());
    }

    function stopAnticipation(reel) {
        anticipationGlows[reel].visible = false;
        anticipating.delete(reel);
        const stop = anticipationStops.get(reel);
        if (stop) stop();
        anticipationStops.delete(reel);
    }

    // ------------------------------------------------------------ reel spin

    function onReelLanded(reelIndex, column) {
        Sound.play("stop", reelIndex);
        stopAnticipation(reelIndex);
        column.forEach((cell, row) => {
            const { x, y } = cellCenter(reelIndex, row);
            const point = innerToWorld(x, y);
            if (cell.id === "COIN") {
                const kind = coinKind(cell);
                flash(x, y, COIN_TINT[kind], CELL * 1.3);
                ring(point.x, point.y, kind === "gold" ? 0xffe9a0 : COIN_TINT[kind], 14, 60);
                Sound.play("link");
            } else if (cell.id === "WILD") {
                burst(point.x, point.y, 0x3affb0, 8);
            } else if (cell.id === "SCATTER") {
                flash(x, y, FREE_TINT, CELL * 1.4);
                ring(point.x, point.y, 0xd8d0ff, 16, 70);
                Sound.play("scatter");
            }
        });
    }

    async function runReels(grid) {
        game.quickStop = false;
        const stopLoop = Sound.spinLoop();
        const starts = reels.map((reel, order) => wait(order * 60 * speed()).then(() => reel.start()));
        await Promise.all(starts);
        const landings = [];
        let coinsSoFar = 0;
        let scattersSoFar = 0;
        for (let index = 0; index < REELS; index += 1) {
            let delay = index === 0 ? 440 * speed() : 160 * speed();
            // Tease the next reel when the bonus or the free games are close.
            const coinTease = coinsSoFar >= BONUS.trigger - 2 && coinsSoFar < BONUS.trigger;
            const anticipate = !game.quickStop && index > 0 && (coinTease || scattersSoFar >= 2);
            if (anticipate) {
                delay += 1100 * speed();
                startAnticipation(index);
            }
            await wait(game.quickStop ? 40 : delay, "reels");
            if (index === REELS - 1) stopLoop();
            const column = grid[index];
            landings.push(reels[index].stop(column).then(() => onReelLanded(index, column)));
            coinsSoFar += column.filter((cell) => cell.id === "COIN").length;
            scattersSoFar += column.filter((cell) => cell.id === "SCATTER").length;
        }
        await Promise.all(landings);
        stopLoop();
        await wait(150 * speed());
    }

    function quickStop() {
        if (game.state !== "SPINNING") return;
        game.quickStop = true;
        skip("reels");
    }

    // ------------------------------------------------------------ coins into the pots

    /*
     * A coin flying through the world: it rises, spins on its edge and
     * follows a curve to `to`. With `sink` it drops into a pot's mouth from
     * above and fades as it goes in.
     */
    function flyCoin(from, to, kind, options) {
        const o = options || {};
        const texture = TEX.coins[kind];
        const sprite = new PIXI.Sprite(texture);
        sprite.anchor.set(0.5);
        const halo = new PIXI.Sprite(TEX.glow);
        halo.anchor.set(0.5);
        halo.blendMode = PIXI.BLEND_MODES.ADD;
        halo.tint = COIN_TINT[kind];
        fxWorld.addChild(halo, sprite);
        const base = fitScale(texture);
        const start = o.from ?? 1;
        const end = o.to ?? 0.45;
        const lift = o.lift ?? 150;
        const tint = COIN_TINT[kind];
        // Over the pot and then straight down into it, or a plain arc.
        const control = o.sink
            ? { x: to.x + (from.x - to.x) * 0.18, y: Math.min(from.y, to.y) - lift }
            : { x: (from.x + to.x) / 2, y: Math.min(from.y, to.y) - lift };
        const turns = o.turns ?? 2.5;
        return tween(o.duration || 700, (p) => {
            const q = 1 - p;
            const x = q * q * from.x + 2 * q * p * control.x + p * p * to.x;
            const y = q * q * from.y + 2 * q * p * control.y + p * p * to.y;
            const scale = base * (start + (end - start) * p) * (p < 0.12 ? 1 + 0.25 * Math.sin((p / 0.12) * Math.PI) : 1);
            sprite.position.set(x, y);
            sprite.scale.set(scale * Math.max(0.18, Math.abs(Math.cos(p * Math.PI * turns))), scale);
            halo.position.set(x, y);
            halo.scale.set(scale * 2.2);
            halo.alpha = 0.7;
            if (o.sink && p > 0.78) {
                const fade = (p - 0.78) / 0.22;
                sprite.alpha = 1 - fade;
                halo.alpha = 0.7 * (1 - fade);
            }
            if (p < 1 && Math.random() < 0.8) emit("spark", x, y, { tint, speed: 30, life: 0.4, scale: 0.35, gravity: 0, drag: 0.9 });
        }, easeInOutQuad, o.tag || "banner").then(() => { sprite.destroy(); halo.destroy(); });
    }

    // Every coloured coin on the board flies into the pot of its colour, and
    // the pot fills up. A pot that reaches its capacity brims over.
    async function dropCoins(grid, potState) {
        const drops = [];
        grid.forEach((column, reel) => column.forEach((cell, row) => {
            if (cell.id === "COIN" && POT_TINT[cell.color]) drops.push({ reel, row, color: cell.color });
        }));
        if (!drops.length) return;
        const levels = { ...game.pots };
        const brimmed = new Set();
        await Promise.all(drops.map((drop, index) => wait(index * 170 * speed(), "gems").then(async () => {
            const view = reels[drop.reel].viewAt(drop.row);
            const from = cellWorld(drop.reel, drop.row);
            const pot = pots[drop.color];
            const tint = POT_TINT[drop.color];
            Sound.play("gem", drop.color);
            burst(from.x, from.y, tint, 14);
            ring(from.x, from.y, tint, 12, 50);
            view.takeGem();
            await flyCoin(from, pot.mouth(), drop.color, { duration: 780 * speed(), from: 1, to: 0.4, lift: 170, sink: true, tag: "gems" });
            const stageBefore = pot.stage();
            levels[drop.color] = Math.min(POTS.capacity, levels[drop.color] + 1);
            await pot.setLevel(levels[drop.color], 260);
            pot.gulp();
            Sound.play("potDrop", drop.color);
            const mouth = pot.mouth();
            burst(mouth.x, mouth.y, tint, 18);
            ring(mouth.x, mouth.y, tint, 12, 46);
            coinBurst(mouth.x, mouth.y - 4, 7, 1.0);
            if (pot.stage() > stageBefore && levels[drop.color] < POTS.capacity) pot.levelUp();
            if (levels[drop.color] >= POTS.capacity && !brimmed.has(drop.color)) {
                brimmed.add(drop.color);
                pot.brim();
            }
        })));
        POTS.order.forEach((kind) => {
            if (Math.round(pots[kind].shown) !== potState.filled[kind]) pots[kind].setLevel(potState.filled[kind], 200);
        });
        if (potState.full.length) {
            setMessage(potState.full.length === 1 ? `¡La ${POT_NAMES[potState.full[0]]} está llena!` : "¡Las ollas están llenas!", "feature");
        } else {
            setMessage(drops.length === 1 ? `Una moneda cae en la ${POT_NAMES[drops[0].color]}` : `${drops.length} monedas caen en las ollas`, "");
        }
    }

    // ------------------------------------------------------------ full pots

    const FEATURE = {
        jade: {
            pot: `+${POTS.reserveSpins} SPINS`, title: "EXTRA SPINS", voice: "Extra spins!",
            text: `${POTS.reserveSpins} spins de reserva: cuando se acaben los respins, se juega uno más`,
        },
        red: {
            pot: "×2 A ×10", title: "MULTIPLICADORES", voice: "Multipliers!",
            text: `${POTS.markers} casillas con multiplicador: la moneda que cae ahí se multiplica y el multiplicador salta a otra casilla`,
        },
        blue: {
            pot: "DOBLE", title: "DOBLE PANTALLA", voice: "Double screen!",
            text: "una segunda pantalla con las mismas monedas, que juega por su cuenta",
        },
    };

    // Each full pot bursts open, announces its feature and empties.
    async function potCeremony(full) {
        for (const kind of full) {
            const pot = pots[kind];
            const feature = FEATURE[kind];
            setMessage(`¡${POT_NAMES[kind]} llena! ${feature.title}: ${feature.text}`, "feature");
            await pot.open(feature.pot);
            Sound.play("announce");
            Sound.speak(feature.voice);
            await banner({
                kicker: `${POT_NAMES[kind]} LLENA`, title: feature.title, subtitle: feature.text,
                duration: 1400, sound: "win", tint: POT_TINT[kind],
            });
        }
    }

    // A full pot pours gold coins onto the board until there are enough to
    // start the bonus.
    async function pourCoins(kind, poured) {
        const pot = pots[kind];
        setMessage(`La ${POT_NAMES[kind]} derrama ${poured.length === 1 ? "una moneda" : `${poured.length} monedas`} para completar ${BONUS.trigger}`, "feature");
        Sound.play("whoosh");
        const tipping = pot.tip(kind === "blue" ? -1 : 1, 500 + poured.length * 170 * speed());
        await Promise.all(poured.map((item, index) => wait(220 + index * 170 * speed(), "bonus").then(async () => {
            const from = pot.mouth();
            const to = cellWorld(item.reel, item.row);
            Sound.play("coin");
            await flyCoin(from, to, "gold", { duration: 620 * speed(), from: 0.45, to: 1, lift: 110, tag: "bonus" });
            const { x, y } = cellCenter(item.reel, item.row);
            reels[item.reel].viewAt(item.row).set(item.cell);
            flash(x, y, COIN_TINT.gold, CELL * 1.4);
            ring(to.x, to.y, 0xffe9a0, 14, 60);
            Sound.play("lock");
        })));
        await tipping;
    }

    // ------------------------------------------------------------ bonus meters

    // A pill on the edge of a bonus screen: the respins left (green lamps)
    // and, with the jade pot, the reserve spins (gold lamps); or a short text.
    class Meter extends PIXI.Container {
        constructor() {
            super();
            this.bg = new PIXI.Graphics();
            this.label = makeText("", STYLES.meter);
            this.number = makeText("", STYLES.meterNumber);
            this.lampLayer = new PIXI.Container();
            this.reserveLabel = makeText("EXTRA", STYLES.meter);
            this.reserveLayer = new PIXI.Container();
            this.lamps = this.makeLamps(this.lampLayer, BONUS.respins, 0x3affb0);
            this.reserveLamps = this.makeLamps(this.reserveLayer, Math.max(1, POTS.reserveSpins), 0xffd24d);
            this.reserveCount = 0;
            this.addChild(this.bg, this.label, this.lampLayer, this.number, this.reserveLabel, this.reserveLayer);
            this.visible = false;
        }

        makeLamps(layer, count, tint) {
            const list = [];
            for (let i = 0; i < count; i += 1) {
                const glow = new PIXI.Sprite(TEX.glow);
                glow.anchor.set(0.5);
                glow.blendMode = PIXI.BLEND_MODES.ADD;
                glow.tint = tint;
                glow.scale.set(0.7);
                const lamp = new PIXI.Graphics();
                const holder = new PIXI.Container();
                holder.addChild(glow, lamp);
                holder.x = i * 24;
                layer.addChild(holder);
                list.push({ glow, lamp, holder, tint });
            }
            return list;
        }

        widthOf(part) {
            if (part === this.lampLayer) return BONUS.respins * 24 - 8;
            if (part === this.reserveLayer) return this.reserveCount * 24 - 8;
            return part.width;
        }

        arrange(parts, tint) {
            [this.label, this.lampLayer, this.number, this.reserveLabel, this.reserveLayer].forEach((part) => { part.visible = parts.includes(part); });
            const gap = 14;
            const contentWidth = parts.reduce((sum, part) => sum + this.widthOf(part), 0) + gap * (parts.length - 1);
            let x = -contentWidth / 2;
            parts.forEach((part) => {
                const width = this.widthOf(part);
                const lamps = part === this.lampLayer || part === this.reserveLayer;
                part.x = lamps ? x + 8 : x + width / 2;
                part.y = part === this.number ? 1 : 0;
                x += width + gap;
            });
            this.draw(Math.max(220, contentWidth + 48), tint);
            this.visible = true;
        }

        draw(width, tint) {
            const height = 38;
            const g = this.bg;
            g.clear();
            g.beginFill(0x000000, 0.4);
            g.drawRoundedRect(-width / 2 - 2, -height / 2 + 4, width + 4, height + 2, height / 2);
            g.endFill();
            g.lineStyle({ width: 3, color: 0x8a5a12, alpha: 1 });
            g.beginFill(0x052019, 0.97);
            g.drawRoundedRect(-width / 2, -height / 2, width, height, height / 2);
            g.endFill();
            g.lineStyle({ width: 1.6, color: tint || 0xffd98a, alpha: 1 });
            g.drawRoundedRect(-width / 2 + 3.5, -height / 2 + 3.5, width - 7, height - 7, height / 2 - 3.5);
            g.lineStyle(0);
            g.beginFill(0xffffff, 0.08);
            g.drawRoundedRect(-width / 2 + 10, -height / 2 + 6, width - 20, height / 2 - 6, (height / 2 - 6) / 2);
            g.endFill();
        }

        paint(list, lit, count, diamond) {
            list.forEach(({ glow, lamp, holder, tint }, index) => {
                holder.visible = index < count;
                const on = index < lit;
                lamp.clear();
                const shape = (radius) => {
                    if (diamond) lamp.drawPolygon([0, -radius * 1.2, radius, 0, 0, radius * 1.2, -radius, 0]);
                    else lamp.drawCircle(0, 0, radius);
                };
                if (on) {
                    lamp.beginFill(tint, 1);
                    shape(8);
                    lamp.endFill();
                    lamp.beginFill(0xffffff, 0.85);
                    lamp.drawCircle(-2, -2.5, 3);
                    lamp.endFill();
                } else {
                    lamp.lineStyle({ width: 1.5, color: diamond ? 0x8a6a2a : 0x2a7a5a, alpha: 1 });
                    lamp.beginFill(diamond ? 0x2a1c06 : 0x06281e, 1);
                    shape(8);
                    lamp.endFill();
                }
                glow.visible = on;
            });
        }

        showRespins(left, reserve, reserveMax) {
            this.label.text = "RESPINS";
            this.number.text = String(Math.max(0, left));
            this.paint(this.lamps, left, BONUS.respins, false);
            const parts = [this.label, this.lampLayer, this.number];
            this.reserveCount = reserveMax || 0;
            if (this.reserveCount) {
                this.paint(this.reserveLamps, reserve, this.reserveCount, true);
                parts.push(this.reserveLabel, this.reserveLayer);
            }
            this.arrange(parts, this.reserveCount ? 0xffd98a : 0x7affc4);
        }

        showText(text, tint) {
            this.label.text = text;
            this.arrange([this.label], tint);
        }

        reservePoint(index) { return toWorld(this.reserveLayer, Math.max(0, index) * 24, 0); }

        lampPoint(index) { return toWorld(this.lampLayer, Math.max(0, index) * 24, 0); }

        pulse() {
            tween(380, (p) => this.scale.set(1 + 0.22 * Math.sin(p * Math.PI)), easeLinear);
        }
    }

    // ------------------------------------------------------------ bonus boards

    let bonusTextures = null;
    function ensureBonusTextures() {
        if (bonusTextures) return bonusTextures;
        const frame = art.frame(FRAME_W, BONUS_FRAME_H, FRAME_PAD, 2);
        bonusTextures = {
            frame: tex(frame.canvas),
            margin: frame.margin,
            back: tex(art.reelBack(BOARD_W, BONUS_BOARD_H, REELS)),
            shade: tex(art.reelShade(BOARD_W, BONUS_BOARD_H)),
            seal: tex(art.seal(BOARD_W, CELL, 2)),
        };
        return bonusTextures;
    }

    // One cell of a bonus screen: empty water, a spinning coin, a coin held,
    // and possibly the red pot's multiplier waiting for a coin.
    class BonusCell {
        constructor(owner, reel, row) {
            this.owner = owner;
            this.reel = reel;
            this.row = row;
            const { x, y } = cellCenter(reel, row);
            this.container = new PIXI.Container();
            this.container.position.set(x, y);
            this.bg = new PIXI.Graphics();
            this.mist = new PIXI.Sprite(TEX.glow);
            this.mist.anchor.set(0.5);
            this.mist.tint = 0x1aa070;
            this.mist.blendMode = PIXI.BLEND_MODES.ADD;
            this.mist.scale.set(CELL / 64);
            this.ripple = new PIXI.Sprite(TEX.ripple);
            this.ripple.anchor.set(0.5);
            this.ripple.tint = 0x7affc4;
            this.ripple.scale.set(0.7, 0.42);
            this.lockGlow = new PIXI.Sprite(TEX.glow);
            this.lockGlow.anchor.set(0.5);
            this.lockGlow.blendMode = PIXI.BLEND_MODES.ADD;
            this.lockGlow.scale.set((CELL * 1.35) / 64);
            this.lockGlow.alpha = 0;
            // An empty cell spins like a small reel: blanks and coins with
            // their values scroll through it until it stops.
            this.spinner = new PIXI.Container();
            this.spinner.visible = false;
            this.strip = [new SymbolView(), new SymbolView()];
            this.strip.forEach((view) => { view.scale.set(0.9); this.spinner.addChild(view); });
            this.stripCycle = [0, 0];
            this.spinMask = new PIXI.Graphics();
            this.spinMask.beginFill(0xffffff);
            this.spinMask.drawRect(-CELL / 2 + 6, -CELL / 2 + 6, CELL - 12, CELL - 12);
            this.spinMask.endFill();
            this.spinner.mask = this.spinMask;
            this.coinMask = new PIXI.Graphics();
            this.coinMask.beginFill(0xffffff);
            this.coinMask.drawRect(-CELL / 2 + 6, -CELL / 2 + 6, CELL - 12, CELL - 12);
            this.coinMask.endFill();
            this.coinMask.visible = false;
            // The red pot's multiplier token.
            this.marker = new PIXI.Container();
            this.markerGlow = new PIXI.Sprite(TEX.glow);
            this.markerGlow.anchor.set(0.5);
            this.markerGlow.blendMode = PIXI.BLEND_MODES.ADD;
            this.markerGlow.tint = 0xff4a3a;
            this.markerGlow.scale.set((CELL * 1.5) / 64);
            const token = new PIXI.Sprite(TEX.multToken);
            token.anchor.set(0.5);
            token.scale.set((SYMBOL_DISPLAY * 0.84) / TEX.multToken.width);
            this.markerText = makeText("×2", STYLES.markerValue);
            this.markerText.y = 2;
            this.marker.addChild(this.markerGlow, token, this.markerText);
            this.marker.visible = false;
            this.markerValue = 0;
            this.coin = new SymbolView();
            this.coin.visible = false;
            this.container.addChild(this.bg, this.mist, this.ripple, this.lockGlow, this.spinner, this.spinMask, this.marker, this.coin, this.coinMask);
            this.value = null;
            this.spinning = false;
            this.offset = 0;
            this.phase = Math.random() * Math.PI * 2;
            this.drawBackground(false);
            owner.cellsLayer.addChild(this.container);
        }

        drawBackground(locked) {
            const g = this.bg;
            g.clear();
            g.beginFill(locked ? 0x0c3a2a : 0x021a14, 0.95);
            g.lineStyle({ width: 2, color: locked ? 0xffd24d : 0x1e7a58, alpha: locked ? 0.95 : 0.6 });
            g.drawRoundedRect(-CELL / 2 + 5, -CELL / 2 + 5, CELL - 10, CELL - 10, 18);
            g.endFill();
            g.lineStyle({ width: 1, color: 0xffffff, alpha: 0.07 });
            g.drawRoundedRect(-CELL / 2 + 9, -CELL / 2 + 9, CELL - 18, CELL - 18, 14);
            g.lineStyle(0);
        }

        showLocked(value, boost) {
            this.value = value;
            this.boost = boost || 1;
            this.coin.set({ id: "COIN", value, color: "gold", boost: this.boost });
            this.coin.visible = true;
            this.ripple.visible = false;
            this.mist.visible = false;
            this.lockGlow.tint = value.jackpot ? COIN_TINT.jackpot : (this.boost > 1 ? 0xff6a3a : COIN_TINT.gold);
            this.lockGlow.alpha = 0.5;
            this.drawBackground(true);
        }

        reset(value) {
            this.value = null;
            this.spinning = false;
            this.stopping = false;
            this.spinner.visible = false;
            this.coin.y = 0;
            this.coin.mask = null;
            this.coinMask.visible = false;
            this.coin.scale.set(1);
            this.coin.alpha = 1;
            if (value) {
                this.showLocked(value);
            } else {
                this.coin.visible = false;
                this.ripple.visible = !this.markerValue;
                this.mist.visible = true;
                this.lockGlow.alpha = 0;
                this.drawBackground(false);
            }
        }

        setMarker(value, animate) {
            this.markerValue = value;
            this.markerText.text = `×${value}`;
            this.marker.visible = true;
            this.marker.alpha = 1;
            this.ripple.visible = false;
            if (animate) {
                const point = toWorld(this.container);
                Sound.play("lock");
                ring(point.x, point.y, 0xff6a3a, 16, 70 * bonusLayout.scale);
                burst(point.x, point.y, 0xff4a3a, 12);
                return tween(420, (p) => this.marker.scale.set(0.2 + 0.8 * easeOutBack(p)), easeLinear);
            }
            this.marker.scale.set(1);
            return Promise.resolve();
        }

        // The multiplier rolls through its values and settles on `value`.
        async rollMarker(value) {
            const values = POTS.multipliers.map((entry) => entry.value);
            const steps = 7 + values.indexOf(value);
            this.marker.visible = true;
            this.ripple.visible = false;
            for (let i = 0; i <= steps; i += 1) {
                this.markerText.text = `×${i === steps ? value : values[i % values.length]}`;
                this.marker.scale.set(i === steps ? 1.25 : 1.06);
                Sound.play("tick");
                await wait((45 + 160 * Math.pow(i / steps, 2.2)) * speed(), "bonus");
            }
            this.markerValue = value;
            tween(260, (p) => this.marker.scale.set(1.25 - 0.25 * easeOutBack(p)), easeLinear);
            const point = toWorld(this.container);
            Sound.play("collect", 4);
            ring(point.x, point.y, 0xffd24d, 16, 70 * bonusLayout.scale);
        }

        clearMarker() {
            this.markerValue = 0;
            this.marker.visible = false;
            if (!this.value) this.ripple.visible = true;
        }

        // Content of a strip symbol: a gold coin with a value, or a blank.
        fillStrip(index) {
            const view = this.strip[index];
            if (Math.random() < 0.42) {
                view.set(Engine.makeCoin(rng, "gold"));
                view.visible = true;
            } else {
                view.visible = false;
            }
        }

        spin() {
            if (this.value) return;
            this.spinning = true;
            this.stopping = false;
            this.spinner.visible = true;
            this.spinner.alpha = 1;
            this.offset = Math.random() * 2;
            this.stripCycle = [0, 0];
            this.fillStrip(0);
            this.fillStrip(1);
            this.placeStrip();
        }

        // Strip symbol i sits at ((offset + i) mod 2 - 1) cells: one in view,
        // the other entering from above. A symbol that wraps gets new content.
        placeStrip() {
            this.strip.forEach((view, i) => {
                const value = this.offset + i;
                const cycle = Math.floor(value / 2);
                if (cycle > this.stripCycle[i]) {
                    this.stripCycle[i] = cycle;
                    this.fillStrip(i);
                }
                view.y = (value - cycle * 2 - 1) * CELL;
            });
        }

        update(dt, time) {
            if (this.marker.visible) {
                this.markerGlow.alpha = 0.55 + 0.25 * Math.sin(time * 0.006 + this.phase);
                this.marker.rotation = Math.sin(time * 0.003 + this.phase) * 0.06;
            }
            if (this.value) {
                this.lockGlow.alpha = 0.4 + 0.15 * Math.sin(time * 0.003 + this.phase);
            } else {
                this.mist.alpha = 0.22 + 0.12 * Math.sin(time * 0.002 + this.phase);
                const wave = ((time * 0.0005 + this.phase) % 1);
                this.ripple.scale.set(0.3 + wave * 0.7, (0.3 + wave * 0.7) * 0.6);
                this.ripple.alpha = 0.35 * (1 - wave);
            }
            if (!this.spinning || this.stopping) return;
            // Slow enough to read the values as they pass.
            this.offset += dt * (game.turbo ? 7.5 : 6);
            this.placeStrip();
        }

        // The small reel brakes: what is in view slides out below. Returns
        // once it is out.
        brake(duration) {
            this.stopping = true;
            const from = this.offset;
            return tween(duration, (p) => {
                this.offset = from + p;
                this.placeStrip();
            }, easeOutQuad, "bonus").then(() => {
                this.spinning = false;
                this.stopping = false;
                this.spinner.visible = false;
            });
        }

        async stopEmpty(pace) {
            await this.brake(150 * (pace || 1));
            tween(160, (p) => { this.bg.alpha = 0.8 + 0.2 * p; }, easeLinear);
        }

        // The coin rides the small reel into the cell and stops with a bounce.
        async land(value, quiet, pace) {
            if (this.spinning) {
                const duration = 190 * (pace || 1);
                this.showLocked(value);
                this.coin.mask = this.coinMask;
                this.coinMask.visible = true;
                this.coin.y = -CELL;
                await Promise.all([
                    this.brake(duration),
                    tween(duration, (p) => { this.coin.y = -CELL * (1 - p); }, easeOutBack, "bonus"),
                ]);
                this.coin.mask = null;
                this.coinMask.visible = false;
                this.coin.y = 0;
            }
            this.spinning = false;
            this.spinner.visible = false;
            this.showLocked(value);
            const tint = value.jackpot ? COIN_TINT.jackpot : 0xffb020;
            tween(360, (p) => this.coin.scale.set(1.35 - 0.35 * p), easeOutBack);
            const layer = this.owner.fxLayer;
            beamIn(layer, this.container.x, this.container.y, tint);
            flashIn(layer, this.container.x, this.container.y, tint, CELL * 1.6);
            const point = toWorld(this.container);
            ring(point.x, point.y, value.jackpot ? 0xffd24d : 0x7affc4, 18, 70 * bonusLayout.scale);
            burst(point.x, point.y, 0xffffff, quiet ? 4 : 10);
            if (!quiet) shake(3.5, 260);
        }

        // A coin landed on the multiplier: the token slams into it.
        async multiply(boost) {
            const point = toWorld(this.container);
            const layer = this.owner.fxLayer;
            await tween(260 * speed(), (p) => {
                this.marker.scale.set(1 + 0.5 * Math.sin(p * Math.PI));
                this.marker.alpha = 1 - p * 0.3;
            }, easeLinear, "bonus");
            this.marker.visible = false;
            this.markerValue = 0;
            Sound.play("multiplier");
            flashScreen(0.3, 0xff6a3a);
            shake(8, 420);
            ring(point.x, point.y, 0xffd24d, 26, 110 * bonusLayout.scale);
            burst(point.x, point.y, 0xff4a3a, 30);
            flashIn(layer, this.container.x, this.container.y, 0xff6a3a, CELL * 1.9);
            this.showLocked(this.value, boost);
            tween(420, (p) => this.coin.scale.set(1.5 - 0.5 * easeOutBack(p)), easeLinear);
            const pop = makeText(`×${boost}`, STYLES.markerValue);
            pop.position.set(this.container.x, this.container.y - 30);
            layer.addChild(pop);
            await tween(700 * speed(), (p) => {
                pop.y = this.container.y - 30 - 60 * p;
                pop.scale.set(1.2 + 0.5 * p);
                pop.alpha = 1 - Math.max(0, (p - 0.5) * 2);
            }, easeOutCubic, "bonus");
            pop.destroy();
        }

        collect() {
            tween(280, (p) => this.coin.scale.set(1 + 0.25 * Math.sin(p * Math.PI)), easeLinear);
            this.coin.shine.sweep(400);
            const point = toWorld(this.container);
            burst(point.x, point.y, this.value && this.value.jackpot ? 0xffd24d : 0x7affc4, 8);
        }
    }

    function totalPlate(width) {
        const group = new PIXI.Container();
        const glow = new PIXI.Sprite(TEX.glow);
        glow.anchor.set(0.5);
        glow.blendMode = PIXI.BLEND_MODES.ADD;
        glow.tint = 0xffa040;
        glow.scale.set(width * 1.4 / 64, 180 / 64);
        glow.alpha = 0.6;
        const plate = new PIXI.Graphics();
        plate.beginFill(0x000000, 0.5);
        plate.drawRoundedRect(-width / 2 - 3, -58, width + 6, 124, 26);
        plate.endFill();
        plate.lineStyle({ width: 3, color: 0xc8902a, alpha: 1 });
        plate.beginFill(0x031a14, 0.92);
        plate.drawRoundedRect(-width / 2, -62, width, 124, 24);
        plate.endFill();
        plate.lineStyle({ width: 1.4, color: 0x7affc4, alpha: 0.8 });
        plate.drawRoundedRect(-width / 2 + 6, -56, width - 12, 112, 19);
        const label = makeText("TOTAL", STYLES.totalLabel);
        label.y = -32;
        const amount = makeText("0", STYLES.total);
        amount.y = 12;
        group.addChild(glow, plate, label, amount);
        group.visible = false;
        return { group, label, amount, glow };
    }

    // A whole bonus screen: 5 x 6 cells, three sealed rows on top, its own
    // respins meter on the top edge and its coin count on the bottom edge.
    class BonusBoard {
        constructor(index, reserve) {
            const t = ensureBonusTextures();
            this.index = index;
            this.left = BONUS.respins;
            this.reserve = reserve;
            this.reserveMax = reserve;
            this.count = 0;
            this.openRows = BONUS.startRows;
            this.done = false;
            this.root = new PIXI.Container();
            bonusRoot.addChild(this.root);
            this.body = new PIXI.Container();
            const shadow = new PIXI.Sprite(TEX.glow);
            shadow.anchor.set(0.5);
            shadow.tint = 0x000000;
            shadow.alpha = 0.85;
            shadow.scale.set((FRAME_W * 1.3) / 64, (BONUS_FRAME_H * 1.25) / 64);
            shadow.position.set(FRAME_W / 2, BONUS_FRAME_H / 2 + 18);
            this.aura = new PIXI.Sprite(TEX.glow);
            this.aura.anchor.set(0.5);
            this.aura.blendMode = PIXI.BLEND_MODES.ADD;
            this.aura.tint = 0xffa040;
            this.aura.alpha = 0.3;
            this.aura.scale.set((FRAME_W * 1.45) / 64, (BONUS_FRAME_H * 1.35) / 64);
            this.aura.position.set(FRAME_W / 2, BONUS_FRAME_H / 2);
            const frame = new PIXI.Sprite(t.frame);
            frame.scale.set(0.5);
            frame.position.set(-t.margin, -t.margin);
            this.body.addChild(shadow, this.aura, frame);
            this.inner = new PIXI.Container();
            this.inner.position.set(FRAME_PAD, FRAME_PAD);
            this.body.addChild(this.inner);
            this.inner.addChild(new PIXI.Sprite(t.back));
            addDividers(this.inner, BONUS_BOARD_H);
            this.cellsLayer = new PIXI.Container();
            this.sealLayer = new PIXI.Container();
            const shade = new PIXI.Sprite(t.shade);
            shade.alpha = 0.55;
            this.fxLayer = new PIXI.Container();
            this.inner.addChild(this.cellsLayer, shade, this.sealLayer, this.fxLayer);
            this.cells = [];
            for (let reel = 0; reel < REELS; reel += 1) {
                const column = [];
                for (let row = 0; row < BONUS.rows; row += 1) column.push(new BonusCell(this, reel, row));
                this.cells.push(column);
            }
            // Seals over the locked rows, each showing how many coins are
            // still missing to open it.
            this.seals = [];
            for (let row = 0; row < BONUS.rows - BONUS.startRows; row += 1) {
                const seal = new PIXI.Container();
                seal.position.set(BOARD_W / 2, row * CELL + CELL / 2);
                const glow = new PIXI.Sprite(TEX.glow);
                glow.anchor.set(0.5);
                glow.blendMode = PIXI.BLEND_MODES.ADD;
                glow.tint = 0x3affb0;
                glow.scale.set(BOARD_W * 1.05 / 64, CELL * 1.4 / 64);
                glow.alpha = 0;
                const sprite = new PIXI.Sprite(t.seal);
                sprite.anchor.set(0.5);
                sprite.scale.set(0.5);
                const small = makeText("FALTAN", STYLES.sealSmall);
                small.y = -15;
                const big = makeText(`${this.threshold(row)} MONEDAS`, STYLES.sealCount);
                big.y = 11;
                seal.addChild(glow, sprite, small, big);
                this.sealLayer.addChild(seal);
                this.seals.push({ seal, glow, row, small, big, missing: this.threshold(row), flash: 0 });
                this.cells.forEach((column) => { column[row].container.visible = false; });
            }
            this.total = totalPlate(380);
            this.total.group.position.set(BOARD_W / 2, BONUS_BOARD_H / 2);
            this.inner.addChild(this.total.group);
            this.meter = new Meter();
            this.meter.position.set(FRAME_W / 2, 0);
            this.countMeter = new Meter();
            this.countMeter.position.set(FRAME_W / 2, BONUS_FRAME_H);
            this.body.addChild(this.meter, this.countMeter);
            this.maskShape = new PIXI.Graphics();
            this.body.mask = this.maskShape;
            this.root.addChild(this.body, this.maskShape);
            this.reveal(0);
            this.tick = (dt, time) => {
                this.cells.forEach((column) => column.forEach((cell) => cell.update(dt, time)));
                this.aura.alpha = 0.26 + 0.1 * Math.sin(time * 0.0014 + index);
                const next = this.seals.find((entry) => entry.seal.visible && entry.row === BONUS.rows - this.openRows - 1);
                this.seals.forEach((entry) => {
                    entry.flash = Math.max(0, entry.flash - dt * 2.5);
                    entry.glow.alpha = (entry === next ? 0.22 + 0.16 * Math.sin(time * 0.005) : 0) + 0.6 * entry.flash;
                });
            };
            tickers.add(this.tick);
        }

        threshold(row) {
            return BONUS.unlock[(BONUS.rows - BONUS.startRows - 1) - row];
        }

        // Unfold from the bottom three rows to the whole screen.
        reveal(p) {
            const g = this.maskShape;
            const from = BONUS_FRAME_H - FRAME_H - 30;
            const top = from + (-90 - from) * p;
            g.clear();
            g.beginFill(0xffffff);
            g.drawRect(-90, top, FRAME_W + 180, BONUS_FRAME_H + 150 - top);
            g.endFill();
        }

        unfold(duration) {
            return tween(duration, (p) => this.reveal(p), easeInOutSine).then(() => {
                this.body.mask = null;
                this.maskShape.visible = false;
            });
        }

        start(coins) {
            coins.forEach((coin) => this.cells[coin.reel][coin.row].reset(coin.value));
            this.count = coins.length;
            this.updateSeals(false);
        }

        isOpen(row) { return row >= BONUS.rows - this.openRows; }

        spinRound() {
            this.cells.forEach((column) => column.forEach((cell) => { if (this.isOpen(cell.row)) cell.spin(); }));
        }

        spinningIn(reel) {
            return this.cells[reel].filter((cell) => cell.spinning);
        }

        showRespins() {
            this.meter.showRespins(this.left, this.reserve, this.reserveMax);
        }

        // Every small reel of this screen has stopped.
        endOfSpin() {
            Sound.play("spinEnd");
            const edge = new PIXI.Graphics();
            edge.lineStyle({ width: 6, color: 0xfff1c4, alpha: 1 });
            const top = (BONUS.rows - this.openRows) * CELL;
            edge.drawRoundedRect(2, top + 2, BOARD_W - 4, BONUS_BOARD_H - top - 4, 20);
            edge.blendMode = PIXI.BLEND_MODES.ADD;
            this.fxLayer.addChild(edge);
            tween(320, (p) => { edge.alpha = 0.85 * (1 - p); }, easeOutQuad).then(() => edge.destroy());
        }

        // Each seal counts down the coins still missing to open its row.
        updateSeals(animate) {
            this.seals.forEach((entry) => {
                if (!entry.seal.visible) return;
                const missing = Math.max(0, this.threshold(entry.row) - this.count);
                if (missing === entry.missing && entry.big.text) return;
                const changed = missing !== entry.missing;
                entry.missing = missing;
                entry.small.text = missing === 0 ? "¡SE ABRE!" : missing === 1 ? "FALTA" : "FALTAN";
                entry.big.text = missing === 0 ? "¡YA!" : missing === 1 ? "1 MONEDA" : `${missing} MONEDAS`;
                if (animate && changed) {
                    entry.flash = 1;
                    tween(320, (p) => entry.big.scale.set(1 + 0.35 * Math.sin(p * Math.PI)), easeLinear);
                }
            });
            if (animate) Sound.play("sealTick");
        }

        showCount() {
            this.updateSeals(true);
            this.countMeter.showText(`${this.count} / ${BONUS_CELLS} MONEDAS`, 0xffd98a);
        }

        // The respins ran out: a reserve spin of the jade pot is played.
        async announceExtra() {
            const from = this.meter.reservePoint(this.reserve - 1);
            const to = this.meter.lampPoint(0);
            Sound.play("announce");
            Sound.speak("Extra spin!");
            flashScreen(0.22, 0x3affb0);
            shake(5, 320);
            const glow = new PIXI.Sprite(TEX.glow);
            glow.anchor.set(0.5);
            glow.blendMode = PIXI.BLEND_MODES.ADD;
            glow.tint = 0x3affb0;
            glow.scale.set((BOARD_W * 1.1) / 64, (CELL * 1.6) / 64);
            const text = makeText("EXTRA SPIN", STYLES.announce);
            const holder = new PIXI.Container();
            holder.position.set(BOARD_W / 2, BONUS_BOARD_H / 2);
            holder.addChild(glow, text);
            this.fxLayer.addChild(holder);
            const center = toWorld(this.inner, BOARD_W / 2, BONUS_BOARD_H / 2);
            ring(center.x, center.y, 0x3affb0, 28, 160 * bonusLayout.scale);
            burst(center.x, center.y, 0xffd24d, 24);
            comet(from, to, 0xffd24d, 480 * speed(), { size: 0.6, lift: 40, tag: "bonus" });
            await tween(380, (p) => { holder.scale.set(0.3 + 0.8 * easeOutBack(p)); holder.alpha = Math.min(1, p * 2); }, easeLinear);
            await wait(750 * speed(), "bonus");
            await tween(260, (p) => { holder.alpha = 1 - p; holder.scale.set(1.1 + 0.2 * p); }, easeLinear);
            holder.destroy({ children: true });
        }

        async slamSeals() {
            for (const entry of this.seals.slice().reverse()) {
                entry.seal.alpha = 0;
                entry.seal.scale.set(1.25);
            }
            for (const entry of this.seals.slice().reverse()) {
                Sound.play("stop", 2);
                tween(260, (p) => { entry.seal.alpha = p; entry.seal.scale.set(1.25 - 0.25 * easeOutBack(p)); }, easeLinear);
                await wait(130 * speed());
            }
            shake(4, 260);
            await wait(200 * speed());
        }

        async unlockRow(row) {
            const entry = this.seals.find((item) => item.row === row);
            if (!entry || !entry.seal.visible) return;
            Sound.play("seal");
            shake(9, 520);
            flashScreen(0.18, 0x7affc4);
            const center = toWorld(this.inner, BOARD_W / 2, row * CELL + CELL / 2);
            const shardTints = [0x7affc4, 0xc8ffe4, 0x3ad69a, 0xffffff];
            for (let i = 0; i < (reducedMotion ? 16 : 38); i += 1) {
                const point = toWorld(this.inner, Math.random() * BOARD_W, row * CELL + Math.random() * CELL);
                emit("shard", point.x, point.y, {
                    tint: shardTints[i % shardTints.length], angle: -Math.PI / 2 + (Math.random() - 0.5) * 2.8,
                    speed: 220 + Math.random() * 520, life: 1.1 + Math.random() * 0.5, scale: 0.28 + Math.random() * 0.34, gravity: 1100, drag: 0.99,
                });
            }
            burst(center.x, center.y, 0xbfffe0, 30);
            ring(center.x, center.y, 0xffd24d, 24, 140 * bonusLayout.scale);
            const light = new PIXI.Graphics();
            light.beginFill(0xffffff, 1);
            light.drawRoundedRect(4, row * CELL + 4, BOARD_W - 8, CELL - 8, 18);
            light.endFill();
            light.blendMode = PIXI.BLEND_MODES.ADD;
            this.fxLayer.addChild(light);
            tween(420, (p) => { light.alpha = 0.8 * (1 - p); }, easeOutQuad).then(() => light.destroy());
            await tween(320, (p) => {
                entry.seal.alpha = 1 - p;
                entry.seal.scale.set(1 + 0.12 * p, 1 - 0.3 * p);
            }, easeInQuad);
            entry.seal.visible = false;
            this.cells.forEach((column, reel) => {
                const cell = column[row];
                cell.container.visible = true;
                cell.container.alpha = 0;
                wait(reel * 45).then(() => tween(300, (p) => {
                    cell.container.alpha = p;
                    cell.container.scale.set(0.6 + 0.4 * easeOutBack(p));
                }, easeLinear));
            });
            await wait(420 * speed(), "bonus");
        }

        finish() {
            this.done = true;
            const full = this.count >= BONUS_CELLS;
            this.meter.showText(full ? "¡PANTALLA COMPLETA!" : "FIN DE LOS RESPINS", full ? 0xffd24d : 0x7affc4);
            this.cells.forEach((column) => column.forEach((cell) => {
                cell.clearMarker();
                if (!cell.value) cell.container.alpha = 0.45;
            }));
        }

        destroy() {
            tickers.delete(this.tick);
            this.root.destroy({ children: true });
        }
    }

    // World-level total for the whole bonus.
    const sum = totalPlate(460);
    sum.label.text = "PREMIO DEL BONO";
    world.addChildAt(sum.group, world.getChildIndex(bannerRoot));

    function placeSum() {
        const boards = bonusLayout.boards;
        if (!boards.length) return;
        const local = bonusLayout.scale;
        if (boards.length === 1) {
            const point = toWorld(boards[0].inner, BOARD_W / 2, BONUS_BOARD_H / 2);
            sum.group.position.set(point.x, point.y);
        } else {
            sum.group.position.set(bonusLayout.center.x, bonusLayout.center.y);
        }
        sum.group.scale.set(Math.max(0.55, Math.min(1.1, local * 1.25)));
    }

    function popSum() {
        tween(200, (p) => sum.amount.scale.set(1 + 0.18 * Math.sin(p * Math.PI)), easeLinear);
    }

    // ------------------------------------------------------------ coin bonus

    function roundMessage(boards) {
        const describe = (boardView) => {
            if (boardView.done) return "terminada";
            const reserve = boardView.reserveMax ? ` · ${boardView.reserve} extra` : "";
            return `${boardView.left} respins${reserve}`;
        };
        if (boards.length > 1) {
            return boards.map((boardView) => `Pantalla ${boardView.index + 1}: ${describe(boardView)} · ${boardView.count}/${BONUS_CELLS}`).join(" — ");
        }
        return `Respins: ${describe(boards[0])} · ${boards[0].count}/${BONUS_CELLS} monedas`;
    }

    // Turbo shortens the respins less than the rest of the game, so every
    // respin can still be told apart.
    const bonusPace = () => (game.turbo ? 0.7 : 1);

    async function playRounds(boards, bonus) {
        let roundIndex = 0;
        for (const entries of bonus.rounds) {
            roundIndex += 1;
            const pace = bonusPace();
            const active = boards.filter((boardView) => entries[boardView.index]);
            active.forEach((boardView) => { boardView.left -= 1; boardView.showRespins(); boardView.meter.pulse(); });
            Sound.play("respin");
            active.forEach((boardView) => boardView.spinRound());
            setMessage(roundMessage(boards), "feature");
            await wait(700 * pace, "bonus");
            for (const boardView of active) {
                const entry = entries[boardView.index];
                const landed = new Map(entry.landed.map((item) => [`${item.reel}-${item.row}`, item]));
                const boosted = [];
                // The small reels stop column by column, left to right.
                for (let reel = 0; reel < REELS; reel += 1) {
                    let any = false;
                    const stops = [];
                    for (const cell of boardView.spinningIn(reel)) {
                        const item = landed.get(`${cell.reel}-${cell.row}`);
                        if (item) {
                            stops.push(cell.land(item.value, false, pace));
                            if (item.boost > 1) boosted.push({ cell, boost: item.boost });
                            boardView.count += 1;
                            any = true;
                        } else {
                            stops.push(cell.stopEmpty(pace));
                        }
                    }
                    if (!stops.length) continue;
                    if (any) {
                        await Promise.all(stops);
                        boardView.showCount();
                        Sound.play("lock");
                        await wait(220 * pace, "bonus");
                    } else {
                        Sound.play("tick");
                        await wait(110 * pace, "bonus");
                    }
                }
                boardView.endOfSpin();
                // Coins that landed on a multiplier are multiplied.
                for (const { cell, boost } of boosted) {
                    setMessage(`¡Multiplicador ×${boost}! La moneda vale ahora ${coinLabel(cell.value, boost)}`, "feature");
                    await cell.multiply(boost);
                }
                boardView.count = entry.count;
                boardView.showCount();
                for (const row of entry.unlocked) {
                    setMessage(`¡${boardView.count} monedas! Se abre la fila ${BONUS.rows - row} y los respins vuelven a ${BONUS.respins}`, "feature");
                    await boardView.unlockRow(row);
                }
                boardView.openRows = entry.openRows;
                // Every multiplier that was hit jumps to another empty cell.
                for (const move of entry.moves) {
                    if (!move.to) continue;
                    const from = toWorld(boardView.cells[move.from.reel][move.from.row].container);
                    const target = boardView.cells[move.to.reel][move.to.row];
                    Sound.play("whoosh");
                    await comet(from, toWorld(target.container), 0xff4a3a, 520 * speed(), { size: 0.8, lift: 70, tag: "bonus" });
                    await target.setMarker(move.value, true);
                    await target.rollMarker(move.value);
                }
                if (entry.landed.length || entry.unlocked.length) {
                    boardView.left = entry.respinsLeft;
                    boardView.showRespins();
                    boardView.meter.pulse();
                    Sound.play("reset");
                } else if (!entry.extra) {
                    boardView.left = entry.respinsLeft;
                }
                if (entry.extra) {
                    boardView.showRespins();
                    setMessage(`¡EXTRA SPIN! Se usa un spin de reserva de la Olla de Jade (quedan ${entry.reserveLeft})`, "feature");
                    await boardView.announceExtra();
                    boardView.reserve = entry.reserveLeft;
                    boardView.left = entry.respinsLeft;
                    boardView.showRespins();
                    boardView.meter.pulse();
                }
                if (entry.done) boardView.finish();
                else boardView.showRespins();
            }
            // A clear pause marks the end of every respin, also in turbo.
            await wait(380 * pace, "bonus");
            if (roundIndex > 400) break; // a safety net; the engine always ends sooner
        }
    }

    // ------------------------------------------------------------ jackpot cinematic

    const JACKPOT_DEPTH = { MINI: 0, MINOR: 1, MAJOR: 2, GRAND: 3 };
    const bigPlaques = {};
    function bigPlaque(level) {
        if (!bigPlaques[level]) bigPlaques[level] = tex(art.plaque(level, 560, 124, 2));
        return bigPlaques[level];
    }

    // A firework somewhere on the screen, in world coordinates.
    function firework(tints, quiet) {
        const half = (bannerRoot.designWidth || 1000) * 0.44;
        const x = bannerRoot.x + (Math.random() * 2 - 1) * half;
        const y = bannerRoot.y - 40 + (Math.random() * 2 - 1) * 250;
        const tint = tints[Math.floor(Math.random() * tints.length)];
        burst(x, y, tint, reducedMotion ? 14 : 34);
        burst(x, y, 0xffffff, 8);
        ring(x, y, tint, 22, 80 + Math.random() * 70);
        if (!quiet) Sound.play("firework");
    }

    /*
     * A jackpot takes over the screen: the lights go down over a drum roll,
     * then the jackpot plaque slams in with the announcer, rays, fireworks
     * and a rain of coins while the prize counts up. Each level lasts longer
     * and makes more noise than the one below; the GRAND brings a fanfare,
     * colour flashes, shock waves and non-stop fireworks.
     */
    async function jackpotCinematic(level, amount, options) {
        const o = options || {};
        const depth = JACKPOT_DEPTH[level] || 0;
        const grand = level === "GRAND";
        const tint = JACKPOT_TINT[level];
        const quick = game.turbo || game.autoLeft ? 0.75 : 1;
        const center = { x: bannerRoot.x, y: bannerRoot.y };
        bannerOpen = true;
        flashPlaque(level);
        const parts = bannerLayer(tint);
        const { content, shade, raysBack, raysFront, halo } = parts;
        raysBack.alpha = 0;
        raysFront.alpha = 0;
        halo.alpha = 0;
        content.alpha = 0;
        cinemaFront.addChild(content);
        content.position.set(bannerRoot.x, bannerRoot.y);

        // 1. The lights go down over a drum roll.
        Sound.play("jackpotRise", depth);
        const riseMs = (900 + depth * 350) * quick;
        let pulses = 0;
        await tween(riseMs, (p) => {
            shade.alpha = Math.min(1, p * 2.5);
            halo.alpha = 0.5 * p;
            const due = Math.floor(p * (4 + depth * 2));
            while (pulses < due) {
                pulses += 1;
                ring(center.x, center.y - 30, tint, 14 + depth * 4, 60 + pulses * 18);
                shake(2 + pulses * (0.6 + depth * 0.3), 160);
                if (grand && pulses % 2 === 0) flashScreen(0.18, JACKPOT_TINT[JACKPOT_ORDER[pulses % 4]]);
            }
        }, easeInQuad, "banner");

        // 2. The plaque slams in.
        const plaque = new PIXI.Sprite(bigPlaque(level));
        plaque.anchor.set(0.5);
        plaque.scale.set(0.5);
        plaque.y = -36;
        const name = makeText(level, STYLES.bannerTitle);
        name.y = plaque.y - 6;
        name.scale.set(Math.min(1, 360 / Math.max(1, name.width)));
        const kicker = makeText(o.full ? "¡PANTALLA COMPLETA!" : o.boost > 1 ? `JACKPOT ×${o.boost}` : "¡JACKPOT!", STYLES.bannerKicker);
        kicker.y = plaque.y - 86;
        const amountText = makeText(fmt(0), STYLES.bannerAmount);
        amountText.y = 92;
        content.addChild(plaque, name, kicker, amountText);
        Sound.play("jackpot");
        if (grand) Sound.play("grandFanfare");
        Sound.speak(`${level[0]}${level.slice(1).toLowerCase()} jackpot!`);
        flashScreen(grand ? 0.95 : 0.6 + depth * 0.1, 0xffffff);
        shake(10 + depth * 5, 700 + depth * 200);
        ring(center.x, center.y - 30, 0xffffff, 30, 200 + depth * 60);
        ring(center.x, center.y - 30, tint, 30, 140 + depth * 40);
        coinBurst(center.x, center.y + 30, 24 + depth * 14, 2.6);
        fountainRate = grand ? 190 : 45 + depth * 40;
        await tween(420, (p) => {
            content.alpha = Math.min(1, p * 3);
            content.scale.set(2.6 - 1.6 * easeOutBack(p));
            raysBack.alpha = 0.55 * p;
            raysFront.alpha = 0.3 * p;
        }, easeLinear);

        // 3. Fireworks, waves and the prize counting up, until the hold ends
        // or the player skips it.
        const tints = grand ? [0xff5a3a, 0xffd24d, 0xc07aff, 0x5ab8ff, 0x5aff9a, 0xffffff] : [tint, 0xffd24d, 0xffffff];
        const perSecond = grand ? 9 : 1.2 + depth * 1.6;
        let fireClock = 0;
        let waveClock = 0;
        let colorClock = 0;
        let colorIndex = 0;
        const effects = (dt, time) => {
            fireClock += dt * perSecond;
            while (fireClock >= 1) { fireClock -= 1; firework(tints, Math.random() < 0.4); }
            plaque.scale.set(0.5 * (1 + 0.04 * Math.sin(time * 0.012)));
            name.rotation = Math.sin(time * 0.004) * 0.02;
            if (grand) {
                waveClock += dt;
                if (waveClock > 0.45) {
                    waveClock = 0;
                    ring(center.x, center.y - 30, tints[Math.floor(Math.random() * tints.length)], 26, 260);
                    shake(5, 200);
                }
                colorClock += dt;
                if (colorClock > 0.3) {
                    colorClock = 0;
                    colorIndex = (colorIndex + 1) % JACKPOT_ORDER.length;
                    raysBack.tint = JACKPOT_TINT[JACKPOT_ORDER[colorIndex]];
                    halo.tint = raysBack.tint;
                }
            }
        };
        tickers.add(effects);
        let lastTick = 0;
        const ticking = (dt, time) => {
            if (time - lastTick > 70) { lastTick = time; Sound.play(Math.random() < 0.4 ? "coin" : "tick"); }
        };
        tickers.add(ticking);
        const holdMs = (grand ? 5200 : 1700 + depth * 700) * quick;
        let pop = Promise.resolve();
        const counting = tween(holdMs * 0.6, (p) => { amountText.text = fmt(amount * p); }, easeOutCubic, "banner").then(() => {
            tickers.delete(ticking);
            amountText.text = fmt(amount);
            Sound.play("collect", 12);
            pop = tween(360, (p) => amountText.scale.set(1 + 0.3 * Math.sin(p * Math.PI)), easeLinear);
            if (grand) { Sound.play("cheer"); flashScreen(0.5, 0xffd24d); shake(12, 600); }
        });
        await wait(holdMs, "banner");
        await counting;
        await pop;
        tickers.delete(ticking);
        tickers.delete(effects);
        fountainRate = 0;
        await tween(300, (p) => { parts.layer.alpha = 1 - p; content.alpha = 1 - p; }, easeLinear);
        content.destroy({ children: true });
        parts.close();
    }

    // Every coin of a screen flies into the plate; returns the screen total.
    async function collectBoard(boardView, screen, plate, startAt) {
        let total = startAt || 0;
        let step = 0;
        const arrivals = [];
        const destination = () => toWorld(plate.group.parent, plate.group.x, plate.group.y);
        for (const coin of screen.coins) {
            const cell = boardView.cells[coin.reel][coin.row];
            cell.collect();
            const from = toWorld(cell.container);
            const tint = coin.value.jackpot ? COIN_TINT.jackpot : (coin.boost > 1 ? 0xff6a3a : COIN_TINT.gold);
            const index = step;
            const arrival = comet(from, destination(), tint, 420 * speed(), { size: coin.boost > 1 ? 1 : 0.75 }).then(() => {
                total += coin.credits;
                plate.amount.text = fmt(total);
                Sound.play("collect", index);
                tween(200, (p) => plate.amount.scale.set(1 + 0.18 * Math.sin(p * Math.PI)), easeLinear);
            });
            step += 1;
            if (coin.value.jackpot) {
                await arrival;
                await jackpotCinematic(coin.value.jackpot, coin.credits, { boost: coin.boost });
            } else {
                arrivals.push(arrival);
                await wait(120 * speed(), "banner");
            }
        }
        await Promise.all(arrivals);
        if (screen.full) {
            total += screen.grandBonus;
            plate.amount.text = fmt(total);
            await jackpotCinematic("GRAND", screen.grandBonus, { full: true });
        }
        return total;
    }

    let activeBoards = [];

    // Back to the cabinet of the current mode (base game or free games).
    function restoreCabinetLook(duration) {
        Sound.setMusicMode(game.mode === "free" ? "bonus" : "base");
        setLook(game.mode === "free" ? FREE_LOOK : 0, duration);
    }

    function teardownBonus() {
        activeBoards.forEach((boardView) => boardView.destroy());
        activeBoards = [];
        bonusLayout.boards = [];
        sum.group.visible = false;
        cabinet.bonus = 0;
        placeCabinet();
        potRow.alpha = 1;
        board.alpha = 1;
        pillarLeft.alpha = 1;
        pillarRight.alpha = 1;
        game.inBonus = false;
        Object.values(pots).forEach((pot) => pot.hideFeature());
    }

    function bonusFeatures(bonus) {
        const list = [];
        if (bonus.reserve) list.push(`${bonus.reserve} extra spins`);
        if (bonus.multiplier) list.push("multiplicadores");
        if (bonus.double) list.push("doble pantalla");
        return list;
    }

    async function presentBonus(potState, start, bonus) {
        setState("BONUS");
        game.inBonus = true;
        clearWinDisplay();
        Sound.setMusicMode("bonus");
        if (potState.full.length) await potCeremony(potState.full);
        if (start.poured.length) await pourCoins(potState.full[0], start.poured);
        currentGrid = start.grid;
        const triggering = [];
        start.grid.forEach((column, reel) => column.forEach((cell, row) => { if (cell.id === "COIN") triggering.push([reel, row]); }));
        highlightCells(triggering, 0xffb040);
        triggering.forEach(([reel, row]) => {
            const { x, y } = cellCenter(reel, row);
            const point = innerToWorld(x, y);
            flash(x, y, 0xffb040, CELL * 1.5);
            ring(point.x, point.y, 0xffd24d, 16, 70);
        });
        shake(6, 500);
        setMessage(`¡${triggering.length} monedas de la fortuna! Comienza el bono`, "feature");
        await wait(700 * speed(), "banner");
        const features = bonusFeatures(bonus);
        await banner({
            kicker: "FUNCIÓN DE BONO",
            title: "MONEDAS DE LA FORTUNA",
            subtitle: features.length
                ? `${BONUS.respins} respins · con ${features.join(", ")}`
                : `${BONUS.respins} respins · cada moneda nueva los reinicia · con ${BONUS.unlock.join(", ")} monedas se abren las filas 4, 5 y 6`,
            duration: 1800, sound: "trigger", tint: 0xffb040,
        });
        clearWinDisplay();

        // The cabinet makes room for the extended screen.
        activeBoards = bonus.screens.map((screen, index) => new BonusBoard(index, bonus.reserve));
        bonusLayout.boards = activeBoards;
        activeBoards.forEach((boardView, index) => { boardView.root.visible = index === 0; });
        layoutBonus();
        setLook(1, 900);
        await tween(520, (p) => {
            cabinet.bonus = p;
            placeCabinet();
            potRow.alpha = 1 - p;
            board.alpha = 1 - p;
            pillarLeft.alpha = 1 - p;
            pillarRight.alpha = 1 - p;
        }, easeInOutSine);
        layoutBonus();

        const first = activeBoards[0];
        first.start(bonus.screens[0].start);
        first.showCount();
        Sound.play("unfold");
        await first.unfold(760 * speed());
        await first.slamSeals();
        first.showRespins();

        if (activeBoards.length > 1) {
            const second = activeBoards[1];
            second.root.visible = true;
            second.showCount();
            setMessage("¡Olla Azul: una segunda pantalla con las mismas monedas!", "feature");
            Sound.play("unfold");
            await second.unfold(760 * speed());
            await second.slamSeals();
            const copies = bonus.screens[1].start;
            await Promise.all(copies.map((coin, index) => wait(index * 90 * speed()).then(() => {
                const from = toWorld(first.cells[coin.reel][coin.row].container);
                const to = toWorld(second.cells[coin.reel][coin.row].container);
                return comet(from, to, COIN_TINT.gold, 520 * speed(), { size: 0.7, lift: 60, tag: "bonus" })
                    .then(() => { second.cells[coin.reel][coin.row].land(coin.value, true); Sound.play("lock"); });
            })));
            second.count = copies.length;
            second.showCount();
            second.showRespins();
        }

        if (bonus.multiplier) {
            setMessage("¡Olla Roja: multiplicadores en el tablero! La moneda que caiga ahí se multiplica", "feature");
            for (const boardView of activeBoards) {
                for (const marker of bonus.screens[boardView.index].markers) {
                    const cell = boardView.cells[marker.reel][marker.row];
                    const from = toWorld(boardView.meter);
                    await comet(from, toWorld(cell.container), 0xff4a3a, 480 * speed(), { size: 0.8, lift: 50, tag: "bonus" });
                    await cell.setMarker(marker.value, true);
                    await cell.rollMarker(marker.value);
                }
            }
        }
        if (bonus.reserve) setMessage(`Olla de Jade: ${bonus.reserve} extra spins de reserva para cuando se acaben los respins`, "feature");
        await wait(450 * speed(), "bonus");

        await playRounds(activeBoards, bonus);

        // Collect every coin, screen by screen.
        await wait(400 * speed(), "banner");
        setMessage("Recolectando monedas…", "feature");
        sum.amount.text = fmt(0);
        let running = 0;
        if (activeBoards.length === 1) {
            placeSum();
            sum.group.visible = true;
            sum.group.alpha = 0;
            await tween(260, (p) => { sum.group.alpha = p; }, easeLinear);
            running = await collectBoard(activeBoards[0], bonus.screens[0], sum, 0);
        } else {
            for (const boardView of activeBoards) {
                const screen = bonus.screens[boardView.index];
                boardView.meter.showText(`PANTALLA ${boardView.index + 1}`, 0xffd98a);
                boardView.total.amount.text = fmt(0);
                boardView.total.group.visible = true;
                boardView.total.group.alpha = 0;
                await tween(240, (p) => { boardView.total.group.alpha = p; }, easeLinear);
                await collectBoard(boardView, screen, boardView.total, 0);
                await wait(250 * speed(), "banner");
            }
            placeSum();
            sum.group.visible = true;
            sum.group.alpha = 0;
            await tween(260, (p) => { sum.group.alpha = p; }, easeLinear);
            for (const boardView of activeBoards) {
                const screen = bonus.screens[boardView.index];
                const from = toWorld(boardView.inner, BOARD_W / 2, BONUS_BOARD_H / 2);
                Sound.play("whoosh");
                tween(300, (p) => { boardView.total.group.alpha = 1 - p; }, easeLinear);
                await comet(from, { x: sum.group.x, y: sum.group.y }, 0xffc040, 520 * speed(), { size: 1.4 });
                running += screen.total;
                sum.amount.text = fmt(running);
                Sound.play("collect", 10 + boardView.index * 3);
                burst(sum.group.x, sum.group.y, 0xffd24d, 24);
                popSum();
            }
        }
        sum.amount.text = fmt(bonus.total);
        await wait(500 * speed(), "banner");

        const before = game.roundWin;
        credit(bonus.total);
        if (game.free) game.free.won += bonus.total;
        const coinCount = bonus.screens.reduce((count, screen) => count + screen.coins.length, 0);
        const boostedCount = bonus.screens.reduce((count, screen) => count + screen.coins.filter((coin) => coin.boost > 1).length, 0);
        if (bonus.total >= DEMO.bigWinMultiple * bet()) {
            await bigWin(bonus.total);
        } else {
            await banner({
                kicker: "MONEDAS DE LA FORTUNA", title: "¡PREMIO!",
                subtitle: `${coinCount} monedas recolectadas${boostedCount ? ` · ${boostedCount} multiplicada${boostedCount > 1 ? "s" : ""}` : ""}${bonus.double ? " · 2 pantallas" : ""}`,
                amount: bonus.total, duration: 1800, sound: "bigwin", tint: 0xffb040,
            });
        }
        ribbonShow(before, game.roundWin, 0);
        setMessage(`Bono de monedas: ganaste ${fmt(bonus.total)}`, "win");

        // Back to the pond.
        restoreCabinetLook(900);
        Object.values(pots).forEach((pot) => pot.hideFeature());
        await tween(420, (p) => {
            bonusRoot.alpha = 1 - p;
            sum.group.alpha = 1 - p;
        }, easeLinear);
        activeBoards.forEach((boardView) => boardView.destroy());
        activeBoards = [];
        bonusLayout.boards = [];
        sum.group.visible = false;
        bonusRoot.alpha = 1;
        clearWinDisplay();
        await tween(520, (p) => {
            cabinet.bonus = 1 - p;
            placeCabinet();
            potRow.alpha = p;
            board.alpha = p;
            pillarLeft.alpha = p;
            pillarRight.alpha = p;
        }, easeInOutSine);
        bonusLayout.hidePlaques = false;
        placeCabinet();
        game.inBonus = false;
        if (game.free) updateFreePlate();
    }

    // ------------------------------------------------------------ free games

    // Three or more Moon Gates: they glow, chime and pay.
    async function presentScatters(result) {
        const cells = result.scatter.cells;
        highlightCells(cells, FREE_TINT);
        cells.forEach(([reel, row]) => {
            const { x, y } = cellCenter(reel, row);
            const point = innerToWorld(x, y);
            flash(x, y, FREE_TINT, CELL * 1.6);
            ring(point.x, point.y, 0xd8d0ff, 18, 80);
            reels[reel].viewAt(row).shine.sweep(700);
        });
        Sound.play("scatter");
        Sound.play("gong", 0.6);
        shake(5, 420);
        setMessage(`¡${result.scatter.count} Puertas de la Luna! ${result.scatter.award} giros gratis`, "feature");
        await wait(1100 * speed(), "banner");
    }

    async function playFreeGames(award) {
        setState("BONUS");
        game.mode = "free";
        game.free = { total: award, played: 0, won: 0 };
        Sound.play("announce");
        Sound.speak("Free games!");
        await banner({
            kicker: "PUERTA DE LA LUNA", title: `${award} GIROS GRATIS`,
            subtitle: `Caen más monedas y más monedas de color: las ollas se llenan más rápido · las líneas pagan ×${FREE_GAMES.lineMultiplier}`,
            duration: 2000, sound: "trigger", tint: FREE_TINT, fountain: true,
        });
        clearWinDisplay();
        Sound.setMusicMode("bonus");
        setLook(FREE_LOOK, 900);
        updateFreePlate();
        await tween(500, (p) => { cabinet.free = p; placeCabinet(); }, easeInOutSine);
        boardAura.tint = FREE_TINT;
        while (game.free.played < game.free.total) {
            game.free.played += 1;
            updateFreePlate();
            setMessage(`Giro gratis ${game.free.played} de ${game.free.total}`, "feature");
            popFreePlate();
            await wait(game.turbo ? 260 : 320);
            const before = game.roundWin;
            const result = await spinOnce(null, "free");
            // Every free game ends with a clear beat, also in turbo.
            Sound.play("spinEnd");
            if (!(result.total > 0) && !result.bonusTotal) setMessage(`Giro gratis ${game.free.played} de ${game.free.total}: sin premio`, "");
            // Bonus prizes are added to the counter as they are credited.
            game.free.won += Math.max(0, game.roundWin - before - (result.bonusTotal || 0));
            updateFreePlate();
            if (result.scatter.award) {
                game.free.total += result.scatter.award;
                updateFreePlate();
                Sound.play("announce");
                Sound.speak("More free games!");
                await banner({
                    kicker: "PUERTA DE LA LUNA", title: `+${result.scatter.award} GIROS GRATIS`,
                    subtitle: `Ahora son ${game.free.total} giros gratis`, duration: 1500, sound: "trigger", tint: FREE_TINT,
                });
            }
            await wait(game.turbo ? 420 : 520, "banner");
        }
        const won = game.free.won;
        setState("BONUS");
        clearWinDisplay();
        if (won >= DEMO.bigWinMultiple * bet()) {
            await bigWin(won);
        }
        await banner({
            kicker: `${game.free.total} GIROS GRATIS`, title: won > 0 ? "¡PREMIO TOTAL!" : "FIN DE LOS GIROS",
            amount: won > 0 ? won : null, subtitle: won > 0 ? null : "Esta vez la luna no trajo premio",
            duration: 1700, sound: won > 0 ? "bigwin" : null, tint: FREE_TINT,
        });
        setMessage(won > 0 ? `Giros gratis: ganaste ${fmt(won)}` : "Fin de los giros gratis. Esta vez sin premio.", won > 0 ? "win" : "");
        game.mode = "base";
        restoreCabinetLook(900);
        boardAura.tint = 0x2affb0;
        await tween(500, (p) => { cabinet.free = 1 - p; placeCabinet(); }, easeInOutSine);
        game.free = null;
        ribbonShow(game.roundWin, game.roundWin, 0);
    }

    // ------------------------------------------------------------ game flow

    async function spinOnce(force, mode) {
        const play = mode || "base";
        clearWinDisplay();
        ribbonHide();
        setState("SPINNING");
        // `force` (demo): "bonus", "free", a pot colour or "all".
        const grid = Engine.spinGrid(rng, force || undefined, play);
        const result = Engine.evaluate(grid, bet(), play);
        const potState = Engine.resolvePots(game.pots, result.coins.drops);
        Sound.play("spin");
        await runReels(grid);
        currentGrid = grid;
        setState("PAYOUT");
        await dropCoins(grid, potState);
        game.pots = potState.levels;
        if (result.total > 0) {
            credit(result.total);
            await presentWins(result);
        }
        if (result.scatter.award) await presentScatters(result);
        result.bonusTotal = 0;
        if (result.coins.triggered || potState.full.length) {
            const start = Engine.pourCoins(grid, rng);
            const bonus = Engine.playBonus(start.grid, bet(), rng, potState.features);
            result.bonusTotal = bonus.total;
            result.bonusTriggered = true;
            await presentBonus(potState, start, bonus);
            setState("PAYOUT");
        }
        return result;
    }

    const POT_FORCES = { jade: ["jade"], red: ["red"], blue: ["blue"], all: POTS.order.slice() };
    const FORCE_MESSAGES = {
        bonus: "Giro de prueba: se fuerzan 6 o 7 monedas",
        free: "Giro de prueba: se fuerzan 3 Puertas de la Luna",
        jade: "Giro de prueba: cae una moneda de jade y llena la OLLA DE JADE",
        red: "Giro de prueba: cae una moneda roja y llena la OLLA ROJA",
        blue: "Giro de prueba: cae una moneda azul y llena la OLLA AZUL",
        all: "Giro de prueba: cae una moneda de cada color y llena las tres ollas",
    };

    // Price of a spin: a normal bet, or the price of a forced test spin.
    function spinCost(force) {
        return force && DEMO.forceCost[force] ? DEMO.forceCost[force] * bet() : bet();
    }

    async function playRound(force) {
        if (game.busy || game.state !== "IDLE") return;
        const cost = spinCost(force);
        if (game.balance < cost) {
            setMessage(force ? `Saldo insuficiente: probar esta función cuesta ${fmt(cost)}. Pulsa «Recargar» o baja la apuesta.` : "Saldo insuficiente. Pulsa «Recargar» o baja la apuesta.", "warn");
            Sound.play("error");
            stopAuto();
            return;
        }
        game.busy = true;
        clearWinDisplay();
        game.balance -= cost;
        game.roundWin = 0;
        updateHUD();
        if (force) setMessage(`${FORCE_MESSAGES[force]} · costó ${fmt(cost)}`, "feature");
        else setMessage(game.autoLeft ? autoMessage() : "Buena suerte…", "");
        // A pot test leaves the pot one coin short of full.
        (POT_FORCES[force] || []).forEach((kind) => {
            game.pots[kind] = Math.max(game.pots[kind], POTS.capacity - 1);
            pots[kind].setLevel(game.pots[kind], 500);
        });
        let result = null;
        try {
            result = await spinOnce(force);
            if (result.scatter.award) await playFreeGames(result.scatter.award);
        } catch (error) {
            console.error(error);
            teardownBonus();
            if (game.free) {
                game.mode = "base";
                game.free = null;
                cabinet.free = 0;
                placeCabinet();
                restoreCabinetLook(0);
            }
            setMessage("Ocurrió un error en la animación. Tu saldo se conservó.", "warn");
        }
        game.busy = false;
        dom.win.textContent = fmt(game.roundWin);
        const quiet = !result || (!result.scatter.award && !Object.values(result.coins.drops).some(Boolean));
        if (game.roundWin <= 0 && quiet) {
            setMessage(game.autoLeft ? autoMessage() : IDLE_MESSAGE, "");
        }
        setState("IDLE");
        updateHUD();
        if (result && result.lineWins.length > 1 && !result.coins.triggered && !result.bonusTotal && !result.scatter.award && !game.autoLeft && !game.turbo) {
            highlightCells(uniqueCells(result.lineWins.flatMap((win) => win.cells)));
            drawLines(result.lineWins);
            startLineCycle(result.lineWins);
        }
        return result;
    }

    // ------------------------------------------------------------ auto spin

    // Name of the feature a round triggered, or null for a plain spin.
    function featureOf(result) {
        if (!result) return null;
        if (result.scatter.award) return "los giros gratis";
        if (result.bonusTriggered) return "el bono de monedas";
        return null;
    }

    function autoMessage() {
        return game.autoLeft === Infinity ? "Giro automático hasta que se active una función"
            : `Giro automático · quedan ${game.autoLeft}`;
    }

    // `count` is a number of spins, or Infinity to spin until a feature starts.
    async function startAuto(count) {
        if (game.state !== "IDLE" || game.busy) return;
        game.autoLeft = count;
        updateControls();
        while (game.autoLeft > 0) {
            if (game.balance < bet()) {
                setMessage("Auto detenido: saldo insuficiente.", "warn");
                stopAuto();
                break;
            }
            game.autoLeft -= 1;
            const last = game.autoLeft === 0;
            const untilFeature = game.autoLeft === Infinity;
            const name = featureOf(await playRound());
            if (untilFeature && name && game.autoLeft > 0) {
                setMessage(`Auto detenido: se activó ${name}.`, "feature");
                break;
            }
            if (last) break;
            await wait(game.turbo ? 120 : 380);
        }
        game.autoLeft = 0;
        updateControls();
    }

    function stopAuto() {
        game.autoLeft = 0;
        updateControls();
    }

    // ------------------------------------------------------------ input

    function splashOpen() { return Boolean(dom.splash) && !game.introDone; }

    function closeSplash() {
        if (game.introDone) return;
        game.introDone = true;
        Sound.unlock();
        Sound.startMusic();
        Sound.play("whoosh");
        Sound.play("gong", 0.7);
        flashScreen(0.4, 0xfff0d8);
        if (dom.splash) {
            dom.splash.classList.add("is-leaving");
            setTimeout(() => { dom.splash.hidden = true; }, 550);
        }
        dom.spin.focus({ preventScroll: true });
        setMessage(IDLE_MESSAGE, "");
    }

    function skipCelebrations() {
        skip("banner");
        skip("bonus");
        skip("gems");
    }

    function primaryAction() {
        if (splashOpen()) { closeSplash(); return; }
        Sound.unlock();
        if (game.autoLeft > 0) {
            stopAuto();
            quickStop();
            return;
        }
        if (game.state === "IDLE" && !game.busy) {
            Sound.play("click");
            playRound();
        } else if (game.state === "SPINNING") {
            quickStop();
        } else {
            skipCelebrations();
        }
    }

    dom.spin.addEventListener("click", primaryAction);
    if (dom.play) dom.play.addEventListener("click", closeSplash);

    function paytableOpen() { return !dom.paytable.hidden; }

    document.addEventListener("keydown", (event) => {
        if (event.code === "Escape") {
            if (paytableOpen()) closePaytable();
            dom.autoMenu.hidden = true;
            closeDemoMenu();
            return;
        }
        if (splashOpen() && event.code === "Enter") { event.preventDefault(); closeSplash(); return; }
        if (event.code !== "Space" && event.key !== " ") return;
        if (paytableOpen()) return;
        event.preventDefault();
        if (event.repeat) return;
        primaryAction();
    });
    document.addEventListener("keyup", (event) => {
        if ((event.code === "Space" || event.key === " ") && !paytableOpen()) event.preventDefault();
    });

    app.view.addEventListener("pointerdown", () => {
        Sound.unlock();
        if (game.state === "SPINNING") quickStop();
        else if (bannerOpen || game.state !== "IDLE") skipCelebrations();
    });

    dom.turbo.addEventListener("click", () => {
        Sound.unlock();
        game.turbo = !game.turbo;
        Sound.play("click");
        updateControls();
    });

    dom.auto.addEventListener("click", (event) => {
        event.stopPropagation();
        Sound.unlock();
        Sound.play("click");
        if (game.autoLeft > 0) { stopAuto(); return; }
        closeDemoMenu();
        dom.autoMenu.hidden = !dom.autoMenu.hidden;
    });
    DEMO.autoSpinCounts.forEach((count) => {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = `${count} giros`;
        button.dataset.auto = String(count);
        button.addEventListener("click", (event) => {
            event.stopPropagation();
            dom.autoMenu.hidden = true;
            Sound.play("click");
            startAuto(count);
        });
        dom.autoMenu.appendChild(button);
    });
    {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "auto-until";
        button.textContent = "Hasta una función";
        button.title = "Gira sin límite hasta que se activen los giros gratis o el bono";
        button.dataset.auto = "feature";
        button.addEventListener("click", (event) => {
            event.stopPropagation();
            dom.autoMenu.hidden = true;
            Sound.play("click");
            startAuto(Infinity);
        });
        dom.autoMenu.appendChild(button);
    }

    function closeDemoMenu() {
        dom.demoMenu.hidden = true;
        dom.demo.setAttribute("aria-expanded", "false");
    }

    dom.demo.addEventListener("click", (event) => {
        event.stopPropagation();
        Sound.unlock();
        Sound.play("click");
        dom.autoMenu.hidden = true;
        closeDenomMenu();
        const open = dom.demoMenu.hidden;
        dom.demoMenu.hidden = !open;
        dom.demo.setAttribute("aria-expanded", String(open));
    });
    dom.demoMenu.addEventListener("click", (event) => event.stopPropagation());
    document.addEventListener("click", () => {
        dom.autoMenu.hidden = true;
        closeDemoMenu();
        closeDenomMenu();
    });

    function changeBet(direction) {
        if (game.state !== "IDLE" || game.busy || game.autoLeft) return;
        const next = Math.min(DEMO.betCredits.length - 1, Math.max(0, game.betIndex + direction));
        if (next === game.betIndex) return;
        game.betIndex = next;
        betChanged();
    }

    function betChanged() {
        Sound.unlock();
        Sound.play("click");
        clearWinDisplay();
        reels.forEach((reel) => reel.refresh());
        updateHUD();
        Object.values(plaques).forEach((entry) => {
            tween(260, (p) => entry.value.scale.set(1 + 0.18 * Math.sin(p * Math.PI)), easeLinear);
        });
        dom.bet.classList.remove("is-bump");
        void dom.bet.offsetWidth;
        dom.bet.classList.add("is-bump");
        setMessage(`Apuesta ${fmt(bet())} · denominación ${denominationLabel(denomination())}`, "");
    }

    // Denomination: what each credit is worth (5¢ to $1).
    function closeDenomMenu() {
        dom.denomMenu.hidden = true;
        dom.denom.setAttribute("aria-expanded", "false");
    }
    DEMO.denominations.forEach((value, index) => {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.index = String(index);
        button.innerHTML = `<b>${denominationLabel(value)}</b><small>desde ${fmt(value * DEMO.betCredits[0])}</small>`;
        button.addEventListener("click", (event) => {
            event.stopPropagation();
            closeDenomMenu();
            if (game.state !== "IDLE" || game.busy || game.autoLeft) return;
            if (index === game.denomIndex) return;
            game.denomIndex = index;
            betChanged();
        });
        dom.denomMenu.appendChild(button);
    });
    dom.denom.addEventListener("click", (event) => {
        event.stopPropagation();
        Sound.unlock();
        Sound.play("click");
        dom.autoMenu.hidden = true;
        closeDemoMenu();
        const open = dom.denomMenu.hidden;
        dom.denomMenu.hidden = !open;
        dom.denom.setAttribute("aria-expanded", String(open));
        dom.denomMenu.querySelectorAll("button").forEach((button) => {
            button.classList.toggle("is-current", Number(button.dataset.index) === game.denomIndex);
        });
    });
    dom.denomMenu.addEventListener("click", (event) => event.stopPropagation());
    dom.betDown.addEventListener("click", () => changeBet(-1));
    dom.betUp.addEventListener("click", () => changeBet(1));

    dom.refill.addEventListener("click", () => {
        if (game.state !== "IDLE" || game.busy) return;
        Sound.unlock();
        Sound.play("collect", 7);
        Sound.play("coin");
        game.balance += DEMO.refill;
        updateHUD();
        setMessage(`Recarga: +${fmt(DEMO.refill)}`, "");
    });

    Object.entries(dom.forceButtons).forEach(([kind, button]) => {
        button.addEventListener("click", () => {
            Sound.unlock();
            Sound.play("click");
            closeDemoMenu();
            playRound(kind);
        });
    });

    // Plays a jackpot cinematic on its own: nothing is wagered or credited.
    async function previewJackpot(level) {
        if (game.busy || game.state !== "IDLE") return;
        game.busy = true;
        setState("BONUS");
        setMessage(`Vista previa del jackpot ${level}: no cuesta ni paga nada`, "feature");
        try {
            await jackpotCinematic(level, JACKPOTS[level] * bet(), { full: level === "GRAND" });
        } catch (error) {
            console.error(error);
        }
        game.busy = false;
        setState("IDLE");
        setMessage(IDLE_MESSAGE, "");
        updateHUD();
    }

    Object.entries(dom.previewButtons).forEach(([level, button]) => {
        button.addEventListener("click", () => {
            Sound.unlock();
            Sound.play("click");
            closeDemoMenu();
            previewJackpot(level);
        });
    });

    function renderMute() {
        const isMuted = Sound.isMuted();
        dom.mute.setAttribute("aria-pressed", String(isMuted));
        dom.mute.setAttribute("aria-label", isMuted ? "Activar efectos de sonido" : "Silenciar efectos de sonido");
        dom.mute.dataset.off = String(isMuted);
    }
    dom.mute.addEventListener("click", () => {
        Sound.setMuted(!Sound.isMuted());
        Sound.unlock();
        Sound.play("click");
        renderMute();
    });
    renderMute();

    function renderMusic() {
        const off = Sound.isMusicMuted();
        dom.music.setAttribute("aria-pressed", String(off));
        dom.music.setAttribute("aria-label", off ? "Activar música" : "Silenciar música");
        dom.music.dataset.off = String(off);
    }
    dom.music.addEventListener("click", () => {
        Sound.setMusicMuted(!Sound.isMusicMuted());
        Sound.unlock();
        if (game.introDone) Sound.startMusic();
        Sound.play("click");
        renderMusic();
    });
    renderMusic();

    const fullscreenSupported = Boolean(document.fullscreenEnabled && document.documentElement.requestFullscreen);
    if (!fullscreenSupported) dom.fullscreen.hidden = true;
    dom.fullscreen.addEventListener("click", () => {
        Sound.unlock();
        Sound.play("click");
        if (document.fullscreenElement) document.exitFullscreen();
        else document.documentElement.requestFullscreen().catch(() => {});
    });
    document.addEventListener("fullscreenchange", () => {
        dom.fullscreen.dataset.active = String(Boolean(document.fullscreenElement));
    });

    // ------------------------------------------------------------ paytable

    let lastFocus = null;

    function payRow(id) {
        const lineBet = bet() / PAYLINES.length;
        return [5, 4, 3].map((count) => `<span><b>${count}×</b> ${fmt(PAYTABLE[id][count] * lineBet)}</span>`).join("");
    }

    function lineDiagram(rows, index) {
        let cells = "";
        for (let row = 0; row < ROWS; row += 1) {
            for (let reel = 0; reel < REELS; reel += 1) cells += `<i class="${rows[reel] === row ? "on" : ""}"></i>`;
        }
        const color = `#${LINE_COLORS[index].toString(16).padStart(6, "0")}`;
        return `<figure class="line-diagram" style="--line:${color}"><div>${cells}</div><figcaption>${index + 1}</figcaption></figure>`;
    }

    function renderPaytable() {
        const total = bet();
        const regular = ["KOI", "KOHAKU", "TURTLE", "LOTUS", "LANTERN", "A", "K", "Q", "J"];
        const card = (id, name, body) => `
            <article class="pay-card">
              ${thumb(id)}
              <div><h4>${name}</h4><p class="pays">${body}</p></div>
            </article>`;
        const jackpots = JACKPOT_ORDER.slice().reverse().map((level) => `<tr><th><span class="jp jp-${level.toLowerCase()}">${level}</span></th><td>${JACKPOTS[level]}× apuesta</td><td>${fmt(JACKPOTS[level] * total)}</td></tr>`).join("");
        const coinValues = COIN.values.filter((value) => value.mult).map((value) => fmt(value.mult * total)).join(" · ");
        const multipliers = POTS.multipliers.map((entry) => `×${entry.value}`).join(", ");
        const scatterPays = [5, 4, 3].map((count) => `<span><b>${count}×</b> ${fmt(FREE_GAMES.pays[count] * total)}</span>`).join("");
        const freeAwards = [3, 4, 5].map((count) => `${count} → ${FREE_GAMES.awards[count]}`).join(", ") + " giros gratis";
        const unlock = BONUS.unlock.map((count, index) => `<b>${count}</b> monedas abren la fila ${BONUS.startRows + index + 1}`).join(", ");
        dom.paytableBody.innerHTML = `
          <p class="pay-note"><strong>Juego de entretenimiento.</strong> El dinero que se muestra es ficticio:
          no se apuesta ni se gana dinero real. Premios calculados para la apuesta actual de <b>${fmt(total)}</b>
          (denominación ${denominationLabel(denomination())}, ${PAYLINES.length} líneas).</p>

          <h3>Símbolos</h3>
          <div class="pay-grid">${regular.map((id) => card(id, SYMBOLS[id].name, payRow(id))).join("")}</div>

          <h3>Símbolos especiales</h3>
          <div class="pay-grid special">
            ${card("WILD", SYMBOLS.WILD.name, `${payRow("WILD")}<br>Sustituye a todos los símbolos excepto la Moneda de la Fortuna y la Puerta de la Luna. Aparece en los rodillos 2, 3 y 4.`)}
            ${card("SCATTER", SYMBOLS.SCATTER.name, `${scatterPays}<br>Paga en cualquier posición y da <b>giros gratis</b>: ${freeAwards}.`)}
            ${card("COIN", SYMBOLS.COIN.name, `${BONUS.trigger} o más monedas en cualquier posición inician el <b>bono de monedas</b>. Cada moneda muestra un premio (${coinValues}) o un jackpot.`)}
          </div>

          <h3>Giros gratis</h3>
          <ul class="pay-list">
            <li>3, 4 o 5 Puertas de la Luna dan ${freeAwards}. Se juegan con la apuesta que los ganó y no cuestan nada.</li>
            <li>En los giros gratis caen más monedas y muchas más son de color, así que las ollas se llenan más rápido. Las ganancias de línea pagan <b>×${FREE_GAMES.lineMultiplier}</b>.</li>
            <li>3 o más Puertas de la Luna durante los giros gratis suman otra vez los mismos giros.</li>
            <li>El bono de monedas también puede salir en los giros gratis; al terminar, los giros gratis continúan.</li>
          </ul>

          <h3>Las tres ollas</h3>
          <div class="pay-feature">
            ${thumb("POTS")}
            <ul class="pay-list">
              <li>En el juego base algunas monedas son de jade, rojas o azules. Cada moneda de color vuela a la olla de su color y la llena un poco. Cada olla se llena con ${POTS.capacity} monedas.</li>
              <li><b>Cuando una olla se llena, empieza el bono de monedas</b> con su función, y la olla se vacía. Si en el tablero hay menos de ${BONUS.trigger} monedas, la olla derrama monedas de oro hasta completar ${BONUS.trigger}.</li>
              <li><b>Olla de Jade · extra spins:</b> el bono trae ${POTS.reserveSpins} spins de reserva. Cuando se acaban los ${BONUS.respins} respins, se juega uno de reserva: <b>EXTRA SPIN</b>. Si en él cae una moneda, los respins vuelven a ${BONUS.respins}.</li>
              <li><b>Olla Roja · multiplicadores:</b> ${POTS.markers} casillas del tablero tienen un multiplicador (${multipliers}). La moneda que cae en esa casilla vale su premio por el multiplicador; después el multiplicador salta a otra casilla vacía con un valor nuevo. Las casillas con multiplicador reciben moneda más seguido.</li>
              <li><b>Olla Azul · doble pantalla:</b> aparece una segunda pantalla con las mismas monedas iniciales, que juega sus propios respins.</li>
              <li>Si dos o tres ollas se llenan en el mismo giro, sus funciones se juntan en el mismo bono.</li>
            </ul>
          </div>

          <h3>Bono de monedas con pantalla extendida</h3>
          <ul class="pay-list">
            <li>El tablero se convierte en las 3 filas de abajo de una pantalla de 5 × ${BONUS.rows}. Las monedas que iniciaron el bono quedan fijas; las 3 filas de arriba están selladas.</li>
            <li>Tienes ${BONUS.respins} respins. Cada moneda nueva queda fija y reinicia los respins.</li>
            <li>Al juntar monedas se rompen los sellos: ${unlock}. Cada fila nueva también reinicia los respins.</li>
            <li>El bono termina cuando se agotan los respins (y los extra spins) o se llenan las ${BONUS_CELLS} casillas. Al final se suman todas las monedas. Llenar las ${BONUS_CELLS} casillas de una pantalla añade el jackpot <b>GRAND</b>.</li>
          </ul>
          <table class="pay-table"><thead><tr><th>Jackpot</th><th>Valor</th><th>Premio</th></tr></thead><tbody>${jackpots}</tbody></table>

          <h3>20 líneas de pago</h3>
          <p class="pay-small">Se paga la mejor combinación por línea, de izquierda a derecha desde el primer rodillo. Se suman las ganancias de líneas distintas.</p>
          <div class="lines-grid">${PAYLINES.map(lineDiagram).join("")}</div>

          <h3>Controles</h3>
          <ul class="pay-list">
            <li><b>GIRAR</b> o la <b>barra espaciadora</b>: gira; durante el giro, detiene los rodillos al instante.</li>
            <li><b>TURBO</b>: animaciones más rápidas. <b>AUTO</b>: 10 a 100 giros automáticos; púlsalo de nuevo para detener.</li>
            <li>Toca el tablero o pulsa espacio para saltar las celebraciones.</li>
            <li><b>Probar funciones</b> fuerza en el siguiente giro los giros gratis, el bono de monedas o una olla llena, solo para probarlos.</li>
            <li>Música y efectos se silencian por separado. La elección se recuerda.</li>
          </ul>
          <p class="pay-small">Matemática del simulador: RTP simulado de aproximadamente 96.6 % (3 millones de giros con
          <code>node tools/simulate.js</code>), con las ollas llenándose de giro en giro y los giros gratis incluidos. Los giros de prueba forzados no forman parte de esa medición.</p>`;
        dom.paytableBody.querySelectorAll("canvas[data-thumb]").forEach((target) => paintCanvas(target, thumbnails[target.dataset.thumb]));
    }

    function thumb(id) {
        const source = thumbnails[id];
        if (typeof source === "string") return `<img class="thumb" src="${source}" alt="">`;
        return `<canvas class="thumb${id === "POTS" ? " thumb-wide" : ""}" data-thumb="${id}" aria-hidden="true"></canvas>`;
    }

    function openPaytable() {
        lastFocus = document.activeElement;
        renderPaytable();
        dom.paytable.hidden = false;
        dom.paytableClose.focus();
    }

    function closePaytable() {
        dom.paytable.hidden = true;
        if (lastFocus && lastFocus.focus) lastFocus.focus();
    }

    dom.paytableBtn.addEventListener("click", () => { Sound.unlock(); Sound.play("click"); openPaytable(); });
    dom.paytableClose.addEventListener("click", closePaytable);
    dom.paytable.addEventListener("click", (event) => { if (event.target === dom.paytable) closePaytable(); });

    // ------------------------------------------------------------ start

    layout();
    updateHUD();
    setState("IDLE");
    setMessage(dom.splash ? "Pulsa JUGAR para empezar." : IDLE_MESSAGE, "");
    if (!dom.splash) game.introDone = true;
    // The large bonus textures are painted while the player reads the splash.
    setTimeout(() => ensureBonusTextures(), 900);

    // Exposed for manual testing from the browser console.
    window.KoiDeJade = { game, reels, pots, playRound, startAuto, quickStop, closeSplash, previewJackpot };
    // Voices load asynchronously in some browsers; ask early.
    if (window.speechSynthesis) window.speechSynthesis.getVoices();
}());
