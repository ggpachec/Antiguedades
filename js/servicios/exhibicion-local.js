/**
 * Exhibición virtual educativa — datos LOCALES (fase de demostración).
 *
 * Mientras el backend de la exhibición no esté conectado, sus datos viven en
 * este navegador, en ambos modos (simulado y real):
 *  - textos y orden → localStorage (clave CLAVE)
 *  - fotos, imágenes de personajes y audios → IndexedDB (servicios/medios.js)
 * No toca el inventario ni los datos del modo simulado o del backend.
 *
 * Las funciones tienen la misma firma que tendrán en api-http.js
 * (GET/PUT/POST /api/exhibicion…, ver docs/EXHIBICION.md). Para conectar el
 * backend, en servicios/api.js se cambia el origen de estas funciones.
 *
 * El acceso del encargado lo controla el enrutador (rutas #admin-* exigen rol
 * ENCARGADO); aquí no hay sesión propia.
 */
import * as EXH from '../dominio/exhibicion.js';
import * as EV from '../dominio/evaluacion.js';
import { normalizar } from '../dominio/reglas.js';
import { eliminarMedio, borrarTodo as borrarMedios } from './medios.js';

export const CLAVE = 'decoleccion.exhibicion.v1';

class ErrorExhibicion extends Error {
  constructor(estado, mensaje, detalle) { super(mensaje); this.name = 'ErrorApi'; this.estado = estado; this.detalle = detalle; }
}

const ahora = () => new Date().toISOString().slice(0, 19);
const copia = (x) => structuredClone(x);
const espera = (ms = 60) => new Promise(r => setTimeout(r, ms));
const ORDEN_SALAS = Object.keys(EXH.SALAS);

let datos = null;
let memoria = null; // respaldo si localStorage no está disponible

function leer() {
  if (datos) return datos;
  let guardado = null;
  try { guardado = JSON.parse(localStorage.getItem(CLAVE) ?? 'null'); } catch { guardado = memoria; }
  datos = guardado?.epocas && Array.isArray(guardado.piezas) ? guardado : EXH.exhibicionInicial(ahora());
  // Datos guardados antes de la mini evaluación: se completan sin perder nada.
  const faltaba = !guardado || !datos.evaluaciones || !datos.recompensas || !datos.puntos;
  datos.evaluaciones ??= {};
  datos.recompensas ??= structuredClone(EV.RECOMPENSAS_INICIALES);
  datos.puntos ??= {};
  if (faltaba) escribir();
  return datos;
}
function escribir() {
  const texto = JSON.stringify(datos);
  try { localStorage.setItem(CLAVE, texto); return true; }
  catch (err) {
    if (err?.name === 'QuotaExceededError') throw new ErrorExhibicion(507, 'No hay espacio para guardar los cambios en este navegador.');
    memoria = JSON.parse(texto); return true; // navegación privada sin almacenamiento: solo esta visita
  }
}
const epocaDe = (id) => leer().epocas.find(e => e.id === id);
const epocaPublica = (e) => ({ id: e.id, sala: e.sala, orden: e.orden, personajeBase: e.personajeBase, nombre: copia(e.nombre), periodo: copia(e.periodo), personaje: copia(e.personaje) });
const piezaPublica = ({ permiso, iaGenerado, version, actualizadaPor, creadaEn, ...r }) => copia(r);
const quien = (usuario) => usuario?.nombre ?? 'Encargado';
/** Archivos que usa una pieza (fotos, galería y audios). */
const refs = (x) => [...(x.fotos ?? []).map(f => f.src), ...(x.galeria ?? []).map(g => g.src), x.audio?.es, x.audio?.en];

/* ------------------------------- Público ------------------------------- */
/** Salas con sus épocas activas y cuántas piezas publicadas tiene cada una. */
export async function obtenerExhibicion() {
  await espera(30);
  const d = leer();
  const pub = d.piezas.filter(p => p.estado === 'PUBLICADA');
  return Object.values(EXH.SALAS).map(s => ({
    ...copia(s),
    epocas: d.epocas.filter(e => e.sala === s.id && e.activo).sort(EXH.porOrden)
      .map(e => ({ ...epocaPublica(e), totalPiezas: pub.filter(p => p.epocaId === e.id).length })),
  }));
}

