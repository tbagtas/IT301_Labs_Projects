const firebaseConfig = {
    apiKey: "AIzaSyCx3tWQtVc2sLpBkUjzMignbDyimJjbIoE",
    authDomain: "notspotify-49f19.firebaseapp.com",
    projectId: "notspotify-49f19",
    storageBucket: "notspotify-49f19.firebasestorage.app",
    messagingSenderId: "288181279455",
    appId: "1:288181279455:web:60161b65fbeeb10603676a"
};

if (!firebase.apps.length) {
    firebase.initializeApp(firebaseConfig);
}

const auth = firebase.auth();

// Login only lasts for the current tab/window.
auth.setPersistence(firebase.auth.Auth.Persistence.SESSION)
    .catch((error) => console.error("Could not set login persistence:", error));

const db = firebase.firestore();
const usernameDisplay = document.getElementById('username-display');

auth.onAuthStateChanged(async (user) => {
    if (!usernameDisplay) return;

    if (!user) {
        usernameDisplay.textContent = "";
        return;
    }

    let name = user.displayName || user.email.split("@")[0];

    try {
        const userDoc = await db.collection("users").doc(user.uid).get();
        if (userDoc.exists && userDoc.data().name) {
            name = userDoc.data().name;
        }
    } catch (error) {
        console.error("Could not load user name:", error);
    }

    usernameDisplay.textContent = "Hello, " + name;
});


// ---------- Popup boxes ----------
function setupPopup(dialogId) {
    const dialog = document.getElementById(dialogId);
    if (!dialog) return null;

    const form = dialog.querySelector('form');
    const heading = dialog.querySelector('h2');
    const cancelButton = dialog.querySelector('.popup-cancel');
    const popupMessage = dialog.querySelector('.popup-message');
    let currentSave = null;

    cancelButton.addEventListener('click', () => dialog.close());

    dialog.addEventListener('click', (e) => {
        if (e.target === dialog) dialog.close();
    });

    form.addEventListener('submit', async (e) => {
        e.preventDefault();

        const user = auth.currentUser;
        if (!user) {
            popupMessage.textContent = "Please log in first.";
            return;
        }

        const data = Object.fromEntries(new FormData(form));

        try {
            await currentSave(user.uid, data);
            dialog.close();
        } catch (error) {
            popupMessage.textContent = error.message;
        }
    });

    return function open(title, values, save) {
        form.reset();
        heading.textContent = title;

        Object.keys(values).forEach((field) => {
            if (form.elements[field]) {
                form.elements[field].value = values[field] || "";
            }
        });

        popupMessage.textContent = "";
        currentSave = save;
        dialog.showModal();
    };
}

function onClick(buttonId, handler) {
    const button = document.getElementById(buttonId);
    if (button) button.addEventListener('click', handler);
}

function userRef(uid) {
    return db.collection("users").doc(uid);
}

function songsRef(uid, playlistId) {
    return userRef(uid).collection("playlists")
        .doc(playlistId).collection("songs");
}

function timestamp() {
    return firebase.firestore.FieldValue.serverTimestamp();
}

function cleanSong(data) {
    const song = {
        title: data.title.trim(),
        artist: data.artist.trim(),
        album: (data.album || "").trim(),
        link: (data.link || "").trim()
    };

    if (song.link && !isWebLink(song.link)) {
        throw new Error("The link must start with http:// or https://");
    }

    return song;
}

async function deletePlaylist(uid, playlistId) {
    const playlistRef = userRef(uid).collection("playlists").doc(playlistId);
    const songs = await playlistRef.collection("songs").get();

    const batch = db.batch();
    songs.forEach((doc) => batch.delete(doc.ref));
    batch.delete(playlistRef);
    await batch.commit();
}


// ----- Playlists -----
const playlistPopup = setupPopup('playlist-popup');

onClick('new-playlist', () => {
    playlistPopup("New Playlist", {}, (uid, data) => {
        return userRef(uid).collection("playlists")
            .add({ ...data, createdAt: timestamp() });
    });
});

onClick('edit-playlist', () => {
    const playlist = currentPlaylists.find((p) => p.id === selectedPlaylistId);

    if (!playlist) {
        alert("Click a playlist first, then press Edit Playlist.");
        return;
    }

    playlistPopup("Edit Playlist", playlist, (uid, data) => {
        return userRef(uid).collection("playlists").doc(playlist.id)
            .update({ name: data.name, coverUrl: data.coverUrl });
    });
});

