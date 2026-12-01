const FRAMES_PARA_CALIBRAR = 60;

/* ---- MoveNet (antes en movenet-core.js) ---- */
const MOVENET_RUTA_MODELO = '../movenet/model.json';

const MOVENET_OPCIONES = {
    // Franja central del frame que se le pasa al modelo (el video visible sigue completo).
    roi: { x0: 0.25, y0: 0, x1: 0.75, y1: 1 },
    minScorePunto: 0.30,
    minScoreCadera: 0.25,
    // El centro de la persona debe estar cerca del centro del frame.
    maxDesviacionCentro: 0.20,
    // Tamaño aparente permitido respecto de la persona fijada.
    minEscalaRel: 0.55,
    maxEscalaRel: 1.75,
    // Saltos bruscos = otra persona; se descarta el frame.
    maxSaltoCentro: 0.20,
    maxSaltoEscala: 0.35,
    // Tras muchos frames descartados se allows re-fijar con una pose estable.
    framesParaRefijar: 60,
    suavizadoLock: 0.85,
    // Si la persona se ve más chica que esto, se descarta (personas de atrás).
    escalaCorporalMinima: 140,
    // canvas con espejo (CSS scaleX(-1)), así que la pierna izquierda anatómica
    // está en la MITAD DERECHA del frame crudo que ve MoveNet.
    recorteLado: { left: [0.5, 1], right: [0, 0.5] }
};

const MOVENET_NOMBRES_COCO = [
    'nose', 'left_eye', 'right_eye', 'left_ear', 'right_ear',
    'left_shoulder', 'right_shoulder', 'left_elbow', 'right_elbow',
    'left_wrist', 'right_wrist', 'left_hip', 'right_hip',
    'left_knee', 'right_knee', 'left_ankle', 'right_ankle'
];

const roiCanvasMovenet = {};
const roiCtxMovenet = {};

const seguimientoMovenet = {
    lock: null,
    ultimaPose: null,
    descartes: 0,
    candidato: null,
    candidatoFrames: 0,
    motivo: 'sin-iniciar',
    framesAceptados: 0,
    framesDescartados: 0,
    ultimoAviso: null
};

function reiniciarSeguimientoMovenet() {
    seguimientoMovenet.lock = null;
    seguimientoMovenet.ultimaPose = null;
    seguimientoMovenet.descartes = 0;
    seguimientoMovenet.candidato = null;
    seguimientoMovenet.candidatoFrames = 0;
    seguimientoMovenet.motivo = 'sin-iniciar';
    seguimientoMovenet.framesAceptados = 0;
    seguimientoMovenet.framesDescartados = 0;
    seguimientoMovenet.ultimoAviso = null;
}

async function crearDetectorMovenet(rutaModelo) {
    if (typeof poseDetection === 'undefined' || typeof poseDetection.createDetector !== 'function') {
        throw new Error('Falta pose-detection.js (cargar antes que movenet-core.js)');
    }
    if (typeof tf !== 'undefined' && tf.setBackend && tf.ready) {
        let listo = false;
        try { listo = await tf.setBackend('webgl'); } catch (e) { listo = false; }
        if (!listo) {
            try { listo = await tf.setBackend('cpu'); } catch (e) { listo = false; }
        }
        await tf.ready();
    }
    const modelType = (poseDetection.movenet && poseDetection.movenet.modelType.SINGLEPOSE_LIGHTNING)
        || 'SinglePose.Lightning';
    return await poseDetection.createDetector(poseDetection.SupportedModels.MoveNet, {
        modelType: modelType,
        modelUrl: rutaModelo || MOVENET_RUTA_MODELO,
        enableSmoothing: true
    });
}

function prepararRoiMovenet(video, ancho, alto, lado) {
    const vw = video.videoWidth || ancho || 640;
    const vh = video.videoHeight || alto || 480;
    const outW = ancho || vw;
    const outH = alto || vh;
    const r = MOVENET_OPCIONES.roi;
    let x0 = r.x0;
    let x1 = r.x1;
    if (lado === 'left' || lado === 'right') {
        const mitad = MOVENET_OPCIONES.recorteLado[lado];
        x0 = mitad[0];
        x1 = mitad[1];
    }
    const x = Math.round(vw * x0);
    const y = Math.round(vh * r.y0);
    const w = Math.max(32, Math.round(vw * (x1 - x0)));
    const h = Math.max(32, Math.round(vh * (r.y1 - r.y0)));

    const clave = lado || 'full';
    const lienzo = roiCanvasMovenet[clave] || (roiCanvasMovenet[clave] = document.createElement('canvas'));
    const contexto = roiCtxMovenet[clave] || (roiCtxMovenet[clave] = lienzo.getContext('2d'));
    if (lienzo.width !== w || lienzo.height !== h) {
        lienzo.width = w;
        lienzo.height = h;
    }
    contexto.drawImage(video, x, y, w, h, 0, 0, w, h);

    return { x, y, w, h, vw, vh, outW, outH, canvas: lienzo, lado: clave };
}

function keypointsMovenet(pose, roi) {
    if (!pose || !pose.keypoints) return [];
    const sx = roi.outW / roi.vw;
    const sy = roi.outH / roi.vh;
    return pose.keypoints.map((kp, i) => ({
        name: MOVENET_NOMBRES_COCO[i] || ('punto_' + i),
        x: (roi.x + kp.x) * sx,
        y: (roi.y + kp.y) * sy,
        score: kp.score != null ? kp.score : 0
    }));
}

function piernasDeKeypoints(keypoints) {
    const base = ['left_hip', 'right_hip'];
    const piernas = ['left_knee', 'right_knee', 'left_ankle', 'right_ankle'];
    const out = {};
    for (const k of keypoints || []) {
        const min = piernas.includes(k.name) ? MOVENET_OPCIONES.minScorePunto
                                             : MOVENET_OPCIONES.minScoreCadera;
        if ((base.includes(k.name) || piernas.includes(k.name)) && k.score >= min) {
            out[k.name] = { name: k.name, x: k.x, y: k.y, score: k.score };
        }
    }
    return out;
}

function geometriaPersona(keypoints) {
    const porNombre = {};
    for (const k of keypoints || []) porNombre[k.name] = k;
    const caderaIzq = porNombre.left_hip;
    const caderaDer = porNombre.right_hip;

    let centro = null;
    let escala = null;
    if (caderaIzq && caderaDer) {
        centro = { x: (caderaIzq.x + caderaDer.x) / 2, y: (caderaIzq.y + caderaDer.y) / 2 };
        escala = Math.hypot(caderaIzq.x - caderaDer.x, caderaIzq.y - caderaDer.y);
    }
    return { centro, escala };
}

