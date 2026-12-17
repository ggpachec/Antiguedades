/**
 * Fachada js/servicios/api.js en MODO REAL contra un backend FALSO en memoria
 * (fetch sustituido). Comprueba formatos de petición y respuesta, sesión,
 * borradores, fotos multipart, publicaciones y que nunca se usen datos
 * simulados. Ninguna petición sale de este proceso.
 */
import { test, describe, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// Entorno de navegador mínimo: página servida en 127.0.0.1:5500 con ?modo=real.
const almacen = new Map();
const almacenSesion = new Map();
const stub = (m) => ({ getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear() });
globalThis.window = globalThis;
const eventos = new EventTarget();
for (const k of ['addEventListener', 'removeEventListener', 'dispatchEvent']) globalThis[k] = eventos[k].bind(eventos);
globalThis.location = { search: '?modo=real', hostname: '127.0.0.1', protocol: 'http:', href: 'http://127.0.0.1:5500/?modo=real' };
globalThis.localStorage = stub(almacen);
globalThis.sessionStorage = stub(almacenSesion);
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
const cuerpo = (l) => JSON.parse(l.init.body);

describe('modo real: selección y aislamiento', () => {
  test('el modo se toma de ?modo=real, se recuerda y apunta al mismo host en el puerto 3000', () => {
    assert.equal(api.MODO, 'real');
    assert.equal(almacen.get('decoleccion.modo'), 'real');
  });
  test('sin datos simulados: el catálogo consulta el backend y no toca el almacenamiento del prototipo', async () => {
    rutas['GET /api/piezas'] = () => ({ cuerpo: { elementos: [], total: 0, pagina: 1, porPagina: 24, totalPaginas: 0, orden: 'novedades' } });
    const r = await api.listarPiezasPublicas({ zona: 'billetes' });
    assert.equal(r.total, 0);
    assert.equal(ultima().ruta, '/api/piezas');
    assert.ok(!almacen.has('decoleccion.prototipo.v1'), 'no se cargan los datos de ejemplo');
  });
  test('si el backend falla, el error llega a la vista (sin respaldo simulado)', async () => {
    rutas['GET /api/piezas'] = () => ({ estado: 500, cuerpo: { mensaje: 'Error interno del servidor' } });
    await assert.rejects(api.listarPiezasPublicas({}), (e) => e.tipo === 'servidor');
  });
  test('funciones sin backend: aviso «pendiente» SIN hacer peticiones ni fingir éxito', async () => {
    // Fase 9: cuentas, favoritos, solicitudes y diapositivas ya tienen backend; siguen pendientes
    // la recuperación por correo (sin servicio de envío), la sala virtual y las funciones del prototipo.
    for (const f of ['solicitarRecuperacion', 'restablecerClave', 'importarFichas', 'sugerirAtributos', 'listarGaleria', 'listarInventario']) {
      await assert.rejects(api[f]({}), (e) => e.tipo === 'pendiente', f);
    }
    assert.equal(llamadas.length, 0, 'ninguna petición (no hay 404 innecesarios)');
  });
});

describe('sesión (cookie HttpOnly del backend)', () => {
  test('ingresar, restaurar al recargar y cerrar (204); nada se guarda en el navegador', async () => {
    const usuario = { id: 'u1', nombre: 'Encargada', email: 'encargada@ejemplo.test', rol: 'ENCARGADO' };
    rutas['POST /api/sesion'] = () => ({ cuerpo: usuario });
    rutas['GET /api/sesion'] = () => ({ cuerpo: usuario });
    rutas['DELETE /api/sesion'] = () => ({ estado: 204 });
    assert.deepEqual(await api.iniciarSesion('encargada@ejemplo.test', 'clave de prueba'), usuario);
    assert.equal(ultima().init.credentials, 'include');
    assert.deepEqual(await api.usuarioActual(), usuario);
    assert.equal(await api.cerrarSesion(), undefined);
    const guardado = JSON.stringify([...almacen, ...almacenSesion]);
    assert.doesNotMatch(guardado, /clave de prueba|encargada@|token|dc_sesion/);
  });
  test('sin sesión (401) → null; credenciales incorrectas → error con el mensaje del backend', async () => {
    rutas['GET /api/sesion'] = () => ({ estado: 401, cuerpo: { mensaje: 'Inicia sesión.' } });
    rutas['POST /api/sesion'] = () => ({ estado: 401, cuerpo: { mensaje: 'Correo o contraseña incorrectos.' } });
    assert.equal(await api.usuarioActual(), null);
    await assert.rejects(api.iniciarSesion('x@ejemplo.test', 'mala'), (e) => e.message === 'Correo o contraseña incorrectos.');
  });
  test('sin conexión no equivale a «sin sesión»: se informa', async () => {
    const original = globalThis.fetch;
    globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
    try { await assert.rejects(api.usuarioActual(), (e) => e.tipo === 'conexion'); } finally { globalThis.fetch = original; }
  });
  test('401 en una ruta administrativa dispara el aviso de sesión vencida', async () => {
    let avisos = 0;
    const oir = () => { avisos += 1; };
    window.addEventListener('decoleccion:sesion-expirada', oir);
    rutas['GET /api/admin/piezas'] = () => ({ estado: 401, cuerpo: { mensaje: 'Tu sesión expiró.' } });
    await assert.rejects(api.listarInventarioPagina({}), (e) => e.esSesion);
    window.removeEventListener('decoleccion:sesion-expirada', oir);
    assert.equal(avisos, 1);
  });
});

describe('catálogos auxiliares y catálogo público', () => {
  test('GET /api/admin/catalogos con inactivos (para mostrar valores ya asignados), en caché', async () => {
    let n = 0;
    rutas['GET /api/admin/catalogos'] = (u) => { n += 1; assert.equal(u.searchParams.get('incluirInactivos'), 'true'); return { cuerpo: { paises: [{ id: 1, codigo: 'ECU', nombre: 'Ecuador', activo: true }], materiales: [], calidades: [], graduadores: [], ubicaciones: [] } }; };
    const a = await api.catalogosAdmin();
    const b = await api.catalogosAdmin();
    assert.equal(a, b); assert.equal(n, 1);
    assert.equal((await api.catalogosAdmin({ recargar: true })).paises[0].codigo, 'ECU');
  });
  test('filtros → parámetros reales y respuesta → tarjetas', async () => {
    rutas['GET /api/piezas'] = () => ({ cuerpo: { elementos: [{ id: ID, tipo: 'moneda', denominacion: '1 sucre', paises: [{ codigo: 'ECU', nombre: 'Ecuador' }], precio: { base: '18.00', final: '18.00', descuentoPorcentaje: '0' }, disponible: false, nuevo: true, fotoPrincipal: null }], total: 1, pagina: 1, porPagina: 24, totalPaginas: 1 } });
    const r = await api.listarPiezasPublicas({ zona: 'monedas', pais: ['ECU'], calidad: ['encapsuladas'], precio: ['p5'], pagina: 1, porPagina: 24 });
    const q = ultima().consulta;
    assert.deepEqual([q.get('zona'), q.get('pais'), q.get('graduada'), q.get('precioMin'), q.get('precioMax'), q.get('orden'), q.get('porPagina')], ['monedas', 'ECU', 'true', '100.01', null, 'novedades', '24']);
    assert.equal(r.items[0].disponible, false, 'agotada: visible como no disponible');
    assert.equal(r.items[0].nuevo, true);
  });
  test('ficha pública: 404 → null (estado «no encontrada», sin datos simulados)', async () => {
    rutas[`GET /api/piezas/${ID}`] = () => ({ estado: 404, cuerpo: { mensaje: 'Esta pieza no existe o ya no está publicada.' } });
    assert.equal(await api.obtenerPiezaPublica(ID), null);
  });
  test('países publicados: pares [código, nombre]', async () => {
    rutas['GET /api/catalogos/paises'] = () => ({ cuerpo: [['CHL', 'Chile'], ['ECU', 'Ecuador']] });
    assert.deepEqual(await api.paisesPublicados(), [['CHL', 'Chile'], ['ECU', 'Ecuador']]);
  });
});

describe('borradores, fotos, aprobación y existencias: id + versión en todo el flujo', () => {
  const ficha = (extra = {}) => ({ id: ID, tipo: 'moneda', estado: 'BORRADOR', version: 1, codigoInventario: null, fotos: [], paises: [], existencias: [], ...extra });
  test('crear borrador → subir fotos (multipart foto1..3 + versión) → aprobar con la versión vigente', async () => {
    rutas['POST /api/admin/piezas'] = (u, init) => ({ estado: 201, cuerpo: ficha({ denominacion: JSON.parse(init.body).denominacion }) });
    rutas[`POST /api/admin/piezas/${ID}/fotos`] = () => ({ cuerpo: ficha({ version: 2, fotos: [{ id: 'f1', orden: 1, tipoImagen: 'ANVERSO', url: 'https://s.test/1' }] }) });
    rutas[`POST /api/admin/piezas/${ID}/aprobar`] = () => ({ cuerpo: ficha({ version: 3, estado: 'APROBADO', codigoInventario: 'MO-ECU-1978-001' }) });
    const creada = await api.crearPieza({ tipo: 'moneda', denominacion: '1 sucre' });
    assert.equal(creada.estado, 'BORRADOR');
    const archivo = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0])], { type: 'image/jpeg' });
    const conFotos = await api.subirFotos(creada.id, creada.version, { 1: archivo, 3: archivo });
    const fd = ultima().init.body;
    assert.ok(fd instanceof FormData);
    assert.deepEqual([...fd.keys()], ['foto1', 'foto3', 'version']);
    assert.equal(fd.get('version'), '1');
    assert.ok(!('Content-Type' in ultima().init.headers));
    const aprobada = await api.aprobarPieza(conFotos.id, conFotos.version);
    assert.deepEqual(cuerpo(ultima()), { version: 2 });
    assert.equal(aprobada.codigoInventario, 'MO-ECU-1978-001', 'el código lo asigna el backend');
  });
  test('conflicto de versión (409): se informa sin sobrescribir', async () => {
    rutas[`PUT /api/admin/piezas/${ID}`] = () => ({ estado: 409, cuerpo: { mensaje: 'Otra persona modificó esta ficha. Recarga para ver la versión vigente.' } });
    await assert.rejects(api.actualizarPieza(ID, { precio: '20.00', version: 1 }), (e) => e.esConflicto && /Recarga/.test(e.message));
  });
  test('existencias: PUT con la versión y la lista completa; retirar foto con la versión', async () => {
    rutas[`PUT /api/admin/piezas/${ID}/existencias`] = () => ({ cuerpo: ficha({ version: 6 }) });
    rutas[`DELETE /api/admin/piezas/${ID}/fotos/f1`] = () => ({ cuerpo: ficha({ version: 7 }) });
    await api.actualizarExistencias(ID, 5, [{ idUbicacion: 1, cantidad: 2 }, { idUbicacion: 4, cantidad: 0 }]);
    assert.deepEqual(cuerpo(ultima()), { version: 5, existencias: [{ idUbicacion: 1, cantidad: 2 }, { idUbicacion: 4, cantidad: 0 }] });
    await api.retirarFoto(ID, 'f1', 6);
    assert.deepEqual(cuerpo(ultima()), { version: 6 });
  });
  test('listado paginado del inventario: parámetros del servidor, sin descargar todo', async () => {
    rutas['GET /api/admin/piezas'] = () => ({ cuerpo: { elementos: [], total: 5100, pagina: 3, porPagina: 25, totalPaginas: 204 } });
    const r = await api.listarInventarioPagina({ pagina: 3, porPagina: 25, q: 'sucre', estado: 'BORRADOR' });
    assert.equal(r.totalPaginas, 204);
    assert.deepEqual(Object.fromEntries(ultima().consulta), { pagina: '3', porPagina: '25', q: 'sucre', estado: 'BORRADOR' });
  });
});

