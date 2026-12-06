# Archivo Feinmann

Worker independiente de los portales. Importador histórico de metadatos de contratapas de José Pablo Feinmann, catálogo D1 y RSS con rotación diaria. No tiene dependencia de Otro Chaco.

## Despliegue
1. Crear una base D1 llamada archivo-feinmann.
2. Copiar su UUID en wrangler.toml (database_id).
3. Ejecutar npm install y npm run migrate.
4. Configurar el secreto ADMIN_PASSWORD con npx wrangler secret put ADMIN_PASSWORD.
5. Ejecutar npm run deploy. En Workers & Pages también se puede vincular este repositorio y configurar la misma base y secreto.

## Operación
- Abrir /admin. Usuario: admin. Contraseña: ADMIN_PASSWORD.
- Iniciar importación. El cron procesa lotes cada 30 minutos, priorizando domingos del archivo antiguo y luego el resto de días. Recorre también el índice moderno del autor.
- Revisar el catálogo, candidatos dudosos y errores. No se presupone que todos los días tengan archivo.
- El RSS /rss/feinmann.xml es público pero permanece vacío hasta habilitar distribución.
- Un artículo por día, hora de Argentina, sin repetir entradas. Los portales gestionan el vencimiento a 72 horas.
- El catálogo guarda título, fecha, URL y evidencia de autoría. Los textos íntegros no se copian automáticamente; se pueden incorporar desde un archivo propio/autorizado mediante la API administrativa POST /admin/body (JSON: url, body). La distribución admite solo registros con texto incorporado. No se almacena el HTML descargado.
- Para reintentar errores transitorios: botón Reintentar. Si se detecta un bloqueo del medio, se pausa el procesamiento.

## Pruebas
npm test. Las pruebas son locales; la integración real se comprueba después del despliegue.
