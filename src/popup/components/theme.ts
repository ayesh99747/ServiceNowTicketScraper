/** Light, dark, or whichever the computer uses. */

/**
 * In the page's own storage, unlike all other settings: that can be read before anything is drawn, so a
 * dark popup does not flash white first. Nothing is lost if it fails, so there is nothing to tell the user.
 */
const KEY = "theme";
const lists = () => document.querySelectorAll<HTMLSelectElement>("select.theme");

function show(theme: string | null): void {
  const chosen = theme === "light" || theme === "dark" ? theme : "auto";
  // The style sheet follows the computer without one.
  if (chosen === "auto") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = chosen;
  for (const list of lists()) list.value = chosen;
}

function load(): void {
  try {
    show(localStorage.getItem(KEY));
  } catch {
    show(null);
  }
}

export function setUpTheme(): void {
  load();
  addEventListener("storage", load); // A panel in another window.
  for (const list of lists()) {
    list.addEventListener("change", () => {
      show(list.value);
      try {
        localStorage.setItem(KEY, list.value);
      } catch {
        // It then lasts until this is closed.
      }
    });
  }
}
