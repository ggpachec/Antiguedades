# De Colección · Frontend

Sitio de la tienda de antigüedades numismáticas **De Colección**: catálogo
público, ficha de pieza, sala virtual y administración del inventario.
HTML, CSS y JavaScript con módulos ES, **sin framework ni dependencias**.

El mismo código funciona en dos modos:

| Modo | Datos | Para qué |
|------|-------|----------|
| **Demostración** (por defecto) | API simulada en el navegador (`js/servicios/api-simulada.js`, datos de ejemplo de `data/semilla.json` guardados en `localStorage`) | GitHub Pages y presentaciones. Funciona sin backend. |
| **Real** | Backend De Colección (`Antiguedades-backend`: Node + Express + PostgreSQL + Supabase Storage) | Trabajo con el inventario real. |

Nunca se mezclan: en el modo real no se cargan los datos de ejemplo, no hay
respaldo simulado si el backend falla y no se finge ningún éxito. Lo que el
backend todavía no ofrece se muestra como **pendiente** sin hacer peticiones.

---

## Ejecutar en desarrollo

Requisitos: Node 20 o superior (para las pruebas) y Python 3 (servidor
estático; sirve cualquier otro). **No abras `index.html` con `file://`.**

**Regla del mismo nombre de host**: frontend y backend deben usar el mismo
nombre (los dos `127.0.0.1` o los dos `localhost`, nunca mezclados). La
cookie de sesión es `SameSite=Lax`; con nombres distintos el navegador la
trata como de otro sitio y la sesión no funciona. El frontend deriva la
dirección del backend del nombre de host de la página (mismo host, puerto
3000), así que basta con abrir la página con el nombre correcto.

### Solo demostración

```bash
cd ~/Desktop/Antiguedades
```

```bash
python3 -m http.server 5500 --bind 127.0.0.1
```

Abre `http://127.0.0.1:5500/`.

### Modo real (con el backend)

1. En el `.env` del backend, `CORS_ORIGINS` debe incluir exactamente el
   origen del frontend: `http://127.0.0.1:5500` (y `HOST=127.0.0.1`, que es
   el valor por defecto). No hace falta cambiar ninguna otra opción de
   seguridad: ni CORS, ni CSRF, ni cookies, ni Helmet.
2. Arranca el backend (terminal 1):

```bash
cd ~/Desktop/Antiguedades-backend && npm run dev
```

3. Sirve el frontend (terminal 2):

```bash
cd ~/Desktop/Antiguedades && python3 -m http.server 5500 --bind 127.0.0.1
```

4. Abre `http://127.0.0.1:5500/?modo=real`. El modo se recuerda en este
   navegador (`localStorage`, clave `decoleccion.modo`, solo la palabra
   `real` o `simulado`). Para volver: botón **Ver demostración** de la franja
   superior o `?modo=simulado`.

Si usas `localhost`, usa `localhost` en las dos direcciones y en
`CORS_ORIGINS`.

### Configuración

Todo está en `js/config/entorno.js`:

| Clave | Por defecto | Uso |
|-------|-------------|-----|
| `modoPorDefecto` | `'simulado'` | Modo sin `?modo=` ni preferencia guardada. GitHub Pages sigue en demostración. |
| `apiBase` | `null` | Dirección fija del backend (para un despliegue). Con `null` se deriva de la página **solo** en hosts de desarrollo (`localhost`, `127.0.0.1`, `[::1]`, `*.localhost`, `*.test`). |
| `puertoDesarrollo` | `3000` | Puerto del backend local. |
| `tiempoEsperaMs` | `20000` | Tiempo máximo por petición. |

La dirección del backend **no** se puede cambiar desde la URL (evita que un
enlace manipulado envíe credenciales a otro servidor). No hay claves ni
secretos en el frontend.

---

## Arquitectura

```
index.html ─ js/app.js                 enrutador por hash, cabecera, sesión, vistas
  js/config/entorno.js                 modo (simulado | real) y dirección del backend
  js/servicios/api.js                  FACHADA: misma interfaz para las vistas; delega en una implementación
     ├─ api-simulada.js                demostración (sin cambios de contrato)
     └─ api-http.js                    modo real: endpoints del backend
          ├─ http.js                   cliente HTTP: credentials include, JSON/FormData, errores, tiempo, cancelación
          └─ adaptadores.js            contratos del backend ↔ modelos de las vistas (funciones puras, probadas)
  js/vistas/publico.js                 inicio, catálogo, ficha (+ sala virtual, sin cambios)
  js/vistas/admin.js                   administración de la demostración (añade «Eliminar» por fila y el botón «Papelera»)
  js/vistas/admin-real.js              administración del modo real: inventario, formulario, publicaciones
  js/vistas/pendiente.js               pantallas y avisos «pendiente» del modo real (sala y recuperación)
  js/vistas/etiquetas-real.js          etiquetas del modo real (fase 9)
  js/admin/promociones-real.js         diálogo de promociones individuales (fase 9)
  js/admin/campos-reales.js            campos del formulario por tipo, según el esquema
  js/vistas/papelera.js                papelera (ambos modos) y diálogo «Enviar a la papelera» del inventario
  js/vistas/exhibicion.js              exhibición virtual educativa (sala 3D, épocas, ficha educativa con fotos y videos)
  js/vistas/evaluacion-exh.js          mini evaluación al final de cada época (puntos e insignias)
  js/vistas/admin-exhibicion.js        panel de la exhibición: piezas, épocas, preguntas, recompensas y canjes
  js/servicios/exhibicion-local.js     datos locales de la exhibición, evaluación, puntos y canjes (sin backend todavía)
  js/admin/puente-exhibicion.js        inventario ⇄ exhibición (crear ficha desde la exhibición y viceversa)
  js/admin/seleccion.js                selección múltiple, pausa en lote, acciones en lote con detención, reunir páginas
  js/admin/sugerencias.js              fusión de sugerencias (catálogos activos, campos permitidos)
  js/admin/catalogacion-ia.js          catalogación asistida (7C): estados, decisiones, indicadores (lógica pura)
  js/admin/flujo-ia.js                 catalogación asistida (7C): borrador único, guardado coordinado, reapertura
  css/integracion.css                  estilos nuevos de esta fase (base.css y sala.css no cambian)
pruebas/*.test.mjs                     pruebas automáticas (node:test)
```

