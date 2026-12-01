/*
 * Envío de señales al Arduino EN SEGUNDO PLANO (sin interfaz visible).
 *
 *   caderas NO visibles -> "up"
 *   rodillas NO visibles -> "down"
 *   caderas + rodillas visibles -> "stop"
 *
 * Reutiliza el puerto serial que ya usa el juego (state.port) o, si no hay,
 * uno previamente autorizado. Nunca abre el selector de puerto. Mismo baud
 * que pantalla-conectar.js / entrada.js: 115200.
 *
 * Las señales se escriben en console.log para poder verificar que funciona.
 * up/down se reenvían cada 1 segundo (for loop) hasta que vuelve stop.
 */

const SENAL_FONDO_BAUD = 115200;
const SENAL_FONDO = { STOP: 'stop', DOWN: 'down', UP: 'up' };
const SENAL_FONDO_MIN_SCORE = 0.4;
const SENAL_FONDO_REPETIR_MS = 1000;

let sfWriter = null;
let sfActivo = false;
let sfActual = null;
let sfMotivo = '';
let sfUltima = null;
let sfUltimoEnvio = 0;

async function senalFondoConectar() {
    if (sfWriter) return true;
    if (typeof navigator === 'undefined' || !navigator.serial || !navigator.serial.getPorts) return false;
    try {
        let puerto = (typeof state !== 'undefined' && state.port) ? state.port : null;
        if (!puerto) {
            const puertos = await navigator.serial.getPorts();
            puerto = puertos && puertos[0];
        }
        if (!puerto) return false;
        if (!puerto.readable) await puerto.open({ baudRate: SENAL_FONDO_BAUD });
        sfWriter = puerto.writable.getWriter();
        return true;
    } catch (e) {
        sfWriter = null;
        return false;
    }
}

async function senalFondoActivar() {
    sfActivo = true;
    await senalFondoConectar();
}

function senalFondoDesactivar() {
    sfActivo = false;
    if (sfWriter) {
        try { sfWriter.releaseLock(); } catch (e) { /* ya liberado */ }
        sfWriter = null;
    }
    sfActual = null;
    sfUltima = null;
}

function senalFondoEvaluar(keypoints) {
    const porNombre = {};
    for (const k of keypoints || []) {
        if (k && k.score >= SENAL_FONDO_MIN_SCORE) porNombre[k.name] = k;
    }
    const caderas = porNombre.left_hip && porNombre.right_hip;
    const rodillas = porNombre.left_knee && porNombre.right_knee;
    if (!caderas) return { senal: SENAL_FONDO.UP, motivo: 'sin cintura' };
    if (!rodillas) return { senal: SENAL_FONDO.DOWN, motivo: 'sin rodillas' };
    return { senal: SENAL_FONDO.STOP, motivo: 'cintura + rodillas' };
}

async function senalFondoEnviar(senal, motivo, reenvio) {
    if (!reenvio && senal === sfUltima) return;
    sfUltima = senal;
    sfUltimoEnvio = Date.now();
    console.log('[arduino] ' + senal + (reenvio ? ' (reenvío)' : '') + ' · ' + (motivo || ''));

    if (!sfWriter) {
        const conectado = await senalFondoConectar();
        if (!conectado) return;
    }
    try {
        await sfWriter.write(new TextEncoder().encode(senal + '\n'));
    } catch (e) {
        try { sfWriter.releaseLock(); } catch (err) { /* ya liberado */ }
        sfWriter = null;
    }
}

async function senalFondoActualizar(keypoints) {
    if (!sfActivo) return;
    const resultado = senalFondoEvaluar(keypoints);
    sfActual = resultado.senal;
    sfMotivo = resultado.motivo;
    await senalFondoEnviar(resultado.senal, resultado.motivo, false);
}

// for loop: reenvía up/down cada 1 segundo hasta que la señal vuelva a stop.
async function senalFondoBucle() {
    for (;;) {
        await new Promise(resolve => setTimeout(resolve, SENAL_FONDO_REPETIR_MS));
        if (!sfActivo || !sfActual || sfActual === SENAL_FONDO.STOP) continue;
        if (Date.now() - sfUltimoEnvio < SENAL_FONDO_REPETIR_MS) continue;
        await senalFondoEnviar(sfActual, sfMotivo, true);
    }
}

senalFondoBucle();
