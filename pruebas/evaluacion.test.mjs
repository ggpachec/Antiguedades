// Pruebas de la mini evaluación, los puntos, las insignias y los canjes de la exhibición.
// Ejecutar: npm test
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const almacen = new Map();
globalThis.localStorage = {
  getItem: (k) => (almacen.has(k) ? almacen.get(k) : null),
  setItem: (k, v) => { almacen.set(k, String(v)); },
  removeItem: (k) => { almacen.delete(k); },
};

const EV = await import('../js/dominio/evaluacion.js');
const EXH = await import('../js/dominio/exhibicion.js');
const X = await import('../js/servicios/exhibicion-local.js');

const CLIENTE = { id: 'c-1', nombre: 'Ana Cliente', email: 'ana@ejemplo.com', rol: 'CLIENTE' };
const OTRO = { id: 'c-2', nombre: 'Luis', email: 'luis@ejemplo.com', rol: 'CLIENTE' };
const ENCARGADO = { id: 'e-1', nombre: 'Encargado', rol: 'ENCARGADO' };
const FOTO = (n) => [{ cara: 'anverso', src: `assets/piezas/f${n}.jpg` }];
const DESC = 'Billete emitido por un banco privado del siglo diecinueve en el Ecuador.';

/** Publica 3 piezas en Bancos privados (como el ejemplo del cliente). */
async function tresPiezas() {
  const datos = [
    ['Billete del Banco del Ecuador', 'Ecuador', 'Papel', '1 Peso'],
    ['Billete del Banco de Quito', 'Ecuador', 'Papel', '5 Pesos'],
    ['Billete del Banco del Perú', 'Perú', 'Papel', '10 Soles'],
  ];
  const ids = [];
  for (const [i, [titulo, pais, material, denominacion]] of datos.entries()) {
    const p = await X.crearPiezaEducativa({ epocaId: 'bi-bancos-privados', titulo: { es: titulo, en: titulo.replace('Billete del', 'Note from') }, pais, material, denominacion,
      fotos: FOTO(i), credito: 'Colección De Colección', permiso: true, descripcion: { es: DESC }, estado: 'PUBLICADA' });
    ids.push(p.id);
  }
  return ids;
}
/** Responde intentos hasta tener al menos `minimo` puntos (las respuestas son al azar). */
async function ganarPuntos(usuario, minimo) {
  for (let i = 0; i < 40; i++) {
    const it = await X.iniciarEvaluacion('bi-bancos-privados');
    await X.responderEvaluacion(it.intentoId, it.preguntas.map(() => i % 4), usuario);
    const { saldo } = await X.misPuntos(usuario);
    if (saldo >= minimo) return saldo;
  }
  throw new Error('no se alcanzaron los puntos');
}

beforeEach(async () => { almacen.clear(); await X.restablecerExhibicion(); });

/* ------------------------------ Dominio ------------------------------ */
test('preguntas automáticas: plantillas por pieza con 3-4 opciones y una correcta', () => {
  const e = EXH.EPOCAS_INICIALES.find(x => x.id === 'bi-bancos-privados');
  const piezas = [
    { id: 'a', titulo: { es: 'Billete A', en: 'Note A' }, pais: 'Ecuador', material: 'Papel', denominacion: '1 Peso', fotos: FOTO(1), dato: { es: 'Dato', en: '' } },
    { id: 'b', titulo: { es: 'Billete B', en: 'Note B' }, pais: 'Perú', material: 'Polímero', denominacion: '5 Soles', fotos: FOTO(2), dato: {} },
    { id: 'c', titulo: { es: 'Billete C', en: 'Note C' }, pais: 'Chile', material: 'Papel', denominacion: '10 Pesos', fotos: FOTO(3), dato: {} },
  ];
  const epocasSala = EXH.EPOCAS_INICIALES.filter(x => x.sala === 'billetes');
  const qs = EV.preguntasAutomaticas(e, piezas, { piezasSala: piezas, epocasSala, tipoSala: 'billete' }, EV.crearAzar(3));
  const tipos = new Set(qs.map(q => q.tipo));
  for (const t of ['imagen', 'pais', 'material', 'denominacion', 'epoca']) assert.ok(tipos.has(t), t);
  for (const q of qs) {
    assert.ok(q.opciones.length >= 3 && q.opciones.length <= 4, q.id);
    assert.ok(q.correcta >= 0 && q.correcta < q.opciones.length);
    assert.equal(new Set(q.opciones.map(o => o.es)).size, q.opciones.length, 'opciones distintas');
    assert.ok(q.enunciado.es && q.enunciado.en);
  }
  const pais = qs.find(q => q.id === 'auto:b:pais');
  assert.equal(pais.opciones[pais.correcta].es, 'Perú');
  assert.equal(pais.opciones[pais.correcta].en, 'Peru', 'traduce países comunes');
  const img = qs.find(q => q.id === 'auto:a:imagen');
  assert.equal(img.imagen, FOTO(1)[0].src);
  assert.equal(img.opciones[img.correcta].en, 'Note A');
});

