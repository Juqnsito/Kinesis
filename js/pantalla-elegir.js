const danceOptionsElegir = [
    { name: "Salsa", flag: "../img/flags/salsa.webp", img: "../img/dances/salsa.webp", continent: "America", continentImg: "../img/continent/america-blanco.webp", song: "../music/dances/salsa.mp3", menuSongStartSeconds: 29.0 },
    { name: "Merengue", flag: "../img/flags/merengue.webp", img: "../img/dances/merengue.webp", continent: "America", continentImg: "../img/continent/america-blanco.webp", song: "../music/dances/merengue.mp3", menuSongStartSeconds: 29.0 },
    { name: "Samba", flag: "../img/flags/samba.webp", img: "../img/dances/samba.webp", continent: "America", continentImg: "../img/continent/america-blanco.webp", song: "../music/dances/samba.mp3", menuSongStartSeconds: 29.0 },
    { name: "Flamenco", oculto: true, flag: "../img/flags/flamenco.webp", img: "../img/dances/flamenco.webp", continent: "Europe", continentImg: "../img/continent/europa-blanco.webp", song: "../music/dances/flamenco.mp3", menuSongStartSeconds: 0.0 },
    { name: "Areíto", flag: "../img/flags/areito.webp", img: "../img/dances/areito.webp", continent: "America", continentImg: "../img/continent/america-blanco.webp", song: "../music/dances/areito.mp3", menuSongStartSeconds: 5.0 }
];

const LATERALES = 1;
const CENTRO = LATERALES;

let container, fila, boxes = [];
let resizeElegirListo = false;

function crearSelectorBaile() {
    container = document.getElementById('cuadros');
    fila = document.getElementById('cuadros-fila');
    fila.replaceChildren();
    fila.style.transform = 'translateX(0px)';

    danceOptionsElegir.forEach(dance => {
        if (dance.oculto) return;
        const previa = new Image();
        previa.src = dance.img;
    });


    const visibles = danceOptionsElegir.filter(d => !d.oculto);
    let elegido = visibles.indexOf(danceOptionsElegir[state.selectedDanceIdx]);
    if (elegido < 0) elegido = 0;
    const orden = visibles.slice();
    const primero = orden.splice(elegido, 1)[0];
    orden.splice(CENTRO, 0, primero);

    orden.forEach(dance => {
        fila.appendChild(crearTarjetaBaile(dance));
    });

    boxes = fila.querySelectorAll('.dance-card');
    pintarBaileElegido();
    requestAnimationFrame(() => centrarBaileEnMedio());

    if (!resizeElegirListo) {
        resizeElegirListo = true;
        window.addEventListener('resize', () => {
            if (boxes.length) centrarBaileEnMedio();
        });
    }


    document.querySelector('.flecha-izq').onclick = () => moverBaile('LEFT');
    document.querySelector('.flecha-der').onclick = () => moverBaile('RIGHT');

    document.querySelectorAll('.flecha').forEach(f => f.classList.add('flecha-entra'));


    container.onclick = (e) => {
        const card = e.target.closest('.dance-card');
        if (!card) return;
        if (card.classList.contains('centre')) {
            confirmarBaile();
            return;
        }
        if (card.classList.contains('vecino')) {
            const i = [...boxes].indexOf(card);
            moverBaile(i < CENTRO ? 'LEFT' : 'RIGHT');
        }
    };
}

function crearTarjetaBaile(dance) {
    const card = document.createElement('article');
    card.className = 'dance-card';
    card.dataset.name = dance.name;

    const foto = document.createElement('img');
    foto.className = 'dance-card-foto';
    foto.src = dance.img;
    foto.alt = dance.name;
    foto.draggable = false;

    const velo = document.createElement('div');
    velo.className = 'dance-card-velo';

    const chip = document.createElement('span');
    chip.className = 'dance-card-bandera';
    const bandera = document.createElement('img');
    bandera.src = dance.flag;
    bandera.alt = '';
    chip.appendChild(bandera);

    card.append(foto, velo, chip);
    return card;
}

function baileEnCentro() {
    const centro = boxes[CENTRO];
    return centro ? centro.dataset.name : null;
}

function buscar(nombre) {
    return danceOptionsElegir.find(d => d.name === nombre);
}

function centrarBaileEnMedio() {
    const elegida = boxes[CENTRO];
    if (!elegida) return;

    fila.classList.add('sin-transicion');
    fila.style.transform = 'translateX(0px)';

    const ventana = container.getBoundingClientRect();
    const caja = elegida.getBoundingClientRect();
    const diferencia = (caja.left + caja.width / 2) - (ventana.left + ventana.width / 2);

    fila.style.transform = `translateX(${-diferencia}px)`;
    void fila.offsetWidth;
    fila.classList.remove('sin-transicion');
}

