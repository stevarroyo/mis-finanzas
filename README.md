# Mis Finanzas

App simple para el celular: llevar lo gastado en cada tarjeta de crédito y servicio, y ver cuándo vence cada uno.

- **Tarjetas**: día de cierre y de vencimiento. Cada gasto se suma al resumen que corresponde según la fecha de cierre. Compras en cuotas: se cargan una vez y se reparten en los meses siguientes.
- **Servicios**: día de vencimiento. Se carga el monto de la factura.
- Cada cuenta puede tener una imagen para elegirla rápido.
- "Marcar como pagada" cierra el período.
- Copia de seguridad desde el menú ⋮ (los datos se guardan solo en el celular).

Es una app web instalable (PWA), sin servidor ni dependencias: `index.html`, `style.css`, `app.js`.

## Probar en la compu

```
python3 -m http.server 8000
```

y abrir http://localhost:8000

## Instalar en Android

Abrir la dirección publicada en Chrome → menú ⋮ → **Agregar a pantalla principal** (o **Instalar app**).
