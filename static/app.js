
// ===== NOTIFICATIONS =====
function showNotification(msg, type="info", persistent=false, customContent=null) {
    const container = document.getElementById("notification-container");
    if (!container) return;

    const notif = document.createElement("div");
    notif.className = `sys-notification ${type}`;

    let icon = "ℹ️";
    if (type === "success") icon = "✅";
    if (type === "warning") icon = "⚠️";
    if (type === "error") icon = "❌";

    let innerContent = customContent ? customContent : `<div class="notif-content">${esc(msg)}</div>`;

    notif.innerHTML = `
        <span class="notif-icon">${icon}</span>
        ${innerContent}
        <button class="notif-close">&times;</button>
    `;

    container.appendChild(notif);

    const closeBtn = notif.querySelector(".notif-close");
    closeBtn.onclick = () => {
        notif.classList.add("closing");
        setTimeout(() => notif.remove(), 300);
    };

    if (!persistent) {
        setTimeout(() => {
            if (notif.parentNode) {
                notif.classList.add("closing");
                setTimeout(() => { if (notif.parentNode) notif.remove(); }, 300);
            }
        }, 5000);
    }
}


// THE GOD VIEW — Intelligence Dashboard Engine v3

// ===== THREATS (data only, no map markers) =====
const THREATS = {
    rotterdam: { name: "Port of Rotterdam", coords: [51.9244, 4.4777], severity: "CRITICAL", status: "CYBER ALERT", desc: "Automated routing database experiencing DDoS and unauthorized access. Terminal operations degraded to 64%." },
    suez:      { name: "Suez Canal Corridor", coords: [29.9687, 32.5498], severity: "HIGH", status: "NAV WARNING", desc: "Commercial fleet backlog reaches 42 hulls. Localized GPS spoofing and transponder jamming reported." },
    panama:    { name: "Panama Canal – Gatun Locks", coords: [9.1182, -79.6934], severity: "CRITICAL", status: "RESTRICTED", desc: "Severe water depth drops below thresholds. Maximum draft limits reduced. High-tonnage cargo rerouting." },
    malacca:   { name: "Strait of Malacca", coords: [1.3521, 103.8198], severity: "MEDIUM", status: "SIGNAL JAMMING", desc: "Merchant vessels logging irregular satellite positioning anomalies. EW signatures on monitoring channels." },
    hormuz:    { name: "Strait of Hormuz", coords: [26.5667, 56.2500], severity: "HIGH", status: "INTERCEPT", desc: "Naval forces intercept autonomous surface vessel with comms jamming suite. Firmware analysis in progress." }
};

// ===== CATEGORY COLORS =====
const CAT_COLORS = {
    all: "#e0e8e0", politics: "#4ade80", defense: "#f97316",
    tech: "#3b82f6", cyber: "#ef4444", finance: "#eab308",
    regional: "#22d3ee", science: "#a855f7", system: "#22d3ee"
};
const CAT_LABELS = {
    all: "All", politics: "Politics", defense: "Defense",
    tech: "Tech", cyber: "Cyber", finance: "Finance",
    regional: "Regional", science: "Science"
};

// ===== SFX ENGINE =====
const audioCtx = new (window.AudioContext || window.webkitAudioContext)();

function playSfx(type) {
    if (audioCtx.state === 'suspended') {
        audioCtx.resume();
    }
    const osc = audioCtx.createOscillator();
    const gainNode = audioCtx.createGain();

    osc.connect(gainNode);
    gainNode.connect(audioCtx.destination);

    if (type === 'click') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(600, audioCtx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(800, audioCtx.currentTime + 0.05);
        gainNode.gain.setValueAtTime(0.1, audioCtx.currentTime);
        gainNode.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.05);
        osc.start(audioCtx.currentTime);
        osc.stop(audioCtx.currentTime + 0.05);
    } else if (type === 'notify') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(440, audioCtx.currentTime); // A4
        osc.frequency.setValueAtTime(554.37, audioCtx.currentTime + 0.1); // C#5
        gainNode.gain.setValueAtTime(0, audioCtx.currentTime);
        gainNode.gain.linearRampToValueAtTime(0.05, audioCtx.currentTime + 0.05);
        gainNode.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.3);
        osc.start(audioCtx.currentTime);
        osc.stop(audioCtx.currentTime + 0.3);
    }
}

// ===== STATE =====
let map = null, geojsonLayer = null;
let globalFeedItems = [];
let activeCountry = null, activeTarget = null;
let feedMode = "global";
let selectedCategory = "all";
let aiChatHistory = [];
let aiSessions = {};
let activeSessionId = null;

// ===== AI SESSION MANAGER =====
function generateSessionId() {
    return 'session_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7);
}

function loadSessions() {
    try {
        const stored = localStorage.getItem('godview_ai_sessions');
        if (stored) {
            aiSessions = JSON.parse(stored);
        }
    } catch(e) { console.error('Failed to load sessions:', e); }
    if (Object.keys(aiSessions).length === 0) {
        createNewSession(true);
    }
}

function saveSessions() {
    try {
        localStorage.setItem('godview_ai_sessions', JSON.stringify(aiSessions));
    } catch(e) { console.error('Failed to save sessions:', e); }
}

function createNewSession(skipSave) {
    const id = generateSessionId();
    const now = new Date();
    const label = 'Session ' + now.toLocaleString('en-US', { month:'short', day:'numeric', hour:'2-digit', minute:'2-digit' });
    aiSessions[id] = { label, history: [], created: now.toISOString() };
    activeSessionId = id;
    aiChatHistory = aiSessions[id].history;
    if (!skipSave) saveSessions();
    refreshSessionDropdown();
    renderSessionMessages();
    return id;
}

