/**
 * Fase 7C: contrato HTTP de la catalogación asistida (fachada js/servicios/api.js
 * en MODO REAL) contra un backend FALSO en memoria (fetch sustituido). Ninguna
 * petición sale de este proceso; no hay Gemini ni claves en el navegador.
 */
import { test, describe, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const almacen = new Map();
const stub = (m) => ({ getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear() });
globalThis.window = globalThis;
const eventos = new EventTarget();
for (const k of ['addEventListener', 'removeEventListener', 'dispatchEvent']) globalThis[k] = eventos[k].bind(eventos);
globalThis.location = { search: '?modo=real', hostname: '127.0.0.1', protocol: 'http:', href: 'http://127.0.0.1:5500/?modo=real' };
globalThis.localStorage = stub(almacen);
globalThis.sessionStorage = stub(new Map());
if (!globalThis.CustomEvent) globalThis.CustomEvent = class extends Event { constructor(t, o) { super(t); this.detail = o?.detail; } };

const ID = '2bd16000-0000-4000-8000-000000000001';
const SOL = '3cd16000-0000-4000-8000-000000000002';
const llamadas = [];
let rutas = {};
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(url);
  llamadas.push({ metodo: init.method, ruta: u.pathname, init });
  const manejador = rutas[`${init.method} ${u.pathname}`];
  const r = manejador ? await manejador(u, init) : { estado: 404, cuerpo: { mensaje: 'Recurso no encontrado' } };
  const texto = r.cuerpo === undefined ? '' : JSON.stringify(r.cuerpo);
  return { status: r.estado ?? 200, ok: (r.estado ?? 200) < 300, headers: { get: (h) => (r.cabeceras ?? {})[h.toLowerCase()] ?? null }, text: async () => texto };
};

let api;
let apiHttp;
before(async () => {
  api = await import('../js/servicios/api.js');
  apiHttp = await import('../js/servicios/api-http.js');
});
beforeEach(() => { llamadas.length = 0; rutas = {}; });
const ultima = () => llamadas.at(-1);
const archivo = (nombre) => new File([new Uint8Array([0xff, 0xd8, 0xff])], nombre, { type: 'image/jpeg' });

describe('7C · disponibilidad', () => {
  test('GET /admin/catalogacion-ia/estado con la cookie de sesión', async () => {
    rutas['GET /api/admin/catalogacion-ia/estado'] = () => ({ cuerpo: { disponible: false, motivo: 'Sin configurar' } });
    const r = await api.estadoCatalogacionIA();
    assert.equal(r.disponible, false);
    assert.equal(ultima().init.credentials, 'include');
  });
});

