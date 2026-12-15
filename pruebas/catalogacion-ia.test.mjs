/**
 * Fase 7C: lógica pura de la catalogación asistida en el formulario real
 * (js/admin/catalogacion-ia.js). Sin red, sin DOM y sin Gemini: el detalle
 * del análisis es un doble con la forma del contrato 7B.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import * as IA from '../js/admin/catalogacion-ia.js';

const CATALOGOS = {
  materiales: [{ id: 22, nombre: 'Acero niquelado', activo: true }, { id: 3, nombre: 'Plata', activo: true }, { id: 9, nombre: 'Material retirado', activo: false }],
  calidades: [
    { id: 5, codigo: 'XF', nombre: 'Extremadamente fina', grupoFiltro: 'circuladas', activo: true },
    { id: 8, codigo: 'UNC', nombre: 'Sin circular', grupoFiltro: 'unc', activo: true },
  ],
  paises: [{ id: 1, nombre: 'Ecuador', activo: true }, { id: 2, nombre: 'Chile', activo: true }],
  graduadores: [{ id: 1, nombre: 'PCGS', activo: true }],
};
const OPC = { tipo: 'moneda', catalogos: CATALOGOS };

let n = 0;
function sug(campo, valorSugerido, extra = {}) {
  n += 1;
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, atributo: campo, campo, valorOriginal: valorSugerido, valorSugerido,
    estadoIA: 'SUGERIDO', origen: 'VISIBLE', certeza: 'ALTA', evidencia: 'Se lee en el anverso.', motivo: null,
    decision: 'PENDIENTE', valorFinal: null, revisadoEn: null, confirmacionVigente: false, estadoRevision: 'PENDIENTE', valorActual: null, ...extra,
  };
}
function detalle(sugerencias, resultado = 'IDENTIFICADA') {
  return {
    solicitud: { id: 'aaaaaaaa-0000-4000-8000-000000000001', estado: 'COMPLETADA', creadaEn: '2026-12-14T10:00:00Z', versionArticulo: 1 },
    resultado: { resultado, motivo: resultado === 'NO_IDENTIFICADA' ? 'NO_ES_ARTICULO_DE_COLECCION' : null, tipo: 'moneda', advertencias: [], noIdentificados: [] },
    articulo: { id: 'bbbbbbbb-0000-4000-8000-000000000001', version: 1, estado: 'BORRADOR', eliminada: false },
    sugerencias,
    sugerenciasPorCampo: Object.fromEntries(sugerencias.filter((s) => s.estadoIA === 'SUGERIDO' && s.decision === 'PENDIENTE').map((s) => [s.campo, s.valorSugerido])),
  };
}
const vacios = (extra = {}) => ({ tipo: 'moneda', paises: [], denominacion: '', anioInicio: '', idMaterial: '', idCalidad: '', precio: '', descripcion: '', codigoCatalogo: '', pesoGramos: '', ...extra });

/** Detalle típico: básicos SUGERIDO, sensibles en REVISAR, un NO_APLICA, el tipo y un material fuera del catálogo. */
function tipico() {
  const s = {
    tipo: sug('tipo', 'moneda'),
    paises: sug('paises', [1]),
    denominacion: sug('denominacion', '1 sucre'),
    anioInicio: sug('anioInicio', 1978),
    codigoCatalogo: sug('codigoCatalogo', 'KM 83'),
    idMaterial: sug('idMaterial', 22, { estadoIA: 'REVISAR', valorOriginal: 'acero niquelado', origen: 'INFERIDO' }),
    idCalidad: sug('idCalidad', 5, { estadoIA: 'REVISAR', origen: 'INFERIDO', certeza: 'MEDIA' }),
    precio: sug('precio', '2.00', { estadoIA: 'REVISAR', precio: { minimoUsd: '1.00', maximoUsd: '3.00', base: 'MERCADO_COLECCIONISTA', tipo: 'ESTIMACION' } }),
    pesoGramos: sug('pesoGramos', '6.7', { estadoIA: 'REVISAR', origen: 'CONOCIMIENTO_MODELO' }),
    anioFin: sug('anioFin', null, { estadoIA: 'NO_APLICA', decision: 'SIN_SUGERENCIA' }),
    graduador: sug('idGraduador', null, { estadoIA: 'NO_IDENTIFICADO', decision: 'SIN_SUGERENCIA', valorOriginal: null }),
  };
  return { s, d: detalle(Object.values(s)) };
}

