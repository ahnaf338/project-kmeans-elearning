"use strict";

const state = {
  data: null,
  activeK: 6,
  charts: {},
  predictedPoint: null,
  tablePage: 1,
  tableTotalPages: 1,
  tableRows: [],
  sortBy: "total_clicks",
  sortDir: "desc",
  searchTimer: null,
  predictTimer: null,
  theme: "light",
};

const fmtInt = (n) => new Intl.NumberFormat("id-ID").format(Math.round(n));
const fmtDec = (n, d = 1) =>
  new Intl.NumberFormat("id-ID", {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  }).format(n);

const ACTIVITY_GROUP_COLORS = {
  content: "#06B6D4",
  collaborative: "#F59E0B",
  practice: "#6366F1",
  exploratory: "#8B5CF6",
};

const THEME_ICONS = {
  sun: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>',
  moon: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>',
};

const KPI_ICONS = [
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>',
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>',
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/></svg>',
];

function getChartTheme() {
  const cs = getComputedStyle(document.documentElement);
  return {
    grid: cs.getPropertyValue("--chart-grid").trim() || "rgba(148,163,184,0.22)",
    tick: cs.getPropertyValue("--chart-tick").trim() || "#475569",
    isDark: state.theme === "dark",
  };
}

function showToast(message, dotColor = "#10B981") {
  const container = document.getElementById("toastContainer");
  if (!container) return;
  const el = document.createElement("div");
  el.className = "toast";
  el.innerHTML = `<span class="toast-dot" style="background:${dotColor}"></span><span>${message}</span>`;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3300);
}

function applyTheme(theme) {
  state.theme = theme;
  document.documentElement.setAttribute("data-theme", theme);
  localStorage.setItem("educluster-theme-v2", theme);

  const isDark = theme === "dark";
  document.querySelectorAll(".theme-toggle-btn").forEach((btn) => {
    const iconSlot = btn.querySelector(".theme-pill-icon");
    const textSlot = btn.querySelector(".theme-pill-text");
    if (iconSlot && textSlot) {
      iconSlot.innerHTML = isDark ? THEME_ICONS.sun : THEME_ICONS.moon;
      textSlot.textContent = isDark ? "Mode Ivory" : "Mode Obsidian";
    } else {
      btn.innerHTML = isDark ? THEME_ICONS.sun : THEME_ICONS.moon;
    }
  });

  if (state.data) {
    renderPcaChart();
    renderRadarChart();
    renderOutcomeStackedChart();
    renderElbowSilhouetteChart();
    renderActivityBarChart();
  }
}

function updateKIndicator() {
  const buttons = [...document.querySelectorAll("#kSelector .k-btn")];
  const activeIdx = buttons.findIndex((b) => Number(b.dataset.k) === state.activeK);
  const indicator = document.getElementById("kSliderIndicator");
  if (indicator && activeIdx >= 0) {
    indicator.style.transform = `translateX(${activeIdx * 100}%)`;
  }
}

function animateNumber(el, target, formatter, duration = 700) {
  const start = performance.now();
  const from = 0;
  function step(now) {
    const t = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - t, 3);
    const current = from + (target - from) * eased;
    el.textContent = formatter(current);
    if (t < 1) {
      requestAnimationFrame(step);
    } else {
      el.textContent = formatter(target);
    }
  }
  requestAnimationFrame(step);
}

function setupMagneticButtons() {
  document.querySelectorAll(".magnetic-btn, .btn-primary").forEach((btn) => {
    btn.addEventListener("mousemove", (e) => {
      const rect = btn.getBoundingClientRect();
      const dx = (e.clientX - (rect.left + rect.width / 2)) * 0.16;
      const dy = (e.clientY - (rect.top + rect.height / 2)) * 0.22;
      btn.style.transform = `translate(${dx}px, ${dy}px)`;
    });
    btn.addEventListener("mouseleave", () => {
      btn.style.transform = "";
    });
  });
}

function setupScrollEffects() {
  const progressBar = document.getElementById("scrollProgress");
  const fab = document.getElementById("backToTopBtn");
  const stickyNav = document.getElementById("stickyDashNav");
  const stickyTitle = document.getElementById("stickySectionTitle");
  const landingOverlay = document.getElementById("landingOverlay");
  const landingNav = document.getElementById("landingNav");
  const sections = [...document.querySelectorAll("section.section-block")];
  const navLinks = [...document.querySelectorAll(".nav-link")];

  const sectionLabels = {
    ringkasan: "Ringkasan & Klaster",
    visualisasi: "Visualisasi & Evaluasi",
    modul: "Analisis Per Modul",
    prediksi: "Simulasi Prediksi Siswa",
    eksplorasi: "Eksplorasi Data Siswa",
    metodologi: "Metodologi & Fitur",
  };

  if (landingOverlay && landingNav) {
    landingOverlay.addEventListener("scroll", () => {
      landingNav.classList.toggle("scrolled", landingOverlay.scrollTop > 24);
    }, { passive: true });
  }

  const onScroll = () => {
    const scrollTop = window.scrollY;
    const docHeight = document.documentElement.scrollHeight - window.innerHeight;
    const pct = docHeight > 0 ? Math.min(100, (scrollTop / docHeight) * 100) : 0;
    if (progressBar) progressBar.style.width = `${pct}%`;
    if (fab) fab.classList.toggle("visible", scrollTop > 360);
    if (stickyNav) stickyNav.classList.toggle("scrolled", scrollTop > 32);

    // Scrollspy for sidebar navigation
    let activeId = sections[0]?.id;
    for (const sec of sections) {
      if (sec.getBoundingClientRect().top <= 180) {
        activeId = sec.id;
      }
    }
    if (activeId) {
      navLinks.forEach((l) => l.classList.toggle("active", l.dataset.section === activeId));
      if (stickyTitle && sectionLabels[activeId]) {
        stickyTitle.textContent = sectionLabels[activeId];
      }
    }
  };

  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  fab?.addEventListener("click", () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  // IntersectionObserver for reveal-up elements
  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          io.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.1, rootMargin: "0px 0px -30px 0px" }
  );
  document.querySelectorAll(".reveal-up").forEach((el) => io.observe(el));
}

function attachCardSpotlight(container) {
  container.querySelectorAll(".kpi-card, .cluster-card").forEach((card) => {
    card.addEventListener("mousemove", (e) => {
      const rect = card.getBoundingClientRect();
      card.style.setProperty("--mx", `${e.clientX - rect.left}px`);
      card.style.setProperty("--my", `${e.clientY - rect.top}px`);
    });
  });
}

function setupRippleEffects() {
  document.addEventListener("click", (e) => {
    const btn = e.target.closest(".ripple");
    if (!btn || btn.disabled) return;
    const rect = btn.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height);
    const wave = document.createElement("span");
    wave.className = "ripple-wave";
    wave.style.width = `${size}px`;
    wave.style.height = `${size}px`;
    wave.style.left = `${e.clientX - rect.left - size / 2}px`;
    wave.style.top = `${e.clientY - rect.top - size / 2}px`;
    btn.appendChild(wave);
    wave.addEventListener("animationend", () => wave.remove());
  });
}

function updateLiveRatioBar() {
  const c = Number(document.getElementById("inContent").value);
  const co = Number(document.getElementById("inCollab").value);
  const p = Number(document.getElementById("inPractice").value);
  const e = Number(document.getElementById("inExplore").value);
  const sum = c + co + p + e;

  const pct = (v) => (sum > 0 ? Math.round((v / sum) * 100) : 25);
  const pc = pct(c);
  const pco = pct(co);
  const pp = pct(p);
  const pe = Math.max(0, 100 - pc - pco - pp);

  document.getElementById("segContent").style.width = `${pc}%`;
  document.getElementById("segCollab").style.width = `${pco}%`;
  document.getElementById("segPractice").style.width = `${pp}%`;
  document.getElementById("segExplore").style.width = `${pe}%`;

  document.getElementById("ratioLabels").innerHTML = `
    <span><i style="background:#06B6D4"></i>Konten <strong>${pc}%</strong></span>
    <span><i style="background:#F59E0B"></i>Forum <strong>${pco}%</strong></span>
    <span><i style="background:#6366F1"></i>Kuis <strong>${pp}%</strong></span>
    <span><i style="background:#8B5CF6"></i>Eksplor <strong>${pe}%</strong></span>
  `;
}

// =====================================================================
// LANDING PAGE INTERAKTIF (PARTICLE CONSTELLATION, 3D TILT, TRANSISI)
// =====================================================================
const LANDING_SHOWCASE_DATA = {
  intensive: {
    badge: "Klaster 5 • Unggulan",
    color: "#10B981",
    title: "Pembelajar Intensif & Mandiri",
    sub: "Aktivitas sangat tinggi di materi inti & latihan dengan tingkat kelulusan tertinggi.",
    clicks: "3.784",
    score: "78,9",
    pass: "82,9%",
    domVal: "48,0% Konten",
    fill: 83,
  },
  forum: {
    badge: "Klaster 1 • Sosial",
    color: "#F59E0B",
    title: "Diskusi Kolaboratif (Forum-Oriented)",
    sub: "Mengandalkan forum diskusi, wiki, dan sesi kolaboratif untuk memahami konsep.",
    clicks: "1.618",
    score: "77,7",
    pass: "73,5%",
    domVal: "42,0% Forum",
    fill: 74,
  },
  quiz: {
    badge: "Klaster 3 • Evaluatif",
    color: "#6366F1",
    title: "Praktik & Evaluatif (Quiz-Driven)",
    sub: "Lebih dari separuh interaksi berfokus pada latihan soal dan kuis interaktif.",
    clicks: "847",
    score: "66,3",
    pass: "48,4%",
    domVal: "50,8% Kuis",
    fill: 51,
  },
  content: {
    badge: "Klaster 0 • Mandiri",
    color: "#06B6D4",
    title: "Pembelajar Konten Mandiri",
    sub: "Kelompok terbesar dengan fokus utama membaca modul, subpage, dan resource.",
    clicks: "755",
    score: "68,6",
    pass: "45,8%",
    domVal: "54,6% Konten",
    fill: 55,
  },
  atrisk: {
    badge: "Klaster 4 • Peringatan Dini",
    color: "#EF4444",
    title: "Putus Dini / Minim Interaksi",
    sub: "Frekuensi akses sangat rendah dan berhenti lebih awal — prioritas intervensi tutor.",
    clicks: "91",
    score: "9,0",
    pass: "0,2%",
    domVal: "42,1% Eksplorasi",
    fill: 12,
  },
};

let landingRafId = null;

