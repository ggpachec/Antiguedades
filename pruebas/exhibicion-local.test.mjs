// Pruebas de servicios/exhibicion-local.js (datos de la exhibición en el navegador).
// Ejecutar: npm test
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// localStorage mínimo para Node (en el navegador existe de verdad).
const almacen = new Map();
globalThis.localStorage = {
  getItem: (k) => (almacen.has(k) ? almacen.get(k) : null),
  setItem: (k, v) => { almacen.set(k, String(v)); },
  removeItem: (k) => { almacen.delete(k); },
};

const X = await import('../js/servicios/exhibicion-local.js');
const USUARIO = { nombre: 'Encargado de prueba' };
const FOTO = 'assets/piezas/mo-chl-1751-a.jpg';

beforeEach(async () => { await X.restablecerExhibicion(); });

test('público: 3 salas con sus épocas y piezas de ejemplo', async () => {
  const salas = await X.obtenerExhibicion();
  assert.deepEqual(salas.map(s => [s.id, s.epocas.length]), [['monedas', 4], ['billetes', 3], ['medallas', 3]]);
  const e = await X.obtenerEpocaExhibicion('mo-antiguas');
  assert.ok(e.piezas.length >= 1);
  assert.ok(!('permiso' in e.piezas[0]) && !('version' in e.piezas[0]), 'no expone datos internos');
  assert.equal(await X.obtenerEpocaExhibicion('no-existe'), null);
});

test('crear borrador, publicar con requisitos y verlo en la época', async () => {
  const p = await X.crearPiezaEducativa({ epocaId: 'me-siglo-xx', titulo: { es: 'Medalla de prueba' } }, USUARIO);
  assert.equal(p.estado, 'BORRADOR');
  assert.equal(p.actualizadaPor, USUARIO.nombre);
  await assert.rejects(X.cambiarEstadoPiezaEducativa(p.id, 'PUBLICADA'), (e) => e.estado === 422 && /foto principal/.test(e.detalle.estado));
  const lista = await X.actualizarPiezaEducativa(p.id, {
    version: p.version, fotos: [{ cara: 'anverso', src: FOTO }], credito: 'Colección De Colección', permiso: true,
    descripcion: { es: 'Medalla conmemorativa entregada a los atletas de un torneo regional del siglo XX.' }, estado: 'PUBLICADA',
  }, USUARIO);
  assert.equal(lista.estado, 'PUBLICADA');
  const e = await X.obtenerEpocaExhibicion('me-siglo-xx');
  assert.ok(e.piezas.some(x => x.id === p.id));
});

test('versión vieja → 409; mover y eliminar', async () => {
  const a = await X.crearPiezaEducativa({ epocaId: 'bi-bancos-privados', titulo: { es: 'A' } });
  const b = await X.crearPiezaEducativa({ epocaId: 'bi-bancos-privados', titulo: { es: 'B' } });
  await X.actualizarPiezaEducativa(a.id, { titulo: { es: 'A2' } });
  await assert.rejects(X.actualizarPiezaEducativa(a.id, { version: a.version }), { estado: 409 });
  await X.moverPiezaEducativa(b.id, -1);
  const orden = (await X.listarPiezasEducativas({ epocaId: 'bi-bancos-privados' })).map(p => p.titulo.es);
  assert.ok(orden.indexOf('B') < orden.indexOf('A2'));
  await X.eliminarPiezaEducativa(a.id);
  await assert.rejects(X.obtenerPiezaEducativa(a.id), { estado: 404 });
});

test('épocas: valida textos y conserva lo que no se envía', async () => {
  await assert.rejects(X.actualizarEpocaExhibicion('mo-antiguas', { nombre: { es: '' } }), { estado: 422 });
  const e = await X.actualizarEpocaExhibicion('mo-antiguas', { periodo: { es: 'Hasta 1450 d. C.' } }, USUARIO);
  assert.equal(e.periodo.es, 'Hasta 1450 d. C.');
  assert.equal(e.personaje.nombre.es.length > 0, true);
});

test('los datos persisten en localStorage y restablecer vuelve al ejemplo', async () => {
  await X.crearPiezaEducativa({ epocaId: 'mo-modernas', titulo: { es: 'Persistente' } });
  assert.match(almacen.get(X.CLAVE), /Persistente/);
  await X.restablecerExhibicion();
  assert.doesNotMatch(almacen.get(X.CLAVE), /Persistente/);
});
