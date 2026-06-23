// ── Persistent state (survives page reload) ──
// seenIds: Set of movie IDs the user has opened (stored as JSON array)
// watchlist: array of movie objects the user has saved
const seenIds   = new Set(JSON.parse(localStorage.getItem("seenIds")   || "[]"));
const watchlist = JSON.parse(localStorage.getItem("watchlist") || "[]");

function saveSeenIds()  { localStorage.setItem("seenIds",   JSON.stringify([...seenIds])); }
function saveWatchlist(){ localStorage.setItem("watchlist", JSON.stringify(watchlist)); }

// ── Session state (resets on page load) ──
let selectedMood    = null;
let selectedFormat  = "movie";   // pre-selected default
let selectedTime    = "any";     // pre-selected: "No limit" is active in HTML
let selectedQuality = 6.5;       // well-rated only by default
let selectedCert    = null;      // null = any content rating
let selectedEra     = "any";
let selectedLang    = null;      // null = any language

// IDs shown this session — Spin Again excludes these so results stay fresh
let shownThisSession = [];

// Track which movie is currently open in the detail overlay
let currentDetailMovie = null;

// ── DOM references ──
const suggestBtn        = document.getElementById("suggest-btn");
const spinBtn           = document.getElementById("spin-btn");
const resultsEl         = document.getElementById("results");
const cardsEl           = document.getElementById("movie-cards");
const featuredCardWrap  = document.getElementById("featured-card");
const morePicks         = document.getElementById("more-picks");
const loadingEl         = document.getElementById("loading");
const errorEl           = document.getElementById("error");
const filtersToggle     = document.getElementById("filters-toggle");
const advancedFilters   = document.getElementById("advanced-filters");
const detailOverlay     = document.getElementById("detail-overlay");
const detailContent     = document.getElementById("detail-content");
const detailClose       = document.getElementById("detail-close");
const detailBackdrop    = document.getElementById("detail-backdrop");
const detailSpin        = document.getElementById("detail-spin");
const detailSave        = document.getElementById("detail-save");
const watchlistToggle   = document.getElementById("watchlist-toggle");
const watchlistSection  = document.getElementById("watchlist-section");
const watchlistCards    = document.getElementById("watchlist-cards");
const watchlistCount    = document.getElementById("watchlist-count");
const clearWatchlistBtn = document.getElementById("clear-watchlist-btn");

// ── Generic pill group wiring ──
// containerSelector: CSS selector for the wrapper element
// onSelect: callback receiving the clicked button's dataset
// itemClass: CSS class to look for inside the container (default "pill")
function wirePillGroup(containerSelector, onSelect, itemClass = "pill") {
  document.querySelectorAll(`${containerSelector} .${itemClass}`).forEach((btn) => {
    btn.addEventListener("click", () => {
      // Remove active from all siblings, then mark the clicked one
      document.querySelectorAll(`${containerSelector} .${itemClass}`)
              .forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      onSelect(btn.dataset);
    });
  });
}

// Mood cards use class "mood-card" instead of "pill"
wirePillGroup("#mood-grid",       (d) => { selectedMood    = d.mood;                shownThisSession = []; updateCTA(); }, "mood-card");
wirePillGroup("#format-buttons",  (d) => { selectedFormat  = d.format;              shownThisSession = []; });
wirePillGroup("#time-buttons",    (d) => { selectedTime    = d.time;                shownThisSession = []; updateCTA(); });
wirePillGroup("#quality-buttons", (d) => { selectedQuality = parseFloat(d.quality); });
wirePillGroup("#cert-buttons",    (d) => { selectedCert    = d.cert === "null" ? null : d.cert; });
wirePillGroup("#era-buttons",     (d) => { selectedEra     = d.era; });
wirePillGroup("#lang-buttons",    (d) => { selectedLang    = d.lang === "null" ? null : d.lang; });