function initLandingCanvas() {
  const canvas = document.getElementById("landingCanvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");

  let w = 0;
  let h = 0;
  const mouse = { x: 0.5, y: 0.5, px: -9999, py: -9999, active: false };
  const ripples = [];

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  resize();
  window.addEventListener("resize", resize);

  window.addEventListener("mousemove", (e) => {
    mouse.px = e.clientX;
    mouse.py = e.clientY;
    mouse.x = e.clientX / Math.max(w, 1);
    mouse.y = e.clientY / Math.max(h, 1);
    mouse.active = true;
  });
  window.addEventListener("mouseleave", () => {
    mouse.active = false;
  });

  canvas.addEventListener("click", (e) => {
    ripples.push({ x: e.clientX, y: e.clientY, r: 10, alpha: 0.65, width: 2 });
    ripples.push({ x: e.clientX, y: e.clientY, r: 1, alpha: 0.35, width: 1 });
  });

  // Smooth elevation height field for topographic contours
  const waveHeight = (x, baseY, rowIdx, t) => {
    const nx = x * 0.0028;
    const ny = rowIdx * 0.24;
    let elev =
      Math.sin(nx * 2.2 + t * 0.9 + ny) * 34 +
      Math.cos(nx * 1.15 - t * 0.55 + ny * 1.45) * 26 +
      Math.sin(nx * 4.1 + t * 0.4 - ny * 0.7) * 11;

    // Gentle cursor topographic lift
    if (mouse.active) {
      const dx = x - mouse.px;
      const dy = baseY - mouse.py;
      const distSq = dx * dx + dy * dy;
      if (distSq < 90000) {
        const pull = Math.exp(-distSq / 26000);
        elev -= pull * 42;
      }
    }

    // Concentric click ripples interacting with contour lines
    for (let i = 0; i < ripples.length; i++) {
      const rp = ripples[i];
      const d = Math.hypot(x - rp.x, baseY - rp.y);
      const band = d - rp.r;
      if (Math.abs(band) < 95) {
        elev += Math.cos(band * 0.08) * Math.exp(-(band * band) / 2800) * 22 * rp.alpha;
      }
    }

    return baseY + elev;
  };

  let tick = 0;
  const lineCount = 22;
  const stepX = 14;

  const draw = () => {
    if (!document.body.classList.contains("in-landing")) {
      landingRafId = null;
      return;
    }
    tick += 0.011;
    ctx.clearRect(0, 0, w, h);

    const isDark = state.theme === "dark";
    const rgb = isDark ? "212, 175, 55" : "158, 123, 31";
    const rgbSoft = isDark ? "245, 245, 245" : "28, 25, 23";

    // Topographic Contour Waves
    const topMargin = -40;
    const spanY = h + 80;
    for (let i = 0; i < lineCount; i++) {
      const ratio = i / (lineCount - 1);
      const baseY = topMargin + ratio * spanY;
      const isMajor = i % 3 === 0;
      const edgeFade = Math.sin(ratio * Math.PI);
      const alpha = (isDark ? (isMajor ? 0.34 : 0.14) : (isMajor ? 0.28 : 0.12)) * (0.35 + edgeFade * 0.65);

      ctx.beginPath();
      for (let x = -20; x <= w + 20; x += stepX) {
        const y = waveHeight(x, baseY, i, tick);
        if (x === -20) {
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.strokeStyle = isMajor ? `rgba(${rgb}, ${alpha})` : `rgba(${rgbSoft}, ${alpha})`;
      ctx.lineWidth = isMajor ? 1.35 : 0.85;
      ctx.stroke();
    }

    // Subtle glowing click contour ripples
    for (let i = ripples.length - 1; i >= 0; i--) {
      const rp = ripples[i];
      rp.r += 4.6;
      rp.alpha *= 0.965;
      ctx.beginPath();
      ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${rgb}, ${rp.alpha * 0.55})`;
      ctx.lineWidth = rp.width;
      ctx.stroke();
      if (rp.alpha < 0.02) ripples.splice(i, 1);
    }

    landingRafId = requestAnimationFrame(draw);
  };

  if (landingRafId) cancelAnimationFrame(landingRafId);
  draw();
}

function setupLandingInteractions() {
  const overlay = document.getElementById("landingOverlay");
  if (!overlay) return;

  initLandingCanvas();

  // Animate mini stats on landing
  document.querySelectorAll("[data-landing-count]").forEach((el) => {
    const target = Number(el.dataset.landingCount);
    const fmtType = el.dataset.fmt;
    const fmt = fmtType === "jt" ? (v) => `${fmtDec(v, 2)} Jt` : (v) => fmtInt(v);
    animateNumber(el, target, fmt, 1100);
  });

  // 3D Tilt on showcase card
  const tiltCard = document.getElementById("landingTiltCard");
  if (tiltCard) {
    tiltCard.addEventListener("mousemove", (e) => {
      const rect = tiltCard.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const rx = ((y / rect.height) - 0.5) * -10;
      const ry = ((x / rect.width) - 0.5) * 12;
      tiltCard.style.transform = `rotateX(${rx}deg) rotateY(${ry}deg)`;
      tiltCard.style.setProperty("--tx", `${x}px`);
      tiltCard.style.setProperty("--ty", `${y}px`);
    });
    tiltCard.addEventListener("mouseleave", () => {
      tiltCard.style.transform = "rotateX(0deg) rotateY(0deg)";
    });
  }

  // Interactive showcase pill switcher + auto-cycle
  const pillBtns = [...document.querySelectorAll(".sc-pill")];
  const keys = Object.keys(LANDING_SHOWCASE_DATA);
  let autoIdx = 0;
  let userPaused = false;

  const setShowcase = (key) => {
    const d = LANDING_SHOWCASE_DATA[key];
    if (!d) return;
    const badge = document.getElementById("scBadge");
    badge.textContent = d.badge;
    badge.style.setProperty("--sc-color", d.color);
    document.getElementById("scTitle").textContent = d.title;
    document.getElementById("scSub").textContent = d.sub;
    document.getElementById("scClicks").textContent = d.clicks;
    document.getElementById("scScore").textContent = d.score;
    const passEl = document.getElementById("scPass");
    passEl.textContent = d.pass;
    passEl.style.color = d.color;
    document.getElementById("scDomVal").textContent = d.domVal;
    const fill = document.getElementById("scFill");
    fill.style.width = `${d.fill}%`;
    fill.style.background = d.color;

    pillBtns.forEach((b) => b.classList.toggle("active", b.dataset.sc === key));
  };

  pillBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      userPaused = true;
      setShowcase(btn.dataset.sc);
    });
    btn.addEventListener("mouseenter", () => {
      userPaused = true;
      setShowcase(btn.dataset.sc);
    });
  });

  setInterval(() => {
    if (userPaused || !document.body.classList.contains("in-landing")) return;
    autoIdx = (autoIdx + 1) % keys.length;
    setShowcase(keys[autoIdx]);
  }, 3400);

  // Enter dashboard helper
  const enterDashboard = (targetSectionId = null) => {
    overlay.classList.add("leaving");
    document.body.classList.remove("in-landing");
    setTimeout(() => {
      overlay.classList.add("hidden");
      overlay.classList.remove("leaving");
      // Trigger reveal & KPI count-up fresh when entering dashboard
      document.querySelectorAll(".reveal-up").forEach((el) => {
        const rect = el.getBoundingClientRect();
        if (rect.top < window.innerHeight + 60) el.classList.add("is-visible");
      });
      if (state.data) {
        renderKpis();
        Object.values(state.charts).forEach((ch) => ch?.resize?.());
      }
      if (targetSectionId) {
        const target = document.getElementById(targetSectionId);
        target?.scrollIntoView({ behavior: "smooth" });
      } else {
        window.scrollTo({ top: 0, behavior: "instant" });
      }
      showToast("Selamat datang di EduCluster Dashboard", "#4F46E5");
    }, 520);
  };

  const reopenLanding = () => {
    overlay.classList.remove("hidden");
    void overlay.offsetWidth;
    document.body.classList.add("in-landing");
    initLandingCanvas();
  };

  document.getElementById("enterDashboardBtn")?.addEventListener("click", () => enterDashboard(null));
  document.getElementById("enterSimBtn")?.addEventListener("click", () => enterDashboard("prediksi"));
  document.querySelectorAll(".lf-card").forEach((card) => {
    card.addEventListener("click", () => enterDashboard(card.dataset.jump));
  });
  document.getElementById("backToLandingBtn")?.addEventListener("click", reopenLanding);

  // Allow Enter key on landing to enter smoothly
  document.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && document.body.classList.contains("in-landing")) {
      enterDashboard(null);
    }
  });
}

function setupInnerDashboardEnhancements() {
  // 1. Cursor ambient gold spotlight aura inside dashboard
  if (!document.querySelector(".cursor-aura")) {
    const aura = document.createElement("div");
    aura.className = "cursor-aura";
    aura.setAttribute("aria-hidden", "true");
    document.body.appendChild(aura);

    window.addEventListener("mousemove", (e) => {
      if (document.body.classList.contains("in-landing")) {
        aura.classList.remove("active");
        return;
      }
      aura.style.left = `${e.clientX}px`;
      aura.style.top = `${e.clientY}px`;
      aura.classList.add("active");
    }, { passive: true });
    document.addEventListener("mouseleave", () => aura.classList.remove("active"));
  }

  // 2. Fullscreen expand / focus toggle button on every chart card
  let backdrop = document.querySelector(".chart-focus-backdrop");
  if (!backdrop) {
    backdrop = document.createElement("div");
    backdrop.className = "chart-focus-backdrop";
    document.body.appendChild(backdrop);
  }

  const closeFullscreen = () => {
    const openCard = document.querySelector(".card.chart-fullscreen");
    if (!openCard) return;
    openCard.classList.remove("chart-fullscreen");
    backdrop.classList.remove("open");
    document.body.style.overflow = "";
    setTimeout(() => Object.values(state.charts).forEach((ch) => ch?.resize?.()), 60);
  };

  backdrop.addEventListener("click", closeFullscreen);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeFullscreen();
  });

  document.querySelectorAll(".chart-wrap").forEach((wrap) => {
    const card = wrap.closest(".card");
    const header = card?.querySelector(".card-header");
    if (!card || !header || header.querySelector(".chart-expand-btn")) return;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chart-expand-btn";
    btn.title = "Perbesar / Fokus Grafik";
    btn.setAttribute("aria-label", "Perbesar Grafik");
    btn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>';

    btn.addEventListener("click", () => {
      const isOpen = card.classList.contains("chart-fullscreen");
      if (isOpen) {
        closeFullscreen();
      } else {
        closeFullscreen();
        card.classList.add("chart-fullscreen");
        backdrop.classList.add("open");
        document.body.style.overflow = "hidden";
        setTimeout(() => Object.values(state.charts).forEach((ch) => ch?.resize?.()), 90);
      }
    });

    let actions = header.querySelector(".card-actions");
    if (!actions) {
      actions = document.createElement("div");
      actions.className = "card-actions";
      const existingTag = header.querySelector(".card-tag");
      if (existingTag) actions.appendChild(existingTag);
      header.appendChild(actions);
    }
    actions.appendChild(btn);
  });

  // 3. Subtle 3D tilt on inner dashboard hero card
  const hero = document.querySelector(".hero-card");
  if (hero) {
    hero.addEventListener("mousemove", (e) => {
      const rect = hero.getBoundingClientRect();
      const rx = ((e.clientY - rect.top) / rect.height - 0.5) * -2.2;
      const ry = ((e.clientX - rect.left) / rect.width - 0.5) * 2.6;
      hero.style.transform = `perspective(1200px) rotateX(${rx}deg) rotateY(${ry}deg)`;
    });
    hero.addEventListener("mouseleave", () => {
      hero.style.transform = "";
    });
  }
}

async function init() {
  const savedTheme = localStorage.getItem("educluster-theme-v2") || "dark";
  applyTheme(savedTheme);
  setupScrollEffects();
  setupRippleEffects();
  setupMagneticButtons();
  setupInnerDashboardEnhancements();
  setupLandingInteractions();

  try {
    let res = await fetch("/api/dashboard");
    if (!res.ok) {
      res = await fetch("/data/dashboard_data.json");
    }
    state.data = await res.json();
    state.activeK = state.data.default_k || 6;

    populateFilters();
    setupEventListeners();
    updateKIndicator();
    updateLiveRatioBar();
    renderAll();
    await runPrediction();
    await loadStudentsTable();
  } catch (err) {
    console.error("Gagal memuat dashboard:", err);
    document.getElementById("serverStatusText").textContent = "Gagal memuat data";
    showToast("Gagal memuat data dashboard.", "#EF4444");
  }
}

function getActiveProfiles() {
  return state.data.cluster_configs[String(state.activeK)] || [];
}

function getClusterLookup() {
  const map = {};
  for (const p of getActiveProfiles()) {
    map[p.cluster_id] = p;
  }
  return map;
}

function populateFilters() {
  const modules = (state.data.module_breakdown || []).map((m) => m.code_module).sort();
  const selects = ["pcaModuleFilter", "reclusterModule", "tblModuleFilter"];
  for (const id of selects) {
    const el = document.getElementById(id);
    if (!el) continue;
    for (const mod of modules) {
      const opt = document.createElement("option");
      opt.value = mod;
      opt.textContent = `Modul ${mod}`;
      el.appendChild(opt);
    }
  }
  refreshTableClusterOptions();
}

function refreshTableClusterOptions() {
  const el = document.getElementById("tblClusterFilter");
  const current = el.value;
  el.innerHTML = '<option value="ALL">Semua Klaster</option>';
  for (const p of getActiveProfiles()) {
    const opt = document.createElement("option");
    opt.value = String(p.cluster_id);
    opt.textContent = `C${p.cluster_id}: ${p.short_name}`;
    el.appendChild(opt);
  }
  if ([...el.options].some((o) => o.value === current)) {
    el.value = current;
  }
}

function setupEventListeners() {
  // Theme toggle buttons
  document.querySelectorAll(".theme-toggle-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const next = state.theme === "dark" ? "light" : "dark";
      applyTheme(next);
      showToast(next === "dark" ? "Mode gelap diaktifkan" : "Mode terang diaktifkan", "#6366F1");
    });
  });

  // Mobile sidebar drawer
  const sidebar = document.getElementById("sidebar");
  const backdrop = document.getElementById("sidebarBackdrop");
  const closeDrawer = () => {
    sidebar.classList.remove("open");
    backdrop.classList.remove("open");
  };
  document.getElementById("mobileMenuBtn")?.addEventListener("click", () => {
    sidebar.classList.add("open");
    backdrop.classList.add("open");
  });
  backdrop?.addEventListener("click", closeDrawer);

  // K selector buttons
  document.querySelectorAll("#kSelector .k-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const nextK = Number(btn.dataset.k);
      if (nextK === state.activeK) return;
      state.activeK = nextK;
      document.querySelectorAll("#kSelector .k-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      updateKIndicator();

      const badge = document.getElementById("activeKBadge");
      badge.classList.remove("bump");
      void badge.offsetWidth;
      badge.classList.add("bump");

      refreshTableClusterOptions();
      document.getElementById("clearClusterFilterBtn").style.display = "none";
      renderAll();
      runPrediction();
      state.tablePage = 1;
      loadStudentsTable();
      showToast(`Model diperbarui ke K = ${state.activeK}`, "#4F46E5");
    });
  });

  // Sidebar active nav click
  document.querySelectorAll(".nav-link").forEach((link) => {
    link.addEventListener("click", () => {
      document.querySelectorAll(".nav-link").forEach((l) => l.classList.remove("active"));
      link.classList.add("active");
      closeDrawer();
    });
  });

  // Clear cluster filter button
  document.getElementById("clearClusterFilterBtn")?.addEventListener("click", () => {
    document.getElementById("tblClusterFilter").value = "ALL";
    document.getElementById("clearClusterFilterBtn").style.display = "none";
    document.querySelectorAll(".cluster-card").forEach((c) => c.classList.remove("selected-filter"));
    state.tablePage = 1;
    loadStudentsTable();
    showToast("Filter klaster direset");
  });

  // PCA filters
  document.getElementById("pcaModuleFilter").addEventListener("change", renderPcaChart);
  document.getElementById("pcaResultFilter").addEventListener("change", renderPcaChart);

  // Table search & filters
  document.getElementById("studentSearch").addEventListener("input", () => {
    clearTimeout(state.searchTimer);
    state.searchTimer = setTimeout(() => {
      state.tablePage = 1;
      loadStudentsTable();
    }, 220);
  });
  ["tblModuleFilter", "tblResultFilter", "tblClusterFilter"].forEach((id) => {
    document.getElementById(id).addEventListener("change", () => {
      if (id === "tblClusterFilter") {
        const val = document.getElementById(id).value;
        document.getElementById("clearClusterFilterBtn").style.display = val === "ALL" ? "none" : "inline-flex";
        document.querySelectorAll(".cluster-card").forEach((c) => {
          c.classList.toggle("selected-filter", c.dataset.clusterId === val);
        });
      }
      state.tablePage = 1;
      loadStudentsTable();
    });
  });

  // Sortable table headers
  document.querySelectorAll("#studentsTable th[data-sort]").forEach((th) => {
    th.addEventListener("click", () => {
      const col = th.dataset.sort;
      if (state.sortBy === col) {
        state.sortDir = state.sortDir === "desc" ? "asc" : "desc";
      } else {
        state.sortBy = col;
        state.sortDir = "desc";
      }
      document.querySelectorAll("#studentsTable th[data-sort]").forEach((h) => {
        h.classList.remove("sorted-asc", "sorted-desc");
      });
      th.classList.add(state.sortDir === "asc" ? "sorted-asc" : "sorted-desc");
      state.tablePage = 1;
      loadStudentsTable();
    });
  });

  document.getElementById("prevPageBtn").addEventListener("click", () => {
    if (state.tablePage > 1) {
      state.tablePage -= 1;
      loadStudentsTable();
    }
  });
  document.getElementById("nextPageBtn").addEventListener("click", () => {
    if (state.tablePage < state.tableTotalPages) {
      state.tablePage += 1;
      loadStudentsTable();
    }
  });

  // Modal close handlers
  const modal = document.getElementById("studentModal");
  const closeModal = () => {
    modal.classList.remove("open");
    modal.setAttribute("aria-hidden", "true");
  };
  document.getElementById("closeModalBtn")?.addEventListener("click", closeModal);
  modal?.addEventListener("click", (e) => {
    if (e.target === modal) closeModal();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeModal();
  });

  // Recluster form
  document.getElementById("reclusterForm").addEventListener("submit", handleRecluster);

  // Prediction sliders & auto-predict
  const sliderSync = [
    ["inClicks", "valClicks", (v) => v],
    ["inDays", "valDays", (v) => v],
    ["inDiversity", "valDiversity", (v) => v],
    ["inEarly", "valEarly", (v) => `${v}%`],
    ["inScore", "valScore", (v) => v],
    ["inAssess", "valAssess", (v) => v],
    ["inContent", "valContent", (v) => v],
    ["inCollab", "valCollab", (v) => v],
    ["inPractice", "valPractice", (v) => v],
    ["inExplore", "valExplore", (v) => v],
    ["inTimeliness", "valTimeliness", (v) => (Number(v) > 0 ? `+${v}` : v)],
  ];
  const ratioIds = new Set(["inContent", "inCollab", "inPractice", "inExplore"]);
  for (const [inputId, labelId, fmt] of sliderSync) {
    const inp = document.getElementById(inputId);
    const lbl = document.getElementById(labelId);
    inp.addEventListener("input", () => {
      lbl.textContent = fmt(inp.value);
      if (ratioIds.has(inputId)) updateLiveRatioBar();
      clearTimeout(state.predictTimer);
      state.predictTimer = setTimeout(() => runPrediction(false), 180);
    });
  }

  document.getElementById("predictForm").addEventListener("submit", (e) => {
    e.preventDefault();
    runPrediction(true);
  });

  const presets = {
    intensive: {
      label: "Intensif & Mandiri",
      values: {
        inClicks: 3800, inDays: 115, inDiversity: 12, inEarly: 22,
        inScore: 82, inAssess: 10, inContent: 50, inCollab: 14, inPractice: 24, inExplore: 12, inTimeliness: 4,
      },
    },
    forum: {
      label: "Diskusi Forum",
      values: {
        inClicks: 1650, inDays: 92, inDiversity: 10, inEarly: 18,
        inScore: 78, inAssess: 8, inContent: 24, inCollab: 44, inPractice: 7, inExplore: 25, inTimeliness: 2,
      },
    },
    quiz: {
      label: "Quiz-Driven",
      values: {
        inClicks: 900, inDays: 45, inDiversity: 8, inEarly: 15,
        inScore: 69, inAssess: 7, inContent: 22, inCollab: 8, inPractice: 52, inExplore: 18, inTimeliness: 1,
      },
    },
    atrisk: {
      label: "At-Risk",
      values: {
        inClicks: 75, inDays: 6, inDiversity: 4, inEarly: 30,
        inScore: 12, inAssess: 1, inContent: 40, inCollab: 12, inPractice: 4, inExplore: 44, inTimeliness: -12,
      },
    },
  };
  document.querySelectorAll(".preset-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const preset = presets[btn.dataset.preset];
      if (!preset) return;
      document.querySelectorAll(".preset-btn").forEach((b) => b.classList.remove("preset-active"));
      btn.classList.add("preset-active");
      for (const [k, v] of Object.entries(preset.values)) {
        const el = document.getElementById(k);
        el.value = v;
        el.dispatchEvent(new Event("input"));
      }
      updateLiveRatioBar();
      runPrediction(false);
      showToast(`Preset "${preset.label}" diterapkan`, "#D4AF37");
    });
  });

  // Export CSV button
  document.getElementById("exportCsvBtn")?.addEventListener("click", exportStudentsCsv);
}

function exportStudentsCsv() {
  const q = document.getElementById("studentSearch").value.trim();
  const mod = document.getElementById("tblModuleFilter").value;
  const resVal = document.getElementById("tblResultFilter").value;
  const cid = document.getElementById("tblClusterFilter").value;

  const qs = new URLSearchParams({
    k: String(state.activeK),
    module: mod,
    result: resVal,
    cluster: cid,
    q,
    sort_by: state.sortBy,
    sort_dir: state.sortDir,
  });

  const url = `/api/students/export?${qs.toString()}`;
  const a = document.createElement("a");
  a.href = url;
  a.download = `educluster_students_k${state.activeK}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  showToast("Mengunduh CSV data siswa sesuai filter aktif...", "#D4AF37");
}

const FEATURE_LABELS_ID = {
  log_total_clicks: "Log Total Klik",
  active_days: "Hari Aktif",
  clicks_per_active_day: "Klik / Hari Aktif",
  activity_diversity: "Keragaman Aktivitas",
  ratio_content: "Rasio Konten",
  ratio_collaborative: "Rasio Kolaboratif",
  ratio_practice: "Rasio Praktik/Kuis",
  ratio_exploratory: "Rasio Eksploratif",
  early_clicks_ratio: "Rasio Akses Awal",
  avg_score: "Rata² Nilai",
  assessments_submitted: "Tugas Dikumpulkan",
  timeliness_score: "Ketepatan Waktu",
};

function renderCentroidHeatmap() {
  const container = document.getElementById("centroidHeatmap");
  if (!container || !state.data) return;

  const profiles = getActiveProfiles();
  const features = state.data.features || [];
  const isDark = state.theme === "dark";

  const zToStyle = (z) => {
    const clamped = Math.max(-2.2, Math.min(2.2, z));
    const norm = clamped / 2.2; // -1 .. +1
    if (norm >= 0) {
      const a = (0.08 + norm * 0.62).toFixed(2);
      const txt = norm > 0.55 ? (isDark ? "#0A0A0A" : "#161513") : "var(--text)";
      return `background:rgba(212,175,55,${a});color:${txt};`;
    } else {
      const a = (0.08 + Math.abs(norm) * 0.56).toFixed(2);
      const txt = Math.abs(norm) > 0.55 ? "#FFFFFF" : "var(--text)";
      return `background:rgba(239,68,68,${a});color:${txt};`;
    }
  };

  const headCells = features
    .map((f) => `<th title="${f}">${FEATURE_LABELS_ID[f] || f}</th>`)
    .join("");

  const bodyRows = profiles
    .map((p) => {
      const cells = (p.centroid_scaled || [])
        .map((z, idx) => {
          const valStr = `${z >= 0 ? "+" : ""}${z.toFixed(2)}`;
          const fLabel = FEATURE_LABELS_ID[features[idx]] || features[idx];
          return `<td class="hm-cell" style="${zToStyle(z)}" title="C${p.cluster_id} (${p.short_name}) • ${fLabel}: ${valStr}σ">${valStr}</td>`;
        })
        .join("");
      return `
        <tr>
          <th class="hm-row-head">
            <span class="cluster-dot" style="background:${p.color};display:inline-block;margin-right:6px;"></span>
            C${p.cluster_id}: ${p.short_name}
          </th>
          ${cells}
        </tr>`;
    })
    .join("");

  container.innerHTML = `
    <table class="heatmap-table">
      <thead>
        <tr>
          <th class="hm-row-head">Klaster</th>
          ${headCells}
        </tr>
      </thead>
      <tbody>${bodyRows}</tbody>
    </table>
    <div class="heatmap-legend">
      <span>-2.2σ (Rendah)</span>
      <span class="hm-grad-bar"></span>
      <span>+2.2σ (Tinggi)</span>
    </div>
  `;
}

function renderAll() {
  updateActiveKHeader();
  renderKpis();
  renderClusterCards();
  renderPcaChart();
  renderRadarChart();
  renderOutcomeStackedChart();
  renderElbowSilhouetteChart();
  renderActivityBarChart();
  renderCentroidHeatmap();
  renderModuleTable();
}

function updateActiveKHeader() {
  document.getElementById("activeKBadge").textContent = `Model Aktif: K = ${state.activeK}`;
  document.getElementById("clusterCountTitle").textContent = String(state.activeK);
  const evalItem = (state.data.k_evaluations || []).find((e) => e.k === state.activeK);
  if (evalItem) {
    document.getElementById("kMetricsNote").innerHTML =
      `Silhouette: <strong>${evalItem.silhouette}</strong><br>` +
      `Davies-Bouldin: <strong>${evalItem.davies_bouldin}</strong><br>` +
      `Inertia: <strong>${fmtInt(evalItem.inertia)}</strong>`;
  }
}

function renderKpis() {
  const s = state.data.dataset_summary;
  const evalItem = (state.data.k_evaluations || []).find((e) => e.k === state.activeK);
  const activePct = (100 * s.active_students_count) / s.total_enrollments;

  const cards = [
    {
      label: "Total Enrollments",
      target: s.total_enrollments,
      fmt: (v) => fmtInt(v),
      sub: `${fmtInt(s.unique_students)} siswa unik di ${s.total_modules} modul`,
      icon: KPI_ICONS[0],
    },
    {
      label: "Log Interaksi VLE",
      target: s.total_vle_rows / 1_000_000,
      fmt: (v) => `${fmtDec(v, 2)} Juta`,
      sub: `${fmtInt(s.total_vle_clicks)} klik di ${fmtInt(s.total_vle_pages)} halaman`,
      icon: KPI_ICONS[1],
    },
    {
      label: "Siswa Aktif VLE",
      target: activePct,
      fmt: (v) => `${fmtDec(v, 1)}%`,
      sub: `${fmtInt(s.active_students_count)} aktif • ${fmtInt(s.inactive_students_count)} non-starter`,
      icon: KPI_ICONS[2],
    },
    {
      label: `Silhouette Score (K=${state.activeK})`,
      target: evalItem ? evalItem.silhouette : 0,
      fmt: (v) => v.toFixed(4),
      sub: evalItem ? `DBI: ${evalItem.davies_bouldin} • PCA Var: ${state.data.pca.total_variance_explained_pct}%` : "",
      icon: KPI_ICONS[3],
    },
  ];

  const grid = document.getElementById("kpiGrid");
  grid.innerHTML = cards
    .map(
      (c, i) => `
      <div class="kpi-card" style="--delay:${i * 70}ms">
        <div class="kpi-top">
          <div class="kpi-label">${c.label}</div>
          <div class="kpi-icon">${c.icon}</div>
        </div>
        <div class="kpi-value" data-kpi-idx="${i}">0</div>
        <div class="kpi-sub">${c.sub}</div>
      </div>`
    )
    .join("");

  cards.forEach((c, i) => {
    const valEl = grid.querySelector(`[data-kpi-idx="${i}"]`);
    if (valEl) animateNumber(valEl, c.target, c.fmt, 750);
  });
  attachCardSpotlight(grid);
}

function renderClusterCards() {
  const profiles = getActiveProfiles();
  const container = document.getElementById("clusterCardsGrid");
  const activeFilter = document.getElementById("tblClusterFilter")?.value || "ALL";

  container.innerHTML = profiles
    .map((p, idx) => {
      const m = p.metrics;
      const isSelected = activeFilter === String(p.cluster_id);
      return `
      <article class="cluster-card ${isSelected ? "selected-filter" : ""}" data-cluster-id="${p.cluster_id}" style="--cluster-color:${p.color};--delay:${idx * 65}ms">
        <div class="cluster-card-top">
          <span class="cluster-badge" style="background:${p.color}">Klaster ${p.cluster_id}</span>
          <span class="cluster-pct">${fmtInt(p.count)} siswa (${p.percentage}%)</span>
        </div>
        <div>
          <h3>${p.name}</h3>
          <div class="cluster-style-tag">Gaya Belajar: ${p.learning_style}</div>
        </div>
        <p class="cluster-desc">${p.description}</p>

        <div class="cluster-metrics-row">
          <div class="cm-item"><span>Rata² Klik</span><strong>${fmtInt(m.total_clicks_mean)}</strong></div>
          <div class="cm-item"><span>Rata² Nilai</span><strong>${m.avg_score_mean}</strong></div>
          <div class="cm-item"><span>Lulus+Dist</span><strong>${p.pass_distinction_rate}%</strong></div>
        </div>

        <div class="style-bars">
          ${renderBarRow("Konten", m.ratio_content_pct, "#06B6D4")}
          ${renderBarRow("Kolaboratif", m.ratio_collaborative_pct, "#F59E0B")}
          ${renderBarRow("Praktik/Kuis", m.ratio_practice_pct, "#6366F1")}
          ${renderBarRow("Eksploratif", m.ratio_exploratory_pct, "#8B5CF6")}
        </div>

        <div class="cluster-rec"><strong>Rekomendasi:</strong> ${p.recommendation}</div>
        <div class="cluster-hint">
          <span>Filter siswa klaster ini</span>
          <span>Lihat →</span>
        </div>
      </article>`;
    })
    .join("");

  container.querySelectorAll(".cluster-card").forEach((card) => {
    card.addEventListener("click", () => {
      const cid = card.dataset.clusterId;
      document.getElementById("tblClusterFilter").value = cid;
      document.getElementById("clearClusterFilterBtn").style.display = "inline-flex";
      container.querySelectorAll(".cluster-card").forEach((c) => c.classList.remove("selected-filter"));
      card.classList.add("selected-filter");
      state.tablePage = 1;
      loadStudentsTable();
      document.getElementById("eksplorasi").scrollIntoView({ behavior: "smooth" });
      showToast(`Menampilkan siswa Klaster ${cid}`, card.style.getPropertyValue("--cluster-color"));
    });
  });

  attachCardSpotlight(container);
}

function renderBarRow(label, pct, color) {
  const w = Math.min(100, Math.max(0, pct));
  return `
    <div class="style-bar-row">
      <span>${label}</span>
      <div class="bar-track"><div class="bar-fill" style="--target-w:${w}%;background:${color}"></div></div>
      <span style="text-align:right;font-family:'JetBrains Mono',monospace;">${pct}%</span>
    </div>`;
}

function destroyChart(key) {
  if (state.charts[key]) {
    state.charts[key].destroy();
    delete state.charts[key];
  }
}

// =====================================================================
// INTERACTIVE 3D ROTATABLE PCA SCATTER (PURE CANVAS, PC1 + PC2 + PC3)
// =====================================================================
const pca3DState = {
  mode: "3d",
  yaw: 0.55,
  pitch: 0.36,
  velYaw: 0,
  velPitch: 0,
  zoom: 1.0,
  autoRotate: true,
  dragging: false,
  lastX: 0,
  lastY: 0,
  focusedClusterId: null,
  rafId: null,
  initialized: false,
  mouseX: -999,
  mouseY: -999,
};

function setupPca3DControls() {
  if (pca3DState.initialized) return;
  pca3DState.initialized = true;

  const canvas = document.getElementById("pca3DCanvas");
  const canvas2D = document.getElementById("pcaScatterChart");
  const mode3DBtn = document.getElementById("pcaMode3DBtn");
  const mode2DBtn = document.getElementById("pcaMode2DBtn");
  const autoBtn = document.getElementById("pcaAutoBtn");
  const resetBtn = document.getElementById("pcaResetBtn");
  const legendEl = document.getElementById("pca3DLegend");
  const subtitle = document.getElementById("pcaSubtitle");

  const applyMode = (mode) => {
    pca3DState.mode = mode;
    const is3D = mode === "3d";
    mode3DBtn?.classList.toggle("active", is3D);
    mode2DBtn?.classList.toggle("active", !is3D);
    if (canvas) canvas.style.display = is3D ? "block" : "none";
    if (canvas2D) canvas2D.style.display = is3D ? "none" : "block";
    if (legendEl) legendEl.style.display = is3D ? "flex" : "none";
    if (autoBtn) autoBtn.style.display = is3D ? "inline-flex" : "none";
    if (resetBtn) resetBtn.style.display = is3D ? "inline-flex" : "none";
    if (subtitle) {
      subtitle.textContent = is3D
        ? "Seret untuk memutar 3D • Scroll untuk zoom • Bintang = siswa simulasi"
        : "Proyeksi 2 komponen utama beserta posisi centroid tiap klaster";
    }
    if (is3D) {
      startPca3DLoop();
    } else {
      renderPca2DChart();
    }
  };

  mode3DBtn?.addEventListener("click", () => applyMode("3d"));
  mode2DBtn?.addEventListener("click", () => applyMode("2d"));

  autoBtn?.addEventListener("click", () => {
    pca3DState.autoRotate = !pca3DState.autoRotate;
    autoBtn.classList.toggle("active", pca3DState.autoRotate);
  });

  resetBtn?.addEventListener("click", () => {
    pca3DState.yaw = 0.55;
    pca3DState.pitch = 0.36;
    pca3DState.velYaw = 0;
    pca3DState.velPitch = 0;
    pca3DState.zoom = 1.0;
    pca3DState.focusedClusterId = null;
    renderPca3DLegend();
  });

  if (!canvas) return;

  const startDrag = (x, y) => {
    pca3DState.dragging = true;
    pca3DState.lastX = x;
    pca3DState.lastY = y;
    pca3DState.velYaw = 0;
    pca3DState.velPitch = 0;
  };
  const moveDrag = (x, y) => {
    const rect = canvas.getBoundingClientRect();
    pca3DState.mouseX = x - rect.left;
    pca3DState.mouseY = y - rect.top;
    if (!pca3DState.dragging) return;
    const dx = x - pca3DState.lastX;
    const dy = y - pca3DState.lastY;
    pca3DState.lastX = x;
    pca3DState.lastY = y;
    pca3DState.velYaw = dx * 0.008;
    pca3DState.velPitch = dy * 0.007;
    pca3DState.yaw += pca3DState.velYaw;
    pca3DState.pitch = Math.max(-0.9, Math.min(1.1, pca3DState.pitch + pca3DState.velPitch));
  };
  const endDrag = () => { pca3DState.dragging = false; };

  canvas.addEventListener("mousedown", (e) => startDrag(e.clientX, e.clientY));
  window.addEventListener("mousemove", (e) => moveDrag(e.clientX, e.clientY));
  window.addEventListener("mouseup", endDrag);
  canvas.addEventListener("touchstart", (e) => {
    if (e.touches[0]) startDrag(e.touches[0].clientX, e.touches[0].clientY);
  }, { passive: true });
  canvas.addEventListener("touchmove", (e) => {
    if (e.touches[0]) moveDrag(e.touches[0].clientX, e.touches[0].clientY);
  }, { passive: true });
  canvas.addEventListener("touchend", endDrag);
  canvas.addEventListener("mouseleave", () => {
    pca3DState.mouseX = -999;
    pca3DState.mouseY = -999;
  });
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    pca3DState.zoom = Math.max(0.65, Math.min(1.65, pca3DState.zoom - e.deltaY * 0.0008));
  }, { passive: false });
}

function renderPca3DLegend() {
  const legendEl = document.getElementById("pca3DLegend");
  if (!legendEl || !state.data) return;
  const profiles = getActiveProfiles();
  legendEl.innerHTML = profiles
    .map((p) => {
      const focused = pca3DState.focusedClusterId;
      const cls = focused === null ? "" : focused === p.cluster_id ? "active" : "dimmed";
      return `
        <button type="button" class="r3d-pill ${cls}" data-cid="${p.cluster_id}" style="--pill-color:${p.color}">
          <span class="r3d-dot" style="background:${p.color}"></span>
          <span>C${p.cluster_id}: ${p.short_name}</span>
        </button>`;
    })
    .join("");

  legendEl.querySelectorAll(".r3d-pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      const cid = Number(btn.dataset.cid);
      pca3DState.focusedClusterId = pca3DState.focusedClusterId === cid ? null : cid;
      renderPca3DLegend();
    });
  });
}

