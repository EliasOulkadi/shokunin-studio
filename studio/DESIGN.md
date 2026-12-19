# Studio 0.4.0 frente a ARTEX

La comparación se basa en código y capturas del repositorio de ARTEX. No se ejecutó una instalación de ARTEX. Los cambios se hicieron sobre Studio 0.3.0. El producto está orientado a revisión defensiva, con trabajos de texto acotados. No se ha medido paridad de calidad o coste.

| Flujo | Referencia de ARTEX | Implementación en Studio |
| --- | --- | --- |
| Tareas | [Captura](https://github.com/BaaRai/ARTEX/blob/main/screenshots/tasks.png) y [código](https://github.com/BaaRai/ARTEX/blob/main/web/src/app/(main)/function/tasks/page.tsx) | Tabla, orden numérico, fijación, filtros, progreso aprobado y estado de la última ejecución. Las categorías y operaciones masivas quedan fuera de esta versión. |
| Sesiones | [Captura](https://github.com/BaaRai/ARTEX/blob/main/screenshots/sessions.png) y [componente](https://github.com/BaaRai/ARTEX/blob/main/web/src/app/(main)/function/tasks/detail/_tabs/sessions-tab.tsx) | Se conserva la separación entre segmentos de conversación, planificación, eventos y trabajadores. Los resultados se muestran cuando responde el modelo. El navegador gestiona la cola de una tarea cada vez. Al cerrar la pestaña se interrumpe. |
| Grafo | [Captura](https://github.com/BaaRai/ARTEX/blob/main/screenshots/graph.png) y [componente](https://github.com/BaaRai/ARTEX/blob/main/web/src/components/exploration-graph.tsx) | Reutiliza el cálculo por capas y la contracción de grupos de ARTEX. SVG con minimapa, zoom, detalle de vecinos y exportación. Las ramas enlazan objetivos con entradas de revisión. No demuestran que un agente haya verificado un hecho. El límite de 20 registros por página solo se aplica a Evidence paths. |
| Perfiles | [Modelos](https://github.com/BaaRai/ARTEX/blob/main/screenshots/llm.png) y [agentes](https://github.com/BaaRai/ARTEX/blob/main/screenshots/agents.png) | Seis adaptadores, un perfil en memoria por proveedor y selección por función. Las llamadas fallidas no se redirigen a otro proveedor de forma automática. |
| Persistencia | [Archivos y PostgreSQL](https://github.com/BaaRai/ARTEX/blob/main/docs/task-archive-storage.md) | IndexedDB para edición y SQLite para copias cifradas manuales. Las restauraciones se abren como copias sin conexiones y no sirven de caché automática. No hay almacenamiento S3 ni sincronización multiusuario. |
| Memoria y coste | [Medición del contexto](https://github.com/BaaRai/ARTEX/blob/main/docs/context-telemetry.md) y [presupuestos](https://github.com/BaaRai/ARTEX/blob/main/sidequestion/CONTEXT_BUDGET.md) | Studio separa datos guardados, memoria seleccionada, últimas intervenciones y entradas de cada trabajo. El proveedor informa del uso. Si faltan cifras, el denominador de llamadas medidas lo indica. No se aproxima el coste económico a partir de caracteres. |

## Otras referencias

[Langfuse](https://langfuse.com/docs/observability/features/token-and-cost-tracking) orientó la separación entre entrada, salida y caché. Los tokens en caché forman parte de la entrada. [DefectDojo](https://github.com/DefectDojo/Documentation/blob/master/docs/features.rst) se usó para contrastar la consolidación de informes. Studio conserva el historial, el origen y los desacuerdos. La ausencia de un registro en un informe posterior no demuestra que se haya resuelto.

## Decisiones que afectan al resultado

El contexto de cada objetivo incluye los registros expresamente citados o una selección por coincidencias léxicas, hasta el máximo elegido. Los campos se limitan a 480 caracteres. La vista previa muestra los datos que entran en la revisión y las referencias ausentes. La síntesis opcional usa hasta 1.500 caracteres de cada respuesta válida. Un resultado incompleto, una referencia desconocida o un fallo impide esa síntesis. Los objetivos no cambian de estado por una respuesta de modelo.

Para reutilizar una revisión se exige igualdad de proveedor, perfil, límite de salida y contexto de la misma tarea. La comparación incluye memoria seleccionada, objetivos y límites escritos. Los alias de modelos pueden cambiar en el proveedor. Usa Recompute all goals para forzar una revisión nueva. No se usan conversaciones completas como caché compartida entre tareas. Las notas privadas no se incorporan a las solicitudes de memoria. El contenido ya enviado puede permanecer en el historial.

Para medir mejoras harían falta ejecuciones comparables con el mismo modelo, conjunto de informes y criterios de aceptación. Como mínimo conviene comparar consumo comunicado, latencia, cobertura de los objetivos y proporción de citas correctas. Las pruebas deterministas verifican aislamiento y reducción de llamadas repetidas, sin medir la calidad de las respuestas de un proveedor real.
