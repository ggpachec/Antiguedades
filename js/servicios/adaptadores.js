/**
 * Adaptadores entre los contratos del backend y la forma que usan las vistas
 * del prototipo (fase 6B). Funciones PURAS: sin DOM, sin red y sin
 * almacenamiento. Pruebas: pruebas/adaptadores.test.mjs.
 *
 * Regla: los datos del backend nunca se completan con valores inventados. Lo
 * que no viene, queda vacío.
 */
import {
  TIPOS, ES_LOTE, CODIGO_CONTINENTE, CODIGO_EMISION, NOMBRES_TIPO_EMISION, NOMBRES_TIPO_EMISOR, NOMBRES_TIPO_MEDALLA,
  NOMBRES_TEMATICA, CALIDADES_FILTRO, LIMITES_RANGO_PRECIO,
} from '../config/catalogos.js';
import { periodoDesdeAnio } from '../dominio/reglas.js';

/* ------------------------------------------------------------------ */
/* Seguridad de URLs                                                   */
/* ------------------------------------------------------------------ */
const HOSTS_LOCALES = ['127.0.0.1', 'localhost', '[::1]'];

/**
 * Solo URLs de imagen seguras: https, http únicamente en el equipo de
 * desarrollo, blob: (vista previa local) y data: de imagen. Cualquier otra
 * (javascript:, data:text/html, rutas relativas raras…) → null.
 */
export function urlImagenSegura(url) {
  if (typeof url !== 'string' || !url || url.length > 4096) return null;
  if (/^data:image\/(png|jpeg|webp|gif|svg\+xml)[;,]/i.test(url)) return url;
  let u;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol === 'https:') return u.href;
  if (u.protocol === 'http:' && HOSTS_LOCALES.includes(u.hostname)) return u.href;
  if (u.protocol === 'blob:') return url;
  return null;
}

/* ------------------------------------------------------------------ */
/* Catálogo público                                                    */
/* ------------------------------------------------------------------ */

/** Año visible: «1978», «1980–1981», «50 a. C.», «100–50 a. C.». */
export function textoAnio({ anioInicio, anioFin, era } = {}) {
  if (anioInicio === null || anioInicio === undefined || anioInicio === '') return '';
  const ac = era === 'AC' ? ' a. C.' : '';
  return anioFin !== null && anioFin !== undefined && anioFin !== '' && Number(anioFin) !== Number(anioInicio)
    ? `${anioInicio}–${anioFin}${ac}` : `${anioInicio}${ac}`;
}

const CARA = { ANVERSO: 'anverso', REVERSO: 'reverso', DETALLE: 'detalle', GENERAL: 'detalle' };
const CARA_POR_ORDEN = { 1: 'anverso', 2: 'reverso', 3: 'detalle' };

/** Fotos del backend → [{ cara, src, orden, alt }] (solo URLs seguras). */
export function fotosVista(fotos = []) {
  return (Array.isArray(fotos) ? fotos : [])
    .map((f) => ({ cara: CARA[f?.tipoImagen] ?? CARA_POR_ORDEN[f?.orden] ?? 'detalle', src: urlImagenSegura(f?.url), orden: f?.orden ?? null, alt: f?.textoAlternativo ?? '' }))
    .filter((f) => f.src);
}

const nombresPaises = (p) => {
  const n = (p.paises ?? []).map((x) => x?.nombre).filter(Boolean);
  if (n.length) return n.join(' / ');
  return p.paisesVarios ? 'Varios' : '';
};

/**
 * Pieza pública del backend (tarjeta o ficha) → modelo de vista del
 * prototipo (el que usan tarjetaPieza, el visor 3D y la ficha).
 */
