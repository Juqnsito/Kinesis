const danceOptionsRegistro = [
    { slug: "salsa", name: "Salsa", funfact: "The track is 'La Cuenta,' a tamborito by Prince Barreto, the king of Panamanian tamborito. The excerpt heard here pulses at 112 BPM and is used under a CC BY-SA 4.0 license.", pais: "cu", continent: "America" },
    { slug: "merengue", name: "Merengue", funfact: "This is a merengue by Notanico, the most-recorded Dominican group in history. The track runs at 120 BPM, the roundest tempo in the set, and the original is the only track with an ISRC in its title (USUAN1100130).", pais: "do", continent: "America" },
    { slug: "samba", name: "Samba", funfact: "This track is a live-recorded reinsamba (samba-batucada): live percussion with no rehearsals. It runs at 136 BPM and is one of the pieces under a CC BY 4.0 license.", pais: "br", continent: "America" },
    { slug: "flamenco", name: "Flamenco", funfact: "Flamenco is song, guitar, and dance in the same breath, and since 2010 it has been Intangible Cultural Heritage of Humanity. Here the beat isn't carried by a drum: it's marked by heels against the board, which is exactly what it's for.", pais: "es", continent: "Europe" },
    { slug: "areito", name: "Areíto", funfact: "The areíto is the Taíno ceremony of the Caribbean: collective song and dance that recounted the genealogies and myths of the caciques. The game track pulses at 103 BPM, with the cadence of wooden drums and maracas described by 16th-century chroniclers.", pais: "do", continent: "America" }
];


const MAX = 5;
const clave = (slug) => `leaderboard_${slug}`;

function baileJugado() {
    const d = danceOptionsRegistro[state.selectedDanceIdx] || {};
    return { slug: d.slug || 'salsa', nombre: d.name || 'Dance' };
}

function normalizarIniciales(texto) {
    const limpio = String(texto || '').trim().replace(/\s+/g, ' ').slice(0, 12);
    return limpio || 'AAA';
}

function top5(slug) {
    try {
        const raw = localStorage.getItem(clave(slug));
        const lista = raw ? JSON.parse(raw) : [];
        if (!Array.isArray(lista)) return [];
        return lista
            .map((e) => (typeof e === 'number'
                ? { iniciales: 'AAA', puntos: e }        
                : { iniciales: normalizarIniciales(e.iniciales), puntos: Number(e.puntos) || 0 }))
            .sort((a, b) => b.puntos - a.puntos)
            .slice(0, MAX);
    } catch (e) {
        return [];
    }
}

function guardarPuntaje(slug, puntos, iniciales) {
    const lista = [
        ...top5(slug),
        { iniciales: normalizarIniciales(iniciales), puntos: Number(puntos) || 0 }
    ].sort((a, b) => b.puntos - a.puntos).slice(0, MAX);
    localStorage.setItem(clave(slug), JSON.stringify(lista));
    return lista;
}

function cambiarInicialesGuardadas(slug, puntos, iniciales) {
    const lista = top5(slug);
    const p = Number(puntos) || 0;
    let cambia = false;
    for (const fila of lista) {
        if (fila.puntos === p) {
            fila.iniciales = normalizarIniciales(iniciales);
            cambia = true;
            break;                       
        }
    }
    if (!cambia) return guardarPuntaje(slug, p, iniciales);
    lista.sort((a, b) => b.puntos - a.puntos);
    localStorage.setItem(clave(slug), JSON.stringify(lista));
    return lista;
}

function ordenarPuntosEnPantalla() {
    const h = document.querySelectorAll(".lb-score");
    let a = [];

    for (let i = 0; i < h.length; i++) {
        a.push(h[i].innerText)
    }

    a.sort((a, b) => b - a)

    for (let i = 0; i < h.length; i++) {
        h[i].innerText = a[i]
    }

    local(a)

    function local(points) {
        localStorage.setItem("hola", points)
        localStorage.getItem("hola")
    }
}

const puestos = ['🥇', '🥈', '🥉', '4th', '5th'];

function calcularPuesto(slug, nombre, puntos, iniciales, yaGuardado = false) {
    const lista = yaGuardado ? top5(slug) : guardarPuntaje(slug, puntos, iniciales);

    const ul = document.getElementById('lb-list');
    const titulo = document.getElementById('lb-title');
    const p = Number(puntos) || 0;
    const mias = normalizarIniciales(iniciales);

    if (titulo) titulo.textContent = 'Top 5 · ' + nombre;

    const puesto = lista.findIndex(f => f.iniciales === mias && f.puntos === p) + 1;

    if (ul) {
        ul.innerHTML = '';

        lista.forEach((fila, i) => {
            const li = document.createElement('li');
            li.className = 'lb-row' + (fila.iniciales === mias && fila.puntos === p ? ' lb-row-hoy' : '');
            li.innerHTML =
                '<span class="lb-nombre">' +
                    '<span class="lb-pos">' + puestos[i] + '</span>' +
                    '<span class="lb-iniciales">' + fila.iniciales + '</span>' +
                '</span>' +
                '<span class="lb-score">' + fila.puntos + '</span>';
            ul.appendChild(li);
        });

        ordenarPuntosEnPantalla();

        for (let i = lista.length; i < MAX; i++) {
            const li = document.createElement('li');
            li.className = 'lb-row';
            li.style.opacity = '0.35';
            li.innerHTML =
                '<span class="lb-nombre">' +
                    '<span class="lb-pos">' + puestos[i] + '</span>' +
                    '<span class="lb-iniciales">---</span>' +
                '</span>' +
                '<span class="lb-score">-</span>';
            ul.appendChild(li);
        }
    }

    return { puesto, total: lista.length };
}

// Limpieza para la presentación: se ejecuta una sola vez al cargar la página.
// Los nombres que se agreguen después NO se borran en recargas posteriores.
function limpiarLeaderboard() {
    try {
        Object.keys(localStorage)
            .filter(k => k.startsWith('leaderboard_') || k === 'hola')
            .forEach(k => localStorage.removeItem(k));
    } catch (e) { /* localStorage no disponible */ }
}

function limpiarLeaderboardUnaVez() {
    try {
        if (localStorage.getItem('lb_limpio_v1')) return;
        limpiarLeaderboard();
        localStorage.setItem('lb_limpio_v1', '1');
    } catch (e) { /* localStorage no disponible */ }
}

window.limpiarLeaderboard = limpiarLeaderboard;
limpiarLeaderboardUnaVez();
