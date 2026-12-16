/**
 * Fases 8A y 8B en el navegador (modo REAL): contrato HTTP de la carga masiva
 * (fachada js/servicios/api.js) y su lógica pura (js/importacion/importacion-real.js),
 * contra un backend FALSO en memoria. Ninguna petición sale de este proceso.
 */
import { test, describe, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const stub = (m) => ({ getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear() });
globalThis.window = globalThis;
const eventos = new EventTarget();
for (const k of ['addEventListener', 'removeEventListener', 'dispatchEvent']) globalThis[k] = eventos[k].bind(eventos);
globalThis.location = { search: '?modo=real', hostname: '127.0.0.1', protocol: 'http:', href: 'http://127.0.0.1:5500/?modo=real' };
globalThis.localStorage = stub(new Map());
globalThis.sessionStorage = stub(new Map());
if (!globalThis.CustomEvent) globalThis.CustomEvent = class extends Event { constructor(t, o) { super(t); this.detail = o?.detail; } };

const IMP = '7f000000-0000-4000-8000-000000000001';
const F = (n) => `7f000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`;
const SOL = '7f000000-0000-4000-8000-000000000999';
const llamadas = [];
let rutas = {};
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(url);
  llamadas.push({ metodo: init.method, ruta: u.pathname, consulta: u.search, init });
  const manejador = rutas[`${init.method} ${u.pathname}`];
  const r = manejador ? await manejador(u, init) : { estado: 404, cuerpo: { mensaje: 'Recurso no encontrado' } };
  if (r.blob) return { status: 200, ok: true, headers: { get: () => null }, blob: async () => r.blob, text: async () => '' };
  const texto = r.cuerpo === undefined ? '' : JSON.stringify(r.cuerpo);
  return { status: r.estado ?? 200, ok: (r.estado ?? 200) < 300, headers: { get: (h) => (r.cabeceras ?? {})[h.toLowerCase()] ?? null }, text: async () => texto };
};

let api;
let L;
before(async () => {
  api = await import('../js/servicios/api.js');
  L = await import('../js/importacion/importacion-real.js');
});
beforeEach(() => { llamadas.length = 0; rutas = {}; });
const ultima = () => llamadas.at(-1);
const cuerpo = (ll = ultima()) => JSON.parse(ll.init.body);

/** Fila como la devuelve el backend (solo lo necesario). */
function fila(n, { estado = 'LISTA', ia = null, campos = {}, correcciones = {}, procedencia = {} } = {}) {
  return { id: F(n), numeroFila: n, hoja: 'MONEDAS', estado, campos, correcciones, procedencia, ia, errores: [], advertencias: [], fotos: [], version: 1 };
}
const apta = (modo = 'FOTOS', analisis = null) => ({ estado: 'APTA', apta: true, modo, campos: ['nombre'], camposAsistibles: ['nombre', 'idMaterial'], analisis });

