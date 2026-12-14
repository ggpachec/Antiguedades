/**
 * Campos del formulario de ficha en el MODO REAL, por tipo de pieza, con los
 * nombres del contrato del backend (fase 6B). Lógica PURA.
 *
 * Diferencias con los campos del prototipo (js/config/campos.js), que siguen
 * usándose en el modo de demostración:
 *  - país: id real del catálogo (uno en piezas individuales, varios en lotes,
 *    más «países varios» en lotes) en lugar de texto libre;
 *  - año: anioInicio / anioFin / era en lugar de un texto;
 *  - material, calidad y graduador: ids reales de los catálogos;
 *  - ubicación + cantidad → tabla de existencias por ubicación;
 *  - sin «estado del set» (estadoLote) ni «precio automático»: no tienen
 *    columna en el esquema; no se guarda información ficticia.
 *  - factor de incremento y metal de referencia: reservados para el cálculo
 *    automático por precio del metal, que NO se implementa en esta fase.
 */
import { PERIODOS, NOMBRES_TIPO_EMISION, NOMBRES_TIPO_EMISOR, NOMBRES_TIPO_MEDALLA, NOMBRES_TEMATICA } from '../config/catalogos.js';

const OBLIGATORIO = 'Obligatorio para aprobar.';
const opciones = (mapa) => Object.entries(mapa);
const PERIODO = { k: 'periodo', etq: 'Periodo', t: 'select', opciones: [['', 'Calcular desde el año'], ...PERIODOS.map((p) => [p.id, p.nombre])], ayuda: 'Si lo dejas vacío, se calcula desde el año al guardar.' };
const PERIODO_LOTE = { k: 'periodo', etq: 'Periodo', t: 'select', opciones: [['', '—'], ...PERIODOS.map((p) => [p.id, p.nombre])] };
const C = {
  nombre: { k: 'nombre', etq: 'Nombre', t: 'texto', max: 200 },
  denominacion: { k: 'denominacion', etq: 'Denominación', t: 'texto', max: 100, req: true },
  anioInicio: { k: 'anioInicio', etq: 'Año (inicial)', t: 'entero', min: 1, max: 9999 },
  anioFin: { k: 'anioFin', etq: 'Año final (si es un intervalo)', t: 'entero', min: 1, max: 9999 },
  era: { k: 'era', etq: 'Era', t: 'select', opciones: [['DC', 'd. C.'], ['AC', 'a. C.']] },
  codigoCatalogo: { k: 'codigoCatalogo', etq: 'Código de catálogo (KM / Pick)', t: 'texto', max: 12 },
  tipoEmision: { k: 'tipoEmision', etq: 'Tipo de emisión', t: 'select', opciones: [['', '—'], ...opciones(NOMBRES_TIPO_EMISION)] },
  tipoMedalla: { k: 'tipoMedalla', etq: 'Tipo de medalla', t: 'select', opciones: [['', '—'], ...opciones(NOMBRES_TIPO_MEDALLA)], ayuda: 'Opciones pendientes de confirmación del cliente.' },
  tematicas: { k: 'tematicas', etq: 'Temáticas', t: 'casillas', opciones: opciones(NOMBRES_TEMATICA), ancho: 'ancho' },
  idMaterial: { k: 'idMaterial', etq: 'Material', t: 'catalogo', catalogo: 'materiales' },
  pesoGramos: { k: 'pesoGramos', etq: 'Peso (g)', t: 'decimal', ayuda: 'Hasta 4 decimales, con punto o coma.' },
  fineza: { k: 'fineza', etq: 'Fineza', t: 'decimal', ayuda: 'Entre 0.001 y 1.000.' },
  contenidoOnzaTroy: { k: 'contenidoOnzaTroy', etq: 'Contenido de plata u oro (oz troy)', t: 'decimal', ayuda: 'Se propone con peso × fineza ÷ 31.1035; puedes corregirlo.' },
  idCalidad: { k: 'idCalidad', etq: 'Calidad', t: 'catalogo', catalogo: 'calidades', req: true },
  calidadDetalle: { k: 'calidadDetalle', etq: 'Detalle de calidad', t: 'texto', max: 150, ayuda: 'Ej.: «AU 55», «UNC DET».' },
  idGraduador: { k: 'idGraduador', etq: 'Graduador', t: 'catalogo', catalogo: 'graduadores' },
  precio: { k: 'precio', etq: 'Precio (USD)', t: 'decimal', req: true, ayuda: 'Con punto o coma decimal: 18.50.' },
  fechaIngreso: { k: 'fechaIngreso', etq: 'Fecha de ingreso', t: 'fecha', req: true, ayuda: 'Define la etiqueta «Nuevo» (4 meses).' },
  descripcion: { k: 'descripcion', etq: 'Descripción', t: 'area', ancho: 'ancho' },
  notasPublicas: { k: 'notasPublicas', etq: 'Notas públicas', t: 'area', ancho: 'ancho' },
};
const conEtq = (def, extra) => ({ ...def, ...extra });