onClick('remove-playlist', async () => {
    const playlist = currentPlaylists.find((p) => p.id === selectedPlaylistId);

    if (!playlist) {
        alert("Click a playlist first, then press Remove Playlist.");
        return;
    }

    if (!confirm('Remove "' + playlist.name + '" and all of its songs?')) return;

    try {
        await deletePlaylist(auth.currentUser.uid, playlist.id);
    } catch (error) {
        alert("Could not remove the playlist: " + error.message);
    }
});


// ----- Artists -----
const artistPopup = setupPopup('artist-popup');

onClick('add-artist', () => {
    artistPopup("Add Artist", {}, (uid, data) => {
        return userRef(uid).collection("artists")
            .add({ ...data, createdAt: timestamp() });
    });
});

onClick('edit-artist', () => {
    const artist = currentArtists.find((a) => a.id === selectedArtistId);

    if (!artist) {
        alert("Click an artist first, then press Edit Artist.");
        return;
    }

    artistPopup("Edit Artist", artist, (uid, data) => {
        return userRef(uid).collection("artists").doc(artist.id)
            .update({ name: data.name, photoUrl: data.photoUrl });
    });
});

onClick('remove-artist', async () => {
    const artist = currentArtists.find((a) => a.id === selectedArtistId);

    if (!artist) {
        alert("Click an artist first, then press Remove Artist.");
        return;
    }

    if (!confirm('Remove "' + artist.name + '"?')) return;

    try {
        await userRef(auth.currentUser.uid)
            .collection("artists").doc(artist.id).delete();
    } catch (error) {
        alert("Could not remove the artist: " + error.message);
    }
});


// ----- Songs -----
const songPopup = setupPopup('song-popup');

onClick('add-song', () => {
    songPopup("Add Song", {}, (uid, data) => {
        if (!selectedPlaylistId) {
            throw new Error("Select a playlist first.");
        }

        return songsRef(uid, selectedPlaylistId)
            .add({ ...cleanSong(data), createdAt: timestamp() });
    });
});

onClick('edit-song', () => {
    const song = currentSongs.find((s) => s.id === selectedSongId);

    if (!song) {
        alert("Click a song first, then press Edit Song.");
        return;
    }

    const playlistId = selectedPlaylistId;

    songPopup("Edit Song", song, (uid, data) => {
        return songsRef(uid, playlistId).doc(song.id).update(cleanSong(data));
    });
});

onClick('remove-song', async () => {
    const song = currentSongs.find((s) => s.id === selectedSongId);

    if (!song) {
        alert("Click a song first, then press Remove Song.");
        return;
    }

    if (!confirm('Remove "' + song.title + '" from this playlist?')) return;

    try {
        await songsRef(auth.currentUser.uid, selectedPlaylistId)
            .doc(song.id).delete();
    } catch (error) {
        alert("Could not remove the song: " + error.message);
    }
});

// ---------- Show playlists and artists ----------
let selectedPlaylistId = null;
let stopPlaylists = null;
let stopArtists = null;
let stopSongs = null;
let selectedArtistId = null;
let selectedSongId = null;

let currentPlaylists = [];
let currentArtists = [];
let currentSongs = [];

function fillCover(box, url, iconClass) {
    box.textContent = "";

    const icon = document.createElement('i');
    icon.className = iconClass;

    if (!url) {
        box.appendChild(icon);
        return;
    }

    const img = document.createElement('img');
    img.alt = "";

    img.onerror = () => {
        box.textContent = "";
        box.appendChild(icon);
    };

    img.src = url;
    box.appendChild(img);
}

function makeCard(cardClass, coverClass, iconClass, id, name, url) {
    const li = document.createElement('li');
    li.className = cardClass;
    li.dataset.id = id;

    const cover = document.createElement('div');
    cover.className = coverClass;
    fillCover(cover, url, iconClass);

    const title = document.createElement('h3');
    title.textContent = name;

    li.append(cover, title);
    return li;
}

function showItems(listId, cardClass, coverClass, iconClass, urlField, items, limit) {
    const list = document.getElementById(listId);
    if (!list) return;

    list.textContent = "";

    items.slice(0, limit).forEach((item) => {
        list.appendChild(makeCard(
            cardClass,
            coverClass,
            iconClass,
            item.id,
            item.name,
            item[urlField]
        ));
    });
}

function highlightSelected(selector, selectedId) {
    document.querySelectorAll(selector).forEach((item) => {
        item.classList.toggle('selected', item.dataset.id === selectedId);
    });
}

function highlightSelectedPlaylist() {
    highlightSelected('#playlist-grid .playlist-card', selectedPlaylistId);
}


