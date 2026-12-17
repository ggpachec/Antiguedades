/**
 * Catalogación asistida en el formulario REAL (fase 7C). Lógica PURA: sin DOM,
 * sin red y sin almacenamiento. Pruebas: pruebas/catalogacion-ia.test.mjs.
 *
 * Estado de la IA en el formulario (`ia`):
 *  - detalle   respuesta del backend (solicitud, resultado, articulo,
 *              sugerencias, sugerenciasPorCampo) del análisis vigente;
 *  - locales   { idSugerencia: { decision, valor? } } decisiones que el
 *              encargado preparó y AÚN NO se enviaron (nunca se presentan
 *              como guardadas antes de la respuesta del servidor);
 *  - rellenos  { campo: { idSugerencia, anterior, sugerido } } valores
 *              SUGERIDO que se muestran en campos vacíos sin confirmar: el
 *              guardado normal nunca los envía;
 *  - sobrescribir { idSugerencia: true } reemplazos que el encargado autorizó;
 *  - firma     fotos del análisis (para avisar si cambian después).
 *
 * Tres conceptos distintos, como en el backend: `estadoIA` (lo que dijo la
 * IA), `decision` (lo que decidió el encargado) y `estadoRevision` (si esa
 * decisión sigue vigente en la ficha).
 */
import { esc, precio as formatoPrecio, fecha } from '../ui/componentes.js';
import { valorCampoContrato, fichaAValores } from '../servicios/adaptadores.js';
import { NOMBRES_TEMATICA, TIPOS } from '../config/catalogos.js';

const NOMBRE_TIPO = Object.fromEntries(Object.values(TIPOS).map((t) => [t.id, t.nombre]));
import { CAMPOS_REALES, etiquetaCalidad } from './campos-reales.js';
import { fusionarSugerencias } from './sugerencias.js';

/** Atributos que exigen atención: la acción colectiva nunca los confirma. */
export const CAMPOS_SENSIBLES = Object.freeze(['idCalidad', 'precio', 'idMaterial', 'codigoCatalogo', 'pesoGramos', 'fineza', 'contenidoOnzaTroy', 'idGraduador']);
/** Nunca se completan solos en el formulario: requieren una decisión explícita. */
export const DECISION_EXPLICITA = Object.freeze(['idCalidad', 'precio']);
const CATALOGO_DE = Object.freeze({ idMaterial: 'materiales', idCalidad: 'calidades', idGraduador: 'graduadores' });
const CALIDADES_ATENCION = /^(UNC|BU|MS|PROOF|PF|PR)\b/i;

export const ORIGENES = Object.freeze({
  VISIBLE: 'Se ve en las fotos',
  INFERIDO: 'Deducido de lo que se ve',
  CONOCIMIENTO_MODELO: 'Conocimiento general de la IA (no visible en las fotos)',
  NO_IDENTIFICADO: 'No identificado',
});
const CERTEZAS = Object.freeze({ ALTA: 'alta', MEDIA: 'media', BAJA: 'baja' });
export const BASES_PRECIO = Object.freeze({
  MERCADO_COLECCIONISTA: 'Mercado coleccionista',
  VALOR_METAL: 'Valor del metal',
  VALOR_FACIAL: 'Valor facial',
});
const RESULTADOS = Object.freeze({
  IDENTIFICADA: 'Pieza identificada',
  PARCIAL: 'Identificación parcial',
  NO_IDENTIFICADA: 'No se pudo identificar la pieza',
});

export const vacio = (v) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0);
const NUMERICO = /^-?\d+(\.\d+)?$/;

/** Igual que mismoValor() del backend: números por valor, listas sin orden, vacíos iguales. */
export function mismoValor(a, b) {
  if (vacio(a) || vacio(b)) return vacio(a) && vacio(b);
  if (Array.isArray(a) || Array.isArray(b)) {
    const l = (x) => (Array.isArray(x) ? x : [x]).map(String).sort();
    const [x, y] = [l(a), l(b)];
    return x.length === y.length && x.every((v, i) => (NUMERICO.test(v) && NUMERICO.test(y[i]) ? Number(v) === Number(y[i]) : v === y[i]));
  }
  const num = (v) => typeof v === 'number' || (typeof v === 'string' && NUMERICO.test(v.trim()));
  if (num(a) && num(b)) return Number(a) === Number(b);
  return String(a).trim() === String(b).trim();
}

export const estadoInicialIA = () => ({ detalle: null, locales: {}, rellenos: {}, sobrescribir: {}, modificados: {}, firma: null, reutilizada: false, historial: false });

/** Campos que el formulario muestra para el tipo (más el país, que es un componente aparte). */
export function camposDelFormulario(tipo) {
  return new Set([...(CAMPOS_REALES[tipo] ?? []).map((d) => d.k), 'paises']);
}

/**
 * Sugerencias que corresponden a campos de este formulario: una por campo.
 * Se omiten el tipo (lo decide el encargado con «Tipo de pieza»), lo NO_APLICA,
 * los campos que el tipo no tiene y lo que dejó de corresponder tras corregir
 * el tipo (aplicaAlTipo: false; se conserva en el historial). Así no se
 * muestran los 21 registros.
 */
export function sugerenciasDelFormulario(detalle, tipo) {
  const campos = camposDelFormulario(tipo);
  const mapa = new Map();
  for (const s of detalle?.sugerencias ?? []) {
    if (!s?.campo || s.campo === 'tipo' || !campos.has(s.campo) || s.estadoIA === 'NO_APLICA' || s.aplicaAlTipo === false || mapa.has(s.campo)) continue;
    mapa.set(s.campo, s);
  }
  return mapa;
}
const sugerenciaPorId = (ia, id) => (ia.detalle?.sugerencias ?? []).find((s) => s.id === id) ?? null;
const sugerenciaDeCampo = (ia, campo) => (ia.detalle?.sugerencias ?? []).find((s) => s.campo === campo && s.campo !== 'tipo') ?? null;