function drawPca3DFrame() {
  const canvas = document.getElementById("pca3DCanvas");
  if (!canvas || !state.data || pca3DState.mode !== "3d") return;
  const rect = canvas.parentElement.getBoundingClientRect();
  if (rect.width < 10 || rect.height < 10) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = rect.width;
  const h = rect.height;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  if (!pca3DState.dragging) {
    pca3DState.yaw += pca3DState.velYaw;
    pca3DState.pitch = Math.max(-0.9, Math.min(1.1, pca3DState.pitch + pca3DState.velPitch));
    pca3DState.velYaw *= 0.92;
    pca3DState.velPitch *= 0.92;
    if (pca3DState.autoRotate && Math.abs(pca3DState.velYaw) < 0.001) {
      pca3DState.yaw += 0.0036;
    }
  }

  const isDark = state.theme === "dark";
  const modFilter = document.getElementById("pcaModuleFilter").value;
  const resFilter = document.getElementById("pcaResultFilter").value;
  const profiles = getActiveProfiles();
  const lookup = getClusterLookup();
  const clusterKey = `cluster_k${state.activeK}`;

  const scaleUnit = Math.min(w, h) * 0.072 * pca3DState.zoom;
  const fov = 760;
  const cosY = Math.cos(pca3DState.yaw);
  const sinY = Math.sin(pca3DState.yaw);
  const cosP = Math.cos(pca3DState.pitch);
  const sinP = Math.sin(pca3DState.pitch);

  const project = (px, py, pz) => {
    const x = px * scaleUnit;
    const y = -py * scaleUnit;
    const z = pz * scaleUnit;
    const x1 = x * cosY - z * sinY;
    const z1 = x * sinY + z * cosY;
    const y2 = y * cosP - z1 * sinP;
    const z2 = y * sinP + z1 * cosP;
    const scale = fov / (fov + z2 + 380);
    return { sx: w / 2 + x1 * scale, sy: h / 2 + y2 * scale, depth: z2, scale };
  };

  // Draw 3D coordinate axes
  const ev = state.data.pca.explained_variance_ratio;
  const axes = [
    { x: 4.5, y: 0, z: 0, label: `PC1 ${(ev[0] * 100).toFixed(1)}%` },
    { x: 0, y: 4.2, z: 0, label: `PC2 ${(ev[1] * 100).toFixed(1)}%` },
    { x: 0, y: 0, z: 4.2, label: `PC3 ${((ev[2] || 0) * 100).toFixed(1)}%` },
  ];
  const origin = project(0, 0, 0);
  ctx.font = "600 10px JetBrains Mono, monospace";
  ctx.textAlign = "center";
  for (const ax of axes) {
    const neg = project(-ax.x * 0.7, -ax.y * 0.7, -ax.z * 0.7);
    const pos = project(ax.x, ax.y, ax.z);
    ctx.beginPath();
    ctx.moveTo(neg.sx, neg.sy);
    ctx.lineTo(pos.sx, pos.sy);
    ctx.strokeStyle = isDark ? "rgba(212,175,55,0.28)" : "rgba(158,123,31,0.32)";
    ctx.lineWidth = 1;
    ctx.stroke();

    const lblPos = project(ax.x * 1.12, ax.y * 1.12, ax.z * 1.12);
    ctx.fillStyle = isDark ? "#D4AF37" : "#876818";
    ctx.fillText(ax.label, lblPos.sx, lblPos.sy);
  }

  // Filter sample students (cap to ~750 for ultra-smooth 60fps)
  const rawFiltered = (state.data.sample_students || []).filter((s) => {
    if (modFilter !== "ALL" && s.code_module !== modFilter) return false;
    if (resFilter !== "ALL" && s.final_result !== resFilter) return false;
    return true;
  });
  const stride = Math.max(1, Math.floor(rawFiltered.length / 750));
  const items = [];
  const focused = pca3DState.focusedClusterId;

  for (let i = 0; i < rawFiltered.length; i += stride) {
    const s = rawFiltered[i];
    const cid = s[clusterKey];
    const prof = lookup[cid];
    if (!prof) continue;
    const isFocused = focused === null || focused === cid;
    const pr = project(s.pca_1 || 0, s.pca_2 || 0, s.pca_3 || 0);
    items.push({ kind: "pt", ...pr, color: prof.color, isFocused, meta: s, label: `C${cid}: ${prof.short_name}` });
  }

  // Centroids
  for (const p of profiles) {
    const c = p.centroid_pca;
    const pr = project(c[0] || 0, c[1] || 0, c[2] || 0);
    items.push({ kind: "centroid", ...pr, color: p.color, label: `Centroid C${p.cluster_id}: ${p.name}` });
  }

  // Predicted simulation star
  if (state.predictedPoint) {
    const pp = state.predictedPoint;
    const pr = project(pp[0] || 0, pp[1] || 0, pp[2] || 0);
    items.push({ kind: "star", ...pr, color: "#EC4899", label: "Siswa Simulasi (Prediksi)" });
  }

  // Depth sort back-to-front
  items.sort((a, b) => b.depth - a.depth);

  let nearest = null;
  let bestDist = 14;

  for (const it of items) {
    if (it.kind === "pt") {
      const r = Math.max(1.8, (it.isFocused ? 3.2 : 2.1) * it.scale);
      ctx.beginPath();
      ctx.arc(it.sx, it.sy, r, 0, Math.PI * 2);
      ctx.fillStyle = it.color + (it.isFocused ? "B8" : "18");
      ctx.fill();
      if (it.isFocused) {
        const d = Math.hypot(it.sx - pca3DState.mouseX, it.sy - pca3DState.mouseY);
        if (d < bestDist) {
          bestDist = d;
          nearest = it;
        }
      }
    } else if (it.kind === "centroid") {
      const s = 6.5 * Math.max(0.8, it.scale);
      ctx.save();
      ctx.translate(it.sx, it.sy);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = isDark ? "#F5F5F5" : "#0A0A0A";
      ctx.strokeStyle = it.color;
      ctx.lineWidth = 2;
      ctx.fillRect(-s, -s, s * 2, s * 2);
      ctx.strokeRect(-s, -s, s * 2, s * 2);
      ctx.restore();
      const d = Math.hypot(it.sx - pca3DState.mouseX, it.sy - pca3DState.mouseY);
      if (d < 16) {
        bestDist = d;
        nearest = it;
      }
    } else if (it.kind === "star") {
      ctx.save();
      ctx.translate(it.sx, it.sy);
      ctx.beginPath();
      for (let k = 0; k < 10; k++) {
        const ang = (k * Math.PI) / 5 - Math.PI / 2;
        const rad = k % 2 === 0 ? 11 : 4.8;
        if (k === 0) ctx.moveTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
        else ctx.lineTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
      }
      ctx.closePath();
      ctx.fillStyle = "#EC4899";
      ctx.strokeStyle = "#FFFFFF";
      ctx.lineWidth = 1.6;
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  // Hover tooltip
  const tooltip = document.getElementById("pca3DTooltip");
  if (tooltip && nearest) {
    if (nearest.meta) {
      const m = nearest.meta;
      tooltip.innerHTML = `<strong style="color:${nearest.color}">${nearest.label}</strong><br>ID ${m.id_student} (${m.code_module}) • Klik: ${fmtInt(m.total_clicks)}<br>Nilai: ${m.avg_score} • ${m.final_result}`;
    } else {
      tooltip.innerHTML = `<strong style="color:${nearest.color}">${nearest.label}</strong>`;
    }
    tooltip.style.left = `${nearest.sx}px`;
    tooltip.style.top = `${nearest.sy}px`;
    tooltip.classList.add("visible");
  } else if (tooltip) {
    tooltip.classList.remove("visible");
  }
}

function startPca3DLoop() {
  if (pca3DState.rafId) cancelAnimationFrame(pca3DState.rafId);
  const loop = () => {
    if (pca3DState.mode !== "3d") {
      pca3DState.rafId = null;
      return;
    }
    drawPca3DFrame();
    pca3DState.rafId = requestAnimationFrame(loop);
  };
  loop();
}

function renderPcaChart() {
  setupPca3DControls();
  renderPca3DLegend();
  if (pca3DState.mode === "3d") {
    startPca3DLoop();
  } else {
    renderPca2DChart();
  }
}

function renderPca2DChart() {
  destroyChart("pca");
  const t = getChartTheme();
  const modFilter = document.getElementById("pcaModuleFilter").value;
  const resFilter = document.getElementById("pcaResultFilter").value;
  const profiles = getActiveProfiles();
  const clusterKey = `cluster_k${state.activeK}`;

  const filtered = (state.data.sample_students || []).filter((s) => {
    if (modFilter !== "ALL" && s.code_module !== modFilter) return false;
    if (resFilter !== "ALL" && s.final_result !== resFilter) return false;
    return true;
  });

  const datasets = profiles.map((p) => {
    const pts = filtered
      .filter((s) => s[clusterKey] === p.cluster_id)
      .map((s) => ({ x: s.pca_1, y: s.pca_2, meta: s }));
    return {
      label: `C${p.cluster_id}: ${p.short_name}`,
      data: pts,
      backgroundColor: p.color + "88",
      borderColor: p.color,
      pointRadius: 3.3,
      pointHoverRadius: 6.5,
    };
  });

  datasets.push({
    label: "Centroid Klaster",
    data: profiles.map((p) => ({
      x: p.centroid_pca[0],
      y: p.centroid_pca[1],
      centroidName: p.name,
    })),
    backgroundColor: t.isDark ? "#F8FAFC" : "#0F172A",
    borderColor: t.isDark ? "#0F172A" : "#FFFFFF",
    borderWidth: 2,
    pointStyle: "rectRot",
    pointRadius: 8.5,
    pointHoverRadius: 11,
  });

  if (state.predictedPoint) {
    datasets.push({
      label: "Siswa Simulasi",
      data: [{ x: state.predictedPoint[0], y: state.predictedPoint[1] }],
      backgroundColor: "#EC4899",
      borderColor: "#FFFFFF",
      borderWidth: 2,
      pointStyle: "star",
      pointRadius: 12,
      pointHoverRadius: 15,
    });
  }

  const ev = state.data.pca.explained_variance_ratio;
  const ctx = document.getElementById("pcaScatterChart").getContext("2d");
  state.charts.pca = new Chart(ctx, {
    type: "scatter",
    data: { datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 650, easing: "easeOutQuart" },
      plugins: {
        legend: {
          position: "bottom",
          labels: { boxWidth: 10, color: t.tick, font: { size: 11 } },
        },
        tooltip: {
          callbacks: {
            label(ctxItem) {
              const raw = ctxItem.raw;
              if (raw.meta) {
                const m = raw.meta;
                return `${ctxItem.dataset.label} | ID ${m.id_student} (${m.code_module}) | Klik: ${m.total_clicks}, Nilai: ${m.avg_score}, ${m.final_result}`;
              }
              if (raw.centroidName) return `Centroid: ${raw.centroidName}`;
              return `${ctxItem.dataset.label} (${raw.x.toFixed(2)}, ${raw.y.toFixed(2)})`;
            },
          },
        },
      },
      scales: {
        x: {
          grid: { color: t.grid },
          ticks: { color: t.tick },
          title: { display: true, color: t.tick, text: `PC 1 (${(ev[0] * 100).toFixed(1)}% varians)` },
        },
        y: {
          grid: { color: t.grid },
          ticks: { color: t.tick },
          title: { display: true, color: t.tick, text: `PC 2 (${(ev[1] * 100).toFixed(1)}% varians)` },
        },
      },
    },
  });
}

// =====================================================================
// INTERACTIVE 3D ROTATABLE RADAR CHART (PURE CANVAS, ZERO DEPENDENCIES)
// =====================================================================
const radar3DState = {
  mode: "3d",
  yaw: 0.62,
  pitch: 0.48,
  velYaw: 0,
  velPitch: 0,
  zoom: 1.0,
  autoRotate: true,
  dragging: false,
  lastX: 0,
  lastY: 0,
  hoverVertex: null,
  focusedClusterId: null,
  rafId: null,
  initialized: false,
  mouseX: -999,
  mouseY: -999,
  projectedVertices: [],
};

function setupRadar3DControls() {
  if (radar3DState.initialized) return;
  radar3DState.initialized = true;

  const canvas = document.getElementById("radar3DCanvas");
  const mode3DBtn = document.getElementById("radarMode3DBtn");
  const mode2DBtn = document.getElementById("radarMode2DBtn");
  const autoBtn = document.getElementById("radarAutoBtn");
  const resetBtn = document.getElementById("radarResetBtn");
  const canvas2D = document.getElementById("radarStyleChart");
  const legendEl = document.getElementById("radar3DLegend");
  const subtitle = document.getElementById("radarSubtitle");

  const applyMode = (mode) => {
    radar3DState.mode = mode;
    const is3D = mode === "3d";
    mode3DBtn?.classList.toggle("active", is3D);
    mode2DBtn?.classList.toggle("active", !is3D);
    if (canvas) canvas.style.display = is3D ? "block" : "none";
    if (canvas2D) canvas2D.style.display = is3D ? "none" : "block";
    if (legendEl) legendEl.style.display = is3D ? "flex" : "none";
    if (autoBtn) autoBtn.style.display = is3D ? "inline-flex" : "none";
    if (resetBtn) resetBtn.style.display = is3D ? "inline-flex" : "none";
    if (subtitle) {
      subtitle.textContent = is3D
        ? "Seret (drag) untuk memutar 3D • Scroll untuk zoom • Klik legend untuk sorot klaster"
        : "Perbandingan rata-rata 4 dimensi aktivitas VLE, skor, dan ketepatan waktu";
    }
    if (is3D) {
      startRadar3DLoop();
    } else {
      renderRadar2DChart();
    }
  };

  mode3DBtn?.addEventListener("click", () => applyMode("3d"));
  mode2DBtn?.addEventListener("click", () => applyMode("2d"));

  autoBtn?.addEventListener("click", () => {
    radar3DState.autoRotate = !radar3DState.autoRotate;
    autoBtn.classList.toggle("active", radar3DState.autoRotate);
  });

  resetBtn?.addEventListener("click", () => {
    radar3DState.yaw = 0.62;
    radar3DState.pitch = 0.48;
    radar3DState.velYaw = 0;
    radar3DState.velPitch = 0;
    radar3DState.zoom = 1.0;
    radar3DState.focusedClusterId = null;
    renderRadar3DLegend();
  });

  if (!canvas) return;

  const startDrag = (x, y) => {
    radar3DState.dragging = true;
    radar3DState.lastX = x;
    radar3DState.lastY = y;
    radar3DState.velYaw = 0;
    radar3DState.velPitch = 0;
  };

  const moveDrag = (x, y) => {
    const rect = canvas.getBoundingClientRect();
    radar3DState.mouseX = x - rect.left;
    radar3DState.mouseY = y - rect.top;

    if (!radar3DState.dragging) return;
    const dx = x - radar3DState.lastX;
    const dy = y - radar3DState.lastY;
    radar3DState.lastX = x;
    radar3DState.lastY = y;
    radar3DState.velYaw = dx * 0.008;
    radar3DState.velPitch = dy * 0.007;
    radar3DState.yaw += radar3DState.velYaw;
    radar3DState.pitch = Math.max(-0.25, Math.min(1.28, radar3DState.pitch + radar3DState.velPitch));
  };

  const endDrag = () => {
    radar3DState.dragging = false;
  };

  canvas.addEventListener("mousedown", (e) => startDrag(e.clientX, e.clientY));
  window.addEventListener("mousemove", (e) => moveDrag(e.clientX, e.clientY));
  window.addEventListener("mouseup", endDrag);

  canvas.addEventListener("touchstart", (e) => {
    if (e.touches[0]) startDrag(e.touches[0].clientX, e.touches[0].clientY);
  }, { passive: true });
  canvas.addEventListener("touchmove", (e) => {
    if (e.touches[0]) moveDrag(e.touches[0].clientX, e.touches[0].clientY);
  }, { passive: true });
  canvas.addEventListener("touchend", endDrag);

  canvas.addEventListener("mouseleave", () => {
    radar3DState.mouseX = -999;
    radar3DState.mouseY = -999;
  });

  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    radar3DState.zoom = Math.max(0.68, Math.min(1.48, radar3DState.zoom - e.deltaY * 0.0008));
  }, { passive: false });
}