// ---------- Tracklist ----------
function isWebLink(text) {
    try {
        const url = new URL(text);
        return url.protocol === 'http:' || url.protocol === 'https:';
    } catch (error) {
        return false;
    }
}

function makeSongRow(song, number) {
    const li = document.createElement('li');
    li.className = 'track';
    li.dataset.id = song.id;

    const num = document.createElement('span');
    num.className = 'track-number';
    num.textContent = number;

    const info = document.createElement('div');
    info.className = 'track-info';

    const name = document.createElement('span');
    name.className = 'track-name';
    name.textContent = song.title;

    const artist = document.createElement('span');
    artist.className = 'track-artist';
    artist.textContent = song.artist;

    info.append(name, artist);

    const album = document.createElement('span');
    album.className = 'track-album';
    album.textContent = song.album || "";

    let linkCell;

    if (isWebLink(song.link)) {
        linkCell = document.createElement('a');
        linkCell.className = 'track-link';
        linkCell.href = song.link;
        linkCell.target = '_blank';
        linkCell.rel = 'noopener noreferrer';
        linkCell.title = 'Open song link';

        const icon = document.createElement('i');
        icon.className = 'fa-solid fa-arrow-up-right-from-square';
        linkCell.appendChild(icon);
    } else {
        linkCell = document.createElement('span');
    }

    li.append(num, info, album, linkCell);
    return li;
}

function showSongs(songs) {
    currentSongs = songs;

    if (selectedSongId && !songs.some((song) => song.id === selectedSongId)) {
        selectedSongId = null;
    }

    const list = document.getElementById('track-list');
    if (!list) return;

    list.textContent = "";

    songs.forEach((song, index) => {
        list.appendChild(makeSongRow(song, index + 1));
    });

    highlightSelectedSong();

    document.getElementById('tracklist-count').textContent =
        songs.length + (songs.length === 1 ? " song" : " songs");
}

function selectPlaylist(id) {
    selectedPlaylistId = id;
    selectedSongId = null;
    highlightSelectedPlaylist();

    const tracklist = document.getElementById('tracklist');
    if (!tracklist) return;

    const nameElement = document.querySelector(
        '#playlist-grid .playlist-card.selected h3'
    );

    document.getElementById('tracklist-title').textContent =
        nameElement ? nameElement.textContent : "";

    tracklist.hidden = false;

    if (stopSongs) stopSongs();

    stopSongs = songsRef(auth.currentUser.uid, id)
        .orderBy("createdAt")
        .onSnapshot((snapshot) => {
            showSongs(snapshot.docs.map((doc) => ({
                id: doc.id,
                ...doc.data()
            })));
        }, (error) => {
            console.error("Could not load songs:", error);
        });
}

function clearSelectedPlaylist() {
    selectedPlaylistId = null;
    selectedSongId = null;
    currentSongs = [];

    if (stopSongs) stopSongs();
    stopSongs = null;

    highlightSelectedPlaylist();

    const tracklist = document.getElementById('tracklist');
    if (tracklist) tracklist.hidden = true;
}

const playlistGrid = document.getElementById('playlist-grid');

if (playlistGrid) {
    playlistGrid.addEventListener('click', (e) => {
        const card = e.target.closest('.playlist-card');
        if (!card) return;

        selectPlaylist(card.dataset.id);
    });
}

function highlightSelectedArtist() {
    highlightSelected('#artist-grid .artist-card', selectedArtistId);
}

function highlightSelectedSong() {
    highlightSelected('#track-list .track', selectedSongId);
}

function selectOnClick(list, selector, setSelected, highlight) {
    if (!list) return;

    list.addEventListener('click', (e) => {
        const item = e.target.closest(selector);
        if (!item) return;

        setSelected(item.dataset.id);
        highlight();
    });
}

selectOnClick(
    document.getElementById('artist-grid'),
    '.artist-card',
    (id) => selectedArtistId = id,
    highlightSelectedArtist
);

selectOnClick(
    document.getElementById('track-list'),
    '.track',
    (id) => selectedSongId = id,
    highlightSelectedSong
);

const PREVIEW_LIMIT = 6;

function showPlaylists(items) {
    currentPlaylists = items;

    showItems('playlist-grid', 'playlist-card', 'playlist-cover',
        'fa-solid fa-music', 'coverUrl', items, Infinity);

    showItems('playlist-preview', 'preview-card', 'preview-cover',
        'fa-solid fa-music', 'coverUrl', items, PREVIEW_LIMIT);

    if (selectedPlaylistId) {
        const selected = items.find((item) => item.id === selectedPlaylistId);

        if (!selected) {
            clearSelectedPlaylist();
        } else {
            const title = document.getElementById('tracklist-title');
            if (title) title.textContent = selected.name;
        }
    }

    highlightSelectedPlaylist();
}