/* ============================== Contrato HTTP ============================== */
describe('8A/8B · contrato HTTP', () => {
  test('plantilla como Blob; subida multipart «archivo» sin Content-Type manual', async () => {
    rutas['GET /api/admin/importaciones/plantilla'] = () => ({ blob: new Blob(['x']) });
    const b = await api.plantillaImportacion();
    assert.ok(b instanceof Blob);
    rutas['POST /api/admin/importaciones'] = () => ({ estado: 201, cuerpo: { id: IMP } });
    const archivo = new File([new Uint8Array([0x50, 0x4b])], 'inv.xlsx');
    assert.equal((await api.prepararImportacion(archivo)).id, IMP);
    const { init } = ultima();
    assert.ok(init.body instanceof FormData);
    assert.equal(init.body.get('archivo').name, 'inv.xlsx');
    assert.equal(init.headers['Content-Type'], undefined);
    assert.equal(init.credentials, 'include');
  });

  test('filas paginadas, corrección con versión, importación y cancelación', async () => {
    rutas[`GET /api/admin/importaciones/${IMP}/filas`] = () => ({ cuerpo: { total: 0, filas: [] } });
    await api.listarFilasImportacion(IMP, { pagina: 2, limite: 50, estado: 'LISTA' });
    assert.match(ultima().consulta, /pagina=2&limite=50&estado=LISTA/);
    rutas[`PATCH /api/admin/importaciones/${IMP}/filas/${F(2)}`] = () => ({ cuerpo: fila(2) });
    await api.corregirFilaImportacion(IMP, F(2), { version: 3, correcciones: { precio: null } });
    assert.deepEqual(cuerpo(), { version: 3, correcciones: { precio: null } });
    rutas[`POST /api/admin/importaciones/${IMP}/importaciones-de-filas`] = () => ({ cuerpo: { resultados: [] } });
    await api.importarFilasImportacion(IMP, [F(2)]);
    assert.deepEqual(cuerpo(), { filas: [F(2)] }, 'sin «sinFotos» salvo que se pida');
    await api.importarFilasImportacion(IMP, [F(2)], { sinFotos: true });
    assert.deepEqual(cuerpo(), { filas: [F(2)], sinFotos: true });
    rutas[`POST /api/admin/importaciones/${IMP}/cancelacion`] = () => ({ cuerpo: { estado: 'CANCELADA' } });
    await api.cancelarImportacion(IMP);
    assert.equal(ultima().metodo, 'POST');
  });

  test('asistencia: estado (GET) y análisis (POST) sin «forzar» salvo que se pida; decisiones con versión', async () => {
    rutas[`GET /api/admin/importaciones/${IMP}/asistencia-ia`] = () => ({ cuerpo: { disponible: true } });
    await api.estadoAsistenciaImportacion(IMP);
    rutas[`POST /api/admin/importaciones/${IMP}/asistencia-ia`] = () => ({ cuerpo: { resultados: [], detenido: null } });
    await api.analizarFilasImportacion(IMP, [F(3)]);
    assert.deepEqual(cuerpo(), { filas: [F(3)] });
    await api.analizarFilasImportacion(IMP, [F(3)], { forzar: true });
    assert.deepEqual(cuerpo(), { filas: [F(3)], forzar: true });
    rutas[`GET /api/admin/importaciones/${IMP}/filas/${F(3)}/sugerencias-ia`] = () => ({ cuerpo: { analisis: null, historial: [] } });
    await api.sugerenciasFilaImportacion(IMP, F(3), SOL);
    assert.match(ultima().consulta, new RegExp(`solicitud=${SOL}`));
    rutas[`POST /api/admin/importaciones/${IMP}/filas/${F(3)}/sugerencias-ia/${SOL}/decisiones`] = () => ({ cuerpo: { fila: fila(3), analisis: {} } });
    await api.decidirSugerenciasFila(IMP, F(3), SOL, 4, [{ idSugerencia: 'x', decision: 'ACEPTADA' }]);
    assert.deepEqual(cuerpo(), { version: 4, decisiones: [{ idSugerencia: 'x', decision: 'ACEPTADA' }] });
  });

  test('errores reales del servidor llegan a la vista (sin datos simulados)', async () => {
    rutas[`POST /api/admin/importaciones/${IMP}/asistencia-ia`] = () => ({ estado: 503, cuerpo: { mensaje: 'La IA no está configurada.', detalle: { codigo: 'IA_NO_CONFIGURADO' } } });
    await assert.rejects(api.analizarFilasImportacion(IMP, [F(3)]), (e) => e.estado === 503 && e.detalle.codigo === 'IA_NO_CONFIGURADO');
    rutas['POST /api/admin/importaciones'] = () => ({ estado: 413, cuerpo: { mensaje: 'El archivo supera el tamaño permitido.' } });
    await assert.rejects(api.prepararImportacion(new File(['x'], 'a.xlsx')), (e) => e.estado === 413);
  });
});

