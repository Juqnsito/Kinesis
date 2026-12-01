const danceOptionsAprender = [
    { name: "Salsa", continent: "America", continentImg: "../img/continent/america-blanco.webp", history: "Salsa emerged between the 1960s and 1970s in New York’s Latino neighborhoods (especially Spanish Harlem), born from the encounter of Cuban, Puerto Rican, and Dominican musicians. Built on the rhythmic foundation of Cuban son and the Afro-Caribbean clave, it integrated jazz brass alongside bomba, plena, and guaguancó, establishing itself as the quintessential dance language of the urban Caribbean.", song: "../music/dances/salsa.mp3", menuSongStartSeconds: 29.0 },
    { name: "Merengue", continent: "America", continentImg: "../img/continent/america-blanco.webp", history: "Originating in the mid-19th century in the northern region (Cibao) of the Dominican Republic, merengue synthesizes the island's three cultural roots: the European accordion, the African-heritage tambora drum, and the Taíno güira. It began as a festive rural dance (perico ripiao) and evolved into a symbol of Dominican national identity.", song: "../music/dances/merengue.mp3", menuSongStartSeconds: 29.0 },
    { name: "Samba", continent: "America", continentImg: "../img/continent/america-blanco.webp", history: "Samba originated in the 17th century in the Recôncavo region of Bahia, Brazil, emerging from the rituals, drumming, and circle dances (samba de roda) of enslaved Africans—featuring signature movements like the umbigada—blended with Portuguese poetry and string instruments. In the late 19th century, it migrated to Rio de Janeiro, where it evolved into the urban rhythm that became a symbol of Brazil.", song: "../music/dances/samba.mp3", menuSongStartSeconds: 29.0 },
    { name: "Flamenco", oculto: true, continent: "Europe", continentImg: "../img/continent/europa-blanco.webp", history: "It was born in Andalusia from Gypsy-Andalusian song and took shape in the taverns of the 19th century. It is danced with the feet marking the beat on a wooden board: footwork, arm work, and clapping. Since 2010 it has been Intangible Cultural Heritage of Humanity.", song: "../music/dances/flamenco.mp3", menuSongStartSeconds: 0.0 },
    { name: "Areíto", continent: "America", continentImg: "../img/continent/america-blanco.webp", history: "Born in the pre-Columbian Antilles (Hispaniola and Borikén), the areíto was the central ceremonial expression of the Taíno people. More than just a dance, it functioned as a living archive: through call-and-response chants, mayohuacán percussion, maracas, and collective steps in lines or circles, the community passed down its myths, victories, and genealogies.", song: "../music/dances/areito.mp3", menuSongStartSeconds: 5.0 }
];

function montarAprender() {
    const dance = danceOptionsAprender[state.selectedDanceIdx] || danceOptionsAprender[0];
    if (!dance) return;

    pintarNombreAprender(dance.name);
    pintarContinenteAprender(dance);
    pintarHistoriaAprender(dance.history);
    reanudarMusicaAprender(dance);
}

function construirLetrasAprender(el, name) {
    el.classList.remove('nombre-sale', 'nombre-entra');
    el.replaceChildren();
    [...name].forEach((ch, i) => {
        const span = document.createElement('span');
        span.className = 'letra';
        span.style.setProperty('--i', i);
        span.textContent = ch === ' ' ? '\u00A0' : ch;
        el.appendChild(span);
    });
}

function pintarNombreAprender(name) {
    const el = document.getElementById('aprender-nombre');
    if (!el) return;

    construirLetrasAprender(el, name);
    void el.offsetWidth;
    el.classList.add('nombre-entra');
}

function pintarContinenteAprender(dance) {
    const img = document.getElementById('aprender-continente-img');
    const txt = document.getElementById('aprender-continente-nombre');

    if (img) {
        img.src = dance.continentImg;
        img.classList.remove('cont-entra-img');
        void img.offsetWidth;
        img.classList.add('cont-entra-img');
    }

    if (txt) {
        txt.textContent = dance.continent;
        txt.classList.remove('cont-entra-txt');
        void txt.offsetWidth;
        txt.classList.add('cont-entra-txt');
    }
}

function pintarHistoriaAprender(text) {
    const el = document.getElementById('aprender-historia');
    if (!el) return;

    el.classList.toggle('es-larga', text.length > 500);
    el.replaceChildren();
    text.split(' ').forEach((word, i) => {
        const span = document.createElement('span');
        span.className = 'word';
        span.textContent = word;
        span.style.animationDelay = `${Math.min(i * 0.018, 1.1)}s`;
        el.append(span, ' ');
    });
    el.scrollTop = 0;
}

function reanudarMusicaAprender(dance) {
    if (!dance.song) return;

    const actual = state.audioUnificadoGlobal;
    if (actual && actual.dataset.song === dance.song) {
        actual.play().catch(() => {});
        return;
    }

    if (typeof cambiarMusica === 'function') {
        cambiarMusica(dance);
        return;
    }

    const audio = new Audio(dance.song);
    audio.dataset.song = dance.song;
    audio.volume = typeof volumenBase === 'function' ? volumenBase(audio, 0.4) : 0.4;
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

function confirmarAprender() {
    tocarEfecto('seleccionar.mp3', 0.2);
    irAPantalla('screen-detector');
}

function entradaAprender(dir) {
    if (dir === 'UP') confirmarAprender();
}