test('sin datos suficientes no se inventan preguntas', () => {
  const e = { id: 'x', sala: 'monedas', nombre: { es: 'X', en: '' } };
  const qs = EV.preguntasAutomaticas(e, [{ id: 'a', titulo: { es: 'Sola', en: '' }, fotos: [], dato: {} }], { epocasSala: [e] });
  assert.deepEqual(qs, []);
});

test('elegir preguntas: propias primero, máximo 2 por pieza y la cantidad pedida', () => {
  const auto = ['a', 'a', 'a', 'b', 'b', 'c'].map((p, i) => ({ id: `auto:${p}:${i}`, origen: 'AUTO', piezaId: p }));
  const propia = EV.normalizarPreguntaPropia({ id: 'propia:abcd', enunciado: { es: '¿?' }, opciones: [{ es: 'Sí' }, { es: 'No' }], correcta: 0 });
  const e = EV.elegirPreguntas([...auto, propia], 5, EV.crearAzar(9));
  assert.equal(e.length, 5);
  assert.ok(e.includes(propia));
  assert.ok(e.filter(q => q.piezaId === 'a').length <= 2);
});

test('calificar, bono por todo correcto y puntos solo por superar la mejor marca', () => {
  const config = EV.normalizarConfigEvaluacion({ puntosPorAcierto: 10, bonoPerfecto: 5 });
  const qs = [{ id: '1', correcta: 0 }, { id: '2', correcta: 1 }, { id: '3', correcta: 2 }];
  assert.deepEqual([EV.calificar(qs, [0, 1, 2], config).puntos, EV.calificar(qs, [0, 1, 0], config).puntos], [35, 20]);
  assert.equal(EV.calificar(qs, [0, 0, 0], config).aprobada, false);
  assert.equal(EV.puntosAOtorgar(20, 35), 15);
  assert.equal(EV.puntosAOtorgar(35, 20), 0);
});

test('preguntas propias: validación y límites', () => {
  const q = EV.normalizarPreguntaPropia({ enunciado: { es: '' }, opciones: [{ es: 'A' }, { es: 'a' }], correcta: 5 });
  const e = EV.validarPreguntaPropia(q);
  assert.ok(e.enunciado && e.opciones && e.correcta);
  const c = EV.normalizarConfigEvaluacion({ preguntasPorIntento: 99, puntosPorAcierto: -3, excluidas: ['auto:x', 'malo'] });
  assert.deepEqual([c.preguntasPorIntento, c.puntosPorAcierto, c.excluidas], [8, 1, ['auto:x']]);
});

test('insignias por época perfecta, sala completa y exhibición completa', () => {
  const epocas = [{ id: 'e1', sala: 'billetes', nombre: { es: 'Uno', en: 'One' } }, { id: 'e2', sala: 'billetes', nombre: { es: 'Dos', en: '' } }];
  assert.deepEqual(EV.insigniasDe({}, epocas), []);
  const ids = EV.insigniasDe({ e1: { aprobada: true, perfecto: true }, e2: { aprobada: true } }, epocas).map(i => i.id);
  assert.deepEqual(ids, ['explorador', 'experto:e1', 'sala:billetes', 'erudito']);
});

test('galería y relación con la tienda se normalizan', () => {
  const p = EXH.normalizarPiezaEducativa({ galeria: [{ tipo: 'video', src: 'medio:abc123', leyenda: { es: 'Video' } }, { tipo: 'foto', src: 'javascript:x' }], piezaCatalogoId: 'mo-1' });
  assert.deepEqual(p.galeria, [{ tipo: 'video', src: 'medio:abc123', leyenda: { es: 'Video', en: '' } }]);
  assert.equal(p.relacion, 'SIMILAR', 'datos antiguos con pieza vinculada');
  assert.equal(EXH.normalizarPiezaEducativa({ relacion: 'EDUCATIVA', piezaCatalogoId: 'mo-1' }).piezaCatalogoId, null);
  assert.ok(EXH.validarPiezaEducativa(EXH.normalizarPiezaEducativa({ epocaId: 'x', titulo: { es: 'T' }, relacion: 'SIMILAR' })).piezaCatalogoId);
  assert.deepEqual(EXH.validarPiezaEducativa(EXH.normalizarPiezaEducativa({ epocaId: 'x', titulo: { es: 'T' }, relacion: 'INVENTARIO' })), {}, 'inventario pendiente de vincular');
  assert.equal(EXH.normalizarPiezaEducativa({ galeria: Array(12).fill({ tipo: 'foto', src: 'medio:abcdef' }) }).galeria.length, EXH.MAX_GALERIA);
});