function renderRadar3DLegend() {
  const legendEl = document.getElementById("radar3DLegend");
  if (!legendEl || !state.data) return;
  const profiles = getActiveProfiles();
  legendEl.innerHTML = profiles
    .map((p) => {
      const focused = radar3DState.focusedClusterId;
      const cls = focused === null ? "" : focused === p.cluster_id ? "active" : "dimmed";
      return `
        <button type="button" class="r3d-pill ${cls}" data-cid="${p.cluster_id}" style="--pill-color:${p.color}">
          <span class="r3d-dot" style="background:${p.color}"></span>
          <span>C${p.cluster_id}: ${p.short_name}</span>
        </button>`;
    })
    .join("");

  legendEl.querySelectorAll(".r3d-pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      const cid = Number(btn.dataset.cid);
      radar3DState.focusedClusterId = radar3DState.focusedClusterId === cid ? null : cid;
      renderRadar3DLegend();
    });
  });
}

function drawRadar3DFrame() {
  const canvas = document.getElementById("radar3DCanvas");
  if (!canvas || !state.data || radar3DState.mode !== "3d") return;
  const rect = canvas.parentElement.getBoundingClientRect();
  if (rect.width < 10 || rect.height < 10) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = rect.width;
  const h = rect.height;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  // Smooth inertia + optional auto-rotate
  if (!radar3DState.dragging) {
    radar3DState.yaw += radar3DState.velYaw;
    radar3DState.pitch = Math.max(-0.25, Math.min(1.28, radar3DState.pitch + radar3DState.velPitch));
    radar3DState.velYaw *= 0.92;
    radar3DState.velPitch *= 0.92;
    if (radar3DState.autoRotate && Math.abs(radar3DState.velYaw) < 0.001) {
      radar3DState.yaw += 0.0042;
    }
  }

  const isDark = state.theme === "dark";
  const profiles = getActiveProfiles();
  const labels = ["Intensitas Klik", "Hari Aktif", "Konten (%)", "Kolaboratif (%)", "Praktik/Kuis (%)", "Rata² Nilai"];
  const maxClicks = Math.max(...profiles.map((p) => p.metrics.total_clicks_mean), 1);
  const maxDays = Math.max(...profiles.map((p) => p.metrics.active_days_mean), 1);
  const nAxes = labels.length;

  const baseR = Math.min(w, h) * 0.34 * radar3DState.zoom;
  const stackSpan = Math.min(w, h) * 0.28 * radar3DState.zoom;
  const fov = 720;
  const cosY = Math.cos(radar3DState.yaw);
  const sinY = Math.sin(radar3DState.yaw);
  const cosP = Math.cos(radar3DState.pitch);
  const sinP = Math.sin(radar3DState.pitch);

  const project = (x, y, z) => {
    // Rotate around Y (yaw)
    const x1 = x * cosY - z * sinY;
    const z1 = x * sinY + z * cosY;
    // Rotate around X (pitch)
    const y2 = y * cosP - z1 * sinP;
    const z2 = y * sinP + z1 * cosP;
    const scale = fov / (fov + z2 + 340);
    return {
      sx: w / 2 + x1 * scale,
      sy: h / 2 + y2 * scale + 6,
      depth: z2,
      scale,
    };
  };

  // Draw concentric 3D base grid rings
  const baseY = stackSpan * 0.52;
  const gridColor = isDark ? "rgba(255,255,255,0.11)" : "rgba(28,25,23,0.12)";
  const goldGrid = isDark ? "rgba(212,175,55,0.28)" : "rgba(158,123,31,0.28)";

  for (let lv = 1; lv <= 4; lv++) {
    const r = baseR * (lv / 4);
    ctx.beginPath();
    for (let i = 0; i <= nAxes; i++) {
      const a = (i % nAxes) * (Math.PI * 2 / nAxes) - Math.PI / 2;
      const p = project(Math.cos(a) * r, baseY, Math.sin(a) * r);
      if (i === 0) ctx.moveTo(p.sx, p.sy);
      else ctx.lineTo(p.sx, p.sy);
    }
    ctx.strokeStyle = lv === 4 ? goldGrid : gridColor;
    ctx.lineWidth = lv === 4 ? 1.25 : 0.8;
    ctx.stroke();
  }

  // Draw radial spokes + vertical ceiling pillars + floating labels
  const topY = -stackSpan * 0.55;
  ctx.font = "600 11px Inter, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  for (let i = 0; i < nAxes; i++) {
    const a = i * (Math.PI * 2 / nAxes) - Math.PI / 2;
    const cx = Math.cos(a) * baseR;
    const cz = Math.sin(a) * baseR;
    const pBase = project(0, baseY, 0);
    const pOuter = project(cx, baseY, cz);
    const pTop = project(cx, topY, cz);

    // Base spoke
    ctx.beginPath();
    ctx.moveTo(pBase.sx, pBase.sy);
    ctx.lineTo(pOuter.sx, pOuter.sy);
    ctx.strokeStyle = gridColor;
    ctx.lineWidth = 0.9;
    ctx.stroke();

    // Vertical pillar
    ctx.beginPath();
    ctx.moveTo(pOuter.sx, pOuter.sy);
    ctx.lineTo(pTop.sx, pTop.sy);
    ctx.strokeStyle = isDark ? "rgba(212,175,55,0.16)" : "rgba(158,123,31,0.16)";
    ctx.lineWidth = 0.8;
    ctx.stroke();

    // Floating label slightly outside outer ring
    const pLabel = project(Math.cos(a) * (baseR + 30), baseY * 0.92, Math.sin(a) * (baseR + 30));
    ctx.fillStyle = isDark ? "#E5E7EB" : "#1C1917";
    ctx.fillText(labels[i], pLabel.sx, pLabel.sy);
  }

  // Center vertical spine
  const spBot = project(0, baseY, 0);
  const spTop = project(0, topY, 0);
  ctx.beginPath();
  ctx.moveTo(spBot.sx, spBot.sy);
  ctx.lineTo(spTop.sx, spTop.sy);
  ctx.strokeStyle = goldGrid;
  ctx.setLineDash([4, 4]);
  ctx.stroke();
  ctx.setLineDash([]);

  // Build 3D cluster layers sorted back-to-front by average depth
  const layers = profiles.map((p, idx) => {
    const m = p.metrics;
    const vals = [
      Math.round((100 * m.total_clicks_mean) / maxClicks),
      Math.round((100 * m.active_days_mean) / maxDays),
      m.ratio_content_pct,
      m.ratio_collaborative_pct,
      m.ratio_practice_pct,
      m.avg_score_mean,
    ];
    const frac = profiles.length > 1 ? idx / (profiles.length - 1) : 0.5;
    const layerY = topY + frac * (baseY - topY) * 0.86;
    const pts = vals.map((v, i) => {
      const a = i * (Math.PI * 2 / nAxes) - Math.PI / 2;
      const r = baseR * Math.max(0.06, v / 100);
      const pr = project(Math.cos(a) * r, layerY, Math.sin(a) * r);
      return { ...pr, value: v, axisLabel: labels[i] };
    });
    const avgDepth = pts.reduce((acc, q) => acc + q.depth, 0) / pts.length;
    return { profile: p, pts, avgDepth, layerY };
  });

  layers.sort((a, b) => b.avgDepth - a.avgDepth);

  // Draw layers & collect projected vertices for hover hit-testing
  const vertices = [];
  const focused = radar3DState.focusedClusterId;

  for (const layer of layers) {
    const p = layer.profile;
    const isFocused = focused === null || focused === p.cluster_id;
    const fillAlpha = focused === null ? "2A" : isFocused ? "48" : "0C";
    const strokeAlpha = focused === null ? "EE" : isFocused ? "FF" : "28";

    ctx.beginPath();
    layer.pts.forEach((pt, i) => {
      if (i === 0) ctx.moveTo(pt.sx, pt.sy);
      else ctx.lineTo(pt.sx, pt.sy);
    });
    ctx.closePath();
    ctx.fillStyle = p.color + fillAlpha;
    ctx.fill();
    ctx.strokeStyle = p.color + strokeAlpha;
    ctx.lineWidth = isFocused && focused !== null ? 2.8 : 1.75;
    ctx.stroke();

    // Vertices
    for (const pt of layer.pts) {
      ctx.beginPath();
      ctx.arc(pt.sx, pt.sy, (isFocused && focused !== null ? 4.4 : 3.1) * Math.max(0.75, pt.scale), 0, Math.PI * 2);
      ctx.fillStyle = isFocused ? p.color : p.color + "33";
      ctx.fill();
      if (isFocused) {
        ctx.strokeStyle = isDark ? "#0A0A0A" : "#FFFFFF";
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      if (isFocused) {
        vertices.push({
          sx: pt.sx,
          sy: pt.sy,
          cluster: `C${p.cluster_id}: ${p.short_name}`,
          color: p.color,
          axis: pt.axisLabel,
          value: pt.value,
        });
      }
    }
  }

  // Hover tooltip hit-test
  const tooltip = document.getElementById("radar3DTooltip");
  let nearest = null;
  let bestDist = 18;
  for (const v of vertices) {
    const d = Math.hypot(v.sx - radar3DState.mouseX, v.sy - radar3DState.mouseY);
    if (d < bestDist) {
      bestDist = d;
      nearest = v;
    }
  }

  if (tooltip && nearest) {
    tooltip.innerHTML = `<strong style="color:${nearest.color}">${nearest.cluster}</strong><br>${nearest.axis}: <strong>${nearest.value}</strong>`;
    tooltip.style.left = `${nearest.sx}px`;
    tooltip.style.top = `${nearest.sy}px`;
    tooltip.classList.add("visible");
  } else if (tooltip) {
    tooltip.classList.remove("visible");
  }
}

