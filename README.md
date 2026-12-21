# Gastronomio

Juego de cocina tipo "merge" en 3D: mezcla ingredientes en un tablero de 6×8,
prepara platos y atiende hasta 3 clientes a la vez. Español por defecto, con botón de inglés.

**Jugar:** https://nojsun.github.io/candy/

## Cómo se juega
- Arrastra un ingrediente sobre otro igual para subirlo de nivel (azúcar + azúcar = caramelo…).
- Algunas recetas especiales mezclan dos distintos (pescado asado + ensalada = plato del mar).
- Cada comida ocupa su propio espacio: 1×1, 2×1, 1×2 o 2×2.
- Arrastra la comida al cliente que la pidió. Si se acaba su paciencia, pierdes un corazón.
- Tira lo que estorba al bote de basura.

| Categoría | Nivel 1 → 5 |
|---|---|
| Dulces | Azúcar → Caramelo → Paleta → Helado de palito → Pastel |
| Verduras | Brote → Zanahoria → Tomate → Ensalada → Pizza vegetal |
| Pescados | Camarón → Pescado → Pescado asado → Sushi → Tabla de sushi |
| Carnes | Salchicha → Muslo → Filete → Hamburguesa → Pollo asado |

## Tecnología
- `core/` — toda la lógica en Rust (tablero, recetas, clientes, días), compilada a WebAssembly
  sin dependencias ni wasm-bindgen (~30 KB). Tests: `cargo test`.
- `web/` — three.js solo dibuja: modelos low-poly procedurales con colores por vértice,
  una geometría y un draw call por comida, sombras 1024², sin texturas ni descargas.
- `./build.sh` genera `dist/`. GitHub Actions lo publica en GitHub Pages en cada push.

Fuente: Fredoka (SIL OFL).
