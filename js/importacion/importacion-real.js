/**
 * Carga masiva desde Excel en el MODO REAL (fases 8A y 8B). Lógica PURA: sin
 * DOM ni almacenamiento; la red llega como `api` (pruebas en
 * pruebas/importacion-real.test.mjs con un backend falso).
 *
 * Reglas que el navegador respeta (y el backend vuelve a imponer):
 *  - Los valores del Excel nunca se reemplazan por sugerencias de la IA; la IA
 *    solo completa campos vacíos y nada se guarda sin la decisión del encargado.
 *  - Lo que el encargado corrige o deja vacío queda protegido.
 *  - La IA nunca se consulta al subir el archivo: solo bajo pedido, por lotes
 *    controlados, una petición a la vez y sin reintentos automáticos.
 *  - Detener no pierde lo ya analizado: el servidor guarda cada fila al terminar.
 */
import { CAMPOS_REALES } from '../admin/campos-reales.js';
import { CAMPOS_SENSIBLES, DECISION_EXPLICITA, mismoValor, vacio } from '../admin/catalogacion-ia.js';

export const FILAS_POR_PAGINA = 50;
/** Filas por petición de importación (el servidor admite 25 por defecto; si admite menos, se reduce sola). */
export const LOTE_IMPORTAR = 10;
/** Lote de análisis si el servidor no informa el suyo. */
export const LOTE_ANALISIS = 5;

export const ESTADOS_FILA = Object.freeze({
  LISTA: { texto: 'Lista', chip: 'chip-publicada' },
  CON_ERRORES: { texto: 'Con errores', chip: 'chip-vencida' },
  OMITIDA: { texto: 'Omitida', chip: 'chip-privada' },
  IMPORTADA: { texto: 'Importada', chip: 'chip-borrador' },
  PENDIENTE: { texto: 'Preparando', chip: '' },
});

/* ------------------------------ Campos de una fila ------------------------------ */
const NO_CORREGIBLES = new Set(['notasPublicas']);

/** Campos que se revisan en el detalle de una fila, en el orden del formulario individual. */
export function camposDeFila(tipo) {
  const defs = CAMPOS_REALES[tipo];
  if (!defs) return ['tipo'];
  return ['tipo', 'paises', ...defs.map((d) => d.k).filter((k) => !NO_CORREGIBLES.has(k)), 'existencias'];
}

const corregido = (fila, campo) => Object.prototype.hasOwnProperty.call(fila?.correcciones ?? {}, campo);

/** Valor que se importará: la corrección del encargado (o la sugerencia aceptada) o el valor reconocido del Excel. */
export function valorEfectivo(fila, campo) {
  if (corregido(fila, campo)) return fila.correcciones[campo];
  const info = fila?.campos?.[campo];
  return info?.estado === 'reconocido' ? info.valor : null;
}

/** Texto de la celda original del Excel para un campo (lo que escribió el negocio). */
export function originalExcel(fila, campo) {
  const info = fila?.campos?.[campo];
  if (!info) return '';
  const o = info.original;
  if (o === null || o === undefined) return '';
  if (typeof o === 'object') return [o.ubicacion, o.cantidad].filter((x) => x !== null && x !== undefined && x !== '').join(' × ');
  return String(o);
}

/**
 * De dónde sale el valor de un campo:
 *  IA        sugerencia aceptada o corregida por el encargado (procedencia guardada)
 *  ENCARGADO corrección manual
 *  VACIO_DECIDIDO el encargado decidió dejarlo vacío (la IA no lo completa)
 *  EXCEL     valor reconocido del archivo
 *  ERROR     valor del archivo que hay que corregir (catálogo, formato…)
 *  VACIO     sin valor
 */
export function procedenciaCampo(fila, campo) {
  if (corregido(fila, campo)) {
    if (fila.procedencia?.[campo]?.origen === 'IA') return 'IA';
    return fila.correcciones[campo] === null ? 'VACIO_DECIDIDO' : 'ENCARGADO';
  }
  const info = fila?.campos?.[campo];
  if (info?.estado === 'reconocido') return 'EXCEL';
  if (info && !['vacio', 'reconocido'].includes(info.estado)) return 'ERROR';
  return 'VACIO';
}

