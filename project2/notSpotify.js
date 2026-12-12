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

// auth = handles login/logout
const auth = firebase.auth();

// Login only lasts for the current tab/window.
auth.setPersistence(firebase.auth.Auth.Persistence.SESSION)
    .catch((error) => console.error("Could not set login persistence:", error));

// db = the Firestore database where users, playlists, songs and artists are stored
const db = firebase.firestore();


// "HELLO, NAME" GREETING
const usernameDisplay = document.getElementById('username-display');

// onAuthStateChanged runs once when the page loads and again whenever
// someone logs in or out. "user" is null when nobody is logged in.
auth.onAuthStateChanged(async (user) => {
    if (!usernameDisplay) return;   // this page has no greeting element

    // Logged out: clear the greeting
    if (!user) {
        usernameDisplay.textContent = "";
        return;
    }

    // Default name: the account's display name, or the part of the email before the "@"
    let name = user.displayName || user.email.split("@")[0];

    // Better name: use the "name" field from this user's document in the database, if there is one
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


// Creates a popup message
function setupPopup(dialogId) {
    const dialog = document.getElementById(dialogId);
    if (!dialog) return null;  // no popup

    const form = dialog.querySelector('form');
    const heading = dialog.querySelector('h2');
    const cancelButton = dialog.querySelector('.popup-cancel');
    const popupMessage = dialog.querySelector('.popup-message');
    let currentSave = null;   // the save function for whatever the popup is currently doing

    // Cancel button for popup
    cancelButton.addEventListener('click', () => dialog.close());

    // Clicking the dark area outside the box also closes it
    dialog.addEventListener('click', (e) => {
        if (e.target === dialog) dialog.close();
    });

    // When the form is submitted (Save button or Enter key)
    form.addEventListener('submit', async (e) => {
        e.preventDefault();   // stop the browser from reloading the page

        // Must be logged in to save anything
        const user = auth.currentUser;
        if (!user) {
            popupMessage.textContent = "Please log in first.";
            return;
        }

        // Turn the form fields into an object
        // The keys come from each input's name="" attribute in the HTML
        const data = Object.fromEntries(new FormData(form));

        try {
            await currentSave(user.uid, data);
            dialog.close();                     
        } catch (error) {
            popupMessage.textContent = error.message;  
        }
    });

    // This returned function is what the rest of the code calls to open the popup:
    return function open(title, values, save) {
        form.reset();                   
        // clear anything left from last time
        heading.textContent = title;

        // Pre-fill each field that matches a key in "values"
        Object.keys(values).forEach((field) => {
            if (form.elements[field]) {
                form.elements[field].value = values[field] || "";
            }
        });

        popupMessage.textContent = "";  // clear old error messages
        currentSave = save;
        dialog.showModal();             // shows the popup with a dark backdrop
    };
}

// Shortcut: attach a click handler to the button with this id (if it exists on the page)
function onClick(buttonId, handler) {
    const button = document.getElementById(buttonId);
    if (button) button.addEventListener('click', handler);
}


// Points to one user's document
function userRef(uid) {
    return db.collection("users").doc(uid);
}

// Points to the "songs" collection inside one of a user's playlists
function songsRef(uid, playlistId) {
    return userRef(uid).collection("playlists")
        .doc(playlistId).collection("songs");
}

// A special value that tells Firestore to fill in the server's current time when saving.
// Used for "createdAt" so items can be sorted in the order they were added.
function timestamp() {
    return firebase.firestore.FieldValue.serverTimestamp();
}

// Trims whitespace off the song form values and validates the link.
// Throws an error (shown in the popup) if the link isn't a real http(s) URL.
function cleanSong(data) {
    const song = {
        title: data.title.trim(),
        artist: data.artist.trim(),
        album: (data.album || "").trim(),   // "|| ''" avoids an error if the field is missing
        link: (data.link || "").trim()
    };

    if (song.link && !isWebLink(song.link)) {
        throw new Error("The link must start with http:// or https://");
    }

    return song;
}

// Deletes a playlist AND all of its songs.
async function deletePlaylist(uid, playlistId) {
    const playlistRef = userRef(uid).collection("playlists").doc(playlistId);
    const songs = await playlistRef.collection("songs").get();

    // A batch groups many deletes together so they all succeed or all fail
    const batch = db.batch();
    songs.forEach((doc) => batch.delete(doc.ref));
    batch.delete(playlistRef);
    await batch.commit();
}


// PLAYLIST BUTTONS (New / Edit / Remove)
// For the playlists
const playlistPopup = setupPopup('playlist-popup');

// "New Playlist": open an empty popup; saving adds a new document
onClick('new-playlist', () => {
    playlistPopup("New Playlist", {}, (uid, data) => {
        return userRef(uid).collection("playlists")
            .add({ ...data, createdAt: timestamp() });
    });
});

// "Edit Playlist" works on whichever playlist card is currently selected
onClick('edit-playlist', () => {
    const playlist = currentPlaylists.find((p) => p.id === selectedPlaylistId);

    // Nothing selected yet, so tell the user what to do
    if (!playlist) {
        alert("Click a playlist first, then press Edit Playlist.");
        return;
    }

    // Open the popup pre-filled with the playlist; saving updates only name and cover
    playlistPopup("Edit Playlist", playlist, (uid, data) => {
        return userRef(uid).collection("playlists").doc(playlist.id)
            .update({ name: data.name, coverUrl: data.coverUrl });
    });
});

// "Remove Playlist" deletes the playlist and its songs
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



// ARTIST BUTTONS (Add / Edit / Remove). Same pattern as playlists.
// For artists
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



// 6. SONG BUTTONS (Add / Edit / Remove). Songs live inside the selected playlist.

// For songs
const songPopup = setupPopup('song-popup');

onClick('add-song', () => {
    songPopup("Add Song", {}, (uid, data) => {
        // Songs must belong to a playlist. Throwing here shows the message in the popup.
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

    // Remember which playlist we're in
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


// PAGE STATE (what's selected / what's currently loaded)

let selectedPlaylistId = null;

let stopPlaylists = null;
let stopArtists = null;
let stopSongs = null;
let selectedArtistId = null;
let selectedSongId = null;

let currentPlaylists = [];
let currentArtists = [];
let currentSongs = [];


// BUILDING THE CARDS (playlist / artist pictures + names)

// Puts an image inside a cover box, or a fallback icon if there's no image
function fillCover(box, url, iconClass) {
    box.textContent = "";   // empty the box first

    const icon = document.createElement('i');
    icon.className = iconClass;

    // No URL given: just show the icon
    if (!url) {
        box.appendChild(icon);
        return;
    }

    const img = document.createElement('img');
    img.alt = "";   // decorative image, so no alt text needed

    // If the image fails to load, swap it for the icon
    img.onerror = () => {
        box.textContent = "";
        box.appendChild(icon);
    };

    img.src = url;
    box.appendChild(img);
}

// Builds one card: <li> containing a cover box and a name heading.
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

// limit preview to 6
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


// THE TRACKLIST (songs in the selected playlist)

// Returns true only if the text is a valid http:// or https:// URL.
// Blocks things like "javascript:..." links
function isWebLink(text) {
    try {
        const url = new URL(text);   // throws an error if it isn't a valid URL at all
        return url.protocol === 'http:' || url.protocol === 'https:';
    } catch (error) {
        return false;
    }
}

// Builds one song row: # | title + artist | album | link icon
function makeSongRow(song, number) {
    const li = document.createElement('li');
    li.className = 'track';
    li.dataset.id = song.id;

    // Track number
    const num = document.createElement('span');
    num.className = 'track-number';
    num.textContent = number;

    // Title with the artist name underneath
    const info = document.createElement('div');
    info.className = 'track-info';

    const name = document.createElement('span');
    name.className = 'track-name';
    name.textContent = song.title;

    const artist = document.createElement('span');
    artist.className = 'track-artist';
    artist.textContent = song.artist;

    info.append(name, artist);

    // Album
    const album = document.createElement('span');
    album.className = 'track-album';
    album.textContent = song.album || "";

    // Link column: a clickable icon if the song has a valid link, otherwise an empty
    // <span> so the grid columns still line up
    let linkCell;

    if (isWebLink(song.link)) {
        linkCell = document.createElement('a');
        linkCell.className = 'track-link';
        linkCell.href = song.link;
        linkCell.target = '_blank';              // open in a new tab
        linkCell.rel = 'noopener noreferrer';    // security: the new tab can't access this page
        linkCell.title = 'Open song link';       // tooltip on hover

        const icon = document.createElement('i');
        icon.className = 'fa-solid fa-arrow-up-right-from-square';
        linkCell.appendChild(icon);
    } else {
        linkCell = document.createElement('span');
    }

    li.append(num, info, album, linkCell);
    return li;
}

// Redo the whole song list and the "N songs" counter
function showSongs(songs) {
    currentSongs = songs;

    // If the selected song was deleted, clear the selection
    if (selectedSongId && !songs.some((song) => song.id === selectedSongId)) {
        selectedSongId = null;
    }

    const list = document.getElementById('track-list');
    if (!list) return;

    list.textContent = "";

    songs.forEach((song, index) => {
        list.appendChild(makeSongRow(song, index + 1));   // +1 because index starts at 0
    });

    highlightSelectedSong();

    // 1 song vs 2 songs
    document.getElementById('tracklist-count').textContent =
        songs.length + (songs.length === 1 ? " song" : " songs");
}

// Called when a playlist card is clicked: highlights it, shows the tracklist,
function selectPlaylist(id) {
    selectedPlaylistId = id;
    selectedSongId = null;  
    highlightSelectedPlaylist();

    const tracklist = document.getElementById('tracklist');
    if (!tracklist) return;

    // Copy the playlist's name from its card into the tracklist title
    const nameElement = document.querySelector(
        '#playlist-grid .playlist-card.selected h3'
    );

    document.getElementById('tracklist-title').textContent =
        nameElement ? nameElement.textContent : "";

    tracklist.hidden = false;   // reveal the tracklist section

    if (stopSongs) stopSongs();

    // onSnapshot = a live listener: runs now AND again every time the songs change in the
    // database, so the list updates instantly after adding/editing/removing a song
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

// Resets everything related to the selected playlist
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

// CLICK HANDLING FOR CARDS AND ROWS

// One click listener on the whole grid instead of one per card 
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

//   list        = the container to listen on
//   selector    = CSS selector for the clickable items inside it
//   setSelected = function that stores the clicked item's id
//   highlight   = function that redraws the highlight
function selectOnClick(list, selector, setSelected, highlight) {
    if (!list) return;

    list.addEventListener('click', (e) => {
        const item = e.target.closest(selector);
        if (!item) return;

        setSelected(item.dataset.id);
        highlight();
    });
}

// Make artist cards selectable
selectOnClick(
    document.getElementById('artist-grid'),
    '.artist-card',
    (id) => selectedArtistId = id,
    highlightSelectedArtist
);

// Make song rows selectable
selectOnClick(
    document.getElementById('track-list'),
    '.track',
    (id) => selectedSongId = id,
    highlightSelectedSong
);

// SHOWING PLAYLISTS AND ARTISTS ON SCREEN


// Home page previews only show this many cards
const PREVIEW_LIMIT = 6;

// Called every time the playlists change in the database
function showPlaylists(items) {
    currentPlaylists = items;

    // Full grid on the playlists page (no limit)
    showItems('playlist-grid', 'playlist-card', 'playlist-cover',
        'fa-solid fa-music', 'coverUrl', items, Infinity);

    // Small preview on the home page (first 6 only)
    showItems('playlist-preview', 'preview-card', 'preview-cover',
        'fa-solid fa-music', 'coverUrl', items, PREVIEW_LIMIT);

    // If a playlist was selected, make sure it still exists
    if (selectedPlaylistId) {
        const selected = items.find((item) => item.id === selectedPlaylistId);

        if (!selected) {
            clearSelectedPlaylist();   // it was deleted, so close the tracklist
        } else {
            // It still exists: refresh the title in case it was renamed
            const title = document.getElementById('tracklist-title');
            if (title) title.textContent = selected.name;
        }
    }

    highlightSelectedPlaylist();
}

// Same idea for artists
function showArtists(items) {
    currentArtists = items;

    // Clear the selection if the selected artist no longer exists
    if (selectedArtistId && !items.some((item) => item.id === selectedArtistId)) {
        selectedArtistId = null;
    }

    showItems('artist-grid', 'artist-card', 'artist-photo',
        'fa-solid fa-user', 'photoUrl', items, Infinity);

    showItems('artist-preview', 'preview-card', 'preview-cover',
        'fa-solid fa-user', 'photoUrl', items, PREVIEW_LIMIT);

    highlightSelectedArtist();
}

// Starts a live listener on one of the user's collections ("playlists" or "artists").
// "show" is the function to call with the fresh data each time something changes.
// Returns the function that stops the listener.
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

// Start/stop the live listeners whenever the login state changes
auth.onAuthStateChanged((user) => {
    // Stop any old listeners first (e.g. from the previous user)
    if (stopPlaylists) stopPlaylists();
    if (stopArtists) stopArtists();

    stopPlaylists = null;
    stopArtists = null;

    // Logged out: empty everything on screen
    if (!user) {
        showPlaylists([]);
        showArtists([]);
        return;
    }

    // Only listen for playlists if this page actually has a place to show them
    if (document.getElementById('playlist-grid') ||
        document.getElementById('playlist-preview')) {
        stopPlaylists = listenTo("playlists", showPlaylists);
    }

    // Same for artists
    if (document.getElementById('artist-grid') ||
        document.getElementById('artist-preview')) {
        stopArtists = listenTo("artists", showArtists);
    }
});


// LOGIN / LOG OUT LINK IN THE NAV BAR
// Allows users to login/logout to respective locations
const authLink = document.getElementById('auth-link');

if (authLink) {
    // Change the link text depending on whether someone is logged in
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

    // Clicking the link while logged in logs the user out
    authLink.addEventListener('click', async (e) => {
        if (!auth.currentUser) return; 

        e.preventDefault();   // logged in: don't follow the "#" link

        try {
            await auth.signOut();
            window.location.href = "index.html";   // go back to the home page
        } catch (error) {
            console.error("Could not log out:", error);
        }
    });
}

// ADMIN FEATURES

// admin role
// Show the "Admin" nav link only to users whose database document says role: "admin"
const adminLink = document.getElementById('admin-link');

auth.onAuthStateChanged(async (user) => {
    if (!adminLink) return;

    // Logged out: keep it hidden
    if (!user) {
        adminLink.hidden = true;
        return;
    }

    try {
        const userDoc = await userRef(user.uid).get();
        // hidden = true unless the user exists and is an admin
        adminLink.hidden = !(userDoc.exists && userDoc.data().role === "admin");
    } catch (error) {
        adminLink.hidden = true;   // if the check fails hide it
        console.error("Could not check admin role:", error);
    }
});


// Displays users for admin
// Only runs on admin.html (the only page with this table body)
const userTableBody = document.getElementById('user-table-body');

if (userTableBody) {
    auth.onAuthStateChanged(async (user) => {
        // Not logged in: send to the login page
        if (!user) {
            window.location.href = "login.html";
            return;
        }

        try {
            // Make sure the person viewing the page really is an admin if notsend them home
            const signedInDoc = await userRef(user.uid).get();

            if (!signedInDoc.exists || signedInDoc.data().role !== "admin") {
                window.location.href = "index.html";
                return;
            }

            // Get every user in the database
            const usersSnapshot = await db.collection("users").get();
            // For each user, count their playlists, songs and artists.
            const users = await Promise.all(usersSnapshot.docs.map(async (userDoc) => {
                const userRef = userDoc.ref;   // (this local name shadows the userRef() helper function inside this block only)

                // Fetch this user's playlists and artists together
                const [playlists, artists] = await Promise.all([
                    userRef.collection("playlists").get(),
                    userRef.collection("artists").get()
                ]);

                // Songs are inside each playlist, so fetch each playlist's songs
                const songs = await Promise.all(
                    playlists.docs.map((playlist) =>
                        playlist.ref.collection("songs").get()
                    )
                );

                // One summary object per user (.size = number of documents)
                return {
                    name: userDoc.data().name || userDoc.data().email || userDoc.id,   // best available label
                    playlists: playlists.size,
                    // add up the song counts from every playlist
                    songs: songs.reduce((total, snapshot) => total + snapshot.size, 0),
                    artists: artists.size
                };
            }));

            // Sort alphabetically by name
            users.sort((a, b) => a.name.localeCompare(b.name));

            // Clear the table body, then add one row per user
            userTableBody.textContent = "";

            users.forEach((user) => {
                const row = document.createElement("tr");

                // One <td> cell for each column: User, Playlists, Songs, Artists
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