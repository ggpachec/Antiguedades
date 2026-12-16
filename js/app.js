/**
 * Punto de entrada: armazón de la página, enrutador por hash y contexto compartido.
 * Rutas: #inicio #catalogo #monedas #billetes #medallas #pieza-<id> #sala #sala-<zona> #epoca-<id>
 *        #ingresar #registro #recuperar #cuenta
 *        #admin #admin-nueva #admin-editar-<id> #admin-importar[-<id>] #admin-publicaciones #admin-papelera
 *        #admin-etiquetas[-<id>] #admin-solicitudes #admin-inicio[-nueva|-editar-<id>]
 * En una migración a React/Vue, cada ruta = una página y `ctx` = un store/contexto.
 *
 * Fase 6B: el modo (simulado | real) se elige en js/config/entorno.js. En modo
 * real, la administración usa las vistas de js/vistas/admin-real.js y las
 * funciones sin backend muestran un aviso «pendiente» (js/vistas/pendiente.js).
 */
import * as api from './servicios/api.js';
import { esc, $, toast, dialogo } from './ui/componentes.js';
import { vistaInicio, vistaCatalogo, vistaFicha } from './vistas/publico.js';
import { vistaExhibicion, vistaEpoca } from './vistas/exhibicion.js';
import { vistaAdminExhibicion } from './vistas/admin-exhibicion.js';
import { vistaIngresar, vistaRegistro, vistaRecuperar, vistaCuenta, dialogoSolicitud, formIngreso, enlazarIngreso } from './vistas/cuenta.js';
import { vistaInventario, vistaFormulario, vistaImportar, vistaPublicaciones, vistaEtiquetas, vistaSolicitudes, MENU_ADMIN } from './vistas/admin.js';
import { vistaPaginaInicio } from './vistas/admin-inicio.js';
import { enlaceMarca, activarLogo } from './ui/logo.js';
import { esModoReal, cambiarModo, API_BASE } from './config/entorno.js';
import { vistaPendiente, avisoPendiente } from './vistas/pendiente.js';
import { vistaInventarioReal, vistaFormularioReal, vistaPublicacionesReal, MENU_ADMIN_REAL } from './vistas/admin-real.js';
import { vistaImportarReal } from './vistas/importar-real.js';
import { vistaPapelera } from './vistas/papelera.js';

const REAL = esModoReal();

const raiz = $('#app');
let limpiar = null;

const ctx = {
  usuario: null,
  async refrescarUsuario() { ctx.usuario = await api.usuarioActual(); pintarCabecera(); },
  esFavorito: (id) => !!ctx.usuario?.favoritos?.includes(id),
  opTarjeta: (p) => ({ favorito: ctx.esFavorito(p.id), conSesion: !!ctx.usuario }),
  /** Devuelve true/false (nuevo estado) o null si el usuario no inició sesión. */
  async alternarFavorito(id) {
    if (REAL) { avisoPendiente('Favoritos', 'Guardar piezas favoritas se habilitará cuando existan las cuentas de clientes.'); return null; }
    if (!ctx.usuario) { pedirSesion('Inicia sesión para guardar tus piezas favoritas.', () => ctx.alternarFavorito(id)); return null; }
    if (ctx.usuario.rol !== 'CLIENTE') { toast('Los favoritos son para cuentas de clientes', 'error'); return null; }
    const ahora = await api.alternarFavorito(id);
    await ctx.refrescarUsuario();
    toast(ahora ? 'Guardada en tus favoritos' : 'Quitada de favoritos');
    return ahora;
  },
  enlazarFavoritos(contenedor, alCambiar) {
    contenedor.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-fav]'); if (!b) return;
      e.preventDefault();
      const r = await ctx.alternarFavorito(b.dataset.fav);
      if (r === null) return;
      if (alCambiar) return alCambiar();
      b.classList.toggle('activo', r); b.setAttribute('aria-pressed', String(r));
      b.setAttribute('aria-label', r ? 'Quitar de favoritos' : 'Guardar en favoritos');
    });
  },
  abrirSolicitud(op) {
    if (REAL) return avisoPendiente('Solicitudes', 'Las solicitudes de información y los avisos de disponibilidad se habilitarán en una fase posterior.');
    if (!ctx.usuario) return pedirSesion('Inicia sesión o crea tu cuenta para enviar solicitudes.', () => ctx.abrirSolicitud(op));
    if (ctx.usuario.rol !== 'CLIENTE') return toast('Las solicitudes se envían desde una cuenta de cliente', 'error');
    dialogoSolicitud(ctx, op);
  },
  recargar: () => enrutar(),
  /** Modo real: pide ingresar de nuevo SIN salir de la vista (los datos del formulario se conservan). */
  pedirSesion: (motivo, continuar) => pedirSesion(motivo, continuar),
};

