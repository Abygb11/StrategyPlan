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

El servidor incluido está pensado para desarrollo local y escucha en loopback. Para publicar el reporte, despliega la API detrás de HTTPS y un proxy inverso configurado para proteger el acceso a la ruta de edición; no expongas el servidor de desarrollo de Vite a Internet.