export const TEXTO_PROCEDENCIA = Object.freeze({
  IA: 'Sugerencia de IA revisada',
  ENCARGADO: 'Corregido por ti',
  VACIO_DECIDIDO: 'Dejado vacío por ti',
  EXCEL: 'Del Excel',
  ERROR: 'Por corregir',
  VACIO: 'Vacío',
});

/** Mensaje de error de un campo (del Excel o de una corrección). */
export const errorDeCampo = (fila, campo) => (fila?.errores ?? []).find((e) => e.campo === campo)?.mensaje ?? null;

/**
 * Correcciones que produce el formulario del detalle: solo los campos que
 * cambiaron respecto al valor efectivo. Vaciar un campo que tenía valor es
 * «dejarlo vacío» (null); un campo vacío que sigue vacío no se envía.
 * `valores` ya viene en el formato del contrato (valorCampoContrato).
 */
export function correccionesDesdeFormulario(fila, valores) {
  const cambios = {};
  for (const [campo, nuevo] of Object.entries(valores)) {
    const actual = valorEfectivo(fila, campo);
    if (campo === 'existencias' ? mismasExistencias(actual, nuevo) : mismoValor(actual, nuevo)) continue;
    if (campo === 'era' && nuevo === 'DC' && vacio(actual)) continue; // «d. C.» es el valor por defecto
    if (vacio(nuevo) && vacio(actual)) continue;
    cambios[campo] = vacio(nuevo) ? null : nuevo;
  }
  return cambios;
}

/** Existencias: misma lista de { idUbicacion, cantidad } (sin importar el orden). */
function mismasExistencias(a, b) {
  const n = (l) => (Array.isArray(l) ? l : []).map((e) => `${Number(e?.idUbicacion) || ''}:${e?.cantidad === null || e?.cantidad === undefined || e?.cantidad === '' ? '' : Number(e.cantidad)}`).sort().join('|');
  return n(a) === n(b);
}

/* ------------------------------ Asistencia con IA ------------------------------ */
const EN_CURSO = new Set(['PENDIENTE', 'PROCESANDO']);
const FALLIDA = new Set(['ERROR', 'CANCELADA']);

/** ¿La fila puede pedir un análisis (nuevo o reintento)? Nunca las completas, con errores, sin datos o ya analizadas. */
export function necesitaAnalisis(fila) {
  const ia = fila?.ia;
  if (!ia?.apta || fila.estado !== 'LISTA') return false;
  const a = ia.analisis;
  return !a || FALLIDA.has(a.estado);
}
export const analisisFallido = (fila) => Boolean(fila?.ia?.apta && fila.estado === 'LISTA' && fila.ia.analisis && FALLIDA.has(fila.ia.analisis.estado));
export const analisisEnCurso = (fila) => EN_CURSO.has(fila?.ia?.analisis?.estado);
export const sugerenciasPendientes = (fila) => (fila?.ia?.analisis?.estado === 'COMPLETADA' ? fila.ia.analisis.pendientes ?? 0 : 0);

/**
 * Estado de la asistencia de una fila para la tabla: { clave, texto, ayuda }.
 * Nunca solo color: siempre un texto.
 */
export function estadoIAFila(fila) {
  const ia = fila?.ia;
  if (!ia) return { clave: 'sin', texto: '—', ayuda: '' };
  const a = ia.analisis;
  if (a && EN_CURSO.has(a.estado)) return { clave: 'enCurso', texto: 'Analizando…', ayuda: 'Actualiza en unos segundos para ver el resultado.' };
  if (fila.estado === 'IMPORTADA' || fila.estado === 'OMITIDA') {
    return a?.estado === 'COMPLETADA' ? { clave: 'cerrada', texto: 'Analizada', ayuda: '' } : { clave: 'sin', texto: '—', ayuda: '' };
  }
  if (a?.estado === 'COMPLETADA') {
    const n = a.pendientes ?? 0;
    return n ? { clave: 'pendientes', texto: `${n} ${n === 1 ? 'sugerencia' : 'sugerencias'} por revisar`, ayuda: '' } : { clave: 'revisada', texto: 'Sugerencias revisadas', ayuda: '' };
  }
  if (a && FALLIDA.has(a.estado) && ia.apta) return { clave: 'fallida', texto: 'Análisis fallido', ayuda: a.mensajeError ?? 'Puedes reintentar esta fila.' };
  switch (ia.estado) {
    case 'NO_NECESITA': return { clave: 'completa', texto: 'Completa', ayuda: 'No necesita asistencia.' };
    case 'INSUFICIENTE': return { clave: 'insuficiente', texto: 'Datos insuficientes', ayuda: ia.motivo ?? 'Sin fotos y sin datos que identifiquen la pieza.' };
    case 'CON_ERRORES': return { clave: 'errores', texto: 'Corrige primero', ayuda: ia.motivo ?? 'La IA no corrige valores del Excel.' };
    case 'APTA': return ia.modo === 'TEXTO'
      ? { clave: 'porAnalizar', texto: 'Por analizar · solo texto', ayuda: 'Sin fotos: la IA usa los datos registrados y no estima calidad ni precio.' }
      : { clave: 'porAnalizar', texto: 'Por analizar · con fotos', ayuda: '' };
    default: return { clave: 'sin', texto: '—', ayuda: '' };
  }
}