function showArtists(items) {
    currentArtists = items;

    if (selectedArtistId && !items.some((item) => item.id === selectedArtistId)) {
        selectedArtistId = null;
    }

    showItems('artist-grid', 'artist-card', 'artist-photo',
        'fa-solid fa-user', 'photoUrl', items, Infinity);

    showItems('artist-preview', 'preview-card', 'preview-cover',
        'fa-solid fa-user', 'photoUrl', items, PREVIEW_LIMIT);

    highlightSelectedArtist();
}

function listenTo(collectionName, show) {
    return db.collection("users").doc(auth.currentUser.uid)
        .collection(collectionName).orderBy("createdAt")
        .onSnapshot((snapshot) => {
            show(snapshot.docs.map((doc) => ({
                id: doc.id,
                ...doc.data()
            })));
        }, (error) => {
            console.error("Could not load " + collectionName + ":", error);
        });
}

auth.onAuthStateChanged((user) => {
    if (stopPlaylists) stopPlaylists();
    if (stopArtists) stopArtists();

    stopPlaylists = null;
    stopArtists = null;

    if (!user) {
        showPlaylists([]);
        showArtists([]);
        return;
    }

    if (document.getElementById('playlist-grid') ||
        document.getElementById('playlist-preview')) {
        stopPlaylists = listenTo("playlists", showPlaylists);
    }

    if (document.getElementById('artist-grid') ||
        document.getElementById('artist-preview')) {
        stopArtists = listenTo("artists", showArtists);
    }
});

// ---------- Login / Log Out ----------
const authLink = document.getElementById('auth-link');

if (authLink) {
    auth.onAuthStateChanged((user) => {
        if (user) {
            authLink.href = "#";
            authLink.innerHTML =
                'Log Out <i class="fa-solid fa-right-from-bracket"></i>';
        } else {
            authLink.href = "login.html";
            authLink.innerHTML = 'Login <i class="fa-solid fa-user"></i>';
        }
    });

    authLink.addEventListener('click', async (e) => {
        if (!auth.currentUser) return;

        e.preventDefault();

        try {
            await auth.signOut();
            window.location.href = "index.html";
        } catch (error) {
            console.error("Could not log out:", error);
        }
    });
}


// ---------- Admin navigation ----------
const adminLink = document.getElementById('admin-link');

auth.onAuthStateChanged(async (user) => {
    if (!adminLink) return;

    if (!user) {
        adminLink.hidden = true;
        return;
    }

    try {
        const userDoc = await userRef(user.uid).get();
        adminLink.hidden = !(userDoc.exists && userDoc.data().role === "admin");
    } catch (error) {
        adminLink.hidden = true;
        console.error("Could not check admin role:", error);
    }
});


// ---------- Admin dashboard ----------
const userTableBody = document.getElementById('user-table-body');

if (userTableBody) {
    auth.onAuthStateChanged(async (user) => {
        if (!user) {
            window.location.href = "login.html";
            return;
        }

        try {
            const signedInDoc = await userRef(user.uid).get();

            if (!signedInDoc.exists || signedInDoc.data().role !== "admin") {
                window.location.href = "index.html";
                return;
            }

            const usersSnapshot = await db.collection("users").get();

            const users = await Promise.all(usersSnapshot.docs.map(async (userDoc) => {
                const userRef = userDoc.ref;

                const [playlists, artists] = await Promise.all([
                    userRef.collection("playlists").get(),
                    userRef.collection("artists").get()
                ]);

                const songs = await Promise.all(
                    playlists.docs.map((playlist) =>
                        playlist.ref.collection("songs").get()
                    )
                );

                return {
                    name: userDoc.data().name || userDoc.data().email || userDoc.id,
                    playlists: playlists.size,
                    songs: songs.reduce((total, snapshot) => total + snapshot.size, 0),
                    artists: artists.size
                };
            }));

            users.sort((a, b) => a.name.localeCompare(b.name));

            userTableBody.textContent = "";

            users.forEach((user) => {
                const row = document.createElement("tr");

                [user.name, user.playlists, user.songs, user.artists]
                    .forEach((value) => {
                        const cell = document.createElement("td");
                        cell.textContent = value;
                        row.appendChild(cell);
                    });

                userTableBody.appendChild(row);
            });

        } catch (error) {
            console.error("Could not load admin dashboard:", error);
        }
    });
}