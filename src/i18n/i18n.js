/**
 * Traduzioni dell'interfaccia (italiano / inglese).
 * I testi stanno in public/data/i18n/<lingua>.json: aggiungi lì nuove chiavi o lingue.
 */
const state = { lang: 'it', dict: {}, fallback: {}, listeners: new Set(), hero: 'Alf' };
export const LANGUAGES = ['it', 'en'];

async function loadDict(base, lang) {
  const res = await fetch(`${base}data/i18n/${lang}.json`);
  if (!res.ok) throw new Error(`i18n ${lang}`);
  return res.json();
}

export async function initI18n(base = './') {
  const saved = localStorage.getItem('lang');
  const guess = (navigator.language || 'it').slice(0, 2);
  const lang = saved || (LANGUAGES.includes(guess) ? guess : 'it');
  state.base = base;
  state.fallback = await loadDict(base, 'it');
  await setLanguage(lang);
}

export async function setLanguage(lang) {
  state.lang = LANGUAGES.includes(lang) ? lang : 'it';
  state.dict = state.lang === 'it' ? state.fallback : await loadDict(state.base, state.lang);
  localStorage.setItem('lang', state.lang);
  document.documentElement.lang = state.lang;
  applyDom();
  for (const fn of state.listeners) fn(state.lang);
}

export function getLanguage() {
  return state.lang;
}

export function onLanguageChange(fn) {
  state.listeners.add(fn);
  return () => state.listeners.delete(fn);
}

/** Nome del protagonista: sostituisce {hero} in testi dell'interfaccia e della lore. */
export function setHeroName(name) {
  state.hero = name;
  applyDom();
}

const withHero = (s) => (typeof s === 'string' ? s.replace(/\{hero\}/g, () => loc(state.hero)) : s);

/** t('menu.play') oppure t('waves.count', {n: 2}) */
export function t(key, vars) {
  const get = (d) => key.split('.').reduce((o, k) => (o == null ? o : o[k]), d);
  let s = get(state.dict) ?? get(state.fallback) ?? key;
  if (vars && typeof s === 'string') s = s.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? `{${k}}`);
  return withHero(s);
}

/** Testo localizzato da un oggetto {it:'…', en:'…'} oppure da una stringa semplice. */
export function loc(v) {
  if (v == null) return '';
  if (typeof v === 'string') return withHero(v);
  return withHero(v[state.lang] ?? v.it ?? Object.values(v)[0] ?? '');
}

/** Applica le traduzioni agli elementi con data-i18n="chiave". */
export function applyDom(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  root.querySelectorAll('[data-i18n-html]').forEach((el) => { el.innerHTML = t(el.dataset.i18nHtml); });
}