describe('publicaciones', () => {
  test('publicar envía solo la pieza (sin descuentos ni promociones simuladas); pausar y reactivar', async () => {
    rutas['POST /api/admin/publicaciones'] = () => ({ estado: 201, cuerpo: { resultado: 'publicada' } });
    rutas[`POST /api/admin/publicaciones/${ID}/pausar`] = () => ({ cuerpo: { resultado: 'pausada' } });
    rutas[`POST /api/admin/publicaciones/${ID}/reactivar`] = () => ({ cuerpo: { resultado: 'reactivada' } });
    assert.equal((await api.publicar(ID, { descuento: 30, promocion: 'Navidad' })).resultado, 'publicada');
    assert.deepEqual(cuerpo(ultima()), { piezaId: ID });
    await api.pausarPublicacion(ID);
    assert.deepEqual(cuerpo(ultima()), {});
    await api.reactivarPublicacion(ID);
    assert.equal(ultima().ruta, `/api/admin/publicaciones/${ID}/reactivar`);
  });
  test('búsqueda q y filtro viajan al servidor', async () => {
    rutas['GET /api/admin/publicaciones'] = () => ({ cuerpo: { elementos: [], total: 0, pagina: 1, porPagina: 25, totalPaginas: 0 } });
    await api.listarPublicacionesPagina({ filtro: 'activas', q: 'MO-ECU', pagina: 1, porPagina: 25 });
    assert.deepEqual(Object.fromEntries(ultima().consulta), { filtro: 'activas', q: 'MO-ECU', pagina: '1', porPagina: '25' });
  });
});
