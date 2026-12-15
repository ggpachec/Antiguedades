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
  if (!guardado) escribir();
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
  const refs = (x) => [...x.fotos.map(f => f.src), x.audio?.es, x.audio?.en];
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
  [...p.fotos.map(f => f.src), p.audio?.es, p.audio?.en].forEach(r => r && eliminarMedio(r));
}

/** Vuelve a las épocas y piezas de ejemplo y borra los archivos subidos. */
export async function restablecerExhibicion() {
  await borrarMedios();
  datos = EXH.exhibicionInicial(ahora());
  escribir();
}
