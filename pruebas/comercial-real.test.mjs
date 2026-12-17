/**
 * Fase 9 en MODO REAL contra un backend FALSO en memoria (fetch sustituido):
 * cuentas de clientes, favoritos, solicitudes, diapositivas (JSON y
 * multipart), promociones y etiquetas. Además, adaptadores puros y el reparto
 * de etiquetas en hojas. Ninguna petición sale de este proceso.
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

const PIEZA = '2bd16000-0000-4000-8000-000000000001';
const PROMO = '2bd16000-0000-4000-8000-0000000000aa';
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

let api; let A; let E;
before(async () => {
  api = await import('../js/servicios/api.js');
  A = await import('../js/servicios/adaptadores.js');
  E = await import('../js/vistas/etiquetas-real.js');
});
beforeEach(() => { llamadas.length = 0; rutas = {}; });
const ultima = () => llamadas.at(-1);
const cuerpo = (l) => JSON.parse(l.init.body);
const cliente = { id_usuario: 'u1', nombre: 'Ana', email: 'ana@ejemplo.test', celular: null, rol: 'CLIENTE', preferencias: ['MONEDAS_ECUADOR', 'BILLETES'], avisos_novedades: true };

describe('adaptadores de la fase 9', () => {
  test('preferencias: nombres de la interfaz ⇄ códigos del esquema (los desconocidos se descartan)', () => {
    const codigos = A.preferenciasACodigos(['Monedas de Ecuador', 'Billetes', 'Inventada']);
    assert.deepEqual(codigos, ['MONEDAS_ECUADOR', 'BILLETES']);
    assert.deepEqual(A.preferenciasANombres(codigos), ['Monedas de Ecuador', 'Billetes']);
  });

  test('usuario cliente: nombres de preferencias y favoritos; el encargado queda igual', () => {
    const v = A.usuarioVista(cliente, [PIEZA]);
    assert.deepEqual(v.preferencias, ['Monedas de Ecuador', 'Billetes']);
    assert.deepEqual(v.favoritos, [PIEZA]);
    const encargado = { id: 'x', rol: 'ENCARGADO', nombre: 'E' };
    assert.equal(A.usuarioVista(encargado, []), encargado);
  });

  test('diapositiva pública: URLs no seguras se descartan', () => {
    const d = A.diapositivaPublica({ id: 'd1', titulo: 'T', recurso: { tipo: 'imagen', src: 'javascript:alert(1)', alt: '' }, botones: [] });
    assert.notEqual(d.recurso.src, 'javascript:alert(1)');
    assert.ok(!String(d.recurso.src ?? '').startsWith('javascript:'));
  });

  test('etiqueta desde la ficha: material solo en monedas y medallas; descripción recortada', () => {
    const base = { id: PIEZA, codigoInventario: 'MO-0001', denominacion: '1 sucre', anioInicio: 1978, paises: [{ nombre: 'ECUADOR' }], material: 'Níquel',
      calidadCodigo: 'VF', codigoCatalogo: 'KM 83', precio: '18.00', descripcion: 'x'.repeat(80), tipoEmision: 'CONMEMORATIVA', graduador: 'Sin graduar' };
    const m = A.etiquetaDesdeFicha({ ...base, tipo: 'moneda' });
    assert.equal(m.material, 'Níquel');
    assert.equal(m.codigoCatalogo, 'KM 83');
    assert.equal(m.inferior.length, 61);
    assert.ok(!m.superior.includes('Sin graduar'));
    assert.equal(A.etiquetaDesdeFicha({ ...base, tipo: 'billete' }).material, '');
  });

  test('fila de publicación con la promoción vigente', () => {
    const f = A.filaPublicacion({ id: PIEZA, tipo: 'moneda', precio: '18.00', publicacion: { activo: true },
      promocion: { id: PROMO, estado: 'VIGENTE', descuentoPorcentaje: 15, precioPromocional: '15.30', inicio: '2026-12-16', fin: '2026-12-31' } });
    assert.equal(f.tienePublicacion, true);
    assert.equal(f.promocion.precioPromocional, '15.30');
    assert.equal(A.filaPublicacion({ id: PIEZA, tipo: 'moneda', publicacion: null }).promocion, null);
  });
});

describe('cuenta del cliente en modo real', () => {
  test('registro: envía códigos de preferencia y el consentimiento; carga favoritos de la sesión', async () => {
    rutas['POST /api/cuenta/registro'] = () => ({ estado: 201, cuerpo: { ...cliente, favoritos: [] } });
    rutas['GET /api/cuenta/favoritos/ids'] = () => ({ cuerpo: [] });
    const u = await api.registrarCliente({ nombre: 'Ana', email: 'ana@ejemplo.test', clave: 'una frase de contraseña larga', preferencias: ['Billetes'], aceptaPrivacidad: true });
    const envio = cuerpo(llamadas.find((l) => l.ruta === '/api/cuenta/registro'));
    assert.deepEqual(envio.preferencias, ['BILLETES']);
    assert.equal(envio.aceptaPrivacidad, true);
    assert.equal(envio.rol, undefined);
    assert.equal(u.rol, 'CLIENTE');
    assert.ok(!JSON.stringify([...almacen.values()]).includes('ana@ejemplo.test'), 'nada de la cuenta en localStorage');
  });

  test('favoritos: alterna con PUT y DELETE según la sesión', async () => {
    rutas['GET /api/sesion'] = () => ({ cuerpo: cliente });
    rutas['GET /api/cuenta/favoritos/ids'] = () => ({ cuerpo: [] });
    await api.usuarioActual();
    rutas[`PUT /api/cuenta/favoritos/${PIEZA}`] = () => ({ cuerpo: { favorito: true } });
    rutas[`DELETE /api/cuenta/favoritos/${PIEZA}`] = () => ({ cuerpo: { favorito: false } });
    assert.equal(await api.alternarFavorito(PIEZA), true);
    assert.equal(ultima().metodo, 'PUT');
    assert.equal(await api.alternarFavorito(PIEZA), false);
    assert.equal(ultima().metodo, 'DELETE');
  });

  test('vistas: solo con sesión de cliente y sin romper la ficha si fallan', async () => {
    rutas['GET /api/sesion'] = () => ({ cuerpo: cliente });
    rutas['GET /api/cuenta/favoritos/ids'] = () => ({ cuerpo: [] });
    await api.usuarioActual();
    rutas[`POST /api/cuenta/vistos/${PIEZA}`] = () => ({ estado: 500, cuerpo: { mensaje: 'x' } });
    await api.registrarVista(PIEZA); // no lanza
    rutas['GET /api/sesion'] = () => ({ cuerpo: { id: 'e', rol: 'ENCARGADO', nombre: 'E' } });
    await api.usuarioActual();
    llamadas.length = 0;
    await api.registrarVista(PIEZA);
    assert.equal(llamadas.length, 0, 'el encargado no deja historial');
  });

  test('solicitudes del cliente y gestión del encargado', async () => {
    rutas['POST /api/cuenta/solicitudes'] = () => ({ estado: 201, cuerpo: { id: 's1', tipo: 'INFORMACION', estado: 'PENDIENTE' } });
    await api.crearSolicitud({ piezaId: PIEZA, tipo: 'INFORMACION', mensaje: '¿Tiene certificado?' });
    assert.deepEqual(cuerpo(ultima()), { piezaId: PIEZA, tipo: 'INFORMACION', mensaje: '¿Tiene certificado?' });
    rutas['PATCH /api/admin/solicitudes/s1'] = () => ({ cuerpo: { id: 's1', estado: 'ATENDIDA' } });
    await api.cambiarEstadoSolicitud('s1', 'ATENDIDA');
    assert.deepEqual(cuerpo(ultima()), { estado: 'ATENDIDA' });
    rutas['PUT /api/cuenta/clave'] = () => ({ estado: 204 });
    await api.cambiarClave('actual', 'una frase de contraseña nueva');
    assert.deepEqual(cuerpo(ultima()), { claveActual: 'actual', claveNueva: 'una frase de contraseña nueva' });
  });
});

describe('diapositivas, promociones y etiquetas en modo real', () => {
  const respuestaDiapositiva = { id: 'd1', orden: 1, titulo: 'T', recurso: { tipo: 'ninguno' }, botones: [], estado: 'PUBLICADA', piezas: {} };

  test('diapositiva sin imagen nueva: JSON; con data URL: multipart con «datos» e «imagen»', async () => {
    rutas['POST /api/admin/inicio/diapositivas'] = () => ({ estado: 201, cuerpo: respuestaDiapositiva });
    await api.crearDiapositiva({ titulo: 'T', recurso: { tipo: 'imagen', src: 'https://storage.test/firmada/x.webp', alt: 'a' }, botones: [] });
    assert.equal(typeof ultima().init.body, 'string', 'la imagen guardada no se reenvía');
    assert.deepEqual(cuerpo(ultima()).recurso, { tipo: 'imagen', alt: 'a' });

    const png = 'data:image/png;base64,' + Buffer.from('png-falso').toString('base64');
    await api.crearDiapositiva({ titulo: 'T', recurso: { tipo: 'imagen', src: png, alt: '' }, botones: [{ texto: 'Ver', destino: { tipo: 'catalogo' } }] });
    const fd = ultima().init.body;
    assert.ok(fd instanceof FormData);
    assert.equal(JSON.parse(fd.get('datos')).botones[0].destino.tipo, 'catalogo');
    assert.equal(fd.get('imagen').type, 'image/png');
    assert.equal(JSON.parse(fd.get('datos')).recurso.src, undefined, 'la data URL no viaja en el JSON');
  });

  test('promociones: rutas por publicación, sin cambiar el precio', async () => {
    const r = { promociones: [], precio: '18.00' };
    rutas[`POST /api/admin/publicaciones/${PIEZA}/promociones`] = () => ({ estado: 201, cuerpo: r });
    rutas[`PUT /api/admin/publicaciones/${PIEZA}/promociones/${PROMO}`] = () => ({ cuerpo: r });
    rutas[`POST /api/admin/publicaciones/${PIEZA}/promociones/${PROMO}/retirar`] = () => ({ cuerpo: r });
    await api.crearPromocion(PIEZA, { descuento: '15', nombre: null, inicio: null, fin: '2026-12-31' });
    assert.equal(cuerpo(ultima()).precio, undefined);
    await api.editarPromocion(PIEZA, PROMO, { descuento: '20', fin: '2026-12-31' });
    assert.equal(ultima().metodo, 'PUT');
    await api.retirarPromocion(PIEZA, PROMO);
    assert.match(ultima().ruta, /\/retirar$/);
  });

  test('etiquetas: datos por ids y hojas de 30; personalizar no toca la ficha', async () => {
    rutas['POST /api/admin/etiquetas/datos'] = () => ({ cuerpo: { elementos: [], noDisponibles: [] } });
    await api.datosEtiquetas([PIEZA]);
    assert.deepEqual(cuerpo(ultima()), { piezas: [PIEZA] });

    const datos = { id: PIEZA, tipo: 'moneda', codigoInventario: 'MO-0001', denominacion: '1 sucre', anioInicio: 1978, paises: [{ nombre: 'ECUADOR' }], precio: '18.00' };
    const copia = structuredClone(datos);
    const { total, hojas } = E.hojasEtiquetas([{ datos, cantidad: 25, ajustes: {} }, { datos, cantidad: 10, ajustes: { denominacion: 'Un sucre', precio: '$ 20' } }]);
    assert.equal(total, 35);
    assert.deepEqual(hojas.map((h) => h.length), [30, 5]);
    assert.equal(hojas[1][4].denominacion, 'Un sucre');
    assert.equal(hojas[1][4].precioTexto, '$ 20');
    assert.deepEqual(datos, copia, 'la ficha no cambia');
    const html = E.etiquetaHTML(E.textosEtiqueta(datos, { inferior: '<script>x</script>' }), '26');
    assert.ok(html.includes('&lt;script&gt;'), 'texto escapado');
    assert.ok(html.includes('MO-0001 · 26'));
  });
});
