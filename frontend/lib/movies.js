export const MOVIES = [
  {
    id: "spider-man-brand-new-day",
    title: "Spider-Man: Brand New Day",
    tagline: "A brand new day starts now.",
    genre: "Action · Adventure · Science fiction",
    duration: "2h 25m",
    description:
      "Peter Parker begins a new chapter alone in New York, but a dangerous pattern of crimes pulls Spider-Man toward a powerful new threat.",
    showtimes: ["10:30", "14:00", "17:45", "21:30"],
    price: 2000,
    posterImage: "/images/movies/spider-man-brand-new-day-poster.webp",
    screenImage: "/images/movies/spider-man-brand-new-day-screen.webp",
    trailerId: "WMSNBV12MYs",
  },
  {
    id: "jumanji-open-world",
    title: "Jumanji: Open World",
    tagline: "This time, the game breaks into our world.",
    genre: "Action · Adventure · Comedy",
    duration: "2h 30m",
    description:
      "The heroes reunite when Jumanji escapes its console and unleashes the jungle's chaos into the real world.",
    showtimes: ["09:30", "12:45", "16:15", "19:45"],
    price: 1900,
    posterImage: "/images/movies/jumanji-open-world-poster.webp",
    screenImage: "/images/movies/jumanji-open-world-screen.webp",
    trailerId: "zhApeaHMvfs",
  },
  {
    id: "avengers-doomsday",
    title: "Avengers: Doomsday",
    tagline: "Doomsday arrives.",
    genre: "Action · Adventure · Science fiction",
    duration: "2h 45m",
    description:
      "Earth's mightiest heroes face Doctor Doom as the Marvel universe gathers for its next defining battle.",
    showtimes: ["10:00", "13:45", "17:30", "21:15"],
    price: 2200,
    posterImage: "/images/movies/avengers-doomsday-poster.webp",
    screenImage: "/images/movies/avengers-doomsday-screen.webp",
    trailerId: "NEB6j0-ZYDQ",
  },
];

export const INITIAL_BOOKED_SEATS = [
  { movieId: "avengers-doomsday", dateOffset: 0, showtime: "17:30", seatIds: ["C-05", "C-06", "C-07", "F-02"] },
  { movieId: "jumanji-open-world", dateOffset: 1, showtime: "16:15", seatIds: ["D-04", "D-05", "H-09"] },
  { movieId: "spider-man-brand-new-day", dateOffset: 2, showtime: "17:45", seatIds: ["B-01", "B-02", "G-06"] },
];

export function formatLkr(amount) {
  return new Intl.NumberFormat("en-LK", {
    style: "currency",
    currency: "LKR",
    maximumFractionDigits: 0,
  }).format(amount);
}

function colomboDateParts() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Colombo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return { year: Number(values.year), month: Number(values.month), day: Number(values.day) };
}

export function getColomboDates(count = 4) {
  const today = colomboDateParts();
  return Array.from({ length: count }, (_, offset) => {
    const date = new Date(Date.UTC(today.year, today.month - 1, today.day + offset, 12));
    const id = date.toISOString().slice(0, 10);
    return {
      id,
      offset,
      weekday: new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(date),
      day: new Intl.DateTimeFormat("en-US", { day: "2-digit", timeZone: "UTC" }).format(date),
      month: new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" }).format(date),
      longLabel: new Intl.DateTimeFormat("en-LK", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }).format(date),
    };
  });
}

export function screeningKey(movieId, date, showtime) {
  return `${movieId}::${date}::${showtime}`;
}
