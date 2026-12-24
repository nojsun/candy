// Spanish is the main language; English via the language button.

const STR = {
  es: {
    soundOn: 'Sonido: sí', soundOff: 'Sonido: no',
    store: 'Tienda', storeSub: 'El precio sube con cada compra del día: 1, 1, 2, 3, 5, 8… (máx. 512)', storeFree: 'Gratis en el modo libre', free: 'Gratis', noRoom: 'No hay sitio en el tablero',
    sandbox: 'Modo libre', sandboxTip: 'Todo desbloqueado, 5 clientes y sin perder corazones',
    shopTitle: '¡Fin del día {d}!', shopSub: 'Mejora tu cafetería con tus monedas', shopGo: 'Empezar día {d}',
    maxed: 'Máx.', poor: 'Te faltan monedas', bought: '¡Mejorado!',
    up0: 'Cafetería más grande', up0d: 'Siguiente: +1 cliente a la vez', up0q: 'Siguiente: los clientes llegan un 15% antes', up0m: '5 clientes y llegan mucho antes',
    up1: 'Decoración acogedora', up1d: 'Los clientes esperan un 8% más por nivel',
    up2: 'Mejor proveedor', up2d: 'Los ingredientes llegan un 8% más rápido por nivel',
    up3: 'Propinas', up3d: '+10% de monedas por pedido y nivel',
    up4: 'Corazón extra', up4d: '+1 corazón máximo por nivel',
    up5: 'Ingredientes frescos', up5d: 'Más ingredientes llegan ya mejorados',
    play: '¡Jugar!', tutorial: 'Tutorial', recipes: 'Recetario', resume: 'Seguir',
    menu: 'Menú', restart: 'Reiniciar', again: 'Jugar otra vez', close: 'Cerrar',
    tagline: 'Mezcla ingredientes, cocina platos y haz felices a tus clientes',
    day: 'Día', served: 'Clientes', best: 'Récord', coins: 'Monedas',
    next: 'Próximo ingrediente', paused: 'Pausa',
    gameOver: '¡Se acabó el turno!', finalScore: 'Ganaste {c} monedas y llegaste al día {d}.',
    newDay: '¡Día {d}! Recuperas un corazón ❤️',
    noRecipe: 'Esos dos no se mezclan', noSpace: '¡No hay espacio para el resultado!',
    notWanted: '¡No pidió eso! Perdió paciencia', blocked: 'No cabe ahí', full: '¡El tablero está lleno! Tira algo a la basura',
    lostHeart: '¡Un cliente se fue enfadado!',
    sameMakes: '+ igual =', combos: 'Recetas especiales (mezcla dos distintos)',
    bookHelp: 'Junta dos ingredientes iguales para subir de nivel. Algunas recetas especiales mezclan dos distintos.',
    sizes: 'Cada comida ocupa su propio espacio: 1×1, 2×1, 1×2 o 2×2.',
    skip: 'Saltar', nextBtn: 'Siguiente', start: '¡A cocinar!',
    t1: '¡Bienvenido a Gastronomio! Arrastra un <b>azúcar</b> encima del otro <b>azúcar</b> para mezclarlos.',
    t2: '¡Hiciste un <b>caramelo</b>! Tu cliente lo pidió: arrástralo hasta el cliente.',
    t3: 'Ahora mezcla dos <b>caramelos</b>. La <b>paleta</b> es más grande: ocupa 2 casillas.',
    t4: '¡Perfecto! Entrégale la <b>paleta</b> al cliente.',
    t5: 'Ese <b>pescado</b> ocupa espacio que necesitas. Arrástralo al <b>bote de basura</b>.',
    t6: 'Los ingredientes aparecen solos y llegan hasta <b>3 clientes</b>. Debajo de cada pedido ves sus ingredientes; <b>toca el pedido</b> para ver la receta completa. Atiéndelos antes de que se acabe su paciencia o perderás un corazón. ¡Mira el <b>Recetario</b> si olvidas una receta!',
    newRecipe: '¡Nueva receta!', sound: 'Sonido', voicesOn: 'Voces: sí', voicesOff: 'Voces: no',
    howTo: 'Cómo se prepara', gotIt: '¡Entendido!', basic: 'Es un ingrediente básico: aparece solo en el tablero.',
    tapHint: 'Toca un pedido para ver la receta',
    discovered: 'Recetas descubiertas: {n}/{t}',
    bookTip: 'Al arrastrar algo, se marcan en amarillo todas las cosas con las que se puede mezclar. Los ingredientes de lo que piden los clientes se marcan en verde.',
    lang: 'EN',
  },
  en: {
    soundOn: 'Sound: on', soundOff: 'Sound: off',
    store: 'Store', storeSub: 'Each buy today costs more: 1, 1, 2, 3, 5, 8… (max 512)', storeFree: 'Free in sandbox', free: 'Free', noRoom: 'No room on the board',
    sandbox: 'Sandbox', sandboxTip: 'Everything unlocked, 5 customers, no hearts lost',
    shopTitle: 'End of day {d}!', shopSub: 'Upgrade your café with your coins', shopGo: 'Start day {d}',
    maxed: 'Max', poor: 'Not enough coins', bought: 'Upgraded!',
    up0: 'Bigger café', up0d: 'Next: +1 customer at a time', up0q: 'Next: customers arrive 15% sooner', up0m: '5 customers, arriving much sooner',
    up1: 'Cozy decor', up1d: 'Customers wait 8% longer per level',
    up2: 'Better supplier', up2d: 'Ingredients arrive 8% faster per level',
    up3: 'Tips', up3d: '+10% coins per order per level',
    up4: 'Extra heart', up4d: '+1 max heart per level',
    up5: 'Fresh ingredients', up5d: 'More ingredients arrive already upgraded',
    play: 'Play!', tutorial: 'Tutorial', recipes: 'Recipe book', resume: 'Resume',
    menu: 'Menu', restart: 'Restart', again: 'Play again', close: 'Close',
    tagline: 'Mix ingredients, cook dishes and make your customers happy',
    day: 'Day', served: 'Customers', best: 'Best', coins: 'Coins',
    next: 'Next ingredient', paused: 'Paused',
    gameOver: 'Shift over!', finalScore: 'You earned {c} coins and reached day {d}.',
    newDay: 'Day {d}! You get a heart back ❤️',
    noRecipe: 'Those two don\u2019t mix', noSpace: 'No room for the result!',
    notWanted: 'Not what they ordered! They lost patience', blocked: 'It doesn\u2019t fit there', full: 'The board is full! Throw something away',
    lostHeart: 'A customer left angry!',
    sameMakes: '+ same =', combos: 'Special recipes (mix two different ones)',
    bookHelp: 'Merge two identical ingredients to level them up. Some special recipes mix two different ones.',
    sizes: 'Each food takes its own space: 1×1, 2×1, 1×2 or 2×2.',
    skip: 'Skip', nextBtn: 'Next', start: 'Let\u2019s cook!',
    t1: 'Welcome to Gastronomio! Drag a <b>sugar</b> onto the other <b>sugar</b> to mix them.',
    t2: 'You made a <b>candy</b>! Your customer ordered it: drag it to the customer.',
    t3: 'Now mix two <b>candies</b>. The <b>lollipop</b> is bigger: it takes 2 cells.',
    t4: 'Perfect! Hand the <b>lollipop</b> to the customer.',
    t5: 'That <b>fish</b> takes space you need. Drag it to the <b>trash bin</b>.',
    t6: 'Ingredients appear on their own and up to <b>3 customers</b> come in. Under each order you see its ingredients; <b>tap the order</b> to see the full recipe. Serve them before their patience runs out or you lose a heart. Check the <b>Recipe book</b> if you forget a recipe!',
    newRecipe: 'New recipe!', sound: 'Sound', voicesOn: 'Voices: on', voicesOff: 'Voices: off',
    howTo: 'How to make it', gotIt: 'Got it!', basic: 'It\u2019s a basic ingredient: it appears on the board by itself.',
    tapHint: 'Tap an order to see its recipe',
    discovered: 'Recipes discovered: {n}/{t}',
    bookTip: 'While you drag something, everything it can mix with glows yellow. Ingredients for what customers order glow green.',
    lang: 'ES',
  },
};

let lang = localStorage.getItem('gm_lang') || 'es';
if (!STR[lang]) lang = 'es';

export function getLang() { return lang; }
export function setLang(l) { lang = l; localStorage.setItem('gm_lang', l); document.documentElement.lang = l; }
export function t(key, vars) {
  let s = STR[lang][key] ?? STR.es[key] ?? key;
  if (vars) for (const k in vars) s = s.replace('{' + k + '}', vars[k]);
  return s;
}
document.documentElement.lang = lang;