function switchSession(id) {
    if (!aiSessions[id]) return;
    activeSessionId = id;
    aiChatHistory = aiSessions[id].history;
    renderSessionMessages();
}

function deleteCurrentSession() {
    if (Object.keys(aiSessions).length <= 1) {
        // Can't delete the last session — just clear it
        aiSessions[activeSessionId].history = [];
        aiChatHistory = aiSessions[activeSessionId].history;
        saveSessions();
        renderSessionMessages();
        return;
    }
    delete aiSessions[activeSessionId];
    const keys = Object.keys(aiSessions);
    activeSessionId = keys[keys.length - 1];
    aiChatHistory = aiSessions[activeSessionId].history;
    saveSessions();
    refreshSessionDropdown();
    renderSessionMessages();
}

function refreshSessionDropdown() {
    const sel = document.getElementById('ai-session-select');
    if (!sel) return;
    sel.innerHTML = '';
    const sortedKeys = Object.keys(aiSessions).sort((a, b) => {
        return new Date(aiSessions[b].created) - new Date(aiSessions[a].created);
    });
    for (const id of sortedKeys) {
        const opt = document.createElement('option');
        opt.value = id;
        opt.textContent = aiSessions[id].label;
        if (id === activeSessionId) opt.selected = true;
        sel.appendChild(opt);
    }
}

function renderSessionMessages() {
    const chatBox = document.getElementById('ai-chat-messages');
    if (!chatBox) return;
    // Keep the welcome message (first child), remove rest
    while (chatBox.children.length > 1) {
        chatBox.removeChild(chatBox.lastChild);
    }
    // Render all messages from history
    for (const entry of aiChatHistory) {
        if (entry.role === 'user') {
            const div = document.createElement('div');
            div.className = 'ai-msg user';
            div.innerHTML = `<div class="ai-msg-content"><p>${esc(entry.content)}</p></div>`;
            chatBox.appendChild(div);
        } else if (entry.role === 'assistant') {
            const div = document.createElement('div');
            div.className = 'ai-msg assistant';
            div.innerHTML = `<div class="ai-msg-content">${renderMarkdown(entry.content)}</div>`;
            chatBox.appendChild(div);
        } else if (entry.role === 'tool_action') {
            const div = document.createElement('div');
            div.className = 'ai-msg tool-action';
            div.innerHTML = `<div class="ai-tool-action-row">
                <span class="tool-icon">${entry.icon || '⚙'}</span>
                <span class="tool-label">${esc(entry.content)}</span>
                <span class="tool-status">DONE</span>
            </div>`;
            chatBox.appendChild(div);
        }
    }
    chatBox.scrollTop = chatBox.scrollHeight;
}

function initSessionManager() {
    loadSessions();
    if (!activeSessionId) {
        const keys = Object.keys(aiSessions);
        activeSessionId = keys[keys.length - 1];
        aiChatHistory = aiSessions[activeSessionId].history;
    }
    refreshSessionDropdown();
    renderSessionMessages();

    document.getElementById('ai-session-select')?.addEventListener('change', function() {
        switchSession(this.value);
    });
    document.getElementById('ai-session-new')?.addEventListener('click', () => {
        createNewSession(false);
    });
    document.getElementById('ai-session-delete')?.addEventListener('click', () => {
        deleteCurrentSession();
    });
}

// ===== INIT =====
document.addEventListener("DOMContentLoaded", () => {
    initClock();
    initMap();
    initTabs();
    initThreatList();
    initCategoryBar();
    initFeedMode();
    initSettings();
    initAI();
    initSessionManager();
    initPanelResize();
    fetchFeed();
    setInterval(fetchFeed, 60000);
});

// ===== CLOCK =====
function initClock() {
    const el = document.getElementById("digital-clock");
    function tick() {
        const now = new Date();
        const p = (n) => String(n).padStart(2, '0');
        el.textContent = `${now.getFullYear()}-${p(now.getMonth()+1)}-${p(now.getDate())} ${p(now.getHours())}:${p(now.getMinutes())}:${p(now.getSeconds())}`;
    }
    tick(); setInterval(tick, 1000);
}

// ===== TABS =====
function initTabs() {
    document.querySelectorAll(".tab").forEach(btn => {
        btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });
}
function switchTab(tabId) {
    document.querySelectorAll(".tab").forEach(b => b.classList.remove("active"));
    document.querySelectorAll(".tab-panel").forEach(p => p.classList.remove("active"));
    const btn = document.querySelector(`.tab[data-tab="${tabId}"]`);
    const panel = document.getElementById(`panel-${tabId}`);
    if (btn) btn.classList.add("active");
    if (panel) panel.classList.add("active");
}

// ===== PANEL RESIZE =====
function initPanelResize() {
    const handle = document.getElementById("panel-resize-handle");
    const intel = document.getElementById("intel-section");
    let startX, startW, dragging = false;

    handle.addEventListener("mousedown", (e) => {
        e.preventDefault();
        dragging = true;
        startX = e.clientX;
        startW = intel.offsetWidth;
        handle.classList.add("dragging");
        document.body.classList.add("resizing");

        function onMove(ev) {
            if (!dragging) return;
            const dx = startX - ev.clientX;  // moving left = wider panel
            const newW = Math.min(Math.max(startW + dx, 320), 700);
            intel.style.width = newW + "px";
            // Invalidate map size after resize
            if (map) map.invalidateSize();
        }
        function onUp() {
            dragging = false;
            handle.classList.remove("dragging");
            document.body.classList.remove("resizing");
            document.removeEventListener("mousemove", onMove);
            document.removeEventListener("mouseup", onUp);
            if (map) map.invalidateSize();
        }
        document.addEventListener("mousemove", onMove);
        document.addEventListener("mouseup", onUp);
    });
}

