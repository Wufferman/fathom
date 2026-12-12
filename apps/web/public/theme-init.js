// Applies the dark theme before first paint. External file so the Content-Security-Policy needs no inline scripts.
try {
  if (localStorage.getItem("kestrel-theme") === "dark" || (!localStorage.getItem("kestrel-theme") && matchMedia("(prefers-color-scheme: dark)").matches)) document.documentElement.classList.add("dark");
} catch {
  /* storage unavailable */
}
