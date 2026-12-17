/**
 * Corrección del tipo de pieza (correcciones de la fase 9): ayudas del
 * formulario real, llamada a la API (fetch sustituido, ninguna petición sale
 * del proceso), sugerencias de la IA que dejan de corresponder y visualización
 * según el tipo vigente (billete rectangular, moneda en disco).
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

const PIEZA = '7a1c0000-0000-4000-8000-000000000050';
const llamadas = [];
let rutas = {};
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(url);
  llamadas.push({ metodo: init.method, ruta: u.pathname, init });
  const manejador = rutas[`${init.method} ${u.pathname}`];
  const r = manejador ? await manejador(u, init) : { estado: 404, cuerpo: { mensaje: 'Recurso no encontrado' } };
  const texto = r.cuerpo === undefined ? '' : JSON.stringify(r.cuerpo);
  return { status: r.estado ?? 200, ok: (r.estado ?? 200) < 300, headers: { get: () => null }, text: async () => texto };
};

let api; let T; let IA; let A; let V; let C;
before(async () => {
  api = await import('../js/servicios/api.js');
  T = await import('../js/admin/cambio-tipo.js');
  IA = await import('../js/admin/catalogacion-ia.js');
  A = await import('../js/servicios/adaptadores.js');
  V = await import('../js/galeria/visor-pieza.js');
  C = await import('../js/ui/componentes.js');
});
beforeEach(() => { llamadas.length = 0; rutas = {}; });

/** Ficha del backend: el billete de 50 pesos registrado como moneda. */
const fichaMoneda = (extra = {}) => ({
  id: PIEZA, tipo: 'moneda', version: 4, estado: 'APROBADO', codigoInventario: 'MO-ARG-1935-001',
  denominacion: '50 pesos', anioInicio: 1935, anioFin: 1940, era: 'DC', tipoEmision: 'CIRCULANTE', pesoGramos: '8.5000', fineza: '0.900',
  idMaterial: 1, idCalidad: 1, precio: '45.00', fechaIngreso: '2026-12-01', tematicas: [], paisesVarios: false,
  paises: [{ id: 7, codigo: 'ARG', nombre: 'Argentina' }], existencias: [{ idUbicacion: 1, cantidad: 2 }, { idUbicacion: 2, cantidad: 1 }],
  fotos: [{ id: 'f1', orden: 1 }, { id: 'f2', orden: 2 }], ...extra,
});

describe('formulario: campos según el tipo', () => {
  test('moneda → billete: se informan y quitan solo los campos que el billete no tiene', () => {
    const v = A.fichaAValores(fichaMoneda());
    assert.deepEqual(T.camposIncompatibles(v, 'billete'), ['anioFin', 'tipoEmision', 'pesoGramos', 'fineza']);
    const limpio = T.limpiarIncompatibles(v, 'billete');
    assert.equal(limpio.tipo, 'billete');
    for (const k of ['anioFin', 'tipoEmision', 'pesoGramos', 'fineza']) assert.equal(limpio[k], '', k);
    for (const k of ['denominacion', 'anioInicio', 'precio', 'idMaterial']) assert.equal(limpio[k], v[k], k);
    assert.deepEqual(limpio.existencias, v.existencias);
    assert.deepEqual(limpio.paises, [7]);
    assert.deepEqual(T.camposIncompatibles(limpio, 'billete'), []);
  });

  test('tras corregir en el servidor: mandan los valores guardados y se conservan los cambios locales compatibles', () => {
    const antes = fichaMoneda({ estado: 'BORRADOR', codigoInventario: null });
    const locales = { ...A.fichaAValores(antes), descripcion: 'Retrato de Belgrano', pesoGramos: '9', existencias: [{ idUbicacion: 1, cantidad: 5 }] };
    const despues = fichaMoneda({ tipo: 'billete', version: 5, estado: 'BORRADOR', codigoInventario: null, anioFin: null, tipoEmision: null, pesoGramos: null, fineza: null, idMaterial: null });
    const v = T.fusionarTrasCambio(locales, antes, despues);
    assert.equal(v.tipo, 'billete');
    assert.equal(v.descripcion, 'Retrato de Belgrano', 'cambio local compatible: se conserva');
    assert.equal(v.pesoGramos, '', 'cambio local incompatible: no vuelve');
    assert.equal(v.idMaterial, '', 'el material retirado por el servidor no reaparece');
    assert.deepEqual(v.existencias, [{ idUbicacion: 1, cantidad: 5 }]);
    assert.deepEqual(A.valoresAPayload(v, { original: despues }), { descripcion: 'Retrato de Belgrano', existencias: [{ idUbicacion: 1, cantidad: 5 }], version: 5 });
  });
});

