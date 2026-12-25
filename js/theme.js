(() => {
  const STORAGE_KEY = "sk-theme";
  const root = document.documentElement;
  const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");

  function getEffectiveTheme() {
    const saved = root.getAttribute("data-theme");
    if (saved === "dark" || saved === "light") return saved;
    return mediaQuery.matches ? "dark" : "light";
  }

  function updateToggleButton(button, theme) {
    if (!button) return;
    const next = theme === "dark" ? "light" : "dark";
    button.setAttribute("aria-label", `Switch to ${next} mode`);
    button.setAttribute("title", `Switch to ${next} mode`);
    button.setAttribute("aria-pressed", String(theme === "dark"));
  }

  function applyTheme(theme, persist = false) {
    root.setAttribute("data-theme", theme);
    if (persist) {
      try {
        localStorage.setItem(STORAGE_KEY, theme);
      } catch {
        // Ignore storage errors in restricted browsing modes
      }
    }
    updateToggleButton(document.getElementById("theme-toggle"), theme);
  }

  function initTheme() {
    const toggle = document.getElementById("theme-toggle");
    updateToggleButton(toggle, getEffectiveTheme());

    if (toggle) {
      toggle.addEventListener("click", () => {
        const next = getEffectiveTheme() === "dark" ? "light" : "dark";
        applyTheme(next, true);
      });
    }

    mediaQuery.addEventListener("change", (event) => {
      let stored = null;
      try {
        stored = localStorage.getItem(STORAGE_KEY);
      } catch {
        stored = null;
      }
      if (stored !== "light" && stored !== "dark") {
        updateToggleButton(toggle, event.matches ? "dark" : "light");
      }
    });
  }

  function initReveals() {
    const targets = document.querySelectorAll(".reveal");
    if (!targets.length) return;

    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (prefersReduced || !("IntersectionObserver" in window)) {
      targets.forEach((el) => el.classList.add("is-visible"));
      return;
    }

    root.classList.add("js-ready");

    const observer = new IntersectionObserver(
      (entries, obs) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            obs.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08, rootMargin: "0px 0px -24px 0px" }
    );

    targets.forEach((el) => observer.observe(el));
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      initTheme();
      initReveals();
    });
  } else {
    initTheme();
    initReveals();
  }
})();
