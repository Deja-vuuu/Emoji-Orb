(() => {
  const EMOJIS = ['🐸','👹','🍑','🐶','🐱','🐹','🥶','🐻','🐼','🦊','😀','😂','🥹','😍','🤩','😎','🥳','😱','🤯','🥺','😡','🤢','👽','🤖','👾','🎃'];
  const SRC_SIZE = 1024;
  const FONT_SIZE = 920;
  const POWER = 2.0;
  const ANIM_DURATION = 600; // ms, flat → fisheye morph

  const canvas = document.getElementById('mainCanvas');
  const orbContainer = document.getElementById('orbContainer');
  const emojiTrack = document.getElementById('emojiTrack');

  // Cap at 2× DPR to keep per-frame pixel computation fast on mobile
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const CANVAS_PX = 280 * dpr;
  canvas.width = CANVAS_PX;
  canvas.height = CANVAS_PX;
  const ctx = canvas.getContext('2d');

  let currentEmoji = EMOJIS[0];
  let distortedCanvas = null;
  let animRafId = null;

  // ── Offscreen: render emoji to SRC_SIZE×SRC_SIZE ──────────────────────────
  function renderEmojiToOffscreen(emoji) {
    const off = document.createElement('canvas');
    off.width = SRC_SIZE;
    off.height = SRC_SIZE;
    const c = off.getContext('2d');
    c.clearRect(0, 0, SRC_SIZE, SRC_SIZE);
    c.font = `${FONT_SIZE}px "Apple Color Emoji", "Noto Color Emoji", "Segoe UI Emoji", serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(emoji, SRC_SIZE / 2, SRC_SIZE / 2 + 18);
    return c.getImageData(0, 0, SRC_SIZE, SRC_SIZE);
  }

  // ── Bilinear interpolation sample from ImageData ──────────────────────────
  function sampleBilinear(src, srcW, srcH, sx, sy) {
    const x0 = Math.floor(sx), y0 = Math.floor(sy);
    const x1 = x0 + 1, y1 = y0 + 1;
    const fx = sx - x0, fy = sy - y0;

    function px(xi, yi) {
      if (xi < 0 || xi >= srcW || yi < 0 || yi >= srcH) return [0,0,0,0];
      const i = (yi * srcW + xi) * 4;
      return [src[i], src[i+1], src[i+2], src[i+3]];
    }

    const c00 = px(x0, y0), c10 = px(x1, y0);
    const c01 = px(x0, y1), c11 = px(x1, y1);

    return [0,1,2,3].map(k =>
      c00[k] * (1-fx)*(1-fy) +
      c10[k] * fx*(1-fy) +
      c01[k] * (1-fx)*fy +
      c11[k] * fx*fy
    );
  }

  // ── Detect visual center of non-transparent pixels ───────────────────────
  function getVisualCenter(imageData) {
    const { data, width, height } = imageData;
    let sumX = 0, sumY = 0, count = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const a = data[(y * width + x) * 4 + 3];
        if (a > 16) { sumX += x; sumY += y; count++; }
      }
    }
    return count > 0
      ? { cx: sumX / count, cy: sumY / count }
      : { cx: width / 2, cy: height / 2 };
  }

  // ── Sphere distortion algorithm (power=1 → no distort, power=2 → full fisheye) ──
  function applySphereBulge(srcData, power, srcCx, srcCy) {
    const W = CANVAS_PX, H = CANVAS_PX;
    const out = ctx.createImageData(W, H);
    const dst = out.data;
    const src = srcData.data;

    const cx = W / 2, cy = H / 2;
    const radius = W / 2;
    const scale = SRC_SIZE / W;

    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const dx = x - cx, dy = y - cy;
        const nx = dx / radius, ny = dy / radius;
        const r = Math.sqrt(nx * nx + ny * ny);

        if (r > 1) continue;

        const theta = Math.atan2(ny, nx);
        const rSrc = Math.pow(r, power);

        // Sample relative to detected visual center instead of geometric center
        const sx = srcCx + rSrc * Math.cos(theta) * radius * scale;
        const sy = srcCy + rSrc * Math.sin(theta) * radius * scale;

        const [r_, g_, b_, a_] = sampleBilinear(src, SRC_SIZE, SRC_SIZE, sx, sy);

        const i = (y * W + x) * 4;
        dst[i]   = r_;
        dst[i+1] = g_;
        dst[i+2] = b_;
        dst[i+3] = a_;
      }
    }
    return out;
  }

  // ── Animate flat → fisheye ────────────────────────────────────────────────
  function animateDistortion(srcData) {
    cancelAnimationFrame(animRafId);
    const startTime = performance.now();
    const { cx: srcCx, cy: srcCy } = getVisualCenter(srcData);

    function frame(now) {
      const t = Math.min((now - startTime) / ANIM_DURATION, 1);
      // ease-out cubic: fast start, smooth finish
      const ease = 1 - Math.pow(1 - t, 3);
      const power = 1 + (POWER - 1) * ease;

      const distorted = applySphereBulge(srcData, power, srcCx, srcCy);
      ctx.clearRect(0, 0, CANVAS_PX, CANVAS_PX);
      ctx.putImageData(distorted, 0, 0);

      if (t < 1) {
        animRafId = requestAnimationFrame(frame);
      } else {
        // Cache final fully-distorted frame
        distortedCanvas = document.createElement('canvas');
        distortedCanvas.width = CANVAS_PX;
        distortedCanvas.height = CANVAS_PX;
        distortedCanvas.getContext('2d').drawImage(canvas, 0, 0);
        animRafId = null;
      }
    }

    animRafId = requestAnimationFrame(frame);
  }

  // ── Full distortion pipeline ──────────────────────────────────────────────
  function computeDistortion(emoji) {
    const srcData = renderEmojiToOffscreen(emoji);
    animateDistortion(srcData);
  }

  function stopAnimation() {
    cancelAnimationFrame(animRafId);
    animRafId = null;
  }

  // ── Emoji picker ──────────────────────────────────────────────────────────
  function buildPicker() {
    EMOJIS.forEach((em, idx) => {
      const item = document.createElement('div');
      item.className = 'emoji-item' + (idx === 0 ? ' selected' : '');
      item.textContent = em;
      item.dataset.emoji = em;
      item.addEventListener('click', () => switchEmoji(em, item));
      emojiTrack.appendChild(item);
    });
  }

  function switchEmoji(emoji, itemEl) {
    if (emoji === currentEmoji) return;
    currentEmoji = emoji;

    document.querySelectorAll('.emoji-item').forEach(el => el.classList.remove('selected'));
    itemEl.classList.add('selected');

    stopAnimation();
    orbContainer.classList.remove('switch-in');
    orbContainer.classList.add('switch-out');

    setTimeout(() => {
      orbContainer.classList.remove('switch-out');
      void orbContainer.offsetWidth;
      orbContainer.classList.add('switch-in');
      computeDistortion(emoji); // starts flat→fisheye morph
    }, 180);

    setTimeout(() => {
      orbContainer.classList.remove('switch-in');
    }, 180 + 320);
  }

  // ── Custom emoji input ────────────────────────────────────────────────────
  function applyCustomEmoji() {
    const input = document.getElementById('customEmojiInput');
    const emoji = input.value.trim();
    if (!emoji) return;

    currentEmoji = emoji;
    document.querySelectorAll('.emoji-item').forEach(el => el.classList.remove('selected'));

    stopAnimation();
    orbContainer.classList.remove('switch-in');
    orbContainer.classList.add('switch-out');

    setTimeout(() => {
      orbContainer.classList.remove('switch-out');
      void orbContainer.offsetWidth;
      orbContainer.classList.add('switch-in');
      computeDistortion(emoji);
    }, 180);

    setTimeout(() => {
      orbContainer.classList.remove('switch-in');
    }, 180 + 320);
  }

  // ── Init ──────────────────────────────────────────────────────────────────
  buildPicker();

  const customBtn = document.getElementById('customEmojiBtn');
  const customInput = document.getElementById('customEmojiInput');
  customBtn.addEventListener('click', applyCustomEmoji);
  customInput.addEventListener('keydown', e => { if (e.key === 'Enter') applyCustomEmoji(); });

  document.fonts.ready.then(() => {
    computeDistortion(currentEmoji);
  });
})();
