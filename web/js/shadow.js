/*
 * Long shadows for canvas drawing. Every shape casts a solid shadow towards the bottom-right (45 degrees)
 * that runs off the edge of the window. Draw all shadows first (they only ever fall on the background),
 * then the shapes on top.
 *
 *   Shadow.view(len)            set by the shell: how far a shadow has to travel to leave the window
 *   Shadow.col                  shadow colour (Theme.p.long, or Theme.p.vlong over the pause veil)
 *   Shadow.rect / circle / poly / pill   (optional last argument: a shorter shadow length)
 */
(function (global) {
  'use strict';

  const S = { len: 3000, col: null };
  S.view = function (len) { S.len = len; };
  const col = function () { return S.col || Theme.p.long; };

  // Shadow of a convex polygon: the polygon swept along (len, len) = convex hull of the polygon and its copy.
  S.poly = function (ctx, pts, length) {
    const len = length || S.len;
    const all = pts.concat(pts.map(function (q) { return [q[0] + len, q[1] + len]; }));
    all.sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
    const cross = function (o, a, b) { return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); };
    const lower = [], upper = [];
    all.forEach(function (q) {
      while (lower.length > 1 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
      lower.push(q);
    });
    all.slice().reverse().forEach(function (q) {
      while (upper.length > 1 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
      upper.push(q);
    });
    const hull = lower.slice(0, -1).concat(upper.slice(0, -1));
    ctx.fillStyle = col();
    ctx.beginPath();
    hull.forEach(function (q, i) { if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); });
    ctx.closePath(); ctx.fill();
  };

  S.rect = function (ctx, x, y, w, h, length) { S.poly(ctx, [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], length); };

  S.circle = function (ctx, cx, cy, r, length) {
    const n = r * Math.SQRT1_2, len = length || S.len;
    ctx.fillStyle = col();
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.arc(cx + len, cy + len, r, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx + n, cy - n); ctx.lineTo(cx - n, cy + n);
    ctx.lineTo(cx - n + len, cy + n + len); ctx.lineTo(cx + n + len, cy - n + len);
    ctx.closePath(); ctx.fill();
  };

  S.pill = function (ctx, x, y, w, h, length) {
    const r = h / 2, pts = [];
    [[x + w - r, y + r, -90], [x + w - r, y + h - r, 0], [x + r, y + h - r, 90], [x + r, y + r, 180]].forEach(function (c) {
      for (let i = 0; i <= 8; i++) {
        const a = (c[2] + 90 * i / 8) * Math.PI / 180;
        pts.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]);
      }
    });
    S.poly(ctx, pts, length);
  };

  global.Shadow = S;
})(window);
