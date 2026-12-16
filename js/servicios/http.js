/**
 * Cliente HTTP del modo real (fase 6B). Sin dependencias del DOM: se prueba
 * en Node con un fetch falso (pruebas/http.test.mjs).
 *
 * - Una sola dirección base (js/config/entorno.js).
 * - credentials: 'include': la sesión viaja en la cookie HttpOnly que emite el
 *   backend. El navegador no lee ni guarda tokens.
 * - CSRF: el backend compara la cabecera Origin, que pone el navegador. Aquí
 *   NUNCA se fija Origin ni otras cabeceras no permitidas por CORS.
 * - JSON o FormData: con FormData no se fija Content-Type (el navegador añade
 *   el boundary del multipart).
 * - Errores: { mensaje, detalle } del backend → ErrorApi con un `tipo` que
 *   distingue validación, sesión, permisos, conflicto, conexión, etc.
 */
export const MENSAJES_HTTP = Object.freeze({
  conexion: 'No se pudo conectar con el servidor. Revisa que el backend esté en marcha y vuelve a intentarlo.',
  tiempo: 'El servidor tardó demasiado en responder. Vuelve a intentarlo.',
  cancelada: 'La solicitud se canceló.',
  sesion: 'Tu sesión terminó. Vuelve a ingresar para continuar.',
  permiso: 'No tienes permiso para esta acción.',
  noEncontrado: 'No se encontró lo que buscas.',
  conflicto: 'Otra persona modificó esta información. Recarga para ver la versión vigente.',
  tamano: 'El archivo supera el tamaño permitido.',
  validacion: 'Revisa los datos marcados.',
  limite: 'Demasiados intentos. Espera un momento y vuelve a intentarlo.',
  servidor: 'El servidor tuvo un problema. Vuelve a intentarlo en unos minutos.',
  solicitud: 'La solicitud no es válida.',
  sinConfiguracion: 'El modo real no tiene configurada la dirección del backend (js/config/entorno.js).',
});

const TIPO_POR_ESTADO = Object.freeze({
  400: 'solicitud', 401: 'sesion', 403: 'permiso', 404: 'noEncontrado', 409: 'conflicto', 413: 'tamano',
  415: 'solicitud', 422: 'validacion', 429: 'limite',
});

export class ErrorApi extends Error {
  constructor(estado, mensaje, { detalle = null, tipo = null, reintentarEn = null } = {}) {
    super(mensaje);
    this.name = 'ErrorApi';
    this.estado = estado;
    this.detalle = detalle;
    this.tipo = tipo ?? TIPO_POR_ESTADO[estado] ?? (estado >= 500 ? 'servidor' : 'solicitud');
    this.reintentarEn = reintentarEn;
  }
  get esValidacion() { return this.tipo === 'validacion'; }
  get esSesion() { return this.tipo === 'sesion'; }
  get esConexion() { return this.tipo === 'conexion'; }
  get esConflicto() { return this.tipo === 'conflicto'; }
  get esCancelada() { return this.tipo === 'cancelada'; }
}

/** Query string: arreglos como parámetros repetidos; omite vacíos, null, undefined y false. */
export function qs(obj = {}) {
  const pares = [];
  for (const [k, v] of Object.entries(obj)) {
    for (const x of Array.isArray(v) ? v : [v]) {
      if (x === '' || x === null || x === undefined || x === false) continue;
      pares.push([k, String(x)]);
    }
  }
  return new URLSearchParams(pares).toString();
}

const esFormData = (v) => typeof FormData !== 'undefined' && v instanceof FormData;

/**
 * @param base          dirección del backend (…/api) o null (sin configurar)
 * @param alExpirarSesion  se llama ante un 401 fuera de /sesion (sesión vencida o cerrada en otro lugar)
 */