// ===== FEED MODE (Global / Country) =====
function initFeedMode() {
    document.getElementById("feed-mode-global").addEventListener("click", () => {
        feedMode = "global";
        updateFeedModeUI();
        renderFeedList();
    });
    document.getElementById("feed-mode-country").addEventListener("click", () => {
        if (!activeCountry) return;
        feedMode = "country";
        updateFeedModeUI();
        renderFeedList();
    });
    document.getElementById("feed-refresh-btn").addEventListener("click", fetchFeed);
}

function updateFeedModeUI() {
    const globalBtn = document.getElementById("feed-mode-global");
    const countryBtn = document.getElementById("feed-mode-country");
    const countryLabel = document.getElementById("feed-country-label");

    globalBtn.classList.toggle("active", feedMode === "global");
    countryBtn.classList.toggle("active", feedMode === "country");

    if (activeCountry) {
        countryBtn.disabled = false;
        countryLabel.textContent = activeCountry.toUpperCase().substring(0, 16);
    } else {
        countryBtn.disabled = true;
        countryLabel.textContent = "COUNTRY";
    }
}

// ===== CATEGORY BAR =====
function initCategoryBar() {
    const bar = document.getElementById("category-bar");
    bar.innerHTML = "";
    for (const [key, label] of Object.entries(CAT_LABELS)) {
        const pill = document.createElement("button");
        pill.className = `cat-pill${key === "all" ? " active" : ""}`;
        pill.dataset.cat = key;
        pill.innerHTML = `<span class="cat-dot" style="background:${CAT_COLORS[key]}"></span>${label}`;
        pill.addEventListener("click", () => {
            playSfx('click');
            selectedCategory = key;
            document.querySelectorAll(".cat-pill").forEach(p => p.classList.remove("active"));
            pill.classList.add("active");
            renderFeedList();
        });
        bar.appendChild(pill);
    }
}

// ===== MAP =====
function initMap() {
    const mapContainer = document.getElementById('map');
    const worldBounds = L.latLngBounds(L.latLng(-85, -180), L.latLng(85, 180));

    map = L.map('map', {
        minZoom: 2, maxZoom: 8,
        attributionControl: false, zoomControl: true,
        maxBounds: worldBounds.pad(0.1),
        maxBoundsViscosity: 1.0,
        zoomSnap: 0.25,
        zoomDelta: 0.5,
        wheelPxPerZoomLevel: 120,
        zoomAnimation: true,
        markerZoomAnimation: true
    }).setView([20, 0], 2);

    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_nolabels/{z}/{x}/{y}{r}.png', {
        subdomains: 'abcd', maxZoom: 19
    }).addTo(map);

    // Fit map to fill the container — compute best zoom
    function fitMapToContainer() {
        map.invalidateSize();
        const containerW = mapContainer.offsetWidth;
        const containerH = mapContainer.offsetHeight;
        // Calculate minimum zoom where world fills container width
        const worldPixelWidth = 256 * Math.pow(2, map.getZoom());
        const neededZoom = Math.ceil(Math.log2(containerW / 256));
        const fitZoom = Math.max(2, Math.min(neededZoom, 4));
        map.setView([20, 0], fitZoom, { animate: false });
    }
    setTimeout(fitMapToContainer, 150);
    window.addEventListener('resize', () => { if (map) { map.invalidateSize(); } });

    map.on('mousemove', (e) => {
        document.getElementById('coord-lat').textContent = `LAT: ${e.latlng.lat.toFixed(4)}`;
        document.getElementById('coord-lng').textContent = `LON: ${e.latlng.lng.toFixed(4)}`;
    });
    map.on('zoomend', () => {
        document.getElementById('coord-zoom').textContent = `Z: ${map.getZoom().toFixed(1)}`;
    });

    fetch("/static/countries.geojson")
        .then(r => { if (!r.ok) throw new Error("GeoJSON load failed"); return r.json(); })
        .then(data => {
            geojsonLayer = L.geoJSON(data, {
                style: { fillColor: "#4ade80", fillOpacity: 0.06, color: "#22c55e", weight: 0.8, opacity: 0.5 },
                onEachFeature: (feature, layer) => {
                    layer.on({
                        mouseover: (e) => {
                            e.target.setStyle({ weight: 1.5, color: "#4ade80", fillOpacity: 0.15, fillColor: "#4ade80" });
                            showCountryToast(feature.properties.name || feature.properties.ADMIN || "Unknown");
                        },
                        mouseout: (e) => { geojsonLayer.resetStyle(e.target); hideCountryToast(); },
                        click: (e) => {
                            const name = feature.properties.name || feature.properties.ADMIN || "Unknown";
                            selectCountry(name, layer.getBounds().getCenter());
                        }
                    });
                }
            }).addTo(map);
            addSystemLog("Country boundary vectors loaded.");
        })
        .catch(err => { console.error("GeoJSON error:", err); addSystemLog("ERROR: Country boundaries failed to load."); });
}

function showCountryToast(name) { const t = document.getElementById("country-toast"); document.getElementById("toast-name").textContent = name.toUpperCase(); t.classList.remove("hidden"); }
function hideCountryToast() { document.getElementById("country-toast").classList.add("hidden"); }

