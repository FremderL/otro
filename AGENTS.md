# Reglas de Arquitectura y Desarrollo del Proyecto

## Regla obligatoria: Cobertura en MonteCristo News para todo cambio que afecte a clubes

**Cualquier funcionalidad, sistema o cambio que se desarrolle en el futuro y que afecte a los clubes del Estadio MonteCristo DEBE incluirse obligatoriamente en MonteCristo News.**

### Alcance de la regla
Aplica sin excepción a todo desarrollo que cree, modifique o exponga hechos relevantes de uno o varios clubes, incluyendo —pero sin limitarse a—:
- **Dirección técnica (DT)**: contrataciones, despidos por mal rendimiento, renovaciones, interinatos, sanciones o presión sobre el banquillo (`lib/football/managers.js`).
- **Pizarra y táctica**: cambios de formación, ajustes de estilo de juego o planes tácticos de temporada (`lib/football/managers.js`, `lib/football/match-state.js`).
- **Mercado y plantillas**: fichajes, ventas, préstamos, dorsales, ascensos de cantera, bajas, lesiones o suspensiones (`lib/football/transfers.js`, `lib/football/roster.js`, `lib/football/teams.js`).
- **Méritos deportivos y prestigio**: campeonatos, desempates por el título, rachas históricas, liderato, premios individuales ligados al club (como Balón de Oro) y ajustes de prestigio/Elo entre temporadas (`lib/football/ratings.js`, `lib/football/ballon-dor.js`).
- **Institución, estadio, finanzas o afición**: mejoras de estadio, patrocinios, tesorería/presupuesto de club, hitos públicos de *Mi afición* o cualquier otro evento institucional (`lib/football/fan-club.js`, `lib/football/club-profile.js`).

### Checklist obligatorio al desarrollar algo que afecte a clubes
1. **Registrar el módulo** en `CLUB_IMPACT_REGISTRY` dentro de `lib/football/club-news.js` indicando su dominio y los tipos de anuncio (`newsTypes`) que emite. *(Si un módulo nuevo de `lib/football/` es puramente técnico/infraestructura y no afecta a clubes, debe declararse justificadamente en `NON_CLUB_NEWS_MODULES`).*
2. **Emitir anuncios verificables y deterministas** en `buildClubNews(...)` (`lib/football/club-news.js`) con:
   - `id`, `type`, `priority`, `seasonMonth`, `clubId`, `clubName`, `badge`, `headline`, `subtitle`, `summary` y `spoken` (guion listo para locución de narrador/analista en español).
   - Respetar causalidad estricta (`settledAt <= asOf`, nunca filtrar hechos futuros ni datos privados de perfiles de usuario).
3. **Renderizar y narrar en MonteCristo News** (`public/estadio.js`): asegurar que el anuncio aparezca tanto en la transmisión audiovisual/subtitulada de **MonteCristo News** como en el tablero editorial de clubes.
4. **Cubrir con pruebas automatizadas**: añadir pruebas del nuevo anuncio y mantener en verde la auditoría automática de gobernanza en `tests/code-hygiene.test.js`.

Consulta el detalle técnico completo en `docs/montecristo-news-regla-clubes.md`.

---

## Regla obligatoria: ninguna actualización gasta recursos de más

**Todo cambio debe optimizarse para no consumir ancho de banda, CPU ni disco innecesarios.** El despliegue corre en Render con ancho de banda medido: cada byte difundido y cada reescritura de estado se pagan.

### Qué revisar antes de dar algo por terminado

1. **Difusión en sockets.** ¿Hace falta mandar el objeto entero a todo el lobby? Por defecto, **sí es una señal**: el mínimo que permita al cliente decidir si necesita pedir el estado (`{ season, jornada, closesAt, carry }` en lugar de un snapshot de 1 KB con ocho partidos). El cliente pide el detalle con su propio evento tipo `*_get` y **solo si el panel está abierto** y la señal cambió respecto de la anterior.
2. **Frecuencia × tamaño.** Un evento que se emite en cada barrido, en cada boleto o por partido multiplica el coste: mide `frecuencia × bytes` antes de decidir. Un payload de 1 KB a un lobby de 200 personas en cada boleto son 200 KB por evento.
3. **Escrituras periódicas.** Un barrido no debe reescribir el estado si no cambió nada. En archivo cada guardado reescribe la liga completa (~650 KB); en PostgreSQL reescribe filas de partidos y ligas. Comparar antes de guardar y agrupar por vuelta es lo normal, no una optimización opcional.
4. **Trabajo repetido por minuto.** Si algo corre cada 10 s, su coste se multiplica por 8.640 al día. Prefiere derivar de una fuente ya en memoria antes que recalcular o volver a serializar.
5. **Pruebas del coste.** Las mejoras de consumo se cubren con una prueba que falla si vuelve el despilfarro: número de guardados en un barrido sin trabajo, tamaño del payload difundido, número de consultas. Ejemplos: `tests/football-quiniela-service.test.js` («el barrido no reescribe la liga cuando no hay nada que liquidar») y `tests/football-sockets.test.js` (el aviso difundido no lleva el snapshot).

