// Pruebas de la exhibición educativa. Ejecutar: node pruebas/exhibicion.test.mjs
import assert from 'node:assert/strict';
import * as EXH from '../js/dominio/exhibicion.js';

const casos = [];
const prueba = (nombre, fn) => casos.push([nombre, fn]);

prueba('las épocas pedidas por el cliente existen y respetan el máximo por sala', () => {
  const por = (s) => EXH.EPOCAS_INICIALES.filter(e => e.sala === s).map(e => e.nombre.es);
  assert.deepEqual(por('monedas'), ['Antiguas', 'Modernas', 'Siglo XIX', 'Siglo XX']);
  assert.deepEqual(por('billetes'), ['Bancos privados', 'Bancos centrales · papel', 'Bancos centrales · híbridos y polímeros']);
  assert.deepEqual(por('medallas'), ['Siglo XIX', 'Siglo XX', 'Siglo XXI']);
  for (const s of Object.keys(EXH.SALAS)) assert.ok(por(s).length <= EXH.MAX_EPOCAS_POR_SALA);
  for (const e of EXH.EPOCAS_INICIALES) assert.deepEqual(EXH.validarEpoca(EXH.normalizarEpoca(e)), {}, e.id);
});
prueba('normalizar recorta textos y descarta referencias de archivos no válidas', () => {
  const n = EXH.normalizarPiezaEducativa({ titulo: { es: '  Hola  ' }, fotos: [{ cara: 'anverso', src: 'javascript:alert(1)' }, { cara: 'reverso', src: 'medio:abc12345' }], audio: { es: 'http://x/y.mp3' }, descripcion: { es: 'x'.repeat(3000) } });
  assert.equal(n.titulo.es, 'Hola');
  assert.deepEqual(n.fotos, [{ cara: 'reverso', src: 'medio:abc12345' }]);
  assert.equal(n.audio.es, null);
  assert.equal(n.descripcion.es.length, EXH.LIMITES_EXH.descripcion);
  assert.equal(n.estado, 'BORRADOR');
});
prueba('requisitos para publicar: foto, crédito, permiso y descripción en español', () => {
  const base = { epocaId: 'mo-antiguas', titulo: { es: 'Denario' }, fotos: [{ cara: 'anverso', src: 'medio:abc12345' }], credito: 'Museo X', permiso: true, descripcion: { es: 'Una descripción educativa suficientemente larga para publicar.' } };
  assert.ok(EXH.puedePublicarse(EXH.normalizarPiezaEducativa(base)));
  assert.ok(!EXH.puedePublicarse(EXH.normalizarPiezaEducativa({ ...base, permiso: false })));
  assert.ok(!EXH.puedePublicarse(EXH.normalizarPiezaEducativa({ ...base, credito: '' })));
  assert.ok(!EXH.puedePublicarse(EXH.normalizarPiezaEducativa({ ...base, fotos: [] })));
  assert.ok(!EXH.puedePublicarse(EXH.normalizarPiezaEducativa({ ...base, descripcion: { es: 'corta' } })));
  assert.deepEqual(EXH.validarPiezaEducativa(EXH.normalizarPiezaEducativa({})), { epocaId: 'Elige la época o clasificación.', 'titulo.es': 'Escribe el título en español.' });
});
prueba('idioma: inglés si existe, si no respaldo en español', () => {
  assert.deepEqual(EXH.enIdioma({ es: 'Hola', en: 'Hello' }, 'en'), { texto: 'Hello', idioma: 'en', respaldo: false });
  assert.deepEqual(EXH.enIdioma({ es: 'Hola', en: '' }, 'en'), { texto: 'Hola', idioma: 'es', respaldo: true });
  const g = EXH.guionPieza(EXH.normalizarPiezaEducativa({ titulo: { es: 'Denario', en: 'Denarius' }, descripcion: { es: 'Moneda.', en: 'A coin.' }, dato: { en: 'Fun fact.' } }), 'en');
  assert.equal(g.texto, 'Denarius. A coin. Did you know? Fun fact.');
});
prueba('datos iniciales: piezas de ejemplo publicables y en épocas existentes', () => {
  const d = EXH.exhibicionInicial('2026-12-13T00:00:00');
  for (const p of d.piezas) {
    assert.ok(d.epocas.some(e => e.id === p.epocaId), p.id);
    assert.ok(EXH.puedePublicarse(EXH.normalizarPiezaEducativa(p)), p.id);
  }
});

let fallos = 0;
for (const [n, fn] of casos) {
  try { fn(); console.log('✔', n); } catch (e) { fallos++; console.log('✘', n, '\n  ', e.message); }
}
console.log(`\n${casos.length - fallos}/${casos.length} pruebas correctas`);
process.exit(fallos ? 1 : 0);