// ===== COUNTRY SYNONYMS =====
const COUNTRY_SYNONYMS = {
    "united kingdom": ["uk", "british", "london", "britain", "england", "scotland"],
    "united states": ["us", "america", "washington", "usa", "u.s."],
    "china": ["chinese", "beijing", "shanghai"],
    "russia": ["russian", "moscow", "kremlin"],
    "france": ["french", "paris", "macron"],
    "japan": ["japanese", "tokyo"],
    "germany": ["german", "berlin"],
    "india": ["indian", "delhi", "mumbai", "modi"],
    "iran": ["iranian", "tehran"],
    "israel": ["israeli", "jerusalem", "tel aviv", "gaza"],
    "ukraine": ["ukrainian", "kyiv", "zelenskyy"],
    "turkey": ["turkish", "ankara", "erdogan"],
    "saudi arabia": ["saudi", "riyadh"],
    "south korea": ["korean", "seoul"],
    "brazil": ["brazilian", "brasilia"],
    "mexico": ["mexican", "mexico city"],
    "egypt": ["egyptian", "cairo"],
    "pakistan": ["pakistani", "islamabad"],
    "indonesia": ["indonesian", "jakarta"],
    "australia": ["australian", "canberra", "sydney"],
    "canada": ["canadian", "ottawa", "toronto"],
    "italy": ["italian", "rome", "milan"],
    "spain": ["spanish", "madrid", "barcelona"],
};

function getCountrySynonyms(name) {
    const lower = name.toLowerCase();
    let syns = [lower];
    for (const [key, vals] of Object.entries(COUNTRY_SYNONYMS)) {
        if (lower.includes(key)) syns.push(...vals);
    }
    return syns;
}

function filterItemsByCountry(items, countryName) {
    const syns = getCountrySynonyms(countryName);
    return items.filter(item => {
        const hl = item.headline.toLowerCase();
        return syns.some(s => hl.includes(s));
    });
}

// ===== SELECT COUNTRY =====
function selectCountry(name, center) {
    activeTarget = null;
    activeCountry = name;
    map.setView(center, 4);

    switchTab("dossier");
    document.getElementById("dossier-empty").classList.add("hidden");
    document.getElementById("dossier-content").classList.remove("hidden");
    document.getElementById("dossier-title").textContent = name.toUpperCase();
    document.getElementById("dossier-coords").textContent = `${center.lat.toFixed(4)}, ${center.lng.toFixed(4)}`;

    const risk = Math.abs(hashStr(name) % 80) + 10;
    let statusText, riskText, riskClass;
    if (risk > 65) { statusText = "MONITORED ANOMALIES"; riskText = "HIGH RISK"; riskClass = "risk-high"; }
    else if (risk > 40) { statusText = "ELEVATED SURVEILLANCE"; riskText = "MODERATE"; riskClass = "risk-medium"; }
    else { statusText = "STABLE / SECURE"; riskText = "LOW RISK"; riskClass = "risk-low"; }

    document.getElementById("dossier-status").textContent = statusText;
    const rb = document.getElementById("dossier-risk");
    rb.textContent = riskText; rb.className = `risk-badge ${riskClass}`;
    document.getElementById("dossier-severity").textContent = riskText;

    // Auto-prompt AI analyst in background
    runBackgroundCountryScan(name);
    document.getElementById("dossier-desc").textContent = "Geopolitical corridor scanning active. Infrastructure telemetry normal. Digital traffic and relay channels monitored for regional integrity.";

    const matches = filterItemsByCountry(globalFeedItems, name);
    renderRegionalNews(document.getElementById("regional-news-list"), matches);

    updateThreatBar(risk);
    addSystemLog(`Country selected: ${name.toUpperCase()}`);
    feedMode = "country";
    updateFeedModeUI();
    renderFeedList();
}

// ===== SELECT THREAT =====
function selectThreat(id) {
    const t = THREATS[id]; if (!t) return;
    activeTarget = id; activeCountry = null;
    map.setView(t.coords, 5);
    switchTab("dossier");
    document.getElementById("dossier-empty").classList.add("hidden");
    document.getElementById("dossier-content").classList.remove("hidden");
    document.getElementById("dossier-title").textContent = t.name.toUpperCase();
    document.getElementById("dossier-coords").textContent = `${t.coords[0].toFixed(4)}, ${t.coords[1].toFixed(4)}`;
    document.getElementById("dossier-status").textContent = t.status;
    const rb = document.getElementById("dossier-risk");
    if (t.severity === "CRITICAL" || t.severity === "HIGH") { rb.textContent = t.severity; rb.className = "risk-badge risk-high"; }
    else { rb.textContent = t.severity; rb.className = "risk-badge risk-medium"; }
    document.getElementById("dossier-severity").textContent = t.severity;
    document.getElementById("dossier-desc").textContent = t.desc;

    const kwMap = { suez: ["suez","canal","egypt"], panama: ["panama","canal","water"], rotterdam: ["rotterdam","port","cyber"], malacca: ["malacca","gps","jamming"], hormuz: ["hormuz","intercept","naval"] };
    const matches = globalFeedItems.filter(item => (kwMap[id] || [id]).some(k => item.headline.toLowerCase().includes(k)));
    renderRegionalNews(document.getElementById("regional-news-list"), matches);

    const risk = t.severity === "CRITICAL" ? 92 : t.severity === "HIGH" ? 78 : 55;
    updateThreatBar(risk);
    addSystemLog(`Threat locked: ${id.toUpperCase()} — ${t.status}`);
    feedMode = "global";
    updateFeedModeUI();
    renderFeedList();
}

function renderRegionalNews(list, matches) {
    list.innerHTML = "";
    if (matches.length > 0) {
        matches.slice(0, 15).forEach(item => {
            const li = document.createElement("li");
            if (item.link) {
                li.innerHTML = `<span class="feed-time">[${item.time}]</span> <a href="${esc(item.link)}" target="_blank" rel="noopener" style="color:var(--text-secondary);text-decoration:none;">${esc(item.headline)}</a>`;
            } else {
                li.innerHTML = `<span class="feed-time">[${item.time}]</span> ${esc(item.headline)}`;
            }
            list.appendChild(li);
        });
    } else {
        const li = document.createElement("li");
        li.textContent = "No matching intelligence in current feed cycle.";
        li.style.color = "var(--text-dim)";
        list.appendChild(li);
    }
}