/* ============================== Valores y procedencia ============================== */
describe('8B · valores de una fila', () => {
  const f = fila(4, {
    campos: { denominacion: { estado: 'reconocido', valor: '1 Sucre', original: '1 Sucre' }, precio: { estado: 'reconocido', valor: '0', original: '0' }, paises: { estado: 'desconocido', valor: null, original: 'Narnia' }, nombre: { estado: 'vacio', valor: null } },
    correcciones: { idMaterial: 1, descripcion: null, nombre: 'Sucre' },
    procedencia: { idMaterial: { origen: 'IA', idSugerencia: 's1' } },
  });
  test('Excel, corrección, IA revisada, vacío decidido, error y vacío', () => {
    assert.equal(L.procedenciaCampo(f, 'denominacion'), 'EXCEL');
    assert.equal(L.procedenciaCampo(f, 'idMaterial'), 'IA');
    assert.equal(L.procedenciaCampo(f, 'nombre'), 'ENCARGADO');
    assert.equal(L.procedenciaCampo(f, 'descripcion'), 'VACIO_DECIDIDO');
    assert.equal(L.procedenciaCampo(f, 'paises'), 'ERROR');
    assert.equal(L.procedenciaCampo(f, 'codigoCatalogo'), 'VACIO');
    assert.equal(L.valorEfectivo(f, 'precio'), '0', 'un 0 del Excel es un valor');
    assert.equal(L.originalExcel(f, 'paises'), 'Narnia');
  });

  test('el formulario solo envía lo que cambió; vaciar un valor = dejarlo vacío (null)', () => {
    const c = L.correccionesDesdeFormulario(f, { denominacion: '1 Sucre', precio: '0.00', nombre: 'Sucre', codigoCatalogo: null, idMaterial: 1, era: 'DC', anioInicio: null });
    assert.deepEqual(c, {}, 'sin cambios reales (0 = 0.00; DC por defecto; vacío sigue vacío)');
    assert.deepEqual(L.correccionesDesdeFormulario(f, { denominacion: null, precio: '15' }), { denominacion: null, precio: '15' });
    const ex = fila(5, { campos: { existencias: { estado: 'reconocido', valor: [{ idUbicacion: 1, cantidad: 2 }] } } });
    assert.deepEqual(L.correccionesDesdeFormulario(ex, { existencias: [{ idUbicacion: 1, cantidad: 2 }] }), {});
    assert.deepEqual(L.correccionesDesdeFormulario(ex, { existencias: [{ idUbicacion: 1, cantidad: 3 }] }), { existencias: [{ idUbicacion: 1, cantidad: 3 }] });
  });

  test('campos del detalle: nunca notas públicas; tipo, países y existencias incluidos', () => {
    const campos = L.camposDeFila('moneda');
    assert.equal(campos[0], 'tipo');
    assert.ok(campos.includes('paises') && campos.includes('existencias') && campos.includes('precio'));
    assert.ok(!campos.includes('notasPublicas'));
    assert.deepEqual(L.camposDeFila(null), ['tipo']);
  });
});

/* ============================== Asistencia ============================== */
describe('8B · qué filas se analizan', () => {
  test('solo filas listas y aptas sin análisis, o con análisis fallido', () => {
    assert.equal(L.necesitaAnalisis(fila(1, { ia: apta() })), true);
    assert.equal(L.necesitaAnalisis(fila(1, { ia: { estado: 'NO_NECESITA', apta: false } })), false, 'completa');
    assert.equal(L.necesitaAnalisis(fila(1, { ia: { estado: 'INSUFICIENTE', apta: false } })), false);
    assert.equal(L.necesitaAnalisis(fila(1, { estado: 'CON_ERRORES', ia: { estado: 'CON_ERRORES', apta: false } })), false);
    assert.equal(L.necesitaAnalisis(fila(1, { ia: apta('FOTOS', { estado: 'COMPLETADA', pendientes: 2 }) })), false, 'ya analizada');
    assert.equal(L.necesitaAnalisis(fila(1, { ia: apta('FOTOS', { estado: 'PROCESANDO' }) })), false, 'en curso');
    assert.equal(L.necesitaAnalisis(fila(1, { ia: apta('FOTOS', { estado: 'ERROR' }) })), true, 'reintento');
    assert.equal(L.analisisFallido(fila(1, { ia: apta('FOTOS', { estado: 'ERROR' }) })), true);
    assert.equal(L.necesitaAnalisis(fila(1, { estado: 'IMPORTADA', ia: apta() })), false);
  });

  test('estado visible siempre con texto', () => {
    assert.equal(L.estadoIAFila(fila(1, { ia: apta('TEXTO') })).texto, 'Por analizar · solo texto');
    assert.equal(L.estadoIAFila(fila(1, { ia: apta('FOTOS', { estado: 'COMPLETADA', pendientes: 1 }) })).texto, '1 sugerencia por revisar');
    assert.equal(L.estadoIAFila(fila(1, { ia: apta('FOTOS', { estado: 'COMPLETADA', pendientes: 0 }) })).clave, 'revisada');
    assert.equal(L.estadoIAFila(fila(1, { ia: apta('FOTOS', { estado: 'PROCESANDO' }) })).clave, 'enCurso');
    assert.equal(L.estadoIAFila(fila(1, { ia: { estado: 'NO_NECESITA' } })).texto, 'Completa');
  });

  test('estimación por modo con la referencia del servidor y aviso de límite', () => {
    const estado = { uso: { restantes: 2 }, estimacion: { porConsulta: { FOTOS: { costoUsd: '0.008950', base: 'REFERENCIA' }, TEXTO: { costoUsd: '0.004950', base: 'REFERENCIA' } } } };
    const e = L.estimarAnalisis(estado, [fila(1, { ia: apta('FOTOS') }), fila(2, { ia: apta('TEXTO') }), fila(3, { ia: apta('TEXTO') }), fila(4, { ia: { estado: 'NO_NECESITA' } })]);
    assert.deepEqual([e.total, e.conFotos, e.soloTexto, e.superaLimite], [3, 1, 2, true]);
    assert.ok(Math.abs(e.costoUsd - 0.01885) < 1e-9);
    assert.equal(L.textoCosto(e.costoUsd), '≈ US$ 0,02');
    assert.equal(L.textoCosto(0.004), '≈ US$ 0,0040');
  });
});

