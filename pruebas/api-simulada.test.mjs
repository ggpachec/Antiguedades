/**
 * Fachada en MODO SIMULADO: la demostración sigue funcionando igual y gana
 * la etiqueta «Nuevo», el orden de novedades (antes de paginar) y los
 * filtros nuevos. Los datos de ejemplo se leen de data/semilla.json.
 */
import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const almacen = new Map();
const stub = (m) => ({ getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear() });
globalThis.window = globalThis;
globalThis.location = { search: '', hostname: 'usuario.github.io', protocol: 'https:', href: 'https://usuario.github.io/Antiguedades/' };
globalThis.localStorage = stub(almacen);
globalThis.sessionStorage = stub(new Map());

// Semilla con fechas de ingreso controladas: dos piezas «nuevas» y el resto antiguas.
const semilla = JSON.parse(await readFile(new URL('../data/semilla.json', import.meta.url), 'utf8'));
const hoy = new Date();
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const publicadas = semilla.piezas.filter((p) => p.estado === 'PUBLICADA' && p.publicacion?.activo);
const nuevas = publicadas.slice(-2).map((p) => p.id);
for (const p of semilla.piezas) p.fechaIngreso = nuevas.includes(p.id) ? iso(hoy) : '2020-01-15';
let peticionesRed = 0;
globalThis.fetch = async (url) => {
  if (String(url) !== 'data/semilla.json') { peticionesRed += 1; throw new Error(`petición inesperada: ${url}`); }
  return { json: async () => structuredClone(semilla) };
};

let api;
before(async () => { api = await import('../js/servicios/api.js'); });

describe('modo simulado (demostración)', () => {
  test('es el modo por defecto y no intenta hablar con el backend', async () => {
    assert.equal(api.MODO, 'simulado');
    const r = await api.listarPiezasPublicas({ orden: 'recientes' });
    assert.equal(r.items.length, publicadas.length, 'sin porPagina: todas (lo usa la página de inicio)');
    assert.ok(r.facetas, 'la demostración conserva sus conteos');
    assert.equal(peticionesRed, 0);
  });
  test('«Nuevo» según la fecha de ingreso y «novedades» primero, ordenado ANTES de paginar', async () => {
    const p1 = await api.listarPiezasPublicas({ orden: 'novedades', porPagina: 2, pagina: 1 });
    assert.deepEqual(p1.items.map((p) => p.id).sort(), [...nuevas].sort(), 'las nuevas quedan en la primera página aunque se publicaran antes');
    assert.ok(p1.items.every((p) => p.nuevo));
    const p2 = await api.listarPiezasPublicas({ orden: 'novedades', porPagina: 2, pagina: 2 });
    assert.ok(p2.items.every((p) => !p.nuevo));
    assert.equal(p1.totalPaginas, Math.ceil(publicadas.length / 2));
  });
  test('filtros por categoría: emisor y tipo de medalla no devuelven piezas sin esos datos; encapsuladas = graduadas', async () => {
    assert.equal((await api.listarPiezasPublicas({ emisor: ['BANCO_PRIVADO'] })).total, 0);
    assert.equal((await api.listarPiezasPublicas({ tipoMedalla: ['DEPORTIVAS'] })).total, 0);
    const graduadas = (await api.listarPiezasPublicas({ graduada: true })).total;
    assert.equal((await api.listarPiezasPublicas({ calidad: ['encapsuladas'] })).total, graduadas);
  });
  test('las funciones exclusivas del modo real no inventan datos en la demostración', async () => {
    await assert.rejects(api.catalogosAdmin(), /modo real/);
    await assert.rejects(api.listarInventarioPagina({}), /modo real/);
  });
  test('7C: la catalogación con IA del formulario real no existe en la demostración (sin sugerencias inventadas)', async () => {
    await assert.rejects(api.estadoCatalogacionIA(), /modo real/);
    await assert.rejects(api.analizarFotosIA('x', 1, []), /modo real/);
    await assert.rejects(api.listarAnalisisIA('x'), /modo real/);
    await assert.rejects(api.obtenerAnalisisIA('x', 'y'), /modo real/);
    await assert.rejects(api.decidirSugerenciasIA('x', 'y', 1, []), /modo real/);
  });
});