/** Valor del backend → valor del formulario (texto, o lista en países y temáticas). */
export function valorFormulario(campo, valor) {
  if (campo === 'paises') return vacio(valor) ? [] : (Array.isArray(valor) ? valor : [valor]).map(Number);
  if (campo === 'tematicas') return vacio(valor) ? [] : (Array.isArray(valor) ? valor : [valor]).map(String);
  return valor === null || valor === undefined ? '' : String(valor);
}

/** Valor del formulario → valor de una decisión CORREGIDA (mismo contrato que PUT). */
export function valorDecision(campo, valor) {
  if (campo === 'paises') return (Array.isArray(valor) ? valor : [valor]).map(Number).filter((x) => Number.isSafeInteger(x) && x > 0);
  return valorCampoContrato(campo, valor);
}

/** ¿El valor existe y está activo en el catálogo? (materiales, calidades, graduadores, países). */
export function enCatalogo(campo, valor, catalogos = {}) {
  const lista = campo === 'paises' ? 'paises' : CATALOGO_DE[campo];
  if (!lista) return true;
  const ids = Array.isArray(valor) ? valor : [valor];
  return ids.length > 0 && ids.every((id) => (catalogos[lista] ?? []).some((r) => r.id === Number(id) && r.activo));
}

/** Texto legible de un valor: nombres reales de los catálogos, nunca su id numérico. */
export function textoValor(campo, valor, { catalogos = {}, tipo } = {}) {
  if (vacio(valor)) return '—';
  const lista = CATALOGO_DE[campo];
  if (lista) {
    const r = (catalogos[lista] ?? []).find((x) => x.id === Number(valor));
    if (!r) return 'valor que no está en el catálogo';
    return campo === 'idCalidad' ? etiquetaCalidad(r) : r.nombre;
  }
  if (campo === 'paises') {
    return (Array.isArray(valor) ? valor : [valor]).map((id) => (catalogos.paises ?? []).find((p) => p.id === Number(id))?.nombre ?? 'país que no está en el catálogo').join(', ');
  }
  if (campo === 'tematicas') return (Array.isArray(valor) ? valor : [valor]).map((t) => NOMBRES_TEMATICA[t] ?? String(t)).join(', ');
  if (campo === 'precio') return `${formatoPrecio(valor)} USD`;
  if (campo === 'era') return valor === 'AC' ? 'a. C.' : 'd. C.';
  const def = (CAMPOS_REALES[tipo] ?? []).find((d) => d.k === campo);
  const opcion = def?.opciones?.find(([k]) => String(k) === String(valor));
  if (opcion) return opcion[1];
  return String(valor);
}

/** Propuesta original de la IA como texto de referencia (solo texto; objetos y listas se resumen). */
export function textoOriginal(v) {
  if (vacio(v)) return '';
  if (Array.isArray(v)) return v.filter((x) => typeof x === 'string' || typeof x === 'number').join(', ').slice(0, 120);
  if (typeof v === 'object') return '';
  return String(v).slice(0, 120);
}

/** Etiqueta del campo en el formulario. */
export function etiquetaCampo(campo, tipo) {
  if (campo === 'paises') return 'País';
  return (CAMPOS_REALES[tipo] ?? []).find((d) => d.k === campo)?.etq ?? campo;
}

/**
 * Estado visible de un campo con sugerencia. Devuelve null si no hay nada que
 * indicar (sin sugerencia, NO_APLICA, NO_IDENTIFICADO sin propuesta).
 *  clave: sugerido | verificar | modificado | revisado | corregido | descartado
 *         | desactualizado | sinCatalogo
 *  porGuardar: decisión preparada en el navegador, aún no guardada.
 */
export function estadoCampo(sug, { local = null, valor, modificado = false } = {}) {
  if (!sug) return null;
  const propone = !vacio(sug.valorSugerido) && sug.decision !== 'SIN_SUGERENCIA';
  if (!propone) {
    const original = textoOriginal(sug.valorOriginal);
    if (sug.estadoIA === 'DESCARTADO' && original) return { clave: 'sinCatalogo', texto: 'Sin equivalente en el catálogo', original };
    return null;
  }
  const base = sug.estadoIA === 'REVISAR' ? 'verificar' : 'sugerido';
  if (local?.decision === 'DESCARTADA') return { clave: 'descartado', texto: 'Descartado', porGuardar: true, deshacer: true };
  if (local?.decision === 'ACEPTADA' || local?.decision === 'CORREGIDA') {
    const objetivo = local.decision === 'ACEPTADA' ? sug.valorSugerido : local.valor;
    if (mismoValor(valor, objetivo)) {
      return { clave: local.decision === 'ACEPTADA' ? 'revisado' : 'corregido', texto: local.decision === 'ACEPTADA' ? 'Revisado' : 'Corregido', confirmado: true, porGuardar: true };
    }
  }
  if (!local && (sug.decision === 'ACEPTADA' || sug.decision === 'CORREGIDA')) {
    if (mismoValor(valor, sug.valorFinal)) return { clave: sug.decision === 'ACEPTADA' ? 'revisado' : 'corregido', texto: sug.decision === 'ACEPTADA' ? 'Revisado' : 'Corregido', confirmado: true };
    return { clave: 'desactualizado', texto: 'Cambió después de revisarlo', puedeConfirmar: !vacio(valor), usar: !mismoValor(valor, sug.valorSugerido), revisadoAntes: sug.valorFinal };
  }
  if (!local && sug.decision === 'DESCARTADA') {
    return { clave: 'descartado', texto: 'Descartado', usar: !mismoValor(valor, sug.valorSugerido), puedeConfirmar: mismoValor(valor, sug.valorSugerido) };
  }
  // Pendiente (o una confirmación local que ya no coincide con el campo).
  if (mismoValor(valor, sug.valorSugerido)) return { clave: base, texto: base === 'verificar' ? 'Verificar' : 'Sugerido', puedeConfirmar: true, descartar: true };
  if (vacio(valor)) return { clave: base, texto: base === 'verificar' ? 'Verificar' : 'Sugerido', usar: true, descartar: true };
  // El campo tiene otro valor: «Modificado» si el encargado cambió lo sugerido; si ya lo tenía, se muestra la propuesta.
  if (modificado) return { clave: 'modificado', texto: 'Modificado', puedeConfirmar: true, usar: true, descartar: true };
  return { clave: base, texto: base === 'verificar' ? 'Verificar' : 'IA propone', puedeConfirmar: true, usar: true, descartar: true };
}