// ── CTA state ──
// Time defaults to "any", so only a mood selection is required to enable the button
function updateCTA() {
  const ready = !!selectedMood;
  suggestBtn.disabled = !ready;

  const textEl  = suggestBtn.querySelector(".cta-text");
  const arrowEl = suggestBtn.querySelector(".cta-arrow");

  if (ready) {
    textEl.textContent   = "Find My Perfect Pick";
    arrowEl.style.opacity = "1";
  } else {
    textEl.textContent   = "Select a mood to continue";
    arrowEl.style.opacity = "0";
  }
}

// ── Advanced filters toggle ──
filtersToggle.addEventListener("click", () => {
  const open = filtersToggle.getAttribute("aria-expanded") === "true";
  filtersToggle.setAttribute("aria-expanded", String(!open));
  advancedFilters.classList.toggle("hidden", open);
});

// ── Shimmer skeleton shown while fetching ──
// Mirrors the layout of the actual results (featured + 2 scroll cards)
function showSkeletons() {
  loadingEl.innerHTML = `
    <div class="skeleton-featured"></div>
    <div class="skeleton-row">
      ${[0, 1].map(() => `
        <div class="skeleton-card">
          <div class="skeleton-poster"></div>
          <div class="skeleton-body">
            <div class="skeleton-line wide"></div>
            <div class="skeleton-line narrow"></div>
          </div>
        </div>`).join("")}
    </div>`;
  loadingEl.classList.remove("hidden");
}

// ── Mood-specific contextual messages ── (makes results feel personalized)
const moodMessages = {
  light:    "Great choice for a fun night 😄",
  thriller: "Edge-of-your-seat picks tonight 😱",
  comfort:  "Perfect for a cozy evening 🫂",
  scifi:    "From galaxies far, far away 🚀",
  action:   "High-octane picks for tonight 💥",
};

// ── Fetch suggestions from our Express server ──
async function fetchSuggestions() {
  showSkeletons();
  resultsEl.classList.add("hidden");
  errorEl.classList.add("hidden");

  try {
    const response = await fetch("/api/suggest", {
      method:  "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mood:       selectedMood,
        maxMinutes: selectedTime,
        exclude:    shownThisSession,
        format:     selectedFormat,
        minRating:  selectedQuality,
        maxCert:    selectedCert,
        era:        selectedEra,
        language:   selectedLang,
      }),
    });

    const data = await response.json();

    if (!data.movies || data.movies.length === 0) {
      showError("No results — try loosening your filters or spinning again.");
      return;
    }

    // Track everything shown this session so Spin Again avoids repeats
    shownThisSession.push(...data.movies.map((m) => m.id));

    // First result → large featured card
    const [featured, ...rest] = data.movies;
    renderFeaturedCard(featured);

    // Remaining results → compact horizontal scroll row
    if (rest.length > 0) {
      renderCards(rest, cardsEl);
      morePicks.classList.remove("hidden");
    } else {
      morePicks.classList.add("hidden");
    }

    // Personalized eyebrow label above the results title
    document.getElementById("results-label").textContent =
      moodMessages[selectedMood] || "Based on your mood";

    resultsEl.classList.remove("hidden");

    // Smooth-scroll to results after a brief paint delay
    setTimeout(() => {
      resultsEl.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 120);

  } catch (err) {
    console.error(err);
    showError("Something went wrong. Is the server running?");
  } finally {
    loadingEl.classList.add("hidden");
  }
}

