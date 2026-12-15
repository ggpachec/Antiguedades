/**
 * Narrador de la exhibición: reproduce un audio subido o, si no hay, lee el texto
 * con una voz sintética (español o inglés).
 *
 * PROTOTIPO: la voz sintética es la del navegador (Web Speech API, gratuita; la voz
 * exacta depende del sistema operativo). PRODUCTO FINAL: el servidor genera un MP3
 * con un servicio de texto a voz al guardar la pieza y lo guarda como audio, de modo
 * que todos los visitantes escuchan la misma voz.
 *
 * Solo hay una narración a la vez en toda la página.
 */
import { urlMedio } from '../servicios/medios.js';

const LOCALES = { es: ['es-EC', 'es-419', 'es-MX', 'es-US', 'es-ES', 'es'], en: ['en-US', 'en-GB', 'en'] };
let actual = null; // { detener() }

export const hayVozSintetica = () => typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined';

function elegirVoz(idioma) {
  const voces = speechSynthesis.getVoices();
  for (const loc of LOCALES[idioma] ?? LOCALES.es) {
    const v = voces.find(x => x.lang?.toLowerCase().startsWith(loc.toLowerCase()));
    if (v) return v;
  }
  return null;
}

/** Detiene cualquier narración en curso. */
export function detenerNarracion() { const a = actual; actual = null; a?.detener(); }

/**
 * Reproduce una narración.
 * @param {{ audio?: string|null, texto: string, idioma: 'es'|'en', alCambiar?: (estado:'hablando'|'fin'|'error', info?:object)=>void }} op
 * @returns {Promise<'audio'|'voz'|'sin-voz'>} fuente usada
 */
export async function narrar({ audio = null, texto = '', idioma = 'es', alCambiar = () => {} }) {
  detenerNarracion();
  const id = Symbol('narracion');
  let terminado = false;
  const terminar = (estado = 'fin') => { if (terminado) return; terminado = true; if (actual?.id === id) actual = null; alCambiar(estado); };

  const url = audio ? await urlMedio(audio) : null;
  if (url) {
    const el = new Audio(url);
    actual = { id, detener: () => { el.pause(); terminar('fin'); } };
    el.onended = () => terminar('fin');
    el.onerror = () => terminar('error');
    try { await el.play(); alCambiar('hablando', { fuente: 'audio' }); return 'audio'; }
    catch { terminar('error'); return 'audio'; }
  }
  if (!hayVozSintetica() || !texto) { alCambiar('error', { motivo: 'sin-voz' }); return 'sin-voz'; }
  const u = new SpeechSynthesisUtterance(texto);
  u.lang = LOCALES[idioma]?.[0] ?? 'es-EC';
  const voz = elegirVoz(idioma);
  if (voz) u.voice = voz;
  u.rate = 0.97;
  u.onstart = () => alCambiar('hablando', { fuente: 'voz' });
  u.onend = () => terminar('fin');
  u.onerror = (e) => terminar(e.error === 'interrupted' || e.error === 'canceled' ? 'fin' : 'error');
  actual = { id, detener: () => { speechSynthesis.cancel(); terminar('fin'); } };
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
  return 'voz';
}

// Algunas plataformas cargan la lista de voces de forma diferida
if (hayVozSintetica()) { try { speechSynthesis.getVoices(); speechSynthesis.onvoiceschanged = () => speechSynthesis.getVoices(); } catch {} }