// ===== THREAT LIST =====
function initThreatList() {
    const c = document.getElementById("threat-list");
    c.innerHTML = "";
    Object.entries(THREATS).forEach(([id, t]) => {
        const card = document.createElement("div");
        card.className = "threat-card";
        card.onclick = () => selectThreat(id);
        const bc = t.severity === "CRITICAL" ? "badge-critical" : t.severity === "HIGH" ? "badge-high" : t.severity === "MEDIUM" ? "badge-medium" : "badge-clear";
        card.innerHTML = `<div class="threat-info"><span class="threat-name">${t.name}</span><span class="threat-loc">${t.coords[0].toFixed(2)}, ${t.coords[1].toFixed(2)}</span></div><span class="threat-badge ${bc}">${t.severity}</span>`;
        c.appendChild(card);
    });
}

function updateThreatBar(pct) {
    const fill = document.getElementById("threat-bar-fill");
    const label = document.getElementById("threat-pct");
    fill.style.width = `${pct}%`;
    label.textContent = `${pct}%`;
    if (pct > 65) { label.style.color = "var(--red)"; fill.style.background = "var(--red)"; fill.style.boxShadow = "0 0 8px var(--red)"; }
    else if (pct > 40) { label.style.color = "var(--yellow)"; fill.style.background = "var(--yellow)"; fill.style.boxShadow = "0 0 8px var(--yellow)"; }
    else { label.style.color = "var(--green-bright)"; fill.style.background = "var(--green-bright)"; fill.style.boxShadow = "0 0 8px var(--green-bright)"; }
}

// ===== FEED FETCH & RENDER =====
async function fetchFeed() {
    try {
        const res = await fetch("/api/feed");
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const items = await res.json();
        const changed = globalFeedItems.length === 0 || (items.length > 0 && items[0].link !== globalFeedItems[0]?.link);
        globalFeedItems = items;
        renderFeedList();
        addSystemLog(`Feed refreshed: ${items.length} items loaded.`);
        if (changed && items.length > 0) {
            playSfx('notify');
        }
    } catch (err) {
        console.error("Feed error:", err);
        document.getElementById("feed-list").innerHTML = `<li class="feed-loading">Feed connection interrupted. Retrying...</li>`;
    }
}

function renderFeedList() {
    const list = document.getElementById("feed-list");
    let items = [...globalFeedItems];

    if (feedMode === "country" && activeCountry) {
        items = filterItemsByCountry(items, activeCountry);
    } else if (feedMode === "global") {
        // Hide regional news from the global feed unless explicitly requested by category filter
        if (selectedCategory === "all") {
             items = items.filter(i => i.category !== "regional");
        }
    }

    if (selectedCategory !== "all") {
        items = items.filter(i => i.category === selectedCategory);
    }

    list.innerHTML = "";
    document.getElementById("feed-count").textContent = `${items.length} items`;

    if (items.length === 0) {
        list.innerHTML = `<li class="feed-loading">${feedMode === "country" ? `No feed items matching "${activeCountry}".` : "No items in this category."}</li>`;
        return;
    }

    items.forEach((item, idx) => {
        const li = document.createElement("li");
        li.className = "feed-item";

        const hl = item.headline.toLowerCase();
        let cls = "feed-headline";
        if (/warning|drought|incident|critical|threat|alert/.test(hl)) cls = "feed-headline alert";
        if (/breach|attack|jamming|intercept|earthquake|seismic|missile|hack|ransomware|zero.day/.test(hl)) cls = "feed-headline critical";

        const cat = item.category || "politics";
        const srcClass = `src-${cat}`;

        // Headline: clicking opens the link, text acts as anchor
        const headline = item.link
            ? `<a href="${esc(item.link)}" target="_blank" rel="noopener">${esc(item.headline)}</a>`
            : esc(item.headline);

        const hasSummary = item.summary && item.summary.trim().length > 10;
        const expandId = `feed-expand-${idx}`;
        const summaryId = `feed-summary-${idx}`;

        // Build row — no + button, click row to toggle summary
        let rowHTML = `<div class="feed-item-row">`;
        rowHTML += `<div class="feed-item-main">`;
        rowHTML += `<span class="feed-time">[${item.time}]</span>`;
        rowHTML += `<span class="feed-source ${srcClass}">${esc(item.source)}</span>`;
        rowHTML += `<span class="${cls}">${headline}</span>`;
        rowHTML += `</div>`;
        rowHTML += `</div>`;

        // Summary section (hidden by default)
        if (hasSummary) {
            rowHTML += `<div class="feed-summary" id="${summaryId}">`;
            rowHTML += `<div class="feed-summary-text">${esc(item.summary)}</div>`;
            if (item.link) {
                rowHTML += `<a class="feed-open-link" href="${esc(item.link)}" target="_blank" rel="noopener">OPEN SOURCE ↗</a>`;
            }
            rowHTML += `</div>`;
        }

        li.innerHTML = rowHTML;
        list.appendChild(li);

        // Wire up row click → toggle summary (only if click is NOT on a link)
        if (hasSummary) {
            const row = li.querySelector('.feed-item-row');
            const summary = document.getElementById(summaryId);
            if (row && summary) {
                row.addEventListener('click', (e) => {
                    // Don't toggle if user clicked a headline link
                    if (e.target.tagName === 'A' || e.target.closest('a')) return;
                    summary.classList.toggle('open');
                });
            }
        }
    });
}

