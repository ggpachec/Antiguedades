/**
 * Conversión de contratos backend ↔ vistas, validaciones del formulario real,
 * etiqueta «Nuevo», selección múltiple y preparación para sugerencias de IA.
 * Datos de prueba inventados (ningún dato real).
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  urlImagenSegura, textoAnio, piezaPublica, parametrosCatalogo, paginaCatalogo, ecuadorPrimero, fichaAValores, valoresAPayload,
  validarAprobacion, validarFormato, validarExistencias, totalExistencias, periodoSugerido, normalizarDecimal, filaInventario,
  estadoVisible, filaPublicacion, aplica,
} from '../js/servicios/adaptadores.js';
import * as R from '../js/dominio/reglas.js';
import { crearSeleccion, pausarEnLote } from '../js/admin/seleccion.js';
import { fusionarSugerencias, descartarSugerencia } from '../js/admin/sugerencias.js';
import { opcionesCatalogo, filtroMaterial, onzasPropuestas, CAMPOS_REALES } from '../js/admin/campos-reales.js';
import { tarjetaPieza } from '../js/ui/componentes.js';

const ID = '11111111-2222-4333-8444-555555555555';
const tarjetaApi = (extra = {}) => ({
  id: ID, tipo: 'moneda', nombre: '1 sucre', denominacion: '1 sucre', anioInicio: 1978, anioFin: null, era: 'DC', periodo: 'SIGLO_XX',
  paises: [{ codigo: 'ECU', nombre: 'Ecuador', continente: 'AMERICA' }], paisesVarios: false, material: 'Níquel',
  calidad: { codigo: 'VF', nombre: 'Muy fina', detalle: null }, precio: { base: '18.00', final: '18.00', descuentoPorcentaje: '0', promocion: null },
  disponible: true, fechaPublicacion: '2026-12-01T10:00:00Z', nuevo: true,
  fotoPrincipal: { orden: 1, tipoImagen: 'ANVERSO', textoAlternativo: null, url: 'https://storage.ejemplo.test/firmada/a.webp?token=x' },
  ...extra,
});

describe('URLs de imagen seguras', () => {
  test('https, http local, blob y data de imagen; nada más', () => {
    assert.equal(urlImagenSegura('https://storage.ejemplo.test/a.webp?token=1'), 'https://storage.ejemplo.test/a.webp?token=1');
    assert.ok(urlImagenSegura('http://127.0.0.1:54321/a.webp'));
    assert.ok(urlImagenSegura('data:image/png;base64,AAAA'));
    for (const mala of ['javascript:alert(1)', 'data:text/html,<script>', 'http://otro.ejemplo.test/a.png', 'vbscript:x', '//evil.test/a', '', null, 42]) {
      assert.equal(urlImagenSegura(mala), null, String(mala));
    }
  });
});

describe('catálogo público: respuesta del backend → modelo de vista', () => {
  test('tarjeta: precio exacto, país por nombre, foto por tipo de imagen y «Nuevo» del backend', () => {
    const p = piezaPublica(tarjetaApi());
    assert.equal(p.pais, 'Ecuador');
    assert.equal(p.anio, '1978');
    assert.deepEqual(p.precioPublico, { base: '18.00', final: '18.00', descuento: 0 });
    assert.deepEqual(p.fotos.map((f) => [f.cara, f.src.startsWith('https://')]), [['anverso', true]]);
    assert.equal(p.nuevo, true);
    assert.equal(p.ilustracion, false);
    assert.equal(p.calidad, 'VF');
    assert.equal(p.disponible, true);
    assert.equal(piezaPublica(tarjetaApi({ nuevo: undefined })).nuevo, false, 'solo true explícito');
  });
  test('ficha: fotos vigentes (anverso, reverso, detalle); URL insegura descartada → ilustración', () => {
    const p = piezaPublica(tarjetaApi({ fotoPrincipal: undefined, descripcion: 'Escudo', fotos: [
      { orden: 1, tipoImagen: 'ANVERSO', url: 'https://s.test/1' }, { orden: 2, tipoImagen: 'REVERSO', url: 'javascript:alert(1)' },
      { orden: 3, tipoImagen: 'DETALLE', url: 'https://s.test/3' }] }));
    assert.deepEqual(p.fotos.map((f) => f.cara), ['anverso', 'detalle']);
    const sinFotos = piezaPublica(tarjetaApi({ fotoPrincipal: null }));
    assert.equal(sinFotos.ilustracion, true);
  });
  test('años con intervalo y a. C.; varios países; agotada', () => {
    assert.equal(textoAnio({ anioInicio: 1980, anioFin: 1981, era: 'DC' }), '1980–1981');
    assert.equal(textoAnio({ anioInicio: 300, anioFin: 250, era: 'AC' }), '300–250 a. C.');
    assert.equal(textoAnio({ anioInicio: null }), '');
    const lote = piezaPublica(tarjetaApi({ tipo: 'loteMoneda', paises: [{ nombre: 'Chile' }, { nombre: 'Perú' }], disponible: false }));
    assert.equal(lote.pais, 'Chile / Perú');
    assert.equal(lote.disponible, false);
    assert.equal(piezaPublica(tarjetaApi({ paises: [], paisesVarios: true })).pais, 'Varios');
    const medalla = piezaPublica(tarjetaApi({ tipo: 'medalla', nombre: 'Medalla de prueba', denominacion: null }));
    assert.equal(R.tituloPieza(medalla), 'Medalla de prueba · Ecuador', 'las medallas se titulan por su nombre');
  });
  test('paginación: elementos → items, sin facetas inventadas', () => {
    const r = paginaCatalogo({ elementos: [tarjetaApi()], total: 61, pagina: 2, porPagina: 24, totalPaginas: 3 });
    assert.equal(r.items.length, 1);
    assert.deepEqual([r.total, r.pagina, r.totalPaginas, r.facetas], [61, 2, 3, null]);
  });
});

describe('filtros de la vista → parámetros de GET /api/piezas', () => {
  test('continente y emisión a códigos, rango de precio a límites exactos, país por código', () => {
    const p = parametrosCatalogo({ zona: 'monedas', continente: ['América', 'Europa'], emision: ['De colección'], precio: ['p2'], pais: ['ECU', 'ecuador'], q: ' sucre ' });
    assert.deepEqual(p.continente, ['AMERICA', 'EUROPA']);
    assert.deepEqual(p.emision, ['DE_COLECCION']);
    assert.equal(p.precioMin, '10.01'); assert.equal(p.precioMax, '30');
    assert.deepEqual(p.pais, ['ECU'], 'solo códigos de país (no nombres)');
    assert.equal(p.q, 'sucre');
    assert.equal(p.zona, 'monedas');
  });
  test('encapsuladas/graduados → graduada=true; los grupos de calidad viajan aparte', () => {
    const p = parametrosCatalogo({ calidad: ['unc', 'encapsuladas'] });
    assert.deepEqual(p.calidad, ['unc']);
    assert.equal(p.graduada, 'true');
    assert.equal(parametrosCatalogo({ calidad: ['graduados'] }).calidad, undefined);
  });
  test('emisor, tipo de medalla, lotes, años con signo y orden por defecto «novedades»', () => {
    const p = parametrosCatalogo({ emisor: ['BANCO_PRIVADO'], tipoMedalla: ['DEPORTIVAS'], lotes: 'sin', anioDesde: '-300', anioHasta: '1978', orden: 'visitas' }, { pagina: 3, porPagina: 24 });
    assert.deepEqual(p.emisor, ['BANCO_PRIVADO']);
    assert.deepEqual(p.tipoMedalla, ['DEPORTIVAS']);
    assert.equal(p.lotes, 'sin');
    assert.equal(p.anioDesde, '-300');
    assert.equal(p.orden, 'novedades', '«Más vistas» no existe en el backend');
    assert.deepEqual([p.pagina, p.porPagina], [3, 24]);
    assert.equal(parametrosCatalogo({}).orden, 'novedades');
    assert.equal(parametrosCatalogo({ orden: 'precioAsc' }).orden, 'precioAsc');
  });
  test('Ecuador primero si está; no se agrega si no hay piezas de Ecuador', () => {
    assert.deepEqual(ecuadorPrimero([['CHL', 'Chile'], ['ECU', 'Ecuador'], ['ESP', 'España']]).map(([c]) => c), ['ECU', 'CHL', 'ESP']);
    assert.deepEqual(ecuadorPrimero([['CHL', 'Chile']]).map(([c]) => c), ['CHL']);
  });
});

describe('formulario real: ficha ↔ valores ↔ cuerpo del contrato', () => {
  const ficha = () => ({
    id: ID, tipo: 'moneda', estado: 'BORRADOR', version: 4, codigoInventario: null, nombre: null, descripcion: 'Escudo', denominacion: '1 sucre',
    codigoCatalogo: 'KM 83', periodo: 'SIGLO_XX', anioInicio: 1978, anioFin: null, era: 'DC', paisesVarios: false, idMaterial: 3, idCalidad: 7,
    calidadDetalle: null, idGraduador: null, tipoEmision: 'CIRCULANTE', tipoEmisor: null, tipoMedalla: null, tematicas: [], pesoGramos: '4.0000',
    fineza: null, contenidoOnzaTroy: null, precio: '18.00', fechaIngreso: '2026-11-02', notasPublicas: null,
    paises: [{ id: 1, codigo: 'ECU', nombre: 'Ecuador' }], existencias: [{ idUbicacion: 1, codigo: 'L1', cantidad: 3 }],
  });
  test('crear: solo campos que aplican al tipo y con valor; tipo, países y existencias', () => {
    const cuerpo = valoresAPayload({ tipo: 'billete', denominacion: '5 sucres', pesoGramos: '4', anioFin: '1990', era: 'DC', precio: '12,50', paises: [1],
      existencias: [{ idUbicacion: 2, cantidad: 1 }], tematicas: ['FAUNA_ANIMALES'], paisesVarios: false });
    assert.deepEqual(cuerpo, { tipo: 'billete', denominacion: '5 sucres', tematicas: ['FAUNA_ANIMALES'], precio: '12.50', paises: [1], existencias: [{ idUbicacion: 2, cantidad: 1 }] });
    assert.ok(!('codigoInventario' in cuerpo) && !('estado' in cuerpo), 'el frontend no genera el código ni el estado');
  });
  test('editar: solo lo que cambió, con la versión; listas solo si cambiaron; vaciar = null', () => {
    const f = ficha();
    const v = fichaAValores(f);
    assert.equal(v.anioInicio, '1978'); assert.deepEqual(v.paises, [1]);
    assert.deepEqual(valoresAPayload(v, { original: f }), { version: 4 }, 'sin cambios: solo la versión');
    const cambiado = { ...v, precio: '19,00', codigoCatalogo: '', existencias: [{ idUbicacion: 1, cantidad: 2 }, { idUbicacion: 4, cantidad: 1 }] };
    assert.deepEqual(valoresAPayload(cambiado, { original: f }), { codigoCatalogo: null, precio: '19.00', existencias: [{ idUbicacion: 1, cantidad: 2 }, { idUbicacion: 4, cantidad: 1 }], version: 4 });
    const mismoOrdenDistinto = { ...v, existencias: [...v.existencias].reverse() };
    assert.ok(!('existencias' in valoresAPayload(mismoOrdenDistinto, { original: f })));
  });
  test('reglas de aplicación iguales al backend', () => {
    assert.equal(aplica('anioFin', 'moneda'), true);
    assert.equal(aplica('anioFin', 'billete'), false);
    assert.equal(aplica('tipoMedalla', 'loteMedalla'), true);
    assert.equal(aplica('paisesVarios', 'moneda'), false);
    assert.equal(aplica('precio', 'loteBillete'), true);
  });
  test('validar para aprobar: obligatorios por tipo; un país en piezas individuales; existencias', () => {
    const e = validarAprobacion({ tipo: 'moneda', paises: [1, 2], existencias: [] });
    assert.ok(e.precio && e.fechaIngreso && e.idCalidad && e.denominacion && e.periodo && e.paises && e.existencias);
    const lote = validarAprobacion({ tipo: 'loteBillete', nombre: 'Set', precio: '10', fechaIngreso: '2026-12-01', idCalidad: '1', paises: [], paisesVarios: true, existencias: [{ idUbicacion: 1, cantidad: 0 }] });
    assert.deepEqual(lote, {}, 'lote de billetes: sin periodo ni año y con «países varios»');
  });
  test('formato: decimales, años, a. C., fecha y límites del cliente', () => {
    assert.ok(validarFormato({ tipo: 'moneda', precio: '12.345' }).precio);
    assert.ok(!validarFormato({ tipo: 'moneda', precio: '12,34' }).precio, 'coma decimal admitida (se normaliza)');
    assert.ok(validarFormato({ tipo: 'moneda', fineza: '1.5' }).fineza);
    assert.ok(validarFormato({ tipo: 'moneda', anioInicio: '1980', anioFin: '1970', era: 'DC' }).anioFin);
    assert.ok(!validarFormato({ tipo: 'moneda', anioInicio: '300', anioFin: '250', era: 'AC' }).anioFin);
    assert.ok(validarFormato({ tipo: 'billete', nombre: 'x'.repeat(31) }).nombre);
    assert.ok(validarFormato({ tipo: 'moneda', fechaIngreso: '14/12/2026' }).fechaIngreso);
    assert.equal(normalizarDecimal(' 12,50 '), '12.50');
  });
  test('existencias: sin repetidas, sin negativos, máximo 2 en piezas individuales; total', () => {
    assert.equal(validarExistencias([{ idUbicacion: 1, cantidad: 1 }, { idUbicacion: 1, cantidad: 2 }]), 'Hay ubicaciones repetidas.');
    assert.match(validarExistencias([{ idUbicacion: 1, cantidad: -1 }]), /mayor o igual a 0/);
    assert.match(validarExistencias([{ idUbicacion: 1, cantidad: 1 }, { idUbicacion: 2, cantidad: 1 }, { idUbicacion: 3, cantidad: 1 }], { maximo: 2 }), /hasta 2/);
    assert.equal(validarExistencias([{ idUbicacion: 1, cantidad: 0 }, { idUbicacion: 2, cantidad: 5 }], { maximo: 2 }), null);
    assert.equal(totalExistencias([{ cantidad: 2 }, { cantidad: '3' }]), 5);
  });
  test('periodo sugerido como en PostgreSQL (a. C. = Antiguo)', () => {
    assert.equal(periodoSugerido('1978', 'DC'), 'SIGLO_XX');
    assert.equal(periodoSugerido('2001', 'DC'), 'SIGLO_XXI');
    assert.equal(periodoSugerido('1450', 'DC'), 'MEDIEVAL');
    assert.equal(periodoSugerido('800', 'AC'), 'ANTIGUO');
    assert.equal(periodoSugerido('', 'DC'), null);
  });
  test('catálogos: solo activos, más el valor ya asignado aunque esté inactivo; materiales por tipo', () => {
    const regs = [{ id: 1, nombre: 'Plata', activo: true, grupoMonedasMedallas: 'plata', grupoBilletes: null },
      { id: 2, nombre: 'Papel', activo: true, grupoMonedasMedallas: null, grupoBilletes: 'papel' },
      { id: 3, nombre: 'Vellón', activo: false, grupoMonedasMedallas: 'otros', grupoBilletes: null }];
    assert.deepEqual(opcionesCatalogo(regs, '', { filtro: filtroMaterial('moneda') }).map((o) => o.id), [1]);
    assert.deepEqual(opcionesCatalogo(regs, '3', { filtro: filtroMaterial('moneda') }).map((o) => o.texto), ['Plata', 'Vellón (inactivo)']);
    assert.deepEqual(opcionesCatalogo(regs, '', { filtro: filtroMaterial('billete') }).map((o) => o.id), [2]);
    assert.equal(onzasPropuestas('27,0', '0.900'), '0.7813');
  });
  test('cada tipo del esquema tiene campos; los lotes no piden año ni material', () => {
    for (const t of ['moneda', 'billete', 'medalla', 'loteMoneda', 'loteBillete', 'loteMedalla']) assert.ok(CAMPOS_REALES[t].length > 5, t);
    const lote = CAMPOS_REALES.loteMoneda.map((d) => d.k);
    assert.ok(!lote.includes('anioInicio') && !lote.includes('idMaterial') && !lote.includes('estadoLote'));
  });
});

describe('listados de administración', () => {
  test('inventario: código, existencias, publicado y estado visible', () => {
    const f = filaInventario({ id: ID, tipo: 'moneda', codigoInventario: 'MO-ECU-1978-001', denominacion: '1 sucre', estado: 'APROBADO', publicado: false, precio: '18.00',
      version: 5, cantidadTotal: '3', existencias: [{ idUbicacion: 1, codigo: 'L1', cantidad: 3 }], fotoPrincipal: { url: 'javascript:x' }, paises: [{ nombre: 'Ecuador' }], anioInicio: 1978 });
    assert.equal(f.codigo, 'MO-ECU-1978-001'); assert.equal(f.foto, null); assert.equal(f.titulo, '1 sucre');
    assert.deepEqual(estadoVisible(f), { texto: 'Aprobada · sin publicar', clase: 'chip-privada' });
    assert.equal(estadoVisible({ estado: 'BORRADOR' }).texto, 'Borrador');
    assert.equal(estadoVisible({ estado: 'APROBADO', publicado: true }).texto, 'Publicada');
  });
  test('publicaciones: activa, pausada, publicable con motivos', () => {
    const activa = filaPublicacion({ id: 'a', tipo: 'moneda', publicable: false, motivos: {}, publicacion: { activo: true, nombre: 'Sucre' } });
    const pausada = filaPublicacion({ id: 'b', tipo: 'moneda', publicable: true, motivos: {}, publicacion: { activo: false } });
    const sinFoto = filaPublicacion({ id: 'c', tipo: 'moneda', publicable: false, motivos: { fotos: 'Falta la foto.' }, publicacion: null });
    assert.deepEqual([activa.activa, activa.pausada, activa.titulo], [true, false, 'Sucre']);
    assert.deepEqual([pausada.activa, pausada.pausada, pausada.publicable], [false, true, true]);
    assert.deepEqual(sinFoto.motivos, ['Falta la foto.']);
  });
  test('selección múltiple: se conserva entre páginas; página completa; limpiar', () => {
    const s = crearSeleccion();
    const pag1 = [{ id: 'a' }, { id: 'b' }];
    s.marcarPagina(pag1, true);
    assert.ok(s.paginaCompleta(pag1));
    s.alternar('c', { id: 'c' });
    assert.deepEqual(s.ids(), ['a', 'b', 'c']);
    s.fijar('a', null, false);
    assert.equal(s.paginaCompleta(pag1), false);
    s.limpiar(); assert.equal(s.tamano, 0);
  });
  test('pausa en lote: reutiliza el endpoint individual e informa completadas, fallidas y omitidas', async () => {
    const llamadas = [];
    const filas = [{ id: 'a', activa: true }, { id: 'b', activa: true }, { id: 'c', activa: false }, { id: 'd', activa: true }];
    const r = await pausarEnLote(filas, async (id) => { llamadas.push(id); if (id === 'b') throw new Error('Otra persona la pausó.'); return {}; }, { concurrencia: 2 });
    assert.deepEqual(llamadas.sort(), ['a', 'b', 'd'], 'no llama por las que no están activas');
    assert.deepEqual(r.completadas.map((f) => f.id), ['a', 'd']);
    assert.deepEqual(r.fallidas.map((f) => [f.fila.id, f.mensaje]), [['b', 'Otra persona la pausó.']]);
    assert.deepEqual(r.omitidas.map((f) => f.fila.id), ['c']);
  });
});

describe('etiqueta «Nuevo» (modo de demostración; el backend aplica la misma regla)', () => {
  test('cuatro meses calendario, con ajuste de fin de mes; no 120 días', () => {
    assert.equal(R.restarMeses('2026-12-14', 4), '2026-08-14');
    assert.equal(R.restarMeses('2026-06-30', 4), '2026-02-28');
    assert.equal(R.restarMeses('2026-03-15', 4), '2025-11-15');
    const hoy = new Date(2026, 6, 31, 12); // 31-jul-2026, hora local
    assert.equal(R.fechaCorteNovedad(hoy), '2026-03-31');
    assert.equal(R.esNuevo('2026-04-01', hoy), true);
    assert.equal(R.esNuevo('2026-03-31', hoy), false);
  });
  test('caduca sola: la misma pieza deja de ser nueva al cumplir cuatro meses', () => {
    assert.equal(R.esNuevo('2026-08-14', new Date(2026, 11, 13, 12)), true);
    assert.equal(R.esNuevo('2026-08-14', new Date(2026, 11, 14, 12)), false);
    assert.equal(R.esNuevo('', new Date()), false);
    assert.equal(R.esNuevo('no es fecha', new Date()), false);
  });
  test('tarjeta: «Nuevo» en la esquina y sin el texto dorado superior', () => {
    const html = tarjetaPieza(piezaPublica(tarjetaApi()));
    assert.match(html, /class="sello sello-nuevo">Nuevo</);
    assert.doesNotMatch(html, /class="eyebrow"/);
    assert.doesNotMatch(tarjetaPieza(piezaPublica(tarjetaApi({ nuevo: false }))), /sello-nuevo/);
  });
});

describe('seguridad del contenido dinámico', () => {
  test('la tarjeta escapa textos del backend y no usa URLs peligrosas', () => {
    const malicioso = '<img src=x onerror=alert(1)>"\'';
    const html = tarjetaPieza(piezaPublica(tarjetaApi({ nombre: malicioso, denominacion: malicioso, material: malicioso,
      paises: [{ nombre: malicioso }], fotoPrincipal: { tipoImagen: 'ANVERSO', url: 'javascript:alert(1)' } })));
    assert.doesNotMatch(html, /<img src=x/);
    assert.doesNotMatch(html, /javascript:/);
    assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  });
});

describe('sugerencias estructuradas (preparación para Gemini, sin llamar a ningún servicio)', () => {
  const catalogos = { materiales: [{ id: 3, activo: true }, { id: 9, activo: false }], graduadores: [], paises: [{ id: 1, activo: true }] };
  test('aplica solo campos permitidos, que aplican al tipo y con ids existentes y activos', () => {
    const r = fusionarSugerencias({ tipo: 'moneda', denominacion: '', idMaterial: '' },
      { denominacion: '1 sucre', idMaterial: 3, precio: '99', idCalidad: 1, tipoEmisor: 'BANCO_PRIVADO', paises: [1], fineza: '0.720' }, catalogos);
    assert.equal(r.valores.denominacion, '1 sucre');
    assert.equal(r.valores.idMaterial, '3');
    assert.deepEqual(r.valores.paises, [1]);
    assert.equal(r.valores.precio, undefined, 'el precio nunca lo sugiere la IA');
    assert.deepEqual(Object.keys(r.sugeridos).sort(), ['denominacion', 'fineza', 'idMaterial', 'paises']);
    assert.deepEqual(r.ignorados.map((x) => x.campo).sort(), ['idCalidad', 'precio', 'tipoEmisor']);
  });
  test('no sustituye valores desconocidos o inactivos; descartar restaura el valor anterior', () => {
    const r = fusionarSugerencias({ tipo: 'moneda', idMaterial: '3', denominacion: 'x' }, { idMaterial: 9, denominacion: 'y' }, catalogos);
    assert.equal(r.valores.idMaterial, '3');
    assert.equal(r.ignorados[0].campo, 'idMaterial');
    const d = descartarSugerencia(r.valores, r.sugeridos, 'denominacion');
    assert.equal(d.valores.denominacion, 'x');
    assert.deepEqual(d.sugeridos, {});
  });
});