export function piezaPublica(p) {
  const fotos = fotosVista(p.fotos ?? (p.fotoPrincipal ? [p.fotoPrincipal] : []));
  const calidad = p.calidad?.codigo ? [p.calidad.codigo, p.calidad.detalle].filter(Boolean).join(' ') : '';
  const descuento = Number(p.precio?.descuentoPorcentaje) || 0;
  return {
    origen: 'real',
    id: p.id,
    tipo: p.tipo,
    nombre: p.nombre ?? '',
    // En el esquema las medallas tienen nombre y no denominación; el título del prototipo usa la denominación.
    denominacion: p.denominacion || (p.tipo === 'medalla' ? p.nombre ?? '' : ''),
    pais: nombresPaises(p),
    paises: (p.paises ?? []).map((x) => ({ codigo: x.codigo, nombre: x.nombre, continente: x.continente })),
    anio: textoAnio(p),
    anioInicio: p.anioInicio ?? null, anioFin: p.anioFin ?? null, era: p.era ?? null,
    periodo: p.periodo ?? null,
    material: p.material ?? '',
    calidad,
    calidadNombre: p.calidad?.nombre ?? '',
    // Precios como texto exacto del backend; solo se convierten al mostrarlos.
    precio: p.precio?.base ?? null,
    precioPublico: { base: p.precio?.base ?? null, final: p.precio?.final ?? null, descuento },
    publicacion: { fechaPublicacion: p.fechaPublicacion ?? null, promocion: p.precio?.promocion?.nombre ?? '' },
    disponible: p.disponible === true,
    nuevo: p.nuevo === true,
    fotos,
    ilustracion: fotos.length === 0,
    descripcion: p.descripcion ?? '',
    codigoCatalogo: p.codigoCatalogo ?? '',
    tipoEmision: NOMBRES_TIPO_EMISION[p.tipoEmision] ?? '',
    tipoEmisor: NOMBRES_TIPO_EMISOR[p.tipoEmisor] ?? '',
    tipoMedalla: NOMBRES_TIPO_MEDALLA[p.tipoMedalla] ?? '',
    tematicas: (p.tematicas ?? []).map((t) => NOMBRES_TEMATICA[t] ?? t),
    peso: p.pesoGramos ?? '',
    fineza: p.fineza ?? '',
    onzaTroy: p.contenidoOnzaTroy ?? '',
    graduador: p.graduador ?? '',
    notasPublicas: p.notasPublicas ?? '',
  };
}

const ZONAS = ['monedas', 'billetes', 'medallas'];
export const ORDENES_REALES = ['novedades', 'recientes', 'precioAsc', 'precioDesc', 'anioAsc', 'anioDesc'];

/**
 * Filtros de la vista del catálogo → parámetros de GET /api/piezas.
 * Solo lo que el backend admite; lo demás se descarta (nunca se inventa).
 */
export function parametrosCatalogo(f = {}, { pagina = 1, porPagina = 24 } = {}) {
  const p = { pagina, porPagina };
  if (ZONAS.includes(f.zona)) p.zona = f.zona;
  if (f.q) p.q = String(f.q).trim().slice(0, 100);
  if (f.lotes === 'solo' || f.lotes === 'sin') p.lotes = f.lotes;
  if (f.periodo?.length) p.periodo = [...f.periodo];
  if (f.continente?.length) p.continente = f.continente.map((c) => CODIGO_CONTINENTE[c] ?? c).filter((c) => /^[A-Z_]+$/.test(c));
  if (f.pais?.length) p.pais = f.pais.filter((c) => /^[A-Z0-9]{2,3}$/.test(c));
  if (f.material?.length) p.material = [...f.material];
  const graduables = new Set([...CALIDADES_FILTRO.monedas, ...CALIDADES_FILTRO.billetes].filter((g) => g.graduada).map((g) => g.id));
  const calidades = (f.calidad ?? []).filter((c) => !graduables.has(c));
  if (calidades.length) p.calidad = calidades;
  if (f.graduada || (f.calidad ?? []).some((c) => graduables.has(c))) p.graduada = 'true';
  if (f.emision?.length) p.emision = f.emision.map((e) => CODIGO_EMISION[e] ?? e);
  if (f.emisor?.length) p.emisor = [...f.emisor];
  if (f.tipoMedalla?.length) p.tipoMedalla = [...f.tipoMedalla];
  const rango = LIMITES_RANGO_PRECIO[f.precio?.[0]];
  if (rango) { if (rango[0]) p.precioMin = rango[0]; if (rango[1]) p.precioMax = rango[1]; }
  if (/^-?\d{1,4}$/.test(String(f.anioDesde ?? ''))) p.anioDesde = String(f.anioDesde);
  if (/^-?\d{1,4}$/.test(String(f.anioHasta ?? ''))) p.anioHasta = String(f.anioHasta);
  if (['hoy', 'semana', 'mes'].includes(f.novedad)) p.novedad = f.novedad;
  if (f.soloDisponibles) p.soloDisponibles = 'true';
  p.orden = ORDENES_REALES.includes(f.orden) ? f.orden : 'novedades';
  return p;
}