### Cómo medirlo antes de afirmarlo

```bash
# Tamaño de lo que se difunde
node -e "console.log(JSON.stringify(payload).length)"
# Escrituras por barrido (instrumenta _serializeLeague o el pool simulado)
# Consultas por vuelta: tests/football-store-pg.test.js usa un pool simulado que las cuenta
```

No se acepta «debería ser más rápido»: se mide antes y después, y el número queda en el PR.

---

## Convenciones de pruebas

- **Un archivo nuevo en `tests/*.test.js` corre solo.** `npm run test:unit`
  incluye todo lo que no esté en la lista de integración de
  `scripts/run-tests.js`; no hay que apuntarlo en `package.json` (antes sí, y un
  archivo olvidado no corría nunca en CI). Si tu prueba levanta un servidor HTTP,
  sockets o un proceso hijo, añádela a `INTEGRATION` en ese archivo; si necesita
  PostgreSQL real, a `POSTGRES`. El runner falla si una de esas listas nombra un
  archivo que ya no existe.
- **No dependas del reloj real para fechas de negocio.** El casino opera en
  `CASINO_TIME_ZONE` (`America/Mexico_City`): usa `calendarParts`, `monthKey`,
  `dayKey` o `nextLocalMidnight` de `lib/profile-store-shared.js` en vez de
  `toISOString().slice(0, 10)`, que es UTC y cambia de día a las 18:00 locales.
  Peor aún, un test que siembra una fecha en UTC pasa de día y otro falla según
  la hora a la que corra.
- **Los tests de rendimiento se corren sin contención.** El runner usa como mucho
  dos archivos en paralelo porque `tests/football-match-engine.test.js` mide el
  motor con un presupuesto por partido. Si mides algo, fija el escenario y mide
  aislado.

## Convenciones de los stores

- Hay dos backends para el mismo estado: archivo JSON y Postgres. La limpieza y
  normalización viven en `*-shared.js` para que los dos se comporten igual; si
  cambias un campo del perfil, cámbialo en `cleanProfile` y en el `pg` a la vez.
- Con `DATABASE_URL`, el esquema de los stores **se crea inline**
  (`CREATE TABLE IF NOT EXISTS`) al construirse. `migrations/` cubre solo las
  tablas administrativas y se aplica con `npm run migrate:db`. Es una decisión
  documentada en `docs/estadio-montecristo.md` (A4/A5): crear inline no altera
  columnas, así que la primera migración de una tabla existente exige arreglar el
  runner y añadir `preDeployCommand` al despliegue.
- Escritura atómica siempre con `atomicWriteFileSync` (`lib/atomic-file.js`):
  tmp + fsync + rename + fsync del directorio. No uses `fs.writeFileSync` directo
  para estado que deba sobrevivir a un reinicio.

## Variables de entorno

- **Todas son opcionales**: sin ninguna, el casino arranca con stores de archivo en
  `./data` y las funciones administrativas apagadas. La lista viva, con notas de
  cada flag, está en `.env.example`; si añades una, actualízala ahí.
- Los flags siguen la convención `on`/`true`/`1`/`yes` para activar; cualquier
  otra cosa apaga. Los que dependen de secretos son *fail-closed*: si falta el
  secreto, el proceso no arranca (mejor que arrancar sin MFA).
- Los tests de Postgres leen `FOOTBALL_TEST_DATABASE_URL` (los de lotería y
  fortuna, `LOTERIA_`/`FORTUNE_TEST_DATABASE_URL`); `npm run test:postgres` las
  rellena las tres con `DATABASE_URL`.

## Documentación

- `docs/README.md` es el índice: úsalo para saber qué leer y dónde va un
  documento nuevo. Un documento describe el estado y el *por qué* de una decisión,
  no el código línea a línea.