describe('7C · sugerencias que muestra el formulario', () => {
  test('una por campo del formulario: sin el tipo, sin NO_APLICA (no se muestran los 21 registros)', () => {
    const { d } = tipico();
    const mapa = IA.sugerenciasDelFormulario(d, 'moneda');
    assert.ok(!mapa.has('tipo'));
    assert.ok(!mapa.has('anioFin'));
    assert.ok(mapa.has('idMaterial') && mapa.has('precio'));
    assert.ok(mapa.size < d.sugerencias.length);
  });
  test('NO_IDENTIFICADO sin propuesta no lleva indicador: el campo queda libre para escribirlo a mano', () => {
    const { s } = tipico();
    assert.equal(IA.estadoCampo(s.graduador, { valor: '' }), null);
    assert.equal(IA.marcaCampoHTML('idGraduador', s.graduador, IA.estadoInicialIA(), vacios(), OPC), '');
  });
  test('etiquetas reales del catálogo, nunca el id («Acero niquelado», no «22»)', () => {
    assert.equal(IA.textoValor('idMaterial', 22, OPC), 'Acero niquelado');
    assert.equal(IA.textoValor('idCalidad', 5, OPC), 'XF · Extremadamente fina');
    assert.equal(IA.textoValor('paises', [1, 2], OPC), 'Ecuador, Chile');
    assert.equal(IA.textoValor('idMaterial', 999, OPC), 'valor que no está en el catálogo');
    const { s } = tipico();
    const html = IA.marcaCampoHTML('idMaterial', s.idMaterial, IA.estadoInicialIA(), vacios(), OPC);
    assert.match(html, /Acero niquelado/);
    assert.doesNotMatch(html, />22</);
  });
  test('material que no está en el catálogo: se muestra la propuesta original, sin «Usar» y sin crear nada', () => {
    const oricalco = sug('idMaterial', null, { estadoIA: 'DESCARTADO', decision: 'SIN_SUGERENCIA', valorOriginal: 'Oricalco', motivo: 'No está en el catálogo.' });
    const e = IA.estadoCampo(oricalco, { valor: '' });
    assert.equal(e.clave, 'sinCatalogo');
    const html = IA.marcaCampoHTML('idMaterial', oricalco, IA.estadoInicialIA(), vacios(), OPC);
    assert.match(html, /Oricalco/);
    assert.match(html, /no está en el catálogo/);
    assert.doesNotMatch(html, /data-ia-usar|data-ia-confirmar/);
  });
  test('un material inactivo no se puede «Usar» ni se rellena', () => {
    const inactivo = sug('idMaterial', 9);
    const html = IA.marcaCampoHTML('idMaterial', inactivo, IA.estadoInicialIA(), vacios(), OPC);
    assert.doesNotMatch(html, /data-ia-usar/);
    const r = IA.rellenarVacios(vacios(), detalle([inactivo]), OPC);
    assert.equal(r.valores.idMaterial, '');
  });
});

