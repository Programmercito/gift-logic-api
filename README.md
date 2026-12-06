# API de lógica

Recibe eventos del detector, ejecuta los modos de mensajes y competencia, y envía los resultados a la API visual existente.

Ejecuta `pnpm install` y `pnpm start` desde esta carpeta. Usa la configuración y base de datos del proyecto hermano `gift-detector`; consulta su README para inicio y recuperación.

- `POST /events/chat`: comentario normalizado.
- `POST /events/gift`: regalo normalizado.
- `GET /status`: modo, créditos y estado de los diamantes de competencia.
- `GET /status?userKey=...`: incluye los diamantes pendientes de un participante concreto.

El servidor escucha exclusivamente en `127.0.0.1`. Si `LOGIC_API_TOKEN` está configurado, todos los endpoints requieren `Authorization: Bearer <token>`.

El límite `MAX_VISIBLE_MESSAGES` solo se aplica en modo `messages`. En modo `competition`, cada voto real válido por Lucifer o Jesus pausa la simulación durante `COMPETITION_PAUSE_SECONDS` (120 segundos por defecto), por igual para ambos competidores.

## Eventos

Cada entrega necesita un `deliveryId` único que no cambie al reintentar. `eventId` es el identificador original de TikTok, si está disponible. `userKey` identifica al participante y permite asociar sus regalos con sus votos.

```json
{"type":"chat","deliveryId":"entrega-1","eventId":"chat-1","sender":"@fan","userKey":"id:123","text":"Lucifer"}
```

```json
{"type":"gift","deliveryId":"entrega-2","eventId":"regalo-1","sender":"@fan","userKey":"id:123","gift":"Rosa","count":1,"diamonds":1}
```

Una respuesta `202` indica que el evento fue guardado, no necesariamente que ya se mostró. Un reintento idéntico recibe `200`; reutilizar un `deliveryId` con otro contenido recibe `409`.