/** Respuesta paginada del catálogo → forma común de las vistas. */
export function paginaCatalogo(r) {
  const items = (r?.elementos ?? []).map(piezaPublica);
  return { items, total: r?.total ?? 0, pagina: r?.pagina ?? 1, porPagina: r?.porPagina ?? items.length, totalPaginas: r?.totalPaginas ?? 1, facetas: null };
}

/** Ecuador primero (si está), el resto en el orden recibido. No lo selecciona. */
export function ecuadorPrimero(paises, esEcuador = ([codigo]) => codigo === 'ECU') {
  const lista = [...(paises ?? [])];
  const i = lista.findIndex(esEcuador);
  if (i > 0) lista.unshift(...lista.splice(i, 1));
  return lista;
}

/* ------------------------------------------------------------------ */
/* Inventario (administración)                                         */
/* ------------------------------------------------------------------ */
export const TIPOS_REALES = ['moneda', 'billete', 'medalla', 'loteMoneda', 'loteBillete', 'loteMedalla'];
const INDIVIDUALES = ['moneda', 'billete', 'medalla'];
export const esIndividual = (tipo) => INDIVIDUALES.includes(tipo);

/** Igual que APLICA en el backend (inventory.validation.js). Campo ausente = aplica a todos. */
export const APLICA = Object.freeze({
  denominacion: ['moneda', 'billete'],
  codigoCatalogo: ['moneda', 'billete'],
  anioInicio: INDIVIDUALES,
  anioFin: ['moneda'],
  era: ['moneda'],
  tipoEmision: ['moneda'],
  idMaterial: INDIVIDUALES,
  idGraduador: INDIVIDUALES,
  pesoGramos: ['moneda', 'medalla'],
  fineza: ['moneda', 'medalla'],
  tipoEmisor: ['billete', 'loteBillete'],
  tematicas: ['billete', 'loteBillete'],
  tipoMedalla: ['medalla', 'loteMedalla'],
  paisesVarios: ['loteMoneda', 'loteBillete', 'loteMedalla'],
  contenidoOnzaTroy: ['moneda', 'medalla', 'loteMoneda', 'loteMedalla'],
});
export const aplica = (campo, tipo) => !APLICA[campo] || APLICA[campo].includes(tipo);

/** Campos de la ficha que este frontend envía (subconjunto de CAMPOS del backend; nunca campos del servidor). */
export const CAMPOS_FICHA = Object.freeze([
  'nombre', 'descripcion', 'denominacion', 'codigoCatalogo', 'periodo', 'anioInicio', 'anioFin', 'era', 'paisesVarios',
  'idMaterial', 'idCalidad', 'calidadDetalle', 'idGraduador', 'tipoEmision', 'tipoEmisor', 'tipoMedalla', 'tematicas',
  'pesoGramos', 'fineza', 'contenidoOnzaTroy', 'precio', 'fechaIngreso', 'notasPublicas',
]);
const ENTEROS = new Set(['anioInicio', 'anioFin', 'idMaterial', 'idCalidad', 'idGraduador']);
const DECIMALES = new Set(['pesoGramos', 'fineza', 'contenidoOnzaTroy', 'precio']);

/** «12,50» → «12.50»; espacios fuera. No convierte a número (sin coma flotante). */
export function normalizarDecimal(v) {
  const t = String(v ?? '').trim().replace(/\s/g, '');
  if (!t) return '';
  return /^\d+,\d+$/.test(t) ? t.replace(',', '.') : t;
}

