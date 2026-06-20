// ── State ──
// We track the current mood/time selection and which movie IDs we've already
// shown this session, so "spin again" doesn't repeat them.
let selectedMood = null;
let selectedTime = null;
let shownIds = [];   // grows with each spin; reset when mood/time changes

// ── DOM references ──
const suggestBtn   = document.getElementById("suggest-btn");
const spinBtn      = document.getElementById("spin-btn");
const resultsEl    = document.getElementById("results");
const cardsEl      = document.getElementById("movie-cards");
const loadingEl    = document.getElementById("loading");
const errorEl      = document.getElementById("error");

// ── Mood button clicks ──
document.querySelectorAll(".mood-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    // Deselect all mood buttons, then mark this one active
    document.querySelectorAll(".mood-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    selectedMood = btn.dataset.mood;
    shownIds = [];           // reset history when mood changes
    updateSuggestButton();
  });
});

// ── Time button clicks ──
document.querySelectorAll(".time-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".time-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    selectedTime = btn.dataset.time;
    shownIds = [];           // reset history when time limit changes
    updateSuggestButton();
  });
});

// Enable the "Pick Something" button only when both mood and time are chosen
function updateSuggestButton() {
  suggestBtn.disabled = !(selectedMood && selectedTime);
}

// ── Fetch suggestions from our Express server ──
async function fetchSuggestions() {
  // Show loading state, hide everything else
  loadingEl.classList.remove("hidden");
  resultsEl.classList.add("hidden");
  errorEl.classList.add("hidden");

  try {
    // POST to our own server (not TMDB directly — the key lives on the server)
    const response = await fetch("/api/suggest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mood: selectedMood,
        maxMinutes: selectedTime,
        exclude: shownIds,    // tell the server which movies to skip
      }),
    });

    const data = await response.json();

    if (!data.movies || data.movies.length === 0) {
      errorEl.textContent = "No movies found — try a different mood or time limit.";
      errorEl.classList.remove("hidden");
      return;
    }

    // Add new IDs to our "already shown" list
    shownIds.push(...data.movies.map((m) => m.id));

    renderCards(data.movies);

  } catch (err) {
    console.error(err);
    errorEl.classList.remove("hidden");
  } finally {
    // Always hide the loading indicator when done (success or failure)
    loadingEl.classList.add("hidden");
  }
}

// ── Build the movie card HTML ──
function renderCards(movies) {
  cardsEl.innerHTML = "";  // clear previous results

  movies.forEach((movie) => {
    const card = document.createElement("div");
    card.className = "card";

    // Format runtime: 124 → "2h 4m"
    const runtime = movie.runtime
      ? `${Math.floor(movie.runtime / 60)}h ${movie.runtime % 60}m`
      : "Runtime unknown";

    // Use a grey placeholder if TMDB has no poster for this movie
    const posterSrc = movie.poster || "https://via.placeholder.com/500x750?text=No+Poster";

    card.innerHTML = `
      <img src="${posterSrc}" alt="Poster for ${escapeHtml(movie.title)}" loading="lazy" />
      <div class="card-body">
        <div class="card-title">${escapeHtml(movie.title)}</div>
        <div class="card-meta">${movie.year ?? ""} · ${runtime}</div>
        <div class="card-overview">${escapeHtml(movie.overview)}</div>
        <div class="card-rating">★ ${movie.rating}</div>
      </div>
    `;

    cardsEl.appendChild(card);
  });

  resultsEl.classList.remove("hidden");
}

// ── Escape user-facing strings to prevent XSS ──
// TMDB data is generally safe, but this is good defensive practice.
function escapeHtml(str) {
  if (!str) return "";
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// ── Button event listeners ──
suggestBtn.addEventListener("click", fetchSuggestions);
spinBtn.addEventListener("click", fetchSuggestions);  // same logic, just different trigger
