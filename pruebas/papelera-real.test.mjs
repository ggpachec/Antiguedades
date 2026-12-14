/**
 * Papelera en MODO REAL contra un backend FALSO en memoria (fetch sustituido):
 * rutas, métodos, cuerpos con `version` y errores (409, 501, 403) sin fingir
 * éxito. Ninguna petición sale de este proceso.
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

const ID = '2bd16000-0000-4000-8000-000000000001';
const llamadas = [];
let rutas = {};
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(url);
  llamadas.push({ metodo: init.method, ruta: u.pathname, consulta: u.searchParams, init });
  const manejador = rutas[`${init.method} ${u.pathname}`];
  const r = manejador ? await manejador(u, init) : { estado: 404, cuerpo: { mensaje: 'Recurso no encontrado' } };
  const texto = r.cuerpo === undefined ? '' : JSON.stringify(r.cuerpo);
  return { status: r.estado ?? 200, ok: (r.estado ?? 200) < 300, headers: { get: () => null }, text: async () => texto };
};

let api;
before(async () => { api = await import('../js/servicios/api.js'); });
beforeEach(() => { llamadas.length = 0; rutas = {}; });
const ultima = () => llamadas.at(-1);

describe('modo real: papelera', () => {
  test('enviar a la papelera: DELETE /admin/piezas/:id con la versión en el cuerpo (o sin cuerpo)', async () => {
    rutas[`DELETE /api/admin/piezas/${ID}`] = () => ({ estado: 204 });
    assert.equal(await api.eliminarPieza(ID, 7), null);
    assert.deepEqual(JSON.parse(ultima().init.body), { version: 7 });
    assert.equal(ultima().init.credentials, 'include');
    await api.eliminarPieza(ID);
    assert.equal(ultima().init.body, undefined);
  });

  test('versión vieja al enviar: el 409 llega a la vista', async () => {
    rutas[`DELETE /api/admin/piezas/${ID}`] = () => ({ estado: 409, cuerpo: { mensaje: 'Otra persona modificó esta ficha.' } });
    await assert.rejects(api.eliminarPieza(ID, 1), (e) => e.estado === 409 && e.message === 'Otra persona modificó esta ficha.');
  });

  test('listado: GET /admin/papelera con búsqueda y paginación del servidor', async () => {
    rutas['GET /api/admin/papelera'] = () => ({ cuerpo: { elementos: [{ id: ID, tipo: 'moneda', estado: 'APROBADO', version: 4, eliminadoEn: '2026-12-14T10:00:00Z' }], total: 1, pagina: 1, porPagina: 25, totalPaginas: 1 } });
    const r = await api.listarPapelera({ q: 'sucre', pagina: 1, porPagina: 25 });
    assert.equal(r.total, 1);
    assert.equal(ultima().ruta, '/api/admin/papelera');
    assert.deepEqual([ultima().consulta.get('q'), ultima().consulta.get('porPagina')], ['sucre', '25']);
  });

  test('restaurar: POST /admin/papelera/:id/restaurar { version }', async () => {
    rutas[`POST /api/admin/papelera/${ID}/restaurar`] = (u, init) => ({ cuerpo: { id: ID, version: JSON.parse(init.body).version + 1, publicado: false } });
    const r = await api.restaurarPieza(ID, 4);
    assert.deepEqual(JSON.parse(ultima().init.body), { version: 4 });
    assert.deepEqual([r.id, r.version, r.publicado], [ID, 5, false]);
  });

  test('eliminar definitivamente: DELETE /admin/papelera/:id { version }; nunca la ruta del inventario', async () => {
    rutas[`DELETE /api/admin/papelera/${ID}`] = () => ({ cuerpo: { resultado: 'eliminada', id: ID, archivosEliminados: 3 } });
    const r = await api.eliminarDefinitivamente(ID, 4);
    assert.equal(r.resultado, 'eliminada');
    assert.equal(ultima().ruta, `/api/admin/papelera/${ID}`);
    assert.deepEqual(JSON.parse(ultima().init.body), { version: 4 });
  });

  test('sin la migración (501), con dependencias (409) o fallo de Storage (502): error, nunca éxito', async () => {
    for (const [estado, mensaje] of [[501, 'La eliminación definitiva todavía no está habilitada…'], [409, 'No se puede eliminar definitivamente porque tiene 1 solicitud(es)…'], [502, 'No se pudieron eliminar todas sus fotografías…']]) {
      rutas[`DELETE /api/admin/papelera/${ID}`] = () => ({ estado, cuerpo: { mensaje } });
      await assert.rejects(api.eliminarDefinitivamente(ID, 4), (e) => e.estado === estado && e.message === mensaje, String(estado));
    }
  });

  test('sin permiso (403, p. ej. CSRF u otro rol) o sesión vencida (401): la operación falla', async () => {
    rutas[`POST /api/admin/papelera/${ID}/restaurar`] = () => ({ estado: 403, cuerpo: { mensaje: 'Origen no permitido' } });
    await assert.rejects(api.restaurarPieza(ID, 1), (e) => e.estado === 403);
    rutas['GET /api/admin/papelera'] = () => ({ estado: 401, cuerpo: { mensaje: 'Sesión vencida' } });
    await assert.rejects(api.listarPapelera({}), (e) => e.estado === 401);
  });

  test('eliminada con limpieza pendiente: es un éxito (la ficha ya no existe) y lo dice', async () => {
    const { mensajeEliminada } = await import('../js/servicios/adaptadores.js');
    rutas[`DELETE /api/admin/papelera/${ID}`] = () => ({ cuerpo: { resultado: 'eliminada', id: ID, limpieza: 'pendiente', archivosPendientes: 2, archivosEliminados: 0 } });
    const r = await api.eliminarDefinitivamente(ID, 4);
    assert.equal(r.limpieza, 'pendiente');
    assert.match(mensajeEliminada(r), /se borrarán de Storage más tarde/);
    assert.equal(mensajeEliminada({ resultado: 'eliminada', limpieza: 'completa' }), 'Ficha eliminada definitivamente');
  });

  test('limpieza: GET para el resumen y POST para reintentar, sin cuerpo ni datos sensibles', async () => {
    rutas['GET /api/admin/papelera/limpieza'] = () => ({ cuerpo: { disponible: true, archivos: 2, anotaciones: 3, fichas: 1, conError: 1, desde: '2026-12-14T10:00:00Z' } });
    rutas['POST /api/admin/papelera/limpieza'] = () => ({ cuerpo: { disponible: true, archivos: 0, anotaciones: 0, procesadas: 3, completadas: 3, pendientes: 0 } });
    assert.equal((await api.resumenLimpieza()).archivos, 2);
    assert.equal(ultima().metodo, 'GET');
    assert.equal((await api.reintentarLimpieza()).anotaciones, 0);
    assert.deepEqual([ultima().metodo, ultima().ruta, ultima().init.credentials], ['POST', '/api/admin/papelera/limpieza', 'include']);
    rutas['POST /api/admin/papelera/limpieza'] = () => ({ estado: 403, cuerpo: { mensaje: 'Origen no permitido' } });
    await assert.rejects(api.reintentarLimpieza(), (e) => e.estado === 403);
  });

  test('el identificador viaja codificado en la ruta', async () => {
    rutas['POST /api/admin/papelera/..%2Fpiezas/restaurar'] = () => ({ cuerpo: {} });
    await api.restaurarPieza('../piezas', 1);
    assert.equal(ultima().ruta, '/api/admin/papelera/..%2Fpiezas/restaurar');
  });
});