const vacio = (v) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0);

/** Ficha del backend → valores del formulario (texto en los campos, listas para países y existencias). */
export function fichaAValores(ficha) {
  const v = { tipo: ficha.tipo };
  for (const k of CAMPOS_FICHA) {
    const x = ficha[k];
    if (k === 'tematicas') v[k] = Array.isArray(x) ? [...x] : [];
    else if (k === 'paisesVarios') v[k] = x === true;
    else if (k === 'era') v[k] = x ?? 'DC';
    else v[k] = x === null || x === undefined ? '' : String(x);
  }
  v.paises = (ficha.paises ?? []).map((p) => p.id);
  v.existencias = (ficha.existencias ?? []).map((e) => ({ idUbicacion: e.idUbicacion, cantidad: Number(e.cantidad) }));
  return v;
}

/** Valor del formulario → valor del contrato. '' = sin valor (null). */
function valorContrato(k, x) {
  if (k === 'tematicas') return Array.isArray(x) ? x : [];
  if (k === 'paisesVarios') return x === true;
  if (k === 'era') return x === 'AC' ? 'AC' : 'DC';
  if (vacio(x)) return null;
  if (ENTEROS.has(k)) return /^-?\d+$/.test(String(x).trim()) ? Number(String(x).trim()) : String(x).trim();
  if (DECIMALES.has(k)) return normalizarDecimal(x);
  return String(x).trim();
}

/** Valor de un campo del formulario en el formato del contrato (decisiones corregidas de la IA). */
export const valorCampoContrato = (k, x) => valorContrato(k, x);

const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Valores → cuerpo para POST/PUT /api/admin/piezas.
 *  - Solo campos que aplican al tipo (los demás no se envían; al editar, si
 *    tenían valor guardado se envían como null para limpiarlos).
 *  - Con `original` (edición) se omite lo que no cambió: el backend conserva
 *    lo omitido y solo escribe las diferencias.
 *  - paises/existencias reemplazan la lista completa SOLO si cambiaron.
 */
export function valoresAPayload(valores, { original = null } = {}) {
  const tipo = valores.tipo;
  const cuerpo = {};
  const base = original ? fichaAValores(original) : null;
  if (!original) cuerpo.tipo = tipo;
  for (const k of CAMPOS_FICHA) {
    const nuevo = aplica(k, tipo) ? valorContrato(k, valores[k]) : (k === 'tematicas' ? [] : k === 'paisesVarios' ? false : k === 'era' ? 'DC' : null);
    if (!original) {
      if (!aplica(k, tipo)) continue;
      if (nuevo === null || (Array.isArray(nuevo) && !nuevo.length) || (k === 'paisesVarios' && !nuevo) || (k === 'era' && nuevo === 'DC')) continue;
      cuerpo[k] = nuevo;
    } else {
      const anterior = valorContrato(k, base[k]);
      if (!igual(nuevo, anterior)) cuerpo[k] = nuevo;
    }
  }
  const paises = (valores.paises ?? []).map(Number).filter((x) => Number.isSafeInteger(x) && x > 0);
  const existencias = (valores.existencias ?? []).map((e) => ({ idUbicacion: Number(e.idUbicacion), cantidad: Number(e.cantidad) }));
  if (!original ? paises.length : !igual([...paises].sort(), [...base.paises].sort())) cuerpo.paises = paises;
  const clave = (l) => JSON.stringify([...l].sort((a, b) => a.idUbicacion - b.idUbicacion));
  if (!original ? existencias.length : clave(existencias) !== clave(base.existencias)) cuerpo.existencias = existencias;
  if (original) cuerpo.version = original.version;
  return cuerpo;
}

