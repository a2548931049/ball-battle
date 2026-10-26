/**
 * Look of the stage: colours, layout proportions, type.
 *
 * Colours are sampled from the reference frame the project started with:
 * the arena blue is #0b8fd1 and the frame is pure black.
 */

export const THEME = {
  background: '#0b8fd1',
  arena: '#0b8fd1', // the reference frame uses the same blue inside and outside the box
  frame: '#000000',
  text: '#ffffff',
  textOutline: '#0a2233',
  badgeFill: '#ffffff',
  badgeText: '#4a4a4a',
  badgeOutline: '#0a2233',
  watermark: 'rgba(255, 255, 255, 0.28)',
  koStamp: '#ffffff',
  koStampOutline: '#111111',
  toastFill: 'rgba(28, 34, 42, 0.92)',
  toastText: '#ffffff',
  toastAccent: '#7fd0ff',
  stoneFill: '#d9dde2',
  stoneShade: '#aab2bb',
  stoneText: '#3a424b',
  /**
   * Arial Black has no CJK glyphs, so a Chinese caption falls through to
   * whatever the machine happens to have. That is not only a look problem:
   * `fitSize` picks a font size from `measureText`, so a different fallback
   * produces a different size and different line breaks — the preview and a
   * headless render would disagree. Name the CJK faces explicitly, heaviest
   * first, and ship a webfont if this ever needs to be exact across machines.
   */
  fontStack:
    '"Arial Black", "Helvetica Neue", Helvetica, Arial, ' +
    '"PingFang SC", "Hiragino Sans GB", "Source Han Sans SC", "Noto Sans CJK SC", ' +
    '"Microsoft YaHei", "WenQuanYi Micro Hei", sans-serif',
};

/** Two placeholder fighters. Readable on the blue, and replaced by cut-out PNGs later. */
export const PLACEHOLDER_COLORS = [
  { fill: '#f0522e', outline: '#5a1405' },
  { fill: '#f7d231', outline: '#6b5406' },
];

/**
 * Stage geometry, derived from the reference frame.
 *
 * Measured off the reference: the arena is a near-square box spanning the full
 * width, with a black border roughly 2.2% of the stage width, and equal blue
 * bands above (title) and below (caption). At 1080x1920 that lands on a 1080px
 * square from y=420 to y=1500, which is what this returns.
 */
export function layout(stageW, stageH) {
  const outer = { x: 0, y: Math.round((stageH - stageW) / 2), w: stageW, h: stageW };
  const border = Math.max(2, Math.round(stageW * 0.0222));
  const inner = {
    x: outer.x + border,
    y: outer.y + border,
    w: outer.w - border * 2,
    h: outer.h - border * 2,
  };
  return {
    stage: { w: stageW, h: stageH },
    outer,
    border,
    inner,
    titleBand: { x: 0, y: 0, w: stageW, h: outer.y },
    captionBand: { x: 0, y: outer.y + outer.h, w: stageW, h: stageH - (outer.y + outer.h) },
    /** One stage pixel per simulation unit, for scaling sizes into the arena. */
    unit: inner.w / 1000,
  };
}
