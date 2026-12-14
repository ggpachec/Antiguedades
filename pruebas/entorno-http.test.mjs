/**
 * Selección de modo, dirección del backend y cliente HTTP (fetch falso:
 * sin red, sin backend real).
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { resolverModo, resolverApiBase, CONFIG } from '../js/config/entorno.js';
import { crearClienteHttp, crearUltimaPeticion, unaALaVez, enLotes, qs, ErrorApi, MENSAJES_HTTP } from '../js/servicios/http.js';

describe('selección de modo', () => {
  test('por defecto: demostración (GitHub Pages sigue igual)', () => {
    assert.equal(CONFIG.modoPorDefecto, 'simulado');
    assert.deepEqual(resolverModo({}), { modo: 'simulado', guardar: null });
  });
  test('?modo=real cambia y se recuerda; ?modo=simulado vuelve', () => {
    assert.deepEqual(resolverModo({ busqueda: '?modo=real' }), { modo: 'real', guardar: 'real' });
    assert.deepEqual(resolverModo({ busqueda: '', guardado: 'real' }), { modo: 'real', guardar: null });
    assert.deepEqual(resolverModo({ busqueda: '?modo=simulado', guardado: 'real' }), { modo: 'simulado', guardar: 'simulado' });
  });
  test('valores desconocidos se ignoran', () => {
    assert.equal(resolverModo({ busqueda: '?modo=produccion', guardado: 'otro' }).modo, 'simulado');
  });
});

describe('dirección del backend', () => {
  test('mismo nombre de host que la página (no mezcla localhost con 127.0.0.1)', () => {
    assert.equal(resolverApiBase({ protocol: 'http:', hostname: '127.0.0.1' }), 'http://127.0.0.1:3000/api');
    assert.equal(resolverApiBase({ protocol: 'http:', hostname: 'localhost' }), 'http://localhost:3000/api');
  });
  test('fuera de desarrollo y en file:// no hay backend configurado', () => {
    assert.equal(resolverApiBase({ protocol: 'https:', hostname: 'usuario.github.io' }), null);
    assert.equal(resolverApiBase({ protocol: 'file:', hostname: '' }), null);
  });
  test('una dirección explícita en la configuración tiene prioridad', () => {
    assert.equal(resolverApiBase({ protocol: 'https:', hostname: 'x' }, { ...CONFIG, apiBase: 'https://api.ejemplo.test/api/' }), 'https://api.ejemplo.test/api');
  });
});

/** fetch falso: registra cada llamada y responde según `responder(url, init)`. */
function fetchFalso(responder) {
  const llamadas = [];
  const fn = async (url, init) => {
    llamadas.push({ url, init });
    const r = await responder(url, init);
    if (r instanceof Error) throw r;
    const { estado = 200, cuerpo, cabeceras = {} } = r;
    const texto = cuerpo === undefined ? '' : typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo);
    return { status: estado, ok: estado >= 200 && estado < 300, headers: { get: (k) => cabeceras[k] ?? null }, text: async () => texto };
  };
  return { fn, llamadas };
}
const cliente = (responder, extra = {}) => {
  const f = fetchFalso(responder);
  return { ...crearClienteHttp({ base: 'http://127.0.0.1:3000/api', fetch: f.fn, ...extra }), llamadas: f.llamadas };
};