/** Época activa con sus piezas publicadas en orden; null si no existe. */
export async function obtenerEpocaExhibicion(id) {
  await espera(30);
  const d = leer(), e = epocaDe(id);
  if (!e || !e.activo) return null;
  const piezas = d.piezas.filter(p => p.epocaId === id && p.estado === 'PUBLICADA').sort(EXH.porOrden).map(piezaPublica);
  const hermanas = d.epocas.filter(x => x.sala === e.sala && x.activo).sort(EXH.porOrden).map(x => ({ id: x.id, nombre: copia(x.nombre) }));
  return { epoca: epocaPublica(e), piezas, hermanas };
}

/* ------------------------------ Encargado ------------------------------ */
export async function listarEpocasExhibicion() {
  const d = leer();
  return d.epocas.slice().sort((a, b) => ORDEN_SALAS.indexOf(a.sala) - ORDEN_SALAS.indexOf(b.sala) || a.orden - b.orden)
    .map(e => ({ ...copia(e),
      publicadas: d.piezas.filter(p => p.epocaId === e.id && p.estado === 'PUBLICADA').length,
      borradores: d.piezas.filter(p => p.epocaId === e.id && p.estado === 'BORRADOR').length }));
}

export async function actualizarEpocaExhibicion(id, cambios, usuario) {
  await espera();
  const e = epocaDe(id);
  if (!e) throw new ErrorExhibicion(404, 'La época no existe.');
  const n = EXH.normalizarEpoca({ ...e, ...cambios, personaje: { ...e.personaje, ...(cambios.personaje ?? {}) } });
  const errores = EXH.validarEpoca(n);
  if (Object.keys(errores).length) throw new ErrorExhibicion(422, 'Revisa los datos de la época.', errores);
  const antes = copia(e);
  const viejos = [e.personaje.imagen, e.personaje.audio?.es, e.personaje.audio?.en];
  Object.assign(e, n, { actualizadaEn: ahora(), actualizadaPor: quien(usuario) });
  try { escribir(); } catch (err) { Object.assign(e, antes); throw err; }
  const nuevos = [n.personaje.imagen, n.personaje.audio.es, n.personaje.audio.en];
  viejos.filter(r => r && !nuevos.includes(r)).forEach(eliminarMedio);
  return copia(e);
}

export async function listarPiezasEducativas({ epocaId = '', sala = '', estado = '', q = '' } = {}) {
  const d = leer();
  const k = normalizar(q);
  return d.piezas.filter(p => (!epocaId || p.epocaId === epocaId) && (!sala || epocaDe(p.epocaId)?.sala === sala) && (!estado || p.estado === estado)
      && (!k || normalizar([p.titulo.es, p.titulo.en, p.pais, p.anio, p.denominacion].join(' ')).includes(k)))
    .sort((a, b) => {
      const ea = epocaDe(a.epocaId), eb = epocaDe(b.epocaId);
      return ORDEN_SALAS.indexOf(ea?.sala) - ORDEN_SALAS.indexOf(eb?.sala) || (ea?.orden ?? 0) - (eb?.orden ?? 0) || a.orden - b.orden;
    }).map(copia);
}

export async function obtenerPiezaEducativa(id) {
  const p = leer().piezas.find(x => x.id === id);
  if (!p) throw new ErrorExhibicion(404, 'La pieza educativa no existe.');
  return copia(p);
}

function validar(n) {
  const errores = EXH.validarPiezaEducativa(n);
  if (n.epocaId && !epocaDe(n.epocaId)) errores.epocaId = 'La época elegida no existe.';
  if (n.estado === 'PUBLICADA' && !EXH.puedePublicarse(n))
    errores.estado = 'Para publicar falta: ' + EXH.requisitosPublicacion(n).filter(r => !r.ok).map(r => r.texto.toLowerCase()).join(', ') + '.';
  if (Object.keys(errores).length) throw new ErrorExhibicion(422, 'Revisa los datos de la pieza.', errores);
}

export async function crearPiezaEducativa(entrada, usuario) {
  await espera();
  const d = leer();
  const n = EXH.normalizarPiezaEducativa(entrada);
  validar(n);
  const orden = Math.max(0, ...d.piezas.filter(p => p.epocaId === n.epocaId).map(p => p.orden)) + 1;
  const p = { id: 'x-' + crypto.randomUUID().slice(0, 8), orden, ...n, version: 1, creadaEn: ahora(), actualizadaEn: ahora(), actualizadaPor: quien(usuario) };
  d.piezas.push(p);
  try { escribir(); } catch (err) { d.piezas.pop(); throw err; }
  return copia(p);
}