describe('confirmación y aviso', () => {
  const vista = {
    aplicado: false, tipoAnterior: 'moneda', tipoNuevo: 'billete', estadoAnterior: 'APROBADO', codigoAnterior: 'MO-ARG-1935-001',
    volveraABorrador: true, publicacionPausada: true, promocionesVigentes: 1,
    retirar: { pesoGramos: '8.5000', fineza: '0.900' }, sugerenciasIA: { sinEfecto: 3, confirmacionesSinEfecto: 1 },
    conserva: { fotos: true, existencias: 3, ubicaciones: 2, paises: 1, precio: '45.00' },
  };
  const nombreTipo = (t) => ({ moneda: 'Moneda', billete: 'Billete' }[t]);

  test('el diálogo informa qué se retira, que vuelve a borrador, que se pausa la publicación y lo de la IA', () => {
    const html = T.resumenCambioHTML(vista, { nombreTipo, locales: ['anioFin'] });
    assert.match(html, /de <strong>Moneda<\/strong> a <strong>Billete<\/strong>/);
    assert.match(html, /3 en 2 ubicaciones/);
    assert.match(html, /<strong>Peso \(g\)<\/strong>: 8\.5000/);
    assert.match(html, /<strong>Fineza<\/strong>/);
    assert.match(html, /Año final/, 'valores sin guardar que se quitan');
    assert.match(html, /código MO-ARG-1935-001/);
    assert.match(html, /volverá a <strong>borrador<\/strong>/);
    assert.match(html, /se <strong>pausará<\/strong>/);
    assert.match(html, /1 vigente\) se conservan/);
    assert.match(html, /3 sugerencias de la IA \(1 ya confirmada\)/);
    assert.match(html, /No se hará ninguna consulta nueva a la IA/);
  });

  test('borrador sin nada que retirar: sin avisos de aprobación ni publicación', () => {
    const html = T.resumenCambioHTML({ ...vista, retirar: {}, volveraABorrador: false, publicacionPausada: false, sugerenciasIA: { sinEfecto: 0 } }, { nombreTipo });
    assert.match(html, /No hay datos guardados que retirar/);
    assert.doesNotMatch(html, /borrador<\/strong>|pausará|sugerencias de la IA/);
  });

  test('texto tras aplicar', () => {
    const t = T.textoResultadoCambio({ ...vista, aplicado: true }, { nombreTipo });
    assert.match(t, /^Tipo corregido a Billete\. Se retiraron: Peso \(g\), Fineza\./);
    assert.match(t, /volvió a borrador/);
    assert.match(t, /reactívala en Publicaciones/);
  });

  test('el contenido del diálogo se escapa', () => {
    const html = T.resumenCambioHTML({ ...vista, retirar: { denominacion: '<img src=x onerror=alert(1)>' } }, { nombreTipo });
    assert.doesNotMatch(html, /<img/);
  });
});

describe('API: POST /api/admin/piezas/:id/tipo', () => {
  test('vista previa y confirmación con la versión vigente', async () => {
    const cuerpos = [];
    rutas[`POST /api/admin/piezas/${PIEZA}/tipo`] = (u, init) => {
      const b = JSON.parse(init.body);
      cuerpos.push(b);
      return { cuerpo: b.confirmar ? { aplicado: true, tipoNuevo: 'billete', ficha: fichaMoneda({ tipo: 'billete', version: 5 }) } : { aplicado: false, tipoNuevo: 'billete' } };
    };
    assert.equal((await api.corregirTipoPieza(PIEZA, { tipo: 'billete', version: 4 })).aplicado, false);
    const r = await api.corregirTipoPieza(PIEZA, { tipo: 'billete', version: 4, confirmar: true });
    assert.equal(r.ficha.tipo, 'billete');
    assert.deepEqual(cuerpos, [{ tipo: 'billete', version: 4, confirmar: false }, { tipo: 'billete', version: 4, confirmar: true }]);
    assert.equal(llamadas[0].init.credentials, 'include');
  });

  test('errores del backend llegan como ErrorApi (bloqueo 422, versión 409, sin 007: 501)', async () => {
    rutas[`POST /api/admin/piezas/${PIEZA}/tipo`] = () => ({ estado: 422, cuerpo: { mensaje: 'Antes de cambiar el tipo hay que corregir algunos datos.', detalle: { paises: 'Una pieza individual admite un único país.' } } });
    await assert.rejects(api.corregirTipoPieza(PIEZA, { tipo: 'moneda', version: 1 }), (e) => e.esValidacion && /único país/.test(e.detalle.paises));
    rutas[`POST /api/admin/piezas/${PIEZA}/tipo`] = () => ({ estado: 409, cuerpo: { mensaje: 'Otra persona modificó esta ficha.' } });
    await assert.rejects(api.corregirTipoPieza(PIEZA, { tipo: 'billete', version: 1, confirmar: true }), (e) => e.esConflicto);
    rutas[`POST /api/admin/piezas/${PIEZA}/tipo`] = () => ({ estado: 501, cuerpo: { mensaje: 'Falta aplicar database/007_correccion_tipo.sql.' } });
    await assert.rejects(api.corregirTipoPieza(PIEZA, { tipo: 'billete', version: 1, confirmar: true }), (e) => e.estado === 501 && /007/.test(e.message));
  });
});