function aceptarPose(keypoints, ancho, esRecorteLado) {
    const g = geometriaPersona(keypoints);
    if (!g.centro || !g.escala || g.escala < 10) {
        return { aceptada: false, motivo: 'sin-caderas' };
    }

    // chica, es alguien al fondo y se descarta (también en recortes laterales).
    const tamano = escalaCuerpo(piernasDeKeypoints(keypoints)) || g.escala * 2;
    // g.escala es el ancho de cadera: también se exige un mínimo por sí solo,
    // para que un fallback con keypoints raros no deje pasar a alguien lejos.
    if (g.escala < 65 || tamano < MOVENET_OPCIONES.escalaCorporalMinima) {
        return { aceptada: false, motivo: 'lejos-de-la-camara' };
    }

    // completo: se omiten el filtro de centro y el lock global (ese es solo del cuadro completo).
    if (esRecorteLado) return { aceptada: true, centro: g.centro, escala: g.escala };

    const desviacion = Math.abs(g.centro.x - ancho / 2) / ancho;
    if (desviacion > MOVENET_OPCIONES.maxDesviacionCentro) {
        return { aceptada: false, motivo: 'fuera-del-centro' };
    }

    const lock = seguimientoMovenet.lock;
    if (lock) {
        const rel = g.escala / lock.escala;
        const saltoX = Math.abs(g.centro.x - lock.centro.x) / ancho;
        if (rel < MOVENET_OPCIONES.minEscalaRel) return { aceptada: false, motivo: 'mas-lejos' };
        if (rel > MOVENET_OPCIONES.maxEscalaRel) return { aceptada: false, motivo: 'mas-cerca-indeseado' };
        if (saltoX > MOVENET_OPCIONES.maxSaltoCentro) return { aceptada: false, motivo: 'salto-de-persona' };
    }
    return { aceptada: true, centro: g.centro, escala: g.escala };
}

function actualizarSeguimiento(keypoints, roi, ancho, raw, esRecorteLado) {
    const evaluacion = aceptarPose(keypoints, ancho, esRecorteLado);

    if (evaluacion.aceptada) {
        const g = evaluacion;
        if (esRecorteLado) {
            return {
                valido: true, keypoints, centro: g.centro, escala: g.escala,
                motivo: 'recorte-lado', roi, descartes: 0, rawKeypoints: raw || keypoints
            };
        }
        if (seguimientoMovenet.lock) {
            const a = MOVENET_OPCIONES.suavizadoLock;
            seguimientoMovenet.lock.centro.x = a * seguimientoMovenet.lock.centro.x + (1 - a) * g.centro.x;
            seguimientoMovenet.lock.centro.y = a * seguimientoMovenet.lock.centro.y + (1 - a) * g.centro.y;
            seguimientoMovenet.lock.escala = a * seguimientoMovenet.lock.escala + (1 - a) * g.escala;
        } else {
            seguimientoMovenet.lock = { centro: { ...g.centro }, escala: g.escala };
        }
        seguimientoMovenet.ultimaPose = keypoints;
        seguimientoMovenet.descartes = 0;
        seguimientoMovenet.candidato = null;
        seguimientoMovenet.candidatoFrames = 0;
        seguimientoMovenet.motivo = 'fijada';
        seguimientoMovenet.framesAceptados++;
        return {
            valido: true, keypoints, centro: g.centro, escala: g.escala,
            motivo: 'fijada', roi, descartes: 0,
            rawKeypoints: raw || keypoints
        };
    }

    // Frame descartado: conservamos la última pose de la persona fijada.
    seguimientoMovenet.descartes++;
    seguimientoMovenet.framesDescartados++;
    seguimientoMovenet.motivo = evaluacion.motivo;
    if (evaluacion.motivo === 'lejos-de-la-camara' && seguimientoMovenet.ultimoAviso !== 'lejos-de-la-camara') {
        console.log('[movenet] persona lejos de la camara · sin puntos');
    }
    seguimientoMovenet.ultimoAviso = evaluacion.motivo;

    // Si una pose alternativa se mantiene estable mucho tiempo, se permite re-fijar.
    const g = geometriaPersona(keypoints);
    if (evaluacion.motivo !== 'lejos-de-la-camara' && g.centro && g.escala && seguimientoMovenet.lock) {
        const parecida = seguimientoMovenet.candidato
            && Math.abs(g.centro.x - seguimientoMovenet.candidato.centro.x) < ancho * 0.08
            && Math.abs(g.escala - seguimientoMovenet.candidato.escala) < seguimientoMovenet.candidato.escala * 0.15;
        seguimientoMovenet.candidatoFrames = parecida ? seguimientoMovenet.candidatoFrames + 1 : 1;
        seguimientoMovenet.candidato = g;
        if (seguimientoMovenet.candidatoFrames >= MOVENET_OPCIONES.framesParaRefijar) {
            reiniciarSeguimientoMovenet();
            return actualizarSeguimiento(keypoints, roi, ancho, raw, esRecorteLado);
        }
    }

    // a nadie que esté al fondo. El Arduino igual recibe los puntos crudos.
    const sinPuntos = evaluacion.motivo === 'lejos-de-la-camara';
    return {
        valido: false,
        keypoints: sinPuntos ? null : seguimientoMovenet.ultimaPose,
        centro: g.centro, escala: g.escala,
        motivo: evaluacion.motivo, roi,
        descartes: seguimientoMovenet.descartes,
        esUltimaPose: !sinPuntos,
        rawKeypoints: raw || keypoints
    };
}

async function estimarPoseMovenet(detector, video, ancho, alto, opciones) {
    if (!detector) return { valido: false, motivo: 'detector-no-listo', keypoints: null };
    const lado = opciones && opciones.lado;
    const esRecorteLado = lado === 'left' || lado === 'right';
    const roi = prepararRoiMovenet(video, ancho, alto, lado);
    const poses = await detector.estimatePoses(roi.canvas);
    if (!poses || !poses.length) {
        if (!esRecorteLado) {
            seguimientoMovenet.descartes++;
            seguimientoMovenet.framesDescartados++;
            seguimientoMovenet.motivo = 'sin-persona';
        }
        return {
            valido: false, motivo: 'sin-persona', keypoints: esRecorteLado ? null : seguimientoMovenet.ultimaPose,
            esUltimaPose: !esRecorteLado, roi, descartes: seguimientoMovenet.descartes,
            centro: null, escala: null, rawKeypoints: null
        };
    }
    const keypoints = keypointsMovenet(poses[0], roi);
    return actualizarSeguimiento(keypoints, roi, ancho || roi.outW, keypoints, esRecorteLado);
}

/* ---- Helpers de pie / cintura (los usa la app y la página de prueba) ---- */

function puntoMedioCintura(piernas) {
    const a = piernas && piernas.left_hip;
    const b = piernas && piernas.right_hip;
    if (!a || !b) return null;
    return {
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
        ancho: Math.hypot(a.x - b.x, a.y - b.y)
    };
}

// Misma escala que usa pantalla-detector.js: distancia media cadera→tobillo.
function escalaCuerpo(piernas) {
    const largos = [];
    for (const lado of ['left', 'right']) {
        const cadera = piernas[lado + '_hip'];
        const tobillo = piernas[lado + '_ankle'];
        if (cadera && tobillo) largos.push(Math.hypot(cadera.x - tobillo.x, cadera.y - tobillo.y));
    }
    if (largos.length) return largos.reduce((a, b) => a + b, 0) / largos.length;
    const mid = puntoMedioCintura(piernas);
    return mid ? mid.ancho * 2 : null;
}

