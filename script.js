(() => {
  const FRAME_COUNT = 269;
  const FRAME_PATH = (index) =>
    `frames/ezgif-frame-${String(index + 1).padStart(3, "0")}.jpg?v=2`;

  const canvas = document.getElementById("scroll-canvas");
  const ctx = canvas ? canvas.getContext("2d", { alpha: false }) : null;
  const progressBar = document.getElementById("scroll-progress-bar");
  const endFooter = document.getElementById("contact");

  const frames = new Array(FRAME_COUNT).fill(null);
  const loadingState = new Uint8Array(FRAME_COUNT); // 0 = idle, 1 = loading, 2 = ready

  let targetFrame = 0;
  let currentFrame = 0;
  let lastRenderedFrame = -1;
  let needsRedraw = true;
  let lastTimestamp = performance.now();

  let canvasWidth = 0;
  let canvasHeight = 0;

  function resizeCanvas() {
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.round(window.innerWidth * dpr);
    const height = Math.round(window.innerHeight * dpr);

    if (width !== canvasWidth || height !== canvasHeight) {
      canvasWidth = width;
      canvasHeight = height;
      canvas.width = width;
      canvas.height = height;
      updateTargetFromScroll();
      needsRedraw = true;
    }
  }

  function getScrollProgress() {
    const endBottom = endFooter
      ? endFooter.offsetTop + endFooter.offsetHeight
      : document.documentElement.scrollHeight;
    const maxScroll = endBottom - window.innerHeight;
    if (maxScroll <= 0) return 0;
    return Math.min(1, Math.max(0, window.scrollY / maxScroll));
  }

  function updateTargetFromScroll() {
    const progress = getScrollProgress();
    targetFrame = progress * (FRAME_COUNT - 1);
    if (progressBar) {
      progressBar.style.width = `${(progress * 100).toFixed(2)}%`;
    }
  }

  function getNearestReadyFrame(index) {
    if (frames[index]) return frames[index];
    for (let offset = 1; offset < FRAME_COUNT; offset++) {
      if (index - offset >= 0 && frames[index - offset]) {
        return frames[index - offset];
      }
      if (index + offset < FRAME_COUNT && frames[index + offset]) {
        return frames[index + offset];
      }
    }
    return null;
  }

  function drawCover(image, alpha = 1) {
    const iw = image.width || image.naturalWidth;
    const ih = image.height || image.naturalHeight;
    if (!iw || !ih) return;

    const scale = Math.max(canvasWidth / iw, canvasHeight / ih);
    const drawW = iw * scale;
    const drawH = ih * scale;
    const dx = (canvasWidth - drawW) * 0.5;
    const dy = (canvasHeight - drawH) * 0.5;

    ctx.globalAlpha = alpha;
    ctx.drawImage(image, dx, dy, drawW, drawH);
  }

  function renderFrame(frameValue) {
    if (!ctx) return false;
    const lowerIndex = Math.max(0, Math.min(FRAME_COUNT - 1, Math.floor(frameValue)));
    const upperIndex = Math.min(FRAME_COUNT - 1, lowerIndex + 1);
    const frac = frameValue - lowerIndex;

    const lowerImg = getNearestReadyFrame(lowerIndex);
    if (!lowerImg) return false;

    const upperImg = frames[upperIndex];
    const shouldBlend =
      upperImg &&
      lowerIndex !== upperIndex &&
      frac > 0.02 &&
      frac < 0.98 &&
      Math.abs(targetFrame - currentFrame) > 0.005;

    if (shouldBlend) {
      drawCover(lowerImg, 1);
      drawCover(upperImg, frac);
      ctx.globalAlpha = 1;
    } else {
      const crispIndex = Math.max(
        0,
        Math.min(FRAME_COUNT - 1, Math.round(frameValue))
      );
      const crispImg = getNearestReadyFrame(crispIndex);
      if (!crispImg) return false;
      drawCover(crispImg, 1);
    }

    return true;
  }

  async function loadSingleFrame(index) {
    if (loadingState[index] !== 0) return;
    loadingState[index] = 1;

    const url = FRAME_PATH(index);
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const blob = await response.blob();
      const bitmap = await createImageBitmap(blob);
      frames[index] = bitmap;
      loadingState[index] = 2;
      if (Math.abs(index - currentFrame) < 2 || lastRenderedFrame === -1) {
        needsRedraw = true;
      }
    } catch {
      const img = new Image();
      img.decoding = "async";
      img.src = url;
      try {
        await img.decode();
        frames[index] = img;
        loadingState[index] = 2;
        if (Math.abs(index - currentFrame) < 2 || lastRenderedFrame === -1) {
          needsRedraw = true;
        }
      } catch {
        loadingState[index] = 0;
      }
    }
  }

  function pickNextFrameToLoad() {
    const center = Math.round(targetFrame);
    for (let offset = 0; offset < FRAME_COUNT; offset++) {
      const forward = center + offset;
      if (forward < FRAME_COUNT && loadingState[forward] === 0) {
        return forward;
      }
      const backward = center - offset;
      if (backward >= 0 && loadingState[backward] === 0) {
        return backward;
      }
    }
    return -1;
  }

  async function preloadAllFrames() {
    const initialIndex = Math.max(
      0,
      Math.min(FRAME_COUNT - 1, Math.round(targetFrame))
    );
    await loadSingleFrame(initialIndex);
    needsRedraw = true;

    const CONCURRENCY = 8;
    async function worker() {
      while (true) {
        const nextIndex = pickNextFrameToLoad();
        if (nextIndex === -1) return;
        await loadSingleFrame(nextIndex);
      }
    }

    const workers = Array.from({ length: CONCURRENCY }, () => worker());
    await Promise.all(workers);
  }

  function initSectionReveals() {
    const revealItems = document.querySelectorAll(".reveal");
    if (!("IntersectionObserver" in window)) {
      revealItems.forEach((el) => el.classList.add("is-visible"));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
          }
        });
      },
      { threshold: 0.12 }
    );

    revealItems.forEach((el) => observer.observe(el));
  }

  function initPillarShowcase() {
    const cards = Array.from(document.querySelectorAll(".pillar-card"));
    if (!cards.length) return;

    let activeIndex = 0;
    const setActive = (index) => {
      activeIndex = (index + cards.length) % cards.length;
      cards.forEach((card, i) => {
        card.classList.toggle("is-active", i === activeIndex);
      });
    };

    cards.forEach((card, i) => {
      card.addEventListener("click", () => setActive(i));
    });

    const prevBtn = document.getElementById("pillar-prev");
    const nextBtn = document.getElementById("pillar-next");
    if (prevBtn) prevBtn.addEventListener("click", () => setActive(activeIndex - 1));
    if (nextBtn) nextBtn.addEventListener("click", () => setActive(activeIndex + 1));
  }

  function initCertificateModal() {
    const modal = document.getElementById("cert-modal");
    const modalImg = document.getElementById("cert-modal-img");
    const modalTitle = document.getElementById("cert-modal-title");
    const triggers = document.querySelectorAll(".cert-trigger");
    if (!modal || !modalImg || !modalTitle || !triggers.length) return;

    let lastTrigger = null;

    const closeModal = () => {
      modal.hidden = true;
      modalImg.removeAttribute("src");
      modalImg.alt = "";
      document.body.style.overflow = "";
      if (lastTrigger) {
        lastTrigger.focus();
        lastTrigger = null;
      }
    };

    const openModal = (trigger) => {
      const src = trigger.getAttribute("data-cert-src");
      const title = trigger.getAttribute("data-cert-title") || "Certificate";
      if (!src) return;
      lastTrigger = trigger;
      modalTitle.textContent = title;
      modalImg.src = src;
      modalImg.alt = title;
      modal.hidden = false;
      document.body.style.overflow = "hidden";
    };

    triggers.forEach((btn) => {
      btn.addEventListener("click", () => openModal(btn));
    });

    modal.querySelectorAll("[data-cert-close]").forEach((el) => {
      el.addEventListener("click", closeModal);
    });

    window.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !modal.hidden) {
        closeModal();
      }
    });
  }

  function animate(now) {
    const dt = Math.min(0.05, (now - lastTimestamp) / 1000);
    lastTimestamp = now;

    const diff = targetFrame - currentFrame;
    if (Math.abs(diff) > 0.001) {
      const smoothing = 1 - Math.exp(-14 * dt);
      currentFrame += diff * smoothing;
      needsRedraw = true;
    } else if (currentFrame !== targetFrame) {
      currentFrame = targetFrame;
      needsRedraw = true;
    }

    if (needsRedraw || Math.abs(currentFrame - lastRenderedFrame) > 0.0005) {
      if (renderFrame(currentFrame)) {
        lastRenderedFrame = currentFrame;
        needsRedraw = false;
      }
    }

    requestAnimationFrame(animate);
  }

  window.addEventListener("scroll", updateTargetFromScroll, { passive: true });
  initSectionReveals();
  initPillarShowcase();
  initCertificateModal();
  updateTargetFromScroll();

  if (canvas && ctx) {
    window.addEventListener("resize", resizeCanvas, { passive: true });
    resizeCanvas();
    currentFrame = targetFrame;
    preloadAllFrames();
    requestAnimationFrame(animate);
  }
})();
