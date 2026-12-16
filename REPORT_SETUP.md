# Reporte financiero de Syderal

## Desarrollo local

Requiere Node.js 22 o posterior y npm.

1. Instala dependencias con `npm install`.
2. En la terminal del proyecto, ejecuta `npm run set-password` y define una contraseña de al menos 12 caracteres. El comando la solicita sin mostrarla y guarda únicamente su hash y salt en `.env`.
3. Inicia la API con `npm run api`.
4. En otra terminal, inicia la interfaz con `npm run dev` y abre la dirección local que indique Vite.

La API escucha solo en `127.0.0.1:3001`; Vite reenvía `/api` a ese servicio. El reporte financiero se guarda en `data/report.json` y los cambios narrativos del informe HOMY en `data/homy-report.json`. `.env` y `data/` están excluidos de Git.

## Edición

El informe HOMY se abre en modo de lectura. «Editar reporte» solicita la contraseña; el servidor valida el hash con scrypt, aplica límite a intentos y emite una sesión temporal en memoria. Se pueden editar y guardar títulos y textos narrativos; las cifras, tablas y gráficos de origen no se modifican. «Guardar cambios» valida y persiste el contenido en el servidor. «Cancelar edición» pregunta antes de descartar los cambios pendientes.

Para cambiar la contraseña, ejecuta `npm run set-password` otra vez y reinicia la API. Si se pierde `.env`, vuelve a configurarla antes de iniciar la API.

## PDF

«Descargar PDF» prepara un documento de impresión independiente con portada, logotipo, índice, resumen ejecutivo, secciones, gráficos y tablas. En el diálogo del navegador, selecciona tamaño A4 y «Guardar como PDF». Los controles de la aplicación no se incluyen. Guarda cualquier edición antes de descargar el PDF.

## Producción

En Vercel, conecta un almacén **privado** de Blob al proyecto y confirma que esté disponible `BLOB_READ_WRITE_TOKEN` en los entornos Production y Preview. La función `api/[...route].js` atiende `/api/auth` y `/api/homy-report`; el reporte se guarda como un blob privado.

Configura también estas variables en **Project → Settings → Environment Variables**:

- `REPORT_PASSWORD_SALT` y `REPORT_PASSWORD_HASH`: los genera `npm run set-password` en `.env`.
- `REPORT_SESSION_SECRET`: secreto aleatorio de 64 caracteres hexadecimales que el mismo comando guarda en `.env`.
- `BLOB_READ_WRITE_TOKEN`: Vercel lo agrega al conectar Blob si seleccionas la opción de agregar el token de lectura y escritura.

No subas `.env` a Git. Después de agregar o cambiar variables en Vercel, vuelve a desplegar para que la función las reciba. El frontend habilita «Editar reporte» cuando logra leer `/api/homy-report`; si sigue deshabilitado, revisa esa petición en las herramientas de red del navegador y los logs de Functions en Vercel.
