/*
 * Quiz after the game.
 *
 * To change a question, edit PREGUNTAS_POR_BAILE below.
 * - pregunta: the question shown at the top of the right panel.
 * - respuestas: the three blue answer buttons.
 * - correcta: the index of the correct answer (0, 1 or 2), or the exact answer text.
 * - imagen: optional. By default the dance photo is used.
 */
const PREGUNTAS_POR_BAILE = {
    salsa: {
        pregunta: "Where did salsa emerge in the 1960s and 1970s?",
        respuestas: [
            "New York's Latino neighborhoods, especially Spanish Harlem",
            "The taverns of Andalusia",
            "The Recôncavo region of Bahia"
        ],
        correcta: 0
    },
    merengue: {
        pregunta: "Which three roots does merengue synthesize?",
        respuestas: [
            "Cuban son, clave, and jazz brass",
            "The European accordion, the African tambora, and the Taíno güira",
            "Mayohuacán drums and maracas"
        ],
        correcta: 1
    },
    samba: {
        pregunta: "Where did samba originate in the 17th century?",
        respuestas: [
            "In New York's Spanish Harlem",
            "In the taverns of Andalusia",
            "In the Recôncavo region of Bahia, Brazil"
        ],
        correcta: 2
    },
    flamenco: {
        pregunta: "How is the beat marked in flamenco?",
        respuestas: [
            "With the feet on a wooden board",
            "With the African tambora drum",
            "With the Taíno mayohuacán"
        ],
        correcta: 0
    },
    areito: {
        pregunta: "What did the areíto pass down through song and dance?",
        respuestas: [
            "The rules of the Spanish court",
            "The community's myths, victories, and genealogies",
            "The steps of the Portuguese fandango"
        ],
        correcta: 1
    }
};

const PUNTOS_EXTRA_PREGUNTA = 500;
const PREGUNTA_POR_DEFECTO = 'salsa';
const MS_ESPERA_TRAS_RESPONDER = 350;
const MS_SALTO_A_FINISH = 250;

let preguntaActual = null;
let preguntaRespondida = false;
let accionesPreguntaMontadas = false;
let focoPregunta = 0;
let marcaRespuestaMs = 0;
let temporizadorSaltoFinish = null;

function normalizarSlugPregunta(texto) {
    return String(texto || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '')
        .trim();
}

function datosBailePregunta() {
    const idx = Number.isInteger(state.selectedDanceIdx) ? state.selectedDanceIdx : 0;
    const registro = (typeof danceOptionsRegistro !== 'undefined' && danceOptionsRegistro[idx]) || {};
    const seleccion = (typeof danceOptionsElegir !== 'undefined' && danceOptionsElegir[idx]) || {};

    const nombre = registro.name || seleccion.name || 'Dance';
    const slug = registro.slug || normalizarSlugPregunta(nombre) || PREGUNTA_POR_DEFECTO;
    const datos = PREGUNTAS_POR_BAILE[slug] || PREGUNTAS_POR_BAILE[PREGUNTA_POR_DEFECTO];
    const imagen = datos.imagen || seleccion.img || `../img/dances/${slug}.webp`;

    return { idx, nombre, slug, imagen, datos };
}

function indiceCorrectoPregunta(datos) {
    if (Number.isInteger(datos.correcta)) {
        return datos.correcta >= 0 && datos.correcta < datos.respuestas.length
            ? datos.correcta
            : 0;
    }

    const indice = datos.respuestas.indexOf(datos.correcta);
    return indice >= 0 ? indice : 0;
}

function botonesRespuestaPregunta() {
    return [...document.querySelectorAll('#pregunta-respuestas .pregunta-respuesta')];
}

function itemsNavegablesPregunta() {
    const finish = document.getElementById('pregunta-finish');

    if (preguntaRespondida) {
        return finish ? [{ type: 'finish', el: finish }] : [];
    }

    const items = botonesRespuestaPregunta().map((el, index) => ({ type: 'answer', index, el }));

    const skip = document.getElementById('pregunta-skip');
    if (skip && !skip.disabled) items.push({ type: 'skip', el: skip });
    if (finish) items.push({ type: 'finish', el: finish });

    return items;
}

function pintarAyudaPregunta() {
    const ayuda = document.getElementById('pregunta-ayuda');
    if (!ayuda) return;

    const navegar = ayuda.querySelector('.ayuda-navegar');
    const accion = ayuda.querySelector('.ayuda-accion');

    if (navegar) navegar.classList.toggle('es-inactiva', preguntaRespondida);
    if (accion) accion.textContent = preguntaRespondida ? 'Continue' : 'Confirm';
}

function pintarFocoPregunta() {
    const items = itemsNavegablesPregunta();
    if (!items.length) {
        pintarAyudaPregunta();
        return;
    }

    if (focoPregunta >= items.length) focoPregunta = items.length - 1;
    if (focoPregunta < 0) focoPregunta = 0;

    botonesRespuestaPregunta().forEach(boton => {
        boton.classList.remove('es-foco');
        boton.setAttribute('aria-pressed', 'false');
    });

    const skip = document.getElementById('pregunta-skip');
    if (skip) skip.classList.remove('es-foco');

    const finish = document.getElementById('pregunta-finish');
    if (finish) finish.classList.remove('es-foco');

    const enfocado = items[focoPregunta];
    enfocado.el.classList.add('es-foco');
    if (enfocado.type === 'answer') enfocado.el.setAttribute('aria-pressed', 'true');

    pintarAyudaPregunta();
}

