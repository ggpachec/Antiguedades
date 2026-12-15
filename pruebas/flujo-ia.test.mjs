/**
 * Fase 7C: coordinación de peticiones del formulario real con la IA
 * (js/admin/flujo-ia.js) contra un DOBLE de la fachada de datos. Comprueba el
 * borrador automático único (doble clic, reintentos, creación ambigua), el
 * orden y las versiones del guardado, la autorización de reemplazos y los
 * fallos parciales. Sin red, sin Gemini y sin Supabase.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { crearFlujoIA, coincideBorrador, textoGuardadoParcial, MENSAJE_BORRADOR_DUDOSO } from '../js/admin/flujo-ia.js';
import * as IA from '../js/admin/catalogacion-ia.js';

const AHORA = Date.parse('2026-12-14T10:00:00Z');
const conexion = () => Object.assign(new Error('Sin conexión con el servidor.'), { estado: 0, tipo: 'conexion' });
const http = (estado, detalle, message = 'Error') => Object.assign(new Error(message), { estado, detalle, tipo: estado === 409 ? 'conflicto' : 'validacion' });

/** Doble de la fachada con un inventario en memoria y registro de llamadas. */
function falsa({ perderCreacion = 0, fallar = {} } = {}) {
  const fichas = new Map();
  const llamadas = [];
  let sec = 0;
  const reg = (nombre, args) => { llamadas.push({ nombre, args }); const f = fallar[nombre]; if (f) { const e = typeof f === 'function' ? f() : f; if (e) throw e; } };
  const api = {
    async crearPieza(cuerpo) {
      reg('crearPieza', [cuerpo]);
      sec += 1;
      const ficha = { id: `ficha-${sec}`, version: 1, estado: 'BORRADOR', tipo: cuerpo.tipo, nombre: cuerpo.nombre ?? null, denominacion: cuerpo.denominacion ?? null, anioInicio: cuerpo.anioInicio ?? null, anioFin: null, precio: null, era: 'DC', paises: (cuerpo.paises ?? []).map((id) => ({ id })), actualizadoEn: new Date(AHORA + 1000).toISOString(), fotos: [] };
      fichas.set(ficha.id, ficha);
      if (perderCreacion > 0) { perderCreacion -= 1; throw conexion(); } // el servidor la creó; la respuesta se perdió
      return { ...ficha };
    },
    async obtenerPieza(id) { reg('obtenerPieza', [id]); return { ...fichas.get(id) }; },
    async listarInventarioPagina(filtros) {
      reg('listarInventarioPagina', [filtros]);
      return { elementos: [...fichas.values()].filter((f) => f.estado === filtros.estado && f.tipo === filtros.tipo).reverse() };
    },
    async actualizarPieza(id, cuerpo) {
      reg('actualizarPieza', [id, cuerpo]);
      const f = fichas.get(id);
      if (cuerpo.version !== f.version) throw http(409, { version: 'La ficha cambió.' });
      Object.assign(f, cuerpo, { version: f.version + 1 });
      return { ...f };
    },
    async decidirSugerenciasIA(id, idSolicitud, version, decisiones) {
      reg('decidirSugerenciasIA', [id, idSolicitud, version, decisiones]);
      const f = fichas.get(id);
      if (version !== f.version) throw http(409, { version: 'La ficha cambió.' });
      if (api.camposConValor?.length) {
        const sin = decisiones.filter((d) => d.decision !== 'DESCARTADA' && !d.sobrescribir && api.camposConValor.includes(d.campo ?? api.campoDe(d.idSugerencia)));
        if (sin.length) throw http(409, Object.fromEntries(sin.map((d) => [api.campoDe(d.idSugerencia), 'Ya tiene un valor.'])), 'Hay campos que ya tienen un valor.');
      }
      // Como el backend: ACEPTADA/CORREGIDA escriben el valor en la ficha en la misma operación.
      for (const d of decisiones) {
        const [campo, sugerido] = VALORES_SUGERIDOS[d.idSugerencia] ?? [];
        if (campo && d.decision !== 'DESCARTADA') f[campo] = d.decision === 'CORREGIDA' ? d.valor : sugerido;
      }
      f.version += 1;
      return { solicitud: { id: idSolicitud }, sugerencias: [], ficha: { ...f } };
    },
    async subirFotos(id, version, fotos) {
      reg('subirFotos', [id, version, fotos]);
      const f = fichas.get(id);
      if (version !== f.version) throw http(409, { version: 'La ficha cambió.' });
      f.version += 1; f.fotos = Object.keys(fotos);
      return { ...f };
    },
    async retirarFoto(id, idImagen, version) { reg('retirarFoto', [id, idImagen, version]); const f = fichas.get(id); f.version += 1; return { ...f }; },
    async aprobarPieza(id, version) {
      reg('aprobarPieza', [id, version]);
      const f = fichas.get(id);
      if (version !== f.version) throw http(409, { version: 'La ficha cambió.' });
      f.estado = 'APROBADO'; f.version += 1;
      return { ...f };
    },
    async listarAnalisisIA(id) { reg('listarAnalisisIA', [id]); return { elementos: [{ id: 's-fallida', estado: 'FALLIDA' }, { id: 's-ok', estado: 'COMPLETADA' }, { id: 's-vieja', estado: 'COMPLETADA' }] }; },
    async obtenerAnalisisIA(id, idSol) { reg('obtenerAnalisisIA', [id, idSol]); return { solicitud: { id: idSol } }; },
    async analizarFotosIA() { reg('analizarFotosIA', []); throw new Error('no debería consultarse a la IA'); },
    campoDe: () => null,
  };
  const cuenta = (nombre) => llamadas.filter((l) => l.nombre === nombre).length;
  return { api, llamadas, fichas, cuenta };
}
const cuerpoBase = { tipo: 'moneda', nombre: 'Prueba', paises: [] };
const VALORES_SUGERIDOS = { 's-den': ['denominacion', '1 sucre'], 's-anio': ['anioInicio', 1978] };
const flujoCon = (f, extra = {}) => crearFlujoIA({ api: f.api, ahora: () => AHORA, ...extra });