/** Control optimista: si `version` no coincide, otra pestaña la cambió (409). */
export async function actualizarPiezaEducativa(id, cambios, usuario) {
  await espera();
  const d = leer();
  const p = d.piezas.find(x => x.id === id);
  if (!p) throw new ErrorExhibicion(404, 'La pieza educativa no existe.');
  if (cambios.version !== undefined && cambios.version !== p.version) throw new ErrorExhibicion(409, 'Esta pieza cambió en otra pestaña. Recarga para ver la versión vigente.');
  const n = EXH.normalizarPiezaEducativa({ ...p, ...cambios });
  validar(n);
  const antes = copia(p);
  Object.assign(p, n, { version: p.version + 1, actualizadaEn: ahora(), actualizadaPor: quien(usuario) });
  if (n.epocaId !== antes.epocaId) p.orden = Math.max(0, ...d.piezas.filter(x => x.epocaId === n.epocaId && x.id !== id).map(x => x.orden)) + 1;
  try { escribir(); } catch (err) { Object.assign(p, antes); throw err; }
  refs(antes).filter(r => r && !refs(p).includes(r)).forEach(eliminarMedio);
  return copia(p);
}

export const cambiarEstadoPiezaEducativa = (id, estado, usuario) => actualizarPiezaEducativa(id, { estado }, usuario);

export async function moverPiezaEducativa(id, delta) {
  const d = leer();
  const p = d.piezas.find(x => x.id === id);
  if (!p) throw new ErrorExhibicion(404, 'La pieza educativa no existe.');
  const grupo = d.piezas.filter(x => x.epocaId === p.epocaId).sort(EXH.porOrden);
  const i = grupo.indexOf(p), j = i + Math.sign(delta);
  if (j < 0 || j >= grupo.length) return;
  [grupo[i], grupo[j]] = [grupo[j], grupo[i]];
  grupo.forEach((x, k) => { x.orden = k + 1; });
  escribir();
}

export async function eliminarPiezaEducativa(id) {
  const d = leer();
  const p = d.piezas.find(x => x.id === id);
  if (!p) throw new ErrorExhibicion(404, 'La pieza educativa no existe.');
  d.piezas = d.piezas.filter(x => x.id !== id);
  escribir();
  refs(p).forEach(r => r && eliminarMedio(r));
}

/** Vuelve a las épocas y piezas de ejemplo y borra los archivos subidos. */
export async function restablecerExhibicion() {
  await borrarMedios();
  datos = null;
  try { localStorage.removeItem(CLAVE); } catch { memoria = null; }
  intentos.clear();
  leer();
}

/* ===================== MINI EVALUACIÓN, PUNTOS Y CANJES =====================
 * Contrato pensado para el backend: la evaluación se inicia (preguntas SIN la
 * respuesta correcta) y se califica aparte. Aquí, mientras no hay backend, todo
 * queda en este navegador; los intentos viven en memoria.
 */
const intentos = new Map(); // intentoId → { epocaId, preguntas, usuarioId?, resultado? }

function contextoEpoca(epocaId) {
  const d = leer(), e = epocaDe(epocaId);
  if (!e) return null;
  const pub = (pred) => d.piezas.filter(p => p.estado === 'PUBLICADA' && pred(p)).sort(EXH.porOrden);
  const epocasSala = d.epocas.filter(x => x.sala === e.sala && x.activo).sort(EXH.porOrden);
  return {
    epoca: e,
    piezas: pub(p => p.epocaId === epocaId),
    contexto: { piezasSala: pub(p => epocasSala.some(x => x.id === p.epocaId)), epocasSala, tipoSala: EXH.SALAS[e.sala]?.tipo ?? 'moneda' },
  };
}
const configDe = (epocaId) => EV.normalizarConfigEvaluacion(leer().evaluaciones[epocaId] ?? {});
const sinRespuesta = ({ correcta, explicacion, ...q }) => copia(q);

/** Público: ¿hay evaluación en esta época y cuántas preguntas tiene? */
export async function resumenEvaluacion(epocaId) {
  const cx = contextoEpoca(epocaId);
  if (!cx || !cx.epoca.activo) return null;
  const config = configDe(epocaId);
  const banco = EV.bancoDePreguntas(config, EV.preguntasAutomaticas(cx.epoca, cx.piezas, cx.contexto));
  const preguntas = Math.min(config.preguntasPorIntento, EV.capacidad(banco));
  return { activa: config.activa && preguntas >= 2, preguntas, puntosPorAcierto: config.puntosPorAcierto, bonoPerfecto: config.bonoPerfecto,
    maximo: preguntas * config.puntosPorAcierto + config.bonoPerfecto };
}