// ── Render the large featured card (first result) ──
function renderFeaturedCard(movie) {
  const runtime = movie.runtime
    ? `${Math.floor(movie.runtime / 60)}h ${movie.runtime % 60}m`
    : "";

  // Backdrop fills the card background; falls back to a plain surface color
  const backdropStyle = movie.backdrop
    ? `background-image: url('${movie.backdrop}')`
    : "";

  const posterHtml = movie.poster
    ? `<img src="${movie.poster}" alt="${escapeHtml(movie.title)}" loading="lazy" />`
    : `<div style="width:100%;height:100%;background:var(--surface-3);display:flex;align-items:center;justify-content:center;font-size:2.5rem;">🎬</div>`;

  featuredCardWrap.innerHTML = `
    <div class="featured-card${seenIds.has(movie.id) ? " seen" : ""}" data-id="${movie.id}">
      <div class="featured-backdrop" style="${backdropStyle}"></div>
      <div class="featured-content">
        <div class="featured-poster">${posterHtml}</div>
        <div class="featured-info">
          <div class="featured-badge">Best Pick Tonight</div>
          <h3 class="featured-title">${escapeHtml(movie.title)}</h3>
          <div class="featured-meta">
            ${movie.rating ? `<span class="featured-rating">★ ${movie.rating}</span><span class="featured-dot">·</span>` : ""}
            <span>${movie.year ?? ""}</span>
            ${runtime ? `<span class="featured-dot">·</span><span>${runtime}</span>` : ""}
            ${movie.format === "tv" ? `<span class="featured-dot">·</span><span style="color:var(--text-3)">TV Series</span>` : ""}
          </div>
          <p class="featured-overview">${escapeHtml(movie.overview || "")}</p>
          <div class="featured-cta">See full details →</div>
        </div>
      </div>
    </div>`;

  // Open detail overlay when the featured card is clicked
  featuredCardWrap.querySelector(".featured-card")
    .addEventListener("click", () => openDetail(movie));
}

// ── Render compact cards into a given container ──
// Used for the "More picks" scroll row and the watchlist panel
function renderCards(movies, container) {
  container.innerHTML = "";

  movies.forEach((movie, index) => {
    const card = document.createElement("div");
    card.className = "card" + (seenIds.has(movie.id) ? " seen" : "");
    card.dataset.id     = movie.id;
    card.dataset.format = movie.format || "movie";

    const runtime = movie.runtime
      ? `${Math.floor(movie.runtime / 60)}h ${movie.runtime % 60}m`
      : "";

    card.innerHTML = `
      <div class="poster-wrap">
        ${movie.poster
          ? `<img src="${movie.poster}" alt="${escapeHtml(movie.title)}" loading="lazy" />`
          : `<div style="aspect-ratio:2/3;background:var(--surface-2)"></div>`}
        ${movie.rating ? `<div class="rating-badge">★ ${movie.rating}</div>` : ""}
        ${movie.format === "tv" ? '<span class="card-format-badge">TV</span>' : ""}
      </div>
      <div class="card-body">
        <div class="card-title">${escapeHtml(movie.title)}</div>
        <div class="card-meta">${movie.year ?? ""}${runtime ? " · " + runtime : ""}</div>
      </div>`;

    card.addEventListener("click", () => openDetail(movie));
    container.appendChild(card);
  });
}

// ── Detail overlay ──
async function openDetail(movie) {
  currentDetailMovie = movie;
  detailOverlay.classList.remove("hidden");
  document.body.style.overflow = "hidden"; // prevent background scroll while sheet is open

  updateSaveButton();

  // Show a placeholder while the full detail is loading
  detailContent.innerHTML = `<p style="color:var(--text-3);font-size:0.9rem;padding:2rem 0">Loading…</p>`;

  try {
    const fmt = movie.format || "movie";
    const res = await fetch(`/api/detail/${fmt}/${movie.id}`);
    const d   = await res.json();

    const runtime = d.runtime
      ? `${Math.floor(d.runtime / 60)}h ${d.runtime % 60}m`
      : "Runtime unknown";

    const genreTags = (d.genres || [])
      .map((g) => `<span class="genre-tag">${escapeHtml(g)}</span>`)
      .join("");

    const castItems = (d.cast || []).map((p) => `
      <div class="cast-item">
        <img src="${p.photo || "https://via.placeholder.com/56x56?text=?"}"
             alt="${escapeHtml(p.name)}" />
        <div class="cast-name">${escapeHtml(p.name)}</div>
        <div class="cast-char">${escapeHtml(p.character || "")}</div>
      </div>`).join("");

    detailContent.innerHTML = `
      ${d.backdrop ? `<img class="detail-backdrop-img" src="${d.backdrop}" alt="" />` : ""}
      <div class="detail-title">${escapeHtml(d.title)}</div>
      <div class="detail-meta">${d.year} · ${runtime} · ★ ${d.rating}</div>
      ${d.tagline ? `<div class="detail-tagline">"${escapeHtml(d.tagline)}"</div>` : ""}
      <div class="detail-overview">${escapeHtml(d.overview)}</div>
      ${genreTags ? `<div class="detail-genres">${genreTags}</div>` : ""}
      ${castItems ? `<div class="cast-section-label">Cast</div><div class="cast-row">${castItems}</div>` : ""}`;

    // Mark as seen and update all visible instances of this card
    seenIds.add(movie.id);
    saveSeenIds();
    document.querySelectorAll(`[data-id="${movie.id}"]`)
            .forEach((el) => el.classList.add("seen"));

  } catch (err) {
    detailContent.innerHTML = `<p style="color:var(--accent)">Failed to load details.</p>`;
  }
}