describe('7C · rellenos visuales y valores manuales', () => {
  test('SUGERIDO rellena solo campos vacíos; nunca calidad ni precio; lo escrito a mano no se toca', () => {
    const { d } = tipico();
    const r = IA.aplicarAnalisis(IA.estadoInicialIA(), vacios({ denominacion: 'Mi denominación' }), d, OPC);
    assert.equal(r.valores.denominacion, 'Mi denominación');
    assert.deepEqual(r.valores.paises, [1]);
    assert.equal(r.valores.anioInicio, '1978');
    assert.equal(r.valores.idCalidad, '');
    assert.equal(r.valores.precio, '');
    assert.equal(r.valores.idMaterial, '', 'REVISAR no se rellena solo');
    assert.ok(!('denominacion' in r.ia.rellenos));
    assert.ok('anioInicio' in r.ia.rellenos);
  });
  test('los rellenos sin confirmar nunca van en el guardado normal (PUT)', () => {
    const { d } = tipico();
    const r = IA.aplicarAnalisis(IA.estadoInicialIA(), vacios(), d, OPC);
    const put = IA.valoresParaPut(r.valores, r.ia, null);
    assert.equal(put.anioInicio, '');
    assert.deepEqual(put.paises, []);
    assert.equal(put.codigoCatalogo, '');
  });
  test('los campos con decisión ACEPTADA/CORREGIDA se excluyen del PUT (los escribe el endpoint de decisiones)', () => {
    const { s, d } = tipico();
    let { ia, valores } = IA.aplicarAnalisis(IA.estadoInicialIA(), vacios(), d, OPC);
    ia = IA.confirmar(ia, s.anioInicio.id, valores.anioInicio).ia;
    const ficha = { id: 'x', version: 1, tipo: 'moneda', anioInicio: null, paises: [] };
    const put = IA.valoresParaPut(valores, ia, ficha);
    assert.equal(put.anioInicio, '');
  });
  test('un análisis nuevo retira los rellenos sin confirmar del anterior y conserva lo manual', () => {
    const { d } = tipico();
    const primero = IA.aplicarAnalisis(IA.estadoInicialIA(), vacios({ descripcion: 'manual' }), d, OPC);
    const otra = detalle([sug('denominacion', '5 sucres')]);
    const r = IA.aplicarAnalisis(primero.ia, primero.valores, otra, OPC);
    assert.equal(r.valores.anioInicio, '', 'el relleno anterior desaparece');
    assert.equal(r.valores.denominacion, '5 sucres');
    assert.equal(r.valores.descripcion, 'manual');
  });
  test('NO_IDENTIFICADA no rellena nada y el motivo se traduce (nunca se muestra el código)', () => {
    const d = detalle([sug('denominacion', 'x')], 'NO_IDENTIFICADA');
    const r = IA.aplicarAnalisis(IA.estadoInicialIA(), vacios(), d, OPC);
    assert.equal(r.valores.denominacion, '');
    const html = IA.panelIAHTML({ servicio: { estado: 'disponible' }, ia: r.ia, valores: r.valores, tipo: 'moneda', fotos: { origen: 'nuevas', cantidad: 1 }, catalogos: CATALOGOS });
    assert.match(html, /No se pudo identificar/);
    assert.match(html, /no parecen mostrar una moneda/);
    assert.doesNotMatch(html, /NO_ES_ARTICULO/);
  });
  test('reaplicar(): tras recargar la ficha vuelven las decisiones locales y los rellenos aún vacíos', () => {
    const { s, d } = tipico();
    let { ia, valores } = IA.aplicarAnalisis(IA.estadoInicialIA(), vacios(), d, OPC);
    ia = IA.confirmar(ia, s.denominacion.id, valores.denominacion).ia;
    const recargados = vacios({ anioInicio: '' });
    const r = IA.reaplicar(recargados, ia);
    assert.equal(r.valores.denominacion, '1 sucre');
    assert.equal(r.valores.anioInicio, '1978');
    const guardadoOtro = IA.reaplicar(vacios({ anioInicio: '1980' }), ia);
    assert.equal(guardadoOtro.valores.anioInicio, '1980', 'un valor guardado distinto manda');
  });
});