describe('8B · cola de análisis', () => {
  const apiFalsa = (respuestas) => {
    const pedidas = [];
    return {
      pedidas,
      async analizarFilasImportacion(_id, filas, { forzar, senal }) {
        pedidas.push({ filas, forzar });
        const r = respuestas.shift();
        if (typeof r === 'function') return r(filas, senal);
        if (r instanceof Error) throw r;
        return r ?? { resultados: filas.map((idFila) => ({ idFila, resultado: 'ANALIZADA' })), detenido: null };
      },
    };
  };

  test('lotes del tamaño del servidor, uno a la vez, sin duplicados', async () => {
    const a = apiFalsa([]);
    let simultaneas = 0; let max = 0;
    const orig = a.analizarFilasImportacion;
    a.analizarFilasImportacion = async (...x) => { simultaneas += 1; max = Math.max(max, simultaneas); await new Promise((r) => setTimeout(r, 5)); try { return await orig(...x); } finally { simultaneas -= 1; } };
    const progreso = [];
    const cola = L.crearColaAnalisis({ api: a, idImportacion: IMP, lote: 2, alProgreso: (p) => progreso.push(p.hechas) });
    const ids = [F(1), F(2), F(3), F(2), F(4), F(5)];
    const r = await cola.ejecutar(ids);
    assert.deepEqual(a.pedidas.map((p) => p.filas.length), [2, 2, 1], 'F(2) repetida una sola vez');
    assert.equal(max, 1);
    assert.equal(r.resultados.length, 5);
    assert.equal(r.detenido, null);
    assert.deepEqual(progreso.at(-1), 5);
    await assert.rejects(Promise.all([cola.ejecutar([F(1)]), cola.ejecutar([F(1)])]), /en curso/);
  });

  test('un límite del servidor detiene la cola: el resto queda sin procesar y no se reintenta solo', async () => {
    const a = apiFalsa([{ resultados: [{ idFila: F(1), resultado: 'ANALIZADA' }, { idFila: F(2), resultado: 'LIMITE' }], detenido: { codigo: 'LIMITE', motivo: 'Límite', reintentarEn: 120 } }]);
    const r = await L.crearColaAnalisis({ api: a, idImportacion: IMP, lote: 2 }).ejecutar([F(1), F(2), F(3), F(4)]);
    assert.equal(a.pedidas.length, 1);
    assert.equal(r.detenido.codigo, 'LIMITE');
    assert.deepEqual(r.resultados.map((x) => x.resultado), ['ANALIZADA', 'LIMITE', 'NO_PROCESADA', 'NO_PROCESADA']);
    assert.deepEqual(L.resumirAnalisis(r.resultados), { analizadas: 1, sinConsulta: 0, fallidas: 0, noProcesadas: 3, otras: 0 });
  });

  test('detener aborta la petición en curso y no empieza más lotes', async () => {
    let cola;
    const a = apiFalsa([(filas, senal) => new Promise((_, rechazar) => {
      senal.addEventListener('abort', () => rechazar(Object.assign(new Error('cancelada'), { tipo: 'cancelada' })));
      setTimeout(() => cola.detener(), 5);
    })]);
    cola = L.crearColaAnalisis({ api: a, idImportacion: IMP, lote: 1 });
    const r = await cola.ejecutar([F(1), F(2)]);
    assert.equal(a.pedidas.length, 1);
    assert.equal(r.detenido.codigo, 'DETENIDO');
    assert.deepEqual(r.resultados.map((x) => x.resultado), ['NO_PROCESADA', 'NO_PROCESADA'], 'el servidor guarda lo que termine: se ve al recargar');
    assert.equal(cola.activa, false);
  });

  test('un error de red marca el lote y se detiene (sin reintentos automáticos)', async () => {
    const a = apiFalsa([Object.assign(new Error('Sin conexión'), { tipo: 'conexion' })]);
    const r = await L.crearColaAnalisis({ api: a, idImportacion: IMP, lote: 2 }).ejecutar([F(1), F(2), F(3)]);
    assert.equal(a.pedidas.length, 1);
    assert.deepEqual(r.resultados.map((x) => x.resultado), ['ERROR_RED', 'ERROR_RED', 'NO_PROCESADA']);
    assert.ok(r.error);
  });
});