describe('7C · borrador automático único', () => {
  test('doble clic: dos llamadas simultáneas crean UNA sola ficha', async () => {
    const f = falsa();
    const flujo = flujoCon(f);
    const [a, b] = await Promise.all([flujo.asegurarBorrador(cuerpoBase), flujo.asegurarBorrador(cuerpoBase)]);
    assert.equal(f.cuenta('crearPieza'), 1);
    assert.equal(a.ficha.id, b.ficha.id);
    assert.equal(a.recuperada, false);
  });
  test('el servidor rechaza la creación (validación): no se reconcilia y se puede reintentar', async () => {
    let veces = 1;
    const f = falsa({ fallar: { crearPieza: () => (veces-- > 0 ? http(422, { denominacion: 'Requerida' }) : null) } });
    const flujo = flujoCon(f);
    await assert.rejects(flujo.asegurarBorrador(cuerpoBase), /Error/);
    assert.equal(f.cuenta('listarInventarioPagina'), 0);
    assert.equal(flujo.hayDuda, false);
    const r = await flujo.asegurarBorrador(cuerpoBase);
    assert.ok(r.ficha.id);
  });
  test('respuesta perdida (creación ambigua): se reconcilia y se recupera el borrador sin crear otro', async () => {
    const f = falsa({ perderCreacion: 1 });
    const flujo = flujoCon(f);
    const r = await flujo.asegurarBorrador(cuerpoBase);
    assert.equal(r.recuperada, true);
    assert.equal(f.cuenta('crearPieza'), 1);
    assert.equal(f.fichas.size, 1);
    assert.deepEqual(f.llamadas.find((l) => l.nombre === 'listarInventarioPagina').args[0], { estado: 'BORRADOR', tipo: 'moneda', orden: 'creacion', porPagina: 10 });
  });
  test('sin conexión y la reconciliación tampoco responde: la duda se conserva y el reintento comprueba antes de crear', async () => {
    let caido = true;
    const f = falsa({ perderCreacion: 1, fallar: { listarInventarioPagina: () => (caido ? conexion() : null) } });
    const flujo = flujoCon(f);
    await assert.rejects(flujo.asegurarBorrador(cuerpoBase), /conexión/);
    assert.equal(flujo.hayDuda, true);
    caido = false;
    const r = await flujo.asegurarBorrador(cuerpoBase);
    assert.equal(r.recuperada, true);
    assert.equal(f.cuenta('crearPieza'), 1, 'el reintento no duplicó la ficha');
  });
  test('varios borradores recientes iguales: no se adivina ni se crea otro', async () => {
    const f = falsa({ perderCreacion: 2 });
    const flujo = flujoCon(f);
    await f.api.crearPieza(cuerpoBase).catch(() => {}); // otro borrador idéntico y reciente (respuesta perdida también)
    await assert.rejects(flujo.asegurarBorrador(cuerpoBase), /conexión/);
    await assert.rejects(flujo.asegurarBorrador(cuerpoBase), (e) => e.tipo === 'borradorDudoso' && e.message === MENSAJE_BORRADOR_DUDOSO);
    assert.equal(f.fichas.size, 2);
  });
  test('coincideBorrador(): mismo tipo, versión 1, reciente y mismos datos principales', () => {
    const el = { estado: 'BORRADOR', tipo: 'moneda', version: 1, actualizadoEn: '2026-12-14T10:00:01Z', nombre: 'Prueba', denominacion: null, anioInicio: null, anioFin: null, precio: null, era: 'DC', paises: [{ id: 1 }] };
    const c = { tipo: 'moneda', nombre: 'Prueba', paises: [1] };
    assert.equal(coincideBorrador(el, c, AHORA - 1000), true);
    assert.equal(coincideBorrador({ ...el, version: 2 }, c, AHORA - 1000), false, 'ya editado: no es el recién creado');
    assert.equal(coincideBorrador(el, c, AHORA + 60000), false, 'anterior al intento');
    assert.equal(coincideBorrador(el, { ...c, nombre: 'Otra' }, AHORA - 1000), false);
    assert.equal(coincideBorrador({ ...el, eliminadoEn: '2026-12-14T10:00:02Z' }, c, AHORA - 1000), false);
  });
});