describe('7C · revisión: confirmar, corregir, descartar, retirar', () => {
  const preparar = () => { const { s, d } = tipico(); return { s, ...IA.aplicarAnalisis(IA.estadoInicialIA(), vacios(), d, OPC) }; };
  test('el círculo confirma: igual a la sugerencia → ACEPTADA; distinto → CORREGIDA', () => {
    const { s, ia, valores } = preparar();
    const a = IA.confirmar(ia, s.denominacion.id, valores.denominacion).ia;
    assert.deepEqual(a.locales[s.denominacion.id], { decision: 'ACEPTADA' });
    const c = IA.confirmar(ia, s.anioInicio.id, '1979').ia;
    assert.deepEqual(c.locales[s.anioInicio.id], { decision: 'CORREGIDA', valor: '1979' });
    assert.equal(IA.estadoCampo(s.anioInicio, { local: c.locales[s.anioInicio.id], valor: '1979' }).clave, 'corregido');
  });
  test('confirmar un campo vacío no es posible: hay que completarlo o descartar', () => {
    const { s } = preparar();
    assert.ok(IA.confirmar(IA.aplicarAnalisis(IA.estadoInicialIA(), vacios(), tipico().d, OPC).ia, s.idCalidad.id, '').error);
  });
  test('la confirmación se puede retirar antes de guardar; si el valor cambia, se retira sola', () => {
    const { s, ia, valores } = preparar();
    let r = IA.confirmar(ia, s.denominacion.id, valores.denominacion).ia;
    assert.ok(!IA.retirar(r, s.denominacion.id).locales[s.denominacion.id]);
    r = IA.alCambiarCampo(r, 'denominacion', '1 Sucre (variante)');
    assert.ok(!r.locales[s.denominacion.id]);
    assert.equal(IA.estadoCampo(s.denominacion, { valor: '1 Sucre (variante)', modificado: r.modificados.denominacion }).clave, 'modificado');
  });
  test('descartar un relleno devuelve el campo a su valor anterior y prepara DESCARTADA', () => {
    const { s, ia, valores } = preparar();
    const r = IA.descartar(ia, s.anioInicio.id, valores);
    assert.equal(r.valores.anioInicio, '');
    assert.deepEqual(r.ia.locales[s.anioInicio.id], { decision: 'DESCARTADA' });
    assert.equal(IA.estadoCampo(s.anioInicio, { local: r.ia.locales[s.anioInicio.id], valor: '' }).texto, 'Descartado');
  });
  test('«Usar» lleva la propuesta al campo SIN confirmarla; el reemplazo solo se marca si se autorizó', () => {
    const { s, ia } = preparar();
    const v = vacios({ idCalidad: '' });
    const r = IA.usar(ia, s.idCalidad.id, v);
    assert.equal(r.valores.idCalidad, '5');
    assert.ok(!r.ia.locales[s.idCalidad.id], 'no queda confirmada');
    assert.ok(r.ia.rellenos.idCalidad, 'queda como relleno: el PUT no la envía');
    assert.ok(!r.ia.sobrescribir[s.idCalidad.id]);
    const conValor = IA.usar(ia, s.idMaterial.id, vacios({ idMaterial: '3' }), { autorizado: true });
    assert.equal(conValor.ia.sobrescribir[s.idMaterial.id], true);
    assert.equal(IA.valoresParaPut(conValor.valores, conValor.ia, null).idMaterial, '3', 'el valor manual sigue siendo el del PUT');
  });
  test('valor que el encargado ya tenía: se muestra «IA propone», no «Modificado»', () => {
    const { s } = preparar();
    assert.equal(IA.estadoCampo(s.denominacion, { valor: 'otra' }).texto, 'IA propone');
  });
  test('confirmación desactualizada: revisada en el servidor y el campo cambió después', () => {
    const revisada = sug('denominacion', '1 sucre', { decision: 'ACEPTADA', valorFinal: '1 sucre', estadoRevision: 'DESACTUALIZADA' });
    assert.equal(IA.estadoCampo(revisada, { valor: '1 sucre' }).clave, 'revisado');
    const e = IA.estadoCampo(revisada, { valor: '2 sucres' });
    assert.equal(e.clave, 'desactualizado');
    assert.ok(e.puedeConfirmar);
  });
  test('acción colectiva: solo SUGERIDO básicos; nunca calidad, precio, material, código ni datos físicos', () => {
    const { s, ia, valores } = preparar();
    const v = { ...valores, idCalidad: '5', precio: '2.00', idMaterial: '22', pesoGramos: '6.7' };
    const r = IA.confirmarBasicas(ia, v, 'moneda');
    const confirmadas = Object.keys(r.ia.locales);
    assert.ok(confirmadas.includes(s.denominacion.id) && confirmadas.includes(s.paises.id) && confirmadas.includes(s.anioInicio.id));
    for (const k of ['idCalidad', 'precio', 'idMaterial', 'pesoGramos', 'codigoCatalogo']) assert.ok(!confirmadas.includes(s[k].id), k);
  });
  test('los estados nunca dependen solo del color: siempre llevan texto', () => {
    const { s, ia, valores } = preparar();
    const html = IA.marcaCampoHTML('denominacion', s.denominacion, ia, valores, OPC);
    assert.match(html, /Sugerido/);
    assert.match(html, /role="checkbox" aria-checked="false"/);
    const r = IA.confirmar(ia, s.denominacion.id, valores.denominacion).ia;
    assert.match(IA.marcaCampoHTML('denominacion', s.denominacion, r, valores, OPC), /Revisado · sin guardar/);
  });
});