function crearBasePie(piernas, escala) {
    const mid = puntoMedioCintura(piernas);
    const base = {
        hipMidY: mid ? mid.y : null,
        scale: escala || (mid ? mid.ancho * 3 : 1),
        left: null,
        right: null
    };
    for (const lado of ['left', 'right']) {
        const rodilla = piernas[lado + '_knee'];
        const cadera = piernas[lado + '_hip'];
        if (rodilla && cadera && base.hipMidY != null) {
            base[lado] = {
                relY: rodilla.y - base.hipMidY,
                len: Math.hypot(rodilla.x - cadera.x, rodilla.y - cadera.y)
            };
        }
    }
    if (!base.left && base.right) base.left = { ...base.right };
    if (!base.right && base.left) base.right = { ...base.left };
    return base;
}

function senalPie(piernas, lado, base, adelanta, objetivoAdelante, objetivoAtras) {
    if (!base || !base[lado]) return 0;
    const rodilla = piernas[lado + '_knee'];
    const cadera = piernas[lado + '_hip'];
    if (!rodilla || !cadera) return 0;

    const hipMidY = base.hipMidY != null ? base.hipMidY : puntoMedioCintura(piernas)?.y;
    if (hipMidY == null) return 0;

    const dRel = (rodilla.y - hipMidY) - base[lado].relY;
    const dLen = Math.hypot(rodilla.x - cadera.x, rodilla.y - cadera.y) - base[lado].len;
    let senal = dRel + dLen;
    if (!adelanta) senal = -senal;

    const factor = adelanta ? (objetivoAdelante || 0.10) : (objetivoAtras || 0.07);
    const objetivo = factor * (base.scale || 1);
    if (objetivo <= 0) return 0;
    return Math.max(0, Math.min(100, (senal / objetivo) * 100));
}


const listaEjercicios = [
    { nombre: "Left Foot to the Left", imagen: "../img/dances/deteccion-bailes/Salsa/izquierda.mp4",          repsObjetivo: 3, tipoMovimiento: "pie_izquierdo_izquierda" },
    { nombre: "Right Foot to the Right",     imagen: "../img/dances/deteccion-bailes/Salsa/derecha.mp4",            repsObjetivo: 3, tipoMovimiento: "pie_derecho_derecha"     },
    { nombre: "Left Foot Forward",       imagen: "../img/dances/deteccion-bailes/Salsa/adelante-izquierda.mp4", repsObjetivo: 2, tipoMovimiento: "pie_izquierdo_adelante"  },
    { nombre: "Right Foot Forward",         imagen: "../img/dances/deteccion-bailes/Salsa/adelante-derecha.mp4",   repsObjetivo: 2, tipoMovimiento: "pie_derecho_adelante"    },
    { nombre: "Left Foot Back",          imagen: "../img/dances/deteccion-bailes/Salsa/izquierda-atras.mp4",    repsObjetivo: 2, tipoMovimiento: "pie_izquierdo_atras"     },
    { nombre: "Right Foot Back",            imagen: "../img/dances/deteccion-bailes/Salsa/derecha-atras.mp4",      repsObjetivo: 2, tipoMovimiento: "pie_derecho_atras"       }
];

const SECUENCIA_POR_DEFECTO = [
    "../img/dances/deteccion-bailes/Salsa/izquierda.mp4",
    "../img/dances/deteccion-bailes/Salsa/derecha.mp4",
    "../img/dances/deteccion-bailes/Salsa/adelante-izquierda.mp4"
];

const POSE_MANDA = false;
const SOLO_POSE = false;

const PLACA_POR_TIPO = {
    pie_izquierdo_izquierda: 'LEFT',
    pie_derecho_derecha:     'RIGHT',
    pie_izquierdo_adelante:  'UP',
    pie_derecho_adelante:    'UP',
    pie_izquierdo_atras:     'DOWN',
    pie_derecho_atras:       'DOWN'
};

const GLIFO_PLACA = { UP: '↑', DOWN: '↓', LEFT: '←', RIGHT: '→' };
const SVG_PLACA = {
    UP: '../img/arrow-up.svg',
    DOWN: '../img/arrow-down.svg',
    LEFT: '../img/arrow-left.svg',
    RIGHT: '../img/arrow-right.svg'
};

function paso(carpeta, nivel, archivo, nombre, reps, tipo) {
    return {
        nombre,
        repsObjetivo: reps,
        tipoMovimiento: tipo,
        imagen: `../img/dances/deteccion-bailes/${carpeta}/${nivel}/${archivo}`
    };
}

function demo(carpeta, nivel, archivos) {
    return archivos.map(a => `../img/dances/deteccion-bailes/${carpeta}/${nivel}/${a}`);
}

const danceOptionsDetector = [
    { name: "Salsa", niveles: {
        hard: {
            ejemplos:   demo("Salsa", "hard", ["izquierda.mp4", "derecha.mp4", "adelante-izquierda.mp4", "adelante-derecha.mp4"]),
            ejercicios: [
                paso("Salsa", "hard", "izquierda.mp4",           "Left Foot to the Left", 4, "pie_izquierdo_izquierda"),
                paso("Salsa", "hard", "derecha.mp4",             "Right Foot to the Right",     4, "pie_derecho_derecha"),
                paso("Salsa", "hard", "adelante-izquierda.mp4",  "Left Foot Forward",       3, "pie_izquierdo_adelante"),
                paso("Salsa", "hard", "adelante-derecha.mp4",    "Right Foot Forward",         3, "pie_derecho_adelante"),
                paso("Salsa", "hard", "izquierda-atras.mp4",     "Left Foot Back",          3, "pie_izquierdo_atras"),
                paso("Salsa", "hard", "derecha-atras.mp4",       "Right Foot Back",            3, "pie_derecho_atras")
            ]
        }
    }},
    { name: "Merengue",
      secuenciaVuelta: ['UP', 'UP', 'LEFT', 'LEFT', 'DOWN', 'DOWN', 'RIGHT', 'RIGHT'],
      niveles: {
        hard: {
            ejemplos:   demo("Merengue", "hard", ["derecha.mp4", "adelante.mp4", "adelante-atras.mp4", "vuelta.mp4"]),
            ejercicios: [
                paso("Merengue", "hard", "derecha.mp4",        "Step to the Right",     3, "pie_derecho_derecha"),
                paso("Merengue", "hard", "adelante-atras.mp4", "Forward and Back",      3, "adelante_atras"),
                paso("Merengue", "hard", "vuelta.mp4",         "The Turn",             2, "vuelta")
            ]
        }
      }},
    { name: "Samba", niveles: {
        hard: {
            ejemplos:   demo("Samba", "hard", ["pasitos-derecha.mp4", "adelante-atras.mp4", "atras-rapido.mp4"]),
            ejercicios: [
                paso("Samba", "hard", "pasitos-derecha.mp4", "Small Steps to the Right",          3, "pie_derecho_derecha"),
                paso("Samba", "hard", "adelante-atras.mp4",  "Forward and Back (Sequence)",  3, "adelante_atras_samba"),
                paso("Samba", "hard", "atras-rapido.mp4",    "Back Samba (Bounce)",     3, "atras_samba")
            ]
        }
    }},
    { name: "Flamenco", oculto: true, niveles: {
        hard: {
            ejemplos:   demo("Flamenco", "hard", ["izquierda-alante.webm", "derecha-alante.webm", "izquierda.webm", "derecha.webm"]),
            ejercicios: [
                paso("Flamenco", "hard", "izquierda-alante.webm", "Left Foot Forward",         3, "pie_izquierdo_adelante"),
                paso("Flamenco", "hard", "derecha-alante.webm",   "Right Foot Forward",           3, "pie_derecho_adelante"),
                paso("Flamenco", "hard", "izquierda.webm",        "Left Foot to the Left", 3, "pie_izquierdo_izquierda"),
                paso("Flamenco", "hard", "derecha.webm",          "Right Foot to the Right",     3, "pie_derecho_derecha")
            ]
        }
    }},
    { name: "Areíto",
      secuenciaVuelta: ['UP', 'LEFT', 'DOWN', 'RIGHT', 'UP'],
      niveles: {
        hard: {
            ejemplos:   demo("areito", "hard", ["adelante.mp4", "derecha.mp4", "izquierda.mp4"]),
            ejercicios: [
                paso("areito", "hard", "doble-adelante.mp4", "Double Forward", 3, "pie_derecho_adelante"),
                paso("areito", "hard", "adelante.mp4",       "Forward",       3, "pie_izquierdo_adelante"),
                paso("areito", "hard", "derecha.mp4",        "Right Side",   3, "pie_derecho_derecha"),
                paso("areito", "hard", "izquierda.mp4",      "Left Side", 3, "pie_izquierdo_izquierda"),
                paso("areito", "hard", "vuelta.mp4",         "The Turn",      2, "vuelta")
            ]
        }
      }}
];

