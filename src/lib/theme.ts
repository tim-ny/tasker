import { computed, ref, watch } from "vue";

/**
 * Light / dark / system theme (spec §7: follow the system, manual override).
 * The `dark` class lives on <html>; Nuxt UI components pick it up through
 * the CSS variables in assets/main.css. The first paint is handled by
 * public/theme-init.js reading the same localStorage key.
 */

export type ThemeMode = "light" | "dark" | "system";

const STORAGE_KEY = "theme-mode";
const SYSTEM_DARK_QUERY = "(prefers-color-scheme: dark)";

function systemPrefersDark(): boolean {
  return window.matchMedia(SYSTEM_DARK_QUERY).matches;
}

function readStoredMode(): ThemeMode {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    if (value === "light" || value === "dark") return value;
  } catch {
    // localStorage unavailable — treat as system
  }
  return "system";
}

export const themeMode = ref<ThemeMode>(readStoredMode());
const systemDark = ref(systemPrefersDark());

function applyTheme() {
  const dark = themeMode.value === "dark" || (themeMode.value === "system" && systemDark.value);
  document.documentElement.classList.toggle("dark", dark);
  try {
    // Mirror into the key @nuxt/ui's color-mode machinery uses, so nothing
    // else can disagree with our choice on the next load.
    localStorage.setItem("vueuse-color-scheme", themeMode.value === "system" ? "auto" : themeMode.value);
  } catch {
    // ignore
  }
}

watch([themeMode, systemDark], applyTheme, { immediate: true });

window.matchMedia(SYSTEM_DARK_QUERY).addEventListener("change", (event) => {
  systemDark.value = event.matches;
});

/** Effective darkness — true when the app is currently rendering dark. */
export const themeDark = computed(
  () => themeMode.value === "dark" || (themeMode.value === "system" && systemDark.value),
);

export function setTheme(next: ThemeMode): void {
  themeMode.value = next;
}

/** Cycles system → light → dark → system (used by the header toggle). */
export function cycleTheme(): void {
  themeMode.value =
    themeMode.value === "system" ? "light" : themeMode.value === "light" ? "dark" : "system";
}
