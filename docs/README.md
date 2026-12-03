# Documentación de MonteCristo

`docs/` reúne las decisiones, auditorías e investigaciones del proyecto. No hace
falta leerlo entero: esta página es el punto de entrada.

**Convención:** cada documento describe el estado en el momento en que se
escribió y explica *por qué* se tomó una decisión. Cuando algo está superado, el
propio documento lo dice en su encabezado. Lo que manda es el código; si un
documento y el código discrepan, el documento es el que hay que actualizar.

---

## Empieza por aquí

| Si vienes a… | Lee |
|---|---|
| Entender qué es el proyecto y cómo correrlo | [`../README.md`](../README.md) (raíz) |
| Conocer las reglas obligatorias al desarrollar | [`../AGENTS.md`](../AGENTS.md) |
| Ver qué se endureció y qué riesgos quedan abiertos | [`revision-seguridad-y-endurecimiento.md`](revision-seguridad-y-endurecimiento.md) |
| Saber qué piezas existían sin hacer nada | [`auditoria-codigo-inerte.md`](auditoria-codigo-inerte.md) |
| Revisar qué se ahorró en ancho de banda y CPU | [`optimizacion-consumo.md`](optimizacion-consumo.md) |

## Seguridad y operación

- [`revision-seguridad-y-endurecimiento.md`](revision-seguridad-y-endurecimiento.md) — auditoría de seguridad (nov. 2026): hallazgos P0–P4, qué cambió y riesgos aceptados.
- [`seguridad-inyeccion-y-archivos.md`](seguridad-inyeccion-y-archivos.md) — inyección de scripts y subida de archivos.
- [`identidad-cuenta-invitado.md`](identidad-cuenta-invitado.md) — modelo de identidad cuenta ↔ invitado y economía coordinada.
- [`AUDITORIA-404-consola.md`](AUDITORIA-404-consola.md) — investigación de los 404 en consola.
- [`cloudflare-delante-de-render.md`](cloudflare-delante-de-render.md) — Cloudflare delante de Render, paso a paso.
- [`despliegue-alternativas-render.md`](despliegue-alternativas-render.md) — alternativas de hosting cuando se agota el ancho de banda de Render.

## Casino

- [`rueda-fortuna.md`](rueda-fortuna.md) — Rueda de la Fortuna.
- [`loteria.md`](loteria.md) — Lotería mexicana.
- [`album-cartas-gachapon.md`](album-cartas-gachapon.md) — álbum de cartas y gachapón.
- [`pasaporte-montecristo.md`](pasaporte-montecristo.md) — Pasaporte MonteCristo (propuesta y MVP).
- [`preferencias-perfil.md`](preferencias-perfil.md) — preferencias del perfil y automatismos.
- [`temas-estacionales.md`](temas-estacionales.md) — calendario estacional del lobby.
- [`casa-montecristo.md`](casa-montecristo.md) — eventos de carrera, mercado libre y bolsa de clubes.

## Estadio MonteCristo

Lo esencial, en orden de lectura recomendado:

1. [`estadio-montecristo.md`](estadio-montecristo.md) — documento maestro: motor de fútbol, liga autónoma y apuestas.
2. [`estadio-calendario-mensual.md`](estadio-calendario-mensual.md) — calendario de cada mes y ciclo del Balón de Oro.
3. [`estadio-resultado-autoritativo.md`](estadio-resultado-autoritativo.md) — por qué el marcador debe ser el mismo en todas partes.
4. [`estadio-auditoria-fuentes-unicas.md`](estadio-auditoria-fuentes-unicas.md) — auditoría de «una sola fuente».
5. [`estadio-partidos-sin-resultado.md`](estadio-partidos-sin-resultado.md) — partidos sin acta y cierre de temporada.

Después, por tema:

- **Cuotas y mercados:** [`estadio-cuotas-realistas.md`](estadio-cuotas-realistas.md), [`estadio-cuotas-favoritos.md`](estadio-cuotas-favoritos.md).
- **Plantillas y alineación:** [`estadio-plantillas-identidad.md`](estadio-plantillas-identidad.md), [`estadio-once-titular.md`](estadio-once-titular.md), [`estadio-alineacion-autocorregida.md`](estadio-alineacion-autocorregida.md), [`escudos.md`](escudos.md).
- **Transmisiones:** [`estadio-previa-comentaristas.md`](estadio-previa-comentaristas.md), [`plan-motor-partido-comentarios-v2.md`](plan-motor-partido-comentarios-v2.md).
- **Grada y relojes:** [`estadio-grada-y-relojes.md`](estadio-grada-y-relojes.md).
- **Estadísticas del premio:** [`estadio-estadisticas-del-resumen.md`](estadio-estadisticas-del-resumen.md).
- **Investigaciones puntuales:** [`estadio-kickoff-bloqueado.md`](estadio-kickoff-bloqueado.md), [`estadio-reprogramacion-automatica.md`](estadio-reprogramacion-automatica.md).

### Balón de Oro

- [`plan-balon-de-oro-montecristo.md`](plan-balon-de-oro-montecristo.md) — plan de principio a fin.
- [`lanzamiento-balon-de-oro-montecristo.md`](lanzamiento-balon-de-oro-montecristo.md) — lanzamiento controlado.
- [`informe-fase9-balon-de-oro.md`](informe-fase9-balon-de-oro.md) — informe de release, Fase 9.
- [`plantilla-edicion-balon-de-oro.md`](plantilla-edicion-balon-de-oro.md) — plantilla reutilizable por edición.

### Clubes y afición

- [`mi-aficion.md`](mi-aficion.md) — alcance actual de *Mi afición*.
- [`mi-once.md`](mi-once.md) — Mi Once del Estadio.
- [`quiniela.md`](quiniela.md) y [`quiniela-traspasos.md`](quiniela-traspasos.md) — quiniela y traspasos.
- [`recompensas-clubes.md`](recompensas-clubes.md) — diseño de recompensas de clubes.
- [`montecristo-news-noticiero-diario.md`](montecristo-news-noticiero-diario.md) — noticiero diario automático.
- [`montecristo-news-regla-clubes.md`](montecristo-news-regla-clubes.md) — **regla obligatoria**: todo cambio de clubes debe cubrirse en MonteCristo News.
- [`publicidad-patrocinadores.md`](publicidad-patrocinadores.md) — publicidad en La Previa.

## Notas de estado y límites

- [`estado-integracion.md`](estado-integracion.md) — estado de la integración solicitada.
- [`punto-7.md`](punto-7.md) — cambios adicionales y límites operativos.
- [`plan-diseno-movil.md`](plan-diseno-movil.md) — plan de diseño móvil (superado por la decisión de escritorio exclusivo; se conserva como historia).