/**
 * Estimación antes de analizar: filas por modo y costo aproximado con la
 * referencia del servidor (histórico propio o valores de referencia).
 */
export function estimarAnalisis(estado, filas) {
  const elegibles = (filas ?? []).filter(necesitaAnalisis);
  const conFotos = elegibles.filter((f) => f.ia.modo !== 'TEXTO').length;
  const soloTexto = elegibles.length - conFotos;
  const pc = estado?.estimacion?.porConsulta ?? {};
  const costo = conFotos * Number(pc.FOTOS?.costoUsd ?? 0) + soloTexto * Number(pc.TEXTO?.costoUsd ?? 0);
  const restantes = estado?.uso?.restantes ?? null;
  return {
    filas: elegibles, total: elegibles.length, conFotos, soloTexto,
    costoUsd: costo, base: pc.FOTOS?.base === 'HISTORICO' && pc.TEXTO?.base === 'HISTORICO' ? 'HISTORICO' : 'REFERENCIA',
    restantes, superaLimite: restantes !== null && elegibles.length > restantes,
  };
}

/** Costo en dólares para mostrar (estimación: siempre «≈»). */
export function textoCosto(usd) {
  const n = Number(usd) || 0;
  if (n === 0) return '≈ US$ 0';
  if (n < 0.01) return `≈ US$ ${n.toFixed(4).replace('.', ',')}`;
  return `≈ US$ ${n.toFixed(2).replace('.', ',')}`;
}

export const dividir = (lista, n) => {
  const t = Math.max(1, Math.floor(n) || 1);
  const out = [];
  for (let i = 0; i < lista.length; i += t) out.push(lista.slice(i, i + t));
  return out;
};

export const TEXTO_RESULTADO_ANALISIS = Object.freeze({
  ANALIZADA: 'Analizada',
  REUTILIZADA: 'Análisis anterior reutilizado (sin consulta nueva)',
  YA_ANALIZADA: 'Ya estaba analizada',
  EN_CURSO: 'Ya se está analizando',
  NO_NECESITA: 'Completa: no necesita IA',
  INSUFICIENTE: 'Datos insuficientes para la IA',
  CON_ERRORES: 'Corrige primero los datos marcados',
  NO_EDITABLE: 'Ya no admite cambios',
  CAMBIADA: 'La fila cambió: vuelve a intentarlo',
  ERROR_FOTOS: 'No se pudieron leer sus fotos',
  ERROR_IA: 'La IA no pudo responder',
  SIN_GUARDAR: 'No se pudo guardar el resultado',
  CANCELADA: 'La fila cambió durante el análisis',
  LIMITE: 'Límite de consultas alcanzado',
  NO_PROCESADA: 'No se procesó',
  NO_EXISTE: 'La fila no existe',
  ERROR_RED: 'Sin respuesta del servidor',
});
const RESULTADO_OK = new Set(['ANALIZADA', 'REUTILIZADA', 'YA_ANALIZADA']);
export const analisisCorrecto = (r) => RESULTADO_OK.has(r?.resultado);

/**
 * Cola de análisis: lotes de `lote` filas, uno a la vez (nunca peticiones
 * duplicadas en paralelo), sin reintentos automáticos. Se detiene ante un
 * límite o un error general del servicio, o cuando el encargado la detiene.
 *   const cola = crearColaAnalisis({ api, idImportacion, lote, alProgreso });
 *   const r = await cola.ejecutar(ids, { forzar });
 *   cola.detener();
 * r: { resultados: [{ idFila, resultado, … }], detenido: { codigo, motivo, reintentarEn } | null, error }
 */