function pedirSesion(motivo, continuar) {
  const d = dialogo('Ingresa para continuar', `<p class="tenue">${esc(motivo)}</p>${formIngreso(location.hash)}`, { ancho: 460 });
  enlazarIngreso(d, ctx, () => { d.close(); continuar?.(); });
  d.querySelectorAll('a[href^="#"]').forEach(a => a.addEventListener('click', () => d.close()));
}

/* ------------------------- Armazón ------------------------- */
const NAV = [['inicio', 'Inicio'], ['catalogo', 'Catálogo'], ['monedas', 'Monedas'], ['billetes', 'Billetes'], ['medallas', 'Medallas'], ['sala', 'Exhibición virtual']];
let modo = null;

function armazonPublico() {
  modo = 'publico';
  document.body.innerHTML = `
    ${cinta('Prototipo interactivo · datos de ejemplo guardados solo en este navegador')}
    <header class="cabecera"><div class="envoltura">
      ${enlaceMarca()}
      <nav class="nav" id="nav" aria-label="Principal">${NAV.map(([h, t]) => `<a href="#${h}" data-nav="${h}">${t}</a>`).join('')}</nav>
      <div class="acciones-cab" id="acciones"></div>
      <button class="btn-icono menu-movil" id="menu" aria-label="Menú" aria-expanded="false">☰</button>
    </div></header>
    <main id="app"></main>
    <footer class="pie" id="pie"><div class="envoltura"><div><span class="logo">De Colección</span><p style="margin:6px 0 0">Numismática y antigüedades · Guayaquil, Ecuador</p></div>
      <div><p style="margin:0">Contacto (ejemplo): ventas@decoleccion.ec · WhatsApp 0991 234 567</p><p style="margin:4px 0 0"><a href="#privacidad">Privacidad</a> · <a href="#admin">Acceso del encargado</a></p></div></div></footer>
    <div id="avisos" aria-live="polite"></div>`;
  $('#menu').onclick = (e) => { const n = $('#nav'); n.classList.toggle('abierta'); e.currentTarget.setAttribute('aria-expanded', n.classList.contains('abierta')); };
  $('#nav').onclick = () => $('#nav').classList.remove('abierta');
  activarLogo();
  enlazarRestablecer();
}
function armazonAdmin() {
  modo = 'admin';
  document.body.innerHTML = `
    ${cinta('Panel privado · prototipo con datos de ejemplo')}
    <div class="admin"><aside class="admin-lateral"><a class="logo" href="#inicio" style="background:none;text-align:left;padding:0">De Colección</a><p class="eyebrow">Archivo privado</p>
      ${(REAL ? MENU_ADMIN_REAL : MENU_ADMIN).map(([h, t]) => `<a href="#${h}" data-nav="${h}">${t}</a>`).join('')}
      <a href="#catalogo" style="margin-top:14px">Ver catálogo público</a><a href="#" id="salir-admin">Cerrar sesión</a>
      <p class="pie-lateral">${REAL ? 'Sesión protegida por el servidor.' : 'Autenticación simulada en el prototipo.'}</p></aside>
      <main class="admin-cuerpo" id="app"></main></div>
    <div id="avisos" aria-live="polite"></div>`;
  $('#salir-admin').onclick = async (e) => {
    e.preventDefault();
    try { await api.cerrarSesion(); }
    catch (err) { toast(`No se pudo cerrar la sesión: ${err.message}`, 'error'); return; } // no se finge el cierre
    ctx.usuario = null; location.hash = 'inicio';
  };
  enlazarRestablecer();
}
/** Franja superior: modo de demostración (con «Restablecer datos») o modo real. */
function cinta(textoDemo) {
  if (REAL) return `<div class="cinta cinta-real">Modo real · datos del backend De Colección<button id="cambiar-modo" data-modo="simulado">Ver demostración</button></div>`;
  return `<div class="cinta">${textoDemo}<button id="restablecer">Restablecer datos</button>${API_BASE ? '<button id="cambiar-modo" data-modo="real">Usar backend local</button>' : ''}</div>`;
}
function enlazarRestablecer() {
  $('#cambiar-modo')?.addEventListener('click', (e) => cambiarModo(e.currentTarget.dataset.modo));
  if (!$('#restablecer')) return;
  $('#restablecer').onclick = async () => { await api.restablecerDatos(); ctx.usuario = null; toast('Datos de ejemplo restablecidos'); location.hash = 'inicio'; enrutar(); };
}
function pintarCabecera() {
  const a = $('#acciones'); if (!a) return;
  const u = ctx.usuario;
  a.innerHTML = u && u.rol === 'CLIENTE'
    ? `<a class="btn btn-sec" href="#cuenta">♥ <span>Mi cuenta · ${u.favoritos?.length ?? 0}</span></a>`
    : u ? `<a class="btn btn-pri" href="#admin">Panel del encargado</a>`
    : REAL ? `<a class="btn btn-sec" href="#ingresar">Ingresar</a>`
    : `<a class="btn btn-sec" href="#ingresar">Ingresar</a><a class="btn btn-pri" href="#registro">Crear cuenta</a>`;
}