### Cliente HTTP (`js/servicios/http.js`)

- Dirección central, `credentials: 'include'` y `Accept: application/json`.
  **Nunca** fija `Origin` (lo pone el navegador; el backend lo usa como
  protección CSRF).
- JSON con `Content-Type: application/json`; `FormData` sin `Content-Type`
  (el navegador agrega el `boundary`).
- 204 → `null`. Errores con el formato del backend `{ mensaje, detalle }` →
  `ErrorApi` con `estado`, `tipo` y `detalle`:

| Estado | `tipo` | Tratamiento en la interfaz |
|--------|--------|----------------------------|
| 400 | `solicitud` | Mensaje del backend |
| 401 | `sesion` | Fuera de `/sesion` dispara el evento de sesión vencida: se pide ingresar de nuevo **sin perder lo escrito** |
| 403 | `permiso` | Mensaje |
| 404 | `noEncontrado` | Estado «no disponible» |
| 409 | `conflicto` | «Otra persona modificó…» + botón **Recargar la ficha vigente**; nunca se sobrescribe |
| 413 | `tamano` | Foto demasiado grande, marcada en su casilla |
| 422 | `validacion` | Errores por campo (`detalle`) junto a cada campo; los datos se conservan |
| 429 | `limite` | Mensaje + `Retry-After` |
| 5xx | `servidor` | Mensaje genérico |
| red / tiempo | `conexion` | «No se pudo conectar…» + **Reintentar** |

- Doble clic: `unaALaVez()` (guardar, aprobar, publicar, pausar).
  Búsquedas: `crearUltimaPeticion()` cancela la anterior y descarta
  respuestas viejas. Lotes: `enLotes()` con concurrencia limitada.
- La consola solo registra `[API] estado tipo`: nunca cuerpos, correos,
  contraseñas ni URLs firmadas.

### Sesión

`POST /api/sesion` (ingresar), `GET /api/sesion` (restaurar al recargar),
`DELETE /api/sesion` (salir). La sesión vive **solo** en la cookie HttpOnly
del backend: el frontend no guarda contraseñas, tokens ni identificadores en
`localStorage` ni `sessionStorage`. Tras ingresar, el rol `ENCARGADO` va a
la administración. Credenciales incorrectas, sesión vencida y falta de
conexión se distinguen. Si el backend no responde, el cierre de sesión **no**
se finge. En el modo real no hay registro público de clientes ni
recuperación de contraseña (se indica en el formulario).

---

## Funciones del modo real

| Área | Estado | Detalle |
|------|--------|---------|
| Catálogo público, ficha, países | **Conectado** | `GET /api/piezas` (paginado en el servidor, 24 por página), `/api/piezas/:id`, `/api/catalogos/paises`. Sin facetas (no se inventan conteos). Piezas agotadas visibles como «No disponible»; una pieza no publicada muestra «Pieza no disponible». |
| Inicio | **Conectado** | Nuevos ingresos reales (`orden=novedades`); el buscador abre el catálogo real con el término. Carrusel con las diapositivas vigentes de `GET /api/inicio/diapositivas`; sin ninguna, el banner institucional de respaldo. |
| Sesión del encargado | **Conectado** | Ver arriba. |
| Inventario | **Conectado** | Listado paginado (25), búsqueda, filtros (tipo, estado, disponibilidad, ubicación, orden), indicadores, existencias por ubicación, historial de precios. |
| Formulario de piezas | **Conectado** | Los 6 tipos del esquema; borrador incompleto; edición; fotos; aprobación. |
| Publicaciones | **Conectado** | Filtros, búsqueda `q`, publicar, pausar, reactivar, selección múltiple y pausa en lote. |
| Papelera | **Conectado** | Enviar a la papelera desde el inventario, listar, buscar, restaurar, eliminar definitivamente (individual, en lote y «Vaciar papelera»). La eliminación definitiva responde 501 hasta que se aplique `database/003_papelera.sql` en el backend; la interfaz lo dice sin fingir éxito. |
| Registro de clientes, «Mi cuenta», favoritos, vistos, solicitudes, «Avísame» | **Conectado** | Fase 9: `/api/cuenta` (registro con consentimiento, perfil y preferencias, cambio de contraseña, favoritos, últimas vistas, solicitudes e historial). Contraseña de 15 caracteres como mínimo en modo real. Los favoritos se guardan solo en memoria de la página (nunca en `localStorage`). |
| Recuperación de contraseña por correo | Pendiente | Necesita un servicio de envío de correos. Con sesión, la contraseña se cambia en «Mi cuenta» › «Perfil y preferencias». |
| Carga masiva desde Excel (`#admin-importar`, `#admin-importar-<id>`) | **Conectado** | Fases 8A y 8B: `/api/admin/importaciones` (plantilla, subida, revisión paginada, correcciones, fotos, importación como borradores, cancelación) y su asistencia con IA (estado, análisis por lotes, sugerencias y decisiones). Ver «Carga masiva desde Excel». |
| Página de inicio (`#admin-inicio`) | **Conectado** | Fase 9: misma pantalla; diapositivas en PostgreSQL e imágenes en el bucket privado (WebP optimizado en el servidor, URL firmada). Hasta 4, orden, estado, fechas, botones. |
| Solicitudes (`#admin-solicitudes`) | **Conectado** | Fase 9: listado con datos de contacto y cambio de estado. |
| Etiquetas (`#admin-etiquetas`) | **Conectado** | Fase 9: `js/vistas/etiquetas-real.js`. Ver «Etiquetas». |
| Promociones individuales (`#admin-publicaciones` › «Promoción») | **Conectado** | Fase 9: `js/admin/promociones-real.js`. Ver «Promociones». |
| Exhibición virtual educativa (`#sala`, `#epoca-<id>`, `#admin-exhibicion…`) | Local (sin backend) | Funciona en los dos modos con los datos guardados en el navegador: épocas con personajes, piezas educativas con más fotos y videos, vínculo con el inventario, **mini evaluación con puntos, insignias y recompensas canjeables** (pestaña «Puntos y recompensas» de «Mi cuenta»). Ver `docs/EXHIBICION.md`. |
| Catalogación asistida con IA (formulario individual) | **Conectado** | Fase 7C: `/api/admin/catalogacion-ia/estado`, `/api/admin/piezas/:id/sugerencias-ia` (análisis, listado, detalle, decisiones). Gemini se usa solo desde el backend. |
| Promociones masivas, precios automáticos por oro/plata | Pendiente | No implementado (oro y plata, pendiente de aclarar con el cliente). |