/** Público: inicia un intento. Las preguntas llegan sin la respuesta correcta. */
export async function iniciarEvaluacion(epocaId) {
  await espera(30);
  const cx = contextoEpoca(epocaId);
  if (!cx || !cx.epoca.activo) throw new ErrorExhibicion(404, 'Esta sección no está disponible.');
  const config = configDe(epocaId);
  if (!config.activa) throw new ErrorExhibicion(409, 'La mini evaluación de esta sección no está disponible.');
  const azar = EV.crearAzar(Date.now() ^ Math.floor(Math.random() * 1e9));
  const banco = EV.bancoDePreguntas(config, EV.preguntasAutomaticas(cx.epoca, cx.piezas, cx.contexto, azar));
  const preguntas = EV.elegirPreguntas(banco, config.preguntasPorIntento, azar)
    .map(q => q.origen === 'PROPIA' ? mezclarOpciones(q, azar) : q);
  if (preguntas.length < 2) throw new ErrorExhibicion(409, 'Todavía no hay suficientes piezas para la mini evaluación.');
  const id = 'ev-' + crypto.randomUUID().slice(0, 12);
  intentos.set(id, { epocaId, preguntas, creado: Date.now() });
  if (intentos.size > 50) intentos.delete(intentos.keys().next().value);
  return { intentoId: id, epocaId, preguntas: preguntas.map(sinRespuesta), puntosPorAcierto: config.puntosPorAcierto, bonoPerfecto: config.bonoPerfecto };
}
function mezclarOpciones(q, azar) {
  const orden = EV.barajar(q.opciones.map((_, i) => i), azar);
  return { ...q, opciones: orden.map(i => q.opciones[i]), correcta: orden.indexOf(q.correcta) };
}

function cuentaDe(usuario) {
  const d = leer();
  const c = d.puntos[usuario.id] ??= { movimientos: [], progreso: {}, canjes: [] };
  c.nombre = usuario.nombre; c.email = usuario.email;
  return c;
}
const saldoDe = (c) => c.movimientos.reduce((s, m) => s + m.puntos, 0);

/** Suma al usuario lo que supera su mejor puntuación de esa época. */
function acreditar(usuario, intento) {
  const c = cuentaDe(usuario);
  const r = intento.resultado;
  const prev = c.progreso[intento.epocaId] ?? { mejorPuntos: 0, aprobada: false, perfecto: false, intentos: 0 };
  const ganados = EV.puntosAOtorgar(prev.mejorPuntos, r.puntos);
  c.progreso[intento.epocaId] = { mejorPuntos: Math.max(prev.mejorPuntos, r.puntos), aprobada: prev.aprobada || r.aprobada,
    perfecto: prev.perfecto || r.perfecto, intentos: prev.intentos + 1, ultima: ahora() };
  const e = epocaDe(intento.epocaId);
  if (ganados > 0) c.movimientos.push({ id: 'm-' + crypto.randomUUID().slice(0, 8), tipo: 'GANADO', puntos: ganados, fecha: ahora(),
    detalle: { es: `Mini evaluación · ${e?.nombre.es ?? ''}`, en: `Quiz · ${e?.nombre.en || e?.nombre.es || ''}` }, epocaId: intento.epocaId });
  intento.usuarioId = usuario.id;
  escribir();
  return { ganados, mejorAnterior: prev.mejorPuntos, saldo: saldoDe(c) };
}

/**
 * Público: califica un intento. Con sesión de CLIENTE suma los puntos; sin sesión
 * devuelve el resultado con `pendiente: true` para reclamarlo al iniciar sesión.
 */