// ===== SYSTEM LOG =====
function addSystemLog(msg) {
    const now = new Date();
    const time = `${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}:${String(now.getSeconds()).padStart(2,'0')}`;
    const list = document.getElementById("feed-list");
    const first = list.firstChild;
    const li = document.createElement("li");
    li.style.borderLeft = "3px solid var(--cyan)";
    li.style.padding = "7px 10px";
    li.innerHTML = `<span class="feed-time">[${time}]</span><span class="feed-source src-system">SYS</span><span class="feed-headline" style="color: var(--cyan)">${esc(msg)}</span>`;
    if (first && !first.classList?.contains("feed-loading")) {
        list.insertBefore(li, first);
    } else {
        list.innerHTML = "";
        list.appendChild(li);
    }
}

// ===== SETTINGS =====
function initSettings() {
    const overlay = document.getElementById("settings-overlay");
    document.getElementById("settings-btn").addEventListener("click", () => { overlay.classList.remove("hidden"); loadCurrentSettings(); });
    document.getElementById("settings-close-btn").addEventListener("click", () => overlay.classList.add("hidden"));
    overlay.addEventListener("click", (e) => { if (e.target === overlay) overlay.classList.add("hidden"); });
    document.getElementById("settings-save-btn").addEventListener("click", saveSettings);
}

async function loadCurrentSettings() {
    try {
        const res = await fetch("/api/settings");
        const data = await res.json();
        document.getElementById("setting-base-url").value = data.base_url || "https://api.openai.com/v1";
        document.getElementById("setting-model").value = data.model || "gpt-4o-mini";
        document.getElementById("setting-api-key").value = "";
        const st = document.getElementById("key-status");
        if (data.api_key_set) { st.textContent = `Key: ${data.api_key_masked}`; st.className = "key-set"; }
        else { st.textContent = "No key configured"; st.className = "key-not-set"; }
    } catch (err) { console.error("Settings load error:", err); }
}

async function saveSettings() {
    const body = { base_url: document.getElementById("setting-base-url").value.trim(), model: document.getElementById("setting-model").value.trim(), api_key: document.getElementById("setting-api-key").value.trim() };
    try {
        const res = await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        if (res.ok) {
            const fb = document.getElementById("settings-feedback");
            fb.classList.remove("hidden");
            setTimeout(() => fb.classList.add("hidden"), 2000);
            loadCurrentSettings();
        }
    } catch (err) { console.error("Settings save error:", err); }
}

// ===== AI ANALYST =====
function initAI() {
    const input = document.getElementById("ai-input");
    const sendBtn = document.getElementById("ai-send-btn");
    sendBtn.addEventListener("click", sendAIMessage);
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") sendAIMessage(); });

    if (typeof marked !== 'undefined') {
        marked.setOptions({ breaks: true, gfm: true, headerIds: false, mangle: false });
    }
}

function renderMarkdown(text) {
    if (typeof marked !== 'undefined' && marked.parse) {
        try { return marked.parse(text); }
        catch (e) { console.error("Markdown parse error:", e); }
    }
    return esc(text)
        .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
        .replace(/\*(.*?)\*/g, '<em>$1</em>')
        .replace(/`(.*?)`/g, '<code>$1</code>')
        .replace(/\n/g, '<br>');
}