/* ---------- Guardado coordinado ---------- */
function analisis(idPieza) {
  const s = (id, campo, valorSugerido, extra = {}) => ({ id, campo, atributo: campo, valorSugerido, valorOriginal: valorSugerido, estadoIA: 'SUGERIDO', decision: 'PENDIENTE', ...extra });
  return {
    solicitud: { id: 'sol-1', estado: 'COMPLETADA' }, resultado: { resultado: 'IDENTIFICADA' }, articulo: { id: idPieza, version: 1 },
    sugerencias: [s('s-den', 'denominacion', '1 sucre'), s('s-anio', 'anioInicio', 1978), s('s-cal', 'idCalidad', 5, { estadoIA: 'REVISAR' })],
    sugerenciasPorCampo: { denominacion: '1 sucre', anioInicio: 1978 },
  };
}
const valores = (extra = {}) => ({ tipo: 'moneda', nombre: 'Prueba', paises: [], denominacion: '', anioInicio: '', idCalidad: '', ...extra });

describe('7C · guardado: ficha → decisiones → fotos → aprobar', () => {
  test('ficha nueva: cada paso usa la versión que devolvió el anterior', async () => {
    const f = falsa();
    const flujo = flujoCon(f);
    const r = await flujo.guardarFicha({ ficha: null, valores: valores(), ia: IA.estadoInicialIA(), fotosNuevas: { 1: { name: 'a.jpg' } }, aprobar: true });
    assert.equal(r.ok, true);
    assert.deepEqual(f.llamadas.map((l) => l.nombre), ['crearPieza', 'subirFotos', 'aprobarPieza']);
    assert.equal(f.llamadas[1].args[1], 1);
    assert.equal(f.llamadas[2].args[1], 2);
    assert.equal(r.aprobada, true);
  });
  test('borrador con decisiones: PUT sin rellenos ni campos decididos, luego decisiones con la versión nueva', async () => {
    const f = falsa();
    const flujo = flujoCon(f);
    const { ficha } = await flujo.asegurarBorrador({ tipo: 'moneda', nombre: 'Prueba' });
    let { ia, valores: v } = IA.aplicarAnalisis(IA.estadoInicialIA(), valores(), analisis(ficha.id), { tipo: 'moneda', catalogos: {} });
    ia = IA.confirmar(ia, 's-den', v.denominacion).ia; // ACEPTADA
    v = { ...v, nombre: 'Prueba editada' };             // cambio manual
    const r = await flujo.guardarFicha({ ficha, valores: IA.valoresSinRellenos(v, ia), ia });
    assert.equal(r.ok, true, r.error?.message);
    const put = f.llamadas.find((l) => l.nombre === 'actualizarPieza').args[1];
    assert.equal(put.nombre, 'Prueba editada');
    assert.ok(!('denominacion' in put), 'la denominación la escribe el endpoint de decisiones');
    assert.ok(!('anioInicio' in put), 'el relleno sin confirmar no se envía');
    const dec = f.llamadas.find((l) => l.nombre === 'decidirSugerenciasIA').args;
    assert.equal(dec[2], 2, 'versión devuelta por el PUT');
    assert.deepEqual(dec[3], [{ idSugerencia: 's-den', decision: 'ACEPTADA' }]);
    assert.deepEqual(Object.keys(r.ia.locales), [], 'las decisiones confirmadas por el servidor dejan de ser locales');
    assert.equal(r.ficha.version, 3);
  });
  test('sin cambios manuales no hay PUT; sin decisiones no se llama al endpoint de decisiones', async () => {
    const f = falsa();
    const flujo = flujoCon(f);
    const { ficha } = await flujo.asegurarBorrador({ tipo: 'moneda', nombre: 'Prueba' });
    const r = await flujo.guardarFicha({ ficha, valores: valores(), ia: IA.estadoInicialIA() });
    assert.equal(r.ok, true);
    assert.equal(f.cuenta('actualizarPieza'), 0);
    assert.equal(f.cuenta('decidirSugerenciasIA'), 0);
  });
  test('borrador incompleto con sugerencias pendientes se puede guardar', async () => {
    const f = falsa();
    const flujo = flujoCon(f);
    const { ficha } = await flujo.asegurarBorrador({ tipo: 'moneda', nombre: 'Prueba' });
    const { ia, valores: v } = IA.aplicarAnalisis(IA.estadoInicialIA(), valores(), analisis(ficha.id), { tipo: 'moneda', catalogos: {} });
    const r = await flujo.guardarFicha({ ficha, valores: IA.valoresSinRellenos({ ...v, nombre: 'Otro' }, ia), ia });
    assert.equal(r.ok, true);
    assert.equal(f.fichas.get(ficha.id).denominacion, null, 'lo sugerido no se guardó');
  });
});