function closeDetail() {
  // Animate the sheet back down before hiding
  const sheet = document.querySelector(".detail-sheet");
  if (sheet) {
    sheet.style.animation = "sheetDown 280ms cubic-bezier(0.32, 0.72, 0, 1) forwards";
    setTimeout(() => {
      detailOverlay.classList.add("hidden");
      sheet.style.animation = "";
      document.body.style.overflow = "";
      currentDetailMovie = null;
    }, 280);
  } else {
    detailOverlay.classList.add("hidden");
    document.body.style.overflow = "";
    currentDetailMovie = null;
  }
}

detailClose.addEventListener("click", closeDetail);
detailBackdrop.addEventListener("click", closeDetail);

// "Not this one" — close the overlay and immediately fetch fresh suggestions
detailSpin.addEventListener("click", () => {
  closeDetail();
  setTimeout(fetchSuggestions, 300); // wait for close animation
});

// ── Save to watchlist ──
function updateSaveButton() {
  if (!currentDetailMovie) return;
  const isSaved = watchlist.some((m) => m.id === currentDetailMovie.id);
  detailSave.textContent = isSaved ? "★ Saved" : "⭐ Save to watchlist";
  detailSave.classList.toggle("saved", isSaved);
}

detailSave.addEventListener("click", () => {
  if (!currentDetailMovie) return;
  const idx = watchlist.findIndex((m) => m.id === currentDetailMovie.id);
  if (idx === -1) {
    watchlist.push(currentDetailMovie);
  } else {
    watchlist.splice(idx, 1);
  }
  saveWatchlist();
  updateSaveButton();
  updateWatchlistToggle();
});

// ── Watchlist panel ──
function updateWatchlistToggle() {
  watchlistCount.textContent = watchlist.length;
  // Show the nav watchlist button only when there's something saved
  watchlistToggle.classList.toggle("hidden", watchlist.length === 0);
}

watchlistToggle.addEventListener("click", () => {
  const isOpen = !watchlistSection.classList.contains("hidden");
  if (isOpen) {
    watchlistSection.classList.add("hidden");
  } else {
    renderCards(watchlist, watchlistCards);
    watchlistSection.classList.remove("hidden");
    watchlistSection.scrollIntoView({ behavior: "smooth" });
  }
});

clearWatchlistBtn.addEventListener("click", () => {
  watchlist.length = 0;
  saveWatchlist();
  updateWatchlistToggle();
  watchlistSection.classList.add("hidden");
});

// ── Button wiring ──
suggestBtn.addEventListener("click", fetchSuggestions);
spinBtn.addEventListener("click", fetchSuggestions);

// ── Utilities ──
function showError(msg) {
  errorEl.textContent = msg;
  errorEl.classList.remove("hidden");
  loadingEl.classList.add("hidden");
}

// Prevent XSS when inserting user-facing strings into innerHTML
function escapeHtml(str) {
  if (!str) return "";
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// ── Init ──
updateCTA();
updateWatchlistToggle();