/* ------------------------------ Valores ------------------------------ */

/**
 * Completa VISUALMENTE los campos vacíos con las sugerencias SUGERIDO
 * pendientes, reutilizando fusionarSugerencias() (catálogos activos, campos
 * que aplican, nunca precio ni calidad). Lo ya escrito no se toca.
 */
export function rellenarVacios(valores, detalle, { tipo, catalogos }) {
  const sugs = sugerenciasDelFormulario(detalle, tipo);
  const candidatas = {};
  for (const [campo, valor] of Object.entries(detalle?.sugerenciasPorCampo ?? {})) {
    if (!sugs.has(campo) || DECISION_EXPLICITA.includes(campo) || !vacio(valores[campo])) continue;
    candidatas[campo] = valor;
  }
  const r = fusionarSugerencias(valores, candidatas, catalogos);
  const rellenos = {};
  for (const [campo, s] of Object.entries(r.sugeridos)) rellenos[campo] = { idSugerencia: sugs.get(campo).id, anterior: s.anterior, sugerido: s.sugerido };
  return { valores: r.valores, rellenos, ignorados: r.ignorados };
}

/** Quita del formulario los rellenos que siguen sin confirmar (vuelve al valor anterior). */
export function valoresSinRellenos(valores, ia) {
  const v = { ...valores };
  for (const [campo, r] of Object.entries(ia.rellenos)) if (mismoValor(v[campo], r.sugerido)) v[campo] = r.anterior;
  return v;
}

/**
 * Valores para el PUT normal: sin rellenos sin confirmar y sin los campos
 * con una decisión ACEPTADA/CORREGIDA preparada (esos los escribe el
 * endpoint de decisiones, que registra la revisión en la misma transacción).
 */
export function valoresParaPut(valores, ia, ficha) {
  const v = valoresSinRellenos(valores, ia);
  const guardados = ficha ? fichaAValores(ficha) : {};
  for (const [id, local] of Object.entries(ia.locales)) {
    if (local.decision !== 'ACEPTADA' && local.decision !== 'CORREGIDA') continue;
    const s = sugerenciaPorId(ia, id);
    if (s?.campo && ficha) v[s.campo] = guardados[s.campo] ?? (s.campo === 'paises' || s.campo === 'tematicas' ? [] : '');
  }
  return v;
}

/**
 * Tras recargar la ficha del servidor: vuelve a mostrar lo que el encargado
 * preparó (decisiones locales y rellenos aún vacíos en la ficha). Así un
 * guardado o un conflicto no hace desaparecer en silencio su trabajo.
 */
export function reaplicar(valores, ia) {
  const v = { ...valores };
  const rellenos = {};
  for (const [campo, r] of Object.entries(ia.rellenos)) {
    // Si la ficha guardó otro valor (distinto del anterior), ese manda y el relleno deja de aplicarse.
    if (!vacio(v[campo]) && !mismoValor(v[campo], r.anterior)) continue;
    rellenos[campo] = { ...r, anterior: v[campo] };
    v[campo] = r.sugerido;
  }
  for (const [id, local] of Object.entries(ia.locales)) {
    const s = sugerenciaPorId(ia, id);
    if (!s?.campo) continue;
    if (local.decision === 'ACEPTADA') v[s.campo] = valorFormulario(s.campo, s.valorSugerido);
    if (local.decision === 'CORREGIDA') v[s.campo] = local.valor;
  }
  return { valores: v, ia: { ...ia, rellenos } };
}

/**
 * Tras corregir el tipo de la ficha: las sugerencias preparadas en el
 * navegador para campos que el tipo nuevo no tiene dejan de aplicarse (sus
 * registros en el servidor no cambian). No consulta a la IA.
 */
export function alCambiarTipo(ia, tipo) {
  const campos = camposDelFormulario(tipo);
  const rellenos = Object.fromEntries(Object.entries(ia.rellenos).filter(([campo]) => campos.has(campo)));
  const locales = Object.fromEntries(Object.entries(ia.locales).filter(([id]) => campos.has(sugerenciaPorId(ia, id)?.campo)));
  return { ...ia, rellenos, locales };
}

/** Sugerencias de un análisis que ya no corresponden al tipo actual de la ficha (historial). */
export const sugerenciasSinEfecto = (detalle) => (detalle?.sugerencias ?? []).filter((s) => s.aplicaAlTipo === false && s.decision !== 'SIN_SUGERENCIA');

/* ------------------------------ Decisiones locales ------------------------------ */

/** El círculo: prepara ACEPTADA si coincide con la sugerencia, CORREGIDA si el encargado lo cambió. */
export function confirmar(ia, idSugerencia, valor) {
  const s = sugerenciaPorId(ia, idSugerencia);
  if (!s || vacio(s.valorSugerido)) return { ia, error: 'Esta sugerencia no se puede confirmar.' };
  if (vacio(valor)) return { ia, error: 'Completa el campo o descarta la sugerencia.' };
  const local = mismoValor(valor, s.valorSugerido) ? { decision: 'ACEPTADA' } : { decision: 'CORREGIDA', valor };
  const { [s.campo]: _, ...rellenos } = ia.rellenos;
  return { ia: { ...ia, locales: { ...ia.locales, [idSugerencia]: local }, rellenos } };
}