function startRadar3DLoop() {
  if (radar3DState.rafId) cancelAnimationFrame(radar3DState.rafId);
  const loop = () => {
    if (radar3DState.mode !== "3d") {
      radar3DState.rafId = null;
      return;
    }
    drawRadar3DFrame();
    radar3DState.rafId = requestAnimationFrame(loop);
  };
  loop();
}

function renderRadarChart() {
  setupRadar3DControls();
  renderRadar3DLegend();
  if (radar3DState.mode === "3d") {
    startRadar3DLoop();
  } else {
    renderRadar2DChart();
  }
}

function renderRadar2DChart() {
  destroyChart("radar");
  const t = getChartTheme();
  const profiles = getActiveProfiles();
  const maxClicks = Math.max(...profiles.map((p) => p.metrics.total_clicks_mean), 1);
  const maxDays = Math.max(...profiles.map((p) => p.metrics.active_days_mean), 1);

  const datasets = profiles.map((p) => {
    const m = p.metrics;
    return {
      label: `C${p.cluster_id}: ${p.short_name}`,
      data: [
        Math.round((100 * m.total_clicks_mean) / maxClicks),
        Math.round((100 * m.active_days_mean) / maxDays),
        m.ratio_content_pct,
        m.ratio_collaborative_pct,
        m.ratio_practice_pct,
        m.avg_score_mean,
      ],
      borderColor: p.color,
      backgroundColor: p.color + "24",
      borderWidth: 2,
      pointRadius: 3.2,
      pointHoverRadius: 5.5,
    };
  });

  const ctx = document.getElementById("radarStyleChart").getContext("2d");
  state.charts.radar = new Chart(ctx, {
    type: "radar",
    data: {
      labels: ["Intensitas Klik", "Hari Aktif", "Konten (%)", "Kolaboratif (%)", "Praktik/Kuis (%)", "Rata² Nilai"],
      datasets,
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 750, easing: "easeOutQuart" },
      plugins: {
        legend: {
          position: "bottom",
          labels: { boxWidth: 10, color: t.tick, font: { size: 11 } },
        },
      },
      scales: {
        r: {
          min: 0,
          max: 100,
          grid: { color: t.grid },
          angleLines: { color: t.grid },
          pointLabels: { color: t.tick, font: { size: 11, weight: "600" } },
          ticks: { stepSize: 25, color: t.tick, backdropColor: "transparent" },
        },
      },
    },
  });
}

