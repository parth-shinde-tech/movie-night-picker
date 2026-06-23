require("dotenv").config();

const express = require("express");
const fetch = require("node-fetch");

const app = express();
const PORT = 3000;

app.use(express.static("public"));
app.use(express.json());

// ── Mood → genre IDs ──
// TMDB uses numeric genre IDs. Movies and TV share most IDs but not all.
const MOOD_GENRES = {
  light:    [35, 16],    // Comedy, Animation
  thriller: [53, 80],    // Thriller, Crime
  comfort:  [18, 10749], // Drama, Romance
  scifi:    [878],       // Science Fiction
  action:   [28, 12],   // Action, Adventure
};

// TV genre IDs differ slightly from movies for some categories
const MOOD_GENRES_TV = {
  light:    [35, 16],    // Comedy, Animation
  thriller: [9648, 80],  // Mystery, Crime
  comfort:  [18, 10749], // Drama, Romance
  scifi:    [10765],     // Sci-Fi & Fantasy (TV-specific ID)
  action:   [10759],     // Action & Adventure (TV-specific ID)
};

// US content certification ordering — used to filter "up to" a rating
const CERT_ORDER = ["G", "PG", "PG-13", "R", "NC-17"];

// ── POST /api/suggest ──
// Accepts: mood, maxMinutes, exclude[], format, minRating, maxCert, era, language, context
app.post("/api/suggest", async (req, res) => {
  const {
    mood,
    maxMinutes,
    exclude    = [],
    format     = "movie",   // "movie" | "tv" | "either"
    minRating  = 6.5,       // quality floor
    maxCert    = null,      // e.g. "PG-13" — null means no ceiling
    era        = "any",     // "new" (2015+) | "classic" (pre-2000) | "any"
    language   = null,      // ISO 639-1 code e.g. "en", "ko", "hi" — null = any
  } = req.body;

  const ratingFloor = minRating;

  // When format is "either" we do both calls and merge results
  const formats = format === "either" ? ["movie", "tv"] : [format];

  try {
    const allResults = await Promise.all(
      formats.map((fmt) => fetchFromTMDB(fmt, {
        mood, maxMinutes, exclude, minRating: ratingFloor,
        maxCert, era, language,
      }))
    );

    // Flatten and de-duplicate by id
    const merged = allResults.flat();
    const seen = new Set();
    const deduped = merged.filter((m) => {
      if (seen.has(m.id)) return false;
      seen.add(m.id);
      return true;
    });

    const filtered = deduped.filter((m) => !exclude.includes(m.id));
    const picked = shuffleAndPick(filtered, 3);

    // Fetch full details (runtime, genres list) for each picked title
    const movies = await Promise.all(picked.map((m) => fetchDetails(m, format)));

    res.json({ movies });
  } catch (err) {
    console.error("TMDB fetch error:", err);
    res.status(500).json({ error: "Failed to fetch from TMDB" });
  }
});

// ── GET /api/detail/:format/:id ──
// Returns full detail + cast for the tap-to-detail overlay
app.get("/api/detail/:format/:id", async (req, res) => {
  const { format, id } = req.params;
  const endpoint = format === "tv" ? "tv" : "movie";

  try {
    const [detailRes, creditsRes] = await Promise.all([
      tmdbFetch(`/${endpoint}/${id}`),
      tmdbFetch(`/${endpoint}/${id}/credits`),
    ]);

    const cast = (creditsRes.cast || [])
      .slice(0, 6)
      .map((p) => ({
        name: p.name,
        character: p.character,
        photo: p.profile_path
          ? `https://image.tmdb.org/t/p/w185${p.profile_path}`
          : null,
      }));

    const genres = (detailRes.genres || []).map((g) => g.name);

    res.json({
      id: detailRes.id,
      title: detailRes.title || detailRes.name,
      overview: detailRes.overview,
      rating: detailRes.vote_average?.toFixed(1),
      runtime: detailRes.runtime || detailRes.episode_run_time?.[0] || null,
      year: (detailRes.release_date || detailRes.first_air_date || "").slice(0, 4),
      poster: detailRes.poster_path
        ? `https://image.tmdb.org/t/p/w500${detailRes.poster_path}`
        : null,
      backdrop: detailRes.backdrop_path
        ? `https://image.tmdb.org/t/p/w780${detailRes.backdrop_path}`
        : null,
      genres,
      cast,
      tagline: detailRes.tagline || null,
    });
  } catch (err) {
    console.error("Detail fetch error:", err);
    res.status(500).json({ error: "Failed to fetch details" });
  }
});

// ── Helpers ──

// Make an authenticated GET request to TMDB
async function tmdbFetch(path, params = {}) {
  const url = new URL(`https://api.themoviedb.org/3${path}`);
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
  const res = await fetch(url.toString(), {
    headers: {
      Authorization: `Bearer ${process.env.TMDB_TOKEN}`,
      "Content-Type": "application/json",
    },
  });
  return res.json();
}

// Discover titles from TMDB for a given format and filter set
async function fetchFromTMDB(fmt, { mood, maxMinutes, minRating, maxCert, era, language }) {
  const genreMap = fmt === "tv" ? MOOD_GENRES_TV : MOOD_GENRES;
  const genreIds = genreMap[mood] || [];
  const endpoint = fmt === "tv" ? "/discover/tv" : "/discover/movie";

  const params = {
    sort_by: "popularity.desc",
    "vote_count.gte": 100,
    "vote_average.gte": minRating,
    page: Math.floor(Math.random() * 5) + 1,
  };

  if (genreIds.length) params.with_genres = genreIds.join(",");

  // Runtime filter (movies only — TV runtimes work differently)
  if (fmt === "movie" && maxMinutes && maxMinutes !== "any") {
    params["with_runtime.lte"] = maxMinutes;
  }

  // Content certification ceiling (US ratings, movies only)
  if (fmt === "movie" && maxCert && CERT_ORDER.includes(maxCert)) {
    params.certification_country = "US";
    params["certification.lte"] = maxCert;
  }

  // Era filter
  if (era === "new") {
    params[fmt === "tv" ? "first_air_date.gte" : "primary_release_date.gte"] = "2015-01-01";
  } else if (era === "classic") {
    params[fmt === "tv" ? "first_air_date.lte" : "primary_release_date.lte"] = "1999-12-31";
  }

  // Language filter — ISO 639-1 code
  if (language) params.with_original_language = language;

  const data = await tmdbFetch(endpoint, params);
  return data.results || [];
}

// Fetch full details for a single title (to get runtime + genre names)
async function fetchDetails(movie, format) {
  const isTV = format === "tv";
  const endpoint = isTV ? "tv" : "movie";
  const detail = await tmdbFetch(`/${endpoint}/${movie.id}`);

  return {
    id: movie.id,
    title: movie.title || movie.name,
    overview: movie.overview,
    rating: movie.vote_average?.toFixed(1),
    runtime: detail.runtime || detail.episode_run_time?.[0] || null,
    poster: movie.poster_path
      ? `https://image.tmdb.org/t/p/w500${movie.poster_path}`
      : null,
    // Backdrop used for the large featured card in the redesigned UI
    backdrop: detail.backdrop_path
      ? `https://image.tmdb.org/t/p/w1280${detail.backdrop_path}`
      : null,
    year: (movie.release_date || movie.first_air_date || "").slice(0, 4),
    format: isTV ? "tv" : "movie",
  };
}

function shuffleAndPick(arr, n) {
  return [...arr].sort(() => Math.random() - 0.5).slice(0, n);
}

app.listen(PORT, () => {
  console.log(`Movie Night Picker running at http://localhost:${PORT}`);
});