### Formulario real (`#admin-nueva`, `#admin-editar-<id>`)

- **Catálogos** de `GET /api/admin/catalogos?incluirInactivos=true`: se ven
  nombres y se envían ids. Para valores nuevos solo se ofrecen registros
  activos; un valor inactivo **ya asignado** se muestra «(inactivo)» para no
  perderlo. Materiales filtrados por grupo según el tipo (billetes: grupo de
  billetes; resto: grupo de monedas y medallas). Nunca se crean registros de
  catálogo desde el navegador ni se sustituyen valores desconocidos.
- **Países**: pieza individual: un país (selector, Ecuador primero si existe).
  Lotes: varios países + casilla «Países varios».
- **Año**: `anioInicio`, `anioFin` (intervalo, solo monedas), `era` (a. C.
  solo monedas); el periodo se propone desde el año como en PostgreSQL y se
  puede fijar a mano.
- **Existencias por ubicación** (requisito 20.4): tabla editable
  Ubicación / Cantidad, agregar y quitar filas, total; sin cantidades
  negativas ni ubicaciones repetidas; pieza individual: hasta 2 ubicaciones.
  Es **un solo artículo** aunque esté en varias ubicaciones.
- **Fotos**: 3 casillas (anverso de presentación, reverso, detalle); JPG, PNG
  o WebP hasta 8 MB; vista previa local con `URL.createObjectURL` (se revoca
  al cambiar o salir); se envían como `FormData` con `foto1`/`foto2`/`foto3`
  y la `version`. Las URLs firmadas se muestran pero no se guardan; si una
  vence, la ficha se vuelve a pedir (como mucho cada 30 s). Nada de Base64 ni
  fotos en `localStorage`.
- **Flujo y versión**: «Guardar borrador» crea (`POST`, 201) y cambia la
  dirección a `#admin-editar-<id>` sin recargar; los siguientes guardados son
  `PUT` con **solo lo que cambió** + `version`. Después se suben fotos, se
  retiran las marcadas y, si se pidió, se aprueba (`POST …/aprobar` con la
  versión vigente). Aprobar un borrador existente **no** crea otro. El
  código de inventario lo genera la base de datos al aprobar y se muestra en
  un aviso; el frontend nunca lo genera. Aprobar **no** publica.
- **Validación previa** con las mismas reglas que el backend (obligatorios
  para aprobar, formatos, límites); el backend sigue siendo la autoridad y
  sus 422 se muestran por campo. Al corregir un campo su aviso desaparece.
- **Errores parciales**: si la ficha se guardó pero las fotos fallaron, se
  dice exactamente eso y lo escrito se conserva para reintentar.
- Solo se envían campos que aplican al tipo. **Campos del prototipo sin
  columna en el esquema** (no se envían; documentados en
  `CAMPOS_SIN_ESQUEMA`): `estadoLote` (estado del set), `automatico`,
  `factorIncremento` y `metalReferencia` en la interfaz (precio automático por
  oro/plata, fuera de alcance), visitas y promociones.
- **Tipo de pieza**: el encargado lo decide y puede corregirlo siempre,
  también después del análisis con IA y en fichas aprobadas o publicadas.
  En una ficha nueva el formulario cambia de campos al momento (avisa antes
  de quitar valores que el nuevo tipo no admite). En una ficha guardada se
  pide una vista previa al backend (`POST /api/admin/piezas/:id/tipo`) y un
  diálogo informa qué se conserva (id, fotos, existencias, país, precio,
  favoritos, solicitudes), qué datos se retiran, si la ficha vuelve a
  borrador (y recibirá un código nuevo al aprobarla), si se pausará su
  publicación y qué sugerencias de la IA dejan de tener efecto; no se vuelve
  a consultar a la IA. Al confirmar se recarga la ficha con el tipo nuevo.
  Necesita `007_correccion_tipo.sql` en el backend (sin ella, 501 con aviso).
  En la demostración (prototipo simulado) el tipo de una ficha existente
  sigue bloqueado.
- **Eliminar** está disponible en cada fila del inventario y envía la ficha
  a la papelera con confirmación y control de versión. La eliminación
  definitiva se realiza únicamente desde la papelera (ver abajo).

### Publicaciones (`#admin-publicaciones`)

Pestañas con los filtros del backend, búsqueda por nombre, código,
denominación, país o año (`q`, enviada al servidor con espera de 300 ms y
cancelación de la anterior), paginación, «Ver en el catálogo». Una pieza
**aprobada** no es una pieza **publicada**: el estado se muestra por
separado y los motivos que impiden publicar (borrador, falta foto 1…) se
listan.

**Selección múltiple** (requisito 20.5): casilla por fila y «seleccionar
página»; la selección se conserva al cambiar de página o de filtro.
**Pausar seleccionadas** pide confirmación y reutiliza el endpoint individual
con concurrencia 3; el resultado informa completadas, fallidas (con el
mensaje del backend) y omitidas (no estaban activas). «Configurar promoción»
aparece desactivado: la selección queda preparada para esa fase.

### Papelera (`#admin-papelera`)

Disponible en los **dos modos** (`js/vistas/papelera.js` usa la fachada; en
la demostración la papelera vive en el almacenamiento local, como el resto de
los datos de ejemplo). Tres acciones claramente distintas:

1. **Enviar a la papelera** — botón «Eliminar» en cada fila del inventario
   (y «Eliminar ficha» en el formulario de la demostración). El diálogo
   nombra la ficha (título y código) y, si está publicada, avisa que saldrá
   del catálogo y que su publicación quedará pausada. Envía la `version`
   de la fila (409 → aviso y recarga). Al confirmar se recargan la lista,
   los indicadores y el contador. Cancelar no envía nada.
2. **Restaurar** — en la papelera, por fila o en lote. Devuelve la misma
   ficha (id, código, fotos, existencias, precios) al inventario; si estaba
   publicada, su publicación sigue **pausada** y el aviso lo dice.
