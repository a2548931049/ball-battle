/**
 * Canvas renderer. A pure reader of simulation state plus the effect pool —
 * it never writes back, so the same `draw()` serves the live preview and a
 * headless frame-by-frame render at any resolution.
 *
 * Simulation units are mapped onto the arena interior, so a 540x960 preview
 * and a 1080x1920 render show the identical fight at different pixel sizes.
 */

import { THEME, PLACEHOLDER_COLORS, layout } from './theme.js';
import { progress } from './fx.js';

export function createRenderer(canvas, options = {}) {
  const ctx = canvas.getContext('2d');

  const state = {
    theme: { ...THEME, ...options.theme },
    colors: options.colors || PLACEHOLDER_COLORS,
    labels: {
      title: '',
      caption: '',
      watermark: '',
      ...options.labels,
    },
    sprites: [null, null],
  };

  return {
    get labels() {
      return state.labels;
    },
    setLabels(labels) {
      Object.assign(state.labels, labels);
    },
    setColors(colors) {
      state.colors = colors;
    },
    /** Drop in cut-out PNGs later: an array of two HTMLImageElement, or nulls. */
    setSprites(sprites) {
      state.sprites = sprites;
    },
    draw(match, fx) {
      draw(ctx, canvas, match, fx, state);
    },
  };
}

function draw(ctx, canvas, match, fx, view) {
  const theme = view.theme;
  const L = layout(canvas.width, canvas.height);
  const arena = match.rules.arena;
  const unit = L.inner.w / arena.w;
  const toX = (x) => L.inner.x + x * unit;
  const toY = (y) => L.inner.y + y * unit;

  ctx.save();
  ctx.clearRect(0, 0, L.stage.w, L.stage.h);

  // Background and the two caption bands.
  ctx.fillStyle = theme.background;
  ctx.fillRect(0, 0, L.stage.w, L.stage.h);
  drawBandText(ctx, view.labels.title, L.titleBand, L.stage.w, theme);
  drawBandText(ctx, view.labels.caption, L.captionBand, L.stage.w, theme);

  // The arena box: a black frame around the playfield.
  ctx.fillStyle = theme.frame;
  ctx.fillRect(L.outer.x, L.outer.y, L.outer.w, L.outer.h);
  ctx.fillStyle = theme.arena;
  ctx.fillRect(L.inner.x, L.inner.y, L.inner.w, L.inner.h);

  // Everything that moves lives inside the arena, and shakes with it.
  ctx.save();
  ctx.beginPath();
  ctx.rect(L.inner.x, L.inner.y, L.inner.w, L.inner.h);
  ctx.clip();
  ctx.translate(fx.shakeX * unit, fx.shakeY * unit);

  if (view.labels.watermark) {
    drawWatermark(ctx, view.labels.watermark, L, theme);
  }

  // Shockwave rings sit behind the fighters, debris in front of them — sparks
  // drawn underneath are swallowed by the two bodies at the moment of impact,
  // which is exactly the frame they exist for.
  for (const ring of fx.rings) drawRing(ctx, ring, toX, toY, unit);

  // On a K.O. the arena dims — but the winner is redrawn over the dim, so the
  // frame that gets screenshotted has a bright winner, not a grey one.
  if (fx.ko) drawKoDim(ctx, fx.ko, L);

  for (const fighter of match.fighters) {
    const pop = fx.ko && fx.ko.winner === fighter.index ? winnerPop(fx.ko.t) : 1;
    drawFighter(ctx, fighter, match, view, toX, toY, unit, theme, pop);
  }
  for (const fighter of match.fighters) {
    if (fighter.hp <= 0) continue;
    drawHealthBadge(ctx, fighter, L, toX, toY, unit, theme);
  }

  for (const spark of fx.sparks) drawSpark(ctx, spark, toX, toY, unit);
  for (const popup of fx.popups) drawPopup(ctx, popup, toX, toY, unit, L, theme);

  if (fx.lastStand) drawLastStand(ctx, fx.lastStand, L, view, theme);
  if (fx.ko) drawKoText(ctx, fx.ko, match, L, view, theme);

  ctx.restore();

  if (fx.flash > 0.001) {
    ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(0.85, fx.flash)})`;
    ctx.fillRect(0, 0, L.stage.w, L.stage.h);
  }

  ctx.restore();
}

/* ------------------------------------------------------------- the pieces */

function drawFighter(ctx, fighter, match, view, toX, toY, unit, theme, pop = 1) {
  const size = fighter.size * unit;
  const half = size / 2;
  const dead = fighter.hp <= 0;
  const sprite = view.sprites[fighter.index];
  const palette = view.colors[fighter.index] || PLACEHOLDER_COLORS[fighter.index] || PLACEHOLDER_COLORS[0];

  ctx.save();
  ctx.translate(toX(fighter.x), toY(fighter.y));
  if (pop !== 1) ctx.scale(pop, pop);
  if (fighter.rotation) ctx.rotate(fighter.rotation);
  if (dead) ctx.globalAlpha = 0.22;

  if (sprite && sprite.complete && sprite.naturalWidth) {
    // Fit the artwork inside the hitbox square, preserving its aspect ratio.
    const scale = Math.min(size / sprite.naturalWidth, size / sprite.naturalHeight);
    const w = sprite.naturalWidth * scale;
    const h = sprite.naturalHeight * scale;
    ctx.drawImage(sprite, -w / 2, -h / 2, w, h);
  } else {
    roundRectPath(ctx, -half, -half, size, size, size * 0.16);
    ctx.fillStyle = palette.fill;
    ctx.fill();
    ctx.lineWidth = Math.max(2, size * 0.05);
    ctx.strokeStyle = palette.outline;
    ctx.stroke();

    outlinedText(ctx, fighter.name, 0, 0, {
      size: fitSize(ctx, fighter.name, size * 0.74, size * 0.2, theme),
      fill: '#ffffff',
      outline: palette.outline,
      outlineWidth: size * 0.022,
      theme,
    });
  }

  // Hit flash: a white wash over the whole body for a beat after taking damage.
  const flash = (fighter.flashUntil - match.time) / match.rules.flash;
  if (flash > 0) {
    ctx.globalAlpha = Math.min(1, flash) * 0.92;
    ctx.fillStyle = '#ffffff';
    if (sprite && sprite.complete && sprite.naturalWidth) {
      const scale = Math.min(size / sprite.naturalWidth, size / sprite.naturalHeight);
      const w = sprite.naturalWidth * scale;
      const h = sprite.naturalHeight * scale;
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillRect(-w / 2, -h / 2, w, h);
    } else {
      roundRectPath(ctx, -half, -half, size, size, size * 0.16);
      ctx.fill();
    }
  }

  ctx.restore();
}

/**
 * The health badge: a white cross above the head with the remaining HP in it.
 * Lifted straight from how the reference frame presents health — no bar, just
 * a big legible number that reads at phone size.
 */
function drawHealthBadge(ctx, fighter, L, toX, toY, unit, theme) {
  const bodySize = fighter.size * unit;
  const size = bodySize * 0.78;
  const half = size / 2;
  const thickness = size * 0.17;

  const cx = toX(fighter.x);
  let cy = toY(fighter.y) - bodySize / 2 - half - bodySize * 0.06;
  cy = Math.max(L.inner.y + half + 4, cy);

  ctx.save();
  ctx.translate(cx, cy);

  ctx.beginPath();
  ctx.moveTo(-thickness, -half);
  ctx.lineTo(thickness, -half);
  ctx.lineTo(thickness, -thickness);
  ctx.lineTo(half, -thickness);
  ctx.lineTo(half, thickness);
  ctx.lineTo(thickness, thickness);
  ctx.lineTo(thickness, half);
  ctx.lineTo(-thickness, half);
  ctx.lineTo(-thickness, thickness);
  ctx.lineTo(-half, thickness);
  ctx.lineTo(-half, -thickness);
  ctx.lineTo(-thickness, -thickness);
  ctx.closePath();

  ctx.fillStyle = theme.badgeFill;
  ctx.fill();
  ctx.lineWidth = Math.max(1, size * 0.02);
  ctx.strokeStyle = theme.badgeOutline;
  ctx.stroke();

  const label = String(fighter.hp);
  ctx.fillStyle = theme.badgeText;
  ctx.font = `700 ${fitSize(ctx, label, size * 0.86, size * 0.27, theme)}px ${theme.fontStack}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 0, size * 0.02);

  ctx.restore();
}