function nivelEnCurso() {
    return 'hard';
}

function listaEjerciciosEnCurso() {
    const baile = danceOptionsDetector[state.selectedDanceIdx];
    if (!baile) return listaEjercicios;
    const nivel = baile.niveles && baile.niveles[nivelEnCurso()];
    return (nivel && nivel.ejercicios) || listaEjercicios;
}

function ejercicioActual() {
    return listaEjerciciosEnCurso()[state.ejercicioActualIdx];
}

function placaDelEjercicio(ejercicio) {
    return ejercicio && PLACA_POR_TIPO[ejercicio.tipoMovimiento];
}

const SCORE_MINIMO = 0.4;

const UMBRAL_ACIERTO = 0.8;
const RESET_MOVIMIENTO = 0.4;
const RESET_MOVIMIENTO_AF = 0.52;
const MS_SOSTENIDO = 1300;
const SCORE_MINIMO_BASE = 0.25;

let PROFUNDIDAD_OBJETIVO = 0.10;

let PROFUNDIDAD_OBJETIVO_ATRAS = 0.07;

window.profundidadObjetivo = (adelante, atras) => {
    if (adelante != null) PROFUNDIDAD_OBJETIVO = adelante;
    if (atras != null) PROFUNDIDAD_OBJETIVO_ATRAS = atras;
    return { adelante: PROFUNDIDAD_OBJETIVO, atras: PROFUNDIDAD_OBJETIVO_ATRAS };
};

function precargarVideos() {
    const todos = new Set();
    listaEjercicios.forEach(ejercicio => todos.add(ejercicio.imagen));
    SECUENCIA_POR_DEFECTO.forEach(v => todos.add(v));
    danceOptionsDetector.forEach(b => {
        if (!b.niveles) return;
        Object.values(b.niveles).forEach(nivel => {
            (nivel.ejemplos || []).forEach(v => todos.add(v));
            (nivel.ejercicios || []).forEach(ejercicio => ejercicio.imagen && todos.add(ejercicio.imagen));
        });
    });

    todos.forEach(src => {
        const v = document.createElement('video');
        v.src = src;
        v.preload = 'auto';
    });
}

function precargarModelo() {
    if (!state.detectorPromise) state.detectorPromise = crearDetector();
}

async function crearDetector() {
    if (typeof crearDetectorMovenet !== 'function') {
        throw new Error('Falta ../js/movenet-core.js (cargar antes que pantalla-detector.js)');
    }
    return await crearDetectorMovenet();
}

async function estimarLandmarks(video, opciones) {
    const resultado = await estimarPoseMovenet(
        state.detector, video, state.canvas.width, state.canvas.height, opciones);
    if (!(opciones && opciones.lado)) state.ultimoResultadoMovenet = resultado;
    return resultado;
}

async function pedirCamara() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('This browser does not allow camera access');
    }
    const guardada = state.camaraId || camaraRecordada();
    const base = { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' };
    if (!guardada) {
        return await navigator.mediaDevices.getUserMedia({ video: base, audio: false });
    }
    try {
        return await navigator.mediaDevices.getUserMedia({
            video: { ...base, deviceId: { exact: guardada } },
            audio: false
        });
    } catch (err) {
        return await navigator.mediaDevices.getUserMedia({ video: base, audio: false });
    }
}

async function encenderDetector() {
    if (state.detectionEngineReady) return;

    const panel = document.getElementById("exercise-instruction-panel");

    try {

        if (!state.detectorPromise) precargarModelo();

        panel.innerText = "Requesting camera...";
        if (!state.cameraStream) state.cameraStream = await pedirCamara();

        panel.innerText = "Loading model...";
        state.detector = await state.detectorPromise;

        state.canvas.width = 640;
        state.canvas.height = 480;
        state.video.srcObject = state.cameraStream;

        await esperarPrimerFotograma();

        state.detectionEngineReady = true;
        if (typeof senalFondoActivar === 'function') senalFondoActivar();
        panel.innerText = " Calibrating...";
        renderPoses();
    } catch (e) {
        console.error("No se pudo iniciar la detección:", e);
        state.detectionEngineReady = false;
        state.placaSolo = true;
        cargarEjercicio();
        anunciar(e && e.name === 'NotAllowedError'
            ? "No camera (permission denied) · confirm by stepping on the pad"
            : "No camera or MoveNet model · confirm each step by stepping on the pad", 3200);
    }
}

function esperarPrimerFotograma() {
    return new Promise((resolve, reject) => {
        if (state.video.readyState >= 2 && state.video.videoWidth > 0) {
            return resolve();
        }
        const t = setTimeout(() => reject(new Error('The camera did not deliver an image')), 12000);
        state.video.addEventListener('loadeddata', () => {
            clearTimeout(t);
            resolve();
        }, { once: true });
    });
}

function apagarDetector() {
    state.detectionEngineReady = false;

    if (state.detector && typeof state.detector.dispose === 'function') {
        try { state.detector.dispose(); } catch (e) { /* ya liberado */ }
    }
    state.detector = null;
    state.detectorPromise = null;
    if (typeof senalFondoDesactivar === 'function') senalFondoDesactivar();
    if (typeof reiniciarSeguimientoMovenet === 'function') reiniciarSeguimientoMovenet();

    state.pausaEntrePasos = false;
    const parada = document.getElementById('parada-paso');
    if (parada) parada.classList.remove('visible');

    if (state.cameraStream) {
        state.cameraStream.getTracks().forEach(t => t.stop());
        state.cameraStream = null;
    }
    if (state.video && state.video.srcObject) {
        state.video.srcObject.getTracks().forEach(t => t.stop());
        state.video.srcObject = null;
    }
    state.bucleOcupado = false;
}