3. **Eliminar definitivamente** — solo desde la papelera. Pide marcar
   «Entiendo que esta acción no se puede deshacer»; «Vaciar papelera» pide
   además escribir `VACIAR`. Si la ficha tiene registros que se conservan
   (solicitudes, promociones, importación, IA, diapositivas…), el backend la
   rechaza con el motivo y la ficha se queda en la papelera.
   El backend confirma primero en PostgreSQL y borra las fotos después: si
   Storage falla, la ficha **ya está eliminada** (no se puede restaurar) y el
   aviso dice que algunas fotografías se borrarán más tarde. Arriba de la
   papelera aparece «N archivos … pendientes de borrar en Storage» con
   **Reintentar ahora** (el servidor también reintenta solo, incluso tras
   reiniciarse). En el resultado de un lote se cuentan las eliminadas con
   limpieza pendiente.

El botón «Papelera (N)» junto a «Nueva ficha» y «Publicaciones» muestra el
total con una consulta de un elemento. La papelera tiene búsqueda (nombre,
denominación, código; espera de 300 ms y cancelación de la anterior), filtro
por tipo, paginación del servidor, foto principal, tipo, estado original y
fecha de eliminación (con quién la eliminó), estados de carga, vacío y error
con «Reintentar».

**Lotes** (`aplicarEnLote`, concurrencia 2): restaurar o eliminar las
seleccionadas reutiliza los endpoints individuales; un diálogo de progreso
permite **Detener** (lo que ya empezó termina; el resto queda «sin
procesar» y en la papelera). El resultado lista completadas y fallidas con
el mensaje del backend; las fallidas siguen seleccionadas. «Vaciar
papelera» primero **lee todas las páginas** (`reunirTodas`, máx. 2000) y
después elimina, para no desplazar páginas mientras borra; se desactiva si
hay búsqueda o filtro. Mientras una operación está en curso los demás
botones se bloquean (sin solicitudes duplicadas).

### Catálogo público (requisitos 20.1–20.3)

- **Tarjetas**: sin el texto dorado sobre el nombre; etiqueta **Nuevo** en la
  esquina cuando la fecha de ingreso tiene menos de 4 meses calendario
  (calculado por el backend en cada consulta; en la demostración, por la
  misma regla en `reglas.esNuevo`). La etiqueta caduca sola.
- **Orden por defecto «Novedades primero»**: las piezas nuevas van primero y
  el orden se aplica **antes de paginar** (en el SQL del backend y en la
  API simulada). «Más vistas» está desactivado en modo real (el backend no
  cuenta visitas).
- **Se quitó la barra secundaria de categorías**: la categoría se elige en el
  menú principal (Monedas, Billetes, Medallas, Catálogo).
- **Filtros por categoría** (`FILTROS_POR_ZONA` en `js/config/catalogos.js`;
  Ecuador primero en País, sin seleccionarlo):

| Categoría | Filtros |
|-----------|---------|
| Monedas | País, Continente, Periodo, Calidad, Material, Rango de precios, Sets y lotes |
| Billetes | País, Continente, Emisor, Calidad (UNC · XF/AU · VF o menor · Graduados), Rango de precios, Sets y lotes |
| Medallas | País, Continente, Tipo de medalla, Periodo (XXI, XX, XIX), Tipo de emisión, Calidad, Material, Rango de precios, Sets y lotes |
| Todo el catálogo | Provisional: País, Continente, Periodo, Calidad, Rango de precios, Sets y lotes |

  Periodos: Siglo XXI (desde 2001), XX (1901–2000), XIX (1801–1900), Época
  moderna (1451–1800), Medieval (500–1450 d. C.), Antiguo (antes de 500 d. C.,
  incluye a. C.). Calidad: UNC/BU/MS · XF/AU · VF o menor · Encapsuladas (en
  billetes, «Graduados»); «Encapsuladas/Graduados» = `graduada=true`. Rango de
  precios: una sola opción. En «Más filtros»: año, novedad de publicación y
  ocultar no disponibles.
  **Pendientes de confirmación del cliente**: las opciones de *Tipo de
  medalla* (hoy los 7 valores del esquema) y el *Tipo de emisión* en medallas
  (el esquema solo lo registra en monedas; en modo real el filtro aparece
  como pendiente).
- **Ficha** (20.2): la descripción va bajo la imagen; no se repiten nombre,
  país ni denominación en los atributos; se conservan el visor y los botones
  de guardar y consultar (en modo real, con sesión de cliente, guardan el
  favorito y envían la solicitud; sin sesión piden ingresar o crear cuenta).
- **Catálogo y museo independientes**: el catálogo y la ficha comercial ya
  no enlazan con la exhibición virtual (se quitaron «Aprende su historia en
  la exhibición virtual» y «Exhibición de monedas/billetes/medallas»). La
  exhibición se abre desde «Exhibición virtual» del menú principal.
- **Forma según el tipo vigente**: el visor, las tarjetas, el carrusel de
  inicio y las miniaturas del panel usan el `tipo` que devuelve el backend
  (moneda y medalla: disco giratorio, o cápsula si está graduada; billete:
  plano rectangular con la proporción de la foto; lotes: estuche). Al
  corregir el tipo cambian también la categoría, los filtros y el prefijo del
  código. El catálogo público se guarda 60 s en el navegador
  (`Cache-Control`), así que el cambio puede tardar hasta un minuto en verse.

### Promociones (`#admin-publicaciones` › «Promoción»)

Cada pieza publicada (activa o pausada) tiene el botón **Promoción**: muestra
el precio de la ficha, las promociones vigentes, programadas y el historial
reciente, con un formulario de descuento (%), nombre opcional y fechas
(«Hasta» incluida). Se pueden editar y retirar. El precio de la ficha nunca
cambia; el listado muestra el precio tachado y el promocional, y el catálogo
público hace lo mismo mientras la promoción está vigente. Los solapes, los
descuentos fuera de 0–90 % y las fechas imposibles los rechaza el backend
con un mensaje claro. No hay promociones masivas.

### Etiquetas (`#admin-etiquetas`)

