/**
 * API REAL (fase 6B): backend De Colección (Node + PostgreSQL + Supabase Storage).
 *
 * Solo se conectan endpoints que EXISTEN en el backend. Las funciones del
 * prototipo que aún no tienen backend (clientes, favoritos, solicitudes,
 * diapositivas, sala virtual) NO hacen
 * peticiones: lanzan ErrorPendiente para que la interfaz lo indique, sin
 * datos simulados y sin fingir éxito.
 *
 * La sesión viaja en la cookie HttpOnly del backend (credentials: 'include').
 * Este módulo no guarda nada en localStorage ni sessionStorage.
 */
import { API_BASE, CONFIG } from '../config/entorno.js';
import { crearClienteHttp, ErrorApi } from './http.js';
import { piezaPublica, parametrosCatalogo, paginaCatalogo } from './adaptadores.js';

export { ErrorApi };

export class ErrorPendiente extends ErrorApi {
  constructor(funcion) {
    super(0, `${funcion}: pendiente de integración con el backend (se habilitará en una fase posterior).`, { tipo: 'pendiente' });
    this.name = 'ErrorPendiente';
  }
}
const pendiente = (nombre) => async () => { throw new ErrorPendiente(nombre); };

/** Evento global ante una sesión vencida (401 fuera de /sesion). app.js lo escucha. */
export const EVENTO_SESION_EXPIRADA = 'decoleccion:sesion-expirada';
const http = crearClienteHttp({
  base: API_BASE,
  tiempoEsperaMs: CONFIG.tiempoEsperaMs,
  alExpirarSesion: () => { if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(EVENTO_SESION_EXPIRADA)); },
});
const pedir = (metodo, ruta, opciones) => http.pedir(metodo, ruta, opciones);
const id = (x) => encodeURIComponent(String(x));

/* ------------------------------ Público ------------------------------ */
/** GET /api/piezas — filtros de la vista → parámetros del backend; respuesta paginada. */
export async function listarPiezasPublicas(filtros = {}, { senal } = {}) {
  const consulta = parametrosCatalogo(filtros, { pagina: filtros.pagina ?? 1, porPagina: filtros.porPagina ?? 24 });
  return paginaCatalogo(await pedir('GET', '/piezas', { consulta, senal }));
}

/** GET /api/piezas/:id — null si no está publicada (404). */
export async function obtenerPiezaPublica(idPieza) {
  try { return piezaPublica(await pedir('GET', `/piezas/${id(idPieza)}`)); }
  catch (e) { if (e.estado === 404) return null; throw e; }
}

/** GET /api/catalogos/paises → [[código, nombre]] de países con piezas publicadas. */
export async function paisesPublicados() {
  const r = await pedir('GET', '/catalogos/paises');
  return Array.isArray(r) ? r.filter((x) => Array.isArray(x) && x.length === 2).map(([c, n]) => [String(c), String(n)]) : [];
}

/** El backend aún no expone diapositivas: el inicio usa su banner de respaldo con piezas reales. */
export async function listarDiapositivasPublicas() { return []; }

export const listarGaleria = pendiente('Sala virtual');

/* ------------------------------ Sesión ------------------------------ */
/** GET /api/sesion → usuario o null (sin sesión). Un fallo de conexión se propaga (no equivale a «sin sesión»). */
export async function usuarioActual() {
  try { return await pedir('GET', '/sesion'); }
  catch (e) { if (e.estado === 401) return null; throw e; }
}
export const iniciarSesion = (email, clave) => pedir('POST', '/sesion', { cuerpo: { email, clave } });
export async function cerrarSesion() { await pedir('DELETE', '/sesion'); catalogosEnCache = null; }

export const registrarCliente = pendiente('Registro de clientes');
export const solicitarRecuperacion = pendiente('Recuperación de contraseña');
export const restablecerClave = pendiente('Recuperación de contraseña');
export const actualizarPerfil = pendiente('Perfil de cliente');
export const alternarFavorito = pendiente('Favoritos');
export const listarFavoritos = pendiente('Favoritos');
export const crearSolicitud = pendiente('Solicitudes de información');
export const misSolicitudes = pendiente('Solicitudes de información');
/** Historial local de vistas: no existe en el backend; no se registra nada. */
export async function registrarVista() {}
export async function listarVistos() { return []; }

/* ------------------------- Catálogos auxiliares ------------------------- */
let catalogosEnCache = null;
/**
 * GET /api/admin/catalogos?incluirInactivos=true — países, materiales,
 * calidades, graduadores y ubicaciones con sus ids reales. Se piden con los
 * inactivos para poder mostrar valores ya asignados a piezas antiguas; los
 * formularios solo OFRECEN los activos.
 */