/* ------------------------------ Servicio local ------------------------------ */
test('el intento no revela respuestas; con sesión de cliente suma puntos una sola vez', async () => {
  await tresPiezas();
  const resumen = await X.resumenEvaluacion('bi-bancos-privados');
  assert.equal(resumen.activa, true);
  const it = await X.iniciarEvaluacion('bi-bancos-privados');
  assert.equal(it.preguntas.length, 4);
  assert.ok(it.preguntas.every(q => !('correcta' in q) && !('explicacion' in q)));
  const r = await X.responderEvaluacion(it.intentoId, it.preguntas.map(() => 0), CLIENTE);
  assert.equal(r.correctas.length, 4);
  assert.equal(r.ganados, r.puntos);
  await assert.rejects(X.responderEvaluacion(it.intentoId, [], CLIENTE), { estado: 409 });

  // Practicar otra vez con el mismo resultado no suma
  const it2 = await X.iniciarEvaluacion('bi-bancos-privados');
  const mejor = (await X.misPuntos(CLIENTE)).progreso.find(p => p.epocaId === 'bi-bancos-privados').mejorPuntos;
  const r2 = await X.responderEvaluacion(it2.intentoId, [null, null, null, null], CLIENTE);
  assert.equal(r2.ganados, 0);
  const mp = await X.misPuntos(CLIENTE);
  assert.equal(mp.saldo, mejor);
});

test('sin sesión: resultado pendiente que se reclama al ingresar (una vez)', async () => {
  await tresPiezas();
  const it = await X.iniciarEvaluacion('bi-bancos-privados');
  const r = await X.responderEvaluacion(it.intentoId, [0, 0, 0, 0], null);
  assert.equal(r.pendiente, true);
  assert.equal(r.ganados, 0);
  const rec = await X.reclamarEvaluacion(it.intentoId, CLIENTE);
  assert.equal(rec.ganados, r.puntos);
  await assert.rejects(X.reclamarEvaluacion(it.intentoId, OTRO), { estado: 409 });
  const enc = await X.responderEvaluacion((await X.iniciarEvaluacion('bi-bancos-privados')).intentoId, [0, 0, 0, 0], ENCARGADO);
  assert.equal(enc.pendiente, false, 'el encargado solo prueba');
  await assert.rejects(X.misPuntos(ENCARGADO), { estado: 403 });
});

test('preguntas propias del encargado y preguntas desactivadas', async () => {
  await tresPiezas();
  const { automaticas } = await X.obtenerConfigEvaluacion('bi-bancos-privados');
  await assert.rejects(X.actualizarConfigEvaluacion('bi-bancos-privados', { propias: [{ enunciado: { es: '' }, opciones: [] }] }), { estado: 422 });
  await X.actualizarConfigEvaluacion('bi-bancos-privados', {
    preguntasPorIntento: 2, excluidas: automaticas.map(q => q.id),
    propias: [{ enunciado: { es: '¿Quién emitía estos billetes?' }, opciones: [{ es: 'Bancos privados' }, { es: 'El Banco Central' }], correcta: 0 },
      { enunciado: { es: '¿Se podían cambiar por monedas?' }, opciones: [{ es: 'Sí' }, { es: 'No' }], correcta: 0 }],
  });
  const it = await X.iniciarEvaluacion('bi-bancos-privados');
  assert.deepEqual(it.preguntas.map(q => q.origen), ['PROPIA', 'PROPIA']);
  await X.actualizarConfigEvaluacion('bi-bancos-privados', { activa: false });
  assert.equal((await X.resumenEvaluacion('bi-bancos-privados')).activa, false);
  await assert.rejects(X.iniciarEvaluacion('bi-bancos-privados'), { estado: 409 });
});

test('canje: saldo suficiente, código único, stock, anular devuelve puntos', async () => {
  await tresPiezas();
  await X.guardarRecompensa(null, { nombre: { es: 'Llavero' }, tipo: 'PREMIO', puntos: 10, stock: 1 });
  const premio = (await X.listarRecompensas()).find(r => r.nombre.es === 'Llavero');
  await assert.rejects(X.canjearRecompensa(premio.id, CLIENTE), { estado: 409 }, 'sin puntos');
  const saldo = await ganarPuntos(CLIENTE, 10);
  const k = await X.canjearRecompensa(premio.id, CLIENTE);
  assert.match(k.codigo, /^DC-[A-HJ-NP-Z2-9]{3}-[A-HJ-NP-Z2-9]{3}$/);
  assert.equal(k.saldo, saldo - 10);
  assert.equal((await X.listarRecompensas()).some(x => x.id === premio.id), false, 'agotada');
  const lista = await X.listarCanjes({ q: k.codigo });
  assert.equal(lista[0].cliente, 'Ana Cliente');
  await X.cambiarEstadoCanje(k.id, 'ANULADO');
  assert.equal((await X.misPuntos(CLIENTE)).saldo, saldo);
  await assert.rejects(X.cambiarEstadoCanje(k.id, 'ENTREGADO'), { estado: 409 });
  assert.deepEqual(await X.eliminarRecompensa(premio.id), { desactivada: true });
});

test('recompensas iniciales y restablecer borra puntos y canjes', async () => {
  assert.equal((await X.listarRecompensas()).length, 3);
  await tresPiezas();
  await ganarPuntos(CLIENTE, 1);
  await X.restablecerExhibicion();
  assert.equal((await X.misPuntos(CLIENTE)).saldo, 0);
});