export function crearClienteHttp({ base, fetch: fetchImpl = (...a) => globalThis.fetch(...a), tiempoEsperaMs = 20000, alExpirarSesion = null } = {}) {
  /**
   * `tiempoMs` sustituye el tiempo de espera general en una petición larga (análisis con IA).
   * `respuesta: 'blob'` devuelve el cuerpo como Blob (descarga de la plantilla .xlsx); los errores siguen siendo JSON.
   */
  async function pedir(metodo, ruta, { cuerpo, consulta, senal, tiempoMs = tiempoEsperaMs, respuesta = 'json' } = {}) {
    if (!base) throw new ErrorApi(0, MENSAJES_HTTP.sinConfiguracion, { tipo: 'conexion' });
    const query = consulta ? qs(consulta) : '';
    const url = `${base}${ruta}${query ? `?${query}` : ''}`;
    const cabeceras = { Accept: respuesta === 'blob' ? '*/*' : 'application/json' };
    let body;
    if (cuerpo !== undefined) {
      if (esFormData(cuerpo)) body = cuerpo; // sin Content-Type: lo pone el navegador con el boundary
      else { cabeceras['Content-Type'] = 'application/json'; body = JSON.stringify(cuerpo); }
    }

    // Tiempo de espera + cancelación externa (búsquedas que quedaron viejas).
    const control = new AbortController();
    let porTiempo = false;
    const temporizador = setTimeout(() => { porTiempo = true; control.abort(); }, tiempoMs);
    const alCancelar = () => control.abort();
    if (senal) { if (senal.aborted) control.abort(); else senal.addEventListener('abort', alCancelar, { once: true }); }

    let r;
    try {
      r = await fetchImpl(url, { method: metodo, credentials: 'include', mode: 'cors', headers: cabeceras, body, signal: control.signal });
    } catch (err) {
      if (porTiempo) throw new ErrorApi(0, MENSAJES_HTTP.tiempo, { tipo: 'conexion' });
      if (control.signal.aborted) throw new ErrorApi(0, MENSAJES_HTTP.cancelada, { tipo: 'cancelada' });
      throw new ErrorApi(0, MENSAJES_HTTP.conexion, { tipo: 'conexion' });
    } finally {
      clearTimeout(temporizador);
      senal?.removeEventListener?.('abort', alCancelar);
    }

    if (r.status === 204) return null;
    if (r.ok && respuesta === 'blob') return r.blob();
    let datos = null;
    const texto = await r.text().catch(() => '');
    if (texto) { try { datos = JSON.parse(texto); } catch { datos = null; } }
    if (r.ok) return datos;

    const tipo = TIPO_POR_ESTADO[r.status] ?? (r.status >= 500 ? 'servidor' : 'solicitud');
    const mensaje = typeof datos?.mensaje === 'string' && datos.mensaje ? datos.mensaje : MENSAJES_HTTP[tipo];
    const detalle = datos?.detalle && typeof datos.detalle === 'object' ? datos.detalle : null;
    const reintentar = Number(r.headers?.get?.('Retry-After'));
    const error = new ErrorApi(r.status, mensaje, { detalle, tipo, reintentarEn: Number.isFinite(reintentar) && reintentar > 0 ? reintentar : null });
    if (r.status === 401 && !ruta.startsWith('/sesion')) alExpirarSesion?.(error);
    throw error;
  }
  return { pedir };
}

/**
 * Solo cuenta la última llamada: cada nueva cancela la anterior (búsquedas y
 * filtros). La respuesta de una búsqueda vieja nunca pinta resultados.
 */
export function crearUltimaPeticion() {
  let control = null;
  return {
    /** fn(senal) → promesa. Devuelve { vigente, valor } o lanza el error de la llamada vigente. */
    async ejecutar(fn) {
      control?.abort();
      const propio = new AbortController();
      control = propio;
      try {
        const valor = await fn(propio.signal);
        return { vigente: control === propio, valor };
      } catch (err) {
        if (control !== propio || err?.tipo === 'cancelada') return { vigente: false, valor: undefined };
        throw err;
      }
    },
    cancelar() { control?.abort(); control = null; },
  };
}

/** Mientras una llamada está en curso, las repetidas reciben la misma promesa (doble clic, doble envío). */
export function unaALaVez(fn) {
  let enCurso = null;
  return (...args) => {
    if (enCurso) return enCurso;
    enCurso = Promise.resolve().then(() => fn(...args)).finally(() => { enCurso = null; });
    return enCurso;
  };
}

/** Ejecuta tareas con concurrencia limitada y devuelve un resultado por elemento (nunca falla en bloque). */
export async function enLotes(elementos, tarea, { concurrencia = 3 } = {}) {
  const resultados = new Array(elementos.length);
  let siguiente = 0;
  async function trabajador() {
    while (siguiente < elementos.length) {
      const i = siguiente++;
      try { resultados[i] = { elemento: elementos[i], ok: true, valor: await tarea(elementos[i], i) }; }
      catch (error) { resultados[i] = { elemento: elementos[i], ok: false, error }; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrencia, elementos.length) }, trabajador));
  return resultados;
}