describe('7C · decisiones para el backend', () => {
  test('cuerpo agrupado con ids reales; CORREGIDA lleva el valor del contrato; sobrescribir solo si se autorizó', () => {
    const { s, d } = tipico();
    let { ia, valores } = IA.aplicarAnalisis(IA.estadoInicialIA(), vacios(), d, OPC);
    ia = IA.confirmar(ia, s.paises.id, valores.paises).ia;
    ia = IA.confirmar(ia, s.anioInicio.id, '1979').ia;
    ia = IA.descartar(ia, s.idMaterial.id, valores).ia;
    let lista = IA.decisionesParaEnviar(ia);
    assert.deepEqual(lista.find((x) => x.idSugerencia === s.paises.id), { idSugerencia: s.paises.id, decision: 'ACEPTADA' });
    assert.deepEqual(lista.find((x) => x.idSugerencia === s.anioInicio.id), { idSugerencia: s.anioInicio.id, decision: 'CORREGIDA', valor: 1979 });
    assert.deepEqual(lista.find((x) => x.idSugerencia === s.idMaterial.id), { idSugerencia: s.idMaterial.id, decision: 'DESCARTADA' });
    assert.ok(lista.every((x) => !('sobrescribir' in x)));
    ia = IA.autorizarCampos(ia, ['anioInicio']);
    lista = IA.decisionesParaEnviar(ia);
    assert.equal(lista.find((x) => x.idSugerencia === s.anioInicio.id).sobrescribir, true);
    assert.ok(!('sobrescribir' in lista.find((x) => x.idSugerencia === s.paises.id)));
  });
  test('distingue el 409 «campos con valor» del conflicto de versión', () => {
    assert.equal(IA.esConflictoSobrescribir({ estado: 409, detalle: { denominacion: 'Ya tiene un valor.' } }), true);
    assert.equal(IA.esConflictoSobrescribir({ estado: 409, detalle: { version: 'La ficha cambió.' } }), false);
    assert.equal(IA.esConflictoSobrescribir({ estado: 422, detalle: { denominacion: 'x' } }), false);
  });
  test('la respuesta del servidor manda: las enviadas dejan de ser locales; las no enviadas se conservan', () => {
    const { s, d } = tipico();
    let { ia, valores } = IA.aplicarAnalisis(IA.estadoInicialIA(), vacios(), d, OPC);
    ia = IA.confirmar(ia, s.paises.id, valores.paises).ia;
    ia = IA.confirmar(ia, s.anioInicio.id, valores.anioInicio).ia;
    const enviadas = [{ idSugerencia: s.paises.id, decision: 'ACEPTADA' }];
    const servidor = { ...d, sugerencias: d.sugerencias.map((x) => (x.id === s.paises.id ? { ...x, decision: 'ACEPTADA', valorFinal: [1] } : x)), ficha: { id: 'f', version: 3 } };
    const r = IA.aplicarRespuestaDecisiones(ia, servidor, enviadas);
    assert.ok(!r.locales[s.paises.id]);
    assert.ok(r.locales[s.anioInicio.id]);
    assert.equal(r.detalle.sugerencias.find((x) => x.id === s.paises.id).decision, 'ACEPTADA');
    assert.ok(!('ficha' in r.detalle));
  });
});