/** Retira una decisión preparada (antes de guardar). */
export function retirar(ia, idSugerencia) {
  const { [idSugerencia]: _, ...locales } = ia.locales;
  const { [idSugerencia]: __, ...sobrescribir } = ia.sobrescribir;
  return { ...ia, locales, sobrescribir };
}

/** Descarta una sugerencia: si estaba rellenada y sin cambios, el campo vuelve a su valor anterior. */
export function descartar(ia, idSugerencia, valores) {
  const s = sugerenciaPorId(ia, idSugerencia);
  if (!s) return { ia, valores };
  const v = { ...valores };
  const r = ia.rellenos[s.campo];
  if (r && mismoValor(v[s.campo], r.sugerido)) v[s.campo] = r.anterior;
  const { [s.campo]: _, ...rellenos } = ia.rellenos;
  return { ia: { ...ia, rellenos, locales: { ...ia.locales, [idSugerencia]: { decision: 'DESCARTADA' } } }, valores: v };
}

/**
 * «Usar»: lleva la sugerencia al campo SIN confirmarla (queda como relleno:
 * el guardado normal no la envía hasta que el círculo la confirme).
 * `autorizado` = el encargado aceptó reemplazar el valor que tenía el campo.
 */
export function usar(ia, idSugerencia, valores, { autorizado = false } = {}) {
  const s = sugerenciaPorId(ia, idSugerencia);
  if (!s || vacio(s.valorSugerido)) return { ia, valores };
  const sugerido = valorFormulario(s.campo, s.valorSugerido);
  const previo = ia.rellenos[s.campo];
  const anterior = previo && mismoValor(valores[s.campo], previo.sugerido) ? previo.anterior : valores[s.campo];
  const v = { ...valores, [s.campo]: sugerido };
  const { [idSugerencia]: _, ...locales } = ia.locales;
  const { [s.campo]: __, ...modificados } = ia.modificados ?? {};
  const sobrescribir = autorizado ? { ...ia.sobrescribir, [idSugerencia]: true } : ia.sobrescribir;
  return { ia: { ...ia, locales, sobrescribir, modificados, rellenos: { ...ia.rellenos, [s.campo]: { idSugerencia, anterior, sugerido } } }, valores: v };
}

/**
 * El encargado cambió un campo: si ya no coincide con lo confirmado, la
 * confirmación se retira (no aparece como revisado); si cambió un relleno,
 * pasa a ser un valor manual.
 */
export function alCambiarCampo(ia, campo, valor) {
  let r = ia;
  const marcar = () => { r = { ...r, modificados: { ...(r.modificados ?? {}), [campo]: true } }; };
  const relleno = r.rellenos[campo];
  if (relleno && !mismoValor(valor, relleno.sugerido)) { const { [campo]: _, ...resto } = r.rellenos; r = { ...r, rellenos: resto }; marcar(); }
  const s = sugerenciaDeCampo(r, campo);
  const local = s ? r.locales[s.id] : null;
  if (local && local.decision !== 'DESCARTADA') {
    const objetivo = local.decision === 'ACEPTADA' ? s.valorSugerido : local.valor;
    if (!mismoValor(valor, objetivo)) { r = retirar(r, s.id); marcar(); }
  }
  return r;
}

/** Antes de guardar: retira las confirmaciones que ya no coinciden con lo que muestra el formulario. */
export function depurarLocales(ia, valores) {
  let r = ia;
  for (const [id, local] of Object.entries(ia.locales)) {
    if (local.decision === 'DESCARTADA') continue;
    const s = sugerenciaPorId(ia, id);
    const objetivo = local.decision === 'ACEPTADA' ? s?.valorSugerido : local.valor;
    if (!s || !mismoValor(valores[s.campo], objetivo)) r = retirar(r, id);
  }
  return r;
}

/** Acción colectiva: confirma solo SUGERIDO básicos cuyo campo muestra la sugerencia. Nunca calidad, precio ni sensibles. */
export function confirmarBasicas(ia, valores, tipo) {
  let r = ia;
  let n = 0;
  for (const [campo, s] of sugerenciasDelFormulario(ia.detalle, tipo)) {
    if (s.estadoIA !== 'SUGERIDO' || s.decision !== 'PENDIENTE' || CAMPOS_SENSIBLES.includes(campo) || r.locales[s.id]) continue;
    if (vacio(s.valorSugerido) || !mismoValor(valores[campo], s.valorSugerido)) continue;
    r = confirmar(r, s.id, valores[campo]).ia;
    n += 1;
  }
  return { ia: r, confirmadas: n };
}

/** Sugerencias básicas que la acción colectiva confirmaría. */
export function basicasPorConfirmar(ia, valores, tipo) { return confirmarBasicas(ia, valores, tipo).confirmadas; }

/** Rellenos visibles que el encargado no confirmó (aviso antes de aprobar). */
export function rellenosPendientes(ia, valores) {
  return Object.entries(ia.rellenos).filter(([campo, r]) => mismoValor(valores[campo], r.sugerido)).map(([campo, r]) => ({ campo, ...r }));
}

/**
 * Decisiones preparadas → cuerpo del endpoint. Todas se envían (repetir una
 * decisión es inofensivo y evita perder un valor que la ficha ya no tiene).
 */
export function decisionesParaEnviar(ia) {
  const lista = [];
  for (const [id, local] of Object.entries(ia.locales)) {
    const s = sugerenciaPorId(ia, id);
    if (!s || s.decision === 'SIN_SUGERENCIA') continue;
    const d = { idSugerencia: id, decision: local.decision };
    if (local.decision === 'CORREGIDA') d.valor = valorDecision(s.campo, local.valor);
    if ((local.decision === 'ACEPTADA' || local.decision === 'CORREGIDA') && ia.sobrescribir[id]) d.sobrescribir = true;
    lista.push(d);
  }
  return lista;
}