/** Definiciones de campos por tipo, en orden de captura. `paises` y `existencias` son componentes aparte. */
export const CAMPOS_REALES = Object.freeze({
  moneda: [C.denominacion, C.anioInicio, C.anioFin, C.era, PERIODO, C.codigoCatalogo, C.tipoEmision, C.idMaterial, C.pesoGramos, C.fineza,
    C.contenidoOnzaTroy, C.idCalidad, C.calidadDetalle, C.idGraduador, C.precio, C.fechaIngreso, conEtq(C.nombre, { etq: 'Nombre (opcional)' }), C.descripcion, C.notasPublicas],
  billete: [C.denominacion, conEtq(C.nombre, { etq: 'Nombre (opcional)', max: 30 }), C.anioInicio, PERIODO, C.codigoCatalogo,
    { k: 'tipoEmisor', etq: 'Emisor', t: 'select', opciones: [['', '—'], ...opciones(NOMBRES_TIPO_EMISOR).filter(([k]) => k !== 'VARIOS')] },
    C.idMaterial, C.idCalidad, C.calidadDetalle, C.idGraduador, C.precio, C.fechaIngreso, conEtq(C.tematicas, { opciones: opciones(NOMBRES_TEMATICA).filter(([k]) => k !== 'VARIOS') }), C.descripcion, C.notasPublicas],
  medalla: [conEtq(C.nombre, { req: true }), C.anioInicio, PERIODO, C.tipoMedalla, C.idMaterial, C.pesoGramos, C.fineza, C.contenidoOnzaTroy,
    C.idCalidad, C.calidadDetalle, C.idGraduador, C.precio, C.fechaIngreso, C.descripcion, C.notasPublicas],
  loteMoneda: [conEtq(C.nombre, { req: true }), conEtq(PERIODO_LOTE, { ayuda: 'Obligatorio para aprobar un set de monedas.' }), C.contenidoOnzaTroy, C.idCalidad, C.calidadDetalle, C.precio, C.fechaIngreso,
    conEtq(C.descripcion, { max: 1800 }), C.notasPublicas],
  loteBillete: [conEtq(C.nombre, { req: true }), conEtq(PERIODO_LOTE, { ayuda: 'Opcional en sets de billetes.' }), { k: 'tipoEmisor', etq: 'Emisor', t: 'select', opciones: [['', '—'], ...opciones(NOMBRES_TIPO_EMISOR)] },
    C.idCalidad, C.calidadDetalle, C.precio, C.fechaIngreso, C.tematicas, conEtq(C.descripcion, { max: 1800 }), C.notasPublicas],
  loteMedalla: [conEtq(C.nombre, { req: true }), conEtq(PERIODO_LOTE, { ayuda: 'Opcional en sets de medallas.' }), C.tipoMedalla, C.contenidoOnzaTroy, C.idCalidad, C.calidadDetalle,
    C.precio, C.fechaIngreso, conEtq(C.descripcion, { max: 1800 }), C.notasPublicas],
});

/** Campos del prototipo sin columna en el esquema: no se envían ni se inventan (README). */
export const CAMPOS_SIN_ESQUEMA = Object.freeze(['estadoLote', 'automatico', 'ubicacion (texto único)', 'cantidad (número único)', 'pais (texto libre)', 'anio (texto libre)']);

/**
 * Opciones de un catálogo auxiliar para un select: SOLO registros activos,
 * más el valor ya asignado aunque esté inactivo (marcado), para no perderlo.
 * `filtro` restringe por tipo (p. ej. materiales de billetes).
 */
export function opcionesCatalogo(registros, valorActual, { filtro = () => true, etiqueta = (r) => r.nombre } = {}) {
  const actual = valorActual === '' || valorActual === null || valorActual === undefined ? null : Number(valorActual);
  return (registros ?? [])
    .filter((r) => (r.activo && filtro(r)) || r.id === actual)
    .map((r) => ({ id: r.id, texto: `${etiqueta(r)}${r.activo ? '' : ' (inactivo)'}`, inactivo: !r.activo }));
}

/** Materiales según el tipo: billetes usan grupo de billetes; monedas y medallas, el de metales. */
export const filtroMaterial = (tipo) => (r) => (tipo === 'billete' ? r.grupoBilletes != null : r.grupoMonedasMedallas != null);
export const etiquetaCalidad = (r) => (r.codigo && r.nombre && r.codigo !== r.nombre ? `${r.codigo} · ${r.nombre}` : r.nombre ?? r.codigo);

/** Contenido en onzas troy propuesto (texto con 4 decimales) o '' si faltan datos. */
export function onzasPropuestas(peso, fineza) {
  const p = Number(String(peso ?? '').replace(',', '.')), f = Number(String(fineza ?? '').replace(',', '.'));
  if (!(p > 0) || !(f > 0) || f > 1) return '';
  return (Math.round((p * f / 31.1035) * 10000) / 10000).toFixed(4);
}
