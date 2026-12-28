// Runs before first paint (external file, so the Content-Security-Policy needs no inline scripts):
// applies the dark theme and the last known branding (colours, title, favicon) to avoid a flash of defaults.
try {
  if (
    localStorage.getItem("fathom-theme") === "dark" ||
    (!localStorage.getItem("fathom-theme") && matchMedia("(prefers-color-scheme: dark)").matches)
  )
    document.documentElement.classList.add("dark");
  var brand = JSON.parse(localStorage.getItem("fathom-brand") || "null");
  if (brand) {
    for (var k in brand.vars)
      if (/^--color-accent-\d+$/.test(k) && /^#[0-9a-f]{6}$/i.test(brand.vars[k]))
        document.documentElement.style.setProperty(k, brand.vars[k]);
    if (typeof brand.name === "string") document.title = brand.name;
    if (typeof brand.favicon === "string" && brand.favicon.indexOf("data:image/") === 0)
      document.querySelector("link[rel='icon']").setAttribute("href", brand.favicon);
  }
} catch (e) {
  /* storage unavailable or malformed */
}