/** ¿Es el 409 «hay campos que ya tienen un valor»? (y no un conflicto de versión). */
export function esConflictoSobrescribir(err) {
  if (err?.estado !== 409 || !err.detalle || typeof err.detalle !== 'object') return false;
  const claves = Object.keys(err.detalle);
  return claves.length > 0 && !claves.includes('version') && !claves.includes('codigo');
}

/** Marca como autorizados los reemplazos de esos campos. */
export function autorizarCampos(ia, campos) {
  const sobrescribir = { ...ia.sobrescribir };
  for (const [id, local] of Object.entries(ia.locales)) {
    const s = sugerenciaPorId(ia, id);
    if (s && campos.includes(s.campo) && local.decision !== 'DESCARTADA') sobrescribir[id] = true;
  }
  return { ...ia, sobrescribir };
}

/** Respuesta del endpoint de decisiones: el detalle del servidor manda; las decisiones enviadas dejan de ser locales. */
export function aplicarRespuestaDecisiones(ia, respuesta, enviadas) {
  const { ficha: _, ...detalle } = respuesta ?? {};
  const ids = new Set((enviadas ?? []).map((d) => d.idSugerencia));
  const locales = Object.fromEntries(Object.entries(ia.locales).filter(([id]) => !ids.has(id)));
  const sobrescribir = Object.fromEntries(Object.entries(ia.sobrescribir).filter(([id]) => !ids.has(id)));
  return { ...ia, detalle: { ...ia.detalle, ...detalle }, locales, sobrescribir };
}

/** Nuevo análisis: los rellenos del anterior que siguen sin confirmar se retiran antes de aplicar el nuevo. */
export function aplicarAnalisis(ia, valores, detalle, { tipo, catalogos, firma = null, reutilizada = false, historial = false, rellenar = true }) {
  const limpios = valoresSinRellenos(valores, ia);
  const base = { ...estadoInicialIA(), detalle, firma, reutilizada, historial };
  if (!rellenar || detalle?.resultado?.resultado === 'NO_IDENTIFICADA') return { ia: base, valores: limpios };
  const r = rellenarVacios(limpios, detalle, { tipo, catalogos });
  return { ia: { ...base, rellenos: r.rellenos }, valores: r.valores };
}

/** Recuento para el panel. */
export function resumen(ia, valores, tipo) {
  const r = { porRevisar: 0, porGuardar: Object.keys(ia.locales).length, revisadas: 0, desactualizadas: 0, sinCatalogo: 0 };
  for (const [campo, s] of sugerenciasDelFormulario(ia.detalle, tipo)) {
    const e = estadoCampo(s, { local: ia.locales[s.id], valor: valores[campo], modificado: Boolean(ia.modificados?.[campo]) });
    if (!e) continue;
    if (e.clave === 'sinCatalogo') r.sinCatalogo += 1;
    else if (e.clave === 'desactualizado') r.desactualizadas += 1;
    else if (e.confirmado && !e.porGuardar) r.revisadas += 1;
    else if (!e.porGuardar && ['sugerido', 'verificar', 'modificado'].includes(e.clave)) r.porRevisar += 1;
  }
  return r;
}

/** Firma de las fotos (nombre, tamaño y fecha del archivo): detecta cambios sin leer su contenido. */
export function firmaFotos(archivos) {
  const lista = (archivos ?? []).filter(Boolean);
  return lista.length ? lista.map((f) => `${f.name}|${f.size}|${f.lastModified ?? ''}`).join('·') : null;
}

/** El análisis vigente al reabrir: el más reciente COMPLETADO. */
export function solicitudVigente(elementos) {
  return (elementos ?? []).find((s) => s?.estado === 'COMPLETADA') ?? null;
}

/* ------------------------------ Mensajes ------------------------------ */
const MENSAJES_CODIGO = Object.freeze({
  IA_NO_CONFIGURADO: 'La catalogación con IA no está disponible en este momento.',
  IA_CUOTA: 'Se agotó por ahora la cuota del servicio de IA.',
  IA_TIEMPO_AGOTADO: 'La IA tardó demasiado en responder.',
  IA_SERVICIO_NO_DISPONIBLE: 'El servicio de IA no está disponible temporalmente.',
  IA_RESPUESTA_INCOMPLETA: 'La IA devolvió una respuesta incompleta.',
  IA_RESPUESTA_INVALIDA: 'La IA devolvió una respuesta que no se pudo interpretar.',
  IA_BLOQUEADA: 'La IA no pudo analizar estas fotos.',
});
export const MANUAL = 'Puedes seguir registrando la pieza manualmente.';

/**
 * Error del análisis → { texto, reintentar, fotos } en español, sin
 * detalles técnicos. `fotos` = errores por posición (foto1..foto3).
 */