export function crearColaAnalisis({ api, idImportacion, lote = LOTE_ANALISIS, alProgreso = () => {} }) {
  let control = null;
  let detenida = false;
  let activa = false;
  return {
    get activa() { return activa; },
    detener() { detenida = true; control?.abort(); },
    async ejecutar(ids, { forzar = false } = {}) {
      if (activa) throw new Error('Ya hay un análisis en curso.');
      activa = true; detenida = false;
      const unicos = [...new Set(ids)];
      const resultados = [];
      let detenido = null;
      let error = null;
      const lotes = dividir(unicos, lote);
      try {
        for (const grupo of lotes) {
          if (detenida) { detenido = { codigo: 'DETENIDO', motivo: 'Detuviste el análisis.' }; break; }
          alProgreso({ hechas: resultados.length, total: unicos.length, enCurso: grupo, resultados });
          control = new AbortController();
          try {
            const r = await api.analizarFilasImportacion(idImportacion, grupo, { forzar, senal: control.signal });
            resultados.push(...(r?.resultados ?? []));
            if (r?.detenido) { detenido = r.detenido; break; }
          } catch (err) {
            if (err?.tipo === 'cancelada' || detenida) {
              detenido = { codigo: 'DETENIDO', motivo: 'Detuviste el análisis. Lo que la IA ya terminó queda guardado.' };
            } else {
              error = err;
              resultados.push(...grupo.map((idFila) => ({ idFila, resultado: 'ERROR_RED', mensaje: err?.message })));
              detenido = { codigo: err?.detalle?.codigo ?? 'ERROR', motivo: err?.message ?? 'No se pudo completar el análisis.', reintentarEn: err?.reintentarEn ?? null };
            }
            break;
          } finally { control = null; }
        }
      } finally {
        activa = false;
      }
      const vistos = new Set(resultados.map((r) => r.idFila));
      for (const idFila of unicos) if (!vistos.has(idFila)) resultados.push({ idFila, resultado: 'NO_PROCESADA' });
      alProgreso({ hechas: resultados.length, total: unicos.length, enCurso: [], resultados, terminado: true });
      return { resultados, detenido, error };
    },
  };
}

/** Recuento de resultados de un análisis para el aviso final. */
export function resumirAnalisis(resultados) {
  const r = { analizadas: 0, sinConsulta: 0, fallidas: 0, noProcesadas: 0, otras: 0 };
  for (const x of resultados ?? []) {
    if (x.resultado === 'ANALIZADA') r.analizadas += 1;
    else if (x.resultado === 'REUTILIZADA' || x.resultado === 'YA_ANALIZADA') r.sinConsulta += 1;
    else if (['ERROR_IA', 'ERROR_FOTOS', 'SIN_GUARDAR', 'ERROR_RED', 'CANCELADA', 'CAMBIADA'].includes(x.resultado)) r.fallidas += 1;
    else if (x.resultado === 'NO_PROCESADA' || x.resultado === 'LIMITE') r.noProcesadas += 1;
    else r.otras += 1;
  }
  return r;
}

/* ------------------------------ Importación ------------------------------ */
export const TEXTO_RESULTADO_IMPORTACION = Object.freeze({
  IMPORTADA: 'Borrador creado',
  YA_IMPORTADA: 'Ya estaba importada',
  FICHA_ELIMINADA: 'Su ficha se eliminó definitivamente: no se vuelve a crear',
  NO_IMPORTABLE: 'No se puede importar (errores u omitida)',
  CON_ERRORES: 'Tiene errores por corregir',
  EN_ANALISIS: 'Se está analizando con IA: espera a que termine',
  NO_EXISTE: 'La fila no existe',
  ERROR_TEMPORAL: 'No se pudo completar: vuelve a intentarlo',
  ERROR_RED: 'Sin respuesta del servidor',
});

/**
 * Importa las filas elegidas en lotes, una petición a la vez. Si el servidor
 * admite lotes más pequeños (422 en «filas»), reduce el lote y sigue. Un fallo
 * de red detiene el proceso y marca el resto como no procesado: reintentar
 * nunca duplica (cada fila queda vinculada a su ficha en la misma transacción).
 */