/** Validación previa a aprobar (la definitiva la hace el backend: sus 422 se muestran igual). */
export function validarAprobacion(v) {
  const e = {};
  const tipo = v.tipo;
  if (!TIPOS_REALES.includes(tipo)) { e.tipo = 'Selecciona el tipo de pieza.'; return e; }
  for (const k of ['precio', 'fechaIngreso', 'idCalidad']) if (vacio(v[k])) e[k] = 'Obligatorio para aprobar la ficha.';
  if (tipo === 'moneda' || tipo === 'billete') { if (vacio(v.denominacion)) e.denominacion = 'Obligatorio para aprobar la ficha.'; }
  else if (vacio(v.nombre)) e.nombre = 'Obligatorio para aprobar la ficha.';
  if (!['loteBillete', 'loteMedalla'].includes(tipo) && vacio(v.periodo) && vacio(v.anioInicio)) e.periodo = 'Indica el periodo o el año para aprobar la ficha.';
  const paises = v.paises ?? [];
  if (esIndividual(tipo) && paises.length !== 1) e.paises = 'Indica el país: el código de inventario lo necesita.';
  if (!esIndividual(tipo) && paises.length === 0 && !v.paisesVarios) e.paises = 'Indica al menos un país o marca «países varios».';
  if (!(v.existencias ?? []).length) e.existencias = 'Registra al menos una ubicación con su cantidad (0 si está agotada).';
  return Object.assign(validarFormato(v), e);
}

/** Comprobaciones de formato que no dependen de aprobar (también al guardar borrador). */
export function validarFormato(v) {
  const e = {};
  const precio = normalizarDecimal(v.precio);
  if (precio && !/^\d{1,10}(\.\d{1,2})?$/.test(precio)) e.precio = 'Importe con hasta 2 decimales (p. ej. 18.50).';
  for (const k of ['pesoGramos', 'contenidoOnzaTroy']) {
    const x = normalizarDecimal(v[k]);
    if (x && aplica(k, v.tipo) && !/^\d{1,8}(\.\d{1,4})?$/.test(x)) e[k] = 'Número con hasta 4 decimales.';
  }
  const fineza = normalizarDecimal(v.fineza);
  if (fineza && aplica('fineza', v.tipo) && !(/^[01](\.\d{1,3})?$/.test(fineza) && Number(fineza) >= 0.001 && Number(fineza) <= 1)) e.fineza = 'Entre 0.001 y 1.000.';
  for (const k of ['anioInicio', 'anioFin']) {
    if (!vacio(v[k]) && aplica(k, v.tipo) && !(/^\d{1,4}$/.test(String(v[k]).trim()) && Number(v[k]) >= 1)) e[k] = 'Año entre 1 y 9999.';
  }
  if (!e.anioFin && !vacio(v.anioFin) && aplica('anioFin', v.tipo)) {
    if (vacio(v.anioInicio)) e.anioFin = 'Indica primero el año inicial.';
    else if (v.era === 'AC' ? +v.anioFin > +v.anioInicio : +v.anioFin < +v.anioInicio) e.anioFin = v.era === 'AC' ? 'En la era a. C., el año final debe ser menor o igual al inicial.' : 'Debe ser mayor o igual al año inicial.';
  }
  if (!vacio(v.fechaIngreso) && !/^\d{4}-\d{2}-\d{2}$/.test(String(v.fechaIngreso))) e.fechaIngreso = 'Usa el formato AAAA-MM-DD.';
  if (v.tipo === 'billete' && v.nombre && [...v.nombre].length > 30) e.nombre = 'Máximo 30 caracteres en billetes.';
  if (aplica('codigoCatalogo', v.tipo) && v.codigoCatalogo && [...v.codigoCatalogo.trim()].length > 12) e.codigoCatalogo = 'Máximo 12 caracteres.';
  if (ES_LOTE(v.tipo) && v.descripcion && [...v.descripcion].length > 1800) e.descripcion = 'Máximo 1800 caracteres en sets y lotes.';
  if (esIndividual(v.tipo) && (v.paises ?? []).length > 1) e.paises = 'Una pieza individual admite un único país.';
  const err = validarExistencias(v.existencias ?? [], { maximo: esIndividual(v.tipo) ? 2 : 50 });
  if (err) e.existencias = err;
  return e;
}