export async function catalogosAdmin({ recargar = false } = {}) {
  if (!catalogosEnCache || recargar) {
    catalogosEnCache = pedir('GET', '/admin/catalogos', { consulta: { incluirInactivos: 'true' } })
      .catch((e) => { catalogosEnCache = null; throw e; });
  }
  return catalogosEnCache;
}

/* ------------------------------ Inventario ------------------------------ */
/** GET /api/admin/piezas — paginado en el servidor (nunca se descarga el inventario completo). */
export const listarInventarioPagina = (filtros = {}, { senal } = {}) => pedir('GET', '/admin/piezas', { consulta: filtros, senal });
export const obtenerPieza = (idPieza) => pedir('GET', `/admin/piezas/${id(idPieza)}`);
/** POST /api/admin/piezas — nace como BORRADOR (sin código de inventario). */
export const crearPieza = (cuerpo) => pedir('POST', '/admin/piezas', { cuerpo });
/** PUT /api/admin/piezas/:id — cuerpo con `version` (409 si otra persona la cambió). */
export const actualizarPieza = (idPieza, cuerpo) => pedir('PUT', `/admin/piezas/${id(idPieza)}`, { cuerpo });
/** POST /api/admin/piezas/:id/aprobar — PostgreSQL asigna el código. No publica. */
export const aprobarPieza = (idPieza, version) => pedir('POST', `/admin/piezas/${id(idPieza)}/aprobar`, { cuerpo: version === undefined ? {} : { version } });
/** PUT /api/admin/piezas/:id/existencias — reemplaza la lista completa de ubicaciones de esa pieza. */
export const actualizarExistencias = (idPieza, version, existencias) =>
  pedir('PUT', `/admin/piezas/${id(idPieza)}/existencias`, { cuerpo: { version, existencias } });
export const historialPrecios = (idPieza) => pedir('GET', `/admin/piezas/${id(idPieza)}/precios`);
/**
 * POST /api/admin/piezas/:id/fotos (multipart) — `archivos`: { 1: File, 2: File, 3: File }.
 * Cada posición reemplaza la foto vigente de esa posición.
 */
export function subirFotos(idPieza, version, archivos) {
  const fd = new FormData();
  for (const pos of [1, 2, 3]) if (archivos[pos]) fd.append(`foto${pos}`, archivos[pos]);
  fd.append('version', String(version));
  return pedir('POST', `/admin/piezas/${id(idPieza)}/fotos`, { cuerpo: fd });
}
export const retirarFoto = (idPieza, idImagen, version) =>
  pedir('DELETE', `/admin/piezas/${id(idPieza)}/fotos/${id(idImagen)}`, { cuerpo: { version } });
/**
 * DELETE /api/admin/piezas/:id — enviar a la papelera (borrado lógico, 204).
 * Con `version`, el backend responde 409 si otra persona cambió la ficha.
 */
export const eliminarPieza = (idPieza, version) =>
  pedir('DELETE', `/admin/piezas/${id(idPieza)}`, version === undefined ? {} : { cuerpo: { version } });

/* ------------------------------ Papelera ------------------------------ */
/** GET /api/admin/papelera — fichas eliminadas (paginado en el servidor; q, tipo, estado). */
export const listarPapelera = (filtros = {}, { senal } = {}) => pedir('GET', '/admin/papelera', { consulta: filtros, senal });
/** POST /api/admin/papelera/:id/restaurar — misma ficha y código; la publicación NO se reactiva. */
export const restaurarPieza = (idPieza, version) => pedir('POST', `/admin/papelera/${id(idPieza)}/restaurar`, { cuerpo: { version } });
/**
 * DELETE /api/admin/papelera/:id — eliminación definitiva (solo fichas de la
 * papelera). 501 si la base de datos aún no tiene la función de 003_papelera.sql.
 */
export const eliminarDefinitivamente = (idPieza, version) => pedir('DELETE', `/admin/papelera/${id(idPieza)}`, { cuerpo: { version } });
/** GET /api/admin/papelera/limpieza — archivos de fichas eliminadas pendientes de borrar en Storage. */
export const resumenLimpieza = () => pedir('GET', '/admin/papelera/limpieza');
/** POST /api/admin/papelera/limpieza — reintentar ahora (el servidor también lo hace solo). */
export const reintentarLimpieza = () => pedir('POST', '/admin/papelera/limpieza');