window.addEventListener('pagehide', apagarDetector);

function reiniciarDetector() {
    state.ejercicioActualIdx = 0;
    state.repeticionesRealizadas = 0;
    state.framesCalibrados = 0;
    state.baseKeypoints = null;
    state.baseScale = null;
    state.basePie2D = null;
    state.ultimasPiernas = null;
    state.ultimoResultadoMovenet = null;
    state.ultimaLecturaPie = null;
    state.baseDzPie = { left: null, right: null };
    state.baseZTobillo = { left: null, right: null };
    state.positionHeld = false;
    state.enCooldown = false;
    state.vueltaPaso = 0;
    state.vueltaInicio = 0;
    state.secuenciaPaso = 0;
    state.placaSolo = false;
}

async function renderPoses() {
    if (!state.detectionEngineReady) return;

    if (state.bucleOcupado) return;
    state.bucleOcupado = true;

    try {
        await dibujarFrame();
    } finally {
        state.bucleOcupado = false;
    }

    if (state.detectionEngineReady) requestAnimationFrame(renderPoses);
}

async function dibujarFrame() {

    const landmarks = await estimarLandmarks(state.video);

    state.ctx.save();
    state.ctx.clearRect(0, 0, state.canvas.width, state.canvas.height);
    state.ctx.drawImage(state.video, 0, 0, state.canvas.width, state.canvas.height);

    const keypoints = (landmarks && landmarks.keypoints);

    // (incluso si el frame fue descartado por el foco de la persona del medio).
    if (typeof senalFondoActualizar === 'function') {
        senalFondoActualizar(landmarks && landmarks.rawKeypoints
            ? landmarks.rawKeypoints : (keypoints || []));
    }

    if (keypoints) {
        const piernas = piernasDeKeypoints(keypoints || []);
        state.ultimasPiernas = piernas;
        dibujarPiernas(piernas);

        if (state.framesCalibrados < FRAMES_PARA_CALIBRAR) {
            calibrar(piernas);
        } else if (state.pausaEntrePasos) {
        } else {
            const ejercicio = ejercicioActual();
            const esAdelanteAtras = ejercicio
                && (ejercicio.tipoMovimiento.includes('adelante')
                    || ejercicio.tipoMovimiento.includes('atras'));

            if (esAdelanteAtras) {
                // pierna que pide la instrucción. La imagen en pantalla sigue completa.
                const lado = ladoEsperadoDelEjercicio(ejercicio);
                const landmarksLado = await estimarLandmarks(state.video, { lado });
                const kpLado = (landmarksLado && landmarksLado.keypoints);
                const piernasLado = kpLado ? piernasDeKeypoints(kpLado || []) : {};
                state.ultimoRecorteLado = lado;
                state.ultimasPiernas = piernasLado;
                medirAvance(piernasLado);
            } else {
                medirAvance(piernas);
            }
        }
    } else {
        state.ultimasPiernas = null;
    }

    state.ctx.restore();
}

function medirEscalaCuerpo(piernas) {
    return escalaCuerpo(piernas);
}

function calibrar(piernas) {
    const panel = document.getElementById("exercise-instruction-panel");
    panel.innerText = " Calibrating posture...";
    pintarBarra(state.framesCalibrados / FRAMES_PARA_CALIBRAR * 100);

    if (state.framesCalibrados === FRAMES_PARA_CALIBRAR - 1) {
        const escala = medirEscalaCuerpo(piernas);

        if (escala) {
            state.baseKeypoints = mapear(piernas);
            state.baseScale = escala;
            state.basePie2D = crearBasePie(piernas, escala);
            // Compatibilidad con el panel de depuración: ya no hay coordenada z.
            state.baseDzPie = { left: null, right: null };
            state.baseZTobillo = { left: null, right: null };
        } else {
            state.framesCalibrados = 0;
            panel.innerText = " I can't see all of you, step back a little";
            return;
        }
    }
    state.framesCalibrados++;

    if (state.framesCalibrados === FRAMES_PARA_CALIBRAR) cargarEjercicio();
}

function mapear(piernas) {
    const out = {};
    for (const k in piernas) out[k] = { ...piernas[k] };
    return out;
}

// MoveNet no entrega z: adelante/atrás se mide con el cambio de altura del
// tobillo y de la longitud aparente de la pierna, calibrados en 2D.
function scorePasoPose(piernas, lado, adelanta) {
    return senalPie(piernas, lado, state.basePie2D, adelanta,
        PROFUNDIDAD_OBJETIVO, PROFUNDIDAD_OBJETIVO_ATRAS);
}

// [VIEJO / sin uso] Ya no se decide el lado: se usa la rodilla con nombre.
function ladoEsperadoDelEjercicio(ejercicio) {
    const tipo = ejercicio && ejercicio.tipoMovimiento || '';
    if (tipo.includes('izquierdo')) return 'left';
    if (tipo.includes('derecho')) return 'right';
    return null;
}

function medirAvance(piernas) {
    const ejercicio = ejercicioActual();
    const base = state.baseKeypoints;
    if (!ejercicio || !base || !state.baseScale) return;

    if (ejercicio.tipoMovimiento === 'vuelta') {
        medirVuelta();
        return;
    }

    if (esEjercicioSecuencia(ejercicio.tipoMovimiento)) {
        medirSecuenciaPose(piernas);
        return;
    }

    const escala = state.baseScale;
    let score = 0;

    const esAdelanteAtras = ejercicio.tipoMovimiento.includes('adelante')
                         || ejercicio.tipoMovimiento.includes('atras');

    const Necesarios = {
        pie_izquierdo_izquierda: ['left_knee'],
        pie_derecho_derecha: ['right_knee'],
        pie_izquierdo_adelante: ['left_knee', 'right_knee'],
        pie_derecho_adelante:   ['left_knee', 'right_knee'],
        pie_izquierdo_atras:    ['left_knee', 'right_knee'],
        pie_derecho_atras:      ['left_knee', 'right_knee']
    }[ejercicio.tipoMovimiento] || [];

    const listo = esAdelanteAtras
        ? Necesarios.some(n => piernas[n] && base[n])
        : Necesarios.every(n => piernas[n] && base[n]);
    if (!listo) return;

    switch (ejercicio.tipoMovimiento) {
        case "pie_izquierdo_izquierda":
        case "pie_derecho_derecha": {
            const lado = ejercicio.tipoMovimiento.includes('izquierda') ? 'left' : 'right';
            const dx = piernas[`${lado}_knee`].x - base[`${lado}_knee`].x;
            const delta = ejercicio.tipoMovimiento.includes('derecha') ? -dx : dx;
            score = Math.max(0, Math.min(100, (delta / (escala * 0.12)) * 100));
            break;
        }

        case "pie_izquierdo_adelante":
        case "pie_derecho_adelante":
        case "pie_izquierdo_atras":
        case "pie_derecho_atras": {
            const adelanta = ejercicio.tipoMovimiento.includes('adelante');
            const esperado = ladoEsperadoDelEjercicio(ejercicio);
            score = scorePasoPose(piernas, esperado, adelanta);
            state.ultimaLecturaPie = { lado: esperado, score, adelanta, esperado };
            break;
        }
    }

    if (state.enCooldown) {
        pintarBarra(100);
        return;
    }

    if (SOLO_POSE) {
        if (score >= 100) {
            destelloBarra('paso-listo');
            tocarEfecto('acertar.mp3', 0.5);
            pintarBarra(100);
            confirmarRepeticion();
        } else {
            pintarBarra(score);
        }
        return;
    }

    // La repetición solo cuenta al pisar la placa. Aquí la pose únicamente
    // arma el paso y la barra muestra la confianza real alcanzada.
    const umbralArmar = UMBRAL_ACIERTO * 100;
    if (score >= umbralArmar && !state.positionHeld) {
        state.positionHeld = true;
    }

    const reset = esAdelanteAtras ? RESET_MOVIMIENTO_AF : RESET_MOVIMIENTO;

    if (score < 100 * reset && state.positionHeld) {
        if (state.repeticionesRealizadas < ejercicio.repsObjetivo) {
            state.positionHeld = false;
            anunciar(`${ejercicio.nombre}!`);
            pintarHintPlaca([placaDelEjercicio(ejercicio)]);
        }
    }

    pintarBarra(score);
}