function moverFocoPregunta(delta) {
    const items = itemsNavegablesPregunta();
    if (!items.length) return;

    focoPregunta = (focoPregunta + delta + items.length) % items.length;
    pintarFocoPregunta();
}

function activarFocoPregunta() {
    const item = itemsNavegablesPregunta()[focoPregunta];
    if (!item) return;

    if (item.type === 'answer') responderPregunta(item.index);
    else if (item.type === 'skip') omitirPregunta();
    else confirmarPregunta();
}

function entradaPregunta(dir) {
    if (!preguntaActual) return;

    if (dir === 'DOWN') {
        moverFocoPregunta(1);
        return;
    }

    if (dir !== 'UP') return;

    if (preguntaRespondida && Date.now() - marcaRespuestaMs < MS_ESPERA_TRAS_RESPONDER) return;

    activarFocoPregunta();
}

function montarAccionesPregunta() {
    if (accionesPreguntaMontadas) return;

    const finish = document.getElementById('pregunta-finish');
    const skip = document.getElementById('pregunta-skip');
    if (!finish || !skip) return;

    finish.addEventListener('click', confirmarPregunta);
    skip.addEventListener('click', omitirPregunta);
    accionesPreguntaMontadas = true;
}

function montarPregunta() {
    const texto = document.getElementById('pregunta-texto');
    const respuestasEl = document.getElementById('pregunta-respuestas');
    const feedback = document.getElementById('pregunta-feedback');
    const imagen = document.getElementById('pregunta-imagen');
    const caption = document.getElementById('pregunta-baile');

    if (!texto || !respuestasEl || !feedback || !imagen) return;

    const { nombre, imagen: src, datos } = datosBailePregunta();
    preguntaActual = datos;
    preguntaRespondida = false;
    focoPregunta = 0;
    marcaRespuestaMs = 0;
    clearTimeout(temporizadorSaltoFinish);

    const skip = document.getElementById('pregunta-skip');
    if (skip) {
        skip.disabled = false;
        skip.classList.remove('es-deshabilitado', 'es-foco');
        skip.removeAttribute('aria-disabled');
    }

    state.score = Number(state.score) || 0;

    imagen.src = src;
    imagen.alt = `${nombre} dancer`;
    if (caption) caption.textContent = nombre;

    texto.textContent = datos.pregunta;
    respuestasEl.replaceChildren();

    datos.respuestas.forEach((respuesta, i) => {
        const boton = document.createElement('button');
        boton.type = 'button';
        boton.className = 'pregunta-respuesta';
        boton.textContent = respuesta;
        boton.addEventListener('click', () => responderPregunta(i));
        respuestasEl.appendChild(boton);
    });

    feedback.textContent = '';
    feedback.className = 'pregunta-feedback';

    montarAccionesPregunta();
    pintarFocoPregunta();
}

function responderPregunta(indice) {
    if (!preguntaActual || preguntaRespondida) return;

    const correcta = indiceCorrectoPregunta(preguntaActual);
    const botones = [...document.querySelectorAll('#pregunta-respuestas .pregunta-respuesta')];
    if (!botones[indice]) return;

    preguntaRespondida = true;
    focoPregunta = 0;
    marcaRespuestaMs = Date.now();
    const acerto = indice === correcta;

    botones.forEach((boton, i) => {
        boton.disabled = true;
        boton.classList.remove('es-foco');
        boton.classList.toggle('es-correcta', i === correcta);
        if (i === indice && !acerto) boton.classList.add('es-incorrecta');
    });

    const skip = document.getElementById('pregunta-skip');
    if (skip) {
        skip.disabled = true;
        skip.classList.add('es-deshabilitado');
        skip.classList.remove('es-foco');
        skip.setAttribute('aria-disabled', 'true');
    }

    pintarAyudaPregunta();

    clearTimeout(temporizadorSaltoFinish);
    temporizadorSaltoFinish = setTimeout(() => {
        if (!preguntaRespondida) return;
        pintarFocoPregunta();
    }, MS_SALTO_A_FINISH);

    const feedback = document.getElementById('pregunta-feedback');

    if (acerto) {
        state.score += PUNTOS_EXTRA_PREGUNTA;
        if (typeof guardarSesion === 'function') guardarSesion();
        if (feedback) {
            feedback.textContent = `Correct! +${PUNTOS_EXTRA_PREGUNTA} extra points`;
            feedback.className = 'pregunta-feedback es-acierto';
        }
        if (typeof tocarEfecto === 'function') tocarEfecto('acertar.mp3', 0.5);
    } else {
        if (feedback) {
            feedback.textContent = `Not quite. The correct answer is "${preguntaActual.respuestas[correcta]}".`;
            feedback.className = 'pregunta-feedback es-fallo';
        }
        if (typeof tocarEfecto === 'function') tocarEfecto('fallar.mp3', 0.4);
    }
}

function irAlScoreDeLaPregunta() {
    if (document.getElementById('pantalla-score')) {
        irAPantalla('pantalla-score', true);
        return;
    }

    window.location.href = 'score.html';
}

function confirmarPregunta() {
    if (!preguntaRespondida) {
        const feedback = document.getElementById('pregunta-feedback');
        if (feedback) {
            feedback.textContent = 'Choose an answer first, then press Up twice.';
            feedback.className = 'pregunta-feedback es-aviso';
        }
        return;
    }

    if (typeof tocarEfecto === 'function') tocarEfecto('seleccionar.mp3', 0.2);
    irAlScoreDeLaPregunta();
}

function omitirPregunta() {
    if (preguntaRespondida) return;
    if (typeof tocarEfecto === 'function') tocarEfecto('seleccionar.mp3', 0.2);
    irAlScoreDeLaPregunta();
}