/* ------------------------------ Publicaciones ------------------------------ */
export const listarPublicacionesPagina = (filtros = {}, { senal } = {}) => pedir('GET', '/admin/publicaciones', { consulta: filtros, senal });
export const estadoPublicacion = (idPieza) => pedir('GET', `/admin/publicaciones/${id(idPieza)}`);
/** POST /api/admin/publicaciones { piezaId, nombre? } — nunca envía descuentos ni promociones. */
export const publicar = (idPieza, { nombre } = {}) => pedir('POST', '/admin/publicaciones', { cuerpo: nombre ? { piezaId: idPieza, nombre } : { piezaId: idPieza } });
export const pausarPublicacion = (idPieza) => pedir('POST', `/admin/publicaciones/${id(idPieza)}/pausar`, { cuerpo: {} });
export const reactivarPublicacion = (idPieza) => pedir('POST', `/admin/publicaciones/${id(idPieza)}/reactivar`, { cuerpo: {} });

/* --------------------- Catalogación asistida con IA (fase 7C) --------------------- */
/**
 * Tiempo de espera del análisis: Gemini puede tardar (con los reintentos del
 * servidor) bastante más que una petición normal. Si el navegador deja de
 * esperar, el servidor termina igual y un nuevo intento con las mismas fotos
 * reutiliza el resultado sin otra consulta.
 */
export const TIEMPO_ANALISIS_IA_MS = 150000;
/** GET /api/admin/catalogacion-ia/estado — disponibilidad y límites; no crea nada. */
export const estadoCatalogacionIA = () => pedir('GET', '/admin/catalogacion-ia/estado');
/**
 * POST /api/admin/piezas/:id/sugerencias-ia (multipart): `archivos` es una
 * lista de 1 a 3 File (anverso primero), enviados como foto1..foto3, con la
 * versión vigente. `forzar` solo se envía cuando se pide una consulta nueva.
 */
export function analizarFotosIA(idPieza, version, archivos, { forzar = false, senal } = {}) {
  const fd = new FormData();
  (archivos ?? []).slice(0, 3).forEach((archivo, i) => fd.append(`foto${i + 1}`, archivo));
  fd.append('version', String(version));
  if (forzar) fd.append('forzar', 'true');
  return pedir('POST', `/admin/piezas/${id(idPieza)}/sugerencias-ia`, { cuerpo: fd, senal, tiempoMs: TIEMPO_ANALISIS_IA_MS });
}
/** GET /api/admin/piezas/:id/sugerencias-ia — análisis anteriores de la ficha (más recientes primero). */
export const listarAnalisisIA = (idPieza) => pedir('GET', `/admin/piezas/${id(idPieza)}/sugerencias-ia`);
/** GET /api/admin/piezas/:id/sugerencias-ia/:idSolicitud — detalle con sugerencias y decisiones. */
export const obtenerAnalisisIA = (idPieza, idSolicitud) => pedir('GET', `/admin/piezas/${id(idPieza)}/sugerencias-ia/${id(idSolicitud)}`);
/**
 * POST …/sugerencias-ia/:idSolicitud/decisiones — { version, decisiones } en
 * una sola transacción con la ficha. Devuelve el detalle actualizado + `ficha`.
 */
export const decidirSugerenciasIA = (idPieza, idSolicitud, version, decisiones) =>
  pedir('POST', `/admin/piezas/${id(idPieza)}/sugerencias-ia/${id(idSolicitud)}/decisiones`, { cuerpo: { version, decisiones } });

/* --------------------- Carga masiva desde Excel (fases 8A y 8B) --------------------- */
/** Preparar un archivo grande (lectura, fotos, catálogos) o analizar un lote con IA tarda más que una petición normal. */
export const TIEMPO_IMPORTACION_MS = 180000;
const IMP = '/admin/importaciones';
/** GET …/plantilla → Blob .xlsx con los catálogos activos. */
export const plantillaImportacion = () => pedir('GET', `${IMP}/plantilla`, { respuesta: 'blob' });
/** POST … (multipart «archivo») → importación preparada: nada se crea en el inventario. */
export function prepararImportacion(archivo, { senal } = {}) {
  const fd = new FormData();
  fd.append('archivo', archivo);
  return pedir('POST', IMP, { cuerpo: fd, senal, tiempoMs: TIEMPO_IMPORTACION_MS });
}
export const listarImportaciones = (consulta = {}) => pedir('GET', IMP, { consulta });
export const obtenerImportacion = (idImp) => pedir('GET', `${IMP}/${id(idImp)}`);
/** GET …/:id/filas — paginado en el servidor ({ pagina, limite ≤ 200, estado, hoja }). */
export const listarFilasImportacion = (idImp, consulta = {}, { senal } = {}) => pedir('GET', `${IMP}/${id(idImp)}/filas`, { consulta, senal });
export const obtenerFilaImportacion = (idImp, idFila) => pedir('GET', `${IMP}/${id(idImp)}/filas/${id(idFila)}`);
/** URLs firmadas (de corta duración) de las fotos temporales de una fila. */
export const fotosFilaImportacion = (idImp, idFila) => pedir('GET', `${IMP}/${id(idImp)}/filas/${id(idFila)}/fotos`);
/** PATCH …/filas/:idFila — { version, correcciones, descartarCorrecciones, omitir, descartarFotos }. */
export const corregirFilaImportacion = (idImp, idFila, cuerpo) => pedir('PATCH', `${IMP}/${id(idImp)}/filas/${id(idFila)}`, { cuerpo });
/**
 * POST …/importaciones-de-filas — { filas: [ids] } → borradores (nunca aprueba ni publica).
 * `sinFotos` solo cuando las fotos temporales ya vencieron y el encargado aceptó importar sin ellas.
 */