Fichas **aprobadas** (publicadas o no) con búsqueda y páginas; selección
individual, por página o múltiple (hasta 300), cantidad por ficha (1–30) y
«Personalizar» (textos y precio de esa impresión: **no modifica la ficha**;
se pierde al salir). Mismo diseño de etiqueta que la demostración, material
solo en monedas y medallas, vista previa por hojas de 30 e «Imprimir» (el
diálogo del navegador permite guardar en PDF; cada hoja empieza en una
página nueva). Sin Gemini, QR ni códigos de barras.

### Catalogación asistida con IA (fase 7C)

Integrada en el mismo formulario (`#admin-nueva`, `#admin-editar-<id>`), sin
página aparte. El panel «Catalogación asistida» ocupa el lugar del antiguo
botón «próximamente», bajo las fotos.

- **Disponibilidad.** Al abrir el formulario se consulta
  `GET /api/admin/catalogacion-ia/estado`. Si no está disponible se muestra
  un aviso simple, no hay botón de análisis, no se crean borradores y el
  registro manual funciona igual.
- **Analizar con IA** (solo al pulsarlo; nunca al elegir o cambiar fotos):
  comprueba el servicio y las fotos (1–3, JPG/PNG/WebP, máx. 8 MB), crea el
  borrador **una sola vez** si la ficha es nueva (con lo ya escrito) y envía
  `POST …/sugerencias-ia` multipart (`foto1`–`foto3`, `version`; `forzar`
  solo con «Volver a analizar (consulta nueva)», que pide confirmación).
  Repetir con las mismas fotos reutiliza el análisis sin coste. Doble clic,
  reintentos y respuestas perdidas no duplican fichas: si no se sabe si el
  borrador se creó, se busca entre los borradores recientes antes de crear
  otro. Si el análisis falla, el borrador se conserva y se puede reintentar.
- **Fotos.** Analizar no las sube: se suben con «Guardar borrador» por el
  flujo normal de Storage. Al reabrir sin las fotos en el equipo se pueden
  elegir archivos **solo para el análisis** (no reemplazan las guardadas).
  Si las fotos cambian tras un análisis, el panel lo advierte.
- **Indicadores** bajo cada campo con sugerencia, siempre con texto
  (nunca solo color): «Sugerido», «Verificar», «IA propone», «Modificado»,
  «Revisado», «Corregido», «Descartado», «Cambió después de revisarlo».
  El círculo confirma (igual a la sugerencia → ACEPTADA; cambiado →
  CORREGIDA) y se puede retirar antes de guardar; «Usar» lleva la propuesta
  al campo **sin** confirmarla; «✕» descarta; «i» muestra origen, certeza,
  evidencia, motivo y advertencias. Campos sin sugerencia: sin indicador.
- **Valores.** Los SUGERIDO rellenan campos vacíos de forma visual; los
  REVISAR solo se muestran. Calidad y precio nunca se rellenan solos.
  Nunca se reemplaza un valor escrito sin confirmarlo; los catálogos
  muestran nombres reales («Acero niquelado», no «22») y un valor que no
  está en el catálogo se muestra como propuesta original sin tocar el
  selector. El precio muestra recomendado, intervalo, base (facial, metal,
  mercado coleccionista) y «estimación sin referencias externas». La
  calidad advierte que es una estimación, no una certificación (UNC, BU,
  MS y PROOF con atención especial).
- **Guardar.** Orden: ficha (POST/PUT sin rellenos sin confirmar ni campos
  decididos) → decisiones (`POST …/decisiones`, una sola petición con la
  versión vigente; `sobrescribir` solo si el encargado lo autoriza) →
  fotos → aprobar. Cada paso usa la versión que devolvió el anterior. Si un
  paso falla se dice qué se guardó y qué falta; reintentar no duplica nada.
  Antes de aprobar se listan las sugerencias visibles sin confirmar
  (revisar / descartar y aprobar / aprobar sin ellas).
- **Reabrir** un borrador carga su último análisis completado sin consultar
  a la IA y sin rellenar campos.
- **Salir** de un borrador creado automáticamente en esta visita: conservarlo
  o enviarlo a la papelera (nunca se elimina de forma definitiva).

La demostración (GitHub Pages) no cambia: su IA simulada sigue en
`js/vistas/admin.js`. En modo real no hay sugerencias simuladas ni claves en
el navegador.

---

### Carga masiva desde Excel (fases 8A y 8B)

Vista `js/vistas/importar-real.js` (lógica pura en `js/importacion/importacion-real.js`),
con los estilos de siempre. La demostración conserva su propia sección simulada.

- **Inicio**: subir el `.xlsx` (arrastrar o elegir), «Descargar plantilla» e
  importaciones recientes con «Continuar». Cada importación tiene su dirección
  (`#admin-importar-<id>`): recargar la página la recupera tal como quedó.
- **Resumen**: filas listas, con errores, omitidas e importadas, fotos leídas,
  vencimiento de las fotos temporales, archivo repetido y avisos.
- **Tabla paginada (50)** con pestañas por estado y filtro por hoja; muestra
  fotos, pieza, lo que faltará para aprobar, el estado de la IA y «Revisar».
- **Detalle de la fila** (sin abrir ninguna ficha): fotos temporales, errores,
  y una tabla campo por campo con el valor del Excel (y su celda), el valor que se
  importará y su procedencia (del Excel, corregido por ti, sugerencia de IA
  revisada, vacío decidido). Se corrige ahí mismo, se vuelve al valor del
  Excel o se deja vacío; también se omite la fila o se descarta una foto.
- **Asistencia con IA** (solo si el backend la ofrece): nunca se consulta al
  subir. El panel indica cuántas filas la necesitan (con fotos / solo texto),
  las completas que no se consultan, las insuficientes y las que se corrigen
  antes. «Analizar con IA» pide confirmación con el número de filas y el costo
  aproximado; se procesa por lotes, con barra de progreso y «Detener» (lo ya
  analizado se conserva; no se lanzan consultas nuevas). Las fallidas se
  reintentan seleccionándolas; no hay reintentos automáticos.
- **Sugerencias** con los indicadores de 7C: Aceptar, Corregir, Retirar o
  descartar (✕). Calidad y precio siempre piden una decisión explícita
  («Verificar»); «Aceptar sugerencias básicas» no los incluye. Si el campo ya
  tiene un valor, la sugerencia solo se muestra como aviso y no se puede aplicar.
