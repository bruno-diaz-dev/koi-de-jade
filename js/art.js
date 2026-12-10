/*
 * Koi de Jade: procedural artwork.
 *
 * Everything the game shows is painted here on 2D canvases at start-up:
 * symbols, coins, the three pots, the jade seals of the extended screen, the
 * night pond, the lacquered columns, the frame, the jackpot plaques, the logo
 * and the particle textures. The painter uses simple "materials" (embossed
 * gold, enamel, porcelain, faceted gems) built from gradients, inner shadows
 * and highlights, and a small height-field renderer sculpts the koi, the
 * turtle, the lotus, the lantern, the coins and the pots, so the game needs
 * no image files.
 */

(function (root) {
    "use strict";

    const TAU = Math.PI * 2;
    const SYMBOL_SIZE = 320;
    // Both families are embedded in css/fonts.css; game.js waits for them
    // before painting, so the canvases never fall back to a system font.
    const DISPLAY_FONT = "Cinzel, 'Palatino Linotype', 'Book Antiqua', Palatino, Georgia, serif";
    const UI_FONT = "'Barlow Condensed', Bahnschrift, 'Segoe UI', 'Arial Narrow', Arial, sans-serif";

    const GOLD = [[0, "#fff7d6"], [0.16, "#ffd865"], [0.4, "#b5701a"], [0.54, "#ffe594"], [0.76, "#9c590d"], [1, "#eeb43e"]];
    const SILVER = [[0, "#ffffff"], [0.22, "#e2ebf5"], [0.46, "#8d9db3"], [0.6, "#f4f7fb"], [0.84, "#66768c"], [1, "#c8d3e1"]];

    // Art canvases are painted once and only read back by the WebGL texture
    // upload. A CPU-backed canvas paints the many blurred shadows several
    // times faster than a GPU canvas and does not stall the WebGL context.
    const CONTEXT_OPTIONS = { willReadFrequently: true };

    // ------------------------------------------------------------ primitives

    function canvas(width, height) {
        const element = document.createElement("canvas");
        element.width = Math.max(1, Math.round(width));
        element.height = Math.max(1, Math.round(height));
        return element;
    }

    function stopsOf(list) {
        return list.map((stop, index) => (Array.isArray(stop) ? stop : [index / (list.length - 1), stop]));
    }

    // Paths remember their bounding box so inner shadows can stay local.
    function bounded(path, x0, y0, x1, y1) {
        path.bounds = { x0, y0, x1, y1 };
        return path;
    }

    function polyPath(points) {
        const path = new Path2D();
        points.forEach(([x, y], index) => (index ? path.lineTo(x, y) : path.moveTo(x, y)));
        path.closePath();
        const xs = points.map((point) => point[0]);
        const ys = points.map((point) => point[1]);
        return bounded(path, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys));
    }

    function circlePath(x, y, r) {
        const path = new Path2D();
        path.arc(x, y, r, 0, TAU);
        return bounded(path, x - r, y - r, x + r, y + r);
    }

    function ringPath(x, y, outer, inner) {
        const path = new Path2D();
        path.arc(x, y, outer, 0, TAU);
        path.moveTo(x + inner, y);
        path.arc(x, y, inner, 0, TAU, true);
        return bounded(path, x - outer, y - outer, x + outer, y + outer);
    }

    function ellipsePath(x, y, rx, ry, rotation) {
        const path = new Path2D();
        path.ellipse(x, y, rx, ry, rotation || 0, 0, TAU);
        const r = Math.max(rx, ry);
        return bounded(path, x - r, y - r, x + r, y + r);
    }

    function roundRectPath(x, y, w, h, r) {
        const path = new Path2D();
        path.moveTo(x + r, y);
        path.arcTo(x + w, y, x + w, y + h, r);
        path.arcTo(x + w, y + h, x, y + h, r);
        path.arcTo(x, y + h, x, y, r);
        path.arcTo(x, y, x + w, y, r);
        path.closePath();
        return bounded(path, x, y, x + w, y + h);
    }

    // Rectangle with cut corners, the shape of the symbol frames.
    function chamferPath(x, y, w, h, c) {
        return polyPath([[x + c, y], [x + w - c, y], [x + w, y + c], [x + w, y + h - c], [x + w - c, y + h],
            [x + c, y + h], [x, y + h - c], [x, y + c]]);
    }

    function linePath(points) {
        const path = new Path2D();
        points.forEach(([x, y], index) => (index ? path.lineTo(x, y) : path.moveTo(x, y)));
        return path;
    }

    // Closed curve through the midpoints of `points`, using each point as a
    // control point. Repeat a point to keep a sharper corner there.
    function smoothPath(points) {
        const path = new Path2D();
        const n = points.length;
        const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const start = mid(points[n - 1], points[0]);
        path.moveTo(start[0], start[1]);
        for (let i = 0; i < n; i += 1) {
            const next = mid(points[i], points[(i + 1) % n]);
            path.quadraticCurveTo(points[i][0], points[i][1], next[0], next[1]);
        }
        path.closePath();
        const xs = points.map((point) => point[0]);
        const ys = points.map((point) => point[1]);
        return bounded(path, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys));
    }

    function mirror(points) {
        return points.map(([x, y]) => [100 - x, y]);
    }

    function seeded(seed) {
        let state = seed >>> 0;
        return () => {
            state = (state + 0x6D2B79F5) >>> 0;
            let t = state;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    /**
     * A painter draws in a unit space scaled by S canvas pixels per unit.
     * Shadow sizes are given in units and converted, because canvas shadows
     * ignore the current transform.
     */
    function painter(ctx, S) {
        const p = {
            ctx, S,
            linear(x0, y0, x1, y1, list) {
                const gradient = ctx.createLinearGradient(x0, y0, x1, y1);
                stopsOf(list).forEach(([offset, color]) => gradient.addColorStop(offset, color));
                return gradient;
            },
            radial(x, y, r, list, fx, fy) {
                const gradient = ctx.createRadialGradient(fx ?? x, fy ?? y, 0, x, y, r);
                stopsOf(list).forEach(([offset, color]) => gradient.addColorStop(offset, color));
                return gradient;
            },
            gold(y0, y1) { return p.linear(0, y0, 0, y1, GOLD); },
            silver(y0, y1) { return p.linear(0, y0, 0, y1, SILVER); },
            shadow(color, blur, dx, dy) {
                ctx.shadowColor = color;
                ctx.shadowBlur = blur * S;
                ctx.shadowOffsetX = (dx || 0) * S;
                ctx.shadowOffsetY = (dy || 0) * S;
            },
            fill(path, style) { ctx.fillStyle = style; ctx.fill(path); },
            stroke(path, style, width) {
                ctx.strokeStyle = style;
                ctx.lineWidth = width;
                ctx.lineJoin = "round";
                ctx.lineCap = "round";
                ctx.stroke(path);
            },
            // Shadow cast inside `path` by everything outside it.
            innerShadow(path, color, blur, dx, dy) {
                ctx.save();
                ctx.clip(path);
                // The outside region only needs to reach a few blur radii past
                // the shape; a larger one makes the blurred shadow slower to paint.
                const hole = new Path2D();
                if (path.bounds) {
                    const reach = blur * 3 + Math.abs(dx || 0) + Math.abs(dy || 0) + 2;
                    const b = path.bounds;
                    hole.rect(b.x0 - reach, b.y0 - reach, b.x1 - b.x0 + reach * 2, b.y1 - b.y0 + reach * 2);
                } else {
                    const m = ctx.getTransform();
                    const w = ctx.canvas.width / Math.abs(m.a || 1);
                    const h = ctx.canvas.height / Math.abs(m.d || 1);
                    const ox = -m.e / (m.a || 1);
                    const oy = -m.f / (m.d || 1);
                    hole.rect(ox - w * 0.1, oy - h * 0.1, w * 1.2, h * 1.2);
                }
                hole.addPath(path);
                p.shadow(color, blur, dx, dy);
                ctx.fillStyle = "#000";
                ctx.fill(hole, "evenodd");
                ctx.restore();
            },
            // Embossed fill lit from the top left.
            relief(path, fill, options) {
                const o = options || {};
                const depth = o.depth ?? 2;
                ctx.save();
                if (o.drop !== false) p.shadow(o.dropColor || "rgba(0,0,0,0.55)", o.dropBlur ?? 4, 0, o.dropY ?? 2);
                p.fill(path, fill);
                ctx.restore();
                p.innerShadow(path, o.light || "rgba(255,255,255,0.85)", depth * 0.9, depth * 0.55, depth * 0.75);
                p.innerShadow(path, o.dark || "rgba(0,0,0,0.62)", depth * 1.3, -depth * 0.55, -depth * 0.95);
                if (o.stroke) p.stroke(path, o.stroke, o.strokeWidth || 1);
            },
            // Additive soft light.
            glow(x, y, r, color) {
                ctx.save();
                ctx.globalCompositeOperation = "lighter";
                ctx.fillStyle = p.radial(x, y, r, [color, "rgba(0,0,0,0)"]);
                ctx.fillRect(x - r, y - r, r * 2, r * 2);
                ctx.restore();
            },
            glowLine(points, color, width) {
                const path = linePath(points);
                ctx.save();
                p.shadow(color, 3, 0, 0);
                p.stroke(path, color, width);
                ctx.restore();
                p.stroke(path, "rgba(255,255,255,0.85)", width * 0.35);
            },
            gloss(path, top, bottom, alpha) {
                ctx.save();
                ctx.clip(path);
                ctx.fillStyle = p.linear(0, top, 0, bottom, [`rgba(255,255,255,${alpha})`, "rgba(255,255,255,0)"]);
                ctx.fillRect(-500, top, 1100, bottom - top);
                ctx.restore();
            },
            // Polished gem: base colour, facet shading and a specular spot.
            gem(path, x, y, r, colors) {
                p.relief(path, p.radial(x, y, r * 1.25, colors, x - r * 0.35, y - r * 0.45), { depth: Math.max(0.8, r * 0.18), dropBlur: 2, dropY: 1 });
                ctx.save();
                ctx.clip(path);
                ctx.globalAlpha = 0.22;
                for (let i = 0; i < 8; i += 1) {
                    const angle = (TAU * i) / 8 + 0.3;
                    p.stroke(linePath([[x, y], [x + Math.cos(angle) * r * 1.4, y + Math.sin(angle) * r * 1.4]]), "#ffffff", r * 0.06);
                }
                ctx.restore();
                p.fill(ellipsePath(x - r * 0.32, y - r * 0.38, r * 0.38, r * 0.2, -0.6), "rgba(255,255,255,0.9)");
                p.fill(circlePath(x + r * 0.35, y + r * 0.4, r * 0.09), "rgba(255,255,255,0.55)");
            },
            sparkle(x, y, r, color) {
                ctx.save();
                ctx.globalCompositeOperation = "lighter";
                const path = new Path2D();
                for (let i = 0; i < 8; i += 1) {
                    const radius = i % 2 ? r * 0.18 : r;
                    const angle = (Math.PI / 4) * i - Math.PI / 2;
                    const px = x + Math.cos(angle) * radius;
                    const py = y + Math.sin(angle) * radius;
                    if (i) path.lineTo(px, py); else path.moveTo(px, py);
                }
                path.closePath();
                p.fill(path, color || "#ffffff");
                ctx.restore();
                p.glow(x, y, r * 1.2, "rgba(255,255,255,0.5)");
            },
            feather(x, y, angleDegrees, length, width, colors, depth) {
                const angle = (angleDegrees * Math.PI) / 180;
                const dx = Math.cos(angle);
                const dy = Math.sin(angle);
                const path = ellipsePath(x + (dx * length) / 2, y + (dy * length) / 2, length / 2, width / 2, angle);
                p.relief(path, p.linear(x, y, x + dx * length, y + dy * length, colors), {
                    depth: depth ?? 0.9, dropBlur: 2, dropY: 1, stroke: "rgba(30,8,24,0.7)", strokeWidth: 0.6,
                });
                p.stroke(linePath([[x + dx * 2, y + dy * 2], [x + dx * length * 0.88, y + dy * length * 0.88]]), "rgba(255,255,255,0.45)", 0.55);
            },
        };
        return p;
    }

    function surface(width, height, unitWidth) {
        const element = canvas(width, height);
        const ctx = element.getContext("2d", CONTEXT_OPTIONS);
        const S = width / (unitWidth || 100);
        ctx.setTransform(S, 0, 0, S, 0, 0);
        return { element, ctx, p: painter(ctx, S), S };
    }

    // Glossy bevelled text: dark edge, gold rim, coloured fill and a top sheen.
    function richText(p, text, x, y, size, fontFamily, fill, rim, options) {
        const o = options || {};
        const { ctx } = p;
        const font = `${o.weight || 900} ${size}px ${fontFamily}`;
        ctx.save();
        ctx.font = font;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.lineJoin = "round";
        p.shadow("rgba(0,0,0,0.7)", size * 0.07, 0, size * 0.04);
        ctx.lineWidth = size * (o.edge ?? 0.17);
        ctx.strokeStyle = o.edgeColor || "#140802";
        ctx.strokeText(text, x, y);
        ctx.restore();
        ctx.save();
        ctx.font = font;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.lineJoin = "round";
        ctx.lineWidth = size * (o.rimWidth ?? 0.12);
        ctx.strokeStyle = rim;
        ctx.strokeText(text, x, y);
        ctx.lineWidth = size * 0.03;
        ctx.strokeStyle = "rgba(40,14,2,0.9)";
        ctx.strokeText(text, x, y);
        ctx.fillStyle = fill;
        ctx.fillText(text, x, y);
        ctx.restore();
        // Sheen on the upper half of the glyphs, painted through the text shape.
        const sheen = canvas(ctx.canvas.width, ctx.canvas.height);
        const sctx = sheen.getContext("2d", CONTEXT_OPTIONS);
        sctx.setTransform(ctx.getTransform());
        sctx.font = font;
        sctx.textAlign = "center";
        sctx.textBaseline = "middle";
        sctx.fillText(text, x, y);
        sctx.globalCompositeOperation = "source-in";
        const gradient = sctx.createLinearGradient(0, y - size * 0.5, 0, y + size * 0.1);
        gradient.addColorStop(0, "rgba(255,255,255,0.95)");
        gradient.addColorStop(0.55, "rgba(255,255,255,0.18)");
        gradient.addColorStop(1, "rgba(255,255,255,0)");
        sctx.fillStyle = gradient;
        sctx.fillRect(-1000, -1000, 4000, 4000);
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = o.sheen ?? 0.55;
        ctx.drawImage(sheen, 0, 0);
        ctx.restore();
    }


    // ------------------------------------------------------------ symbol tiles

    // Enamel behind each picture: deep pond water lit from above.
    const THEMES = {
        KOI:     { enamel: ["#ffd27a", "#b8580e", "#2a0c02"], accent: "rgba(255,226,160,0.12)" },
        KOHAKU:  { enamel: ["#ff9a8a", "#b0182a", "#2a0208"], accent: "rgba(255,200,190,0.12)" },
        TURTLE:  { enamel: ["#8affd0", "#0e7a5a", "#021d16"], accent: "rgba(180,255,230,0.12)" },
        LOTUS:   { enamel: ["#ffb4e6", "#a01e78", "#26031d"], accent: "rgba(255,210,240,0.12)" },
        LANTERN: { enamel: ["#ffc48a", "#b03a10", "#2e0802"], accent: "rgba(255,220,170,0.12)" },
        WILD:    { enamel: ["#b8ffe0", "#0e8a6a", "#03231c"], accent: "rgba(220,255,240,0.16)" },
        SCATTER: { enamel: ["#8a7aff", "#2a1a8a", "#070320"], accent: "rgba(200,190,255,0.14)" },
    };

    const ENAMEL = () => chamferPath(9.5, 9.5, 81, 81, 11);
    const JADE_GEM = ["#ffffff", "#7affc4", "#0c8a5c", "#023a24"];
    const RUBY_GEM = ["#ffffff", "#ff7a8a", "#b0102a", "#40020c"];
    const SAPPHIRE_GEM = ["#ffffff", "#7ac0ff", "#1650c8", "#04184a"];
    const AMBER_GEM = ["#ffffff", "#ffe27a", "#d88a10", "#5a2a00"];

    function tile(p, theme) {
        const { ctx } = p;
        const outer = chamferPath(3, 3, 94, 94, 16);
        ctx.save();
        p.shadow("rgba(0,0,0,0.65)", 6, 0, 3);
        p.fill(outer, "#000");
        ctx.restore();
        p.relief(outer, p.linear(0, 3, 0, 97, [[0, "#fffbe2"], [0.12, "#ffd96a"], [0.34, "#b8741c"], [0.5, "#ffe9a0"], [0.68, "#9a5a0e"], [0.88, "#e8a83a"], [1, "#6a3606"]]), { depth: 2.4, drop: false });
        // Engraved groove and a jade inlay around the enamel.
        p.stroke(chamferPath(6.4, 6.4, 87.2, 87.2, 14.2), "rgba(70,28,2,0.8)", 0.9);
        p.stroke(chamferPath(7.4, 7.4, 85.2, 85.2, 13.2), p.linear(0, 7, 0, 93, ["#c8ffe6", "#2ad69a", "#0a6a48", "#3af0b0"]), 1.4);
        p.stroke(chamferPath(8.9, 8.9, 82.2, 82.2, 11.4), "rgba(255,248,214,0.95)", 0.9);
        p.stroke(chamferPath(8.9, 8.9, 82.2, 82.2, 11.4), "rgba(60,22,2,0.7)", 0.35);
        const enamel = ENAMEL();
        p.fill(enamel, p.radial(50, 50, 62, theme.enamel, 50, 30));
        ctx.save();
        ctx.clip(enamel);
        // Ripples spreading over the water, and a scale lattice.
        [14, 24, 34, 44, 54].forEach((r, index) => {
            p.stroke(ellipsePath(50, 54, r, r * 0.42), theme.accent, index % 2 ? 0.7 : 1.1);
        });
        for (let row = 0; row < 7; row += 1) {
            for (let col = 0; col < 7; col += 1) {
                const x = 12 + col * 13 + (row % 2) * 6.5;
                const y = 14 + row * 11;
                const arc = new Path2D();
                arc.arc(x, y, 6.5, 0, Math.PI);
                p.stroke(arc, theme.accent, 0.5);
            }
        }
        ctx.fillStyle = p.linear(0, 10, 0, 90, ["rgba(255,255,255,0.12)", "rgba(255,255,255,0)", "rgba(0,0,0,0.25)"]);
        ctx.fillRect(0, 0, 100, 100);
        ctx.restore();
        p.innerShadow(enamel, "rgba(0,0,0,0.8)", 7, 0, 2.5);
        p.innerShadow(enamel, "rgba(255,255,255,0.25)", 2, 0, -1);
        // Gems set into the rim: jade on the edges, rubies in the corners.
        [5.5, 94.5].forEach((y) => {
            const diamond = polyPath([[50, y - 3.6], [53.6, y], [50, y + 3.6], [46.4, y]]);
            p.gem(diamond, 50, y, 3.6, JADE_GEM);
        });
        [[5.5, 50], [94.5, 50]].forEach(([x, y]) => p.gem(circlePath(x, y, 2.2), x, y, 2.2, JADE_GEM));
        [[10.2, 10.2], [89.8, 10.2], [10.2, 89.8], [89.8, 89.8]].forEach(([x, y]) => p.gem(circlePath(x, y, 2.3), x, y, 2.3, RUBY_GEM));
        return outer;
    }

    function finishTile(p, outer) {
        p.gloss(outer, 3, 46, 0.2);
    }

    // ------------------------------------------------------------ sculpted portraits

    /*
     * A small height-field renderer for the portrait symbols. A portrait is
     * a set of soft 3D bumps (super-ellipsoids seen from the front) blended
     * into one surface and lit per pixel: key and fill lights, aurora rim
     * lights, ambient occlusion from the surface's own cavities, glossy or
     * metallic highlights and, for fur and feathers, strands made by smearing
     * noise along a flow field (line integral convolution).
     */
    function smoothMax(a, b, k) {
        const h = Math.max(k - Math.abs(a - b), 0) / k;
        return Math.max(a, b) + h * h * k * 0.25;
    }

    function symmetricParts(list) {
        return list.concat(list.filter((part) => part.sym).map((part) => ({ ...part, x: 100 - part.x, rot: Math.PI - (part.rot || 0) })));
    }

    function boxBlur(source, N, radius) {
        const out = new Float32Array(source.length);
        const tmp = new Float32Array(source.length);
        const r = Math.max(1, radius);
        const w = r * 2 + 1;
        for (let y = 0; y < N; y += 1) {
            let sum = 0;
            for (let x = -r; x <= r; x += 1) sum += source[y * N + Math.min(N - 1, Math.max(0, x))];
            for (let x = 0; x < N; x += 1) {
                tmp[y * N + x] = sum / w;
                sum += source[y * N + Math.min(N - 1, x + r + 1)] - source[y * N + Math.max(0, x - r)];
            }
        }
        for (let x = 0; x < N; x += 1) {
            let sum = 0;
            for (let y = -r; y <= r; y += 1) sum += tmp[Math.min(N - 1, Math.max(0, y)) * N + x];
            for (let y = 0; y < N; y += 1) {
                out[y * N + x] = sum / w;
                sum += tmp[Math.min(N - 1, y + r + 1) * N + x] - tmp[Math.max(0, y - r) * N + x];
            }
        }
        return out;
    }

    function sculpt(size, scene) {
        const N = size;
        const unit = 100 / N;
        const count = N * N;
        const height = new Float32Array(count).fill(-1e9);
        const dist = new Float32Array(count).fill(-1e9);
        const mat = new Uint8Array(count);
        const parts = symmetricParts(scene.parts);
        parts.forEach((part) => {
            const { x, y, rx, ry, rz } = part;
            const z = part.z || 0;
            const n = part.n || 2;
            const rot = part.rot || 0;
            const taper = part.taper || 0;
            const k = part.k ?? 4;
            const bump = part.op === "bump";
            const ring = part.ring || 0;
            const reach = ring + Math.max(rx, ry * (1 + Math.abs(taper))) + (bump ? 0 : 8);
            const px0 = Math.max(0, Math.floor((x - reach) / unit));
            const px1 = Math.min(N - 1, Math.ceil((x + reach) / unit));
            const py0 = Math.max(0, Math.floor((y - reach) / unit));
            const py1 = Math.min(N - 1, Math.ceil((y + reach) / unit));
            const c = Math.cos(rot);
            const sn = Math.sin(rot);
            const radius = Math.min(rx, ry);
            for (let py = py0; py <= py1; py += 1) {
                const uy = (py + 0.5) * unit - y;
                for (let px = px0; px <= px1; px += 1) {
                    const ux = (px + 0.5) * unit - x;
                    const lx = ring ? Math.hypot(ux, uy) - ring : ux * c + uy * sn;
                    const ly = ring ? 0 : -ux * sn + uy * c;
                    const wy = ry * Math.max(0.04, 1 + (taper * lx) / rx);
                    const q = Math.pow(Math.abs(lx / rx), n) + Math.pow(Math.abs(ly / wy), n);
                    const i = py * N + px;
                    if (bump) {
                        if (q >= 1 || height[i] < -1e8) continue;
                        const t = 1 - q;
                        height[i] += rz * t * t * (3 - 2 * t);
                        if (part.mat !== undefined && t > (part.edge ?? 0.35)) mat[i] = part.mat;
                        continue;
                    }
                    const d = ((1 - q) * radius) / n;
                    // Continuous across the part's edge: inside it is the
                    // dome, outside it keeps falling away steeply.
                    const h = q < 1 ? z + rz * Math.pow(1 - q, part.profile || 1 / n) : z - (q - 1) * rz * 3;
                    if (height[i] < -1e8) {
                        height[i] = h;
                        mat[i] = part.mat || 0;
                    } else {
                        if (h > height[i]) mat[i] = part.mat || 0;
                        height[i] = smoothMax(height[i], h, k);
                    }
                    if (d > dist[i]) dist[i] = d;
                }
            }
        });
        let lowest = 1e9;
        for (let i = 0; i < count; i += 1) {
            if (height[i] > -1e8 && height[i] < lowest) lowest = height[i];
        }
        for (let i = 0; i < count; i += 1) if (height[i] < -1e8) height[i] = lowest - 6;

        // Albedo: material colour, then painted markings.
        const mats = scene.materials;
        const albedo = new Float32Array(count * 3);
        for (let i = 0; i < count; i += 1) {
            const color = mats[mat[i]].color;
            albedo[i * 3] = color[0];
            albedo[i * 3 + 1] = color[1];
            albedo[i * 3 + 2] = color[2];
        }
        symmetricParts(scene.paint || []).forEach((paint) => {
            const c = Math.cos(paint.rot || 0);
            const sn = Math.sin(paint.rot || 0);
            const soft = paint.soft ?? 0.6;
            const reach = Math.max(paint.rx, paint.ry);
            const px0 = Math.max(0, Math.floor((paint.x - reach) / unit));
            const px1 = Math.min(N - 1, Math.ceil((paint.x + reach) / unit));
            const py0 = Math.max(0, Math.floor((paint.y - reach) / unit));
            const py1 = Math.min(N - 1, Math.ceil((paint.y + reach) / unit));
            for (let py = py0; py <= py1; py += 1) {
                for (let px = px0; px <= px1; px += 1) {
                    const i = py * N + px;
                    if (paint.on && !paint.on.includes(mat[i])) continue;
                    const ux = (px + 0.5) * unit - paint.x;
                    const uy = (py + 0.5) * unit - paint.y;
                    const lx = (ux * c + uy * sn) / paint.rx;
                    const ly = (-ux * sn + uy * c) / paint.ry;
                    const q = Math.sqrt(lx * lx + ly * ly);
                    if (q >= 1) continue;
                    let w = Math.min(1, (1 - q) / soft);
                    w = w * w * (3 - 2 * w) * (paint.amount ?? 1);
                    for (let ch = 0; ch < 3; ch += 1) albedo[i * 3 + ch] += (paint.color[ch] - albedo[i * 3 + ch]) * w;
                }
            }
        });

        // Strands: noise smeared along the flow of the fur.
        const lic = new Float32Array(count).fill(0.5);
        const furry = mats.some((m) => m.fur);
        if (furry) {
            const random = seeded(scene.seed || 7);
            const octave = (size) => {
                const cell = Math.max(1.5, size / unit);
                const gw = Math.ceil(N / cell) + 2;
                const grid = new Float32Array(gw * gw);
                for (let i = 0; i < grid.length; i += 1) grid[i] = random();
                return (px, py) => {
                    const gx = px / cell;
                    const gy = py / cell;
                    const ix = Math.floor(gx);
                    const iy = Math.floor(gy);
                    let fx = gx - ix;
                    let fy = gy - iy;
                    fx = fx * fx * (3 - 2 * fx);
                    fy = fy * fy * (3 - 2 * fy);
                    const a = grid[iy * gw + ix] * (1 - fx) + grid[iy * gw + ix + 1] * fx;
                    const b = grid[(iy + 1) * gw + ix] * (1 - fx) + grid[(iy + 1) * gw + ix + 1] * fx;
                    return a * (1 - fy) + b * fy;
                };
            };
            const fine = octave(scene.hair || 0.55);
            const clump = octave(scene.clump || 2.4);
            const noise = new Float32Array(count);
            for (let py = 0; py < N; py += 1) {
                for (let px = 0; px < N; px += 1) noise[py * N + px] = 0.6 * fine(px, py) + 0.4 * clump(px, py);
            }
            const flowX = new Float32Array(count);
            const flowY = new Float32Array(count);
            for (let py = 0; py < N; py += 1) {
                for (let px = 0; px < N; px += 1) {
                    const i = py * N + px;
                    if (dist[i] < -9) continue;
                    const [fx, fy] = scene.flow((px + 0.5) * unit, (py + 0.5) * unit);
                    const length = Math.hypot(fx, fy) || 1;
                    flowX[i] = fx / length;
                    flowY[i] = fy / length;
                }
            }
            const steps = Math.max(2, Math.round((scene.strand || 3) / unit));
            let sum = 0;
            let sum2 = 0;
            let samples = 0;
            for (let py = 0; py < N; py += 1) {
                for (let px = 0; px < N; px += 1) {
                    const i = py * N + px;
                    if (dist[i] < -9 || !mats[mat[i]].fur) continue;
                    let total = noise[i];
                    let weight = 1;
                    [1, -1].forEach((direction) => {
                        let x = px + 0.5;
                        let y = py + 0.5;
                        for (let t = 0; t < steps; t += 1) {
                            const j = Math.floor(y) * N + Math.floor(x);
                            const dx = flowX[j];
                            const dy = flowY[j];
                            if (!dx && !dy) break;
                            x += dx * direction;
                            y += dy * direction;
                            if (x < 0 || y < 0 || x >= N || y >= N) break;
                            const fall = 1 - t / steps;
                            total += noise[Math.floor(y) * N + Math.floor(x)] * fall;
                            weight += fall;
                        }
                    });
                    const value = total / weight;
                    lic[i] = value;
                    sum += value;
                    sum2 += value * value;
                    samples += 1;
                }
            }
            const mean = sum / Math.max(1, samples);
            const deviation = Math.sqrt(Math.max(1e-6, sum2 / Math.max(1, samples) - mean * mean));
            for (let i = 0; i < count; i += 1) {
                if (dist[i] < -9 || !mats[mat[i]].fur) continue;
                lic[i] = Math.min(1, Math.max(0, 0.5 + ((lic[i] - mean) / deviation) * 0.17));
            }
        }

        const blurred = boxBlur(height, N, Math.round((scene.aoRadius || 5) / unit));
        const image = new ImageData(N, N);
        const data = image.data;
        const L = normalize3([-0.48, -0.66, 0.58]);
        const F = normalize3([0.6, 0.45, 0.66]);
        const H = normalize3([L[0], L[1], L[2] + 1]);
        const key = scene.key || [1.08, 1.0, 0.92];
        const fill = scene.fill || [0.35, 0.45, 0.75];
        const rimLeft = scene.rim ? scene.rim[0] : [1.0, 0.35, 0.85];
        const rimRight = scene.rim ? scene.rim[1] : [0.3, 1.0, 0.92];
        const rimStrength = scene.rimStrength ?? 0.9;
        const ambient = scene.ambient ?? 0.22;
        for (let py = 0; py < N; py += 1) {
            for (let px = 0; px < N; px += 1) {
                const i = py * N + px;
                const m = mats[mat[i]];
                const furOffset = m.fur ? (m.furEdge || 0) * (lic[i] - 0.5) * 2.2 : 0;
                const alpha = Math.min(1, Math.max(0, 0.5 + (dist[i] + furOffset) / (unit * 1.2)));
                if (alpha <= 0) continue;
                const left = height[Math.max(0, px - 1) + py * N];
                const right = height[Math.min(N - 1, px + 1) + py * N];
                const up = height[px + Math.max(0, py - 1) * N];
                const down = height[px + Math.min(N - 1, py + 1) * N];
                let nx = -(right - left) / (2 * unit);
                let ny = -(down - up) / (2 * unit);
                const shapeZ = 1 / Math.hypot(nx, ny, 1);
                const shapeX = nx * shapeZ;
                if (m.fur) {
                    const bump = m.bump ?? 1.6;
                    nx -= bump * (lic[Math.min(N - 1, px + 1) + py * N] - lic[Math.max(0, px - 1) + py * N]) * 2;
                    ny -= bump * (lic[px + Math.min(N - 1, py + 1) * N] - lic[px + Math.max(0, py - 1) * N]) * 2;
                }
                if (m.grain) {
                    const g = Math.sin(px * unit * m.grain + Math.sin(py * unit * 0.15) * 3) * 0.08;
                    nx += g;
                }
                const len = Math.hypot(nx, ny, 1);
                nx /= len;
                ny /= len;
                const nz = 1 / len;
                const cavity = Math.max(0, blurred[i] - height[i]);
                const ao = 1 / (1 + cavity * (scene.aoStrength ?? 0.12));
                let r = albedo[i * 3];
                let g = albedo[i * 3 + 1];
                let b = albedo[i * 3 + 2];
                if (m.fur) {
                    const strand = (1 - m.fur) + m.fur * (0.4 + 1.2 * lic[i]);
                    r *= strand;
                    g *= strand;
                    b *= strand;
                    if (m.frost) {
                        const tip = Math.max(0, lic[i] - 0.62) * m.frost * 2.6;
                        r += (m.frostColor[0] - r) * tip;
                        g += (m.frostColor[1] - g) * tip;
                        b += (m.frostColor[2] - b) * tip;
                    }
                }
                const ndl = nx * L[0] + ny * L[1] + nz * L[2];
                const wrap = m.wrap ?? 0.2;
                const diffuse = Math.max(0, (ndl + wrap) / (1 + wrap));
                const ndf = Math.max(0, nx * F[0] + ny * F[1] + nz * F[2]);
                const ndh = Math.max(0, nx * H[0] + ny * H[1] + nz * H[2]);
                const rimMask = Math.min(1, Math.max(0, 1 - dist[i] / (scene.rimWidth || 4)));
                const edge = Math.pow(1 - shapeZ, 2.2) * rimStrength * rimMask * (0.45 + 0.55 * ao);
                const side = Math.min(1, Math.max(0, 0.5 + shapeX * 1.4));
                const rim = [rimLeft[0] + (rimRight[0] - rimLeft[0]) * side, rimLeft[1] + (rimRight[1] - rimLeft[1]) * side, rimLeft[2] + (rimRight[2] - rimLeft[2]) * side];
                const spec = Math.pow(ndh, m.gloss || 10) * (m.spec || 0);
                let out;
                if (m.metal) {
                    // Reflection of a studio environment: bright top, dark horizon, warm floor.
                    const ry = 2 * nz * ny;
                    const rxv = 2 * nz * nx;
                    let env;
                    if (ry < -0.25) env = 1.5 + (-0.25 - ry) * 0.5;
                    else if (ry < 0.1) env = 0.16 + ((0.1 - ry) / 0.35) * 1.34;
                    else env = 0.16 + Math.min(1, (ry - 0.1) / 0.5) * 0.5;
                    env += Math.max(0, -rxv) * 0.35;
                    const shade = env * (0.45 + 0.55 * ao);
                    out = [r * shade + edge * rim[0] * 0.6 + spec, g * shade + edge * rim[1] * 0.6 + spec * 0.92, b * shade + edge * rim[2] * 0.6 + spec * 0.7];
                } else {
                    const light = diffuse * (0.3 + 0.7 * ao);
                    out = [
                        r * (key[0] * light + ambient * ao + fill[0] * ndf * 0.45) + edge * rim[0] + spec,
                        g * (key[1] * light + ambient * ao + fill[1] * ndf * 0.45) + edge * rim[1] + spec,
                        b * (key[2] * light + ambient * ao + fill[2] * ndf * 0.45) + edge * rim[2] + spec,
                    ];
                }
                data[i * 4] = Math.min(255, Math.max(0, out[0] * 255));
                data[i * 4 + 1] = Math.min(255, Math.max(0, out[1] * 255));
                data[i * 4 + 2] = Math.min(255, Math.max(0, out[2] * 255));
                data[i * 4 + 3] = alpha * 255;
            }
        }
        const element = canvas(N, N);
        element.getContext("2d", CONTEXT_OPTIONS).putImageData(image, 0, 0);
        return element;
    }

    function normalize3(v) {
        const length = Math.hypot(v[0], v[1], v[2]);
        return [v[0] / length, v[1] / length, v[2] / length];
    }

    // Draw a sculpted portrait in the unit square, with a soft contact shadow.
    function placeSculpt(p, scene) {
        const size = Math.round(p.S * 100);
        const key = scene.name + ":" + size;
        if (!SCULPT_CACHE[key]) SCULPT_CACHE[key] = sculpt(size, scene);
        const { ctx } = p;
        ctx.save();
        if (scene.clip !== false) ctx.clip(ENAMEL());
        p.shadow("rgba(0,0,0,0.6)", 3.5, 0, 2);
        ctx.drawImage(SCULPT_CACHE[key], 0, 0, 100, 100);
        ctx.restore();
    }
    const SCULPT_CACHE = {};

    // A cut gem set as an eye, glowing from inside.
    function gemEye(p, cx, cy, rx, ry, rot, flip, colors, glow) {
        const { ctx } = p;
        p.glow(cx, cy, rx * 2.6, glow);
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(flip ? -1 : 1, 1);
        ctx.rotate(rot);
        const shape = smoothPath([[-rx, ry * 0.15], [-rx, ry * 0.15], [-rx * 0.3, -ry * 1.1], [rx * 0.6, -ry * 0.95], [rx, 0], [rx, 0], [rx * 0.4, ry * 1.0], [-rx * 0.45, ry * 0.85]]);
        ctx.save();
        ctx.filter = `blur(${0.6 * p.S}px)`;
        ctx.scale(1.25, 1.45);
        p.fill(shape, "rgba(10,4,0,0.85)");
        ctx.restore();
        p.gem(shape, 0, 0, rx, colors);
        p.fill(ellipsePath(0, ry * 0.1, ry * 0.32, ry * 0.75), "rgba(20,4,0,0.55)");
        ctx.restore();
        p.sparkle(cx - rx * 0.35, cy - ry * 0.4, ry * 1.1);
    }

    // A living eye: dark rim, glowing iris, pupil, lid shadow and catchlights.
    function livingEye(p, cx, cy, rx, ry, rot, flip, iris, o) {
        const opts = o || {};
        const { ctx } = p;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(flip ? -1 : 1, 1);
        ctx.rotate(rot);
        const shape = smoothPath([[-rx, ry * 0.1], [-rx, ry * 0.1], [-rx * 0.35, -ry * 1.15], [rx * 0.55, -ry * 1.05], [rx, -ry * 0.05], [rx, -ry * 0.05], [rx * 0.45, ry * 1.05], [-rx * 0.45, ry * 0.9]]);
        ctx.save();
        ctx.filter = `blur(${0.9 * p.S}px)`;
        ctx.scale(1.32, 1.5);
        p.fill(shape, opts.rim || "rgba(8,4,2,0.92)");
        ctx.restore();
        p.glow(0, 0, rx * 2, opts.glow || "rgba(255,170,40,0.5)");
        p.fill(shape, p.radial(rx * 0.05, ry * 0.1, rx * 1.05, iris));
        ctx.save();
        ctx.clip(shape);
        const pr = opts.pupil ?? ry * 0.55;
        p.fill(ellipsePath(rx * 0.05, ry * 0.12, pr * (opts.slit ? 0.45 : 1), pr), "#060200");
        ctx.fillStyle = p.linear(0, -ry * 1.2, 0, ry * 0.5, ["rgba(0,0,0,0.85)", "rgba(0,0,0,0.25)", "rgba(0,0,0,0)"]);
        ctx.fillRect(-rx * 1.2, -ry * 1.3, rx * 2.4, ry * 2.6);
        ctx.restore();
        p.stroke(shape, "rgba(6,3,1,0.95)", Math.max(0.35, ry * 0.18));
        p.fill(ellipsePath(-rx * 0.28, -ry * 0.28, rx * 0.2, ry * 0.2, -0.5), "rgba(255,255,255,0.95)");
        p.fill(circlePath(rx * 0.36, ry * 0.3, ry * 0.09), "rgba(255,255,255,0.6)");
        ctx.restore();
    }

    function softStroke(p, points, color, width, blur) {
        const { ctx } = p;
        ctx.save();
        ctx.filter = `blur(${(blur ?? 0.5) * p.S}px)`;
        p.stroke(smoothLine(points), color, width);
        ctx.restore();
    }

    function smoothLine(points) {
        const path = new Path2D();
        path.moveTo(points[0][0], points[0][1]);
        for (let i = 1; i < points.length - 1; i += 1) {
            const mid = [(points[i][0] + points[i + 1][0]) / 2, (points[i][1] + points[i + 1][1]) / 2];
            path.quadraticCurveTo(points[i][0], points[i][1], mid[0], mid[1]);
        }
        const last = points[points.length - 1];
        path.lineTo(last[0], last[1]);
        return path;
    }

    // An ivory fang from `base` (two points) to `tip`.
    function fang(p, a, b, tip, bend) {
        const mid = [(a[0] + b[0]) / 2 + (bend || 0), (a[1] + b[1]) / 2];
        const path = new Path2D();
        path.moveTo(a[0], a[1]);
        path.quadraticCurveTo(a[0] + (tip[0] - a[0]) * 0.55 + (bend || 0), a[1] + (tip[1] - a[1]) * 0.55, tip[0], tip[1]);
        path.quadraticCurveTo(b[0] + (tip[0] - b[0]) * 0.55 + (bend || 0), b[1] + (tip[1] - b[1]) * 0.55, b[0], b[1]);
        path.closePath();
        bounded(path, Math.min(a[0], b[0], tip[0]), Math.min(a[1], b[1], tip[1]), Math.max(a[0], b[0], tip[0]), Math.max(a[1], b[1], tip[1]));
        const { ctx } = p;
        ctx.save();
        p.shadow("rgba(0,0,0,0.7)", 1, 0, 0.5);
        p.fill(path, p.linear(mid[0] - 2, 0, mid[0] + 2, 0, ["#a89470", "#fffaf0", "#e8dcc0", "#8a7450"]));
        ctx.restore();
        p.innerShadow(path, "rgba(60,40,10,0.6)", 0.8, -0.3, -0.5);
        p.stroke(linePath([[mid[0] - 0.5, Math.min(a[1], b[1]) + 0.6], [tip[0] - 0.3, tip[1] + (tip[1] > a[1] ? -1.6 : 1.6)]]), "rgba(255,255,255,0.8)", 0.35);
    }

    // ------------------------------------------------------------ koi

    /*
     * A koi seen from above, sculpted as a chain of soft ellipsoids along a
     * curved spine: blunt head, full shoulders and a slim tail stem, with a
     * lattice of small scale bumps, flat pectoral and pelvic fins and a
     * two-lobed tail. `spine(t)` maps 0 (snout) to 1 (tail stem) into the
     * unit square; `scale` shrinks the body for small fish.
     */
    const KOI_WIDTH = [[0, 0.62], [0.06, 0.86], [0.2, 1], [0.42, 0.9], [0.66, 0.58], [0.86, 0.32], [1, 0.24]];

    function koiWidth(t) {
        for (let i = 1; i < KOI_WIDTH.length; i += 1) {
            const [t1, w1] = KOI_WIDTH[i];
            const [t0, w0] = KOI_WIDTH[i - 1];
            if (t <= t1) {
                const u = (t - t0) / (t1 - t0);
                return w0 + (w1 - w0) * u * u * (3 - 2 * u);
            }
        }
        return KOI_WIDTH[KOI_WIDTH.length - 1][1];
    }

    function spineFrame(spine, t) {
        const [x, y] = spine(t);
        const e = 0.01;
        const [ax, ay] = spine(Math.max(0, t - e));
        const [bx, by] = spine(Math.min(1, t + e));
        const angle = Math.atan2(by - ay, bx - ax);
        return { x, y, angle, nx: -Math.sin(angle), ny: Math.cos(angle) };
    }

    function koiParts(spine, o) {
        const width = o.width || 12.5;
        const parts = [];
        const bumps = [];
        // Fins first: lower than the body, so the body covers their roots.
        const fin = (t, side, length, breadth, sweep, mat) => {
            const f = spineFrame(spine, t);
            const w = koiWidth(t) * width;
            const angle = f.angle + Math.PI - side * sweep;
            const dx = Math.cos(angle);
            const dy = Math.sin(angle);
            const baseX = f.x + f.nx * side * w * 0.55;
            const baseY = f.y + f.ny * side * w * 0.55;
            parts.push({ x: baseX + dx * length * 0.5, y: baseY + dy * length * 0.5, rx: length * 0.5, ry: breadth, rz: 1.6, z: -4, rot: angle, taper: 0.35, k: 1.5, mat });
        };
        [-1, 1].forEach((side) => {
            fin(0.2, side, width * 1.25, width * 0.42, 1.05, 1);
            fin(0.58, side, width * 0.72, width * 0.26, 0.95, 1);
        });
        // Tail: two lobes fanning out from the stem.
        const tail = spineFrame(spine, 1);
        [-1, 1].forEach((side) => {
            const angle = tail.angle + side * 0.42;
            const length = width * 1.45;
            parts.push({
                x: tail.x + Math.cos(angle) * length * 0.48, y: tail.y + Math.sin(angle) * length * 0.48,
                rx: length * 0.52, ry: width * 0.34, rz: 1.8, z: -3, rot: angle, taper: 0.7, k: 2, mat: 1,
            });
        });
        // Body.
        const segments = 22;
        for (let i = 0; i <= segments; i += 1) {
            const t = i / segments;
            const f = spineFrame(spine, t);
            const w = koiWidth(t) * width;
            parts.push({ x: f.x, y: f.y, rx: Math.max(w * 0.7, 3.2), ry: w, rz: w * 0.78, rot: f.angle, k: 5, mat: 0 });
        }
        // Dorsal ridge and the scales.
        for (let i = 0; i < 12; i += 1) {
            const t = 0.28 + i * 0.035;
            const f = spineFrame(spine, t);
            bumps.push({ op: "bump", x: f.x, y: f.y, rx: 2.6, ry: 0.9, rz: 1.1, rot: f.angle });
        }
        if (o.scales !== false) {
            for (let i = 0; i < 13; i += 1) {
                const t = 0.16 + i * 0.054;
                const f = spineFrame(spine, t);
                const w = koiWidth(t) * width;
                const lanes = i % 2 ? [-0.52, 0, 0.52] : [-0.7, -0.26, 0.26, 0.7];
                lanes.forEach((lane) => {
                    bumps.push({ op: "bump", x: f.x + f.nx * lane * w, y: f.y + f.ny * lane * w, rx: w * 0.2, ry: w * 0.24, rz: 0.55, rot: f.angle });
                });
            }
        }
        // Gill line behind the head.
        const gill = spineFrame(spine, 0.13);
        bumps.push({ op: "bump", x: gill.x, y: gill.y, rx: 0.9, ry: koiWidth(0.13) * width * 0.8, rz: -1.1, rot: gill.angle });
        return parts.concat(bumps);
    }

    // Eyes and barbels, painted over the sculpted head.
    function koiFace(p, spine, o) {
        const width = o.width || 12.5;
        const head = spineFrame(spine, 0.055);
        const w = koiWidth(0.055) * width;
        [-1, 1].forEach((side) => {
            const x = head.x + head.nx * side * w * 0.66;
            const y = head.y + head.ny * side * w * 0.66;
            p.fill(circlePath(x, y, w * 0.17), "rgba(10,6,2,0.9)");
            p.fill(circlePath(x, y, w * 0.12), p.radial(x, y, w * 0.12, o.eye || ["#fff6c0", "#e0a020", "#3a1a00"]));
            p.fill(circlePath(x - w * 0.04, y - w * 0.05, w * 0.045), "rgba(255,255,255,0.95)");
            const tip = spineFrame(spine, 0);
            const bx = tip.x + Math.cos(tip.angle + Math.PI) * w * 0.25 + tip.nx * side * w * 0.3;
            const by = tip.y + Math.sin(tip.angle + Math.PI) * w * 0.25 + tip.ny * side * w * 0.3;
            const ex = bx + Math.cos(tip.angle + Math.PI - side * 0.9) * w * 0.55;
            const ey = by + Math.sin(tip.angle + Math.PI - side * 0.9) * w * 0.55;
            softStroke(p, [[bx, by], [(bx + ex) / 2 + side * 0.6, (by + ey) / 2], [ex, ey]], o.barbel || "rgba(255,230,190,0.7)", 0.5, 0.15);
        });
    }

    // Fin rays drawn over the sculpted fins.
    function koiFinRays(p, spine, o) {
        const width = o.width || 12.5;
        const { ctx } = p;
        ctx.save();
        ctx.globalCompositeOperation = o.raysBlend || "soft-light";
        const tail = spineFrame(spine, 1);
        for (let k = -6; k <= 6; k += 1) {
            const angle = tail.angle + k * 0.11;
            const length = width * (1.5 + Math.cos(k * 0.5) * 0.25);
            p.stroke(linePath([[tail.x, tail.y], [tail.x + Math.cos(angle) * length, tail.y + Math.sin(angle) * length]]), o.rays || "rgba(255,255,255,0.7)", 0.35);
        }
        ctx.restore();
    }

    function koiScene(name, spine, o) {
        return {
            name,
            clip: false,
            rimStrength: o.rimStrength ?? 0.75,
            rim: o.rim,
            ambient: o.ambient ?? 0.2,
            aoRadius: 3,
            aoStrength: 0.14,
            materials: o.materials,
            parts: koiParts(spine, o).concat(o.extraParts || []),
            paint: o.paint || [],
            flow() { return [0, 1]; },
        };
    }

    // A C-shaped curve: head at the top right, tail at the bottom.
    function bezierSpine(p0, p1, p2) {
        return (t) => {
            const u = 1 - t;
            return [u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1]];
        };
    }

    const SYMBOL_SPINE = bezierSpine([63, 15], [26, 44], [47, 78]);

    // Patches of red on the white kohaku, placed along the spine.
    function kohakuPaint(spine, width) {
        const spots = [[0.06, 0, 0.7, 0.75], [0.3, -0.25, 0.95, 0.8], [0.52, 0.3, 0.8, 0.7], [0.72, -0.1, 0.6, 0.55]];
        return spots.map(([t, lane, length, breadth]) => {
            const f = spineFrame(spine, t);
            const w = koiWidth(t) * width;
            return {
                x: f.x + f.nx * lane * w, y: f.y + f.ny * lane * w, rx: w * length * 1.4, ry: w * breadth,
                rot: f.angle, color: [0.86, 0.09, 0.08], soft: 0.35, on: [0],
            };
        });
    }

    const KOI_GOLD_SCENE = koiScene("koi-gold", SYMBOL_SPINE, {
        width: 12.5,
        rimStrength: 0.65,
        materials: [
            { color: [1.0, 0.72, 0.26], metal: true, gloss: 60, spec: 0.9 },
            { color: [1.0, 0.56, 0.16], metal: true, gloss: 30, spec: 0.5 },
        ],
        paint: [],
    });

    const KOHAKU_SCENE = koiScene("koi-kohaku", SYMBOL_SPINE, {
        width: 12.5,
        rim: [[0.4, 0.8, 1.0], [1.0, 0.55, 0.65]],
        materials: [
            { color: [0.97, 0.95, 0.92], gloss: 46, spec: 0.75, wrap: 0.45 },
            { color: [0.88, 0.9, 0.98], gloss: 20, spec: 0.3, wrap: 0.6 },
        ],
        paint: kohakuPaint(SYMBOL_SPINE, 12.5),
    });

    function drawKoiGold(p) {
        p.glow(48, 48, 46, "rgba(255,190,70,0.42)");
        placeSculpt(p, KOI_GOLD_SCENE);
        koiFinRays(p, SYMBOL_SPINE, { width: 12.5, rays: "rgba(255,240,190,0.9)" });
        koiFace(p, SYMBOL_SPINE, { width: 12.5, eye: ["#ffffff", "#40e0b0", "#04402c"] });
        p.sparkle(70, 30, 3.6);
        p.sparkle(34, 70, 2.4);
        p.sparkle(80, 72, 2);
    }

    function drawKohaku(p) {
        p.glow(48, 48, 44, "rgba(255,120,120,0.32)");
        placeSculpt(p, KOHAKU_SCENE);
        koiFinRays(p, SYMBOL_SPINE, { width: 12.5, rays: "rgba(120,140,190,0.8)", raysBlend: "multiply" });
        koiFace(p, SYMBOL_SPINE, { width: 12.5, eye: ["#ffffff", "#3a3a52", "#08080e"], barbel: "rgba(255,255,255,0.75)" });
        p.sparkle(72, 24, 2.8);
    }

    // Jade turtle seen from above, with gold lines engraved on the shell.
    const TURTLE_SCENE = {
        name: "turtle",
        clip: false,
        rimStrength: 0.7,
        rim: [[0.6, 1.0, 0.85], [1.0, 0.85, 0.5]],
        aoRadius: 4,
        aoStrength: 0.16,
        materials: [
            { color: [0.2, 0.74, 0.5], gloss: 50, spec: 0.85, wrap: 0.5 },
            { color: [1.0, 0.74, 0.3], metal: true, gloss: 55, spec: 0.8 },
            { color: [0.14, 0.52, 0.36], gloss: 30, spec: 0.45, wrap: 0.5 },
        ],
        parts: [
            { x: 29, y: 36, rx: 13, ry: 5.2, rz: 4, z: -3, rot: Math.PI + 0.62, taper: -0.55, k: 2, mat: 2, sym: true },
            { x: 33, y: 76, rx: 9, ry: 4.2, rz: 3.5, z: -3, rot: Math.PI - 0.72, taper: -0.6, k: 2, mat: 2, sym: true },
            { x: 50, y: 88, rx: 4, ry: 2.2, rz: 2, z: -3, rot: Math.PI / 2, taper: -0.7, k: 2, mat: 2 },
            { x: 50, y: 18, rx: 6.6, ry: 7.6, rz: 6, z: -1, k: 3, mat: 2 },
            { x: 50, y: 55, rx: 27, ry: 31, rz: 5, z: -1, n: 2.4, k: 2, mat: 1 },
            { x: 50, y: 55, rx: 24, ry: 28, rz: 13, z: 2, n: 2.1, k: 3, mat: 0 },
            { op: "bump", x: 50, y: 55, rx: 8.5, ry: 9.5, rz: 1.6 },
            ...[0, 1, 2, 3, 4, 5].map((i) => {
                const a = (TAU * i) / 6 + Math.PI / 6;
                return { op: "bump", x: 50 + Math.cos(a) * 15, y: 55 + Math.sin(a) * 17, rx: 6.5, ry: 6.5, rz: 1.2 };
            }),
        ],
        flow() { return [0, 1]; },
    };

    function drawTurtle(p) {
        const { ctx } = p;
        p.glow(50, 52, 44, "rgba(80,255,180,0.34)");
        placeSculpt(p, TURTLE_SCENE);
        // Gold engraving: a hexagon in the middle with spokes to the rim.
        const shell = ellipsePath(50, 55, 23, 27);
        ctx.save();
        ctx.clip(shell);
        const hex = [];
        for (let i = 0; i < 6; i += 1) {
            const a = (TAU * i) / 6;
            hex.push([50 + Math.cos(a) * 9.5, 55 + Math.sin(a) * 10.5]);
        }
        const line = (points, closed) => {
            const path = linePath(closed ? [...points, points[0]] : points);
            p.stroke(path, "rgba(40,20,2,0.55)", 1.5);
            p.stroke(path, p.gold(30, 82), 0.8);
        };
        line(hex, true);
        hex.forEach(([x, y]) => line([[x, y], [50 + (x - 50) * 2.8, 55 + (y - 55) * 2.8]]));
        ctx.restore();
        [false, true].forEach((flip) => {
            const x = flip ? 54.2 : 45.8;
            p.gem(circlePath(x, 15.5, 1.5), x, 15.5, 1.5, RUBY_GEM);
        });
        p.gem(circlePath(50, 55, 3.4), 50, 55, 3.4, AMBER_GEM);
        p.sparkle(38, 40, 3);
        p.sparkle(66, 70, 2.2);
    }

    // Lotus: three rings of petals around a golden seed pod, tilted towards
    // the viewer, floating on a lily pad.
    function lotusScene() {
        const parts = [];
        const paint = [];
        const tilt = 0.66;
        const ring = (count, radius, length, breadth, z, offset) => {
            for (let i = 0; i < count; i += 1) {
                const a = (TAU * i) / count + offset;
                const front = Math.sin(a);
                const dx = Math.cos(a);
                const dy = Math.sin(a) * tilt;
                const rot = Math.atan2(dy, dx);
                const reach = Math.hypot(dx, dy);
                const cx = 50 + dx * radius;
                const cy = 52 + dy * radius;
                parts.push({ x: cx, y: cy, rx: length * (0.6 + 0.4 * reach), ry: breadth, rz: 6, z: z + front * 2.5, rot, taper: -0.55, n: 2, k: 2.5, mat: 0 });
                paint.push({ x: 50 + dx * (radius + length * 0.55), y: 52 + dy * (radius + length * 0.55), rx: length * 0.65, ry: breadth * 1.1, rot, color: [0.95, 0.3, 0.62], soft: 0.9, on: [0] });
            }
        };
        ring(8, 20, 15, 7.2, 0, Math.PI / 8);
        ring(8, 12, 11, 5.6, 5, 0);
        ring(6, 6, 8, 4.2, 10, Math.PI / 6);
        parts.push({ x: 50, y: 50, rx: 7, ry: 5, rz: 4, z: 14, n: 2.6, k: 2, mat: 1 });
        [[-3.2, -1.5], [0, -2], [3.2, -1.5], [-2, 1.4], [2, 1.4], [0, 0]].forEach(([dx, dy]) => {
            parts.push({ op: "bump", x: 50 + dx, y: 50 + dy, rx: 1.1, ry: 0.9, rz: -1.2 });
        });
        return {
            name: "lotus",
            clip: false,
            rimStrength: 0.85,
            rim: [[1.0, 0.6, 0.85], [0.6, 1.0, 0.85]],
            aoRadius: 3,
            aoStrength: 0.18,
            ambient: 0.26,
            materials: [
                { color: [1.0, 0.93, 0.96], gloss: 24, spec: 0.35, wrap: 0.6 },
                { color: [1.0, 0.78, 0.25], metal: true, gloss: 40, spec: 0.7 },
            ],
            parts,
            paint,
            flow() { return [0, 1]; },
        };
    }
    const LOTUS_SCENE = lotusScene();

    function drawLotus(p) {
        const { ctx } = p;
        p.glow(50, 52, 46, "rgba(255,140,220,0.38)");
        // Lily pad with a notch, veins and a wet sheen.
        const pad = new Path2D();
        pad.moveTo(50, 64);
        pad.arc(50, 64, 36, -Math.PI / 2 + 0.18, -Math.PI / 2 - 0.18 + TAU);
        pad.closePath();
        ctx.save();
        ctx.translate(0, 64);
        ctx.scale(1, 0.42);
        ctx.translate(0, -64);
        p.relief(pad, p.radial(50, 64, 36, ["#6aff9a", "#18a05a", "#064a2a"], 40, 52), { depth: 1.5, dropBlur: 4 });
        for (let i = 0; i < 14; i += 1) {
            const a = (TAU * i) / 14 - Math.PI / 2 + 0.3;
            p.stroke(linePath([[50, 64], [50 + Math.cos(a) * 33, 64 + Math.sin(a) * 33]]), "rgba(200,255,200,0.3)", 0.6);
        }
        ctx.restore();
        placeSculpt(p, LOTUS_SCENE);
        [[30, 70, 1.8], [72, 74, 1.4], [61, 78, 1.1]].forEach(([x, y, r]) => {
            p.fill(circlePath(x, y, r), "rgba(220,255,255,0.75)");
            p.fill(circlePath(x - r * 0.3, y - r * 0.3, r * 0.35), "rgba(255,255,255,0.95)");
        });
        p.sparkle(50, 46, 3.4);
        p.sparkle(76, 32, 2.4);
    }

    // Red silk lantern with gold caps, a gold medallion and a tassel; lit
    // from inside.
    const LANTERN_SCENE = {
        name: "lantern",
        clip: false,
        rimStrength: 0.7,
        rim: [[1.0, 0.7, 0.4], [1.0, 0.45, 0.6]],
        aoRadius: 3,
        aoStrength: 0.2,
        ambient: 0.3,
        materials: [
            { color: [0.92, 0.14, 0.1], gloss: 18, spec: 0.3, wrap: 0.55 },
            { color: [1.0, 0.74, 0.3], metal: true, gloss: 55, spec: 0.85 },
        ],
        parts: [
            { x: 50, y: 50, rx: 30, ry: 25, rz: 16, n: 2.3, k: 3, mat: 0 },
            { x: 50, y: 25.5, rx: 16, ry: 4.2, rz: 5, z: 8, n: 3, k: 2, mat: 1 },
            { x: 50, y: 74.5, rx: 16, ry: 4.2, rz: 5, z: 8, n: 3, k: 2, mat: 1 },
            { x: 50, y: 18.5, rx: 4.2, ry: 4, rz: 3, z: 8, k: 2, mat: 1 },
            { x: 50, y: 80, rx: 5, ry: 2.6, rz: 3, z: 8, k: 2, mat: 1 },
            ...[-3, -2, -1, 1, 2, 3].map((k) => ({ op: "bump", x: 50 + k * 8.6, y: 50, rx: 1.2 + Math.abs(k) * 0.1, ry: 23.5 - Math.abs(k) * 1.8, rz: -1.6 })),
            { op: "bump", x: 50, y: 50, rx: 1.3, ry: 24.5, rz: -1.6 },
        ],
        flow() { return [0, 1]; },
    };

    function drawLantern(p) {
        const { ctx } = p;
        p.glow(50, 50, 48, "rgba(255,120,40,0.5)");
        // Cord above.
        p.stroke(linePath([[50, 4], [50, 16]]), "#5a2a08", 1.4);
        p.stroke(linePath([[50, 4], [50, 16]]), "rgba(255,220,150,0.6)", 0.5);
        // Tassel below.
        for (let k = -4; k <= 4; k += 1) {
            const x = 50 + k * 0.9;
            p.stroke(smoothLine([[50, 82], [x, 88], [x + k * 0.25, 96]]), k % 2 ? "#b0101a" : "#e83a2a", 1);
        }
        p.relief(roundRectPath(46.5, 82, 7, 4, 1.5), p.gold(82, 86), { depth: 0.6, dropBlur: 1 });
        placeSculpt(p, LANTERN_SCENE);
        // The flame inside shines through the silk.
        ctx.save();
        ctx.clip(ellipsePath(50, 50, 29, 24));
        ctx.globalCompositeOperation = "lighter";
        ctx.fillStyle = p.radial(50, 54, 28, ["rgba(255,210,120,0.7)", "rgba(255,120,40,0.25)", "rgba(255,60,20,0)"]);
        ctx.fillRect(10, 20, 80, 60);
        ctx.restore();
        // Gold medallion with a jade centre.
        p.relief(circlePath(50, 50, 9.5), p.gold(40, 60), { depth: 1.2, dropBlur: 3 });
        p.stroke(circlePath(50, 50, 7.2), "rgba(80,36,2,0.7)", 0.7);
        for (let i = 0; i < 8; i += 1) {
            const a = (TAU * i) / 8;
            p.fill(circlePath(50 + Math.cos(a) * 8.3, 50 + Math.sin(a) * 8.3, 0.7), "rgba(255,248,214,0.9)");
        }
        p.gem(circlePath(50, 50, 5.4), 50, 50, 5.4, JADE_GEM);
        p.sparkle(34, 36, 3);
        p.sparkle(68, 62, 2);
    }

    // WILD: two jade koi chasing each other around a gold ring.
    function circleSpine(cx, cy, r, from, to) {
        return (t) => {
            const a = from + (to - from) * t;
            return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
        };
    }
    const WILD_SPINES = [circleSpine(50, 40, 17, -0.5, -0.5 - 2.6), circleSpine(50, 40, 17, Math.PI - 0.5, Math.PI - 0.5 - 2.6)];
    const WILD_SCENE = {
        name: "wild-koi",
        clip: false,
        rimStrength: 0.8,
        rim: [[0.6, 1.0, 0.85], [1.0, 0.9, 0.5]],
        aoRadius: 3,
        aoStrength: 0.14,
        ambient: 0.22,
        materials: [
            { color: [0.26, 0.86, 0.6], gloss: 55, spec: 0.9, wrap: 0.5 },
            { color: [0.6, 0.98, 0.8], gloss: 30, spec: 0.5, wrap: 0.6 },
            { color: [1.0, 0.74, 0.3], metal: true, gloss: 55, spec: 0.8 },
        ],
        parts: [
            { x: 50, y: 40, ring: 29, rx: 2.6, ry: 2.6, rz: 3, z: -2, k: 2, mat: 2 },
            ...koiParts(WILD_SPINES[0], { width: 8.4, scales: false }),
            ...koiParts(WILD_SPINES[1], { width: 8.4, scales: false }),
        ],
        flow() { return [0, 1]; },
    };

    function ribbon(p, text, y, colors, size) {
        const shape = polyPath([[5, y], [95, y], [89.5, y + 11.5], [95, y + 23], [5, y + 23], [10.5, y + 11.5]]);
        p.relief(shape, p.linear(0, y, 0, y + 23, colors), { depth: 1.4, dropBlur: 4 });
        p.stroke(shape, p.gold(y, y + 23), 1.8);
        p.stroke(shape, "rgba(40,10,2,0.8)", 0.5);
        richText(p, text, 50, y + 12.2, size, UI_FONT, p.gold(y + 4, y + 20), "#3a1402", { edge: 0.2, rimWidth: 0.05, sheen: 0.45 });
    }

    function drawWild(p) {
        const { ctx } = p;
        ctx.save();
        ctx.clip(ENAMEL());
        ctx.translate(50, 40);
        for (let i = 0; i < 18; i += 1) {
            ctx.rotate(TAU / 18);
            p.fill(polyPath([[0, 0], [-5, -62], [5, -62]]), i % 2 ? "rgba(140,255,200,0.3)" : "rgba(255,226,120,0.2)");
        }
        ctx.restore();
        p.glow(50, 40, 34, "rgba(120,255,200,0.6)");
        // Yin-yang pearl in the middle of the ring.
        p.relief(circlePath(50, 40, 6.5), p.radial(48, 38, 7, ["#ffffff", "#e8fff4", "#9ad8c0"]), { depth: 1, dropBlur: 2 });
        placeSculpt(p, WILD_SCENE);
        WILD_SPINES.forEach((spine) => koiFace(p, spine, { width: 8.4, eye: ["#ffffff", "#ff4a3a", "#4a0400"], barbel: "rgba(220,255,240,0.7)" }));
        [0, 1, 2, 3].forEach((i) => {
            const a = (TAU * i) / 4 + Math.PI / 4;
            const x = 50 + Math.cos(a) * 29;
            const y = 40 + Math.sin(a) * 29;
            p.gem(circlePath(x, y, 2.2), x, y, 2.2, RUBY_GEM);
        });
        ribbon(p, "WILD", 66, ["#5affb4", "#0e8a5a", "#03341f"], 20);
        p.sparkle(20, 18, 4.5);
        p.sparkle(82, 26, 3.2);
    }

    // SCATTER: the Moon Gate. A round jade doorway under a lacquered roof,
    // with the full moon rising over the pond inside it.
    function drawScatter(p) {
        const { ctx } = p;
        const enamel = ENAMEL();
        ctx.save();
        ctx.clip(enamel);
        ctx.fillStyle = p.linear(0, 10, 0, 90, ["#0a0630", "#22146a", "#3a2a9a", "#120a3a"]);
        ctx.fillRect(0, 0, 100, 100);
        const random = seeded(77);
        for (let k = 0; k < 26; k += 1) {
            p.fill(circlePath(12 + random() * 76, 12 + random() * 50, 0.3 + random() * 0.6), `rgba(255,255,255,${0.4 + random() * 0.5})`);
        }
        ctx.restore();
        p.glow(50, 42, 40, "rgba(170,150,255,0.55)");
        // The moon and its reflection, seen through the gate.
        ctx.save();
        ctx.clip(circlePath(50, 42, 24));
        ctx.fillStyle = p.linear(0, 18, 0, 66, ["#1a1060", "#4a3aa8", "#7a6ad8"]);
        ctx.fillRect(20, 16, 60, 52);
        p.glow(50, 38, 22, "rgba(255,240,190,0.75)");
        p.fill(circlePath(50, 38, 12.5), p.radial(46, 34, 14, ["#fffdf0", "#ffeeb0", "#e8c060"]));
        [[45, 35, 2.2], [54, 41, 1.6], [48, 43, 1.1], [55, 33, 1.2]].forEach(([x, y, r]) => p.fill(circlePath(x, y, r), "rgba(200,150,60,0.28)"));
        ctx.fillStyle = p.linear(0, 52, 0, 66, ["#0c2a5a", "#041030"]);
        ctx.fillRect(20, 53, 60, 16);
        ctx.globalCompositeOperation = "lighter";
        for (let k = 0; k < 6; k += 1) {
            const w = 10 - k * 1.3;
            p.fill(ellipsePath(50, 55.5 + k * 1.9, w, 0.55), `rgba(255,230,160,${0.55 - k * 0.07})`);
        }
        ctx.globalCompositeOperation = "source-over";
        // An arched bridge crossing the pond.
        const bridge = new Path2D();
        bridge.moveTo(22, 56);
        bridge.quadraticCurveTo(50, 40, 78, 56);
        bridge.lineTo(78, 58.5);
        bridge.quadraticCurveTo(50, 43.5, 22, 58.5);
        bridge.closePath();
        p.fill(bridge, "#0a0418");
        for (let k = 0; k < 7; k += 1) {
            const x = 30 + k * 6.7;
            const t = (x - 22) / 56;
            const y = 56 - 32 * t * (1 - t) - 3.2;
            p.stroke(linePath([[x, y], [x, y + 3.4]]), "#0a0418", 0.9);
        }
        ctx.restore();
        // The jade ring of the gate.
        const ring = new Path2D();
        ring.arc(50, 42, 30.5, 0, TAU);
        ring.arc(50, 42, 24, 0, TAU, true);
        p.relief(ring, p.linear(0, 11, 0, 73, ["#e8fff2", "#5ae6a8", "#0a7a4c", "#9affd2", "#04402a"]), { depth: 2, dropBlur: 4 });
        p.stroke(circlePath(50, 42, 24), "rgba(255,248,214,0.9)", 0.8);
        p.stroke(circlePath(50, 42, 30.5), p.gold(11, 73), 1.4);
        for (let i = 0; i < 12; i += 1) {
            const a = (TAU * i) / 12;
            const x = 50 + Math.cos(a) * 27.3;
            const y = 42 + Math.sin(a) * 27.3;
            p.fill(circlePath(x, y, 0.75), "rgba(255,248,214,0.85)");
        }
        // Lacquered roof with upturned eaves.
        const roof = new Path2D();
        roof.moveTo(14, 15);
        roof.quadraticCurveTo(22, 15.5, 30, 11);
        roof.lineTo(50, 4.5);
        roof.lineTo(70, 11);
        roof.quadraticCurveTo(78, 15.5, 86, 15);
        roof.quadraticCurveTo(80, 19.5, 70, 18);
        roof.lineTo(30, 18);
        roof.quadraticCurveTo(20, 19.5, 14, 15);
        roof.closePath();
        p.relief(roof, p.linear(0, 4, 0, 20, ["#ff8a6a", "#c0141a", "#5a0208"]), { depth: 1.4, dropBlur: 3 });
        p.stroke(roof, p.gold(4, 20), 1.1);
        p.gem(circlePath(50, 6.5, 1.8), 50, 6.5, 1.8, AMBER_GEM);
        ribbon(p, "GIROS GRATIS", 69, ["#a898ff", "#4030b8", "#120a48"], 12.5);
        p.sparkle(24, 30, 3.4);
        p.sparkle(78, 52, 2.6);
    }

    const SYMBOL_ART = {
        KOI: (p) => { const outer = tile(p, THEMES.KOI); drawKoiGold(p); finishTile(p, outer); },
        KOHAKU: (p) => { const outer = tile(p, THEMES.KOHAKU); drawKohaku(p); finishTile(p, outer); },
        TURTLE: (p) => { const outer = tile(p, THEMES.TURTLE); drawTurtle(p); finishTile(p, outer); },
        LOTUS: (p) => { const outer = tile(p, THEMES.LOTUS); drawLotus(p); finishTile(p, outer); },
        LANTERN: (p) => { const outer = tile(p, THEMES.LANTERN); drawLantern(p); finishTile(p, outer); },
        WILD: (p) => { const outer = tile(p, THEMES.WILD); drawWild(p); finishTile(p, outer); },
        SCATTER: (p) => { const outer = tile(p, THEMES.SCATTER); drawScatter(p); finishTile(p, outer); },
        A: (p) => drawLetter(p, "A"),
        K: (p) => drawLetter(p, "K"),
        Q: (p) => drawLetter(p, "Q"),
        J: (p) => drawLetter(p, "J"),
    };

    function drawSymbol(id, size) {
        const { element, p } = surface(size, size);
        SYMBOL_ART[id](p);
        return element;
    }

    function rasterInnerShadow(ctx, mask, color, blur, dx, dy) {
        const w = mask.width;
        const h = mask.height;
        const outside = canvas(w, h);
        const octx = outside.getContext("2d", CONTEXT_OPTIONS);
        octx.fillStyle = "#000";
        octx.fillRect(0, 0, w, h);
        octx.globalCompositeOperation = "destination-out";
        octx.drawImage(mask, 0, 0);
        const shade = canvas(w, h);
        const sctx = shade.getContext("2d", CONTEXT_OPTIONS);
        // Draw the outside far off the canvas and keep only its shadow.
        sctx.shadowColor = color;
        sctx.shadowBlur = blur;
        sctx.shadowOffsetX = dx + w * 2;
        sctx.shadowOffsetY = dy;
        sctx.drawImage(outside, -w * 2, 0);
        sctx.globalCompositeOperation = "destination-in";
        sctx.drawImage(mask, 0, 0);
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(shade, 0, 0);
        ctx.restore();
    }

    function textMask(ctx, text, x, y, font) {
        const mask = canvas(ctx.canvas.width, ctx.canvas.height);
        const mctx = mask.getContext("2d", CONTEXT_OPTIONS);
        mctx.setTransform(ctx.getTransform());
        mctx.font = font;
        mctx.textAlign = "center";
        mctx.textBaseline = "middle";
        mctx.fillText(text, x, y);
        return mask;
    }

    // Card letters as cut gems set in gold: jade, ruby, sapphire and amber.
    const LETTERS = {
        A: { face: ["#e2fff0", "#4ae69a", "#0a8a54", "#023420"], glow: "rgba(60,230,150,0.42)", size: 82, y: 54 },
        K: { face: ["#ffe6e8", "#ff5468", "#c40a2c", "#62000f"], glow: "rgba(255,60,96,0.42)", size: 82, y: 54 },
        Q: { face: ["#e2f2ff", "#47a6ff", "#0e48b8", "#04174a"], glow: "rgba(60,150,255,0.42)", size: 76, y: 50 },
        J: { face: ["#fff6dc", "#ffc84a", "#c8780a", "#5a2a00"], glow: "rgba(255,190,60,0.42)", size: 84, y: 52 },
    };

    function drawLetter(p, letter) {
        const spec = LETTERS[letter];
        const { ctx, S } = p;
        const { y } = spec;
        // Fit the glyph (Cinzel's Q has a long tail) inside the cell and
        // centre it on its ink, not on its advance width.
        ctx.font = `900 ${spec.size}px ${DISPLAY_FONT}`;
        ctx.textAlign = "center";
        const metrics = ctx.measureText(letter);
        const ink = metrics.actualBoundingBoxLeft + metrics.actualBoundingBoxRight;
        const size = Math.min(spec.size, spec.size * 80 / ink);
        const x = 50 + ((metrics.actualBoundingBoxLeft - metrics.actualBoundingBoxRight) / 2) * (size / spec.size);
        const font = `900 ${size}px ${DISPLAY_FONT}`;
        const top = y - size * 0.4;
        const bottom = y + size * 0.4;
        p.glow(x, y, 44, spec.glow);
        const begin = () => {
            ctx.save();
            ctx.font = font;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.lineJoin = "round";
            ctx.miterLimit = 2;
        };
        // Outline and drop shadow.
        begin();
        p.shadow("rgba(0,0,0,0.8)", 4, 0, 2.4);
        ctx.lineWidth = size * 0.21;
        ctx.strokeStyle = "#1c0702";
        ctx.strokeText(letter, x, y);
        ctx.restore();
        // Gold rim, lit from above, with a bright inner edge.
        begin();
        ctx.lineWidth = size * 0.15;
        ctx.strokeStyle = p.linear(0, top - 6, 0, bottom + 6, [[0, "#fffbe0"], [0.22, "#ffd659"], [0.45, "#a8610f"], [0.58, "#ffe48f"], [0.8, "#8a4a08"], [1, "#f6c04a"]]);
        ctx.strokeText(letter, x, y);
        ctx.lineWidth = size * 0.075;
        ctx.strokeStyle = "rgba(255,246,200,0.55)";
        ctx.strokeText(letter, x, y - size * 0.012);
        ctx.lineWidth = size * 0.03;
        ctx.strokeStyle = "rgba(48,16,2,0.95)";
        ctx.strokeText(letter, x, y);
        // Coloured face.
        ctx.fillStyle = p.linear(0, top, 0, bottom, [[0, spec.face[0]], [0.34, spec.face[1]], [0.72, spec.face[2]], [1, spec.face[3]]]);
        ctx.fillText(letter, x, y);
        ctx.restore();
        const mask = textMask(ctx, letter, x, y, font);
        // Facets: a light bevel from the top left, a dark one from the bottom right.
        rasterInnerShadow(ctx, mask, "rgba(255,255,255,0.9)", 2.2 * S, 1.1 * S, 1.6 * S);
        rasterInnerShadow(ctx, mask, "rgba(0,0,0,0.7)", 3 * S, -1.2 * S, -2.2 * S);
        // Polished sheen on the upper half and a diagonal glint.
        const sheen = canvas(ctx.canvas.width, ctx.canvas.height);
        const sctx = sheen.getContext("2d", CONTEXT_OPTIONS);
        sctx.drawImage(mask, 0, 0);
        sctx.globalCompositeOperation = "source-in";
        sctx.setTransform(ctx.getTransform());
        sctx.fillStyle = p.linear(0, top, 0, y + size * 0.05, ["rgba(255,255,255,0.75)", "rgba(255,255,255,0.12)", "rgba(255,255,255,0)"]);
        sctx.fillRect(0, 0, 100, 100);
        sctx.fillStyle = p.linear(30, 20, 70, 80, [[0, "rgba(255,255,255,0)"], [0.46, "rgba(255,255,255,0)"], [0.5, "rgba(255,255,255,0.5)"], [0.56, "rgba(255,255,255,0)"], [1, "rgba(255,255,255,0)"]]);
        sctx.fillRect(0, 0, 100, 100);
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(sheen, 0, 0);
        ctx.restore();
        p.sparkle(letter === "Q" ? 72 : 70, top + 2, 4.6);
        p.sparkle(30, bottom - 4, 2.6);
    }

    // ------------------------------------------------------------ coins

    /*
     * Coin of fortune: a sculpted metal rim around a coloured glass window
     * where the game writes the value. A faint koi swims inside the glass.
     * Gold coins have a gold rim. Jade, red and blue coins are of their
     * pot's colour all over, rim included, and drop into that pot; the
     * jackpot coin is amethyst in gold.
     */
    const COIN_STYLES = {
        gold: {
            glass: [[0, "#8a4c08"], [0.6, "#3e1c02"], [1, "#140800"]],
            wisps: ["rgba(255,220,120,0.8)", "rgba(255,160,60,0.7)", "rgba(255,240,190,0.6)"],
            gem: AMBER_GEM, glow: "rgba(255,200,80,0.6)",
        },
        jade: {
            glass: [[0, "#12925e"], [0.6, "#05482e"], [1, "#011a10"]],
            wisps: ["rgba(120,255,200,0.85)", "rgba(60,220,160,0.7)", "rgba(220,255,240,0.6)"],
            gem: JADE_GEM, glow: "rgba(80,255,170,0.75)",
        },
        red: {
            glass: [[0, "#b8162a"], [0.6, "#56040e"], [1, "#1a0104"]],
            wisps: ["rgba(255,150,140,0.85)", "rgba(255,80,90,0.7)", "rgba(255,220,200,0.6)"],
            gem: RUBY_GEM, glow: "rgba(255,80,90,0.75)",
        },
        blue: {
            glass: [[0, "#1e56c8"], [0.6, "#0a2460"], [1, "#020a22"]],
            wisps: ["rgba(140,200,255,0.85)", "rgba(80,140,255,0.7)", "rgba(220,240,255,0.6)"],
            gem: SAPPHIRE_GEM, glow: "rgba(90,160,255,0.75)",
        },
        jackpot: {
            glass: [[0, "#8a18b8"], [0.6, "#3a0650"], [1, "#12011a"]],
            wisps: ["rgba(255,200,120,0.9)", "rgba(255,110,220,0.75)", "rgba(255,240,200,0.7)"],
            gem: ["#ffffff", "#ff9ae8", "#b0108a", "#40022e"], glow: "rgba(255,120,230,0.75)",
        },
    };

    // Metal of the rim and of the top medallion, per coin kind.
    const COIN_METALS = {
        gold: { color: [1.0, 0.74, 0.3], stops: GOLD },
        jackpot: { color: [1.0, 0.74, 0.3], stops: GOLD },
        jade: {
            color: [0.32, 1.0, 0.66],
            stops: [[0, "#effff6"], [0.16, "#7affc0"], [0.4, "#0b7a4a"], [0.54, "#a8ffd6"], [0.76, "#055a34"], [1, "#3ad690"]],
        },
        red: {
            color: [1.0, 0.36, 0.3],
            stops: [[0, "#fff2ee"], [0.16, "#ff8070"], [0.4, "#a8120c"], [0.54, "#ffa898"], [0.76, "#7a0806"], [1, "#e8402e"]],
        },
        blue: {
            color: [0.44, 0.66, 1.0],
            stops: [[0, "#f0f7ff"], [0.16, "#80bcff"], [0.4, "#103a9a"], [0.54, "#b0d4ff"], [0.76, "#0a2670"], [1, "#3a7ae8"]],
        },
    };

    const COIN_RIM_SCENE = {
        name: "coin-rim",
        clip: false,
        rimStrength: 0.7,
        aoRadius: 2.5,
        aoStrength: 0.18,
        materials: [{ color: [1.0, 0.74, 0.3], metal: true, gloss: 60, spec: 0.9 }],
        parts: [
            { x: 50, y: 52, ring: 39.5, rx: 6.8, ry: 6.8, rz: 4.6, k: 2 },
            // Engraved waves around the rim.
            ...Array.from({ length: 24 }, (_, i) => {
                const a = (TAU * i) / 24;
                return { op: "bump", x: 50 + Math.cos(a) * 39.5, y: 52 + Math.sin(a) * 39.5, rx: 2.4, ry: 2.4, rz: i % 2 ? -0.9 : 0.9 };
            }),
            { op: "bump", x: 50, y: 52, ring: 34.4, rx: 0.8, ry: 0.8, rz: -1.2 },
        ],
        flow() { return [0, 1]; },
    };

    const COIN_KOI_SPINE = bezierSpine([70, 40], [44, 30], [30, 62]);

    function drawCoinCore(kind, size) {
        const { element, ctx, p, S } = surface(size, size);
        const style = COIN_STYLES[kind];
        const random = seeded(kind.length * 31 + 7);
        ctx.save();
        p.shadow("rgba(0,0,0,0.7)", 4, 0, 2.5);
        p.fill(circlePath(50, 52, 46.5), "#000");
        ctx.restore();
        // Glass window.
        const glass = circlePath(50, 52, 34);
        p.fill(glass, p.radial(50, 46, 40, style.glass, 42, 40));
        ctx.save();
        ctx.clip(glass);
        ctx.globalCompositeOperation = "lighter";
        ctx.filter = `blur(${1.6 * S}px)`;
        style.wisps.forEach((color, index) => {
            const path = new Path2D();
            const y0 = 50 + index * 7;
            path.moveTo(14, y0 + random() * 4);
            path.bezierCurveTo(34, y0 - 12 + random() * 6, 62, y0 + 12 - random() * 6, 88, y0 - 3 + random() * 4);
            p.stroke(path, color, 3.2);
        });
        ctx.filter = `blur(${0.5 * S}px)`;
        // A ghost koi swimming in the glass.
        ctx.globalAlpha = 0.22;
        for (let i = 0; i <= 14; i += 1) {
            const t = i / 14;
            const f = spineFrame(COIN_KOI_SPINE, t);
            p.fill(ellipsePath(f.x, f.y, 3.4, koiWidth(t) * 8, f.angle), "#ffffff");
        }
        ctx.globalAlpha = 1;
        ctx.filter = "none";
        ctx.globalCompositeOperation = "source-over";
        for (let k = 0; k < 18; k += 1) {
            p.fill(circlePath(22 + random() * 56, 26 + random() * 52, 0.25 + random() * 0.5), `rgba(255,255,255,${0.35 + random() * 0.5})`);
        }
        ctx.fillStyle = p.linear(0, 18, 0, 86, ["rgba(255,255,255,0.3)", "rgba(255,255,255,0.04)", "rgba(255,255,255,0)", "rgba(0,0,0,0.35)"]);
        ctx.fillRect(0, 18, 100, 68);
        ctx.restore();
        p.innerShadow(glass, "rgba(0,0,0,0.9)", 3, 0, 1.8);
        p.stroke(glass, "rgba(255,248,214,0.85)", 0.6);
        const metal = COIN_METALS[kind];
        placeSculpt(p, { ...COIN_RIM_SCENE, name: `coin-rim-${kind}`, materials: [{ color: metal.color, metal: true, gloss: 60, spec: 0.9 }] });
        // Gems: one large on top, four small around the rim.
        [Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4, (7 * Math.PI) / 4].forEach((a) => {
            const x = 50 + Math.cos(a) * 39.5;
            const y = 52 + Math.sin(a) * 39.5;
            p.gem(circlePath(x, y, 2.2), x, y, 2.2, style.gem);
        });
        p.glow(50, 11, 10, style.glow);
        p.relief(circlePath(50, 11, 7.6), p.linear(0, 3, 0, 19, metal.stops), { depth: 1, dropBlur: 2.5 });
        p.gem(polyPath([[50, 4.4], [55.6, 11], [50, 17.6], [44.4, 11]]), 50, 11, 6, style.gem);
        p.sparkle(30, 26, 3.2);
        if (kind === "jackpot") {
            [[12, 30, 3.4], [88, 34, 3], [86, 76, 2.4], [14, 74, 2.6]].forEach(([x, y, r]) => p.sparkle(x, y, r));
        }
        return element;
    }

    // The red pot's multiplier: a red lacquer token in a gold ring, set with
    // rubies; the game writes its value on it.
    function drawMultToken(size) {
        const { element, ctx, p } = surface(size, size);
        ctx.save();
        p.shadow("rgba(0,0,0,0.7)", 5, 0, 2.5);
        p.fill(circlePath(50, 50, 44), "#000");
        ctx.restore();
        const ring = new Path2D();
        ring.arc(50, 50, 44, 0, TAU);
        ring.arc(50, 50, 35, 0, TAU, true);
        p.relief(ring, p.gold(6, 94), { depth: 2.2, drop: false });
        for (let i = 0; i < 16; i += 1) {
            const a = (TAU * i) / 16;
            p.fill(circlePath(50 + Math.cos(a) * 39.5, 50 + Math.sin(a) * 39.5, 1.1), i % 2 ? "rgba(90,40,4,0.75)" : "rgba(255,248,214,0.9)");
        }
        const face = circlePath(50, 50, 35);
        p.fill(face, p.radial(44, 40, 44, ["#ff7a60", "#d01a14", "#6a0204", "#2a0002"], 50, 50));
        ctx.save();
        ctx.clip(face);
        ctx.globalCompositeOperation = "lighter";
        for (let i = 0; i < 12; i += 1) {
            ctx.save();
            ctx.translate(50, 50);
            ctx.rotate((TAU * i) / 12);
            p.fill(polyPath([[0, 0], [-4, -40], [4, -40]]), "rgba(255,160,90,0.1)");
            ctx.restore();
        }
        ctx.globalCompositeOperation = "source-over";
        ctx.fillStyle = p.linear(0, 15, 0, 85, ["rgba(255,255,255,0.32)", "rgba(255,255,255,0)", "rgba(0,0,0,0.3)"]);
        ctx.fillRect(10, 10, 80, 80);
        ctx.restore();
        p.innerShadow(face, "rgba(0,0,0,0.85)", 4, 0, 2);
        [0, 1, 2, 3].forEach((i) => {
            const a = (TAU * i) / 4 - Math.PI / 2;
            const x = 50 + Math.cos(a) * 39.5;
            const y = 50 + Math.sin(a) * 39.5;
            p.gem(circlePath(x, y, 3), x, y, 3, RUBY_GEM);
        });
        p.sparkle(30, 28, 3.4);
        return element;
    }

    // Soft light around an orb with four long glints; tinted and slowly
    // rotated by the game.
    function drawOrbHalo(size) {
        const { element, ctx, p } = surface(size, size);
        ctx.fillStyle = p.radial(50, 50, 50, [[0, "rgba(255,255,255,0.5)"], [0.5, "rgba(255,255,255,0.2)"], [1, "rgba(255,255,255,0)"]]);
        ctx.fillRect(0, 0, 100, 100);
        ctx.save();
        ctx.translate(50, 50);
        for (let k = 0; k < 4; k += 1) {
            ctx.rotate(Math.PI / 2);
            const length = k % 2 ? 44 : 50;
            ctx.fillStyle = p.linear(0, -36, 0, -length, ["rgba(255,255,255,0.9)", "rgba(255,255,255,0)"]);
            ctx.beginPath();
            ctx.moveTo(-1.6, -36);
            ctx.lineTo(0, -length);
            ctx.lineTo(1.6, -36);
            ctx.closePath();
            ctx.fill();
        }
        ctx.restore();
        return element;
    }

    function tintCanvas(source, color) {
        const element = canvas(source.width, source.height);
        const ctx = element.getContext("2d", CONTEXT_OPTIONS);
        ctx.drawImage(source, 0, 0);
        ctx.globalCompositeOperation = "source-in";
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, element.width, element.height);
        return element;
    }

    function composeOrb(halo, core, haloColor) {
        const element = canvas(core.width, core.height);
        const ctx = element.getContext("2d", CONTEXT_OPTIONS);
        ctx.drawImage(tintCanvas(halo, haloColor), 0, 0);
        ctx.drawImage(core, 0, 0);
        return element;
    }

    // ------------------------------------------------------------ scenery

    const SKY = {
        base: [[0, "#03021a"], [0.3, "#0c0f3e"], [0.52, "#142a5c"], [0.66, "#1d5a6e"], [0.72, "#0b2a3a"], [1, "#020a12"]],
        bonus: [[0, "#12021c"], [0.3, "#3a0a32"], [0.52, "#8a1e3a"], [0.66, "#ff8a3a"], [0.72, "#4a1408"], [1, "#0e0402"]],
    };

    function drawSky(variant, width, height) {
        const element = canvas(width, height);
        const ctx = element.getContext("2d", CONTEXT_OPTIONS);
        const p = painter(ctx, 1);
        const bonus = variant === "bonus";
        ctx.fillStyle = p.linear(0, 0, 0, height, SKY[variant]);
        ctx.fillRect(0, 0, width, height);
        const random = seeded(bonus ? 31 : 17);
        const nebula = bonus ? ["255,120,140", "255,190,90", "200,80,200"] : ["60,120,255", "40,220,200", "140,90,255"];
        ctx.save();
        ctx.globalCompositeOperation = "screen";
        for (let i = 0; i < 30; i += 1) {
            const x = random() * width;
            const y = random() * height * 0.62;
            const r = 140 + random() * 380;
            const color = nebula[i % nebula.length];
            ctx.fillStyle = p.radial(x, y, r, [`rgba(${color},${0.04 + random() * 0.08})`, `rgba(${color},0)`]);
            ctx.fillRect(x - r, y - r, r * 2, r * 2);
        }
        ctx.restore();
        for (let i = 0; i < 560; i += 1) {
            const x = random() * width;
            const y = random() * height * 0.6;
            const r = random() < 0.92 ? random() * 1.2 + 0.3 : random() * 1.8 + 1.2;
            ctx.globalAlpha = (random() * 0.6 + 0.3) * (1 - y / (height * 0.7));
            ctx.fillStyle = random() < 0.15 ? "#ffe8c0" : "#ffffff";
            ctx.beginPath();
            ctx.arc(x, y, r, 0, TAU);
            ctx.fill();
            if (r > 1.6) {
                ctx.globalAlpha *= 0.6;
                ctx.fillRect(x - r * 5, y - 0.4, r * 10, 0.8);
                ctx.fillRect(x - 0.4, y - r * 5, 0.8, r * 10);
            }
        }
        ctx.globalAlpha = 1;
        // The full moon, and its long reflection on the pond.
        const moonX = width * (bonus ? 0.2 : 0.8);
        const moonY = height * 0.2;
        const moonR = height * 0.07;
        ctx.fillStyle = p.radial(moonX, moonY, moonR * 7, bonus
            ? ["rgba(255,200,120,0.55)", "rgba(255,120,90,0.18)", "rgba(255,120,90,0)"]
            : ["rgba(200,240,255,0.42)", "rgba(120,180,255,0.12)", "rgba(120,180,255,0)"]);
        ctx.fillRect(moonX - moonR * 7, moonY - moonR * 7, moonR * 14, moonR * 14);
        ctx.fillStyle = p.radial(moonX, moonY, moonR, bonus ? ["#fff6dc", "#ffd080", "#ff9040"] : ["#ffffff", "#f0f6ff", "#c4d4ea"], moonX - moonR * 0.3, moonY - moonR * 0.3);
        ctx.beginPath();
        ctx.arc(moonX, moonY, moonR, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = 0.16;
        [[-0.3, 0.2, 0.22], [0.25, -0.2, 0.15], [0.1, 0.4, 0.12], [-0.1, -0.35, 0.1]].forEach(([dx, dy, r]) => {
            ctx.fillStyle = "#6a7a9a";
            ctx.beginPath();
            ctx.arc(moonX + dx * moonR, moonY + dy * moonR, r * moonR, 0, TAU);
            ctx.fill();
        });
        ctx.globalAlpha = 1;
        return element;
    }

    // Ink-wash mountains, pagodas, a willow and a cherry branch, and the pond
    // with lily pads and the moon's reflection.
    function drawLandscape(width, height, variant) {
        const element = canvas(width, height);
        const ctx = element.getContext("2d", CONTEXT_OPTIONS);
        const p = painter(ctx, 1);
        const random = seeded(23);
        const bonus = variant === "bonus";
        const waterY = height * 0.7;
        const range = (base, rough, peaks, fill, mist, seed) => {
            const r = seeded(seed);
            const path = new Path2D();
            path.moveTo(0, height);
            const step = 16;
            const offsets = Array.from({ length: peaks }, () => [r() * width, 0.35 + r() * 0.6, 200 + r() * 320]);
            for (let x = 0; x <= width + step; x += step) {
                let y = base;
                offsets.forEach(([cx, amount, spread]) => {
                    const d = (x - cx) / spread;
                    y -= rough * amount * Math.exp(-d * d);
                });
                y += Math.sin(x * 0.03 + seed) * 4;
                path.lineTo(x, y);
            }
            path.lineTo(width, height);
            path.closePath();
            ctx.fillStyle = fill;
            ctx.fill(path);
            ctx.save();
            ctx.clip(path);
            ctx.fillStyle = p.linear(0, base - rough, 0, base + 40, ["rgba(0,0,0,0)", mist]);
            ctx.fillRect(0, base - rough * 1.6, width, rough * 1.6 + 60);
            ctx.restore();
        };
        const tone = bonus ? ["#3a1030", "#2a0a24", "#1c061a", "#10040e"] : ["#1a2a5a", "#132048", "#0c1636", "#070e24"];
        const mist = bonus ? "rgba(255,140,110,0.4)" : "rgba(120,200,220,0.38)";
        range(waterY - 120, 260, 7, tone[0], mist, 3);
        range(waterY - 60, 200, 6, tone[1], mist, 9);
        // Pagodas on the far hills.
        const pagoda = (x, base, scale, color, lit) => {
            ctx.save();
            ctx.translate(x, base);
            ctx.scale(scale, scale);
            ctx.fillStyle = color;
            for (let tier = 0; tier < 5; tier += 1) {
                const w = 46 - tier * 7;
                const y = -tier * 26;
                ctx.fillRect(-w * 0.38, y - 20, w * 0.76, 20);
                const roof = new Path2D();
                roof.moveTo(-w * 0.62 - 10, y - 18);
                roof.quadraticCurveTo(-w * 0.3, y - 22, -w * 0.2, y - 30);
                roof.lineTo(w * 0.2, y - 30);
                roof.quadraticCurveTo(w * 0.3, y - 22, w * 0.62 + 10, y - 18);
                roof.quadraticCurveTo(w * 0.62 + 12, y - 24, w * 0.62 + 16, y - 26);
                roof.lineTo(w * 0.5, y - 20);
                roof.lineTo(-w * 0.5, y - 20);
                roof.lineTo(-w * 0.62 - 16, y - 26);
                roof.closePath();
                ctx.fill(roof);
                ctx.fillStyle = lit;
                ctx.fillRect(-3, y - 14, 6, 8);
                ctx.fillStyle = color;
            }
            ctx.fillRect(-1.5, -5 * 26 - 46, 3, 22);
            ctx.restore();
        };
        pagoda(width * 0.16, waterY - 158, 1.25, tone[2], bonus ? "rgba(255,200,120,0.9)" : "rgba(255,190,110,0.85)");
        pagoda(width * 0.74, waterY - 92, 0.7, tone[2], "rgba(255,190,110,0.7)");
        range(waterY - 10, 120, 5, tone[2], mist, 17);
        range(waterY + 8, 50, 8, tone[3], "rgba(0,0,0,0)", 27);
        // Pond.
        ctx.fillStyle = p.linear(0, waterY, 0, height, bonus ? ["#3a1206", "#1a0604", "#080202"] : ["#0e3a4a", "#06202e", "#020a12"]);
        ctx.fillRect(0, waterY, width, height - waterY);
        const moonX = width * (bonus ? 0.2 : 0.8);
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        for (let y = waterY + 4; y < height; y += 7) {
            const t = (y - waterY) / (height - waterY);
            const w = 30 + t * 180 + random() * 50;
            ctx.fillStyle = bonus ? `rgba(255,190,110,${0.22 * (1 - t * 0.7)})` : `rgba(200,235,255,${0.2 * (1 - t * 0.7)})`;
            ctx.fillRect(moonX - w / 2 + (random() - 0.5) * 30, y, w, 2 + random() * 2);
        }
        for (let i = 0; i < 160; i += 1) {
            const y = waterY + random() * (height - waterY);
            const x = random() * width;
            const w = 20 + random() * 90;
            ctx.fillStyle = `rgba(140,220,255,${0.03 + random() * 0.05})`;
            ctx.fillRect(x, y, w, 1.5);
        }
        ctx.restore();
        ctx.fillStyle = p.linear(0, waterY - 6, 0, waterY + 14, ["rgba(140,220,240,0)", bonus ? "rgba(255,180,120,0.35)" : "rgba(140,220,240,0.3)", "rgba(140,220,240,0)"]);
        ctx.fillRect(0, waterY - 6, width, 20);
        // Lily pads and lotus buds along the edges.
        const lily = (x, y, r, bud) => {
            ctx.save();
            ctx.translate(x, y);
            ctx.scale(1, 0.38);
            const pad = new Path2D();
            pad.moveTo(0, 0);
            pad.arc(0, 0, r, -Math.PI / 2 + 0.25, -Math.PI / 2 - 0.25 + TAU);
            pad.closePath();
            ctx.fillStyle = p.radial(-r * 0.2, -r * 0.3, r * 1.2, bonus ? ["#3a5a1a", "#16280a", "#060c02"] : ["#2a8a5a", "#0e4a32", "#032016"]);
            ctx.fill(pad);
            ctx.strokeStyle = bonus ? "rgba(255,200,120,0.25)" : "rgba(160,255,210,0.25)";
            ctx.lineWidth = 2;
            ctx.stroke(pad);
            ctx.restore();
            if (bud) {
                const bx = x + r * 0.1;
                const by = y - r * 0.2;
                for (let k = -2; k <= 2; k += 1) {
                    ctx.save();
                    ctx.translate(bx, by);
                    ctx.rotate(k * 0.32);
                    const petal = new Path2D();
                    petal.moveTo(0, 0);
                    petal.quadraticCurveTo(-r * 0.22, -r * 0.45, 0, -r * 0.8);
                    petal.quadraticCurveTo(r * 0.22, -r * 0.45, 0, 0);
                    ctx.fillStyle = p.linear(0, 0, 0, -r * 0.8, ["#ffe6f2", "#ff7ac0", "#c81e78"]);
                    ctx.fill(petal);
                    ctx.restore();
                }
                ctx.fillStyle = p.radial(bx, by - r * 0.4, r * 0.9, ["rgba(255,150,220,0.22)", "rgba(255,150,220,0)"]);
                ctx.fillRect(bx - r, by - r * 1.4, r * 2, r * 2);
            }
        };
        [[0.04, 0.8, 70, true], [0.13, 0.9, 95, false], [0.22, 0.97, 80, true], [0.86, 0.82, 76, false], [0.94, 0.92, 100, true], [0.78, 0.98, 70, false],
            [0.34, 0.76, 40, false], [0.63, 0.78, 46, true]].forEach(([fx, fy, r, bud]) => lily(width * fx, height * fy, r, bud));
        // Willow fronds hanging from the top left.
        ctx.save();
        for (let i = 0; i < 26; i += 1) {
            const x0 = random() * width * 0.3;
            const length = 200 + random() * 360;
            ctx.strokeStyle = bonus ? `rgba(40,12,20,${0.6 + random() * 0.3})` : `rgba(6,26,30,${0.6 + random() * 0.3})`;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(x0, -10);
            ctx.bezierCurveTo(x0 + 20, length * 0.4, x0 - 10, length * 0.7, x0 + 14, length);
            ctx.stroke();
            for (let k = 0; k < length / 14; k += 1) {
                const t = (k * 14) / length;
                const lx = x0 + 20 * 3 * t * (1 - t) * (1 - t) - 10 * 3 * t * t * (1 - t) + 14 * t * t * t;
                const ly = -10 + length * t;
                ctx.fillStyle = bonus ? "rgba(60,20,30,0.85)" : "rgba(10,46,44,0.85)";
                ctx.beginPath();
                ctx.ellipse(lx + (k % 2 ? 4 : -4), ly, 2.4, 7, k % 2 ? 0.5 : -0.5, 0, TAU);
                ctx.fill();
            }
        }
        ctx.restore();
        // Cherry branch from the top right, in blossom.
        const branch = (x, y, angle, length, widthAt, depth) => {
            const ex = x + Math.cos(angle) * length;
            const ey = y + Math.sin(angle) * length;
            ctx.strokeStyle = bonus ? "#1a0608" : "#0a0612";
            ctx.lineWidth = widthAt;
            ctx.lineCap = "round";
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.quadraticCurveTo((x + ex) / 2 + 12, (y + ey) / 2 - 10, ex, ey);
            ctx.stroke();
            if (depth > 0) {
                branch(ex, ey, angle - 0.4 - random() * 0.3, length * 0.68, widthAt * 0.62, depth - 1);
                branch(ex, ey, angle + 0.3 + random() * 0.4, length * 0.6, widthAt * 0.58, depth - 1);
            }
            const blossoms = depth < 2 ? 7 : 2;
            for (let k = 0; k < blossoms; k += 1) {
                const t = random();
                const bx = x + (ex - x) * t + (random() - 0.5) * 18;
                const by = y + (ey - y) * t + (random() - 0.5) * 18;
                const r = 5 + random() * 6;
                ctx.fillStyle = p.radial(bx, by, r * 2.4, ["rgba(255,170,220,0.4)", "rgba(255,170,220,0)"]);
                ctx.fillRect(bx - r * 2.4, by - r * 2.4, r * 4.8, r * 4.8);
                for (let petal = 0; petal < 5; petal += 1) {
                    const a = (TAU * petal) / 5 + t;
                    ctx.fillStyle = petal % 2 ? "#ffd2ea" : "#ffb0d8";
                    ctx.beginPath();
                    ctx.ellipse(bx + Math.cos(a) * r * 0.55, by + Math.sin(a) * r * 0.55, r * 0.55, r * 0.38, a, 0, TAU);
                    ctx.fill();
                }
                ctx.fillStyle = "#ffe27a";
                ctx.beginPath();
                ctx.arc(bx, by, r * 0.22, 0, TAU);
                ctx.fill();
            }
        };
        branch(width + 30, 60, Math.PI - 0.35, 260, 22, 4);
        branch(width + 20, 240, Math.PI + 0.2, 180, 14, 3);
        ctx.fillStyle = p.linear(0, height * 0.9, 0, height, ["rgba(2,4,8,0)", "#010306"]);
        ctx.fillRect(0, height * 0.9, width, height * 0.1);
        return element;
    }

    // Floating sky lantern, a warm paper glow; tinted and drifted by the game.
    function drawSkyLantern(width, height) {
        const { element, ctx, p } = surface(width, height, 100);
        p.glow(50, 70, 60, "rgba(255,170,70,0.5)");
        const body = new Path2D();
        body.moveTo(30, 30);
        body.quadraticCurveTo(50, 14, 70, 30);
        body.lineTo(76, 108);
        body.quadraticCurveTo(50, 118, 24, 108);
        body.closePath();
        p.fill(body, p.linear(0, 20, 0, 115, ["#ffe0a0", "#ff9a3a", "#d0501a"]));
        ctx.save();
        ctx.clip(body);
        ctx.globalCompositeOperation = "lighter";
        ctx.fillStyle = p.radial(50, 100, 40, ["rgba(255,250,200,0.9)", "rgba(255,200,100,0)"]);
        ctx.fillRect(0, 0, 100, 130);
        ctx.restore();
        [-12, 0, 12].forEach((dx) => p.stroke(linePath([[50 + dx * 0.7, 22], [50 + dx * 1.2, 110]]), "rgba(140,50,10,0.35)", 1));
        return element;
    }

    function drawPetal(size) {
        const { element, p } = surface(size, size);
        const petal = new Path2D();
        petal.moveTo(50, 92);
        petal.bezierCurveTo(8, 70, 14, 22, 42, 10);
        petal.lineTo(50, 22);
        petal.lineTo(58, 10);
        petal.bezierCurveTo(86, 22, 92, 70, 50, 92);
        petal.closePath();
        p.fill(petal, p.linear(0, 10, 0, 92, ["#ffffff", "#ffd0e8", "#ff9ac8"]));
        p.stroke(linePath([[50, 88], [50, 30]]), "rgba(255,140,190,0.6)", 2);
        return element;
    }

    // A koi swimming under the surface of the pond, soft and dim.
    function drawPondKoi(width, height, kind) {
        const { element, ctx, p } = surface(width, height, 200);
        const spine = (t) => [182 - t * 150, 25 + Math.sin(t * Math.PI * 1.2) * 5];
        ctx.filter = `blur(${width / 200 * 1.6}px)`;
        const colors = kind === "kohaku" ? ["#ffffff", "#ff4a2a"] : kind === "gold" ? ["#ffe08a", "#ff9a2a"] : ["#ff8a3a", "#ffffff"];
        for (let i = 0; i <= 24; i += 1) {
            const t = i / 24;
            const [x, y] = spine(t);
            const w = koiWidth(t) * 9;
            ctx.fillStyle = i % 7 < 3 ? colors[1] : colors[0];
            ctx.beginPath();
            ctx.ellipse(x, y, 5, w, 0, 0, TAU);
            ctx.fill();
        }
        const [tx, ty] = spine(1);
        ctx.fillStyle = "rgba(255,255,255,0.6)";
        [-1, 1].forEach((side) => {
            ctx.beginPath();
            ctx.ellipse(tx - 8, ty + side * 5, 10, 4, side * 0.5, 0, TAU);
            ctx.fill();
            const [fx, fy] = spine(0.22);
            ctx.beginPath();
            ctx.ellipse(fx - 4, fy + side * 10, 7, 3, side * 0.7, 0, TAU);
            ctx.fill();
        });
        ctx.filter = "none";
        return element;
    }

    // Side column: red lacquer with gold bands and a cloud scroll, topped by
    // a gold bracket; a red lantern hangs from the bracket arm.
    const PILLAR_POLE = 0.36;
    function drawPillar(width, height) {
        const element = canvas(width, height);
        const ctx = element.getContext("2d", CONTEXT_OPTIONS);
        const S = width / 100;
        ctx.setTransform(S, 0, 0, S, 0, 0);
        const p = painter(ctx, S);
        const H = height / S;
        const left = 32;
        const right = 68;
        const top = 34;
        const body = roundRectPath(left, top, right - left, H - top - 6, 3);
        ctx.save();
        p.shadow("rgba(0,0,0,0.7)", 6, 2, 4);
        p.fill(body, p.linear(left, 0, right, 0, [[0, "#2a0204"], [0.2, "#8a0e12"], [0.42, "#e8352a"], [0.55, "#c8201c"], [0.8, "#6a0608"], [1, "#1a0102"]]));
        ctx.restore();
        ctx.save();
        ctx.clip(body);
        // Lacquer sheen and a gold cloud scroll climbing the column.
        ctx.fillStyle = p.linear(left, 0, right, 0, ["rgba(255,255,255,0)", "rgba(255,255,255,0.18)", "rgba(255,255,255,0)"]);
        ctx.fillRect(left + 6, top, 6, H);
        for (let y = top + 60; y < H - 60; y += 46) {
            const flip = Math.round(y / 46) % 2 ? 1 : -1;
            const spiral = [];
            for (let t = 0; t <= 1; t += 0.04) {
                const a = t * TAU * 1.4;
                const r = 2 + t * 9;
                spiral.push([50 + flip * Math.cos(a) * r, y + Math.sin(a) * r]);
            }
            p.stroke(smoothLine(spiral), "rgba(60,10,4,0.6)", 1.8);
            p.stroke(smoothLine(spiral), p.gold(y - 12, y + 12), 1);
        }
        ctx.restore();
        p.innerShadow(body, "rgba(0,0,0,0.6)", 4, -2, 0);
        // Gold bands with jade gems.
        [top + 14, H * 0.5, H - 40].forEach((y) => {
            const band = roundRectPath(left - 3, y - 6, right - left + 6, 12, 3);
            p.relief(band, p.gold(y - 6, y + 6), { depth: 1.4, dropBlur: 3 });
            p.gem(circlePath(50, y, 3.2), 50, y, 3.2, JADE_GEM);
            [left + 4, right - 4].forEach((x) => p.fill(circlePath(x, y, 1.2), "rgba(255,248,214,0.9)"));
        });
        // Bracket on top.
        const cap = polyPath([[22, top], [78, top], [86, top - 10], [90, top - 18], [10, top - 18], [14, top - 10]]);
        p.relief(cap, p.gold(top - 18, top), { depth: 1.6, dropBlur: 4 });
        const roof = polyPath([[2, top - 18], [98, top - 18], [92, top - 26], [60, top - 30], [40, top - 30], [8, top - 26]]);
        p.relief(roof, p.linear(0, top - 30, 0, top - 18, ["#3a0a06", "#8a1410", "#2a0402"]), { depth: 1.2, dropBlur: 4 });
        p.stroke(roof, p.gold(top - 30, top - 18), 1.2);
        p.gem(circlePath(50, top - 9, 3.6), 50, top - 9, 3.6, RUBY_GEM);
        // Lantern hanging from the arm.
        const lx = 86;
        const ly = top + 70;
        p.stroke(linePath([[lx, top - 14], [lx, ly - 22]]), "#3a1a06", 0.8);
        const shell = ellipsePath(lx, ly, 11, 15);
        p.glow(lx, ly, 34, "rgba(255,120,40,0.5)");
        p.fill(shell, p.radial(lx - 2, ly - 3, 16, ["#ffd080", "#ff5a2a", "#a0100c"]));
        ctx.save();
        ctx.clip(shell);
        [-6, -2, 2, 6].forEach((dx) => p.stroke(linePath([[lx + dx, ly - 15], [lx + dx * 1.3, ly + 15]]), "rgba(120,20,4,0.4)", 0.6));
        ctx.restore();
        [ly - 15, ly + 15].forEach((y) => p.relief(roundRectPath(lx - 6, y - 2, 12, 4, 1.5), p.gold(y - 2, y + 2), { depth: 0.5, dropBlur: 1 }));
        for (let k = -2; k <= 2; k += 1) p.stroke(linePath([[lx, ly + 17], [lx + k * 0.8, ly + 30]]), k % 2 ? "#c81e1e" : "#ff5a3a", 0.8);
        return element;
    }

    // ------------------------------------------------------------ pots

    /*
     * The three pots: jade celadon (extra respins), cinnabar lacquer
     * (multiplier) and blue-and-white porcelain (double screen). The body is
     * one texture; the coin heap is another, drawn behind the body, so the
     * game can raise it out of the mouth as the pot fills.
     */
    const POT_STYLES = {
        jade: { body: [0.3, 0.78, 0.55], gloss: 60, spec: 0.85, glow: "rgba(80,255,170,0.55)", gem: JADE_GEM, line: "gold" },
        red: { body: [0.78, 0.12, 0.08], gloss: 40, spec: 0.7, glow: "rgba(255,90,80,0.55)", gem: RUBY_GEM, line: "gold" },
        blue: { body: [0.94, 0.95, 0.98], gloss: 70, spec: 0.9, glow: "rgba(90,160,255,0.55)", gem: SAPPHIRE_GEM, line: "cobalt" },
    };

    function potScene(kind) {
        const style = POT_STYLES[kind];
        return {
            name: `pot-${kind}`,
            clip: false,
            rimStrength: 0.7,
            rim: [[1.0, 0.85, 0.6], [0.6, 0.9, 1.0]],
            aoRadius: 4,
            aoStrength: 0.14,
            ambient: 0.24,
            materials: [
                { color: style.body, gloss: style.gloss, spec: style.spec, wrap: 0.35 },
                { color: [1.0, 0.74, 0.3], metal: true, gloss: 55, spec: 0.85 },
            ],
            parts: [
                { x: 50, y: 88, rx: 21, ry: 5, rz: 5, z: 2, n: 2.6, k: 2, mat: 1 },
                { x: 50, y: 60, rx: 37, ry: 29, rz: 22, n: 2.15, k: 4, mat: 0 },
                { x: 50, y: 39, rx: 29, ry: 12, rz: 14, z: 8, k: 6, mat: 0 },
                { x: 50, y: 29, rx: 20, ry: 6, rz: 8, z: 12, k: 5, mat: 0 },
                { x: 50, y: 23, rx: 24, ry: 5.4, rz: 5, z: 16, n: 2.4, k: 2, mat: 1 },
                { x: 13.5, y: 47, ring: 5.6, rx: 1.7, ry: 1.7, rz: 2.6, z: 10, k: 1.5, mat: 1, sym: true },
                { op: "bump", x: 50, y: 44.5, rx: 33, ry: 1.8, rz: 1.4, mat: 1, edge: 0.05 },
                { op: "bump", x: 50, y: 79, rx: 27, ry: 1.6, rz: 1.2, mat: 1, edge: 0.05 },
            ],
            flow() { return [0, 1]; },
        };
    }

    function potClip() {
        const path = new Path2D();
        path.ellipse(50, 60, 36, 28, 0, 0, TAU);
        path.ellipse(50, 39, 28, 11, 0, 0, TAU);
        return path;
    }

    function drawPotBody(kind, size) {
        const { element, ctx, p } = surface(size, size);
        const style = POT_STYLES[kind];
        p.glow(50, 58, 50, style.glow);
        ctx.save();
        p.shadow("rgba(0,0,0,0.6)", 5, 0, 3);
        p.fill(ellipsePath(50, 92, 26, 4), "rgba(0,0,0,0.5)");
        ctx.restore();
        placeSculpt(p, potScene(kind));
        // Painted decoration on the body.
        ctx.save();
        ctx.clip(potClip());
        if (style.line === "cobalt") {
            ctx.globalCompositeOperation = "multiply";
            // Blue-and-white: rolling waves and a lotus scroll.
            for (let row = 0; row < 3; row += 1) {
                for (let col = -1; col < 8; col += 1) {
                    const x = 14 + col * 12 + (row % 2) * 6;
                    const y = 70 + row * 6;
                    [5.4, 3.6, 1.8].forEach((r) => {
                        const arc = new Path2D();
                        arc.arc(x, y, r, Math.PI, TAU);
                        p.stroke(arc, "rgba(30,70,190,0.9)", 0.9);
                    });
                }
            }
            for (let i = 0; i < 5; i += 1) {
                const x = 24 + i * 13;
                const petal = new Path2D();
                petal.moveTo(x, 62);
                petal.quadraticCurveTo(x - 5, 54, x, 48);
                petal.quadraticCurveTo(x + 5, 54, x, 62);
                p.fill(petal, "rgba(40,80,200,0.85)");
                p.stroke(smoothLine([[x - 6, 64], [x, 61], [x + 6, 64]]), "rgba(40,80,200,0.85)", 1);
            }
            p.stroke(ellipsePath(50, 36, 26, 8), "rgba(30,70,190,0.9)", 1.4);
        } else {
            // Gold clouds and waves on jade or lacquer.
            const gold = p.gold(36, 86);
            for (let i = 0; i < 4; i += 1) {
                const cx = 24 + i * 17;
                const cy = 60 + (i % 2 ? 6 : -4);
                const spiral = [];
                for (let t = 0; t <= 1; t += 0.04) {
                    const a = t * TAU * 1.5;
                    const r = 1.5 + t * 6.5;
                    spiral.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.8]);
                }
                p.stroke(smoothLine(spiral), "rgba(40,10,2,0.45)", 1.8);
                p.stroke(smoothLine(spiral), gold, 0.9);
            }
            for (let col = -1; col < 9; col += 1) {
                const x = 10 + col * 10;
                const arc = new Path2D();
                arc.arc(x, 76, 5, Math.PI, TAU);
                p.stroke(arc, gold, 0.8);
            }
        }
        ctx.restore();
        // Mouth opening.
        p.fill(ellipsePath(50, 22.4, 19.5, 3.8), p.linear(0, 18.6, 0, 26, ["#0a0402", "#2a1404"]));
        p.gem(circlePath(50, 44.5, 3), 50, 44.5, 3, style.gem);
        p.sparkle(32, 50, 3.2);
        p.sparkle(70, 66, 2);
        return element;
    }

    // A heap of gold coins and gems of the pot's colour; its bottom hides
    // behind the pot.
    function drawCoinHeap(kind, size) {
        const { element, ctx, p } = surface(size, size);
        const random = seeded(kind.length * 13 + 3);
        const gems = { jade: JADE_GEM, red: RUBY_GEM, blue: SAPPHIRE_GEM }[kind];
        p.glow(50, 58, 40, POT_STYLES[kind].glow);
        // A solid mound of darker gold behind the coins, so the heap reads
        // as one pile with no gaps between its layers.
        const mound = [];
        for (let layer = 0; layer < 9; layer += 1) mound.push([50 - (30 - layer * 3.1) - 3, 95 - layer * 7]);
        mound.push([50, 30]);
        for (let layer = 8; layer >= 0; layer -= 1) mound.push([50 + (30 - layer * 3.1) + 3, 95 - layer * 7]);
        p.fill(polyPath(mound), p.linear(0, 30, 0, 96, ["#c98a1c", "#7a4a08", "#3a1e04"]));
        for (let layer = 0; layer < 9; layer += 1) {
            const y = 92 - layer * 7;
            const half = 30 - layer * 3.1;
            const count = Math.max(2, Math.round(half / 3.4));
            for (let k = 0; k < count; k += 1) {
                const x = 50 - half + (2 * half * (k + 0.5)) / count + (random() - 0.5) * 3;
                const yy = y + (random() - 0.5) * 3;
                if (random() < 0.22) {
                    const r = 3.4;
                    p.gem(polyPath([[x, yy - r], [x + r, yy], [x, yy + r], [x - r, yy]]), x, yy, r, gems);
                } else {
                    const coin = ellipsePath(x, yy, 6, 3, (random() - 0.5) * 0.5);
                    p.relief(coin, p.gold(yy - 3, yy + 3), { depth: 0.7, dropBlur: 1.2, dropY: 0.6 });
                    p.stroke(ellipsePath(x, yy, 3.6, 1.6), "rgba(100,50,4,0.6)", 0.5);
                }
            }
        }
        p.sparkle(42, 34, 3);
        p.sparkle(60, 46, 2.4);
        ctx.globalCompositeOperation = "source-over";
        return element;
    }

    // ------------------------------------------------------------ extended screen seals

    /*
     * Jade seal over a locked row of the extended screen: a carved lattice
     * panel in a gold frame with a dark plaque in the middle, where the game
     * writes how many coins unlock it.
     */
    function drawSeal(width, height, scale) {
        const element = canvas(width * scale, height * scale);
        const ctx = element.getContext("2d", CONTEXT_OPTIONS);
        ctx.setTransform(scale, 0, 0, scale, 0, 0);
        const p = painter(ctx, scale);
        const panel = roundRectPath(4, 4, width - 8, height - 8, 16);
        p.relief(panel, p.linear(0, 4, 0, height - 4, ["#3ad69a", "#0e7a52", "#064a30", "#0a6a46"]), { depth: 2.4, dropBlur: 6 });
        ctx.save();
        ctx.clip(panel);
        // Window lattice: interlocking frets.
        const step = 26;
        for (let x = 10; x < width; x += step) {
            for (let y = 10; y < height; y += step) {
                const cell = roundRectPath(x, y, step - 8, step - 8, 3);
                p.fill(cell, "rgba(0,30,18,0.55)");
                p.innerShadow(cell, "rgba(0,0,0,0.7)", 2, 0.6, 0.8);
                p.stroke(cell, "rgba(170,255,210,0.3)", 0.6);
            }
        }
        ctx.fillStyle = p.linear(0, 0, 0, height, ["rgba(255,255,255,0.22)", "rgba(255,255,255,0)", "rgba(0,0,0,0.3)"]);
        ctx.fillRect(0, 0, width, height);
        ctx.restore();
        p.stroke(panel, p.gold(4, height - 4), 3.2);
        p.stroke(roundRectPath(9, 9, width - 18, height - 18, 12), "rgba(255,240,190,0.5)", 1);
        // Plaque for the count.
        const pw = Math.min(width * 0.46, 360);
        const ph = height * 0.5;
        const plaque = polyPath([[width / 2 - pw / 2, height / 2 - ph / 2], [width / 2 + pw / 2, height / 2 - ph / 2], [width / 2 + pw / 2 + ph * 0.3, height / 2],
            [width / 2 + pw / 2, height / 2 + ph / 2], [width / 2 - pw / 2, height / 2 + ph / 2], [width / 2 - pw / 2 - ph * 0.3, height / 2]]);
        p.relief(plaque, p.linear(0, height / 2 - ph / 2, 0, height / 2 + ph / 2, ["#0a2a1c", "#02120a"]), { depth: 1.4, dropBlur: 5 });
        p.stroke(plaque, p.gold(height / 2 - ph / 2, height / 2 + ph / 2), 2.4);
        // Gold knots at both sides of the plaque.
        [width / 2 - pw / 2 - ph * 0.8, width / 2 + pw / 2 + ph * 0.8].forEach((x) => {
            const y = height / 2;
            const r = ph * 0.34;
            p.relief(circlePath(x, y, r), p.gold(y - r, y + r), { depth: 1.2, dropBlur: 3 });
            p.stroke(circlePath(x, y, r * 0.66), "rgba(80,36,2,0.7)", 1);
            p.gem(circlePath(x, y, r * 0.46), x, y, r * 0.46, RUBY_GEM);
        });
        return element;
    }

    // A splinter of jade for the shattering seals (white, tinted in game).
    function drawShard(size) {
        const { element, p } = surface(size, size);
        const shard = polyPath([[50, 6], [78, 40], [62, 94], [30, 70], [22, 30]]);
        p.relief(shard, p.linear(20, 6, 80, 94, ["#ffffff", "#c8ffe4", "#7ad8b0"]), { depth: 2, dropBlur: 2 });
        p.stroke(linePath([[50, 6], [48, 60], [62, 94]]), "rgba(255,255,255,0.8)", 1.4);
        return element;
    }

    function drawMist(width, height) {
        const element = canvas(width, height);
        const ctx = element.getContext("2d", CONTEXT_OPTIONS);
        const random = seeded(41);
        for (let i = 0; i < 26; i += 1) {
            const x = random() * width;
            const y = height * (0.35 + random() * 0.4);
            const alpha = 0.08 + random() * 0.12;
            const rx = 110 + random() * 170;
            const ry = 30 + random() * 32;
            const puff = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
            puff.addColorStop(0, `rgba(255,255,255,${alpha})`);
            puff.addColorStop(0.55, `rgba(255,255,255,${alpha * 0.55})`);
            puff.addColorStop(1, "rgba(255,255,255,0)");
            ctx.save();
            ctx.translate(x, y);
            ctx.scale(rx, ry);
            ctx.fillStyle = puff;
            ctx.fillRect(-1, -1, 2, 2);
            ctx.restore();
        }
        return element;
    }

    /**
     * Carved gold frame. The canvas is larger than the frame by `margin` on
     * every side for the corner medallions and the bottom crest.
     */
    function drawFrame(width, height, pad, scale) {
        const margin = 26;
        const total = { w: width + margin * 2, h: height + margin * 2 };
        const element = canvas(total.w * scale, total.h * scale);
        const ctx = element.getContext("2d", CONTEXT_OPTIONS);
        ctx.setTransform(scale, 0, 0, scale, 0, 0);
        const p = painter(ctx, scale);
        const x0 = margin;
        const y0 = margin;
        const outer = roundRectPath(x0, y0, width, height, 30);
        const window = roundRectPath(x0 + pad, y0 + pad, width - pad * 2, height - pad * 2, 14);
        const band = new Path2D();
        band.addPath(outer);
        band.addPath(window);
        ctx.save();
        p.shadow("rgba(0,0,0,0.7)", 22, 0, 10);
        p.fill(outer, "#000");
        ctx.restore();
        ctx.save();
        ctx.clip(window);
        p.fill(window, p.linear(0, y0 + pad, 0, y0 + height - pad, ["#04241e", "#031a1a", "#020c10"]));
        ctx.fillStyle = p.radial(x0 + width / 2, y0 + height / 2, width * 0.55, ["rgba(40,200,160,0.2)", "rgba(0,0,0,0)"]);
        ctx.fillRect(x0, y0, width, height);
        ctx.restore();
        p.innerShadow(window, "rgba(0,0,0,0.95)", 14, 0, 4);
        ctx.save();
        ctx.fillStyle = p.gold(y0, y0 + height);
        ctx.fill(band, "evenodd");
        ctx.restore();
        ctx.save();
        ctx.clip(band, "evenodd");
        ctx.fillStyle = p.linear(x0, 0, x0 + width, 0, ["rgba(255,255,255,0.2)", "rgba(255,255,255,0)", "rgba(255,255,255,0.15)", "rgba(0,0,0,0.15)", "rgba(255,255,255,0.2)"]);
        ctx.fillRect(x0, y0, width, height);
        const groove = roundRectPath(x0 + pad / 2, y0 + pad / 2, width - pad, height - pad, 22);
        p.stroke(groove, "rgba(80,36,2,0.75)", 2);
        ctx.translate(0, 1.2);
        p.stroke(groove, "rgba(255,240,190,0.55)", 1);
        ctx.translate(0, -1.2);
        for (let x = x0 + 46; x < x0 + width - 40; x += 24) {
            [[y0 + 3, y0 + pad / 2 - 3], [y0 + height - 3, y0 + height - pad / 2 + 3]].forEach(([edge, inner]) => {
                p.fill(polyPath([[x - 6, edge], [x + 6, edge], [x, inner]]), "rgba(90,42,4,0.5)");
            });
        }
        for (let y = y0 + 46; y < y0 + height - 40; y += 24) {
            [[x0 + 3, x0 + pad / 2 - 3], [x0 + width - 3, x0 + width - pad / 2 + 3]].forEach(([edge, inner]) => {
                p.fill(polyPath([[edge, y - 6], [edge, y + 6], [inner, y]]), "rgba(90,42,4,0.5)");
            });
        }
        ctx.restore();
        const hole = new Path2D();
        hole.rect(-100, -100, total.w + 200, total.h + 200);
        hole.addPath(band);
        ctx.save();
        ctx.clip(band, "evenodd");
        p.shadow("rgba(255,255,255,0.85)", 2.5, 1.4, 1.8);
        ctx.fillStyle = "#000";
        ctx.fill(hole, "evenodd");
        ctx.restore();
        ctx.save();
        ctx.clip(band, "evenodd");
        p.shadow("rgba(0,0,0,0.7)", 3.5, -1.4, -2.4);
        ctx.fillStyle = "#000";
        ctx.fill(hole, "evenodd");
        ctx.restore();
        p.stroke(window, "rgba(255,236,170,0.9)", 1.6);
        p.stroke(window, "rgba(60,24,2,0.9)", 0.6);
        // Corner medallions.
        [[x0 + 6, y0 + 6], [x0 + width - 6, y0 + 6], [x0 + 6, y0 + height - 6], [x0 + width - 6, y0 + height - 6]].forEach(([x, y], index) => {
            p.relief(circlePath(x, y, 19), p.gold(y - 19, y + 19), { depth: 2.4, dropBlur: 6 });
            p.stroke(circlePath(x, y, 14.5), "rgba(80,36,2,0.7)", 1.2);
            p.gem(circlePath(x, y, 11), x, y, 11, index % 3 ? JADE_GEM : RUBY_GEM);
        });
        // Side gems and bottom crest.
        [[x0 + pad / 2, y0 + height / 2], [x0 + width - pad / 2, y0 + height / 2]].forEach(([x, y]) => {
            p.gem(polyPath([[x, y - 13], [x + 7, y], [x, y + 13], [x - 7, y]]), x, y, 9, RUBY_GEM);
        });
        const cx = x0 + width / 2;
        const by = y0 + height;
        const crest = polyPath([[cx - 90, by - 6], [cx - 40, by - 12], [cx, by - 16], [cx + 40, by - 12], [cx + 90, by - 6], [cx + 54, by + 12], [cx, by + 22], [cx - 54, by + 12]]);
        p.relief(crest, p.gold(by - 16, by + 22), { depth: 2.2, dropBlur: 6 });
        p.gem(ellipsePath(cx, by + 3, 15, 10), cx, by + 3, 12, JADE_GEM);
        return { canvas: element, margin };
    }

    const PLAQUE_COLORS = {
        GRAND: ["#ff9a7a", "#c8121e", "#4a0207"],
        MAJOR: ["#dca6ff", "#6c1cc2", "#1e0540"],
        MINOR: ["#90d4ff", "#1662c4", "#051a46"],
        MINI: ["#90ffbe", "#12924e", "#02331a"],
    };

    function drawPlaque(level, width, height, scale) {
        const element = canvas(width * scale, height * scale);
        const ctx = element.getContext("2d", CONTEXT_OPTIONS);
        ctx.setTransform(scale, 0, 0, scale, 0, 0);
        const p = painter(ctx, scale);
        const tip = height * 0.42;
        const shape = polyPath([[tip, 2], [width - tip, 2], [width - 2, height / 2], [width - tip, height - 2], [tip, height - 2], [2, height / 2]]);
        p.relief(shape, p.gold(2, height - 2), { depth: 2, dropBlur: 5, dropY: 2 });
        const inset = 5;
        const innerTip = tip - 1;
        const enamel = polyPath([[innerTip + 1, inset], [width - innerTip - 1, inset], [width - inset - 1.6, height / 2], [width - innerTip - 1, height - inset], [innerTip + 1, height - inset], [inset + 1.6, height / 2]]);
        p.fill(enamel, p.linear(0, inset, 0, height - inset, PLAQUE_COLORS[level]));
        ctx.save();
        ctx.clip(enamel);
        ctx.fillStyle = p.radial(width / 2, height * 0.1, width * 0.45, ["rgba(255,255,255,0.35)", "rgba(255,255,255,0)"]);
        ctx.fillRect(0, 0, width, height);
        ctx.restore();
        p.innerShadow(enamel, "rgba(0,0,0,0.75)", 4, 0, 2);
        p.gloss(enamel, inset, height * 0.48, 0.25);
        p.stroke(enamel, "rgba(255,236,170,0.65)", 0.9);
        const gemR = height * 0.15;
        [[tip * 0.62, height / 2], [width - tip * 0.62, height / 2]].forEach(([x, y]) => {
            p.gem(circlePath(x, y, gemR), x, y, gemR, ["#ffffff", PLAQUE_COLORS[level][0], PLAQUE_COLORS[level][2]]);
        });
        return element;
    }

    // Game logo: "KOI" in bevelled gold over a jade ripple, "DE JADE" on a
    // jade plate below, with two koi circling the title.
    function drawLogo(width, height) {
        const { element, ctx, p } = surface(width, height, width);
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        ctx.filter = "blur(12px)";
        [["rgba(60,255,180,0.5)", 30, 0], ["rgba(255,170,60,0.4)", 22, 24]].forEach(([color, w, offset]) => {
            ctx.beginPath();
            ctx.ellipse(width / 2, height * 0.44 + offset * 0.3, width * 0.3 + offset, height * 0.26, 0, 0, TAU);
            ctx.strokeStyle = color;
            ctx.lineWidth = w;
            ctx.stroke();
        });
        ctx.filter = "none";
        ctx.restore();
        // Two small koi swimming around the title.
        [[0.17, 0.46, 1, "#ffb02a", "#fff2c8"], [0.83, 0.46, -1, "#ff5a3a", "#ffffff"]].forEach(([fx, fy, dir, c1, c2]) => {
            const cx = width * fx;
            const cy = height * fy;
            const L = height * 0.42;
            for (let i = 0; i <= 20; i += 1) {
                const t = i / 20;
                const x = cx + dir * (t - 0.5) * L * 0.25;
                const y = cy + (t - 0.5) * L;
                const w = koiWidth(t) * L * 0.13;
                ctx.fillStyle = p.linear(x - w, 0, x + w, 0, i % 6 < 3 ? [c2, c1, c2] : [c1, c2, c1]);
                ctx.beginPath();
                ctx.ellipse(x, y, w, L * 0.04, dir * 0.24, 0, TAU);
                ctx.fill();
            }
            const tx = cx + dir * 0.5 * L * 0.25;
            const ty = cy + 0.5 * L;
            [-1, 1].forEach((side) => {
                ctx.fillStyle = "rgba(255,240,210,0.75)";
                ctx.beginPath();
                ctx.ellipse(tx + side * L * 0.06, ty + L * 0.06, L * 0.035, L * 0.1, side * 0.6, 0, TAU);
                ctx.fill();
            });
            ctx.fillStyle = "#08130e";
            [-1, 1].forEach((side) => {
                ctx.beginPath();
                ctx.arc(cx - dir * 0.5 * L * 0.25 + side * L * 0.04, cy - 0.44 * L, L * 0.012, 0, TAU);
                ctx.fill();
            });
        });
        const titleSize = height * 0.58;
        richText(p, "KOI", width / 2, height * 0.4, titleSize, DISPLAY_FONT,
            p.linear(0, height * 0.12, 0, height * 0.66, ["#fffbe6", "#ffe07a", "#ffb02a", "#c86a08", "#ffd860"]), p.gold(height * 0.1, height * 0.7),
            { edge: 0.12, rimWidth: 0.07, sheen: 0.6 });
        const plateY = height * 0.72;
        const plateH = height * 0.2;
        const plate = polyPath([[width * 0.24, plateY], [width * 0.76, plateY], [width * 0.8, plateY + plateH / 2], [width * 0.76, plateY + plateH], [width * 0.24, plateY + plateH], [width * 0.2, plateY + plateH / 2]]);
        p.relief(plate, p.linear(0, plateY, 0, plateY + plateH, ["#1ea474", "#06402a"]), { depth: 1.5, dropBlur: 6 });
        p.stroke(plate, p.gold(plateY, plateY + plateH), 2.5);
        [[width * 0.2, plateY + plateH / 2], [width * 0.8, plateY + plateH / 2]].forEach(([x, y]) => p.gem(circlePath(x, y, plateH * 0.28), x, y, plateH * 0.28, RUBY_GEM));
        ctx.save();
        ctx.font = `700 ${plateH * 0.62}px ${UI_FONT}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        const letters = "DE JADE".split("");
        const spacing = plateH * 0.66;
        const start = width / 2 - ((letters.length - 1) * spacing) / 2;
        ctx.fillStyle = p.linear(0, plateY, 0, plateY + plateH, ["#ffffff", "#fff0b8", "#ffcf5a"]);
        p.shadow("rgba(255,200,80,0.8)", 8, 0, 0);
        letters.forEach((letter, index) => ctx.fillText(letter, start + index * spacing, plateY + plateH * 0.54));
        ctx.restore();
        p.sparkle(width * 0.3, height * 0.14, height * 0.06);
        p.sparkle(width * 0.68, height * 0.12, height * 0.045);
        p.sparkle(width * 0.62, height * 0.66, height * 0.03);
        return element;
    }

    // Ripple ring on the pond surface (white, tinted and scaled in game).
    function drawRipple(size) {
        const { element, p } = surface(size, size);
        p.stroke(ellipsePath(50, 50, 44, 44), "rgba(255,255,255,0.8)", 2.4);
        p.stroke(ellipsePath(50, 50, 36, 36), "rgba(255,255,255,0.35)", 1.4);
        return element;
    }


    // ------------------------------------------------------------ effect textures

    function drawGlow(size) {
        const element = canvas(size, size);
        const ctx = element.getContext("2d", CONTEXT_OPTIONS);
        const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
        gradient.addColorStop(0, "rgba(255,255,255,1)");
        gradient.addColorStop(0.35, "rgba(255,255,255,0.45)");
        gradient.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, size, size);
        return element;
    }

    function drawSpark(size) {
        const { element, p } = surface(size, size);
        p.glow(50, 50, 24, "rgba(255,255,255,0.9)");
        const path = new Path2D();
        for (let i = 0; i < 8; i += 1) {
            const radius = i % 2 ? 8 : 48;
            const angle = (Math.PI / 4) * i - Math.PI / 2;
            const x = 50 + Math.cos(angle) * radius;
            const y = 50 + Math.sin(angle) * radius;
            if (i) path.lineTo(x, y); else path.moveTo(x, y);
        }
        path.closePath();
        p.fill(path, "#ffffff");
        return element;
    }

    function drawCoin(size) {
        const { element, p } = surface(size, size);
        const disc = circlePath(50, 50, 46);
        p.relief(disc, p.gold(4, 96), { depth: 3, dropBlur: 3, dropY: 2 });
        p.stroke(circlePath(50, 50, 38), "rgba(90,40,2,0.8)", 2.4);
        p.stroke(circlePath(50, 51.5, 38), "rgba(255,240,190,0.6)", 1.2);
        // A cash coin: square hole and four engraved characters' worth of ticks.
        const hole = roundRectPath(39, 39, 22, 22, 2);
        p.relief(roundRectPath(35, 35, 30, 30, 3), p.gold(34, 66), { depth: 1.6, drop: false, stroke: "rgba(90,40,2,0.7)", strokeWidth: 1.2 });
        p.fill(hole, "rgba(40,16,0,0.9)");
        p.innerShadow(hole, "rgba(0,0,0,0.9)", 3, 1, 1.4);
        [[50, 22], [50, 78], [22, 50], [78, 50]].forEach(([x, y]) => {
            p.stroke(linePath([[x - 5, y - 3], [x + 5, y - 3]]), "rgba(90,40,2,0.75)", 2);
            p.stroke(linePath([[x, y - 6], [x, y + 6]]), "rgba(90,40,2,0.75)", 2);
            p.stroke(linePath([[x - 4, y + 4], [x + 4, y + 4]]), "rgba(90,40,2,0.75)", 2);
        });
        p.fill(ellipsePath(34, 28, 16, 8, -0.6), "rgba(255,255,255,0.55)");
        return element;
    }

    function drawRays(size) {
        const element = canvas(size, size);
        const ctx = element.getContext("2d", CONTEXT_OPTIONS);
        const c = size / 2;
        ctx.translate(c, c);
        for (let i = 0; i < 20; i += 1) {
            ctx.rotate(TAU / 20);
            const gradient = ctx.createLinearGradient(0, 0, 0, -c);
            gradient.addColorStop(0, "rgba(255,255,255,0.9)");
            gradient.addColorStop(1, "rgba(255,255,255,0)");
            ctx.fillStyle = gradient;
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(-c * (i % 2 ? 0.07 : 0.11), -c);
            ctx.lineTo(c * (i % 2 ? 0.07 : 0.11), -c);
            ctx.closePath();
            ctx.fill();
        }
        return element;
    }

    function drawShine(width, height) {
        const element = canvas(width, height);
        const ctx = element.getContext("2d", CONTEXT_OPTIONS);
        const gradient = ctx.createLinearGradient(0, 0, width, 0);
        gradient.addColorStop(0, "rgba(255,255,255,0)");
        gradient.addColorStop(0.5, "rgba(255,255,255,0.85)");
        gradient.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, width, height);
        return element;
    }

    function drawBeam(width, height) {
        const element = canvas(width, height);
        const ctx = element.getContext("2d", CONTEXT_OPTIONS);
        const vertical = ctx.createLinearGradient(0, 0, 0, height);
        vertical.addColorStop(0, "rgba(255,255,255,0)");
        vertical.addColorStop(0.75, "rgba(255,255,255,0.8)");
        vertical.addColorStop(1, "rgba(255,255,255,1)");
        ctx.fillStyle = vertical;
        ctx.fillRect(0, 0, width, height);
        ctx.globalCompositeOperation = "destination-in";
        const horizontal = ctx.createLinearGradient(0, 0, width, 0);
        horizontal.addColorStop(0, "rgba(0,0,0,0)");
        horizontal.addColorStop(0.5, "rgba(0,0,0,1)");
        horizontal.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = horizontal;
        ctx.fillRect(0, 0, width, height);
        return element;
    }

    function drawRune(size) {
        const { element, p } = surface(size, size);
        p.stroke(circlePath(50, 50, 30), "#ffffff", 2.4);
        p.stroke(circlePath(50, 50, 22), "rgba(255,255,255,0.6)", 1);
        p.stroke(polyPath([[50, 30], [66, 50], [50, 70], [34, 50]]), "#ffffff", 2.2);
        p.stroke(linePath([[50, 38], [50, 62]]), "#ffffff", 2);
        p.stroke(linePath([[42, 50], [58, 50]]), "#ffffff", 2);
        [0, 1, 2, 3].forEach((i) => {
            const angle = (TAU * i) / 4 + Math.PI / 4;
            p.fill(circlePath(50 + Math.cos(angle) * 37, 50 + Math.sin(angle) * 37, 2.4), "#ffffff");
        });
        return element;
    }

    function drawRibbonBackdrop(width, height) {
        const element = canvas(width, height);
        const ctx = element.getContext("2d", CONTEXT_OPTIONS);
        const fade = ctx.createLinearGradient(0, 0, width, 0);
        fade.addColorStop(0, "rgba(2,16,14,0)");
        fade.addColorStop(0.2, "rgba(2,16,14,0.85)");
        fade.addColorStop(0.8, "rgba(2,16,14,0.85)");
        fade.addColorStop(1, "rgba(2,16,14,0)");
        ctx.fillStyle = fade;
        ctx.fillRect(0, 6, width, height - 12);
        const line = ctx.createLinearGradient(0, 0, width, 0);
        line.addColorStop(0, "rgba(255,210,77,0)");
        line.addColorStop(0.5, "rgba(255,226,140,1)");
        line.addColorStop(1, "rgba(255,210,77,0)");
        ctx.fillStyle = line;
        ctx.fillRect(0, 4, width, 2.5);
        ctx.fillRect(0, height - 6.5, width, 2.5);
        return element;
    }

    function drawDivider(width, height) {
        const element = canvas(width, height);
        const ctx = element.getContext("2d", CONTEXT_OPTIONS);
        const gradient = ctx.createLinearGradient(0, 0, 0, height);
        gradient.addColorStop(0, "rgba(255,210,77,0)");
        gradient.addColorStop(0.5, "rgba(255,226,140,0.55)");
        gradient.addColorStop(1, "rgba(255,210,77,0)");
        ctx.fillStyle = gradient;
        ctx.fillRect(width / 2 - 1, 0, 2, height);
        return element;
    }

    // Reel strips: each reel is a lit drum, brighter in the middle and darker
    // towards its edges, over a faint engraved lattice.
    function drawReelBack(width, height, reels) {
        const element = canvas(width, height);
        const ctx = element.getContext("2d", CONTEXT_OPTIONS);
        const p = painter(ctx, 1);
        const column = width / reels;
        for (let i = 0; i < reels; i += 1) {
            const x = i * column;
            ctx.fillStyle = p.linear(x, 0, x + column, 0, [[0, "#021210"], [0.16, "#06302a"], [0.5, "#0c4a40"], [0.84, "#06302a"], [1, "#021210"]]);
            ctx.fillRect(x, 0, column, height);
        }
        ctx.save();
        ctx.globalAlpha = 0.06;
        ctx.strokeStyle = "#a8ffe0";
        ctx.lineWidth = 1;
        for (let d = -height; d < width; d += 32) {
            ctx.beginPath();
            ctx.moveTo(d, 0);
            ctx.lineTo(d + height, height);
            ctx.moveTo(d + height, 0);
            ctx.lineTo(d, height);
            ctx.stroke();
        }
        ctx.restore();
        ctx.fillStyle = p.radial(width / 2, height / 2, width * 0.6, ["rgba(60,230,180,0.14)", "rgba(0,0,0,0)"]);
        ctx.fillRect(0, 0, width, height);
        return element;
    }

    // Drum curvature over the symbols, and a soft reflection on the glass.
    function drawReelShade(width, height) {
        const element = canvas(width, height);
        const ctx = element.getContext("2d", CONTEXT_OPTIONS);
        const p = painter(ctx, 1);
        ctx.fillStyle = p.linear(0, 0, 0, height, [[0, "rgba(0,6,6,0.72)"], [0.1, "rgba(0,6,6,0.28)"], [0.22, "rgba(0,6,6,0)"],
            [0.78, "rgba(0,6,6,0)"], [0.9, "rgba(0,6,6,0.28)"], [1, "rgba(0,6,6,0.72)"]]);
        ctx.fillRect(0, 0, width, height);
        ctx.fillStyle = p.linear(0, 0, width * 0.32, height, [[0, "rgba(255,255,255,0.09)"], [0.42, "rgba(255,255,255,0.025)"], [0.43, "rgba(255,255,255,0)"], [1, "rgba(255,255,255,0)"]]);
        ctx.fillRect(0, 0, width, height);
        return element;
    }

    function createArt() {
        const symbols = {};
        Object.keys(SYMBOL_ART).forEach((id) => { symbols[id] = drawSymbol(id, SYMBOL_SIZE); });
        const orbHalo = drawOrbHalo(SYMBOL_SIZE);
        const coins = {};
        ["gold", "jade", "red", "blue", "jackpot"].forEach((kind) => { coins[kind] = drawCoinCore(kind, SYMBOL_SIZE); });
        const pots = {};
        const heaps = {};
        ["jade", "red", "blue"].forEach((kind) => {
            pots[kind] = drawPotBody(kind, 280);
            heaps[kind] = drawCoinHeap(kind, 280);
        });
        return {
            symbols,
            orbHalo,
            coins,
            coinPreview: composeOrb(orbHalo, coins.gold, "#ffc040"),
            coinPreviewJackpot: composeOrb(orbHalo, coins.jackpot, "#c070ff"),
            multToken: drawMultToken(SYMBOL_SIZE),
            pots,
            heaps,
            seal: drawSeal,
            shard: drawShard(64),
            sky: drawSky("base", 1920, 1080),
            skyBonus: drawSky("bonus", 1920, 1080),
            landscape: drawLandscape(1920, 1080, "base"),
            landscapeBonus: drawLandscape(1920, 1080, "bonus"),
            mist: drawMist(1400, 300),
            pillar: drawPillar(400, 960),
            pillarPole: PILLAR_POLE,
            logo: drawLogo(960, 300),
            skyLantern: drawSkyLantern(100, 130),
            petal: drawPetal(48),
            pondKoi: { gold: drawPondKoi(400, 100, "gold"), kohaku: drawPondKoi(400, 100, "kohaku"), orange: drawPondKoi(400, 100, "orange") },
            ripple: drawRipple(128),
            glow: drawGlow(64),
            spark: drawSpark(64),
            coin: drawCoin(96),
            rays: drawRays(512),
            shine: drawShine(48, 240),
            beam: drawBeam(110, 520),
            rune: drawRune(128),
            ribbonBackdrop: drawRibbonBackdrop(760, 112),
            divider: drawDivider(8, 460),
            frame: drawFrame,
            plaque: drawPlaque,
            reelBack: drawReelBack,
            reelShade: drawReelShade,
        };
    }

    root.SlotArt = { createArt, SYMBOL_SIZE, DISPLAY_FONT, UI_FONT };
}(window));