export function mensajeErrorIA(err) {
  if (err?.tipo === 'cancelada') return { texto: 'Análisis cancelado. Si la IA ya respondía, el resultado se reutilizará al volver a analizar las mismas fotos.', reintentar: true };
  if (err?.esSesion || err?.tipo === 'sesion') return { texto: `${err.message} Lo que escribiste se conserva.`, reintentar: false };
  const codigo = err?.detalle?.codigo;
  if (codigo && MENSAJES_CODIGO[codigo]) return { texto: `${MENSAJES_CODIGO[codigo]} ${MANUAL}`, reintentar: codigo !== 'IA_NO_CONFIGURADO' && codigo !== 'IA_BLOQUEADA' };
  if (codigo === 'IA_SIN_GUARDAR' || codigo === 'IA_FICHA_CAMBIO') return { texto: err.message, reintentar: codigo === 'IA_SIN_GUARDAR' };
  if (err?.estado === 429) {
    const min = err.reintentarEn ? Math.max(1, Math.ceil(err.reintentarEn / 60)) : null;
    return { texto: `${err.message}${min ? ` Podrás intentarlo de nuevo en ${min} ${min === 1 ? 'minuto' : 'minutos'}.` : ''} ${MANUAL}`, reintentar: false };
  }
  if (err?.estado === 422 || err?.estado === 413 || err?.estado === 415) {
    const fotos = Object.fromEntries(Object.entries(err?.detalle ?? {}).filter(([k, v]) => /^foto[123]$/.test(k) && typeof v === 'string'));
    return { texto: Object.keys(fotos).length ? 'Revisa las fotos marcadas: no se pudieron analizar.' : (err?.message || 'Revisa las fotos.'), reintentar: false, fotos };
  }
  if (err?.estado === 409 && err?.detalle?.version) return { texto: 'La ficha cambió en otra ventana. Recarga la ficha vigente y vuelve a analizar.', reintentar: false, conflicto: true };
  if (err?.estado === 409) return { texto: err.message, reintentar: true };
  if (err?.tipo === 'conexion') return { texto: `${err.message} Si el análisis llegó a completarse, al reintentar con las mismas fotos se reutiliza sin una consulta nueva.`, reintentar: true };
  if (err?.estado === 501) return { texto: `La catalogación con IA aún no está habilitada en el servidor. ${MANUAL}`, reintentar: false };
  return { texto: `${err?.message || 'No se pudo completar el análisis.'} ${MANUAL}`, reintentar: true };
}

/** Aviso de calidad: estimación, no certificación; UNC/BU/MS/PROOF con atención especial. */
export function avisoCalidad(idCalidad, catalogos = {}) {
  const r = (catalogos.calidades ?? []).find((x) => x.id === Number(idCalidad));
  const especial = r && (['unc', 'proof'].includes(r.grupoFiltro) || CALIDADES_ATENCION.test(r.codigo ?? ''));
  return especial
    ? 'Estimación por fotos, no una certificación. Atención: las fotos no prueban que la pieza no haya circulado ni que sea auténtica.'
    : 'Estimación por fotos, no una certificación.';
}

/* ------------------------------ HTML ------------------------------ */
const SIMBOLO = { revisado: '✓', corregido: '✓' };

/** El backend devuelve el motivo de NO_IDENTIFICADA como código: se traduce, nunca se muestra el código. */
const MOTIVOS_RESULTADO = Object.freeze({
  NO_ES_ARTICULO_DE_COLECCION: 'Las fotos no parecen mostrar una moneda, billete o medalla.',
  IMAGENES_INSUFICIENTES: 'Las fotos no permiten identificar la pieza (poca luz, desenfoque o encuadre).',
  PIEZAS_DISTINTAS: 'Las fotos parecen mostrar piezas distintas.',
  SIN_DATOS_VALIDOS: 'La IA no obtuvo datos que se puedan usar.',
});
export const textoMotivo = (codigo) => MOTIVOS_RESULTADO[codigo] ?? 'La IA no reconoció la pieza en las fotos.';

/** Información bajo demanda (icono «i»): origen, certeza, evidencia, motivo, advertencias. */
function infoHTML(sug, { campo, tipo, catalogos, extra = [] }) {
  const lineas = [];
  if (sug.origen && ORIGENES[sug.origen]) lineas.push(`<strong>Origen:</strong> ${esc(ORIGENES[sug.origen])}${sug.certeza && CERTEZAS[sug.certeza] ? ` · certeza ${esc(CERTEZAS[sug.certeza])}` : ''}`);
  if (sug.evidencia) lineas.push(`<strong>Evidencia:</strong> ${esc(sug.evidencia)}`);
  if (sug.motivo) lineas.push(`<strong>Motivo:</strong> ${esc(sug.motivo)}`);
  const original = textoOriginal(sug.valorOriginal);
  if (original && !vacio(sug.valorSugerido) && campo !== 'precio' && original !== textoValor(campo, sug.valorSugerido, { catalogos, tipo })) lineas.push(`<strong>Respuesta original:</strong> «${esc(original)}»`);
  if (!vacio(sug.valorFinal) && (sug.decision === 'ACEPTADA' || sug.decision === 'CORREGIDA')) lineas.push(`<strong>Valor revisado${sug.revisadoEn ? ` el ${esc(fecha(sug.revisadoEn))}` : ''}:</strong> ${esc(textoValor(campo, sug.valorFinal, { catalogos, tipo }))}`);
  for (const x of extra) lineas.push(esc(x));
  if (!lineas.length) return '';
  return `<details class="ia-info"><summary aria-label="Detalles de la sugerencia de ${esc(etiquetaCampo(campo, tipo))}" title="Detalles">i</summary><span class="ia-info-cuerpo">${lineas.join('<br>')}</span></details>`;
}

/**
 * Indicador pequeño bajo un campo: círculo de revisión + texto de estado
 * (nunca solo color), la propuesta si no está aplicada, «Usar», el icono de
 * información y la «✕» para descartar.
 */