function moverBaile(dir) {
    const rolesAnteriores = {};
    boxes.forEach((b, i) => {
        rolesAnteriores[b.dataset.name] = i === CENTRO ? 'centro'
            : (Math.abs(i - CENTRO) === 1 ? 'vecino' : 'fuera');
    });
    state.rolesAnteriores = rolesAnteriores;

    const primera = boxes[0];
    const ultima = boxes[boxes.length - 1];
    if (dir === 'LEFT')  fila.insertBefore(ultima, primera);
    if (dir === 'RIGHT') fila.appendChild(primera);
    boxes = fila.querySelectorAll('.dance-card');
    state.ultimaDireccionFoto = dir;
    const flecha = document.querySelector(dir === 'LEFT' ? '.flecha-izq' : '.flecha-der');
    if (flecha) {
        flecha.classList.remove('flecha-nudge-izq', 'flecha-nudge-der');
        void flecha.offsetWidth;
        flecha.classList.add(dir === 'LEFT' ? 'flecha-nudge-izq' : 'flecha-nudge-der');
    }
    pintarBaileElegido();
}

function confirmarBaile() {
    tocarEfecto('seleccionar.mp3', 0.2);
    state.dificultad = 'hard';
    guardarSesion();
    irAPantalla('screen-aprender');
}

function entradaElegir(dir) {
    if (dir === 'LEFT')  moverBaile('LEFT');
    if (dir === 'RIGHT') moverBaile('RIGHT');
    if (dir === 'UP')    confirmarBaile();
}

function pintarBaileElegido() {
    const dance = buscar(baileEnCentro());
    if (!dance) return;

    state.selectedDanceIdx = danceOptionsElegir.indexOf(dance);

    [...boxes].forEach((b, i) => {
        const esCentro = i === CENTRO;
        const esVecino = Math.abs(i - CENTRO) === 1;
        const esFuera = !esCentro && !esVecino;
        b.classList.toggle('centre', esCentro);
        b.classList.toggle('vecino', esVecino);
        b.classList.toggle('box-fuera', esFuera);

        b.classList.remove('card-entra', 'card-sale', 'card-centro');
        void b.offsetWidth;
        if (state.rolesAnteriores) {
            const antes = state.rolesAnteriores[b.dataset.name];
            const rolAhora = esCentro ? 'centro' : (esFuera ? 'fuera' : 'vecino');
            if (antes && antes !== rolAhora) {
                if (antes === 'fuera')         b.classList.add('card-entra');
                else if (rolAhora === 'fuera') b.classList.add('card-sale');
                else if (rolAhora === 'centro') b.classList.add('card-centro');
            }
        }
    });
    state.rolesAnteriores = null;

    centrarBaileEnMedio();

    pintarNombreBaile(dance.name, !!state.ultimaDireccionFoto);
    pintarContinente(dance, !!state.ultimaDireccionFoto);
    state.ultimaDireccionFoto = null;

    cambiarMusica(dance);
}

let nombreCambioId = 0;

function construirLetras(el, name) {
    el.classList.remove('nombre-sale', 'nombre-entra');
    el.replaceChildren();
    [...name].forEach((ch, i) => {
        const s = document.createElement('span');
        s.className = 'letra';
        s.style.setProperty('--i', i);
        s.textContent = ch === ' ' ? '\u00A0' : ch;
        el.appendChild(s);
    });
}

function pintarNombreBaile(name, animar) {
    const el = document.getElementById('dance-name');
    if (!el) return;

    if (!animar) {
        construirLetras(el, name);
        return;
    }

    const id = ++nombreCambioId;
    const letras = el.querySelectorAll('.letra');
    const espera = letras.length * 12 + 170;
    el.classList.remove('nombre-entra');
    el.classList.add('nombre-sale');
    setTimeout(() => {
        if (id !== nombreCambioId) return;
        construirLetras(el, name);
        void el.offsetWidth;
        el.classList.add('nombre-entra');
    }, espera);
}

let contCambioId = 0;

function pintarContinente(dance, animar) {
    const img = document.getElementById('continente-img');
    const txt = document.getElementById('continente-nombre');
    if (!img || !txt) return;

    const aplicar = () => {
        img.src = dance.continentImg;
        txt.textContent = dance.continent;
    };

    if (!animar) {
        aplicar();
        return;
    }

    const id = ++contCambioId;
    img.classList.remove('cont-entra-img');
    txt.classList.remove('cont-entra-txt');
    img.classList.add('cont-sale-img');
    txt.classList.add('cont-sale-txt');
    setTimeout(() => {
        if (id !== contCambioId) return;
        aplicar();
        img.classList.remove('cont-sale-img');
        txt.classList.remove('cont-sale-txt');
        void img.offsetWidth;
        void txt.offsetWidth;
        img.classList.add('cont-entra-img');
        txt.classList.add('cont-entra-txt');
    }, 170);
}

function cambiarMusica(dance) {
    const actual = state.audioUnificadoGlobal;
    if (actual && actual.dataset.song === dance.song) return;

    if (actual) {
        actual.pause();
        state.audioUnificadoGlobal = null;
    }

    const audio = new Audio(dance.song);
    audio.dataset.song = dance.song;
    audio.volume = volumenBase(audio, 0.4);
    const inicioMenu = dance.menuSongStartSeconds ?? 0;
    audio.oncanplaythrough = () => {
        audio.oncanplaythrough = null;
        if (state.audioUnificadoGlobal !== audio) return;
        if (inicioMenu > 0) {
            try { audio.currentTime = inicioMenu; } catch (e) {}
        }
        audio.play().catch(() => {});
    };
    state.audioUnificadoGlobal = audio;
}