describe('7C · reemplazos autorizados y conflictos', () => {
  async function preparar({ autoriza }) {
    const f = falsa();
    const flujo = flujoCon(f);
    const { ficha } = await flujo.asegurarBorrador({ tipo: 'moneda', nombre: 'Prueba' });
    f.api.camposConValor = ['denominacion'];
    f.api.campoDe = (id) => ({ 's-den': 'denominacion', 's-anio': 'anioInicio' })[id];
    let ia = { ...IA.estadoInicialIA(), detalle: analisis(ficha.id) };
    ia = IA.confirmar(ia, 's-den', '1 sucre').ia;
    const preguntas = [];
    const r = await flujo.guardarFicha({ ficha, valores: valores({ denominacion: '1 sucre' }), ia, autorizar: async (campos) => { preguntas.push(campos); return autoriza; } });
    return { f, r, preguntas };
  }
  test('409 «campos con valor»: se pregunta; sin autorización no se reemplaza nada', async () => {
    const { f, r, preguntas } = await preparar({ autoriza: false });
    assert.deepEqual(preguntas, [['denominacion']]);
    assert.equal(r.ok, false);
    assert.equal(r.paso, 'decisiones');
    assert.equal(r.error.tipo, 'sinAutorizacion');
    assert.equal(f.cuenta('decidirSugerenciasIA'), 1);
    assert.ok(r.ia.locales['s-den'], 'la decisión local se conserva para reintentar');
  });
  test('con autorización se reenvía con sobrescribir solo en esos campos', async () => {
    const { f, r } = await preparar({ autoriza: true });
    assert.equal(r.ok, true, r.error?.message);
    const segunda = f.llamadas.filter((l) => l.nombre === 'decidirSugerenciasIA')[1].args[3];
    assert.deepEqual(segunda, [{ idSugerencia: 's-den', decision: 'ACEPTADA', sobrescribir: true }]);
  });
  test('conflicto de versión en las decisiones: no se toma como reemplazo ni se pregunta', async () => {
    const f = falsa();
    const flujo = flujoCon(f);
    const { ficha } = await flujo.asegurarBorrador({ tipo: 'moneda', nombre: 'Prueba' });
    f.fichas.get(ficha.id).version = 7; // otra ventana la modificó
    let ia = { ...IA.estadoInicialIA(), detalle: analisis(ficha.id) };
    ia = IA.confirmar(ia, 's-den', '1 sucre').ia;
    let preguntado = false;
    const r = await flujo.guardarFicha({ ficha, valores: valores({ denominacion: '1 sucre' }), ia, autorizar: async () => { preguntado = true; return true; } });
    assert.equal(r.ok, false);
    assert.equal(r.error.estado, 409);
    assert.equal(preguntado, false);
    assert.ok(r.ia.locales['s-den'], 'no se pierde la decisión local');
  });
});