async function sendAIMessage() {
    const input = document.getElementById("ai-input");
    const msg = input.value.trim();
    if (!msg) return;
    input.value = "";
    const chatBox = document.getElementById("ai-chat-messages");

    // Add user message to DOM and history
    const userDiv = document.createElement("div");
    userDiv.className = "ai-msg user";
    userDiv.innerHTML = `<div class="ai-msg-content"><p>${esc(msg)}</p></div>`;
    chatBox.appendChild(userDiv);
    chatBox.scrollTop = chatBox.scrollHeight;

    // Thinking indicator
    const thinkDiv = document.createElement("div");
    thinkDiv.className = "ai-msg system";
    thinkDiv.innerHTML = `
        <div class="ai-thinking">
            <span class="ai-status-text">PROCESSING</span>
            <div class="ai-dots">
                <span class="ai-thinking-dot"></span>
                <span class="ai-thinking-dot"></span>
                <span class="ai-thinking-dot"></span>
            </div>
        </div>
    `;
    chatBox.appendChild(thinkDiv);
    chatBox.scrollTop = chatBox.scrollHeight;

    document.getElementById("ai-send-btn").disabled = true;
    aiChatHistory.push({ role: "user", content: msg });

    // Helper to extract icon from a status string
    function extractIcon(status) {
        const iconMatch = status.match(/^(\p{Emoji_Presentation}|\p{Extended_Pictographic})/u);
        if (iconMatch) return iconMatch[0];
        if (status.includes('SEARCH')) return '🔍';
        if (status.includes('FETCH')) return '🌐';
        if (status.includes('LIST')) return '📂';
        if (status.includes('READ')) return '📄';
        if (status.includes('MODIF')) return '✏️';
        if (status.includes('RSS') || status.includes('FEED')) return '⚙️';
        if (status.includes('RESTART')) return '🔄';
        return '⚡';
    }

    // Helper to add a tool action entry to DOM
    function addToolActionToDOM(status) {
        const icon = extractIcon(status);
        const actionDiv = document.createElement("div");
        actionDiv.className = "ai-msg tool-action";
        actionDiv.innerHTML = `<div class="ai-tool-action-row">
            <span class="tool-icon">${icon}</span>
            <span class="tool-label">${esc(status)}</span>
            <span class="tool-status">EXEC</span>
        </div>`;
        // Insert before the thinking div
        chatBox.insertBefore(actionDiv, thinkDiv);
        chatBox.scrollTop = chatBox.scrollHeight;
        return actionDiv;
    }

    let toolActionDivs = []; // Track for updating status to DONE

    try {
        const res = await fetch("/api/ai/chat", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ message: msg, history: aiChatHistory.filter(e => e.role !== 'tool_action').slice(-10) })
        });

        if (!res.ok) {
            const errText = await res.text();
            throw new Error(`Server error ${res.status}: ${errText}`);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let finalReply = "";
        let finalError = "";

        while (true) {
            const { value, done } = await reader.read();
            if (done) break;

            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop();

            for (const line of lines) {
                const trimmed = line.trim();
                if (!trimmed) continue;

                try {
                    const data = JSON.parse(trimmed);
                    if (data.status) {
                        // Update the thinking indicator text
                        const statusSpan = thinkDiv.querySelector(".ai-status-text");
                        if (statusSpan) statusSpan.textContent = data.status;

                        // Log status as a persistent tool action entry (skip generic "THINKING...")
                        if (data.status !== "THINKING...") {
                            // Mark previous action as DONE
                            if (toolActionDivs.length > 0) {
                                const prev = toolActionDivs[toolActionDivs.length - 1];
                                const prevStatus = prev.querySelector('.tool-status');
                                if (prevStatus) prevStatus.textContent = 'DONE';
                            }
                            const actionDiv = addToolActionToDOM(data.status);
                            toolActionDivs.push(actionDiv);
                            aiChatHistory.push({ role: "tool_action", content: data.status, icon: extractIcon(data.status) });
                        }
                    }
                    if (data.reply) finalReply = data.reply;
                    if (data.error) finalError = data.error;
                } catch (e) {
                    console.error("Error parsing NDJSON line:", trimmed, e);
                }
            }
        }

        // Flush remaining buffer
        if (buffer.trim()) {
            try {
                const data = JSON.parse(buffer.trim());
                if (data.status && data.status !== "THINKING...") {
                    if (toolActionDivs.length > 0) {
                        const prev = toolActionDivs[toolActionDivs.length - 1];
                        const prevStatus = prev.querySelector('.tool-status');
                        if (prevStatus) prevStatus.textContent = 'DONE';
                    }
                    const actionDiv = addToolActionToDOM(data.status);
                    toolActionDivs.push(actionDiv);
                    aiChatHistory.push({ role: "tool_action", content: data.status, icon: extractIcon(data.status) });
                }
                if (data.reply) finalReply = data.reply;
                if (data.error) finalError = data.error;
            } catch (e) {}
        }

        // Mark all remaining actions as DONE
        for (const ad of toolActionDivs) {
            const st = ad.querySelector('.tool-status');
            if (st) st.textContent = 'DONE';
        }

        chatBox.removeChild(thinkDiv);
        const replyDiv = document.createElement("div");

        if (finalError) {
            replyDiv.className = "ai-msg error";
            replyDiv.innerHTML = `<div class="ai-msg-content"><p>${esc(finalError)}</p></div>`;
        } else if (finalReply) {
            replyDiv.className = "ai-msg assistant";
            replyDiv.innerHTML = `<div class="ai-msg-content">${renderMarkdown(finalReply)}</div>`;
            aiChatHistory.push({ role: "assistant", content: finalReply });
        } else {
            replyDiv.className = "ai-msg error";
            replyDiv.innerHTML = `<div class="ai-msg-content"><p>Empty response from agent.</p></div>`;
        }

        chatBox.appendChild(replyDiv);
    } catch (err) {
        // Mark all remaining actions as DONE
        for (const ad of toolActionDivs) {
            const st = ad.querySelector('.tool-status');
            if (st) st.textContent = 'DONE';
        }
        try { chatBox.removeChild(thinkDiv); } catch(e) {}
        const errDiv = document.createElement("div");
        errDiv.className = "ai-msg error";
        errDiv.innerHTML = `<div class="ai-msg-content"><p>Connection failed: ${esc(err.message)}</p></div>`;
        chatBox.appendChild(errDiv);
    }

    // Save session
    saveSessions();

    document.getElementById("ai-send-btn").disabled = false;
    chatBox.scrollTop = chatBox.scrollHeight;
}

// ===== COMMANDS =====

// ===== HELPERS =====
function esc(str) { const d = document.createElement('div'); d.textContent = str; return d.innerHTML; }
function hashStr(s) { let h = 0; for (let i = 0; i < s.length; i++) h = s.charCodeAt(i) + ((h << 5) - h); return h; }

// ===== AUTO UPDATE LOGIC =====
document.addEventListener("DOMContentLoaded", () => {
    const updateOverlay = document.getElementById("update-overlay");
    const updateCloseBtn = document.getElementById("update-close-btn");
    const updateNowBtn = document.getElementById("update-now-btn");
    const updateStatus = document.getElementById("update-status");
    const updateFeedback = document.getElementById("update-feedback");

    // Check for updates on startup
    async function checkForUpdates() {
        try {
            const res = await fetch("/api/check-update");
            if (res.ok) {
                const data = await res.json();
                if (data.update_available) {
                    updateStatus.textContent = `${data.commits_behind} commit(s) behind origin/main.`;
                    updateOverlay.classList.remove("hidden");
                }
            }
        } catch (e) {
            console.error("Failed to check for updates:", e);
        }
    }

    if(updateCloseBtn) {
        updateCloseBtn.addEventListener("click", () => {
            updateOverlay.classList.add("hidden");
        });
    }

    if(updateNowBtn) {
        updateNowBtn.addEventListener("click", async () => {
            updateNowBtn.disabled = true;
            updateNowBtn.textContent = "Updating...";
            updateFeedback.classList.remove("hidden", "error");
            updateFeedback.textContent = "Pulling latest changes and restarting server...";

            try {
                const res = await fetch("/api/do-update", { method: "POST" });
                const data = await res.json();

                if (res.ok && data.success) {
                    updateFeedback.textContent = "Update complete! Reloading in 3 seconds...";
                    setTimeout(() => {
                        window.location.reload();
                    }, 3000);
                } else {
                    throw new Error(data.error || "Update failed.");
                }
            } catch (e) {
                updateFeedback.classList.add("error");
                updateFeedback.textContent = `Error: ${e.message}`;
                updateNowBtn.disabled = false;
                updateNowBtn.textContent = "Try Again";
            }
        });
    }

    // Give the server a tiny bit of time to start up before checking
    setTimeout(checkForUpdates, 2000);
});