/* ------------------------- Enrutador ------------------------- */
async function enrutar() {
  const h = decodeURIComponent(location.hash.slice(1)) || 'inicio';
  const esAdmin = h.startsWith('admin');
  if (esAdmin && modo !== 'admin') armazonAdmin();
  if (!esAdmin && modo !== 'publico') armazonPublico();
  pintarCabecera();
  document.querySelectorAll('[data-nav]').forEach(a => a.toggleAttribute('aria-current', false));
  const activo = document.querySelector(`[data-nav="${h.startsWith('sala') || h.startsWith('epoca-') ? 'sala' : h.startsWith('admin-exhibicion') ? 'admin-exhibicion' : h.startsWith('admin-editar') || h === 'admin-papelera' ? 'admin' : h.startsWith('admin-inicio') ? 'admin-inicio' : h.startsWith('admin-importar') ? 'admin-importar' : h}"]`);
  activo?.setAttribute('aria-current', 'page');

  try { limpiar?.(); } catch {}
  limpiar = null;
  const viejo = $('#app');
  const c = document.createElement('main');        // contenedor nuevo en cada vista: sin listeners acumulados
  c.id = 'app'; c.className = viejo.className;
  viejo.replaceWith(c);
  const pie = $('#pie'); if (pie) pie.hidden = h.startsWith('sala');

  try {
    if (esAdmin && ctx.usuario?.rol !== 'ENCARGADO') {
      c.innerHTML = `<div class="auth panel"><p class="eyebrow">Archivo privado</p><h1>Acceso del encargado</h1>${formIngreso('#admin')}</div>`;
      enlazarIngreso(c, ctx, () => enrutar());
      return;
    }
    let m;
    if (REAL && (await rutaReal(c, h))) return;
    if (h === 'inicio') limpiar = await vistaInicio(c, ctx);
    else if (h === 'catalogo') limpiar = await vistaCatalogo(c, ctx, '');
    else if (['monedas', 'billetes', 'medallas'].includes(h)) limpiar = await vistaCatalogo(c, ctx, h);
    else if ((m = h.match(/^pieza-(.+)$/))) limpiar = await vistaFicha(c, ctx, m[1]);
    else if ((m = h.match(/^sala(?:-(\w+))?$/))) limpiar = await vistaExhibicion(c, ctx, m[1]);
    else if ((m = h.match(/^epoca-(.+)$/))) limpiar = await vistaEpoca(c, ctx, m[1]);
    else if (h === 'ingresar') await vistaIngresar(c, ctx);
    else if (h === 'registro') await vistaRegistro(c, ctx);
    else if (h === 'recuperar') await vistaRecuperar(c, ctx);
    else if (h === 'cuenta') await vistaCuenta(c, ctx);
    else if (h === 'privacidad') c.innerHTML = `<div class="envoltura seccion"><h1>Política de privacidad</h1><p class="tenue">Texto pendiente de aprobación por el cliente (Ley Orgánica de Protección de Datos Personales del Ecuador).</p></div>`;
    else if (h === 'admin') await vistaInventario(c, ctx);
    else if (h === 'admin-nueva') await vistaFormulario(c, ctx, null);
    else if ((m = h.match(/^admin-editar-(.+)$/))) await vistaFormulario(c, ctx, m[1]);
    else if (h === 'admin-importar') await vistaImportar(c, ctx);
    else if (h === 'admin-publicaciones') await vistaPublicaciones(c, ctx);
    else if (h === 'admin-papelera') limpiar = await vistaPapelera(c, ctx);
    else if ((m = h.match(/^admin-etiquetas(?:-(.+))?$/))) await vistaEtiquetas(c, ctx, m[1]);
    else if (h === 'admin-solicitudes') await vistaSolicitudes(c, ctx);
    else if ((m = h.match(/^admin-inicio(?:-(nueva)|-editar-(.+))?$/))) limpiar = await vistaPaginaInicio(c, ctx, { nueva: !!m[1], id: m[2] ?? null });
    else if ((m = h.match(/^admin-exhibicion(?:-(nueva)|-editar-(.+)|-(epocas)|-epoca-(.+))?$/))) limpiar = await vistaAdminExhibicion(c, ctx, { nueva: !!m[1], piezaId: m[2] ?? null, epocas: !!m[3], epocaId: m[4] ?? null });
    else c.innerHTML = `<div class="envoltura seccion"><div class="vacio"><h2>Página no encontrada</h2><a class="btn btn-pri" href="#inicio">Ir al inicio</a></div></div>`;
  } catch (err) {
    // Sin datos internos en la consola: solo el tipo de error.
    console.error(err?.name === 'ErrorApi' ? `[API] ${err.estado} ${err.tipo}` : err);
    const conexion = err?.tipo === 'conexion';
    c.innerHTML = `<div class="envoltura seccion"><div class="vacio"><h2>${conexion ? 'Sin conexión con el servidor' : 'Algo salió mal'}</h2><p class="tenue">${esc(err.message)}</p>
      <div class="fila-botones" style="justify-content:center">${conexion ? '<button class="btn btn-pri" data-reintentar>Reintentar</button>' : ''}<a class="btn ${conexion ? 'btn-sec' : 'btn-pri'}" href="#inicio">Ir al inicio</a></div></div></div>`;
    c.querySelector('[data-reintentar]')?.addEventListener('click', () => enrutar());
  }
  if (!h.startsWith('sala')) window.scrollTo({ top: 0 });
}