function pulsacionPlaca(dir) {
    if (state.pausaEntrePasos) {
        if (dir === 'UP') avanzarParadaPaso();
        return;
    }

    if (!state.placaSolo && !state.detectionEngineReady) return;

    const ejercicio = ejercicioActual();
    if (!ejercicio) return;

    if (ejercicio.tipoMovimiento === 'vuelta') {
        procesarPulsacionVuelta(dir);
        return;
    }

    if (esEjercicioSecuencia(ejercicio.tipoMovimiento)) {
        procesarPulsacionSecuencia(dir);
        return;
    }

    if (SOLO_POSE && !state.placaSolo) {
        destelloBarra('paso-fallo');
        tocarEfecto('fallar.mp3', 0.25);
        anunciar("Pad off · the rep counts with a 100% pose", 1500);
        return;
    }

    const esperada = placaDelEjercicio(ejercicio);

    if (dir !== esperada) {
        destelloBarra('paso-fallo');
        tocarEfecto('fallar.mp3', 0.25);
        anunciar(`That's not the pad · step on ${GLIFO_PLACA[esperada]}`, 1200);
        return;
    }

    if (state.enCooldown) return;

    const esAdelante = ejercicio.tipoMovimiento.includes('adelante');
    const esAdelanteAtras = esAdelante || ejercicio.tipoMovimiento.includes('atras');

    // Adelante/atrás: el botón confirma, pero si los puntos están se valida
    // con el punto medio de la cintura que pie se movió realmente.
    if (esAdelanteAtras) {
        const piernas = state.ultimasPiernas;
        const esperado = ladoEsperadoDelEjercicio(ejercicio);
        const necesarios = ['left_hip', 'right_hip', `${esperado}_hip`, `${esperado}_knee`];
        const faltan = !piernas || !state.basePie2D || !state.basePie2D[esperado]
            || necesarios.some(n => !piernas[n]);

        if (!faltan) {
            // con el nombre que pide la instrucción (left_knee / right_knee).
            const scoreLado = scorePasoPose(piernas, esperado, esAdelante);
            state.ultimaLecturaPie = { lado: esperado, score: scoreLado, adelanta: esAdelante, esperado };
            if (scoreLado < UMBRAL_ACIERTO * 100) {
                destelloBarra('paso-fallo');
                tocarEfecto('fallar.mp3', 0.25);
                anunciar(`Move the ${esperado === 'left' ? 'left' : 'right'} knee ${esAdelante ? 'forward' : 'back'} first`, 1500);
                return;
            }
        }
        // Si faltan puntos, el botón basta.
    }

    if (POSE_MANDA && !state.placaSolo && !state.positionHeld) {
        destelloBarra('paso-fallo');
        tocarEfecto('fallar.mp3', 0.25);
        anunciar(`Movement first · the ${GLIFO_PLACA[esperada]} pad counts when the pose is ready`, 1600);
        return;
    }

    destelloBarra('paso-listo');
    tocarEfecto('acertar.mp3', 0.5);
    confirmarRepeticion();
}

function confirmarRepeticion(avisoPropio) {
    state.positionHeld = false;
    registrarRepeticionValida();

    if (!avisoPropio) {
        const ejercicio = ejercicioActual();
        const reps = state.repeticionesRealizadas;
        const total = ejercicio ? ejercicio.repsObjetivo : 0;
        if (total && reps >= total) anunciar("Good! Exercise complete");
        else anunciar(`Good! Rep ${reps} of ${total}`, 1200);
    }

    state.enCooldown = true;
    (async () => {
        await esperar(MS_SOSTENIDO);
        state.enCooldown = false;
        state.positionHeld = false;
    })();
}

const SECUENCIA_VUELTA = ['RIGHT', 'DOWN', 'LEFT'];

const NOMBRE_PLACA = { UP: 'up', DOWN: 'down', LEFT: 'left', RIGHT: 'right' };

function secuenciaVueltaActual() {
    const baile = danceOptionsDetector[state.selectedDanceIdx];
    return (baile && baile.secuenciaVuelta) || SECUENCIA_VUELTA;
}

function barraPorPisoVuelta() {
    return 100 / secuenciaVueltaActual().length;
}

function glifosVuelta() {
    return secuenciaVueltaActual().map(d => GLIFO_PLACA[d]).join(' ');
}

function procesarPulsacionVuelta(dir) {
    if (state.enCooldown) return;

    const sec = secuenciaVueltaActual();
    const glifos = glifosVuelta();
    const ahora = Date.now();

    const esperada = sec[state.vueltaPaso];

    if (dir === esperada) {
        if (!state.vueltaInicio) state.vueltaInicio = ahora;
        state.vueltaPaso += 1;

        if (state.vueltaPaso >= sec.length) {
            destelloBarra('paso-listo');
            tocarEfecto('acertar.mp3', 0.5);
            anunciar("Turn complete!", 1000);
            state.vueltaPaso = 0;
            state.vueltaInicio = 0;
            pintarHintVuelta(sec.length);
            pintarBarra(100);
            confirmarRepeticion(true);
            return;
        }

        const viene = sec[state.vueltaPaso];
        anunciar(`Good! Now ${NOMBRE_PLACA[viene]} ${GLIFO_PLACA[viene]}`, 1200);
        pintarBarra(state.vueltaPaso * barraPorPisoVuelta());
        pintarHintVuelta(state.vueltaPaso);
        return;
    }

    const recien = state.vueltaPaso > 0 ? sec[state.vueltaPaso - 1] : null;
    if (recien && dir === recien) return;
    state.vueltaPaso = 0;
    state.vueltaInicio = 0;
    destelloBarra('paso-fallo');
    tocarEfecto('fallar.mp3', 0.25);
    anunciar(`Not that one · the turn goes ${glifos}`, 1200);
    if (dir === sec[0]) {
        state.vueltaPaso = 1;
        state.vueltaInicio = ahora;
        pintarBarra(barraPorPisoVuelta());
        pintarHintVuelta(1);
        return;
    }
    pintarHintVuelta(0);
}