describe('8A · importación por lotes', () => {
  test('lotes secuenciales; si el servidor admite menos filas, reduce el lote; resultados por fila', async () => {
    const pedidas = [];
    const a = {
      async importarFilasImportacion(_id, filas, op) {
        pedidas.push({ n: filas.length, op });
        if (filas.length > 2) throw Object.assign(new Error('Como máximo 2'), { estado: 422, detalle: { filas: 'Como máximo 2 filas por petición.' } });
        return { resultados: filas.map((idFila, i) => ({ idFila, resultado: i === 0 ? 'IMPORTADA' : 'EN_ANALISIS' })), importacion: { id: IMP } };
      },
    };
    const r = await L.importarEnLotes({ api: a, idImportacion: IMP, ids: [F(1), F(2), F(3), F(4), F(5)], lote: 4 });
    assert.deepEqual(pedidas.map((p) => p.n), [4, 2, 2, 1]);
    assert.equal(r.creadas, 3);
    assert.equal(r.resultados.filter((x) => x.resultado === 'EN_ANALISIS').length, 2);
    assert.equal(pedidas[0].op, undefined);
    await L.importarEnLotes({ api: a, idImportacion: IMP, ids: [F(1)], sinFotos: true });
    assert.deepEqual(pedidas.at(-1).op, { sinFotos: true });
  });

  test('un fallo de red detiene y marca el resto (reintentar nunca duplica en el servidor)', async () => {
    const a = { async importarFilasImportacion() { throw Object.assign(new Error('Sin conexión'), { tipo: 'conexion' }); } };
    const r = await L.importarEnLotes({ api: a, idImportacion: IMP, ids: [F(1), F(2)] });
    assert.equal(r.creadas, 0);
    assert.deepEqual(r.resultados.map((x) => x.resultado), ['ERROR_RED', 'ERROR_RED']);
  });
});

describe('8B · sugerencias de una fila', () => {
  const s = (extra) => ({ id: 's', campo: 'idMaterial', valorSugerido: 1, estadoIA: 'SUGERIDO', decision: 'PENDIENTE', estadoRevision: 'PENDIENTE', campoOcupado: false, aplicada: false, ...extra });
  test('pendiente en campo vacío: aceptar, corregir o descartar', () => {
    assert.deepEqual(L.estadoSugerencia(s()), { clave: 'sugerido', texto: 'Sugerido', aceptar: true, corregir: true, descartar: true });
  });
  test('calidad y precio siempre «Verificar» (decisión explícita), nunca entre las básicas', () => {
    const calidad = s({ id: 'c', campo: 'idCalidad' });
    const precio = s({ id: 'p', campo: 'precio', estadoIA: 'REVISAR' });
    assert.equal(L.estadoSugerencia(calidad).clave, 'verificar');
    assert.equal(L.estadoSugerencia(precio).clave, 'verificar');
    const nombre = s({ id: 'n', campo: 'nombre' });
    const material = s({ id: 'm' });
    assert.deepEqual(L.sugerenciasBasicas({ sugerencias: [calidad, precio, nombre, material] }).map((x) => x.id), ['n'], 'material también es sensible');
  });
  test('un campo con valor del Excel o del encargado nunca se reemplaza', () => {
    const e = L.estadoSugerencia(s({ campoOcupado: true }));
    assert.equal(e.clave, 'ocupado');
    assert.equal(e.aceptar, undefined);
  });
  test('revisada, desactualizada, descartada y sin catálogo', () => {
    assert.equal(L.estadoSugerencia(s({ decision: 'ACEPTADA', estadoRevision: 'ACEPTADA', aplicada: true })).clave, 'revisado');
    assert.equal(L.estadoSugerencia(s({ decision: 'ACEPTADA', estadoRevision: 'DESACTUALIZADA', aplicada: false })).clave, 'desactualizado');
    assert.equal(L.estadoSugerencia(s({ decision: 'DESCARTADA' })).retirar, true);
    assert.equal(L.estadoSugerencia(s({ valorSugerido: null, estadoIA: 'DESCARTADO', valorOriginal: 'Oricalco' })).clave, 'sinCatalogo');
    assert.equal(L.estadoSugerencia(s({ valorSugerido: null, estadoIA: 'NO_IDENTIFICADO' })), null);
  });
});