- **Importar como borradores** las filas seleccionadas, por lotes; las
  sugerencias sin revisar no pasan a la ficha. Nada se aprueba ni se publica.
- En modo real no hay respuestas simuladas: cualquier error del backend se
  muestra tal cual.

## Seguridad en el frontend

- Todo el texto dinámico pasa por `esc()`; las URLs de imagen pasan por
  `urlImagenSegura()` (https, http local, `blob:` y `data:image/…`; nada
  más).
- Sin secretos ni claves en el código; sin acceso directo a Supabase.
- Sin datos de sesión en el almacenamiento del navegador. Solo se guardan
  la preferencia de modo (`localStorage`) y los filtros del catálogo de la
  visita (`sessionStorage`, uno por modo).
- La autorización la decide siempre el backend; ocultar un botón no es
  seguridad.

---

## Pruebas automáticas

```bash
cd ~/Desktop/Antiguedades && npm test
```

Sin dependencias ni red: `node --test` con `fetch` falsos. 206 pruebas en
`pruebas/`:

- `entorno-http.test.mjs`: modo por defecto y `?modo=`, mismo nombre de host,
  JSON/FormData sin `Content-Type`, 204, 401 y evento de sesión, todos los
  estados de error, sin conexión y tiempo agotado, respuestas viejas
  descartadas, doble clic, lotes con concurrencia limitada.
- `adaptadores.test.mjs`: URLs seguras, tarjeta y ficha públicas, filtros →
  parámetros, Ecuador primero, payload de creación y de edición (diff +
  versión), reglas por tipo, validaciones, existencias por ubicación,
  catálogos con inactivos, listados de administración, selección múltiple,
  pausa en lote, **Nuevo** (4 meses calendario y caducidad), tarjeta sin
  texto dorado, escape de HTML, sugerencias de IA.
- `api-real.test.mjs`: la fachada en modo real contra un backend falso:
  sin datos simulados ni respaldo, funciones pendientes sin peticiones,
  sesión, catálogos, borrador → fotos → aprobar con versión, 409, existencias,
  paginación del inventario, publicaciones con `q`.
- `api-simulada.test.mjs`: la demostración sigue funcionando; **novedades
  antes de paginar**; filtros nuevos.
- `comercial-real.test.mjs` (fase 9): preferencias ⇄ códigos, usuario
  cliente, diapositivas (JSON o multipart, URLs inseguras descartadas),
  favoritos con PUT/DELETE, vistas solo de clientes, solicitudes, cambio de
  contraseña, promociones, datos de etiquetas, reparto en hojas de 30 y
  personalización sin tocar la ficha.
- `papelera.test.mjs` (demostración + lógica pura): 401 sin sesión; enviar
  una ficha publicada (sale del inventario y del catálogo, publicación
  pausada, mismo código); 409 por versión; búsqueda y paginación; restaurar
  sin republicar; rechazo de fichas activas y de fichas con solicitudes;
  eliminación permitida sin reutilizar el código (limpieza «completa», sin
  pendientes); `filaPapelera`, `aplicarEnLote` (fallos, **detener**,
  concurrencia), `reunirTodas`, selección con versión vigente, contador,
  aviso de limpieza pendiente.
- `papelera-real.test.mjs` (modo real, backend falso): rutas, métodos y
  cuerpos con `version`; 409, 501, 502, 403 y 401 llegan como error (nunca
  éxito); eliminada con limpieza «pendiente» (éxito con aviso); resumen y
  reintento de la limpieza; identificador codificado.
- `catalogacion-ia.test.mjs` (7C, lógica pura): qué sugerencias se muestran,
  nombres de catálogo, material fuera del catálogo, rellenos que no viajan en
  el PUT, valores manuales intactos, confirmar/corregir/descartar/retirar,
  confirmaciones desactualizadas, acción colectiva sin campos sensibles,
  cuerpo de decisiones, precio y calidad, mensajes de error, panel.
- `flujo-ia.test.mjs` (7C, fachada falsa): borrador único con doble clic,
  reconciliación tras una respuesta perdida, caso ambiguo, orden y versiones
  del guardado, autorización de reemplazos, conflictos, fallos parciales y
  reintento sin duplicados, reapertura sin consultar a la IA.
- `catalogacion-ia-http.test.mjs` (7C, modo real): estado, multipart,
  `forzar`, cancelación, errores, listado, detalle y decisiones.
- `importacion-real.test.mjs` (8A/8B): contrato HTTP de la carga masiva
  (plantilla como archivo, multipart, filas, correcciones, `sinFotos`,
  `forzar`, decisiones, errores reales), procedencia de cada valor, diferencia
  del formulario, filas que necesitan IA, costo, cola de análisis (lotes sin
  duplicados, una a la vez, parada por límite, «Detener», error de red),
  importación por lotes y estados de las sugerencias.
- `cambio-tipo.test.mjs` (corrección del tipo): campos que se retiran de
  moneda a billete, fusión con la ficha corregida, diálogo y aviso (escapados),
  `POST …/tipo` con vista previa, confirmación y errores 409/422/501,
  sugerencias de la IA que dejan de corresponder, forma del visor por tipo
  (billete plano, nunca disco) y clasificación por el tipo del backend.

Las del backend: `cd ~/Desktop/Antiguedades-backend && npm test`.

### Verificación de la papelera

Pruebas superadas: **93 del frontend**, **492 del backend** y **16 de
integración con PostgreSQL 17.12 local**. Los scripts `001`, `002` y `003`
se ejecutaron correctamente en una instancia temporal; Storage se probó
con un doble en memoria.

`003_papelera.sql` está verificado y pendiente de aplicación en Supabase.
El procedimiento SQL se documenta en el README del backend.

---

## Prueba manual en el navegador (inventario real)

Esta prueba **escribe en la base de datos real**: hazla tú, con la cuenta
del encargado, y solo con la moneda de prueba (`MO-ECU-1978-001`, 1 sucre).
Al terminar debe quedar **sin publicar** (pausada), como está ahora.

1. Arranca backend y frontend (sección «Modo real») y abre
   `http://127.0.0.1:5500/?modo=real`. La franja superior dice «Modo real».
2. **Sin sesión**: el catálogo muestra solo piezas publicadas (la moneda de
   prueba no aparece mientras esté pausada). Abre `#admin`: pide ingresar.