function medirVuelta() {
    if (state.enCooldown) {
        pintarBarra(100);
        return;
    }
    pintarBarra(state.vueltaPaso * barraPorPisoVuelta());
}

const EJERCICIOS_SECUENCIA = {
    atras_samba: {
        nombre: "bounce",
        pose: [
            { lado: 'left',  adelanta: false },
            { lado: 'right', adelanta: false }
        ],
        placas: ['DOWN', 'DOWN'],
        avisoSegunda: "Good! Now back with the right foot ↓",
        avisoCompleto: "Bounce complete!"
    },
    adelante_atras_samba: {
        nombre: "forward and back",
        soloBoton: true,
        pose: [
            { lado: 'left', adelanta: true  },
            { lado: 'left', adelanta: false }
        ],
        placas: ['UP', 'DOWN'],
        avisoSegunda: "Good! Now back with the left foot ↓",
        avisoCompleto: "Forward and back complete!"
    },
    adelante_atras: {
        nombre: "forward and back",
        soloBoton: true,
        pose: [
            { lado: 'left',  adelanta: true  },
            { lado: 'right', adelanta: false }
        ],
        placas: ['UP', 'DOWN'],
        avisoSegunda: "Good! Now press DOWN ↓",
        avisoCompleto: "Forward and back complete!"
    }
};

const esEjercicioSecuencia = tipo => !!EJERCICIOS_SECUENCIA[tipo];

function pintarHintSecuencia(pasosDados) {
    const hint = document.getElementById('placa-hint');
    if (!hint) return;

    const ejercicio = ejercicioActual();
    const cfg = ejercicio && EJERCICIOS_SECUENCIA[ejercicio.tipoMovimiento];
    if (!cfg) return;

    hint.replaceChildren();
    hint.classList.remove('apretada');
    cfg.placas.forEach((dir, i) => {
        const img = document.createElement('img');
        img.src = SVG_PLACA[dir];
        img.alt = `Tap ${i + 1} of the ${cfg.nombre}: ${dir} pad`;
        if (i < pasosDados) img.className = 'hecha';
        else if (i === pasosDados) img.className = 'sigue';
        hint.appendChild(img);
    });
    hint.classList.add('visible');
}

function desarmarSecuenciaPose(motivo) {
    state.secuenciaPaso = 0;
    destelloBarra('paso-fallo');
    tocarEfecto('fallar.mp3', 0.25);
    anunciar(motivo, 1400);
    pintarHintSecuencia(0);
}

function completarSecuenciaPose() {
    const ejercicio = ejercicioActual();
    const cfg = ejercicio && EJERCICIOS_SECUENCIA[ejercicio.tipoMovimiento];
    destelloBarra('paso-listo');
    tocarEfecto('acertar.mp3', 0.5);
    anunciar(cfg ? cfg.avisoCompleto : "Ready!", 1000);
    state.secuenciaPaso = 0;
    pintarHintSecuencia(999);
    pintarBarra(100);
    confirmarRepeticion(true);
}

function medirSecuenciaPose(piernas) {
    const ejercicio = ejercicioActual();
    const cfg = ejercicio && EJERCICIOS_SECUENCIA[ejercicio.tipoMovimiento];
    if (!cfg) return;

    if (state.enCooldown) {
        pintarBarra(100);
        return;
    }

    const pasos = cfg.pose;
    const piso = 100 / pasos.length;
    const paso = state.secuenciaPaso;
    const actual = pasos[Math.min(paso, pasos.length - 1)];

    const score = scorePasoPose(piernas, actual.lado, actual.adelanta);

    // [NUEVO] En arriba→abajo manda la secuencia de botones; la rodilla solo
    // muestra el progreso en la barra, no completa el paso.
    if (cfg.soloBoton) {
        pintarBarra(paso * piso + (score * piso / 100));
        return;
    }

    if (score >= 100) {
        state.secuenciaPaso += 1;

        if (state.secuenciaPaso >= pasos.length) {
            completarSecuenciaPose();
            return;
        }

        anunciar(cfg.avisoSegunda, 1200);
        pintarHintSecuencia(state.secuenciaPaso);
        pintarBarra(state.secuenciaPaso * piso);
        return;
    }

    pintarBarra(paso * piso + (score * piso / 100));
}

function procesarPulsacionSecuencia(dir) {
    if (state.enCooldown) return;

    const ejercicio = ejercicioActual();
    const cfg = ejercicio && EJERCICIOS_SECUENCIA[ejercicio.tipoMovimiento];
    if (!cfg) return;

    if (dir !== cfg.placas[state.secuenciaPaso]) {
        desarmarSecuenciaPose(`Not that one · the ${cfg.nombre} goes ${cfg.placas.map(d => GLIFO_PLACA[d]).join(' ')}`);
        return;
    }

    state.secuenciaPaso += 1;

    if (state.secuenciaPaso >= cfg.placas.length) {
        completarSecuenciaPose();
        return;
    }

    anunciar(cfg.avisoSegunda, 1200);
    pintarBarra(state.secuenciaPaso * (100 / cfg.placas.length));
    pintarHintSecuencia(state.secuenciaPaso);
}

function textoCanonico() {
    if (state.pausaEntrePasos) {
        return "Press forward (↑) to continue";
    }
    const ejercicio = ejercicioActual();
    if (!ejercicio) return "";

    if (state.enCooldown) return "Good! Repeat the step";
    if (ejercicio.tipoMovimiento === 'vuelta') {
        if (state.vueltaPaso > 0) {
            const prox = secuenciaVueltaActual()[state.vueltaPaso];
            return prox ? `Good! Now ${NOMBRE_PLACA[prox]} ${GLIFO_PLACA[prox]}` : "Good!";
        }
        return `${ejercicio.nombre}!`;
    }
    if (esEjercicioSecuencia(ejercicio.tipoMovimiento)) {
        if (state.secuenciaPaso > 0) {
            return EJERCICIOS_SECUENCIA[ejercicio.tipoMovimiento].avisoSegunda;
        }
        return `${ejercicio.nombre}!`;
    }
    return `${ejercicio.nombre}!`;
}

let anuncioPendiente = null;

function anunciar(texto, volverMs) {
    const panel = document.getElementById("exercise-instruction-panel");
    if (!panel) return;

    if (anuncioPendiente) { clearTimeout(anuncioPendiente); anuncioPendiente = null; }
    panel.innerText = texto;

    if (volverMs) {
        anuncioPendiente = setTimeout(() => {
            anuncioPendiente = null;
            panel.innerText = textoCanonico();
        }, volverMs);
    }
}

function destelloBarra(clase) {
    const cont = document.querySelector('.progress-container');
    if (!cont) return;
    cont.classList.remove('paso-listo', 'paso-fallo');
    void cont.offsetWidth;
    cont.classList.add(clase);
    setTimeout(() => cont.classList.remove(clase), 700);
}

function pintarHintPlaca(direcciones, apretada) {
    const hint = document.getElementById('placa-hint');
    if (!hint) return;

    hint.replaceChildren();
    (direcciones || []).forEach(dir => {
        const img = document.createElement('img');
        img.src = SVG_PLACA[dir];
        img.alt = `Pad ${dir}`;
        hint.appendChild(img);
    });
    hint.classList.toggle('apretada', !!apretada);
    hint.classList.toggle('visible', !!(direcciones && direcciones.length));
}