describe('cliente HTTP', () => {
  test('credentials include, JSON con Content-Type y sin cabecera Origin manual', async () => {
    const c = cliente(() => ({ cuerpo: { ok: true } }));
    assert.deepEqual(await c.pedir('POST', '/sesion', { cuerpo: { email: 'a@b.test', clave: 'x' } }), { ok: true });
    const { url, init } = c.llamadas[0];
    assert.equal(url, 'http://127.0.0.1:3000/api/sesion');
    assert.equal(init.credentials, 'include');
    assert.equal(init.headers['Content-Type'], 'application/json');
    assert.ok(!('Origin' in init.headers), 'el navegador pone Origin; el código nunca lo fija');
    assert.equal(init.body, JSON.stringify({ email: 'a@b.test', clave: 'x' }));
  });
  test('FormData viaja sin Content-Type (el navegador agrega el boundary)', async () => {
    const c = cliente(() => ({ cuerpo: {} }));
    const fd = new FormData(); fd.append('version', '3');
    await c.pedir('POST', '/admin/piezas/x/fotos', { cuerpo: fd });
    assert.equal(c.llamadas[0].init.body, fd);
    assert.ok(!('Content-Type' in c.llamadas[0].init.headers));
  });
  test('204 devuelve null; la consulta repite parámetros multivalor', async () => {
    const c = cliente(() => ({ estado: 204 }));
    assert.equal(await c.pedir('DELETE', '/sesion'), null);
    await c.pedir('GET', '/piezas', { consulta: { pais: ['ECU', 'CHL'], q: '', graduada: false, pagina: 2 } });
    assert.equal(c.llamadas[1].url, 'http://127.0.0.1:3000/api/piezas?pais=ECU&pais=CHL&pagina=2');
    assert.equal(qs({ a: [1, null, 2], b: undefined }), 'a=1&a=2');
  });
  test('422 con detalle por campo → tipo validación', async () => {
    const c = cliente(() => ({ estado: 422, cuerpo: { mensaje: 'Hay campos por corregir.', detalle: { precio: 'Obligatorio.' } } }));
    await assert.rejects(c.pedir('POST', '/admin/piezas', { cuerpo: {} }), (e) => e instanceof ErrorApi && e.esValidacion && e.detalle.precio === 'Obligatorio.' && e.message === 'Hay campos por corregir.');
  });
  test('401 fuera de /sesion avisa sesión vencida; en /sesion no (credenciales)', async () => {
    let avisos = 0;
    const c = cliente(() => ({ estado: 401, cuerpo: { mensaje: 'Inicia sesión.' } }), { alExpirarSesion: () => { avisos += 1; } });
    await assert.rejects(c.pedir('GET', '/admin/piezas'), (e) => e.esSesion);
    await assert.rejects(c.pedir('POST', '/sesion', { cuerpo: {} }), (e) => e.estado === 401);
    assert.equal(avisos, 1);
  });
  test('403, 404, 409, 413, 429 y 500: tipos distintos; mensajes del backend o genéricos', async () => {
    const casos = [[403, 'permiso'], [404, 'noEncontrado'], [409, 'conflicto'], [413, 'tamano'], [429, 'limite'], [500, 'servidor'], [503, 'servidor'], [400, 'solicitud']];
    for (const [estado, tipo] of casos) {
      const c = cliente(() => ({ estado, cuerpo: estado === 500 ? 'no es JSON' : { mensaje: `m${estado}` }, cabeceras: { 'Retry-After': '30' } }));
      await assert.rejects(c.pedir('GET', '/x'), (e) => e.tipo === tipo && e.message === (estado === 500 ? MENSAJES_HTTP.servidor : `m${estado}`)
        && (estado !== 429 || e.reintentarEn === 30));
    }
  });
  test('sin conexión y tiempo agotado → tipo conexión (distinto de validación o sesión)', async () => {
    const c = cliente(() => new TypeError('Failed to fetch'));
    await assert.rejects(c.pedir('GET', '/piezas'), (e) => e.esConexion && e.message === MENSAJES_HTTP.conexion);
    const lento = cliente((url, init) => new Promise((_, rechazar) => init.signal.addEventListener('abort', () => rechazar(new Error('abort')))), { tiempoEsperaMs: 20 });
    await assert.rejects(lento.pedir('GET', '/piezas'), (e) => e.esConexion && e.message === MENSAJES_HTTP.tiempo);
  });
  test('sin dirección configurada no hace peticiones', async () => {
    const f = fetchFalso(() => ({}));
    const c = crearClienteHttp({ base: null, fetch: f.fn });
    await assert.rejects(c.pedir('GET', '/piezas'), (e) => e.esConexion && e.message === MENSAJES_HTTP.sinConfiguracion);
    assert.equal(f.llamadas.length, 0);
  });
});

describe('peticiones repetidas y concurrencia', () => {
  test('búsquedas: la respuesta vieja se descarta y su petición se cancela', async () => {
    const u = crearUltimaPeticion();
    const senales = [];
    const lenta = u.ejecutar((s) => { senales.push(s); return new Promise((ok) => setTimeout(() => ok('vieja'), 30)); });
    const rapida = u.ejecutar((s) => { senales.push(s); return Promise.resolve('nueva'); });
    assert.deepEqual(await rapida, { vigente: true, valor: 'nueva' });
    assert.equal((await lenta).vigente, false);
    assert.equal(senales[0].aborted, true);
  });
  test('doble clic: una sola ejecución en curso', async () => {
    let n = 0;
    const guardar = unaALaVez(async () => { n += 1; await new Promise((r) => setTimeout(r, 10)); return n; });
    const [a, b] = await Promise.all([guardar(), guardar()]);
    assert.equal(n, 1); assert.equal(a, b);
    await guardar(); assert.equal(n, 2, 'terminada, se puede volver a ejecutar');
  });
  test('lotes: concurrencia limitada y un resultado por elemento (los fallos no se ocultan)', async () => {
    let activas = 0, maximo = 0;
    const r = await enLotes([1, 2, 3, 4, 5, 6, 7], async (x) => {
      activas += 1; maximo = Math.max(maximo, activas);
      await new Promise((ok) => setTimeout(ok, 5)); activas -= 1;
      if (x % 3 === 0) throw new Error(`falló ${x}`);
      return x * 2;
    }, { concurrencia: 3 });
    assert.ok(maximo <= 3);
    assert.deepEqual(r.filter((x) => x.ok).map((x) => x.valor), [2, 4, 8, 10, 14]);
    assert.deepEqual(r.filter((x) => !x.ok).map((x) => x.error.message), ['falló 3', 'falló 6']);
  });
});
