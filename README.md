# Proyecto Canchas



## IMPORTANTE: ¡siempre reinstalar dependencias!

`node_modules` y el entorno virtual **no viajan por git**. Después de cada `git pull` (o al clonar la primera vez), ejecutar:

```
cd pflask-frontend
npm install
```

y en el backend:

```
cd pflask
pip install -r requirements.txt
```

Si no lo haces, el frontend muestra errores tipo `Failed to resolve import "..."` (por ejemplo `react-hook-form`, `yup`, `@hookform/resolvers`) y el backend `ModuleNotFoundError` (por ejemplo `jwt`).

Reinicia Flask y el frontend como siempre.


====================================
===== PARA PROBAR LOS USUARIOS =====
====================================

Administrador: juan@example.com o admin1 / demo1234
Cliente: carlos@example.com o cliente1 / demo1234 
Empleado: luis@example.com o empleado1 / demo1234


=====================================================
===== Para el archivo .env =====
=====================================================

1. Crear el archivo pflask/.env
2. Pegar exactamente este contenido en la carpeta .env:

DATABASE_URL=postgresql://neondb_owner:npg_dpl0vIMt2BbP@ep-late-frog-be5d26ys-pooler.c-9.us-east-2.aws.neon.tech/neondb?sslmode=require&channel_binding=require


=====================================================
===== Para probar la recuperacion de contraseña =====
=====================================================
-Recuperar contraseña no pide instalar nada mas. Usen un correo que exista en persona. El enlace aparece en la consola de Flask. Si quieren que llegue un Gmail de verdad, 

1. Crear el archivo pflask/auth/config/correo.env (si no existe).
2. Pegar exactamente este contenido en la carpeta correo.env:

SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=canchasrecuperar@gmail.com
SMTP_PASSWORD=wwiy vadd ousl dmwd
SMTP_FROM=canchasrecuperar@gmail.com
SMTP_USE_TLS=true
SMTP_USE_SSL=false
FRONTEND_URL=http://localhost:5173
SECRET_KEY=dev-secret-canchas-local

3. Guardar y reiniciar Flask.
