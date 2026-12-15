/**
 * Coordinación de peticiones del formulario real con la catalogación asistida
 * (fase 7C). Sin DOM: recibe la fachada `api` (o un doble en las pruebas).
 * Pruebas: pruebas/flujo-ia.test.mjs.
 *
 *  - asegurarBorrador(): crea el borrador UNA sola vez. Doble clic → misma
 *    promesa. Si la creación falla de forma ambigua (sin respuesta del
 *    servidor), antes de volver a crear se busca el borrador recién creado
 *    (reconciliación) para no duplicar fichas.
 *  - guardarFicha(): ficha (POST/PUT) → decisiones de la IA → fotos →
 *    aprobar. Cada paso usa la versión que devolvió el anterior. No hay
 *    atomicidad entre peticiones: el resultado dice qué se guardó y qué falta.
 */
import { valoresAPayload } from '../servicios/adaptadores.js';
import {
  decisionesParaEnviar, esConflictoSobrescribir, autorizarCampos, aplicarRespuestaDecisiones, valoresParaPut,
  solicitudVigente, mismoValor, vacio,
} from './catalogacion-ia.js';

export const MENSAJE_BORRADOR_DUDOSO = 'No se pudo confirmar si el borrador se creó: hay varios borradores recientes parecidos. Revisa el inventario antes de volver a intentarlo; lo que escribiste se conserva.';

export class ErrorFlujoIA extends Error {
  constructor(mensaje, tipo) { super(mensaje); this.name = 'ErrorFlujoIA'; this.tipo = tipo; }
}

/**
 * ¿Este elemento del inventario es el borrador que intentamos crear?
 * Mismo tipo, versión 1 (recién creado, sin ediciones), creado después de
 * `desdeMs` y con los mismos datos principales.
 */
export function coincideBorrador(el, cuerpo, desdeMs) {
  if (!el || el.estado !== 'BORRADOR' || el.tipo !== cuerpo.tipo || Number(el.version) !== 1 || el.eliminadoEn) return false;
  const t = Date.parse(el.actualizadoEn ?? '');
  if (!Number.isFinite(t) || t < desdeMs) return false;
  for (const k of ['nombre', 'denominacion', 'anioInicio', 'anioFin', 'precio']) {
    if (!mismoValor(el[k] ?? null, cuerpo[k] ?? null)) return false;
  }
  if ((el.era ?? 'DC') !== (cuerpo.era ?? 'DC')) return false;
  const paises = (el.paises ?? []).map((p) => p.id ?? p);
  return vacio(cuerpo.paises) ? paises.length === 0 : mismoValor(paises, cuerpo.paises);
}

/**
 * @param api        fachada de datos (crearPieza, obtenerPieza, listarInventarioPagina, …)
 * @param ahora      reloj (pruebas)
 * @param holguraMs  margen para relojes desajustados entre navegador y servidor
 */