export async function responderEvaluacion(intentoId, respuestas, usuario = null) {
  await espera(30);
  const it = intentos.get(intentoId);
  if (!it) throw new ErrorExhibicion(404, 'La evaluación venció. Vuelve a empezarla.');
  if (it.resultado) throw new ErrorExhibicion(409, 'Esta evaluación ya fue respondida.');
  const config = configDe(it.epocaId);
  it.resultado = EV.calificar(it.preguntas, Array.isArray(respuestas) ? respuestas.map(n => (Number.isInteger(n) ? n : null)) : [], config);
  const r = { ...copia(it.resultado), correctas: it.preguntas.map(q => q.correcta), explicaciones: it.preguntas.map(q => copia(q.explicacion)) };
  if (usuario?.rol === 'CLIENTE') return { ...r, ...acreditar(usuario, it), pendiente: false };
  return { ...r, ganados: 0, pendiente: usuario?.rol !== 'ENCARGADO' };
}

/** Tras iniciar sesión: suma el resultado de un intento respondido sin sesión. */
export async function reclamarEvaluacion(intentoId, usuario) {
  const it = intentos.get(intentoId);
  if (!it?.resultado) throw new ErrorExhibicion(404, 'No hay un resultado por guardar.');
  if (it.usuarioId) throw new ErrorExhibicion(409, 'Este resultado ya se guardó.');
  if (usuario?.rol !== 'CLIENTE') throw new ErrorExhibicion(403, 'Los puntos se guardan en cuentas de clientes.');
  return acreditar(usuario, it);
}

/** Cliente: saldo, historial, progreso por época, insignias y canjes. */
export async function misPuntos(usuario) {
  if (usuario?.rol !== 'CLIENTE') throw new ErrorExhibicion(403, 'Los puntos son para cuentas de clientes.');
  const d = leer(), c = cuentaDe(usuario);
  const epocas = d.epocas.filter(e => e.activo);
  const ganados = c.movimientos.filter(m => m.puntos > 0).reduce((s, m) => s + m.puntos, 0);
  return {
    saldo: saldoDe(c), ganados, canjeados: ganados - saldoDe(c),
    movimientos: copia(c.movimientos).reverse(),
    progreso: epocas.map(e => ({ epocaId: e.id, sala: e.sala, nombre: copia(e.nombre), ...(c.progreso[e.id] ?? { mejorPuntos: 0, aprobada: false, perfecto: false, intentos: 0 }) })),
    insignias: EV.insigniasDe(c.progreso, epocas),
    canjes: copia(c.canjes).reverse(),
  };
}

/* ------------------------------ Recompensas ------------------------------ */
export async function listarRecompensas({ todas = false } = {}) {
  const d = leer();
  return copia(d.recompensas.filter(r => todas || (r.activa && (r.stock === null || r.stock > 0))));
}
export async function guardarRecompensa(id, entrada) {
  await espera();
  const d = leer();
  const n = EV.normalizarRecompensa(entrada);
  const errores = EV.validarRecompensa(n);
  if (Object.keys(errores).length) throw new ErrorExhibicion(422, 'Revisa los datos de la recompensa.', errores);
  if (id) {
    const r = d.recompensas.find(x => x.id === id);
    if (!r) throw new ErrorExhibicion(404, 'La recompensa no existe.');
    Object.assign(r, n);
    escribir();
    return copia(r);
  }
  const r = { id: 'r-' + crypto.randomUUID().slice(0, 8), ...n };
  d.recompensas.push(r);
  escribir();
  return copia(r);
}
/** Si ya se canjeó alguna vez, solo se desactiva (los códigos entregados siguen válidos). */
export async function eliminarRecompensa(id) {
  const d = leer();
  const r = d.recompensas.find(x => x.id === id);
  if (!r) throw new ErrorExhibicion(404, 'La recompensa no existe.');
  const usada = Object.values(d.puntos).some(c => c.canjes.some(k => k.recompensaId === id));
  if (usada) r.activa = false; else d.recompensas = d.recompensas.filter(x => x.id !== id);
  escribir();
  return { desactivada: usada };
}