function pintarHintVuelta(pasosDados) {
    const hint = document.getElementById('placa-hint');
    if (!hint) return;

    hint.replaceChildren();
    hint.classList.remove('apretada');
    secuenciaVueltaActual().forEach((dir, i) => {
        const img = document.createElement('img');
        img.src = SVG_PLACA[dir];
        img.alt = `Turn tap ${i + 1}: ${dir} pad`;
        if (i < pasosDados) img.className = 'hecha';
        else if (i === pasosDados) img.className = 'sigue';
        hint.appendChild(img);
    });
    hint.classList.add('visible');
}

function dibujarPiernas(piernas) {
    const puntos = ['left_hip', 'right_hip', 'left_knee', 'right_knee', 'left_ankle', 'right_ankle'];
    const conexiones = [
        ['left_hip', 'right_hip'],
        ['left_hip', 'left_knee'], ['left_knee', 'left_ankle'],
        ['right_hip', 'right_knee'], ['right_knee', 'right_ankle']
    ];

    state.ctx.strokeStyle = '#00FF7F';
    state.ctx.lineWidth = 3;
    for (const [a, b] of conexiones) {
        const p1 = piernas[a], p2 = piernas[b];
        if (!p1 || !p2) continue;
        state.ctx.beginPath();
        state.ctx.moveTo(p1.x, p1.y);
        state.ctx.lineTo(p2.x, p2.y);
        state.ctx.stroke();
    }

    state.ctx.fillStyle = '#FF3B30';
    for (const nombre of puntos) {
        const p = piernas[nombre];
        if (!p) continue;
        state.ctx.beginPath();
        state.ctx.arc(p.x, p.y, 5, 0, 2 * Math.PI);
        state.ctx.fill();
    }
}

window.debugDetector = () => ({
    motorListo: state.detectionEngineReady,
    framesCalibrados: `${state.framesCalibrados}/${FRAMES_PARA_CALIBRAR}`,
    baseGuardada: !!state.baseKeypoints,
    baseScale: state.baseScale,
    basePie2D: state.basePie2D,
    persona: state.ultimoResultadoMovenet && {
        valido: state.ultimoResultadoMovenet.valido,
        motivo: state.ultimoResultadoMovenet.motivo,
        centro: state.ultimoResultadoMovenet.centro,
        escala: state.ultimoResultadoMovenet.escala,
        descartes: state.ultimoResultadoMovenet.descartes
    },
    ultimaLecturaPie: state.ultimaLecturaPie,
    ultimoRecorteLado: state.ultimoRecorteLado,
    profundidadObjetivo: PROFUNDIDAD_OBJETIVO,
    profundidadObjetivoAtras: PROFUNDIDAD_OBJETIVO_ATRAS,
    baile: danceOptionsDetector[state.selectedDanceIdx]?.name,
    ejercicio: ejercicioActual()?.nombre,
    modoPlaca: state.placaSolo,
    poseArmada: state.positionHeld,
    vueltaPaso: state.vueltaPaso,
    secuenciaPaso: state.secuenciaPaso,
    enCooldown: state.enCooldown,
    barra: document.getElementById('progress-bar').style.width,
    porcentaje: document.getElementById('perc-text').textContent
});

function cargarEjercicio() {
    if (!state.placaSolo && state.framesCalibrados < FRAMES_PARA_CALIBRAR) return;

    const videoEl = document.getElementById("ejercicio-video");
    videoEl.src = "";
    if (anuncioPendiente) { clearTimeout(anuncioPendiente); anuncioPendiente = null; }

    const lista = listaEjerciciosEnCurso();
    if (state.ejercicioActualIdx >= lista.length) {
        if (state.audioUnificadoGlobal) state.audioUnificadoGlobal.pause();
        apagarDetector();
        irAPantalla('screen-game');
        return;
    }

    const ejercicio = lista[state.ejercicioActualIdx];

    const baile = danceOptionsDetector[state.selectedDanceIdx];
    const nivel = baile && baile.niveles && baile.niveles[nivelEnCurso()];
    const ejemplos = (nivel && nivel.ejemplos) || SECUENCIA_POR_DEFECTO;
    const demo = ejercicio.imagen || ejemplos[state.ejercicioActualIdx % ejemplos.length];

    document.getElementById("exercise-instruction-panel").innerText = `${ejercicio.nombre}!`;

    const esSecuencia = ejercicio.tipoMovimiento === 'vuelta'
                     || esEjercicioSecuencia(ejercicio.tipoMovimiento);
    if (SOLO_POSE && !state.placaSolo && !esSecuencia) {
        const hint = document.getElementById('placa-hint');
        if (hint) hint.classList.remove('visible');
    } else if (ejercicio.tipoMovimiento === 'vuelta') pintarHintVuelta(0);
    else if (esEjercicioSecuencia(ejercicio.tipoMovimiento)) pintarHintSecuencia(0);
    else pintarHintPlaca([placaDelEjercicio(ejercicio)]);

    videoEl.onloadedmetadata = () => {
        if (videoEl.videoWidth && videoEl.videoHeight) {
            videoEl.style.aspectRatio = `${videoEl.videoWidth} / ${videoEl.videoHeight}`;
        }
    };
    videoEl.src = demo;
    videoEl.play();
    pintarContadorReps();
    pintarBarra(0);
    state.positionHeld = false;
}

async function registrarRepeticionValida() {
    state.repeticionesRealizadas++;
    pintarContadorReps();
    pintarBarra(0);

    const ejercicio = ejercicioActual();
    if (state.repeticionesRealizadas >= ejercicio.repsObjetivo) {
        setTimeout(mostrarParadaPaso, 1200);
    } else {
        setTimeout(() => { state.positionHeld = false; }, 500);
    }
}

function mostrarParadaPaso() {
    if (state.pausaEntrePasos) return;
    state.pausaEntrePasos = true;
    const caja = document.getElementById('parada-paso');
    if (caja) caja.classList.add('visible');

    const hint = document.getElementById('placa-hint');
    if (hint) pintarHintPlaca(['UP'], true);
    document.getElementById('exercise-instruction-panel').innerText
        = "Exercise complete!";
}

function ocultarParadaPaso() {
    state.pausaEntrePasos = false;
    const caja = document.getElementById('parada-paso');
    if (caja) caja.classList.remove('visible');
}

function avanzarParadaPaso() {
    ocultarParadaPaso();
    state.ejercicioActualIdx++;
    state.repeticionesRealizadas = 0;
    cargarEjercicio();
}

function pintarContadorReps() {
    const ejercicio = ejercicioActual();
    if (ejercicio) {
        document.getElementById("reps-count-panel").innerText =
            `Reps: ${state.repeticionesRealizadas} / ${ejercicio.repsObjetivo}`;
    }
}

function pintarBarra(porcentaje) {
    document.getElementById("progress-bar").style.width = `${porcentaje}%`;
    document.getElementById("perc-text").innerText = `${Math.round(porcentaje)}%`;
}