export const importarFilasImportacion = (idImp, filas, { sinFotos = false } = {}) =>
  pedir('POST', `${IMP}/${id(idImp)}/importaciones-de-filas`, { cuerpo: sinFotos ? { filas, sinFotos: true } : { filas }, tiempoMs: TIEMPO_IMPORTACION_MS });
export const cancelarImportacion = (idImp) => pedir('POST', `${IMP}/${id(idImp)}/cancelacion`, { cuerpo: {} });
/** GET …/asistencia-ia — disponibilidad, límites, resumen y estimación. No consulta a la IA. */
export const estadoAsistenciaImportacion = (idImp) => pedir('GET', `${IMP}/${id(idImp)}/asistencia-ia`);
/**
 * POST …/asistencia-ia — { filas (≤ lote), forzar? }. Si se cancela la
 * petición, el servidor no empieza más filas; la consulta en curso termina y
 * se guarda (se ve al recargar las filas).
 */
export function analizarFilasImportacion(idImp, filas, { forzar = false, senal } = {}) {
  return pedir('POST', `${IMP}/${id(idImp)}/asistencia-ia`, { cuerpo: forzar ? { filas, forzar: true } : { filas }, senal, tiempoMs: TIEMPO_IMPORTACION_MS });
}
/** GET …/filas/:idFila/sugerencias-ia — último análisis (o el indicado) e historial. */
export const sugerenciasFilaImportacion = (idImp, idFila, idSolicitud = null) =>
  pedir('GET', `${IMP}/${id(idImp)}/filas/${id(idFila)}/sugerencias-ia`, { consulta: idSolicitud ? { solicitud: idSolicitud } : undefined });
/** POST …/sugerencias-ia/:idSolicitud/decisiones — { version, decisiones } → { fila, analisis }. */
export const decidirSugerenciasFila = (idImp, idFila, idSolicitud, version, decisiones) =>
  pedir('POST', `${IMP}/${id(idImp)}/filas/${id(idFila)}/sugerencias-ia/${id(idSolicitud)}/decisiones`, { cuerpo: { version, decisiones } });

/* --------------------- Sin backend todavía (pendientes) --------------------- */
export const listarInventario = pendiente('Listado completo del inventario');
export const listarPublicaciones = pendiente('Listado de publicaciones del prototipo');
export const listarSolicitudes = pendiente('Solicitudes de clientes');
export const cambiarEstadoSolicitud = pendiente('Solicitudes de clientes');
/** Firma del prototipo (importación en el navegador). En el modo real se usan las funciones de «Carga masiva». */
export const importarFichas = pendiente('Importación del prototipo');
/** Firma del prototipo (análisis simulado por tipo). En el modo real se usan las funciones de arriba. */
export const sugerirAtributos = pendiente('Catalogación con IA del prototipo');
export const listarDiapositivas = pendiente('Diapositivas de la página de inicio');
export const obtenerDiapositiva = pendiente('Diapositivas de la página de inicio');
export const crearDiapositiva = pendiente('Diapositivas de la página de inicio');
export const actualizarDiapositiva = pendiente('Diapositivas de la página de inicio');
export const cambiarEstadoDiapositiva = pendiente('Diapositivas de la página de inicio');
export const eliminarDiapositiva = pendiente('Diapositivas de la página de inicio');
export const ordenarDiapositivas = pendiente('Diapositivas de la página de inicio');
/** En el modo real no hay datos de ejemplo que restablecer. */
export async function restablecerDatos() {}