/** Existencias: sin ubicaciones repetidas, cantidades enteras ≥ 0 y hasta `maximo` filas. Devuelve mensaje o null. */
export function validarExistencias(lista, { maximo = 50 } = {}) {
  if (lista.length > maximo) return maximo === 2 ? 'Una pieza individual admite hasta 2 ubicaciones.' : `Máximo ${maximo} ubicaciones.`;
  const ids = lista.map((e) => Number(e.idUbicacion));
  if (ids.some((x) => !Number.isSafeInteger(x) || x <= 0)) return 'Elige la ubicación de cada fila.';
  if (new Set(ids).size !== ids.length) return 'Hay ubicaciones repetidas.';
  if (lista.some((e) => !Number.isSafeInteger(Number(e.cantidad)) || Number(e.cantidad) < 0 || String(e.cantidad).trim() === '')) return 'Cada cantidad debe ser un entero mayor o igual a 0.';
  return null;
}
export const totalExistencias = (lista) => (lista ?? []).reduce((s, e) => s + (Number(e.cantidad) || 0), 0);

/** Periodo calculado desde el año (a. C. siempre es Antiguo), igual que la función de PostgreSQL. */
export function periodoSugerido(anioInicio, era) {
  if (vacio(anioInicio) || !/^\d{1,4}$/.test(String(anioInicio).trim())) return null;
  if (era === 'AC') return 'ANTIGUO';
  return periodoDesdeAnio(Number(anioInicio));
}

/** Detalle de un 422 del backend → errores por campo del formulario (foto1..3 y listas incluidas). */
export function erroresPorCampo(detalle) {
  const e = {};
  for (const [k, msg] of Object.entries(detalle ?? {})) e[k] = typeof msg === 'string' ? msg : 'Valor no válido.';
  return e;
}

/** Fila del listado de inventario → datos de la tabla. */
export function filaInventario(el) {
  return {
    id: el.id,
    tipo: el.tipo,
    tipoNombre: TIPOS[el.tipo]?.nombre ?? el.tipo,
    codigo: el.codigoInventario ?? '',
    titulo: (ES_LOTE(el.tipo) || el.tipo === 'medalla' ? el.nombre : el.denominacion || el.nombre) || el.nombre || el.denominacion || '(sin nombre)',
    paises: (el.paises ?? []).map((p) => p.nombre).join(' / '),
    anio: textoAnio(el),
    estado: el.estado,
    publicado: el.publicado === true,
    precio: el.precio ?? null,
    version: el.version,
    cantidadTotal: el.cantidadTotal ?? '0',
    existencias: el.existencias ?? [],
    foto: urlImagenSegura(el.fotoPrincipal?.url),
    eliminado: Boolean(el.eliminadoEn),
  };
}

/**
 * Resultado de DELETE /admin/papelera/:id → texto para la persona.
 * «pendiente»: la ficha YA no existe (no se puede restaurar); solo faltan
 * archivos en Storage, que el servidor reintenta solo.
 */
export function mensajeEliminada(r) {
  return r?.limpieza === 'pendiente'
    ? 'Ficha eliminada definitivamente. Algunas fotografías se borrarán de Storage más tarde (reintento automático).'
    : 'Ficha eliminada definitivamente';
}

/** Resumen de GET /admin/papelera/limpieza → aviso, o '' si no hay nada pendiente. */
export function textoLimpiezaPendiente(r) {
  if (!r?.disponible || !(r.anotaciones > 0)) return '';
  const n = r.archivos ?? 0;
  const archivos = n ? `${n} ${n === 1 ? 'archivo' : 'archivos'} de fichas ya eliminadas ${n === 1 ? 'está pendiente' : 'están pendientes'} de borrar en Storage.`
    : 'Hay carpetas de fichas ya eliminadas pendientes de revisar en Storage.';
  return `${archivos} Se reintenta automáticamente${r.conError ? '; el último intento falló' : ''}.`;
}

/**
 * Elemento de la papelera → fila. «Estado original» es el que recupera al
 * restaurarse: la eliminación lógica no cambia el estado; si estuvo
 * publicada, su publicación quedó pausada y no se reactiva sola.
 */
