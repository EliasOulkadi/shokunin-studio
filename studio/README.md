# Shokunin Studio · Security

Aplicación local para revisar informes de seguridad. Lee evidencias aportadas por el equipo, permite tomar decisiones y conserva las revisiones en el navegador. La interfaz mantiene el inglés, las tipografías, los dos temas y el terreno de la segunda versión de Studio.

## Instalar y abrir

Desde la raíz del repositorio ejecuta `python3 install.py` en Linux y macOS o `py -3 install.py` en Windows. Con el archivo único, sustituye `install.py` por `Shokunin-Studio.pyz`. Consulta las [opciones de instalación](../README.md#instalar-y-abrir-en-un-comando).

## Probarlo en dos minutos

Abre [Shokunin-Studio.html](Shokunin-Studio.html) en un navegador de escritorio reciente. El archivo incluye fuentes y código. Para usar modelos o notificaciones desde el principio, abre la aplicación con el servicio local de la sección siguiente. Cada origen de navegador conserva sus propios proyectos.

1. Abre **Tasks**. En la primera ejecución aparecen el nombre y dos campos libres para tus objetivos y limitaciones. Para ver los datos ficticios de Aster Store, pulsa **Explore Aster Store**.
2. Adjunta [review.json](examples/review.json) o tus archivos al crear la tarea. Los informes añadidos desde una tarea se mantienen asociados a ella. Los importados desde el espacio general generan tareas por activo.
3. Abre una tarea para consultar sus sesiones y trabajadores, **Explore Graph**, **Bubbles**, los hallazgos, la actividad, las notas y el informe. **Edit task** permite redefinir el encargo. El texto se aporta como contexto al modelo. No se convierte en controles técnicos sobre sistemas externos.
4. Usa **Import** dentro de la tarea con [recheck.json](examples/recheck.json) y **Compare a full snapshot**. Las otras tareas conservan sus hallazgos.
5. El **Overview** general ofrece los registros pendientes, las discrepancias y el historial de actividad. Las vistas de terreno y rutas son opcionales.

## Servicio local opcional

Desde la carpeta que contiene `studio/`, con Python 3.11 o posterior y sin dependencias de pip, ejecuta el comando de tu plataforma.

| Plataforma | Comando |
| --- | --- |
| Linux o macOS | `python3 studio/serve.py` |
| Windows | `py -3 studio/serve.py` |

El servicio abre [127.0.0.1:8765](http://127.0.0.1:8765/). Para elegir otro puerto usa `--port 8877`. Para omitir la apertura automática usa `--no-browser`. Detén el proceso con Ctrl+C. Solo escucha en la interfaz local. Está pensado para un único operador en una máquina de confianza. No lo publiques ni lo pongas detrás de un proxy.

### Modelos

Puedes usar **Models → Connect** o configurar variables en el entorno del proceso antes de arrancar. No pegues secretos en los informes, en el código ni en el chat. **Models** permite elegir por separado el perfil del Main Agent, del Planner, de las conversaciones de tareas y de los revisores. La presencia de una variable no verifica saldo, credenciales ni disponibilidad.

| Perfil | Variable | Modelo o ajuste |
| --- | --- | --- |
| [DeepSeek](https://api-docs.deepseek.com/) | `DEEPSEEK_API_KEY` | `DEEPSEEK_MODEL`, por defecto `deepseek-flash` |
| [OpenCode Console](https://opencode.ai/docs/console/models/) | `OPENCODE_API_KEY` | `OPENCODE_MODEL`, por defecto `deepseek-v4-pro`. Elige un modelo de Chat Completions en la ruta OpenAI compatible |
| [OpenAI Codex](https://developers.openai.com/api/docs/models/gpt-5.3-codex) | `OPENAI_API_KEY` | `CODEX_MODEL`, por defecto `gpt-5.3-codex`, mediante Responses |
| [Anthropic](https://platform.claude.com/docs/en/api/messages/create) | `ANTHROPIC_API_KEY` | `ANTHROPIC_MODEL` para Messages |
| [OpenRouter](https://openrouter.ai/docs/quickstart) | `OPENROUTER_API_KEY` | `OPENROUTER_MODEL` para Chat Completions |
| [Ollama](https://docs.ollama.com/api/chat) | `OLLAMA_MODEL` | Nombre de un modelo instalado en la instancia local de 127.0.0.1, puerto 11434 |

Ejemplo con un modelo que ya tengas en Ollama, sustituyendo el nombre por el tuyo.

```bash
OLLAMA_MODEL=gemma4 python3 studio/serve.py
```

El modo **Local commands** responde mediante reglas. Un modelo conectado permite preguntas abiertas. **Run briefing** solicita dos respuestas en paralelo, cada una en su hilo y con su perfil. Las llamadas a servicios externos pueden tener coste. Cada solicitud incluye la pregunta, un resumen del encargo, hasta 12 hallazgos, 25 tareas y ocho turnos del mismo hilo y proveedor, además de la memoria habilitada en Memory. Los campos largos se abrevian. El contexto de una tarea se restringe a sus registros. Las notas privadas y los campos de responsable no se añaden al contexto. Los datos que escribas en el chat o en las evidencias pueden contener información sensible. Revisa y anonimiza los informes antes de compartirlos con un proveedor.

### Alertas y Telegram

En **Notifications** selecciona los canales y el umbral por proyecto. **Send test** pide confirmación y envía un mensaje de prueba al destino real. Una importación envía como máximo un aviso por canal con el número de hallazgos nuevos, modificados o reabiertos que alcanzan el umbral y la máxima gravedad. Las repeticiones no disparan el aviso. La opción de errores avisa si falla una importación. No hay reintentos automáticos de entrega.

| Uso | Variables |
| --- | --- |
| [Slack](https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks/) | `STUDIO_SLACK_WEBHOOK` de tipo Incoming Webhook |
| [Discord](https://docs.discord.com/developers/resources/webhook) | `STUDIO_DISCORD_WEBHOOK` de un canal |
| [Telegram](https://core.telegram.org/bots/api) | `STUDIO_TELEGRAM_TOKEN` y `STUDIO_TELEGRAM_CHAT_ID` |
| Conversación de Telegram | Añade `STUDIO_TELEGRAM_USER_ID` y selecciona **Link this review** |

Usa un bot dedicado, sin webhook activo ni otro consumidor de `getUpdates`. El enlace solo atiende al remitente y chat configurados. Mantén abierta la pestaña. Una pestaña en segundo plano puede tardar en recibir órdenes. Si se suspende la sesión, los mensajes anteriores al nuevo enlace se descartan. Un chat privado evita compartir las respuestas con todo un grupo. En grupos se requieren comandos con barra.

| Mensaje | Acción |
| --- | --- |
| `/status` y `/tasks` | Consulta el estado y la lista de tareas |
| `/main` y `/planner` | Selecciona el hilo para las siguientes preguntas |
| `/task T-1` | Selecciona la conversación de una tarea |
| `/task T-1 evidencia` | Consulta una tarea sin cambiar de hilo |
| `/main estado` y `/planner plan` | Pregunta a un agente concreto |

Las conversaciones de Telegram comparten el historial del hilo de Studio. A diferencia de los avisos agregados, las respuestas pueden incluir evidencia, nombres y contenido del modelo. El bot no ejecuta comandos del sistema ni cambia decisiones de la revisión.

### Codex CLI, OpenCode y otros clientes MCP

Los perfiles de modelo usan las API de los proveedores. Para consultar resultados desde un cliente local, exporta **Reports → JSON** y registra `report_mcp.py` con la ruta absoluta de esa copia. El programa solo ofrece `studio_review` por entrada y salida estándar. Devuelve un resumen paginado o el detalle de un `finding_id`. Lee el archivo seleccionado en cada consulta y omite las notas, el chat y el campo de responsable. El cliente puede enviar esos resultados a su propio modelo. La integración no modifica la memoria de Shokunin.

```bash
codex mcp add shokunin-studio -- python3 "/ruta/studio/report_mcp.py" "/ruta/informe.json"
opencode mcp add shokunin-studio -- python3 "/ruta/studio/report_mcp.py" "/ruta/informe.json"
```

Consulta las opciones de tu versión de [Codex](https://developers.openai.com/codex/mcp/) u [OpenCode](https://opencode.ai/docs/mcp-servers/). El servidor MCP es opcional y no requiere iniciar el servicio web.

## Formatos y decisiones

- **SARIF**. Lee resultados, regla, descripción, ubicaciones declaradas, recomendaciones y gravedad. Usa el valor numérico de `security-severity` si existe. Descarta el lote si una ejecución declara un fallo. En ausencia de puntuación aproxima `error`, `warning` y `note` a alta, media y baja. Esa correspondencia no equivale a una puntuación verificada.
- **Trivy JSON**. Admite vulnerabilidades de paquetes y errores de configuración. Deja fuera informes de secretos y licencias.
- **JSON de Studio**. El campo `findings` acepta registros con `asset` y `name` obligatorios y campos opcionales como `rule`, `location`, `level`, `impact`, `expected`, `observed` y `fix`. En `observations` los campos esperado y observado son textos obligatorios. Se comparan literalmente después de quitar espacios en los extremos.
- **Identidad**. Studio combina formato, regla, activo y huella, ubicación o título. Puede haber coincidencias ambiguas si el origen no da detalles suficientes. La deduplicación conserva el registro completo de mayor gravedad, muestra las observaciones alternativas y permite filtrar las discrepancias con **Conflicting sources**. Un hallazgo que reaparece recupera su ID, responsable y nota y vuelve a revisión. Revisa el informe original ante dudas.
- **Decisiones**. Una observación importada empieza en revisión. Los resultados nuevos o modificados requieren una nueva decisión. Cuando el registro se conserva, mantiene la asignación y la nota. **Add to current findings** conserva también los hallazgos no incluidos en la nueva entrada. Usa una instantánea completa para comparar ausencias.

## Datos y límites de esta versión

Los proyectos se guardan en IndexedDB, sin cifrado adicional. Cambiar de navegador, dirección o puerto puede cambiar el almacén. En algunos navegadores abrir un archivo local no permite persistencia. Vigila los avisos de almacenamiento y exporta antes de cerrar. Evita editar la misma revisión en varias pestañas.

Markdown y JSON incluyen las notas de cada hallazgo. Estos dos informes omiten el cuaderno privado, las notas de tarea, el historial y los chats. Reimportar JSON inicia otra revisión de los hallazgos, sin restaurar decisiones anteriores. El servicio local conserva la configuración y las conexiones en memoria. Procesa los mensajes del modelo y las integraciones, y guarda las versiones cifradas que solicites en Memory. El informe de tarea incluye la última revisión del modelo, que podría reflejar datos del contexto.

En **Reports → Save backup** puedes descargar el proyecto, incluidos chats, historial y notas privadas en texto plano. Guarda el archivo en un lugar privado. **Reports → Restore backup** crea un proyecto independiente con las integraciones desconectadas. Para pasar del archivo local al servicio Python, guarda la copia antes del cambio y restáurala en la nueva pestaña.

Studio revisa resultados aportados. No realiza escaneos activos, explotación de sistemas ni extracciones de bases de datos. El origen de los hallazgos y la calidad de las pruebas siguen siendo determinantes. No se ha medido una mejora de detección respecto a ARTEX.

## Desarrollo

```bash
python3 studio/build.py
node studio/tests/engine.test.cjs
node studio/tests/quality.cjs
python3 -m unittest discover -s studio/tests -v
```

Para las pruebas usa Node.js 22 o posterior. El paquete HTML se genera desde `src/` sin dependencias. Los tests de integración usan archivos sintéticos, un entorno de vistas en memoria y transportes simulados. El adaptador MCP sí arranca como proceso independiente en su prueba. Para la prueba visual opcional se necesita Playwright con Chromium y el servicio local en ejecución. Ejecuta `node studio/tests/browser.cjs` en una sesión con un perfil de prueba.

La propuesta para GitHub Pages está en `site/`. El parche se preparó contra el `index.html` de la rama `gh-pages` con identificador de archivo Git `9b1353aa2efaed18780a9fdf6cb7c6675a711576`. Cambia la explicación de Studio y el pie del avance. Conserva el resplandor, el tamaño, el mensaje «We are cooking...» y el modo de pantalla completa. El HTML de muestra desactiva persistencia, red e importación de ficheros. Para preparar los cambios en una copia de Pages, verifica y aplica `site/index.patch` sobre el índice y copia `site/studio-security.html` a la raíz del sitio. El script `build.py --pages-index /ruta/gh-pages/index.html` permite regenerar el parche. El proceso de compilación nunca publica.

Consulta también [las decisiones de arquitectura](DESIGN.md).