describe('7C · precio y calidad', () => {
  test('precio: recomendado, intervalo, base y «estimación sin referencias externas»', () => {
    const { s } = tipico();
    const html = IA.marcaCampoHTML('precio', s.precio, IA.estadoInicialIA(), vacios(), OPC);
    assert.match(html, /Verificar/);
    assert.match(html, /\$2,00 USD|2,00/);
    assert.match(html, /1,00/);
    assert.match(html, /3,00/);
    assert.match(html, /Mercado coleccionista/);
    assert.match(html, /sin referencias externas/);
    assert.match(html, /No es el cálculo por cotización/);
  });
  test('bases de precio distintas: valor facial, valor del metal, mercado coleccionista', () => {
    for (const [base, texto] of [['VALOR_FACIAL', /facial/i], ['VALOR_METAL', /metal/i], ['MERCADO_COLECCIONISTA', /coleccionista/i]]) {
      assert.match(IA.precioHTML(sug('precio', '1', { precio: { minimoUsd: '1', maximoUsd: '2', base } })), texto);
    }
  });
  test('calidad: estimación, no certificación; UNC/PROOF con atención especial', () => {
    assert.doesNotMatch(IA.avisoCalidad(5, CATALOGOS), /no haya circulado/);
    assert.match(IA.avisoCalidad(5, CATALOGOS), /no una certificación/);
    assert.match(IA.avisoCalidad(8, CATALOGOS), /no prueban que la pieza no haya circulado ni que sea auténtica/);
  });
});

describe('7C · mensajes de error (español, sin detalles técnicos)', () => {
  const tecnico = /gemini|api[_ ]?key|stack|supabase|undefined|IA_[A-Z]/i;
  test('códigos IA_* del backend', () => {
    for (const codigo of ['IA_NO_CONFIGURADO', 'IA_CUOTA', 'IA_TIEMPO_AGOTADO', 'IA_SERVICIO_NO_DISPONIBLE', 'IA_RESPUESTA_INCOMPLETA']) {
      const m = IA.mensajeErrorIA({ estado: 503, message: 'x', detalle: { codigo } });
      assert.doesNotMatch(m.texto, tecnico, codigo);
      assert.match(m.texto, /manualmente/, codigo);
    }
    assert.equal(IA.mensajeErrorIA({ estado: 503, detalle: { codigo: 'IA_NO_CONFIGURADO' } }).reintentar, false);
    assert.equal(IA.mensajeErrorIA({ estado: 504, detalle: { codigo: 'IA_TIEMPO_AGOTADO' } }).reintentar, true);
  });
  test('límite de peticiones (429) con Retry-After en minutos', () => {
    const m = IA.mensajeErrorIA({ estado: 429, message: 'Demasiadas solicitudes.', reintentarEn: 90 });
    assert.match(m.texto, /2 minutos/);
    assert.equal(m.reintentar, false);
  });
  test('fotos inválidas: errores por posición', () => {
    const m = IA.mensajeErrorIA({ estado: 422, message: 'Datos inválidos', detalle: { foto2: 'Formato no permitido.' } });
    assert.deepEqual(m.fotos, { foto2: 'Formato no permitido.' });
  });
  test('sesión expirada, conflicto de versión y conexión', () => {
    assert.match(IA.mensajeErrorIA({ estado: 401, tipo: 'sesion', esSesion: true, message: 'Tu sesión expiró.' }).texto, /se conserva/);
    assert.equal(IA.mensajeErrorIA({ estado: 409, detalle: { version: 'x' } }).conflicto, true);
    assert.match(IA.mensajeErrorIA({ estado: 0, tipo: 'conexion', message: 'Sin conexión.' }).texto, /reutiliza/);
  });
  test('la evidencia de la IA se escapa (nunca HTML de la respuesta del modelo)', () => {
    const s = sug('denominacion', '1 sucre', { evidencia: '<img src=x onerror=alert(1)>' });
    const html = IA.marcaCampoHTML('denominacion', s, IA.estadoInicialIA(), vacios(), OPC);
    assert.doesNotMatch(html, /<img/);
    assert.match(html, /&lt;img/);
  });
});

