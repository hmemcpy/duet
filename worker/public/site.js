(function () {
  const reducedMotion =
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const pill = document.getElementById("coming-soon-pill");
  const pillRect = document.getElementById("pill-border-rect");

  async function desktopBrowser() {
    const { userAgent, userAgentData, brave } = navigator;
    if (userAgentData?.mobile || /Android|iPhone|iPad|iPod|Mobile/.test(userAgent))
      return null;

    const brands = userAgentData?.brands.map(({ brand }) => brand) ?? [];
    if (brands.includes("Brave")) return "Brave";
    try {
      if (await brave?.isBrave?.()) return "Brave";
    } catch {
      // Privacy settings may limit browser identification.
    }
    if (brands.includes("Google Chrome")) return "Chrome";
    if (brands.includes("Chromium") || /Chromium\/|Edg\/|OPR\//.test(userAgent))
      return "Chromium";
    return /Chrome\//.test(userAgent) ? "Chrome" : null;
  }

  desktopBrowser().then((browser) => {
    const icon = document.getElementById("browser-icon");
    const label = document.getElementById("browser-label");
    if (!icon || !label) return;
    if (browser) {
      icon.src = "/" + browser.toLowerCase() + ".png";
      icon.hidden = false;
      label.textContent = "Coming soon to " + browser;
    } else {
      label.textContent = "Use Chrome or Brave on desktop";
    }
    document.fonts.ready.then(() => sizePillBorder(!reducedMotion));
  });

  function sizePillBorder(animate) {
    if (!pill || !pillRect) return;
    const w = pill.offsetWidth;
    const h = pill.offsetHeight;
    const r = Math.min(30, h / 2);
    pillRect.setAttribute("width", Math.max(0, w - 1));
    pillRect.setAttribute("height", Math.max(0, h - 1));
    pillRect.setAttribute("rx", r);
    pillRect.setAttribute("ry", r);

    try {
      const len = pillRect.getTotalLength();
      if (animate && !reducedMotion) {
        pillRect.style.transition = "none";
        pillRect.style.strokeDasharray = len;
        pillRect.style.strokeDashoffset = len;
        pillRect.getBoundingClientRect();
        pillRect.style.transition =
          "stroke-dashoffset 900ms cubic-bezier(0.22, 1, 0.36, 1) 850ms";
        pillRect.style.strokeDashoffset = "0";
      } else {
        pillRect.style.transition = "none";
        pillRect.style.strokeDasharray = "none";
        pillRect.style.strokeDashoffset = "0";
      }
    } catch (e) {
      pillRect.style.strokeDasharray = "none";
    }
  }

  if (!reducedMotion) {
    document.documentElement.classList.add("js-motion");

    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        const heroTitle = document.querySelector(".hero-title");
        const nightImg = document.getElementById("night-img");
        if (heroTitle) heroTitle.classList.add("is-in");
        if (nightImg) nightImg.classList.add("is-in");
        if (pill) pill.classList.add("is-in");
      });
    });

    // Scroll reveals
    const revealEls = document.querySelectorAll("[data-reveal]");
    if ("IntersectionObserver" in window) {
      const io = new IntersectionObserver(
        function (entries) {
          entries.forEach(function (entry) {
            if (entry.isIntersecting) {
              entry.target.classList.add("is-in");
              io.unobserve(entry.target);
            }
          });
        },
        { threshold: 0.18, rootMargin: "0px 0px -40px 0px" },
      );
      revealEls.forEach(function (el) {
        io.observe(el);
      });
    } else {
      revealEls.forEach(function (el) {
        el.classList.add("is-in");
      });
    }
  }

  window.addEventListener("resize", function () {
    sizePillBorder(false);
  });

  const promo = document.querySelector("#promo");
  const video = promo.querySelector("video");
  document.querySelector("#watch").onclick = () => {
    promo.showModal();
    if (timer) pause();
    video.play().catch(() => {
      /* Native controls remain available. */
    });
  };
  const seek = promo.querySelector("#seek");
  const elapsed = promo.querySelector("#elapsed");
  const duration = promo.querySelector("#duration");
  const clock = (seconds) =>
    Math.floor(seconds / 60) +
    ":" +
    String(Math.floor(seconds % 60)).padStart(2, "0");
  let pointer = null;

  function showTime(seconds) {
    elapsed.textContent = clock(seconds);
    seek.setAttribute(
      "aria-valuetext",
      clock(seconds) + " of " + duration.textContent,
    );
  }
  function syncTimeline() {
    if (pointer !== null || seek.disabled) return;
    seek.value = String(video.currentTime);
    showTime(video.currentTime);
  }
  video.addEventListener("durationchange", () => {
    seek.disabled = !Number.isFinite(video.duration) || video.duration <= 0;
    if (seek.disabled) return;
    seek.max = String(video.duration);
    duration.textContent = clock(Math.round(video.duration));
    syncTimeline();
  });
  video.addEventListener("timeupdate", syncTimeline);
  video.addEventListener("seeked", syncTimeline);

  // A touch can update the range without firing change in mobile WebKit.
  // Take ownership of the gesture and seek just once when the finger lifts.
  function preview(event) {
    const { left, width } = seek.getBoundingClientRect();
    const fraction = Math.max(0, Math.min(1, (event.clientX - left) / width));
    seek.value = String(fraction * video.duration);
    showTime(seek.valueAsNumber);
  }
  function commitSeek() {
    pointer = null;
    video.currentTime = seek.valueAsNumber;
  }
  function resetTimeline() {
    pointer = null;
    syncTimeline();
  }
  seek.addEventListener("pointerdown", (event) => {
    if (seek.disabled || !event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    pointer = event.pointerId;
    seek.setPointerCapture(pointer);
    preview(event);
  });
  seek.addEventListener("pointermove", (event) => {
    if (event.pointerId === pointer) preview(event);
  });
  seek.addEventListener("pointerup", (event) => {
    if (event.pointerId !== pointer) return;
    preview(event);
    commitSeek();
  });
  seek.addEventListener("lostpointercapture", (event) => {
    if (event.pointerId === pointer) resetTimeline();
  });
  // Keep native keyboard and assistive technology controls working.
  seek.addEventListener("input", () => {
    if (pointer === null) commitSeek();
  });
  promo.onclose = () => {
    video.pause();
    resetTimeline();
  };
  promo.onclick = (event) => {
    if (event.target === promo) promo.close();
  };

  const play = document.querySelector(".play-pill");
  const screens = document.querySelector(".screens");
  const controls = [...document.querySelectorAll(".ctrl-btn")];
  const pictures = [...document.querySelectorAll(".still-img")];
  let index = 0,
    timer;
  function updatePlayer() {
    play.textContent = timer ? "Pause" : "Play";
    if (screens.hidden) return;
    for (const screen of screens.children) screen.src = pictures[index].src;
  }
  function advance(step) {
    screens.hidden = false;
    index = (index + step + pictures.length) % pictures.length;
    updatePlayer();
  }
  function pause() {
    clearInterval(timer);
    timer = null;
    updatePlayer();
  }
  play.onclick = () => {
    if (timer) return pause();
    screens.hidden = false;
    timer = setInterval(() => advance(1), 2200);
    updatePlayer();
  };
  controls[0].onclick = () => advance(-1);
  controls[1].onclick = () => {
    screens.hidden = true;
    index = 0;
    pause();
  };
  controls[2].onclick = () => advance(1);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) pause();
  });
})();