export function filaPapelera(el) {
  const f = filaInventario(el);
  const estadoOriginal = el.estado === 'BORRADOR' ? 'Borrador'
    : el.tienePublicacion ? 'Aprobada · publicación pausada' : 'Aprobada';
  return { ...f, estadoOriginal, eliminadoEn: el.eliminadoEn ?? null, eliminadoPor: el.eliminadoPor ?? '', tienePublicacion: el.tienePublicacion === true };
}

/** Estado visible de una pieza en el inventario: Borrador, Aprobado o Publicada. */
export function estadoVisible({ estado, publicado }) {
  if (estado === 'BORRADOR') return { texto: 'Borrador', clase: 'chip-borrador' };
  if (publicado) return { texto: 'Publicada', clase: 'chip-publicada' };
  return { texto: 'Aprobada · sin publicar', clase: 'chip-privada' };
}

/** Elemento del listado de publicaciones → fila. */
export function filaPublicacion(el) {
  const pub = el.publicacion;
  return {
    id: el.id,
    tipoNombre: TIPOS[el.tipo]?.nombre ?? el.tipo,
    codigo: el.codigoInventario ?? '',
    titulo: pub?.nombre || el.nombre || el.denominacion || '(sin nombre)',
    precio: el.precio ?? null,
    disponible: el.disponible === true,
    foto: urlImagenSegura(el.fotoPrincipal?.url),
    activa: pub?.activo === true,
    pausada: pub ? pub.activo === false : false,
    publicable: el.publicable === true,
    motivos: Object.values(el.motivos ?? {}),
    fechaPublicacion: pub?.fechaPublicacion ?? null,
    fechaPausa: pub?.fechaPausa ?? null,
    visitas: pub?.visitas ?? null,
    // Fase 9: promoción vigente o próxima (o null) y si tiene publicación (para ofrecer «Promoción»).
    tienePublicacion: Boolean(pub),
    promocion: el.promocion ? {
      id: el.promocion.id, nombre: el.promocion.nombre ?? '', estado: el.promocion.estado,
      descuentoPorcentaje: el.promocion.descuentoPorcentaje, precioPromocional: el.promocion.precioPromocional ?? null,
      inicio: el.promocion.inicio, fin: el.promocion.fin,
    } : null,
  };
}

/* ------------------------------------------------------------------ */
/* Fase 9: cuentas, página de inicio y etiquetas                       */
/* ------------------------------------------------------------------ */
/** Preferencias: nombre visible (config/catalogos.js) ⇄ código del esquema. */
export const CODIGOS_PREFERENCIA = Object.freeze({
  'Monedas extranjeras': 'MONEDAS_EXTRANJERAS', 'Monedas de Ecuador': 'MONEDAS_ECUADOR', 'Monedas USA': 'MONEDAS_USA',
  Billetes: 'BILLETES', 'Billetes Ecuador': 'BILLETES_ECUADOR', 'Billetes USA': 'BILLETES_USA', Medallas: 'MEDALLAS',
});
const NOMBRE_PREFERENCIA = Object.fromEntries(Object.entries(CODIGOS_PREFERENCIA).map(([n, c]) => [c, n]));
export const preferenciasACodigos = (nombres = []) => [...new Set((nombres ?? []).map((n) => CODIGOS_PREFERENCIA[n]).filter(Boolean))];
export const preferenciasANombres = (codigos = []) => (codigos ?? []).map((c) => NOMBRE_PREFERENCIA[c]).filter(Boolean);

/** Usuario de la sesión (backend) → modelo de vista; `favoritos`: ids (solo clientes). */
export function usuarioVista(u, favoritos = []) {
  if (!u) return null;
  if (u.rol !== 'CLIENTE') return u;
  return { ...u, preferencias: preferenciasANombres(u.preferencias), favoritos: [...favoritos] };
}