function renderOutcomeStackedChart() {
  destroyChart("outcome");
  const t = getChartTheme();
  const profiles = getActiveProfiles();
  const labels = profiles.map((p) => `C${p.cluster_id}: ${p.short_name}`);
  const categories = [
    { key: "Distinction", color: "#059669" },
    { key: "Pass", color: "#3B82F6" },
    { key: "Fail", color: "#F59E0B" },
    { key: "Withdrawn", color: "#EF4444" },
  ];

  const datasets = categories.map((cat) => ({
    label: cat.key,
    backgroundColor: cat.color,
    borderRadius: 4,
    data: profiles.map((p) => {
      const cnt = (p.final_result_counts && p.final_result_counts[cat.key]) || 0;
      return Number(((100 * cnt) / Math.max(p.count, 1)).toFixed(1));
    }),
  }));

  const ctx = document.getElementById("outcomeStackedChart").getContext("2d");
  state.charts.outcome = new Chart(ctx, {
    type: "bar",
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 750, easing: "easeOutQuart" },
      plugins: { legend: { position: "bottom", labels: { color: t.tick } } },
      scales: {
        x: { stacked: true, grid: { display: false }, ticks: { color: t.tick } },
        y: {
          stacked: true,
          max: 100,
          grid: { color: t.grid },
          ticks: { color: t.tick },
          title: { display: true, color: t.tick, text: "Persentase (%)" },
        },
      },
    },
  });
}