async function runBackgroundCountryScan(countryName) {
    const prompt = `Please find the latest RSS feed for news in ${countryName}. If you find a good one, add it to the regional category using workspace_manage_rss.`;

    showNotification(`Scan began for ${countryName}...`, "info", true);

    let addedFeeds = 0;
    try {
        const res = await fetch("/api/ai/chat", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ message: prompt, history: [] }) // Empty history for isolated background task
        });

        if (!res.ok) {
            throw new Error(`Server error ${res.status}`);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
            const { value, done } = await reader.read();
            if (done) break;

            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop();

            for (const line of lines) {
                const trimmed = line.trim();
                if (!trimmed) continue;

                try {
                    const data = JSON.parse(trimmed);
                    if (data.status) {
                        // Check if a tool call was to add a feed
                        if (data.status.includes("Adding RSS feed")) {
                            addedFeeds++;
                        }
                    }
                } catch (e) {}
            }
        }

        // Remove the persistent scan notification by simulating close on first info notification that says 'Scan began'
        const notifs = document.querySelectorAll('.sys-notification.info .notif-content');
        notifs.forEach(n => {
            if (n.textContent.includes(`Scan began for ${countryName}`)) {
                n.closest('.sys-notification').querySelector('.notif-close').click();
            }
        });

        if (addedFeeds > 0) {
            showNotification(`Found ${addedFeeds} feed(s) for ${countryName}. Server restarting & loading...`, "success");
            // Automatically refresh feeds after a short delay
            setTimeout(fetchFeed, 2000);
        } else {
            const customContent = `
                <div class="notif-content">
                    <div>No feeds found for ${countryName}.</div>
                    <button class="ai-scan-btn" onclick="openAIForTopic('${countryName}')">
                        ⚡ AI Scan Topic
                    </button>
                </div>
            `;
            showNotification("", "warning", true, customContent);
        }

    } catch (e) {
        console.error("Background scan error:", e);
        showNotification(`Error scanning for ${countryName} feeds.`, "error");
    }
}

function openAIForTopic(topic) {
    const aiInput = document.getElementById("ai-input");
    if (aiInput) {
        aiInput.value = `Can you do a deep search for news RSS feeds regarding ${topic}?`;
        switchTab("ai");
        sendAIMessage();
    }
}


// ===== THEME MANAGEMENT =====
function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
}

// ===== LIVE NEWS MANAGEMENT =====
const livenewsBtn = document.getElementById("live-news-btn");
const livenewsOverlay = document.getElementById("livenews-overlay");
const livenewsCloseBtn = document.getElementById("livenews-close-btn");
const livenewsCountry = document.getElementById("livenews-country");
const livenewsList = document.getElementById("livenews-list");

if (livenewsBtn) livenewsBtn.addEventListener("click", () => {
    livenewsOverlay.classList.remove("hidden");
    loadLiveNews();
});
if (livenewsCloseBtn) livenewsCloseBtn.addEventListener("click", () => livenewsOverlay.classList.add("hidden"));
if (livenewsOverlay) livenewsOverlay.addEventListener("click", (e) => {
    if (e.target === livenewsOverlay) livenewsOverlay.classList.add("hidden");
});
if (livenewsCountry) livenewsCountry.addEventListener("change", () => loadLiveNews());

async function loadLiveNews() {
    if (!livenewsList) return;
    livenewsList.innerHTML = "Loading...";
    const country = livenewsCountry ? livenewsCountry.value : "";
    try {
        const res = await fetch(`/api/live-channels?country=${country}`);
        const channels = await res.json();

        if (channels.length === 0) {
            livenewsList.innerHTML = "<div>No channels found for this region.</div>";
            return;
        }

        let html = "";
        channels.forEach(ch => {
            html += `
                <div class="livenews-item">
                    <div>
                        <h4>${ch.name}</h4>
                        <span>${ch.country}</span>
                    </div>
                    <a href="${ch.url}" target="_blank">Watch Live</a>
                </div>
            `;
        });
        livenewsList.innerHTML = html;
    } catch (e) {
        livenewsList.innerHTML = "<div>Error loading channels.</div>";
    }
}

// Intercept original setting handlers
const originalInitSettings = window.initSettings;

document.addEventListener("DOMContentLoaded", () => {
    const origFetchSettings = fetchSettings;
    window.fetchSettings = async function() {
        await origFetchSettings();
        fetch("/api/settings").then(r => r.json()).then(data => {
            const themeInput = document.getElementById("setting-theme");
            if (themeInput && data.theme) {
                themeInput.value = data.theme;
                applyTheme(data.theme);
            } else {
                applyTheme('dark-green');
            }
        });
    };

    const ssb = document.getElementById("settings-save-btn");
    if(ssb) {
        const oldClick = ssb.onclick;
        ssb.addEventListener("click", async (e) => {
            const theme = document.getElementById("setting-theme").value;
            applyTheme(theme);

            try {
                await fetch("/api/settings", {
                    method: "POST",
                    headers: {"Content-Type": "application/json"},
                    body: JSON.stringify({ theme: theme })
                });
            } catch (err) {}
        });
    }

    fetch("/api/settings").then(r => r.json()).then(data => {
        if (data.theme) {
            applyTheme(data.theme);
            const themeInput = document.getElementById("setting-theme");
            if(themeInput) themeInput.value = data.theme;
        } else {
            applyTheme('dark-green');
        }
    });
});
