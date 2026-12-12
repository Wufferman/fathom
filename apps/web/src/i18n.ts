import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { en } from "./locales/en";
import { da } from "./locales/da";

export const LANGUAGES = ["en", "da"] as const;

export function initI18n() {
  const stored = localStorage.getItem("kestrel-lang");
  const browser = navigator.language?.toLowerCase().startsWith("da") ? "da" : "en";
  void i18n.use(initReactI18next).init({
    resources: { en: { translation: en }, da: { translation: da } },
    lng: stored && (LANGUAGES as readonly string[]).includes(stored) ? stored : browser,
    fallbackLng: "en",
    interpolation: { escapeValue: false },
    returnNull: false,
  });
  i18n.on("languageChanged", (l) => (document.documentElement.lang = l));
  document.documentElement.lang = i18n.language;
  return i18n;
}