function drawPopup(ctx, popup, toX, toY, unit, L, theme) {
  const p = progress(popup);
  const pop = p < 0.12 ? 1.45 - (p / 0.12) * 0.45 : 1;
  // Keep the number inside the frame — a damage number clipped by the arena
  // edge is the one thing on screen the viewer is actually reading.
  const margin = L.stage.w * 0.075;
  const px = clamp(toX(popup.x), L.inner.x + margin, L.inner.x + L.inner.w - margin);

  ctx.save();
  ctx.globalAlpha = p < 0.7 ? 1 : 1 - (p - 0.7) / 0.3;
  outlinedText(ctx, popup.text, px, toY(popup.y), {
    size: L.stage.w * 0.062 * popup.scale * pop,
    fill: popup.color,
    outline: theme.textOutline,
    outlineWidth: L.stage.w * 0.011,
    theme,
    weight: 900,
  });
  ctx.restore();
}

function drawRing(ctx, ring, toX, toY, unit) {
  const p = progress(ring);
  const radius = (ring.from + (ring.to - ring.from) * easeOut(p)) * unit;
  ctx.save();
  ctx.globalAlpha = (1 - p) * 0.95;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(2, (1 - p) * 16 * unit);
  ctx.beginPath();
  ctx.arc(toX(ring.x), toY(ring.y), radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawSpark(ctx, spark, toX, toY, unit) {
  const p = progress(spark);
  const size = spark.size * unit * (1 - p * 0.6);
  ctx.save();
  ctx.globalAlpha = 1 - p;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(toX(spark.x) - size / 2, toY(spark.y) - size / 2, size, size);
  ctx.restore();
}

function drawWatermark(ctx, text, L, theme) {
  ctx.save();
  ctx.fillStyle = theme.watermark;
  ctx.font = `800 ${L.stage.w * 0.062}px ${theme.fontStack}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, L.inner.x + L.inner.w / 2, L.inner.y + L.inner.h / 2);
  ctx.restore();
}

function drawLastStand(ctx, lastStand, L, view, theme) {
  const t = lastStand.t;
  const alpha = t < 0.12 ? t / 0.12 : t > 1.2 ? Math.max(0, 1 - (t - 1.2) / 0.4) : 1;
  const pop = t < 0.18 ? 1.6 - (t / 0.18) * 0.6 : 1;
  const palette = view.colors[lastStand.fighter] || PLACEHOLDER_COLORS[0];

  ctx.save();
  ctx.globalAlpha = alpha;
  outlinedText(ctx, 'LAST STAND', L.inner.x + L.inner.w / 2, L.inner.y + L.inner.h * 0.22, {
    size: L.stage.w * 0.085 * pop,
    fill: palette.fill,
    outline: '#ffffff',
    outlineWidth: L.stage.w * 0.009,
    theme,
  });
  ctx.restore();
}

function drawKoDim(ctx, ko, L) {
  ctx.save();
  ctx.globalAlpha = Math.min(0.38, ko.t * 1.8);
  ctx.fillStyle = '#000000';
  ctx.fillRect(L.inner.x, L.inner.y, L.inner.w, L.inner.h);
  ctx.restore();
}

/** A short scale-up on the surviving fighter the moment the match is called. */
function winnerPop(t) {
  if (t > 0.4) return 1;
  return 1 + 0.2 * (1 - easeOut(t / 0.4));
}

function drawKoText(ctx, ko, match, L, view, theme) {
  const t = ko.t;
  const cx = L.inner.x + L.inner.w / 2;
  const cy = L.inner.y + L.inner.h / 2;

  const stampPop = t < 0.22 ? 2.6 - easeOut(t / 0.22) * 1.6 : 1;
  outlinedText(ctx, ko.endedBy === 'timeout' ? 'TIME' : 'K.O.', cx, cy - L.inner.h * 0.07, {
    size: L.stage.w * 0.2 * stampPop,
    fill: theme.koStamp,
    outline: theme.koStampOutline,
    outlineWidth: L.stage.w * 0.014,
    theme,
  });

  if (t > 0.55) {
    const winner = ko.winner === null ? null : match.fighters[ko.winner];
    const text = winner ? `${winner.name.toUpperCase()} WINS` : 'DRAW';
    const palette = ko.winner === null ? { fill: '#ffffff' } : view.colors[ko.winner] || PLACEHOLDER_COLORS[0];
    const reveal = Math.min(1, (t - 0.55) / 0.2);
    ctx.save();
    ctx.globalAlpha = reveal;
    outlinedText(ctx, text, cx, cy + L.inner.h * 0.09, {
      size: fitSize(ctx, text, L.inner.w * 0.88, L.stage.w * 0.095, theme, 800),
      fill: palette.fill,
      outline: '#ffffff',
      outlineWidth: L.stage.w * 0.009,
      theme,
    });
    ctx.restore();
  }
}

/* ------------------------------------------------------------------ type */

function drawBandText(ctx, text, band, stageW, theme) {
  if (!text || band.h <= 0) return;
  const lines = String(text).split('\n').filter((line) => line.trim().length);
  if (!lines.length) return;

  const size = Math.min(stageW * 0.072, (band.h * 0.78) / lines.length);
  const lineHeight = size * 1.12;
  const top = band.y + band.h / 2 - ((lines.length - 1) * lineHeight) / 2;

  for (let i = 0; i < lines.length; i++) {
    outlinedText(ctx, lines[i], stageW / 2, top + i * lineHeight, {
      size: fitSize(ctx, lines[i], stageW * 0.9, size, theme, 800),
      fill: theme.text,
      outline: theme.textOutline,
      outlineWidth: stageW * 0.0085,
      theme,
      weight: 800,
    });
  }
}

function outlinedText(ctx, text, x, y, opts) {
  const { size, fill, outline, outlineWidth, theme, weight = 800 } = opts;
  ctx.save();
  ctx.font = `${weight} ${size}px ${theme.fontStack}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  if (outline && outlineWidth > 0) {
    ctx.lineWidth = outlineWidth;
    ctx.strokeStyle = outline;
    ctx.strokeText(text, x, y);
  }
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
  ctx.restore();
}

/** Shrink a font size until the string fits the width it is given. */
function fitSize(ctx, text, maxWidth, size, theme, weight = 700) {
  if (!text) return size;
  ctx.save();
  ctx.font = `${weight} ${size}px ${theme.fontStack}`;
  const width = ctx.measureText(text).width;
  ctx.restore();
  return width <= maxWidth ? size : Math.max(4, (size * maxWidth) / width);
}

/* ----------------------------------------------------------------- maths */

function roundRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function easeOut(t) {
  return 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}
