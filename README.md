# API de lógica

Recibe eventos del detector, ejecuta los modos de mensajes y competencia, y envía los resultados a la API visual existente.

Ejecuta `pnpm install` y `pnpm start` desde esta carpeta. Usa la configuración y base de datos del proyecto hermano `gift-detector`; consulta su README para inicio y recuperación.

- `POST /events/chat`: comentario normalizado.
- `POST /events/follow`: nuevo seguidor normalizado.
- `POST /events/gift`: regalo normalizado.
- `GET /status`: modo, créditos y estado de los diamantes de competencia.
- `GET /status?userKey=...`: incluye los diamantes pendientes de un participante concreto.

El servidor escucha exclusivamente en `127.0.0.1`. Si `LOGIC_API_TOKEN` está configurado, todos los endpoints requieren `Authorization: Bearer <token>`.

El límite `MAX_VISIBLE_MESSAGES` solo se aplica en modo `messages`. En modo `competition`, solo los comentarios `A` o `B` (sin distinguir mayúsculas y permitiendo puntuación alrededor) cuentan como votos y pausan la simulación durante `COMPETITION_PAUSE_SECONDS` (180 segundos por defecto). Los nombres visibles se configuran únicamente en `visual-reactive-engine`.

Configura `APP_MODE=competition_bombs` para mantener las reglas de competencia y reenviar también los nuevos seguidores. Abre el motor visual en `?mode=competition_bombs` para mostrar seguidores y regalos centrados en la pantalla de bombas.

En ambos modos de competencia, los diamantes de un regalo se guardan para el próximo voto válido de quien lo envió. Cada diamante vale 3 repeticiones y se aplica solo al lado elegido (`A` o `B`); el regalo no suma puntos inmediatamente ni reparte votos entre ambos lados. Una rosa de 1 diamante equivale a 3 votos.

## Eventos

`deliveryId` y `eventId` siguen siendo campos válidos del evento, pero son opcionales: no se validan, no se usan para descartar duplicados y la lógica no depende de ellos. `userKey` es opcional e identifica al participante para asociar sus regalos con sus votos; si falta, se usa el `sender`.

```json
{"type":"chat","deliveryId":"entrega-1","eventId":"chat-1","sender":"@fan","userKey":"id:123","text":"A"}
```

```json
{"type":"gift","deliveryId":"entrega-2","eventId":"regalo-1","sender":"@fan","userKey":"id:123","gift":"Rosa","count":1,"diamonds":1}
```

Una respuesta `202` indica que el evento fue guardado, no necesariamente que ya se mostró. Cada petición se procesa como un evento nuevo, incluso si repite ids. `sender` es opcional en chats (`@TikTok` por defecto) y `type` se toma de la ruta. Cada petición y cada rechazo se registra con hora en la consola.
