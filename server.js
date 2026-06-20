// Load environment variables from .env into process.env
require("dotenv").config();

const express = require("express");
const fetch = require("node-fetch");

const app = express();
const PORT = 3000;

// Serve everything in the public/ folder as static files (HTML, CSS, JS)
app.use(express.static("public"));

// Parse incoming JSON request bodies (used when the browser POSTs to /api/suggest)
app.use(express.json());

// --- Mood → TMDB genre mapping ---
// TMDB uses numeric IDs for genres. Full list: https://api.themoviedb.org/3/genre/movie/list
const MOOD_GENRES = {
  "light":    [35, 16],       // Comedy, Animation
  "thriller": [53, 80],       // Thriller, Crime
  "comfort":  [18, 10749],    // Drama, Romance
  "scifi":    [878],          // Science Fiction
  "action":   [28, 12],       // Action, Adventure
};

// --- Main endpoint: POST /api/suggest ---
// The browser sends { mood, maxMinutes, exclude } and we return up to 3 movie suggestions.
app.post("/api/suggest", async (req, res) => {
  const { mood, maxMinutes, exclude = [] } = req.body;

  // Look up the genre IDs for the chosen mood (default to empty = any genre)
  const genreIds = MOOD_GENRES[mood] || [];

  // Build the TMDB "discover" URL with query parameters
  // Each parameter is explained below:
  const params = new URLSearchParams({
    sort_by: "popularity.desc",          // most popular first
    "vote_count.gte": 100,               // skip obscure films with few votes
    "vote_average.gte": 6.5,            // minimum quality threshold
    with_genres: genreIds.join(","),     // only these genre IDs (comma-separated)
    // Pick a random page between 1-5 so "spin again" feels fresh
    page: Math.floor(Math.random() * 5) + 1,
  });

  // If the user set a time limit, tell TMDB to only return shorter films
  if (maxMinutes && maxMinutes !== "any") {
    params.set("with_runtime.lte", maxMinutes);
  }

  try {
    // Call the TMDB discover endpoint
    const discoverRes = await fetch(
      `https://api.themoviedb.org/3/discover/movie?${params}`,
      {
        headers: {
          // The Authorization header is how TMDB authenticates us — using our secret token
          Authorization: `Bearer ${process.env.TMDB_TOKEN}`,
          "Content-Type": "application/json",
        },
      }
    );

    const data = await discoverRes.json();

    if (!data.results || data.results.length === 0) {
      return res.json({ movies: [] });
    }

    // Filter out any movies the user has already seen this session
    const filtered = data.results.filter((m) => !exclude.includes(m.id));

    // Pick up to 3 random movies from the filtered results
    const picked = shuffleAndPick(filtered, 3);

    // For each picked movie, fetch the full details to get the runtime
    // (the discover endpoint doesn't include runtime, only the detail endpoint does)
    const movies = await Promise.all(
      picked.map(async (movie) => {
        const detailRes = await fetch(
          `https://api.themoviedb.org/3/movie/${movie.id}`,
          {
            headers: {
              Authorization: `Bearer ${process.env.TMDB_TOKEN}`,
              "Content-Type": "application/json",
            },
          }
        );
        const detail = await detailRes.json();

        return {
          id: movie.id,
          title: movie.title,
          overview: movie.overview,
          rating: movie.vote_average.toFixed(1),   // e.g. "7.4"
          runtime: detail.runtime,                  // in minutes
          // TMDB poster paths are relative — prepend their image CDN base URL
          poster: movie.poster_path
            ? `https://image.tmdb.org/t/p/w500${movie.poster_path}`
            : null,
          year: movie.release_date?.slice(0, 4),   // "2019" from "2019-05-30"
        };
      })
    );

    res.json({ movies });
  } catch (err) {
    console.error("TMDB fetch error:", err);
    res.status(500).json({ error: "Failed to fetch movies from TMDB" });
  }
});

// Helper: shuffle an array and return the first n items
function shuffleAndPick(arr, n) {
  const shuffled = [...arr].sort(() => Math.random() - 0.5);
  return shuffled.slice(0, n);
}

app.listen(PORT, () => {
  console.log(`Movie Night Picker running at http://localhost:${PORT}`);
});