describe('7C · fallos parciales', () => {
  test('falla la subida de fotos: se informa qué se guardó y el reintento no duplica la ficha ni las decisiones', async () => {
    let falla = true;
    const f = falsa({ fallar: { subirFotos: () => (falla ? Object.assign(new Error('No se pudo subir la imagen.'), { estado: 502 }) : null) } });
    const flujo = flujoCon(f);
    const { ficha } = await flujo.asegurarBorrador({ tipo: 'moneda', nombre: 'Prueba' });
    let ia = { ...IA.estadoInicialIA(), detalle: analisis(ficha.id) };
    ia = IA.confirmar(ia, 's-den', '1 sucre').ia;
    const r1 = await flujo.guardarFicha({ ficha, valores: valores({ denominacion: '1 sucre' }), ia, fotosNuevas: { 1: { name: 'a.jpg' } } });
    assert.equal(r1.ok, false);
    assert.equal(r1.paso, 'fotos');
    const texto = textoGuardadoParcial(r1);
    assert.match(texto, /Las fotos no se pudieron guardar/);
    assert.match(texto, /1 decisión de la IA/);
    assert.match(texto, /Lo pendiente se conserva/);
    falla = false;
    const r2 = await flujo.guardarFicha({ ficha: r1.ficha, valores: valores({ denominacion: '1 sucre' }), ia: r1.ia, fotosNuevas: { 1: { name: 'a.jpg' } } });
    assert.equal(r2.ok, true, r2.error?.message);
    assert.equal(f.cuenta('crearPieza'), 1);
    assert.equal(f.cuenta('decidirSugerenciasIA'), 1, 'las decisiones ya guardadas no se reenvían');
    assert.equal(f.llamadas.filter((l) => l.nombre === 'subirFotos').at(-1).args[1], r1.ficha.version);
  });
  test('falla la aprobación: la ficha y las fotos quedan guardadas', async () => {
    const f = falsa({ fallar: { aprobarPieza: http(422, { precio: 'Requerido para aprobar.' }, 'Faltan datos para aprobar.') } });
    const r = await flujoCon(f).guardarFicha({ ficha: null, valores: valores(), ia: IA.estadoInicialIA(), fotosNuevas: { 1: { name: 'a.jpg' } }, aprobar: true });
    assert.equal(r.ok, false);
    assert.equal(r.paso, 'aprobar');
    assert.equal(r.fotosSubidas, true);
    assert.match(textoGuardadoParcial(r), /no se aprobó/);
  });
});

describe('7C · reapertura', () => {
  test('carga el análisis COMPLETADO más reciente sin consultar a la IA', async () => {
    const f = falsa();
    const d = await flujoCon(f).cargarAnterior('ficha-x');
    assert.equal(d.solicitud.id, 's-ok');
    assert.equal(f.cuenta('analizarFotosIA'), 0);
  });
});