/** Cliente: canjea una recompensa y recibe un código para presentar en la tienda. */
export async function canjearRecompensa(recompensaId, usuario) {
  await espera();
  if (usuario?.rol !== 'CLIENTE') throw new ErrorExhibicion(403, 'Inicia sesión con tu cuenta de cliente para canjear.');
  const d = leer(), c = cuentaDe(usuario);
  const r = d.recompensas.find(x => x.id === recompensaId && x.activa);
  if (!r) throw new ErrorExhibicion(404, 'Esta recompensa ya no está disponible.');
  if (r.stock !== null && r.stock <= 0) throw new ErrorExhibicion(409, 'Esta recompensa se agotó.');
  if (saldoDe(c) < r.puntos) throw new ErrorExhibicion(409, `Te faltan ${r.puntos - saldoDe(c)} puntos para esta recompensa.`);
  const usados = new Set(Object.values(d.puntos).flatMap(x => x.canjes.map(k => k.codigo)));
  let codigo; do codigo = EV.codigoCanje(); while (usados.has(codigo));
  const canje = { id: 'k-' + crypto.randomUUID().slice(0, 8), codigo, recompensaId: r.id, nombre: copia(r.nombre), tipo: r.tipo, porcentaje: r.porcentaje,
    puntos: r.puntos, estado: 'PENDIENTE', fecha: ahora() };
  c.canjes.push(canje);
  c.movimientos.push({ id: 'm-' + crypto.randomUUID().slice(0, 8), tipo: 'CANJE', puntos: -r.puntos, fecha: ahora(), detalle: { es: `Canje · ${r.nombre.es}`, en: `Redeemed · ${r.nombre.en || r.nombre.es}` }, codigo });
  if (r.stock !== null) r.stock -= 1;
  escribir();
  return { ...copia(canje), saldo: saldoDe(c) };
}

/** Encargado: canjes de todos los clientes (en este navegador mientras no haya backend). */
export async function listarCanjes({ q = '', estado = '' } = {}) {
  const d = leer();
  const k = normalizar(q);
  return Object.entries(d.puntos).flatMap(([usuarioId, c]) => c.canjes.map(x => ({ ...copia(x), usuarioId, cliente: c.nombre, email: c.email })))
    .filter(x => (!estado || x.estado === estado) && (!k || normalizar([x.codigo, x.cliente, x.email, x.nombre.es].join(' ')).includes(k)))
    .sort((a, b) => b.fecha.localeCompare(a.fecha));
}
/** Encargado: marcar entregado o anular (anular devuelve los puntos y el stock). */
export async function cambiarEstadoCanje(canjeId, estado) {
  if (!['ENTREGADO', 'ANULADO'].includes(estado)) throw new ErrorExhibicion(400, 'Estado no válido.');
  const d = leer();
  for (const c of Object.values(d.puntos)) {
    const k = c.canjes.find(x => x.id === canjeId);
    if (!k) continue;
    if (k.estado !== 'PENDIENTE') throw new ErrorExhibicion(409, 'Este canje ya fue procesado.');
    k.estado = estado; k.procesado = ahora();
    if (estado === 'ANULADO') {
      c.movimientos.push({ id: 'm-' + crypto.randomUUID().slice(0, 8), tipo: 'DEVOLUCION', puntos: k.puntos, fecha: ahora(), detalle: { es: `Canje anulado · ${k.nombre.es}`, en: `Cancelled · ${k.nombre.en || k.nombre.es}` }, codigo: k.codigo });
      const r = d.recompensas.find(x => x.id === k.recompensaId);
      if (r && r.stock !== null) r.stock += 1;
    }
    escribir();
    return copia(k);
  }
  throw new ErrorExhibicion(404, 'El canje no existe.');
}

/* --------------------------- Configuración (encargado) --------------------------- */
/** Configuración de la evaluación de una época con el banco automático (para revisarlo). */
export async function obtenerConfigEvaluacion(epocaId) {
  const cx = contextoEpoca(epocaId);
  if (!cx) throw new ErrorExhibicion(404, 'La época no existe.');
  const config = configDe(epocaId);
  const automaticas = EV.preguntasAutomaticas(cx.epoca, cx.piezas, cx.contexto, EV.crearAzar(7));
  return { config: copia(config), automaticas: copia(automaticas), piezas: cx.piezas.map(p => ({ id: p.id, titulo: copia(p.titulo) })),
    disponibles: EV.capacidad(EV.bancoDePreguntas(config, automaticas)) };
}
export async function actualizarConfigEvaluacion(epocaId, entrada) {
  await espera();
  if (!epocaDe(epocaId)) throw new ErrorExhibicion(404, 'La época no existe.');
  const n = EV.normalizarConfigEvaluacion(entrada);
  const errores = {};
  n.propias.forEach((q, i) => { const e = EV.validarPreguntaPropia(q); if (Object.keys(e).length) errores[`propias.${i}`] = Object.values(e).join(' '); });
  if (Object.keys(errores).length) throw new ErrorExhibicion(422, 'Revisa las preguntas propias.', errores);
  leer().evaluaciones[epocaId] = n;
  escribir();
  return copia(n);
}