function renderElbowSilhouetteChart() {
  destroyChart("elbow");
  const t = getChartTheme();
  const evals = state.data.k_evaluations || [];
  const ctx = document.getElementById("elbowSilhouetteChart").getContext("2d");
  state.charts.elbow = new Chart(ctx, {
    type: "line",
    data: {
      labels: evals.map((e) => `K=${e.k}`),
      datasets: [
        {
          label: "Inertia (WCSS)",
          data: evals.map((e) => e.inertia),
          borderColor: "#6366F1",
          backgroundColor: "#6366F122",
          yAxisID: "y",
          tension: 0.32,
          borderWidth: 2.8,
          pointRadius: evals.map((e) => (e.k === state.activeK ? 7 : 4)),
          pointBackgroundColor: "#6366F1",
        },
        {
          label: "Silhouette Score",
          data: evals.map((e) => e.silhouette),
          borderColor: "#10B981",
          backgroundColor: "#10B98122",
          yAxisID: "y1",
          tension: 0.32,
          borderWidth: 2.8,
          pointRadius: evals.map((e) => (e.k === state.activeK ? 7 : 4)),
          pointBackgroundColor: "#10B981",
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 750, easing: "easeOutQuart" },
      plugins: { legend: { position: "bottom", labels: { color: t.tick } } },
      scales: {
        x: { grid: { color: t.grid }, ticks: { color: t.tick } },
        y: {
          type: "linear",
          position: "left",
          grid: { color: t.grid },
          ticks: { color: t.tick },
          title: { display: true, color: t.tick, text: "Inertia" },
        },
        y1: {
          type: "linear",
          position: "right",
          grid: { drawOnChartArea: false },
          ticks: { color: t.tick },
          title: { display: true, color: t.tick, text: "Silhouette" },
        },
      },
    },
  });
}

function renderActivityBarChart() {
  destroyChart("activity");
  const t = getChartTheme();
  const raw = state.data.dataset_summary.global_activity_clicks || {};
  const mapping = state.data.activity_group_mapping || {};
  const actToColor = {};
  for (const [grp, list] of Object.entries(mapping)) {
    for (const act of list) {
      actToColor[act] = ACTIVITY_GROUP_COLORS[grp] || "#64748B";
    }
  }

  const topEntries = Object.entries(raw).slice(0, 12);
  const ctx = document.getElementById("activityBarChart").getContext("2d");
  state.charts.activity = new Chart(ctx, {
    type: "bar",
    data: {
      labels: topEntries.map(([k]) => k),
      datasets: [
        {
          label: "Total Klik VLE",
          data: topEntries.map(([, v]) => v),
          backgroundColor: topEntries.map(([k]) => actToColor[k] || "#64748B"),
          borderRadius: 8,
        },
      ],
    },
    options: {
      indexAxis: "y",
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 850, easing: "easeOutQuart" },
      plugins: { legend: { display: false } },
      scales: {
        x: {
          grid: { color: t.grid },
          ticks: { color: t.tick },
          title: { display: true, color: t.tick, text: "Jumlah Total Klik" },
        },
        y: { grid: { display: false }, ticks: { color: t.tick, font: { weight: "600" } } },
      },
    },
  });
}

function renderModuleTable() {
  const tbody = document.querySelector("#moduleTable tbody");
  const mods = state.data.module_breakdown || [];
  tbody.innerHTML = mods
    .map(
      (m) => `
      <tr>
        <td><strong>Modul ${m.code_module}</strong></td>
        <td>${fmtInt(m.total_students)}</td>
        <td>${fmtInt(m.avg_clicks)}</td>
        <td>${m.avg_active_days} hari</td>
        <td>${m.avg_score}</td>
        <td><strong>${m.pass_rate}%</strong></td>
      </tr>`
    )
    .join("");
}