describe('7C · análisis multipart', () => {
  test('foto1..foto3 y versión; sin «forzar» salvo que se pida; sin Content-Type manual', async () => {
    rutas[`POST /api/admin/piezas/${ID}/sugerencias-ia`] = () => ({ estado: 201, cuerpo: { solicitud: { id: SOL }, sugerencias: [] } });
    await api.analizarFotosIA(ID, 4, [archivo('a.jpg'), archivo('r.jpg')]);
    const fd = ultima().init.body;
    assert.ok(fd instanceof FormData);
    assert.deepEqual([...fd.keys()], ['foto1', 'foto2', 'version']);
    assert.equal(fd.get('version'), '4');
    assert.equal(fd.get('forzar'), null);
    assert.ok(!Object.keys(ultima().init.headers ?? {}).some((h) => h.toLowerCase() === 'content-type'));
    await api.analizarFotosIA(ID, 4, [archivo('a.jpg')], { forzar: true });
    assert.equal(ultima().init.body.get('forzar'), 'true');
  });
  test('nunca más de 3 fotos', async () => {
    rutas[`POST /api/admin/piezas/${ID}/sugerencias-ia`] = () => ({ estado: 201, cuerpo: {} });
    await api.analizarFotosIA(ID, 1, [1, 2, 3, 4].map((i) => archivo(`${i}.jpg`)));
    assert.deepEqual([...ultima().init.body.keys()].filter((k) => k.startsWith('foto')), ['foto1', 'foto2', 'foto3']);
  });
  test('el análisis tiene su propio tiempo de espera (más largo que el general)', () => {
    assert.ok(apiHttp.TIEMPO_ANALISIS_IA_MS >= 60000);
  });
  test('errores de la IA llegan a la vista con su código (sin respaldo simulado)', async () => {
    rutas[`POST /api/admin/piezas/${ID}/sugerencias-ia`] = () => ({ estado: 503, cuerpo: { mensaje: 'Servicio no disponible', detalle: { codigo: 'IA_CUOTA' } } });
    await assert.rejects(api.analizarFotosIA(ID, 1, [archivo('a.jpg')]), (e) => e.estado === 503 && e.detalle?.codigo === 'IA_CUOTA');
    rutas[`POST /api/admin/piezas/${ID}/sugerencias-ia`] = () => ({ estado: 429, cabeceras: { 'retry-after': '120' }, cuerpo: { mensaje: 'Demasiadas solicitudes' } });
    await assert.rejects(api.analizarFotosIA(ID, 1, [archivo('a.jpg')]), (e) => e.estado === 429);
  });
  test('cancelar el análisis aborta la petición', async () => {
    rutas[`POST /api/admin/piezas/${ID}/sugerencias-ia`] = (u, init) => new Promise((_, rechazar) => {
      init.signal.addEventListener('abort', () => rechazar(Object.assign(new Error('abort'), { name: 'AbortError' })));
    });
    const control = new AbortController();
    const p = api.analizarFotosIA(ID, 1, [archivo('a.jpg')], { senal: control.signal });
    control.abort();
    await assert.rejects(p, (e) => e.tipo === 'cancelada');
  });
});

describe('7C · consultas y decisiones', () => {
  test('listar y obtener análisis anteriores (reapertura, sin consultar a la IA)', async () => {
    rutas[`GET /api/admin/piezas/${ID}/sugerencias-ia`] = () => ({ cuerpo: { elementos: [{ id: SOL, estado: 'COMPLETADA' }] } });
    rutas[`GET /api/admin/piezas/${ID}/sugerencias-ia/${SOL}`] = () => ({ cuerpo: { solicitud: { id: SOL }, sugerencias: [] } });
    assert.equal((await api.listarAnalisisIA(ID)).elementos.length, 1);
    assert.equal((await api.obtenerAnalisisIA(ID, SOL)).solicitud.id, SOL);
    assert.ok(llamadas.every((l) => l.metodo === 'GET'));
  });
  test('decisiones: un POST con versión y la lista agrupada', async () => {
    rutas[`POST /api/admin/piezas/${ID}/sugerencias-ia/${SOL}/decisiones`] = (u, init) => ({ cuerpo: { ...JSON.parse(init.body), ficha: { id: ID, version: 6 } } });
    const decisiones = [{ idSugerencia: 'a', decision: 'ACEPTADA' }, { idSugerencia: 'b', decision: 'CORREGIDA', valor: 1979, sobrescribir: true }];
    const r = await api.decidirSugerenciasIA(ID, SOL, 5, decisiones);
    assert.deepEqual(JSON.parse(ultima().init.body), { version: 5, decisiones });
    assert.equal(r.ficha.version, 6);
    assert.equal(llamadas.length, 1);
  });
  test('conflicto 409 en decisiones: el error conserva el detalle por campo', async () => {
    rutas[`POST /api/admin/piezas/${ID}/sugerencias-ia/${SOL}/decisiones`] = () => ({ estado: 409, cuerpo: { mensaje: 'Hay campos que ya tienen un valor.', detalle: { denominacion: 'Ya tiene un valor.' } } });
    await assert.rejects(api.decidirSugerenciasIA(ID, SOL, 5, []), (e) => e.estado === 409 && Boolean(e.detalle.denominacion));
  });
  test('los ids se codifican: un id malicioso no sale de la ruta de la ficha', async () => {
    await assert.rejects(api.obtenerAnalisisIA('../../otra', SOL));
    assert.equal(ultima().ruta, `/api/admin/piezas/..%2F..%2Fotra/sugerencias-ia/${SOL}`);
  });
});