3. Ingresa con una contraseña incorrecta: «Correo o contraseña
   incorrectos», el campo se vacía. Ingresa con la correcta: vas al
   inventario.
4. Recarga la página: la sesión se restaura (cookie del backend).
5. **Inventario**: busca `MO-ECU-1978`; filtra por estado «Aprobada», por
   ubicación y por disponibilidad; cambia de página si hay más de 25.
6. **Existencias**: botón «Existencias» de la moneda; comprueba el total (3).
   Prueba una ubicación repetida o una cantidad negativa: se rechaza sin
   guardar. Cancela sin guardar (o guarda el mismo valor).
7. **Precios**: botón «Precios»: se ve el historial.
8. **Ficha**: «Editar». Comprueba país, año, calidad, existencias y las 2
   fotos. Cambia solo «Notas públicas» y guarda: «Guardado: datos de la
   ficha». Deshaz el cambio y guarda de nuevo.
9. **Conflicto**: abre la misma ficha en dos pestañas, guarda un cambio en
   una y luego otro en la segunda: aparece «Otra persona modificó esta
   ficha» y «Recargar la ficha vigente». Recarga y deja los datos como
   estaban.
10. **Borrador** (opcional; crea un artículo real): «Nueva ficha», tipo
    Moneda, solo denominación → «Guardar borrador» (estado Borrador, sin
    código). «Guardar y aprobar» con campos vacíos: errores por campo, los
    datos siguen ahí. Si no quieres conservarlo, envíalo a la papelera
    («Eliminar» en su fila) y restáuralo o déjalo ahí (ver abajo).
11. **Publicaciones**: busca `sucre`; la moneda aparece «Pausada». Pulsa
    «Reactivar»: pasa a «Publicada».
12. **Catálogo público** (otra ventana privada, sin sesión): la moneda
    aparece con precio $18,00, foto y, si su fecha de ingreso tiene menos de
    4 meses, la etiqueta «Nuevo»; filtra por País → Ecuador y Calidad; abre
    la ficha (descripción bajo la imagen).
13. **Pausa en lote**: en Publicaciones, marca la casilla de la moneda →
    «Pausar seleccionadas» → confirma. Resultado: «1 pausadas
    correctamente». En la ventana privada, la ficha muestra «Pieza no
    disponible».
14. **Cierre**: comprueba en Publicaciones que la moneda queda **Pausada**
    (sin publicar) y pulsa «Cerrar sesión»: `#admin` vuelve a pedir ingresar.

**Papelera** (solo con una ficha creada para la prueba, nunca con fichas
reales del cliente; la eliminación definitiva requiere que el backend tenga
aplicado `database/003_papelera.sql`, si no responde «todavía no está
habilitada» y no borra nada):

15. En el inventario, «Eliminar» en el borrador de prueba → el diálogo lo
    nombra → «Cancelar»: no cambia nada. Repite y confirma: sale de la
    lista, bajan los indicadores y el botón pasa a «Papelera (1)».
16. «Papelera»: aparece con tipo, estado original y fecha. Búscalo por su
    nombre. «Restaurar»: vuelve al inventario con el mismo id (y código si
    lo tenía).
17. Envíalo otra vez a la papelera y pulsa «Eliminar definitivamente»: el
    botón está desactivado hasta marcar la casilla. Con 003 aplicado
    desaparece («Ficha eliminada definitivamente»); sin 003, aviso
    «pendiente de migración» y sigue ahí. Si Storage fallara, el aviso dice
    que las fotos se borrarán más tarde y arriba aparece «Reintentar ahora».

Si algo falla con «No se pudo conectar», revisa que backend y frontend usen
el mismo nombre de host y que `CORS_ORIGINS` tenga el origen exacto.

---

## Prueba de la carga masiva desde Excel (fases 8A y 8B)

Excel de prueba sin datos de clientes: `~/Desktop/Antiguedades-backend/test/fixtures/importacion-prueba.xlsx`
(se regenera con `node scripts/crear-excel-prueba.js` en el backend). Requiere
la migración `005_importacion_excel.sql` aplicada; analizar con IA consulta a
Gemini (con costo) y requiere `GEMINI_API_KEY`.

1. Backend (`npm run dev`) y frontend (`python3 -m http.server 5500 --bind 127.0.0.1`).
2. `http://127.0.0.1:5500/?modo=real#admin-importar`, ingresa como encargado.
3. Sube el Excel. Esperado: 7 filas, 6 listas, 1 con errores (fila 6, país
   «Narnia»), 5 fotos. Panel de IA: 3 por analizar (2 con fotos, 1 solo con
   texto), 2 completas, 1 sin datos suficientes, 1 por corregir.
4. «Revisar» en la fila 6: cambia el país y guarda; pasa a «Lista».
5. «Seleccionar las filas por analizar» → «Analizar con IA»: confirma el costo.
   Las filas completas no se consultan.
6. Abre una fila analizada: acepta, corrige o descarta sugerencias; calidad y
   precio piden decisión. Escribe un valor a mano en un campo con sugerencia:
   la sugerencia deja de poder aplicarse.
7. Recarga la página: todo sigue igual (sugerencias pendientes incluidas).
8. Selecciona algunas filas → «Importar como borradores». Revisa los
   borradores en el inventario y envíalos a la papelera si eran de prueba.
9. Sin IA (sin clave): el panel lo indica y la importación manual funciona.

## Prueba real de la catalogación con IA (fase 7C)

Esta prueba **consulta a Gemini (con costo) y escribe en la base real**:
hazla tú, con la cuenta del encargado, y con una ficha de prueba que luego
puedas enviar a la papelera. Requiere `GEMINI_API_KEY` en el `.env` del
backend y las migraciones 003 y 004 aplicadas.

1. Backend: `cd ~/Desktop/Antiguedades-backend && npm run dev`.
2. Frontend: `cd ~/Desktop/Antiguedades && python3 -m http.server 5500 --bind 127.0.0.1`.
3. Abre `http://127.0.0.1:5500/?modo=real#admin-nueva` e ingresa.
4. El panel «Catalogación asistida» no dice «no disponible». Elige la foto 1
   (anverso) y, si quieres, el reverso; escribe algo a mano (p. ej. Notas).