const DESTINOS_DIAPOSITIVA = ['catalogo', 'monedas', 'billetes', 'medallas', 'sala', 'pieza'];
function recursoDiapositiva(r) {
  if (r?.tipo === 'pieza') return { tipo: 'pieza', piezaId: String(r.piezaId ?? '') };
  if (r?.tipo === 'imagen') { const src = urlImagenSegura(r.src); return src ? { tipo: 'imagen', src, alt: r.alt ?? '' } : { tipo: 'ninguno' }; }
  return { tipo: 'ninguno' };
}
const botonesDiapositiva = (b) => (Array.isArray(b) ? b : [])
  .filter((x) => DESTINOS_DIAPOSITIVA.includes(x?.destino?.tipo))
  .map((x) => ({ texto: String(x.texto ?? ''), destino: x.destino.tipo === 'pieza' ? { tipo: 'pieza', piezaId: String(x.destino.piezaId ?? '') } : { tipo: x.destino.tipo } }));

/** Diapositiva pública: la pieza llega como ficha pública del backend. */
export function diapositivaPublica(d) {
  const pieza = d?.pieza ? piezaPublica(d.pieza) : null;
  const recurso = recursoDiapositiva(d?.recurso);
  return {
    id: d.id, orden: d.orden, intro: d.intro ?? '', titulo: d.titulo ?? '', mensaje: d.mensaje ?? '',
    recurso: recurso.tipo === 'pieza' && !pieza ? { tipo: 'ninguno' } : recurso,
    animacion: d.animacion === 'estatica' ? 'estatica' : 'giro', botones: botonesDiapositiva(d.botones), pieza,
  };
}

/** Diapositiva del panel (mismo modelo que js/dominio/inicio.js) + datos de sus piezas. */
export function diapositivaAdmin(d) {
  return {
    id: d.id, orden: d.orden, activo: d.activo === true, intro: d.intro ?? '', titulo: d.titulo ?? '', mensaje: d.mensaje ?? '',
    recurso: recursoDiapositiva(d.recurso), animacion: d.animacion === 'estatica' ? 'estatica' : 'giro',
    botones: botonesDiapositiva(d.botones), inicio: d.inicio ?? null, fin: d.fin ?? null, estado: d.estado,
    creadaEn: d.creadaEn, actualizadaEn: d.actualizadaEn, actualizadaPor: d.actualizadaPor ?? '',
    piezas: Object.fromEntries(Object.entries(d.piezas ?? {}).map(([k, p]) => [k, { ...p, imagen: urlImagenSegura(p?.imagen) }])),
  };
}

/** Tarjeta de favoritos: pieza pública o { id, retirada, titulo }. */
export const favoritoVista = (x) => (x?.retirada ? { id: x.id, retirada: true, titulo: x.titulo ?? '' } : piezaPublica(x));

/** Etiqueta: ficha aprobada del backend → textos de la etiqueta (diseño existente, componentes A–I). */
export function etiquetaDesdeFicha(f) {
  const nombreTipoEmision = NOMBRES_TIPO_EMISION[f.tipoEmision] ?? '';
  const graduador = f.graduador && f.graduador.toLowerCase() !== 'sin graduar' ? f.graduador : '';
  const descripcion = String(f.descripcion ?? '').replace(/\s+/g, ' ').trim();
  const conMaterial = ['moneda', 'medalla', 'loteMoneda', 'loteMedalla'].includes(f.tipo);
  return {
    id: f.id, tipo: f.tipo, codigo: f.codigoInventario ?? '',
    pais: nombresPaises(f),
    denominacion: f.denominacion || f.nombre || '',
    anio: textoAnio(f),
    codigoCatalogo: f.codigoCatalogo ?? '',
    superior: [nombreTipoEmision && f.tipoEmision !== 'CIRCULANTE' ? nombreTipoEmision : '', graduador].filter(Boolean).join(' · '),
    calidad: [f.calidadCodigo, f.calidadDetalle].filter(Boolean).join(' ') || '',
    material: conMaterial ? f.material ?? '' : '',
    inferior: descripcion.length > 60 ? `${descripcion.slice(0, 60)}…` : descripcion,
    precio: f.precio ?? null,
  };
}