describe('7C · fotos y reapertura', () => {
  test('firma de fotos: detecta cambios sin leer el contenido', () => {
    const a = { name: 'a.jpg', size: 10, lastModified: 1 };
    assert.equal(IA.firmaFotos([a]), IA.firmaFotos([{ ...a }]));
    assert.notEqual(IA.firmaFotos([a]), IA.firmaFotos([{ ...a, size: 11 }]));
    assert.equal(IA.firmaFotos([]), null);
  });
  test('panel: aviso cuando las fotos cambiaron después del análisis', () => {
    const { d } = tipico();
    const { ia, valores } = IA.aplicarAnalisis(IA.estadoInicialIA(), vacios(), d, OPC);
    const html = IA.panelIAHTML({ servicio: { estado: 'disponible' }, ia, valores, tipo: 'moneda', fotos: { origen: 'nuevas', cantidad: 1 }, fotosCambiadas: true, catalogos: CATALOGOS });
    assert.match(html, /corresponden a las fotos anteriores/);
  });
  test('reapertura: el análisis vigente es el COMPLETADO más reciente', () => {
    assert.equal(IA.solicitudVigente([{ id: 1, estado: 'FALLIDA' }, { id: 2, estado: 'COMPLETADA' }, { id: 3, estado: 'COMPLETADA' }]).id, 2);
    assert.equal(IA.solicitudVigente([]), null);
  });
  test('servicio no disponible: mensaje simple, sin botón de análisis; ficha aprobada: sin IA', () => {
    const base = { ia: IA.estadoInicialIA(), valores: vacios(), tipo: 'moneda', fotos: { origen: 'nuevas', cantidad: 1 } };
    const no = IA.panelIAHTML({ ...base, servicio: { estado: 'noDisponible' } });
    assert.match(no, /no está disponible/);
    assert.match(no, /manualmente/);
    assert.doesNotMatch(no, /data-ia-analizar/);
    const si = IA.panelIAHTML({ ...base, servicio: { estado: 'disponible' } });
    assert.match(si, /data-ia-analizar/);
    const sinFotos = IA.panelIAHTML({ ...base, servicio: { estado: 'disponible' }, fotos: { cantidad: 0 } });
    assert.match(sinFotos, /data-ia-analizar disabled/);
    const aprobada = IA.panelIAHTML({ ...base, servicio: { estado: 'disponible' }, ficha: { estado: 'APROBADO' } });
    assert.doesNotMatch(aprobada, /data-ia-analizar/);
  });
  test('mientras analiza: progreso y cancelar, sin botón que duplique el análisis', () => {
    const html = IA.panelIAHTML({ servicio: { estado: 'disponible' }, ia: IA.estadoInicialIA(), valores: vacios(), tipo: 'moneda', fotos: { origen: 'nuevas', cantidad: 1 }, analizando: true });
    assert.match(html, /Analizando/);
    assert.match(html, /data-ia-cancelar/);
    assert.doesNotMatch(html, /data-ia-analizar/);
  });
});