5. «Analizar con IA»: la URL pasa a `#admin-editar-<id>` (borrador creado una
   vez), aparece el progreso y luego los indicadores. Lo escrito a mano sigue.
6. Pulsa de nuevo «Analizar con IA» con las mismas fotos: «Se reutilizó el
   análisis anterior» (sin consulta nueva). En el inventario hay **un** solo
   borrador.
7. Revisa: confirma un campo con el círculo, corrige otro (cámbialo y
   confirma), descarta uno con «✕», usa «Usar» en calidad y precio y
   confírmalos. «Guardar borrador»: «Guardado: … decisiones de la IA».
8. Recarga la página: el análisis anterior aparece sin una consulta nueva y
   los campos revisados muestran «Revisado»/«Corregido». Cambia uno revisado
   y guarda: pasa a «Cambió después de revisarlo».
9. Sal con «Volver al inventario» y elige «Enviar a la papelera» (o
   consérvalo). No se elimina de forma definitiva.

Para comprobar el modo manual sin IA, arranca el backend sin `GEMINI_API_KEY`:
el panel dice «no está disponible» y la ficha se registra igual.

## Prueba de las funciones comerciales (fase 9)

Requiere el backend con `006_funcionalidades_comerciales.sql` aplicada (en
una base de pruebas).

1. **Cliente**: «Crear cuenta» (contraseña ≥ 15 caracteres, aceptar la
   política) → entra a «Mi cuenta». En una ficha publicada: «Guardar» (el
   contador del encabezado sube) y «Solicitar información»; en una agotada,
   «Avísame cuando esté disponible». En «Mi cuenta»: favoritos, solicitudes,
   vistos recientemente y «Perfil y preferencias» (incluido «Cambiar
   contraseña»).
2. **Encargado** › Publicaciones › «Promoción» en una pieza con precio:
   15 % hasta fin de mes → el listado y el catálogo público muestran el
   precio tachado y el promocional; otra promoción en las mismas fechas →
   mensaje de solape; «Retirar» → vuelve el precio original.
3. **Página de inicio**: crear una diapositiva con una pieza publicada y
   otra con imagen propia y un botón → «Ver la página de inicio» muestra el
   carrusel. Desactivar, cambiar el orden, editar sin cambiar la imagen,
   reemplazarla y eliminar.
4. **Solicitudes**: aparecen las del paso 1 con los datos del cliente;
   cambiar a «Atendida» → el cliente lo ve en su historial (sin la nota
   interna).
5. **Etiquetas**: elegir fichas aprobadas (también sin publicar), poner 28
   etiquetas a una → 2 hojas; «Personalizar» otra; «Imprimir» → vista previa
   del navegador o «Guardar como PDF». La ficha no cambia.
6. «Ver demostración»: todo sigue funcionando con los datos de ejemplo.

## Prueba de la corrección del tipo (moneda → billete)

Requiere el backend con `007_correccion_tipo.sql` aplicada (en una base de
pruebas).

1. **Panel › Inventario**: abrir una ficha aprobada y publicada de un billete
   registrado como moneda (código `MO-…`). El visor público la recorta en
   círculo.
2. Cambiar **Tipo de pieza** a «Billete» → diálogo con lo que se conserva, los
   datos que se retiran (peso, fineza, emisión, año final, material de
   metal), el regreso a borrador y la pausa de la publicación → «Cambiar a
   billete». El formulario muestra los campos de billete y la ficha queda en
   borrador sin código.
3. «Guardar y aprobar» → código nuevo `BI-…`; las fotos, existencias y precio
   siguen ahí.
4. **Publicaciones**: la pieza aparece «Pausada» como «Billete» con su
   promoción → «Reactivar».
5. Catálogo público (esperar hasta un minuto o recargar): aparece en
   **Billetes** y no en Monedas, con el visor rectangular sin recorte, los
   filtros de billete y la misma promoción; el carrusel de inicio también la
   muestra plana. Sus favoritos y solicitudes siguen vinculados.
6. Con una ficha analizada con IA: cambiar el tipo no vuelve a consultar a la
   IA; las sugerencias que ya no corresponden dejan de ofrecerse y el panel
   lo indica.
7. En la ficha de la pieza ya no hay botones hacia la exhibición virtual; el
   menú «Exhibición virtual» sigue igual.

## Limitaciones conocidas

- Sin facetas (contadores por filtro) en modo real; sin visitas ni orden por
  visitas.
- Los datos de la demostración no tienen emisor ni tipo de medalla: esos
  filtros no devuelven piezas en la demostración. Todas sus piezas tienen la
  misma fecha de ingreso de ejemplo, así que en la demostración todas son
  «Nuevo» durante 4 meses.
- Exhibición virtual (incluidos puntos y canjes): guarda en el navegador hasta conectar su backend; cada navegador ve sus propios datos. Recuperación de
  contraseña por correo y verificación del correo: pendientes (sin servicio
  de envío). Funciones de la fase 9: dependen de
  `006_funcionalidades_comerciales.sql` (no aplicada).
- Etiquetas: medidas definitivas, QR y códigos de barras pendientes del
  cliente; usan el precio de la ficha (no el promocional).
- Carga masiva: depende de `005_importacion_excel.sql` (no aplicado). Con
  «Detener», la consulta que ya está en curso termina y se guarda (no se
  aborta a medias); solo se evitan las siguientes; los posibles duplicados no se recalculan tras
  corregir una fila.
- Catalogación con IA: no hay referencias externas de precio (Numista,
  búsqueda); la cancelación del análisis no detiene la consulta ya enviada
  al servidor (si terminó, se reutiliza al reintentar con las mismas fotos).
- La eliminación definitiva depende de `database/003_papelera.sql` en el
  backend (no aplicado). Sin purga automática de la papelera; «Vaciar
  papelera» procesa como máximo 2000 fichas por vez y reutiliza el endpoint
  individual.
- El logotipo `assets/marca/logo.svg` aún no está en el repositorio (ver
  `assets/marca/LEEME.md`); el navegador registra un 404 hasta que se añada.

---

## Despliegue en GitHub Pages

No cambia: Pages sirve la demostración (modo por defecto). El modo real en
Pages no funciona hasta configurar `apiBase` con un backend desplegado (con
HTTPS, `CORS_ORIGINS` y cookie segura): fuera del alcance de esta fase.
