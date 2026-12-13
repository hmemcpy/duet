(function () {
  const reducedMotion =
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const pill = document.getElementById("coming-soon-pill");
  const pillRect = document.getElementById("pill-border-rect");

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
    sizePillBorder(true);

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
  } else {
    sizePillBorder(false);
  }

  window.addEventListener("resize", function () {
    sizePillBorder(false);
  });

  // English / Russian language toggle
  const copy = {
    en: {
      watch: "Watch Duet",
      close: "Close",
      title: "Duet — Wanna watch a movie?",
      navGithub: "GitHub",
      navPrivacy: "Privacy",
      heroTitle: "Wanna watch a movie?",
      comingSoon: "Coming soon to Chrome",
      inv1a: "Open a video in Chrome.",
      inv1b: "Send your partner a Duet link.",
      inv1c: "They click Join.",
      playBtn: "Play",
      inv2a: "You hit play.",
      inv2b: "They pause to get popcorn.",
      inv2c: "Your video pauses too.",
      filmCaption: "Rewind to share the frame you both missed.",
      inv3a: "Your chat and calls go",
      inv3b: "directly between",
      inv3c: "your two browsers.",
      madeWith: "Made with",
      byAuthor: "by @hmemcpy",
      toggleLabel: "RU",
    },
    ru: {
      watch: "Смотреть ролик",
      close: "Закрыть",
      title: "Duet — Посмотрим кино?",
      navGithub: "GitHub",
      navPrivacy: "Приватность",
      heroTitle: "Посмотрим кино?",
      comingSoon: "Скоро в Chrome",
      inv1a: "Откройте видео в Chrome.",
      inv1b: "Отправьте ссылку Duet.",
      inv1c: "Дождитесь подключения.",
      playBtn: "Смотреть",
      inv2a: "Вы нажимаете «Пуск».",
      inv2b: "Друг идёт за попкорном",
      inv2c: "и ставит на паузу у обоих.",
      filmCaption: "Перемотайте и поделитесь пропущенным кадром.",
      inv3a: "Чат и звонки идут",
      inv3b: "напрямую между",
      inv3c: "вашими браузерами.",
      madeWith: "Сделано с",
      byAuthor: "от @hmemcpy",
      toggleLabel: "EN",
    },
  };

  let currentLang = "en";
  const langToggle = document.getElementById("lang-toggle");

  function applyLang(lang) {
    const dict = copy[lang];
    if (!dict) return;
    currentLang = lang;
    for (const track of video.textTracks)
      track.mode =
        lang === "ru" && track.language === "ru" ? "showing" : "disabled";
    document.documentElement.lang = lang;
    document.title = dict.title;
    document.querySelectorAll("[data-i18n]").forEach(function (el) {
      const key = el.getAttribute("data-i18n");
      if (dict[key] !== undefined) {
        el.textContent = dict[key];
      }
    });
    if (langToggle) {
      langToggle.textContent = dict.toggleLabel;
    }
    sizePillBorder(false);
    updatePlayer();
  }

  if (langToggle) {
    langToggle.addEventListener("click", function () {
      applyLang(currentLang === "en" ? "ru" : "en");
    });
  }
  const promo = document.querySelector("#promo");
  const video = promo.querySelector("video");
  document.querySelector("#watch").onclick = () => {
    promo.showModal();
    if (timer) pause();
    video.play().catch(() => {
      /* Native controls remain available. */
    });
  };
  promo.onclose = () => video.pause();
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
    const ru = currentLang === "ru";
    play.textContent = timer
      ? ru
        ? "Пауза"
        : "Pause"
      : copy[currentLang].playBtn;
    const labels = ru
      ? ["Назад", "Стоп", "Вперёд"]
      : ["Rewind", "Stop", "Forward"];
    controls.forEach((control, i) =>
      control.setAttribute("aria-label", labels[i]),
    );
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