describe('sugerencias de la IA tras corregir el tipo', () => {
  const detalle = {
    solicitud: { id: 's1' }, resultado: { resultado: 'IDENTIFICADA', tipo: 'moneda' },
    sugerencias: [
      { id: 'g1', campo: 'denominacion', estadoIA: 'SUGERIDO', decision: 'PENDIENTE', valorSugerido: '50 pesos', aplicaAlTipo: true },
      { id: 'g2', campo: 'pesoGramos', estadoIA: 'REVISAR', decision: 'ACEPTADA', valorSugerido: '8.5', aplicaAlTipo: false, estadoRevision: 'NO_CORRESPONDE_AL_TIPO' },
      { id: 'g3', campo: 'anioInicio', estadoIA: 'SUGERIDO', decision: 'PENDIENTE', valorSugerido: 1935, aplicaAlTipo: true },
      { id: 'g4', campo: 'tipo', estadoIA: 'SUGERIDO', decision: 'PENDIENTE', valorSugerido: 'moneda', aplicaAlTipo: false },
    ],
  };
  test('lo que ya no corresponde no se ofrece en el formulario, pero se cuenta como historial', () => {
    assert.deepEqual([...IA.sugerenciasDelFormulario(detalle, 'billete').keys()], ['denominacion', 'anioInicio']);
    assert.deepEqual(IA.sugerenciasSinEfecto(detalle).map((s) => s.id), ['g2', 'g4']);
  });
  test('lo preparado en el navegador para campos que el tipo nuevo no tiene se retira', () => {
    const ia = { ...IA.estadoInicialIA(), detalle, rellenos: { pesoGramos: { sugerido: '8.5' }, denominacion: { sugerido: '50 pesos' } }, locales: { g2: { decision: 'ACEPTADA' }, g1: { decision: 'ACEPTADA' } } };
    const r = IA.alCambiarTipo(ia, 'billete');
    assert.deepEqual(Object.keys(r.rellenos), ['denominacion']);
    assert.deepEqual(Object.keys(r.locales), ['g1']);
  });
});

describe('visualización según el tipo vigente', () => {
  test('billete: geometría plana (rectangular), nunca disco; moneda: disco; lotes: estuche', () => {
    assert.equal(V.formaDe({ tipo: 'billete', fotos: [{ src: 'x' }] }), 'plano');
    assert.equal(V.formaDe({ tipo: 'billete', fotos: [{ src: 'x' }], graduador: 'PMG' }), 'plano', 'un billete graduado sigue siendo plano');
    assert.equal(V.formaDe({ tipo: 'moneda' }), 'disco');
    assert.equal(V.formaDe({ tipo: 'moneda', fotos: [{ src: 'x' }], graduador: 'NGC' }), 'capsula');
    assert.equal(V.formaDe({ tipo: 'medalla' }), 'disco');
    for (const t of ['loteMoneda', 'loteBillete', 'loteMedalla']) assert.equal(V.formaDe({ tipo: t }), 'estuche', t);
  });

  test('la pieza pública toma el tipo del backend: tras corregirla es billete, con su ilustración rectangular', () => {
    const p = A.piezaPublica({ id: PIEZA, tipo: 'billete', denominacion: '50 pesos', paises: [{ codigo: 'ARG', nombre: 'Argentina' }], precio: { base: '45.00', final: '45.00' } });
    assert.equal(p.tipo, 'billete');
    assert.equal(V.formaDe(p), 'plano');
    const svg = decodeURIComponent(C.ilustracion(p));
    assert.match(svg, /viewBox="0 0 400 200"/, 'proporción de billete');
    assert.doesNotMatch(svg, /<circle cx="150" cy="150" r="146"/, 'sin geometría de moneda');
    assert.equal(A.parametrosCatalogo({ zona: 'billetes' }).zona, 'billetes', 'la categoría la resuelve el backend con el tipo vigente');
  });
});