export async function importarEnLotes({ api, idImportacion, ids, lote = LOTE_IMPORTAR, sinFotos = false, alProgreso = () => {} }) {
  const pendientes = [...new Set(ids)];
  const resultados = [];
  let tam = lote;
  let error = null;
  let ultima = null;
  while (pendientes.length) {
    const grupo = pendientes.slice(0, tam);
    alProgreso({ hechas: resultados.length, total: resultados.length + pendientes.length });
    try {
      const r = await api.importarFilasImportacion(idImportacion, grupo, sinFotos ? { sinFotos: true } : undefined);
      ultima = r;
      resultados.push(...(r?.resultados ?? []));
      pendientes.splice(0, grupo.length);
      if (r?.interrumpida) break;
    } catch (err) {
      if (err?.estado === 422 && err?.detalle?.filas && tam > 1) { tam = Math.max(1, Math.floor(tam / 2)); continue; }
      error = err;
      break;
    }
  }
  const vistos = new Set(resultados.map((r) => r.idFila));
  for (const idFila of ids) if (!vistos.has(idFila)) resultados.push({ idFila, resultado: error ? 'ERROR_RED' : 'NO_PROCESADA', mensaje: error?.message });
  const creadas = resultados.filter((r) => r.resultado === 'IMPORTADA').length;
  return { resultados, creadas, fallidas: resultados.length - creadas - resultados.filter((r) => r.resultado === 'YA_IMPORTADA').length, error, importacion: ultima?.importacion ?? null };
}

/* ------------------------------ Sugerencias de una fila ------------------------------ */
/**
 * Estado y acciones de una sugerencia en el detalle de una fila:
 *  clave: sugerido | verificar | ocupado | revisado | corregido | desactualizado | descartado | sinCatalogo
 *  aceptar / corregir / descartar / retirar: acciones disponibles.
 * Calidad y precio siempre son «verificar»: solo con una decisión explícita.
 */
export function estadoSugerencia(sug) {
  if (!sug) return null;
  const propone = !vacio(sug.valorSugerido) && sug.decision !== 'SIN_SUGERENCIA';
  if (!propone) {
    if (sug.estadoIA === 'DESCARTADO' && !vacio(sug.valorOriginal) && typeof sug.valorOriginal !== 'object') {
      return { clave: 'sinCatalogo', texto: 'Sin equivalente en el catálogo' };
    }
    return null;
  }
  if (sug.decision === 'ACEPTADA' || sug.decision === 'CORREGIDA') {
    if (sug.estadoRevision === 'DESACTUALIZADA' || sug.aplicada === false) return { clave: 'desactualizado', texto: 'Cambió después de revisarlo', retirar: true };
    return { clave: sug.decision === 'ACEPTADA' ? 'revisado' : 'corregido', texto: sug.decision === 'ACEPTADA' ? 'Revisado' : 'Corregido', retirar: true };
  }
  if (sug.decision === 'DESCARTADA') return { clave: 'descartado', texto: 'Descartado', retirar: true };
  if (sug.campoOcupado) return { clave: 'ocupado', texto: 'El campo ya tiene un valor: la IA no lo reemplaza', descartar: true };
  const verificar = sug.estadoIA === 'REVISAR' || DECISION_EXPLICITA.includes(sug.campo);
  return { clave: verificar ? 'verificar' : 'sugerido', texto: verificar ? 'Verificar' : 'Sugerido', aceptar: true, corregir: true, descartar: true };
}

/** Sugerencias pendientes que se pueden aceptar juntas: SUGERIDO, campo vacío y nunca atributos sensibles (calidad, precio, material…). */
export function sugerenciasBasicas(analisis) {
  return (analisis?.sugerencias ?? []).filter((s) => {
    const e = estadoSugerencia(s);
    return e?.clave === 'sugerido' && !CAMPOS_SENSIBLES.includes(s.campo);
  });
}

/** Sugerencia vigente para cada campo (la del análisis mostrado). */
export function sugerenciaPorCampo(analisis) {
  const m = {};
  for (const s of analisis?.sugerencias ?? []) if (s.campo && !m[s.campo]) m[s.campo] = s;
  return m;
}