export function crearFlujoIA({ api, ahora = () => Date.now(), holguraMs = 5 * 60 * 1000 } = {}) {
  let duda = null;      // { cuerpo, desde }: creación sin respuesta, pendiente de reconciliar
  let creando = null;   // promesa en curso (doble clic, reintentos simultáneos)

  async function reconciliar({ cuerpo, desde }) {
    const r = await api.listarInventarioPagina({ estado: 'BORRADOR', tipo: cuerpo.tipo, orden: 'creacion', porPagina: 10 });
    const candidatos = (r?.elementos ?? []).filter((el) => coincideBorrador(el, cuerpo, desde - holguraMs));
    if (candidatos.length === 1) return { estado: 'encontrado', id: candidatos[0].id };
    return { estado: candidatos.length ? 'ambiguo' : 'ninguno' };
  }

  /** Devuelve { ficha, recuperada }: la ficha creada o la que se encontró al reconciliar. */
  function asegurarBorrador(cuerpo) {
    if (creando) return creando;
    creando = (async () => {
      if (duda) {
        const r = await reconciliar(duda); // si falla la conexión, la duda se conserva
        if (r.estado === 'encontrado') { duda = null; return { ficha: await api.obtenerPieza(r.id), recuperada: true }; }
        if (r.estado === 'ambiguo') throw new ErrorFlujoIA(MENSAJE_BORRADOR_DUDOSO, 'borradorDudoso');
        duda = null; // no se creó: se puede crear
      }
      const desde = ahora();
      try {
        return { ficha: await api.crearPieza(cuerpo), recuperada: false };
      } catch (err) {
        if (err?.tipo !== 'conexion') throw err; // el servidor respondió: no se creó nada
        duda = { cuerpo, desde };
        let r;
        try { r = await reconciliar(duda); } catch { throw err; }
        if (r.estado === 'encontrado') { duda = null; return { ficha: await api.obtenerPieza(r.id), recuperada: true }; }
        throw err; // ninguno (o varios): la duda queda anotada y el próximo intento vuelve a comprobar
      }
    })().finally(() => { creando = null; });
    return creando;
  }

  /** Reapertura: el análisis COMPLETADO más reciente de la ficha, o null. Nunca consulta a Gemini. */
  async function cargarAnterior(idPieza) {
    const lista = await api.listarAnalisisIA(idPieza);
    const vigente = solicitudVigente(lista?.elementos);
    if (!vigente) return null;
    return api.obtenerAnalisisIA(idPieza, vigente.id);
  }

  /**
   * Envía las decisiones preparadas con la versión vigente. Si el servidor
   * responde que hay campos con valor, pide autorización explícita
   * (`autorizar(campos, detalle)` → true/false) y solo entonces reenvía con
   * `sobrescribir: true` en esos campos.
   * @returns { respuesta, ia, enviadas } o null si no había nada que enviar.
   */
  async function enviarDecisiones({ ficha, ia, autorizar }) {
    let estado = ia;
    let lista = decisionesParaEnviar(estado);
    if (!lista.length) return null;
    const idSolicitud = estado.detalle.solicitud.id;
    let respuesta;
    try {
      respuesta = await api.decidirSugerenciasIA(ficha.id, idSolicitud, ficha.version, lista);
    } catch (err) {
      if (!esConflictoSobrescribir(err)) throw err;
      const campos = Object.keys(err.detalle);
      if (!(await autorizar?.(campos, err.detalle))) {
        throw Object.assign(new ErrorFlujoIA('No se autorizó reemplazar los valores que ya tenía la ficha. Revisa esos campos.', 'sinAutorizacion'), { campos });
      }
      estado = autorizarCampos(estado, campos);
      lista = decisionesParaEnviar(estado);
      respuesta = await api.decidirSugerenciasIA(ficha.id, idSolicitud, ficha.version, lista);
    }
    return { respuesta, ia: aplicarRespuestaDecisiones(estado, respuesta, lista), enviadas: lista };
  }

  /**
   * Guardado del formulario. `valores` ya llega SIN los rellenos de la IA sin
   * confirmar (valoresSinRellenos). Pasos, cada uno con la versión del anterior:
   *  1. ficha: crear (asegurarBorrador) o PUT de lo que cambió, excluyendo los
   *     campos que escribirán las decisiones;
   *  2. decisiones de la IA preparadas;
   *  3. fotos nuevas (multipart) y fotos a retirar;
   *  4. aprobar.
   * Nunca lanza: devuelve { ok, ficha, ia, pasos, fotosSubidas, retiradas, aprobada, error, paso }.
   */
  async function guardarFicha({ ficha, valores, ia, fotosNuevas = {}, retirar = [], aprobar = false, autorizar }) {
    const r = { ok: false, ficha, ia, pasos: [], fotosSubidas: false, retiradas: [], aprobada: false, creada: false, error: null, paso: null };
    let paso = 'ficha';
    try {
      if (!r.ficha) {
        const c = await asegurarBorrador(valoresAPayload(valores));
        r.ficha = c.ficha; r.creada = true;
        r.pasos.push(c.recuperada ? 'borrador recuperado' : 'ficha creada como borrador');
      } else {
        const cuerpo = valoresAPayload(valoresParaPut(valores, r.ia, r.ficha), { original: r.ficha });
        if (Object.keys(cuerpo).some((k) => k !== 'version')) { r.ficha = await api.actualizarPieza(r.ficha.id, cuerpo); r.pasos.push('ficha guardada'); }
      }
      paso = 'decisiones';
      if (r.ia?.detalle && r.ficha.estado === 'BORRADOR') {
        const d = await enviarDecisiones({ ficha: r.ficha, ia: r.ia, autorizar });
        if (d) {
          r.ia = d.ia;
          if (d.respuesta?.ficha) r.ficha = d.respuesta.ficha;
          r.pasos.push(`${d.enviadas.length} ${d.enviadas.length === 1 ? 'decisión' : 'decisiones'} de la IA`);
        }
      }
      paso = 'fotos';
      if (Object.keys(fotosNuevas).length) {
        r.ficha = await api.subirFotos(r.ficha.id, r.ficha.version, fotosNuevas);
        r.fotosSubidas = true;
        r.pasos.push('fotos subidas');
      }
      for (const idImagen of retirar) {
        r.ficha = await api.retirarFoto(r.ficha.id, idImagen, r.ficha.version);
        r.retiradas.push(idImagen);
        r.pasos.push('foto retirada');
      }
      paso = 'aprobar';
      if (aprobar && r.ficha.estado === 'BORRADOR') {
        r.ficha = await api.aprobarPieza(r.ficha.id, r.ficha.version);
        r.aprobada = true;
      }
      r.ok = true;
    } catch (error) {
      r.error = error;
      r.paso = paso;
    }
    return r;
  }

  return { asegurarBorrador, reconciliar, cargarAnterior, enviarDecisiones, guardarFicha, get hayDuda() { return Boolean(duda); } };
}

/** Texto de un guardado parcial: qué se guardó y qué falta (sin prometer atomicidad). */
export function textoGuardadoParcial(r) {
  const hecho = r.pasos.length ? `Se guardó: ${r.pasos.join(', ')}.` : 'No se guardó nada.';
  const falta = {
    ficha: 'No se pudieron guardar los datos de la ficha.',
    decisiones: 'Las decisiones sobre las sugerencias de la IA no se guardaron.',
    fotos: 'Las fotos no se pudieron guardar.',
    aprobar: 'La ficha no se aprobó.',
  }[r.paso] ?? '';
  return `${falta} ${r.error?.message ?? ''} ${hecho} Lo pendiente se conserva para reintentar.`.replace(/\s+/g, ' ').trim();
}