async function handleRecluster(e) {
  e.preventDefault();
  const mod = document.getElementById("reclusterModule").value;
  const k = Number(document.getElementById("reclusterK").value);
  const out = document.getElementById("reclusterResult");
  const btn = document.getElementById("reclusterBtn");
  const origText = btn.querySelector(".btn-label").textContent;
  btn.disabled = true;
  btn.querySelector(".btn-label").textContent = "Memproses...";

  out.innerHTML = `
    <div class="shimmer-box" style="width:75%"></div>
    <div class="shimmer-box" style="width:100%;height:34px"></div>
    <div class="shimmer-box" style="width:100%;height:34px"></div>
    <div class="shimmer-box" style="width:92%;height:34px"></div>
  `;

  try {
    const res = await fetch("/api/recluster", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ module: mod, k }),
    });
    const data = await res.json();
    if (!res.ok) {
      out.innerHTML = `<p class="muted">${data.error || "Terjadi kesalahan."}</p>`;
      return;
    }

    out.innerHTML = `
      <div class="kpi-sub" style="margin-bottom:10px;animation:cardEnter .35s ease;">
        Subset: <strong>${mod === "ALL" ? "Semua Modul" : "Modul " + mod}</strong> •
        Sampel: <strong>${fmtInt(data.total_students)}</strong> •
        Silhouette: <strong>${data.silhouette}</strong> •
        Inertia: <strong>${fmtInt(data.inertia)}</strong>
      </div>
      <div class="table-responsive" style="animation:cardEnter .45s ease;">
        <table class="data-table">
          <thead>
            <tr>
              <th>Klaster</th>
              <th>Jumlah</th>
              <th>Klik</th>
              <th>Konten</th>
              <th>Forum</th>
              <th>Kuis</th>
              <th>Nilai</th>
              <th>Lulus</th>
            </tr>
          </thead>
          <tbody>
            ${data.clusters
              .map(
                (c) => `
              <tr>
                <td><strong>C${c.cluster_id}</strong></td>
                <td>${fmtInt(c.count)} (${c.percentage}%)</td>
                <td>${fmtInt(c.avg_clicks)}</td>
                <td>${c.ratio_content_pct}%</td>
                <td>${c.ratio_collaborative_pct}%</td>
                <td>${c.ratio_practice_pct}%</td>
                <td>${c.avg_score}</td>
                <td><strong>${c.pass_distinction_rate}%</strong></td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>`;
    showToast(`Live K-Means selesai (${mod === "ALL" ? "Semua Modul" : "Modul " + mod}, K=${k})`, "#10B981");
  } catch {
    out.innerHTML = '<p class="muted">Endpoint live K-Means membutuhkan backend server Python (<code>python server.py</code>).</p>';
    showToast("Server Python belum aktif untuk live re-clustering", "#F59E0B");
  } finally {
    btn.disabled = false;
    btn.querySelector(".btn-label").textContent = origText;
  }
}

function predictClientFallback(payload) {
  const profiles = getActiveProfiles();
  const totalClicks = Math.max(0, payload.total_clicks);
  const activeDays = Math.max(0, payload.active_days);
  const wSum = payload.pct_content + payload.pct_collaborative + payload.pct_practice + payload.pct_exploratory;
  const rCont = wSum > 0 ? payload.pct_content / wSum : 0;
  const rCol = wSum > 0 ? payload.pct_collaborative / wSum : 0;
  const rPrac = wSum > 0 ? payload.pct_practice / wSum : 0;
  const rExp = wSum > 0 ? payload.pct_exploratory / wSum : 0;

  const raw = [
    Math.log1p(totalClicks),
    activeDays,
    activeDays > 0 ? totalClicks / activeDays : 0,
    payload.activity_diversity,
    rCont,
    rCol,
    rPrac,
    rExp,
    payload.early_clicks_pct / 100,
    payload.avg_score,
    payload.assessments_submitted,
    payload.timeliness_score,
  ];
  const mean = state.data.scaler.mean;
  const scale = state.data.scaler.scale;
  const z = raw.map((v, i) => (v - mean[i]) / (scale[i] || 1));

  const comp = state.data.pca.components;
  const pcaPt = [
    z.reduce((acc, v, i) => acc + v * comp[0][i], 0),
    z.reduce((acc, v, i) => acc + v * comp[1][i], 0),
    comp[2] ? z.reduce((acc, v, i) => acc + v * comp[2][i], 0) : 0,
  ];

  const distances = profiles
    .map((p) => {
      const dist = Math.sqrt(
        p.centroid_scaled.reduce((acc, c, i) => acc + (z[i] - c) ** 2, 0)
      );
      return {
        cluster_id: p.cluster_id,
        name: p.name,
        short_name: p.short_name,
        color: p.color,
        distance: Number(dist.toFixed(4)),
      };
    })
    .sort((a, b) => a.distance - b.distance);

  const predicted = profiles.find((p) => p.cluster_id === distances[0].cluster_id);
  return { predicted_cluster: predicted, distances, pca_point: pcaPt };
}

async function runPrediction(notify = false) {
  const payload = {
    k: state.activeK,
    total_clicks: Number(document.getElementById("inClicks").value),
    active_days: Number(document.getElementById("inDays").value),
    activity_diversity: Number(document.getElementById("inDiversity").value),
    early_clicks_pct: Number(document.getElementById("inEarly").value),
    avg_score: Number(document.getElementById("inScore").value),
    assessments_submitted: Number(document.getElementById("inAssess").value),
    pct_content: Number(document.getElementById("inContent").value),
    pct_collaborative: Number(document.getElementById("inCollab").value),
    pct_practice: Number(document.getElementById("inPractice").value),
    pct_exploratory: Number(document.getElementById("inExplore").value),
    timeliness_score: Number(document.getElementById("inTimeliness").value),
  };

  let result;
  try {
    const res = await fetch("/api/predict", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error("Fallback");
    result = await res.json();
  } catch {
    result = predictClientFallback(payload);
  }

  state.predictedPoint = result.pca_point;
  renderPcaChart();

  const p = result.predicted_cluster;
  const maxDist = Math.max(...result.distances.map((d) => d.distance), 1);

  document.getElementById("predictOutput").innerHTML = `
    <div class="predict-hero updated" style="border-left-color:${p.color}">
      <span class="cluster-badge" style="background:${p.color}">Klaster ${p.cluster_id} • ${p.learning_style}</span>
      <h4>${p.name}</h4>
      <p class="cluster-desc">${p.description}</p>
      <p style="font-size:0.83rem;margin-top:8px;"><strong>Rekomendasi:</strong> ${p.recommendation}</p>
    </div>

    <div>
      <div style="font-size:0.81rem;font-weight:700;margin-bottom:9px;color:var(--text-muted);">Jarak Euclidean ke Setiap Centroid (Makin Kecil Makin Dekat)</div>
      <div class="distance-list">
        ${result.distances
          .map((d, idx) => {
            const pct = Math.min(100, (100 * d.distance) / maxDist);
            return `
            <div class="dist-row ${idx === 0 ? "best-match" : ""}">
              <span>${idx === 0 ? "★ " : ""}C${d.cluster_id}: ${d.short_name}</span>
              <div class="bar-track"><div class="bar-fill" style="--target-w:${pct}%;background:${d.color}"></div></div>
              <span style="text-align:right;font-family:'JetBrains Mono',monospace;">${d.distance.toFixed(2)}</span>
            </div>`;
          })
          .join("")}
      </div>
    </div>`;

  if (notify) {
    showToast(`Dipetakan ke C${p.cluster_id}: ${p.short_name}`, p.color);
  }
}

function openStudentModal(row) {
  const lookup = getClusterLookup();
  const c = lookup[row.cluster_id] || {
    name: `Klaster ${row.cluster_id}`,
    short_name: `C${row.cluster_id}`,
    color: "#64748B",
    learning_style: "-",
    recommendation: "-",
    metrics: { total_clicks_mean: 0, avg_score_mean: 0 },
  };
  const m = c.metrics || { total_clicks_mean: 0, avg_score_mean: 0 };
  const diffClicks = row.total_clicks - m.total_clicks_mean;
  const diffScore = row.avg_score - m.avg_score_mean;

  document.getElementById("modalTitle").textContent = `Siswa #${row.id_student} • Modul ${row.code_module}`;
  document.getElementById("modalBody").innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
      <span class="cluster-badge" style="background:${c.color}">C${row.cluster_id}: ${c.name}</span>
      <span class="status-chip chip-${row.final_result}">${row.final_result}</span>
    </div>

    <div class="modal-stat-grid">
      <div class="modal-stat"><span>Total Klik VLE</span><strong>${fmtInt(row.total_clicks)}</strong></div>
      <div class="modal-stat"><span>Hari Aktif</span><strong>${row.active_days} hr</strong></div>
      <div class="modal-stat"><span>Rata² Nilai</span><strong>${row.avg_score}</strong></div>
      <div class="modal-stat"><span>Presentasi</span><strong>${row.code_presentation}</strong></div>
      <div class="modal-stat"><span>Usia / Gender</span><strong>${row.age_band} / ${row.gender}</strong></div>
      <div class="modal-stat"><span>Tugas Dikirim</span><strong>${row.assessments_submitted ?? "-"}</strong></div>
    </div>

    <div class="style-bars">
      ${renderBarRow("Konten", row.ratio_content, "#06B6D4")}
      ${renderBarRow("Kolaboratif", row.ratio_collaborative, "#F59E0B")}
      ${renderBarRow("Praktik/Kuis", row.ratio_practice, "#6366F1")}
      ${renderBarRow("Eksploratif", row.ratio_exploratory ?? 0, "#8B5CF6")}
    </div>

    <div class="modal-compare">
      <strong>Perbandingan vs Rata-rata Klaster C${row.cluster_id}:</strong><br>
      Klik VLE: <strong>${diffClicks >= 0 ? "+" : ""}${fmtInt(diffClicks)}</strong> dari rata-rata klaster (${fmtInt(m.total_clicks_mean)}) •
      Nilai: <strong>${diffScore >= 0 ? "+" : ""}${diffScore.toFixed(1)}</strong> dari rata-rata (${m.avg_score_mean})
    </div>

    <div class="cluster-rec" style="--cluster-color:${c.color}">
      <strong>Rekomendasi Pedagogis:</strong> ${c.recommendation}
    </div>
  `;

  const modal = document.getElementById("studentModal");
  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");
}

async function loadStudentsTable() {
  const q = document.getElementById("studentSearch").value.trim();
  const mod = document.getElementById("tblModuleFilter").value;
  const resVal = document.getElementById("tblResultFilter").value;
  const cid = document.getElementById("tblClusterFilter").value;

  let data;
  try {
    const qs = new URLSearchParams({
      k: String(state.activeK),
      module: mod,
      result: resVal,
      cluster: cid,
      q,
      sort_by: state.sortBy,
      sort_dir: state.sortDir,
      page: String(state.tablePage),
      page_size: "12",
    });
    const res = await fetch(`/api/students?${qs.toString()}`);
    if (!res.ok) throw new Error("Fallback");
    data = await res.json();
  } catch {
    const cKey = `cluster_k${state.activeK}`;
    const filtered = (state.data.sample_students || []).filter((s) => {
      if (mod !== "ALL" && s.code_module !== mod) return false;
      if (resVal !== "ALL" && s.final_result !== resVal) return false;
      if (cid !== "ALL" && String(s[cKey]) !== cid) return false;
      if (q && !String(s.id_student).includes(q) && !s.code_module.toLowerCase().includes(q.toLowerCase())) return false;
      return true;
    });
    filtered.sort((a, b) => {
      const av = Number(a[state.sortBy] ?? 0);
      const bv = Number(b[state.sortBy] ?? 0);
      return state.sortDir === "asc" ? av - bv : bv - av;
    });
    const pageSize = 12;
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const start = (state.tablePage - 1) * pageSize;
    data = {
      total,
      page: state.tablePage,
      total_pages: totalPages,
      rows: filtered.slice(start, start + pageSize).map((r) => ({ ...r, cluster_id: r[cKey] })),
    };
  }

  state.tableTotalPages = data.total_pages;
  state.tableRows = data.rows;
  const lookup = getClusterLookup();
  const tbody = document.querySelector("#studentsTable tbody");

  if (!data.rows.length) {
    tbody.innerHTML = '<tr><td colspan="10" style="text-align:center;color:var(--text-muted);padding:24px;">Tidak ada siswa yang cocok dengan filter.</td></tr>';
  } else {
    tbody.innerHTML = data.rows
      .map((r, idx) => {
        const c = lookup[r.cluster_id] || { short_name: `C${r.cluster_id}`, color: "#64748B" };
        return `
        <tr class="clickable-row" data-row-idx="${idx}" style="--row-idx:${idx}" title="Klik untuk melihat detail profil siswa">
          <td><code>${r.id_student}</code></td>
          <td>${r.code_module} (${r.code_presentation})</td>
          <td><span class="status-chip chip-${r.final_result}">${r.final_result}</span></td>
          <td>${fmtInt(r.total_clicks)}</td>
          <td>${r.active_days} hr</td>
          <td>${r.ratio_content}%</td>
          <td>${r.ratio_collaborative}%</td>
          <td>${r.ratio_practice}%</td>
          <td><strong>${r.avg_score}</strong></td>
          <td>
            <span class="cluster-pill">
              <span class="cluster-dot" style="background:${c.color}"></span>
              C${r.cluster_id}: ${c.short_name}
            </span>
          </td>
        </tr>`;
      })
      .join("");

    tbody.querySelectorAll("tr.clickable-row").forEach((tr) => {
      tr.addEventListener("click", () => {
        const row = state.tableRows[Number(tr.dataset.rowIdx)];
        if (row) openStudentModal(row);
      });
    });
  }

  document.getElementById("paginationInfo").textContent =
    `Halaman ${data.page} dari ${data.total_pages} (${fmtInt(data.total)} siswa)`;
  document.getElementById("prevPageBtn").disabled = data.page <= 1;
  document.getElementById("nextPageBtn").disabled = data.page >= data.total_pages;
}

document.addEventListener("DOMContentLoaded", init);
