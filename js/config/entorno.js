/**
 * Selección centralizada del modo de datos (fase 6B).
 *
 *  - «simulado» (por defecto): la demostración del prototipo con datos de
 *    ejemplo en el navegador. Es el modo de GitHub Pages y no cambia.
 *  - «real»: habla con el backend (Node + PostgreSQL + Supabase Storage).
 *    No mezcla datos simulados, no recurre a ellos si el backend falla y no
 *    finge operaciones exitosas.
 *
 * Cambiar de modo:  ?modo=real  o  ?modo=simulado  en la dirección de la
 * página. La preferencia se recuerda en localStorage (solo el nombre del
 * modo: nunca sesiones, contraseñas ni datos del backend).
 *
 * Dirección del backend: se configura SOLO aquí (CONFIG.apiBase). Si queda en
 * null y la página se abrió desde un equipo de desarrollo (127.0.0.1 o
 * localhost), se usa el MISMO nombre de host con el puerto 3000, para no
 * mezclar localhost con 127.0.0.1 (la cookie de sesión no viajaría). No se
 * puede cambiar desde la URL: evita que un enlace dirija el panel a otro
 * servidor.
 */
export const CONFIG = Object.freeze({
  modoPorDefecto: 'simulado',
  /** Dirección completa del backend, p. ej. 'https://api.decoleccion.ec/api'. null = derivar en desarrollo. */
  apiBase: null,
  puertoDesarrollo: 3000,
  tiempoEsperaMs: 20000,
});

export const MODOS = Object.freeze(['simulado', 'real']);
export const CLAVE_MODO = 'decoleccion.modo';
const HOSTS_DESARROLLO = Object.freeze(['127.0.0.1', 'localhost', '[::1]']);

/** Modo pedido en la URL (?modo=) o guardado antes; si no hay, el de CONFIG. Función pura. */
export function resolverModo({ busqueda = '', guardado = null, porDefecto = CONFIG.modoPorDefecto } = {}) {
  const pedido = new URLSearchParams(busqueda).get('modo');
  if (MODOS.includes(pedido)) return { modo: pedido, guardar: pedido };
  if (MODOS.includes(guardado)) return { modo: guardado, guardar: null };
  return { modo: porDefecto, guardar: null };
}

/** Dirección del backend para una página servida en `ubicacion` ({ protocol, hostname }). Función pura. */
export function resolverApiBase(ubicacion, config = CONFIG) {
  if (config.apiBase) return String(config.apiBase).replace(/\/+$/, '');
  if (!ubicacion || !HOSTS_DESARROLLO.includes(ubicacion.hostname)) return null;
  if (ubicacion.protocol !== 'http:' && ubicacion.protocol !== 'https:') return null; // nunca file://
  return `${ubicacion.protocol}//${ubicacion.hostname}:${config.puertoDesarrollo}/api`;
}

function leerAlmacen() { try { return localStorage.getItem(CLAVE_MODO); } catch { return null; } }
function escribirAlmacen(v) { try { localStorage.setItem(CLAVE_MODO, v); } catch { /* sin almacenamiento: solo esta visita */ } }

const enNavegador = typeof window !== 'undefined' && typeof location !== 'undefined';
const resuelto = enNavegador
  ? resolverModo({ busqueda: location.search, guardado: leerAlmacen() })
  : { modo: CONFIG.modoPorDefecto, guardar: null };
if (resuelto.guardar) escribirAlmacen(resuelto.guardar);

/** Modo de esta carga de la página. Cambiarlo exige recargar: nunca se mezclan fuentes en una misma sesión. */
export const MODO = resuelto.modo;
export const esModoReal = () => MODO === 'real';
export const API_BASE = enNavegador ? resolverApiBase(location) : null;

/** Recarga la página en el otro modo (conserva la ruta actual). */
export function cambiarModo(modo) {
  if (!MODOS.includes(modo)) return;
  const url = new URL(location.href);
  url.searchParams.set('modo', modo);
  location.assign(url.toString());
}
