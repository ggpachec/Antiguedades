/**
 * Papelera en el MODO SIMULADO (demostración) y lógica pura de la vista:
 * selección/lotes, reunir páginas y adaptación de filas. Usa la semilla
 * pública data/semilla.json; no hay red ni backend.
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
const semilla = JSON.parse(await readFile(new URL('../data/semilla.json', import.meta.url), 'utf8'));
globalThis.fetch = async (url) => {
  if (String(url) !== 'data/semilla.json') throw new Error(`petición inesperada: ${url}`);
  return { json: async () => structuredClone(semilla) };
};

let api, seleccion, adaptadores, papelera;
before(async () => {
  api = await import('../js/servicios/api.js');
  seleccion = await import('../js/admin/seleccion.js');
  adaptadores = await import('../js/servicios/adaptadores.js');
  papelera = await import('../js/vistas/papelera.js');
});

// Datos de la semilla elegidos por sus propiedades, no por su código.
const encargado = semilla.usuarios.find((u) => u.rol === 'ENCARGADO');
const conSolicitud = semilla.solicitudes.find((s) => s.piezaId)?.piezaId;
const publicadaSinSolicitud = semilla.piezas.find((p) => p.estado === 'PUBLICADA' && p.publicacion?.activo && !semilla.solicitudes.some((s) => s.piezaId === p.id));
const borrador = semilla.piezas.find((p) => p.estado === 'BORRADOR') ?? semilla.piezas.find((p) => p.id !== publicadaSinSolicitud.id && p.id !== conSolicitud);

async function versionEnPapelera(id) {
  return (await api.listarPapelera({ porPagina: 100 })).elementos.find((e) => e.id === id)?.version;
}

describe('modo simulado: sin sesión', () => {
  test('la papelera exige un encargado (401)', async () => {
    assert.equal(api.MODO, 'simulado');
    await assert.rejects(api.listarPapelera({}), (e) => e.estado === 401);
    await assert.rejects(api.eliminarPieza(borrador.id), (e) => e.estado === 401);
  });
});

describe('modo simulado: enviar a la papelera, restaurar y eliminar', () => {
  before(async () => { await api.iniciarSesion(encargado.email, encargado.clave); });

  test('una ficha publicada sale del inventario y del catálogo; su publicación se pausa y conserva el código', async () => {
    const p = publicadaSinSolicitud;
    await api.eliminarPieza(p.id, p.version ?? 1);
    assert.ok(!(await api.listarInventario()).some((x) => x.id === p.id), 'no está en el inventario');
    assert.equal(await api.obtenerPiezaPublica(p.id), null, 'no está en el catálogo');
    const r = await api.listarPapelera({});
    const fila = adaptadores.filaPapelera(r.elementos.find((e) => e.id === p.id));
    assert.equal(fila.codigo, p.codigo);
    assert.equal(fila.estadoOriginal, 'Aprobada · publicación pausada');
    assert.equal(fila.publicado, false);
    assert.ok(fila.eliminadoEn);
    await api.eliminarPieza(p.id); // repetir no falla ni cambia nada
    assert.equal((await api.listarPapelera({})).total, r.total);
  });

  test('versión distinta al enviar: 409 y sigue en el inventario', async () => {
    await assert.rejects(api.eliminarPieza(borrador.id, 999), (e) => e.estado === 409);
    assert.ok((await api.listarInventario()).some((x) => x.id === borrador.id));
  });

  test('búsqueda por código y paginación de la papelera', async () => {
    await api.eliminarPieza(borrador.id);
    const todas = await api.listarPapelera({ porPagina: 1 });
    assert.equal(todas.total, 2);
    assert.equal(todas.totalPaginas, 2);
    assert.equal(todas.elementos[0].id, borrador.id, 'la eliminada más recientemente primero');
    const q = await api.listarPapelera({ q: publicadaSinSolicitud.codigo });
    assert.deepEqual(q.elementos.map((e) => e.id), [publicadaSinSolicitud.id]);
  });

  test('restaurar: misma ficha y código, NO se republica; exige la versión vigente', async () => {
    const p = publicadaSinSolicitud;
    const v = await versionEnPapelera(p.id);
    await assert.rejects(api.restaurarPieza(p.id, v - 1), (e) => e.estado === 409);
    await assert.rejects(api.restaurarPieza(p.id), (e) => e.estado === 422);
    const r = await api.restaurarPieza(p.id, v);
    assert.equal(r.id, p.id);
    assert.equal(r.codigo, p.codigo);
    assert.equal(r.estado, 'APROBADA_PRIVADA');
    assert.equal(r.publicacion.activo, false);
    assert.equal(await api.obtenerPiezaPublica(p.id), null, 'sigue fuera del catálogo hasta publicarla de nuevo');
    await assert.rejects(api.restaurarPieza(p.id, r.version), (e) => e.estado === 409, 'ya no está en la papelera');
  });

  test('eliminar definitivamente: nunca una ficha activa', async () => {
    const p = publicadaSinSolicitud;
    await assert.rejects(api.eliminarDefinitivamente(p.id, 1), (e) => e.estado === 409 && /papelera/.test(e.message));
    assert.ok((await api.listarInventario()).some((x) => x.id === p.id));
  });

  test('registros que se conservan (solicitudes): rechazo legible y sigue en la papelera', async () => {
    assert.ok(conSolicitud, 'la semilla tiene una solicitud con pieza');
    await api.eliminarPieza(conSolicitud);
    const v = await versionEnPapelera(conSolicitud);
    await assert.rejects(api.eliminarDefinitivamente(conSolicitud, v), (e) => e.estado === 409 && /solicitud/.test(e.message));
    assert.equal(await versionEnPapelera(conSolicitud), v);
  });

  test('eliminación permitida: desaparece y su código no se vuelve a asignar', async () => {
    const v = await versionEnPapelera(borrador.id);
    const r = await api.eliminarDefinitivamente(borrador.id, v);
    assert.equal(r.resultado, 'eliminada');
    assert.equal(r.limpieza, 'completa', 'la demostración no tiene Storage: nada pendiente');
    assert.equal((await api.resumenLimpieza()).anotaciones, 0);
    assert.equal((await api.reintentarLimpieza()).pendientes, 0);
    assert.equal(await versionEnPapelera(borrador.id), undefined);
    await assert.rejects(api.obtenerPieza(borrador.id), (e) => e.estado === 404);
    const { id, codigo, estado, publicacion, version, ...datos } = structuredClone(borrador);
    const nueva = await api.crearPieza(datos);
    assert.notEqual(nueva.codigo, borrador.codigo, 'el código liberado no se reutiliza');
  });
});

describe('lógica pura de la vista', () => {
  test('filaPapelera: estado original y datos de eliminación', () => {
    const base = { id: 'a', tipo: 'moneda', denominacion: '1 sucre', version: 3, eliminadoEn: '2026-12-14T10:00:00Z', eliminadoPor: 'Encargada' };
    assert.equal(adaptadores.filaPapelera({ ...base, estado: 'BORRADOR' }).estadoOriginal, 'Borrador');
    assert.equal(adaptadores.filaPapelera({ ...base, estado: 'APROBADO' }).estadoOriginal, 'Aprobada');
    const f = adaptadores.filaPapelera({ ...base, estado: 'APROBADO', tienePublicacion: true, fotoPrincipal: { url: 'javascript:alert(1)' } });
    assert.equal(f.estadoOriginal, 'Aprobada · publicación pausada');
    assert.equal(f.foto, null, 'URLs no seguras se descartan');
    assert.deepEqual([f.version, f.eliminadoPor], [3, 'Encargada']);
  });

  test('aplicarEnLote: un resultado por fila; los fallos no se ocultan', async () => {
    const filas = [1, 2, 3, 4].map((n) => ({ id: String(n) }));
    const r = await seleccion.aplicarEnLote(filas, async (f) => {
      if (f.id === '2') throw Object.assign(new Error('No se puede eliminar porque tiene 1 solicitud(es).'), { estado: 409 });
      if (f.id === '4') throw Object.assign(new Error('Pendiente de migración.'), { estado: 501 });
    });
    assert.deepEqual(r.completadas.map((f) => f.id), ['1', '3']);
    assert.deepEqual(r.fallidas.map((x) => [x.fila.id, x.estado]), [['2', 409], ['4', 501]]);
    assert.deepEqual(r.sinProcesar, []);
  });

  test('aplicarEnLote: detener deja el resto sin procesar (no cuenta como error ni como éxito)', async () => {
    const control = new AbortController();
    const hechas = [];
    const filas = [1, 2, 3, 4, 5].map((n) => ({ id: String(n) }));
    const r = await seleccion.aplicarEnLote(filas, async (f) => { hechas.push(f.id); if (f.id === '2') control.abort(); }, { concurrencia: 1, senal: control.signal });
    assert.deepEqual(hechas, ['1', '2']);
    assert.deepEqual(r.completadas.map((f) => f.id), ['1', '2']);
    assert.deepEqual(r.sinProcesar.map((f) => f.id), ['3', '4', '5']);
    assert.equal(r.fallidas.length, 0);
  });

  test('aplicarEnLote respeta la concurrencia', async () => {
    let activas = 0, maximo = 0;
    await seleccion.aplicarEnLote(Array.from({ length: 7 }, (_, i) => ({ id: i })), async () => {
      activas += 1; maximo = Math.max(maximo, activas); await new Promise((r) => setTimeout(r, 5)); activas -= 1;
    }, { concurrencia: 2 });
    assert.equal(maximo, 2);
  });

  test('reunirTodas: lee todas las páginas antes de actuar, sin duplicados y con tope', async () => {
    const datos = Array.from({ length: 5 }, (_, i) => ({ id: `p${i}` }));
    const pedidas = [];
    const listar = async ({ pagina, porPagina }) => { pedidas.push(pagina); return { elementos: datos.slice((pagina - 1) * porPagina, pagina * porPagina), totalPaginas: Math.ceil(datos.length / porPagina) }; };
    const r = await seleccion.reunirTodas(listar, { porPagina: 2 });
    assert.deepEqual(r.elementos.map((e) => e.id), datos.map((e) => e.id));
    assert.equal(r.completo, true);
    assert.deepEqual(pedidas, [1, 2, 3]);
    const tope = await seleccion.reunirTodas(listar, { porPagina: 2, maximo: 3 });
    assert.deepEqual([tope.elementos.length, tope.completo], [3, false]);
    assert.deepEqual((await seleccion.reunirTodas(async () => ({ elementos: [], totalPaginas: 0 }))).elementos, []);
  });

  test('selección: sobrevive a la paginación y se actualiza con la versión vigente', () => {
    const s = seleccion.crearSeleccion();
    s.marcarPagina([{ id: 'a', version: 1 }, { id: 'b', version: 1 }], true);
    s.fijar('a', { id: 'a', version: 2 }, true);
    assert.deepEqual(s.elementos().map((f) => [f.id, f.version]), [['a', 2], ['b', 1]]);
  });

  test('aviso de limpieza pendiente: solo si hay anotaciones y la migración está aplicada', () => {
    const t = adaptadores.textoLimpiezaPendiente;
    assert.equal(t({ disponible: false, anotaciones: 5, archivos: 5 }), '');
    assert.equal(t({ disponible: true, anotaciones: 0, archivos: 0 }), '');
    assert.equal(t(null), '');
    assert.match(t({ disponible: true, anotaciones: 3, archivos: 2, conError: 0 }), /^2 archivos de fichas ya eliminadas están pendientes de borrar en Storage\. Se reintenta automáticamente\.$/);
    assert.match(t({ disponible: true, anotaciones: 2, archivos: 1, conError: 1 }), /^1 archivo .* está pendiente .*el último intento falló\.$/);
    assert.match(t({ disponible: true, anotaciones: 1, archivos: 0 }), /carpetas de fichas ya eliminadas/);
  });

  test('texto del botón: contador solo si hay fichas', () => {
    assert.equal(papelera.textoBotonPapelera(0), 'Papelera');
    assert.equal(papelera.textoBotonPapelera(null), 'Papelera');
    assert.equal(papelera.textoBotonPapelera(4), 'Papelera (4)');
  });
});