/**
 * Rutas del modo real. Devuelve true si la atendió. La sala virtual, el
 * registro y las secciones sin backend muestran un aviso «pendiente».
 */
async function rutaReal(c, h) {
  let m;
  // La exhibición virtual (#sala, #epoca-*, #admin-exhibicion*) aún no usa el backend:
  // sus datos viven en este navegador (servicios/exhibicion-local.js), también en modo real.
  if (h === 'registro' || h === 'recuperar') { vistaPendiente(c, h, { volver: '#ingresar', demo: false }); return true; }
  if (h === 'cuenta') {
    if (ctx.usuario?.rol === 'ENCARGADO') { location.hash = 'admin'; return true; }
    if (!ctx.usuario) { location.hash = 'ingresar'; return true; }
    vistaPendiente(c, 'cuenta', { demo: false }); return true;
  }
  if (h === 'admin') { limpiar = await vistaInventarioReal(c, ctx); return true; }
  if (h === 'admin-nueva') { limpiar = await vistaFormularioReal(c, ctx, null); return true; }
  if ((m = h.match(/^admin-editar-(.+)$/))) { limpiar = await vistaFormularioReal(c, ctx, m[1]); return true; }
  if (h === 'admin-publicaciones') { limpiar = await vistaPublicacionesReal(c, ctx); return true; }
  if (h === 'admin-papelera') { limpiar = await vistaPapelera(c, ctx); return true; }
  // Carga masiva desde Excel (fases 8A y 8B); la importación abierta va en la dirección para recuperarla al recargar.
  if ((m = h.match(/^admin-importar(?:-(.+))?$/))) { limpiar = await vistaImportarReal(c, ctx, m[1] ?? null); return true; }
  for (const clave of ['admin-etiquetas', 'admin-solicitudes', 'admin-inicio']) {
    if (h === clave || h.startsWith(clave + '-')) { vistaPendiente(c, clave, { volver: '#admin' }); return true; }
  }
  return false;
}

/* Sesión vencida (401 en una petición del modo real): se pide ingresar de
   nuevo en un diálogo, sin salir de la vista ni perder lo escrito. */
let avisandoSesion = false;
window.addEventListener('decoleccion:sesion-expirada', () => {
  ctx.usuario = null; pintarCabecera();
  if (avisandoSesion || !location.hash.startsWith('#admin')) return;
  avisandoSesion = true;
  pedirSesion('Tu sesión terminó. Ingresa de nuevo y vuelve a intentar la última acción: lo que escribiste se conserva.', () => toast('Sesión restablecida. Puedes continuar.'));
  setTimeout(() => { avisandoSesion = false; }, 1000);
});

window.addEventListener('hashchange', enrutar);
(async () => {
  try { ctx.usuario = await api.usuarioActual(); }
  catch (err) {
    // Modo real sin backend: se sigue sin sesión y se avisa; nunca se usan datos simulados.
    ctx.usuario = null;
    setTimeout(() => toast(`Sin conexión con el backend: ${err.message}`, 'error'), 0);
  }
  await enrutar();
})();
