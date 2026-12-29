/* ============================================================================
   Cosmos — Astrology / Universe background powered by GSAP
   Layers: nebula glow · rotating star field (canvas) · constellations (SVG draw)
           · zodiac wheel (SVG) · shooting stars · crescent moon · mouse parallax
   Usage: <script src="/cosmos.js" data-mode="full|subtle"></script>
   ========================================================================== */
(function () {
  if (window.__cosmosInit) return;
  window.__cosmosInit = true;

  var scriptEl = document.currentScript;
  var MODE = (scriptEl && scriptEl.dataset.mode) || 'full';
  var SUBTLE = MODE === 'subtle';
  var REDUCE = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var HAS_GSAP = typeof window.gsap !== 'undefined';
  var SVGNS = 'http://www.w3.org/2000/svg';

  function el(tag, css, parent) {
    var n = document.createElement(tag);
    if (css) n.style.cssText = css;
    if (parent) parent.appendChild(n);
    return n;
  }
  function svg(tag, attrs, parent) {
    var n = document.createElementNS(SVGNS, tag);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }
  function rand(a, b) { return a + Math.random() * (b - a); }

  /* ---------- Root ---------- */
  var root = el('div',
    'position:fixed;inset:0;z-index:0;pointer-events:none;overflow:hidden;' +
    'background:radial-gradient(ellipse 120% 90% at 50% 110%, #07070c 0%, #020203 55%, #000 100%);');
  root.id = 'cosmos';
  document.body.insertBefore(root, document.body.firstChild);

  /* ---------- Nebula glows ---------- */
  var nebulaWrap = el('div', 'position:absolute;inset:-10%;', root);
  var nebulae = [
    { c: 'rgba(212,175,55,0.10)', x: '18%', y: '22%', s: '46vmax' },
    { c: 'rgba(110,86,200,0.10)', x: '82%', y: '30%', s: '52vmax' },
    { c: 'rgba(40,90,170,0.08)', x: '55%', y: '88%', s: '50vmax' },
  ].map(function (n) {
    var d = el('div',
      'position:absolute;left:' + n.x + ';top:' + n.y + ';width:' + n.s + ';height:' + n.s +
      ';transform:translate(-50%,-50%);border-radius:50%;filter:blur(40px);' +
      'background:radial-gradient(circle,' + n.c + ' 0%,transparent 68%);' +
      'opacity:' + (SUBTLE ? 0.65 : 1), nebulaWrap);
    return d;
  });

  /* ---------- Star field (canvas, slow celestial rotation) ---------- */
  var canvas = el('canvas', 'position:absolute;inset:0;width:100%;height:100%;', root);
  var ctx = canvas.getContext('2d');
  var W = 0, H = 0, DPR = SUBTLE ? 1 : Math.min(window.devicePixelRatio || 1, 2), R = 0;
  var stars = [];
  var STAR_COUNT = SUBTLE ? 95 : 260;
  var TINTS = ['255,255,255', '255,244,214', '214,226,255', '243,217,139'];

  function resize() {
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = W * DPR; canvas.height = H * DPR;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    R = Math.sqrt(W * W + H * H) / 2;
  }
  function seedStars() {
    stars.length = 0;
    for (var i = 0; i < STAR_COUNT; i++) {
      var ang = Math.random() * Math.PI * 2;
      var dist = Math.sqrt(Math.random()) * R;
      stars.push({
        a: ang, d: dist,
        r: Math.random() < 0.08 ? rand(1.4, 2.1) : rand(0.35, 1.15),
        base: rand(0.35, 1),
        sp: rand(0.6, 2.2), ph: Math.random() * 6.28,
        t: TINTS[(Math.random() * TINTS.length) | 0],
      });
    }
  }
  resize(); seedStars();
  window.addEventListener('resize', function () { resize(); seedStars(); });

  var rot = 0, lastT = performance.now();
  var MIN_FRAME_MS = SUBTLE ? 50 : 16; // ~20fps in subtle admin mode to save GPU/CPU
  function drawStars(now) {
    if (document.hidden) return;
    if (now - lastT < MIN_FRAME_MS) return;
    var dt = Math.min(0.1, (now - lastT) / 1000);
    lastT = now;
    if (!REDUCE) rot += dt * 0.006;
    ctx.clearRect(0, 0, W, H);
    var cx = W * 0.5, cy = H * 0.42;
    var t = now / 1000;
    for (var i = 0; i < stars.length; i++) {
      var s = stars[i];
      var a = s.a + rot;
      var x = cx + Math.cos(a) * s.d;
      var y = cy + Math.sin(a) * s.d;
      if (x < -4 || x > W + 4 || y < -4 || y > H + 4) continue;
      var tw = REDUCE ? 1 : 0.55 + 0.45 * Math.sin(t * s.sp + s.ph);
      var alpha = s.base * tw * (SUBTLE ? 0.75 : 1);
      ctx.beginPath();
      ctx.fillStyle = 'rgba(' + s.t + ',' + alpha.toFixed(3) + ')';
      ctx.arc(x, y, s.r, 0, 6.2832);
      ctx.fill();
      if (s.r > 1.35) {
        ctx.fillStyle = 'rgba(' + s.t + ',' + (alpha * 0.14).toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(x, y, s.r * 4.2, 0, 6.2832); ctx.fill();
      }
    }
  }
  if (HAS_GSAP) {
    gsap.ticker.add(function () { drawStars(performance.now()); });
  } else {
    (function loop(n) { drawStars(n); requestAnimationFrame(loop); })(performance.now());
  }

  /* ---------- Constellations (SVG line-draw) ---------- */
  var cLayer = svg('svg', {
    viewBox: '0 0 100 100', preserveAspectRatio: 'xMidYMid slice',
    style: 'position:absolute;inset:0;width:100%;height:100%;opacity:' + (SUBTLE ? 0.5 : 0.85),
  }, root);
  var CONSTS = [
    { pts: [[8, 22], [14, 17], [21, 19], [27, 14], [34, 18], [37, 25], [30, 28]], ln: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 2]] },
    { pts: [[68, 72], [74, 79], [80, 71], [86, 80], [92, 73]], ln: [[0, 1], [1, 2], [2, 3], [3, 4]] },
    { pts: [[62, 12], [66, 21], [71, 16], [68, 29], [64, 35], [74, 37]], ln: [[0, 1], [1, 2], [1, 3], [3, 4], [3, 5]] },
    { pts: [[9, 70], [15, 63], [22, 72], [28, 65], [20, 84]], ln: [[0, 1], [1, 2], [2, 3], [2, 4]] },
  ];
  var cGroups = CONSTS.map(function (c) {
    var g = svg('g', { opacity: 0 }, cLayer);
    var lines = c.ln.map(function (pair) {
      var p0 = c.pts[pair[0]], p1 = c.pts[pair[1]];
      return svg('line', {
        x1: p0[0], y1: p0[1], x2: p1[0], y2: p1[1], pathLength: 1,
        stroke: 'rgba(243,217,139,0.55)', 'stroke-width': 0.9,
        'stroke-dasharray': 1, 'stroke-dashoffset': 1,
        'vector-effect': 'non-scaling-stroke', 'stroke-linecap': 'round',
      }, g);
    });
    var dots = c.pts.map(function (p) {
      var d = svg('circle', { cx: p[0], cy: p[1], r: 0.42, fill: '#fff4d6' }, g);
      d.style.transformOrigin = p[0] + 'px ' + p[1] + 'px';
      return d;
    });
    return { g: g, lines: lines, dots: dots };
  });

  /* ---------- Zodiac wheel (SVG) ---------- */
  var wheelSize = SUBTLE ? 'min(125vmin,1000px)' : 'min(112vmin,920px)';
  var wheelHost = el('div',
    'position:absolute;left:50%;top:' + (SUBTLE ? '46%' : '48%') + ';width:' + wheelSize + ';height:' + wheelSize +
    ';transform:translate(-50%,-50%);opacity:' + (SUBTLE ? 0.09 : 0.3) + ';', root);
  var wheel = svg('svg', { viewBox: '0 0 800 800', width: '100%', height: '100%' }, wheelHost);
  var GOLD = '#d4af37', GOLDL = '#f3d98b';

  var outer = svg('g', {}, wheel);
  svg('circle', { cx: 400, cy: 400, r: 392, fill: 'none', stroke: GOLD, 'stroke-width': 1.4 }, outer);
  svg('circle', { cx: 400, cy: 400, r: 372, fill: 'none', stroke: GOLD, 'stroke-width': 0.6, 'stroke-dasharray': '2 7' }, outer);
  for (var i = 0; i < 72; i++) {
    var a = (i / 72) * Math.PI * 2, major = i % 6 === 0;
    var r1 = 392, r2 = major ? 372 : 382;
    svg('line', {
      x1: 400 + Math.cos(a) * r1, y1: 400 + Math.sin(a) * r1,
      x2: 400 + Math.cos(a) * r2, y2: 400 + Math.sin(a) * r2,
      stroke: GOLD, 'stroke-width': major ? 1.4 : 0.7,
    }, outer);
  }

  var glyphRing = svg('g', {}, wheel);
  svg('circle', { cx: 400, cy: 400, r: 345, fill: 'none', stroke: GOLD, 'stroke-width': 0.8 }, glyphRing);
  svg('circle', { cx: 400, cy: 400, r: 292, fill: 'none', stroke: GOLD, 'stroke-width': 0.8 }, glyphRing);
  var ZODIAC = ['\u2648', '\u2649', '\u264A', '\u264B', '\u264C', '\u264D', '\u264E', '\u264F', '\u2650', '\u2651', '\u2652', '\u2653'];
  var glyphEls = ZODIAC.map(function (z, idx) {
    var ang = (idx / 12) * Math.PI * 2 - Math.PI / 2;
    var gx = 400 + Math.cos(ang) * 318, gy = 400 + Math.sin(ang) * 318;
    svg('line', {
      x1: 400 + Math.cos(ang - 0.2618) * 292, y1: 400 + Math.sin(ang - 0.2618) * 292,
      x2: 400 + Math.cos(ang - 0.2618) * 345, y2: 400 + Math.sin(ang - 0.2618) * 345,
      stroke: GOLD, 'stroke-width': 0.8,
    }, glyphRing);
    var t = svg('text', {
      x: gx, y: gy, 'text-anchor': 'middle', 'dominant-baseline': 'central',
      'font-size': 30, fill: GOLDL,
      style: 'font-family:"Segoe UI Symbol","Apple Symbols","Noto Sans Symbols 2",serif',
    }, glyphRing);
    t.textContent = z + '\uFE0E';
    return t;
  });

  var inner = svg('g', {}, wheel);
  svg('circle', { cx: 400, cy: 400, r: 250, fill: 'none', stroke: GOLD, 'stroke-width': 0.7, 'stroke-dasharray': '1 5' }, inner);
  function polyPts(n, rad, off) {
    var p = [];
    for (var k = 0; k < n; k++) {
      var an = off + (k / n) * Math.PI * 2;
      p.push((400 + Math.cos(an) * rad).toFixed(1) + ',' + (400 + Math.sin(an) * rad).toFixed(1));
    }
    return p.join(' ');
  }
  svg('polygon', { points: polyPts(3, 235, -Math.PI / 2), fill: 'none', stroke: GOLD, 'stroke-width': 0.9 }, inner);
  svg('polygon', { points: polyPts(3, 235, Math.PI / 2), fill: 'none', stroke: GOLD, 'stroke-width': 0.9 }, inner);
  svg('circle', { cx: 400, cy: 400, r: 170, fill: 'none', stroke: GOLD, 'stroke-width': 0.6 }, inner);
  svg('polygon', { points: polyPts(8, 150, 0), fill: 'none', stroke: GOLD, 'stroke-width': 0.6 }, inner);
  svg('polygon', { points: polyPts(8, 150, Math.PI / 8), fill: 'none', stroke: GOLD, 'stroke-width': 0.6 }, inner);

  var planets = svg('g', {}, wheel);
  svg('circle', { cx: 400, cy: 400, r: 205, fill: 'none', stroke: GOLD, 'stroke-width': 0.5, 'stroke-dasharray': '3 6' }, planets);
  [0, 1.9, 3.6, 5.0].forEach(function (ang, i) {
    svg('circle', {
      cx: 400 + Math.cos(ang) * 205, cy: 400 + Math.sin(ang) * 205,
      r: [6, 4.2, 5.2, 3.4][i], fill: i % 2 ? GOLDL : '#fff4d6',
    }, planets);
  });
  svg('circle', { cx: 400, cy: 400, r: 9, fill: GOLDL }, wheel);
  svg('circle', { cx: 400, cy: 400, r: 26, fill: 'none', stroke: GOLD, 'stroke-width': 1 }, wheel);

  /* ---------- Crescent moon ---------- */
  var moon = el('div',
    'position:absolute;right:' + (SUBTLE ? '5%' : '9%') + ';top:' + (SUBTLE ? '9%' : '12%') +
    ';width:' + (SUBTLE ? '46px' : '78px') + ';height:' + (SUBTLE ? '46px' : '78px') +
    ';border-radius:50%;box-shadow:inset ' + (SUBTLE ? '-9px' : '-16px') + ' ' + (SUBTLE ? '-3px' : '-5px') +
    ' 0 0 #f3e7c1, 0 0 ' + (SUBTLE ? '22px' : '42px') + ' rgba(243,231,193,0.28);opacity:' + (SUBTLE ? 0.6 : 0.9) + ';', root);

  /* ---------- Shooting stars ---------- */
  var shootLayer = el('div', 'position:absolute;inset:0;overflow:hidden;', root);
  function shoot() {
    if (REDUCE || document.hidden || !HAS_GSAP) { schedule(); return; }
    var len = rand(120, 220);
    var s = el('div',
      'position:absolute;left:0;top:0;width:' + len + 'px;height:1.6px;border-radius:2px;opacity:0;' +
      'background:linear-gradient(90deg,rgba(255,244,214,0),rgba(255,244,214,0.95));' +
      'box-shadow:0 0 8px rgba(255,244,214,0.7);transform-origin:100% 50%;', shootLayer);
    var sx = rand(W * 0.05, W * 0.85), sy = rand(-20, H * 0.35);
    var ang = rand(24, 40), dist = rand(W * 0.35, W * 0.6);
    var dx = Math.cos(ang * Math.PI / 180) * dist, dy = Math.sin(ang * Math.PI / 180) * dist;
    gsap.set(s, { x: sx, y: sy, rotation: ang });
    gsap.timeline({ onComplete: function () { s.remove(); schedule(); } })
      .to(s, { opacity: 1, duration: 0.12 })
      .to(s, { x: sx + dx, y: sy + dy, duration: rand(0.8, 1.3), ease: 'power2.in' }, 0)
      .to(s, { opacity: 0, duration: 0.35 }, '-=0.35');
  }
  function schedule() {
    if (HAS_GSAP) gsap.delayedCall(rand(SUBTLE ? 5 : 2.8, SUBTLE ? 11 : 7), shoot);
  }

  /* ---------- GSAP choreography ---------- */
  if (HAS_GSAP && !REDUCE) {
    gsap.from(root, { opacity: 0, duration: 1.6, ease: 'power2.out' });

    // Zodiac wheel rotation (counter-rotating rings)
    gsap.to(outer, { rotation: 360, svgOrigin: '400 400', duration: 260, repeat: -1, ease: 'none' });
    gsap.to(glyphRing, { rotation: -360, svgOrigin: '400 400', duration: 420, repeat: -1, ease: 'none' });
    gsap.to(inner, { rotation: 360, svgOrigin: '400 400', duration: 180, repeat: -1, ease: 'none' });
    gsap.to(planets, { rotation: -360, svgOrigin: '400 400', duration: 90, repeat: -1, ease: 'none' });

    // Glyph glow pulse (staggered around the ring)
    gsap.to(glyphEls, {
      opacity: 0.35, duration: 2.4, repeat: -1, yoyo: true, ease: 'sine.inOut',
      stagger: { each: 0.35, from: 'start' },
    });

    // Wheel breathing
    gsap.to(wheelHost, { scale: 1.035, duration: 9, repeat: -1, yoyo: true, ease: 'sine.inOut', transformOrigin: '50% 50%' });

    // Nebula drift
    nebulae.forEach(function (n, i) {
      gsap.to(n, {
        x: rand(-50, 50), y: rand(-40, 40), scale: rand(1.05, 1.25),
        duration: rand(14, 24), repeat: -1, yoyo: true, ease: 'sine.inOut', delay: i * 1.5,
      });
    });

    // Moon float
    gsap.to(moon, { y: 10, rotation: 6, duration: 7, repeat: -1, yoyo: true, ease: 'sine.inOut' });

    // Constellations: draw → hold → fade → repeat
    cGroups.forEach(function (c, i) {
      var tl = gsap.timeline({ repeat: -1, repeatDelay: rand(3, 8), delay: 1.2 + i * 2.1 });
      tl.set(c.lines, { strokeDashoffset: 1 })
        .set(c.dots, { scale: 0.4, opacity: 0.2, transformOrigin: '50% 50%' })
        .to(c.g, { opacity: 1, duration: 0.6 })
        .to(c.dots, { scale: 1.4, opacity: 1, duration: 0.5, stagger: 0.18, ease: 'back.out(2)' }, 0.2)
        .to(c.lines, { strokeDashoffset: 0, duration: 0.9, stagger: 0.35, ease: 'power1.inOut' }, 0.5)
        .to(c.dots, { scale: 1, duration: 1.8, yoyo: true, repeat: 1, ease: 'sine.inOut', stagger: 0.12 }, '>-0.2')
        .to(c.g, { opacity: 0, duration: 1.6, ease: 'power1.in' }, '+=1.4');
    });

    schedule(); schedule();

    // Mouse parallax (gentle)
    var qx = gsap.quickTo(wheelHost, 'x', { duration: 1.6, ease: 'power3.out' });
    var qy = gsap.quickTo(wheelHost, 'y', { duration: 1.6, ease: 'power3.out' });
    var nx = gsap.quickTo(nebulaWrap, 'x', { duration: 2.4, ease: 'power3.out' });
    var ny = gsap.quickTo(nebulaWrap, 'y', { duration: 2.4, ease: 'power3.out' });
    window.addEventListener('mousemove', function (e) {
      var px = e.clientX / window.innerWidth - 0.5, py = e.clientY / window.innerHeight - 0.5;
      qx(px * -26); qy(py * -20); nx(px * 34); ny(py * 26);
    });
  } else {
    cGroups.forEach(function (c) {
      c.g.setAttribute('opacity', 0.7);
      c.lines.forEach(function (l) { l.setAttribute('stroke-dashoffset', 0); });
    });
  }

  window.Cosmos = { root: root, mode: MODE };
})();