export function marcaCampoHTML(campo, sug, ia, valores, { tipo, catalogos = {} } = {}) {
  const e = estadoCampo(sug, { local: ia.locales[sug?.id], valor: valores[campo], modificado: Boolean(ia.modificados?.[campo]) });
  if (!e) return '';
  const etq = etiquetaCampo(campo, tipo);
  const propuesta = textoValor(campo, sug.valorSugerido, { catalogos, tipo });
  const extra = [];
  if (campo === 'idCalidad') extra.push(avisoCalidad(sug.valorSugerido, catalogos));
  if (campo === 'precio') extra.push('Estimación de la IA sin referencias externas de mercado. No es el cálculo por cotización del oro o la plata.');
  if (e.clave === 'sinCatalogo') {
    return `<span class="ia-marca ia-sinCatalogo" data-ia-campo="${esc(campo)}"><span class="ia-texto">IA propuso «${esc(e.original)}»: no está en el catálogo. Elige un valor existente.</span>${infoHTML(sug, { campo, tipo, catalogos })}</span>`;
  }
  const usable = e.usar && enCatalogo(campo, sug.valorSugerido, catalogos);
  const circulo = e.confirmado
    ? `<button type="button" class="ia-circulo" role="checkbox" aria-checked="true" data-ia-retirar="${esc(sug.id)}" ${e.porGuardar ? '' : 'disabled'} aria-label="${esc(etq)}: ${e.porGuardar ? 'retirar la confirmación' : 'revisado'}" title="${e.porGuardar ? 'Retirar la confirmación' : 'Revisado'}">${SIMBOLO[e.clave] ?? '✓'}</button>`
    : e.puedeConfirmar ? `<button type="button" class="ia-circulo" role="checkbox" aria-checked="false" data-ia-confirmar="${esc(sug.id)}" aria-label="Confirmar ${esc(etq)}" title="Confirmar este valor"></button>` : '';
  const verPropuesta = e.usar || e.clave === 'modificado' || e.clave === 'desactualizado' || e.clave === 'verificar' || (e.clave === 'descartado' && !e.porGuardar);
  return `<span class="ia-marca ia-${esc(e.clave)}" data-ia-campo="${esc(campo)}">${circulo}
    <span class="ia-texto">${esc(e.texto)}${e.porGuardar ? ' · sin guardar' : ''}${verPropuesta && !mismoValor(valores[campo], sug.valorSugerido) ? `: <span class="ia-propuesta">${esc(propuesta)}</span>` : ''}</span>
    ${campo === 'precio' ? precioHTML(sug) : ''}
    ${usable ? `<button type="button" class="ia-accion" data-ia-usar="${esc(sug.id)}">Usar</button>` : ''}
    ${e.deshacer ? `<button type="button" class="ia-accion" data-ia-retirar="${esc(sug.id)}">Deshacer</button>` : ''}
    ${infoHTML(sug, { campo, tipo, catalogos, extra })}
    ${e.descartar ? `<button type="button" class="ia-accion ia-quitar" data-ia-descartar="${esc(sug.id)}" aria-label="Descartar la sugerencia de ${esc(etq)}" title="Descartar sugerencia">✕</button>` : ''}</span>`;
}

/** Precio sugerido: valor recomendado, intervalo y base, como estimación sin referencias externas. */
export function precioHTML(sug) {
  const p = sug?.precio ?? {};
  const intervalo = !vacio(p.minimoUsd) && !vacio(p.maximoUsd) ? `${formatoPrecio(p.minimoUsd)}–${formatoPrecio(p.maximoUsd)}` : '';
  const base = BASES_PRECIO[p.base] ?? '';
  const partes = [intervalo && `intervalo ${intervalo}`, base, 'estimación sin referencias externas'].filter(Boolean);
  return `<span class="ia-detalle">${esc(partes.join(' · '))}</span>`;
}

/**
 * Panel «Catalogación asistida» (mismo lugar del diseño, bajo las fotos).
 * p: { servicio: { estado: 'cargando'|'disponible'|'no', }, ficha, ocupado, analizando, error,
 *      ia, valores, tipo, fotos: { cantidad, origen: 'nuevas'|'analisis'|null, guardadas }, fotosCambiadas }
 */
export function panelIAHTML(p) {
  const { servicio, ficha, analizando, ocupado, error, ia, valores, tipo, fotos, fotosCambiadas } = p;
  const titulo = '<h3>Catalogación asistida</h3>';
  if (ficha && ficha.estado !== 'BORRADOR') {
    return `${titulo}<p class="ia-panel-texto">La IA solo se usa con fichas en borrador. Esta ficha ya está aprobada: edítala manualmente.</p>`;
  }
  const partes = [titulo, '<p class="ia-panel-texto">La IA propone atributos a partir de las fotos. Nada se guarda sin tu confirmación; calidad y precio requieren tu decisión.</p>'];
  if (servicio.estado === 'cargando') partes.push('<p class="tenue ia-panel-texto" role="status">Comprobando el servicio de IA…</p>');
  else if (servicio.estado !== 'disponible') partes.push(`<p class="nota ia-panel-nota" role="status">La catalogación con IA no está disponible en este momento. ${esc(MANUAL)}</p>`);

  const disponible = servicio.estado === 'disponible';
  if (disponible) {
    if (fotos.origen === 'nuevas') partes.push(`<p class="tenue ia-panel-texto">Se analizarán ${fotos.cantidad} ${fotos.cantidad === 1 ? 'foto' : 'fotos'} de este equipo. Analizar no las sube: se guardan con «Guardar borrador».</p>`);
    else if (fotos.origen === 'analisis') partes.push(`<p class="tenue ia-panel-texto">${fotos.cantidad} ${fotos.cantidad === 1 ? 'foto elegida' : 'fotos elegidas'} solo para el análisis: no reemplazan las fotos guardadas. <button type="button" class="btn-txt" data-ia-elegir-fotos>Cambiar</button></p>`);
    else if (fotos.guardadas) partes.push('<p class="tenue ia-panel-texto">Las fotos guardadas no están en este equipo. <button type="button" class="btn-txt" data-ia-elegir-fotos>Elegir fotos para el análisis</button> (no reemplazan las guardadas).</p>');
    else partes.push('<p class="tenue ia-panel-texto">Elige al menos una foto (la 1 es el anverso) para analizar.</p>');
  }
  if (analizando) {
    partes.push(`<p class="ia-progreso" role="status"><span class="ia-giro" aria-hidden="true"></span>Analizando las fotografías con IA… puede tardar hasta un minuto.</p>
      <div class="fila-botones"><button type="button" class="btn btn-sec btn-sm" data-ia-cancelar>Cancelar análisis</button></div>`);
  } else if (disponible) {
    const sinFotos = !fotos.cantidad;
    partes.push(`<div class="fila-botones"><button type="button" class="btn btn-pri" data-ia-analizar ${sinFotos || ocupado ? 'disabled' : ''}>Analizar con IA</button></div>`);
  }
  if (error) {
    partes.push(`<div class="nota nota-error ia-panel-nota" role="alert">${esc(error.texto)}${error.reintentar && disponible && !analizando ? ' <button type="button" class="btn btn-sec btn-sm" data-ia-analizar>Reintentar</button>' : ''}</div>`);
  }
  if (ia?.detalle && !analizando) partes.push(resultadoHTML(ia, valores, { tipo, fotosCambiadas, disponible, ocupado, catalogos: p.catalogos }));
  return partes.join('\n');
}

