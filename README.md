# Shokunin Studio 0.4.0

Aplicación local de revisión defensiva para un operador. Organiza objetivos, informes, decisiones y conversaciones por tarea. La interfaz está en inglés. Los agentes de revisión utilizan el modelo que elijas para trabajar con documentación y preparar correcciones. No interactúan con objetivos de red ni ejecutan herramientas de pentesting.

## Instalar y abrir en un comando

Necesitas Python 3.11 o posterior con SQLite. En la distribución privada se necesita además [GitHub CLI](https://cli.github.com/) con una cuenta autorizada en el repositorio. Revisa [get.py](get.py) antes de ejecutar el instalador remoto. El instalador comprueba el SHA-256 indicado en ese script.

**Linux y macOS · repositorio privado**

```sh
gh api --hostname github.com -H 'Accept: application/vnd.github.raw+json' 'repos/EliasOulkadi/shokunin-studio/contents/get.py?ref=main' | python3 -I - --private
```

**Windows PowerShell · repositorio privado**

```powershell
gh api --hostname github.com -H 'Accept: application/vnd.github.raw+json' 'repos/EliasOulkadi/shokunin-studio/contents/get.py?ref=main' | py -3 -I - --private
```

**Instalación local sin GitHub CLI**. Desde la carpeta descomprimida, ejecuta `python3 install.py` en Linux y macOS o `py -3 install.py` en Windows. También puedes ejecutar directamente [Shokunin-Studio-0.4.0.pyz](dist/Shokunin-Studio-0.4.0.pyz) con Python. El paquete contiene la aplicación y las licencias. No requiere instalar paquetes de pip ni Docker.

Al arrancar se abre [Studio](http://127.0.0.1:8765/). Mantén abierta la terminal. Usa Ctrl+C para cerrar el servicio. Para volver a abrirlo usa `shokunin-studio` o `~/.local/bin/shokunin-studio` en macOS y Linux. En Windows busca **Shokunin Studio** en Inicio. Para actualizar, cierra el servicio y repite la instalación. Usa el mismo puerto y perfil de navegador para conservar el acceso a los proyectos.

Puedes añadir `--install-only`, `--no-browser`, `--port 8877` o `--offline`. El HTML sin servicio funciona con datos locales. Los modelos y las versiones de disco requieren el servicio. Si abres por primera vez una versión distinta, exporta antes una copia del proyecto anterior.

<details>
<summary>Vía de distribución para una futura publicación pública</summary>

Estos comandos solo funcionan con un repositorio público.

```sh
curl -fsSL https://raw.githubusercontent.com/EliasOulkadi/shokunin-studio/main/get.py | python3 -I -
```

```powershell
curl.exe -fsSL https://raw.githubusercontent.com/EliasOulkadi/shokunin-studio/main/get.py | py -3 -I -
```
</details>

## Primera sesión

1. En **Models → Connect** elige OpenAI, OpenRouter, Anthropic, DeepSeek, OpenCode Console u Ollama. Indica un ID de modelo disponible en tu cuenta. Guarda la clave solo en el servicio local. **Test** hace una consulta mínima que puede tener coste. Ollama requiere un modelo instalado. Asigna un perfil a **Review workers** y elige los perfiles para las conversaciones.
2. En **Tasks** escribe un objetivo por línea. Define tus límites y, si quieres, adjunta [review.json](studio/examples/review.json) u otro informe admitido. Sin datos, los agentes solo pueden proponer un plan de revisión. Para acotar una meta a registros concretos escribe sus identificadores, por ejemplo `SEC-001`.
3. Pulsa **Run agents**. Revisa las entradas de cada objetivo antes de enviarlas. Cada objetivo pendiente genera como máximo una llamada de revisión. Puedes añadir una síntesis si queda presupuesto. El paralelismo es un máximo. Con un solo objetivo trabaja un único revisor. Las llamadas de chat manual, las pruebas de conexión y los briefings son independientes.
4. En **Sessions** sigue los trabajos, abre respuestas, crea una conversación nueva con **New** o consulta **System events**. Pausar o detener afecta a la cola. Las solicitudes ya enviadas pueden completar su ejecución y facturarse. Mantén abierta la pestaña. Tras una interrupción vuelve a usar **Run agents** para aprovechar los resultados ya completados.
5. En **Explore Graph** arrastra, usa la rueda y selecciona nodos o el minimapa. Cambia a **Evidence paths** para ver el estado actual. En **Bubbles** filtra por gravedad. Solo tú puedes aceptar un objetivo. **Report** exporta las decisiones y la última ejecución. Los resultados del modelo requieren revisión humana.

![Grafo de una ejecución con datos sintéticos](docs/Task-graph.png)

## Qué recuerda la aplicación

- **Trabajo actual**. IndexedDB conserva los proyectos, incluidos los mensajes y resultados, sin cifrado adicional. Los datos se separan por perfil, origen y puerto. El navegador puede eliminarlos. Evita varias pestañas de edición.
- **Memory**. Guarda una decisión o una respuesta revisada. Private la deja fuera de futuras consultas de memoria. Relevant selecciona por palabras e identificadores. Pinned prioriza esa entrada dentro del presupuesto. La caducidad deja de usarla sin reescribir el historial. El límite inicial es de 1.800 caracteres y ocho entradas. Puedes llevarlo a cero. La recuperación de mensajes antiguos del mismo hilo y el uso de recuerdos del proyecto en tareas se activan por separado. Los últimos ocho turnos del chat se gestionan aparte.
- **Versiones cifradas**. En **Memory → Save encrypted version** usa una contraseña de 12 caracteres o más. El navegador cifra una copia completa con AES-GCM y una clave derivada con PBKDF2-SHA256. Se conserva en SQLite con identificador abreviado, fecha y tamaño visibles. El límite por versión es de 24 MiB. No se guarda la contraseña. **Restore from disk** crea un proyecto separado sin activar integraciones. Las versiones no se purgan automáticamente. Borrar un proyecto del navegador deja intactas las versiones. Guarda una copia externa para cubrir la pérdida del equipo.
- **Ubicación**. Linux y macOS usan `$XDG_DATA_HOME/shokunin-studio/versions.sqlite3` o `~/.local/share/shokunin-studio/versions.sqlite3`. Windows usa `%LOCALAPPDATA%\Shokunin Studio\versions.sqlite3`. Copia el archivo con el servicio detenido. Las copias portátiles de **Reports** están en texto plano.
- **Proveedores**. Las claves introducidas en Models duran hasta desconectar el perfil o cerrar el proceso. Los perfiles de entorno vuelven al reiniciar. Cada proveedor recibe la información que se le envía y aplica sus propias condiciones de tratamiento de datos. No escribas secretos en los campos de trabajo.

## Alcance y mantenimiento

Esta versión está pensada para un equipo de confianza con un único usuario local. No expongas el puerto fuera del equipo. No incluye cuentas de usuario, SSO, permisos por rol ni auditoría inmutable. El servicio local y sus perfiles se comparten entre pestañas. No se ha certificado para un despliegue corporativo.

Consulta la [guía](studio/README.md), la [comparación con ARTEX](studio/DESIGN.md), [NOTICE.md](NOTICE.md) y la [licencia AGPL v3](LICENSE). En Settings puedes descargar el código correspondiente. Para reconstruirlo ejecuta `python3 studio/build.py` y `python3 install.py --build`. Para una nueva versión cambia VERSION en studio/launcher.py antes de compilar y ejecuta `python3 install.py --release`. El paquete y el resumen SHA-256 de get.py se actualizan juntos.
