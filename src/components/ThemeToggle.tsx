"use client";

export const THEME_KEY = "jc_theme";
const THEME_COLOR = { dark: "#050d1c", light: "#0047ab" } as const;

/** Dark / light switch. Synced with layout.tsx boot script via [data-theme]. */
export function ThemeToggle() {
  function toggle() {
    const root = document.documentElement;
    const next = root.dataset.theme === "light" ? "dark" : "light";
    root.classList.add("theme-anim");
    root.dataset.theme = next;
    root.style.colorScheme = next;
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", THEME_COLOR[next]));
    try {
      window.localStorage.setItem(THEME_KEY, next);
    } catch {
      /* ignore private mode errors */
    }
    window.setTimeout(() => root.classList.remove("theme-anim"), 650);
  }

  return (
    <button
      className="btn btn-sm theme-toggle"
      type="button"
      onClick={toggle}
      title="สลับโหมด มืด / สว่าง"
      aria-label="สลับโหมด มืด / สว่าง"
    >
      <span className="tt-track" aria-hidden="true">
        <span className="tt-knob">
          <span className="tt-ico tt-moon">🌙</span>
          <span className="tt-ico tt-sun">☀️</span>
        </span>
      </span>
      <span className="tt-lbl tt-dark">มืด</span>
      <span className="tt-lbl tt-light">สว่าง</span>
    </button>
  );
}