function resultadoHTML(ia, valores, { tipo, fotosCambiadas, disponible, ocupado, catalogos }) {
  const d = ia.detalle;
  const r = d.resultado ?? {};
  const out = ['<div class="ia-resultado">'];
  const fechaAnalisis = d.solicitud?.creadaEn ? ` del ${esc(fecha(d.solicitud.creadaEn))}` : '';
  out.push(`<p class="ia-panel-texto"><strong>${esc(RESULTADOS[r.resultado] ?? 'Análisis')}</strong>${ia.historial ? ` <span class="tenue">(análisis anterior${fechaAnalisis})</span>` : ''}</p>`);
  if (ia.reutilizada) out.push('<p class="tenue ia-panel-texto">Se reutilizó el análisis anterior de estas mismas fotos: no se hizo una consulta nueva.</p>');
  if (r.resultado === 'NO_IDENTIFICADA') {
    out.push(`<p class="ia-panel-texto">${esc(textoMotivo(r.motivo))} Completa los datos manualmente.</p>`);
  }
  if (r.tipo && tipo && r.tipo !== tipo) out.push(`<p class="nota ia-panel-nota">La IA identificó la pieza como «${esc(NOMBRE_TIPO[r.tipo] ?? r.tipo)}» y la ficha es «${esc(NOMBRE_TIPO[tipo] ?? tipo)}». El tipo lo decides tú: si no es correcto, cámbialo en «Tipo de pieza» (no se consulta de nuevo a la IA).</p>`);
  const sinEfecto = sugerenciasSinEfecto(d).length;
  if (sinEfecto) out.push(`<p class="tenue ia-panel-texto">${sinEfecto} ${sinEfecto === 1 ? 'sugerencia ya no corresponde' : 'sugerencias ya no corresponden'} al tipo actual: ${sinEfecto === 1 ? 'se conserva' : 'se conservan'} en el historial, sin aplicarse.</p>`);
  if (fotosCambiadas) out.push('<p class="nota ia-panel-nota" role="status">Las fotos cambiaron después del análisis: estas sugerencias corresponden a las fotos anteriores.</p>');
  if (ia.historial) out.push('<p class="tenue ia-panel-texto">Las sugerencias pendientes no se aplican solas: usa «Usar» en cada campo.</p>');
  if (r.resultado !== 'NO_IDENTIFICADA') {
    const s = resumen(ia, valores, tipo);
    const partes = [];
    if (s.porRevisar) partes.push(`${s.porRevisar} por revisar`);
    if (s.porGuardar) partes.push(`${s.porGuardar} ${s.porGuardar === 1 ? 'decisión' : 'decisiones'} sin guardar`);
    if (s.revisadas) partes.push(`${s.revisadas} ${s.revisadas === 1 ? 'revisada' : 'revisadas'}`);
    if (s.desactualizadas) partes.push(`${s.desactualizadas} ${s.desactualizadas === 1 ? 'cambió' : 'cambiaron'} después de revisar`);
    if (partes.length) out.push(`<p class="ia-panel-texto">${esc(partes.join(' · '))}.</p>`);
    const noIdent = (r.noIdentificados ?? []).map((a) => etiquetaAtributo(a, tipo)).filter(Boolean);
    if (noIdent.length) out.push(`<p class="tenue ia-panel-texto">Sin identificar: ${esc(noIdent.join(', '))}. Complétalos si los conoces.</p>`);
    const basicas = basicasPorConfirmar(ia, valores, tipo);
    if (basicas) out.push(`<div class="fila-botones"><button type="button" class="btn btn-sec btn-sm" data-ia-basicas>Confirmar sugerencias básicas (${basicas})</button></div>
      <p class="tenue ia-panel-texto ia-pequeno">No incluye material, calidad, precio, código de catálogo ni datos físicos.</p>`);
  }
  const avisos = [...(r.advertencias ?? []), ...(r.advertenciasIA ?? [])].filter((x) => typeof x === 'string' && x);
  if (avisos.length) out.push(`<details class="ia-avisos"><summary>Advertencias (${avisos.length})</summary><ul>${avisos.map((a) => `<li>${esc(a)}</li>`).join('')}</ul></details>`);
  if (disponible && !ia.historial) out.push(`<div class="fila-botones"><button type="button" class="btn-txt" data-ia-forzar ${ocupado ? 'disabled' : ''}>Volver a analizar (consulta nueva)</button></div>`);
  out.push('</div>');
  return out.join('\n');
}

const ETIQUETAS_ATRIBUTO = { material: 'idMaterial', calidadEstimada: 'idCalidad', graduador: 'idGraduador' };
function etiquetaAtributo(atributo, tipo) {
  const campo = ETIQUETAS_ATRIBUTO[atributo] ?? atributo;
  if (!camposDelFormulario(tipo).has(campo)) return '';
  return etiquetaCampo(campo, tipo).replace(/ \(.*\)$/, '');
}
