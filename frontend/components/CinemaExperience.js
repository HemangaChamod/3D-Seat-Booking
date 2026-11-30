"use client";

import dynamic from "next/dynamic";
import Image from "next/image";
import { Component, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatLkr, getColomboDates, INITIAL_BOOKED_SEATS, MOVIES } from "@/lib/movies";

const AuditoriumScene = dynamic(() => import("./AuditoriumScene"), {
  ssr: false,
  loading: () => null,
});

const CAMERA_OPTIONS = [
  { id: "overview", label: "Auditorium Overview" },
  { id: "seats", label: "Facing the seat" },
  { id: "screen", label: "Facing the screen" },
];

function supportsWebGL() {
  if (typeof document === "undefined") return true;
  try {
    const canvas = document.createElement("canvas");
    return Boolean(canvas.getContext("webgl2") || canvas.getContext("webgl"));
  } catch {
    return false;
  }
}

function SceneFallback({ title, detail, error = false }) {
  return (
    <div className={`scene-fallback${error ? " scene-fallback--error" : ""}`} role={error ? "alert" : "status"}>
      <span>{error ? "!" : "3D"}</span>
      <strong>{title}</strong>
      <p>{detail}</p>
    </div>
  );
}

function SceneLoader() {
  return (
    <div className="scene-loader" role="status" aria-live="polite" aria-label="Loading the 3D auditorium">
      <div className="scene-loader__mark" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
      <strong>Preparing the auditorium</strong>
      <p>Loading seats, lighting and the cinema screen…</p>
    </div>
  );
}

class ViewerErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return <SceneFallback error title="The 3D auditorium could not be displayed" detail={this.state.error.message} />;
    }
    return this.props.children;
  }
}

function PosterArtwork({ movie, small = false }) {
  return (
    <div className={`poster-art${small ? " poster-art--small" : ""}`} aria-hidden="true">
      <Image
        src={movie.posterImage}
        alt=""
        fill
        sizes={small ? "58px" : "240px"}
        priority={movie.id === MOVIES[0].id}
      />
    </div>
  );
}

function CameraMenu({ selectedCamera, onSelect }) {
  const [open, setOpen] = useState(false);
  const selected = CAMERA_OPTIONS.find((option) => option.id === selectedCamera) || CAMERA_OPTIONS[0];

  return (
    <div className="camera-controls">
      <div className="camera-menu">
        <button
          type="button"
          className="camera-menu__trigger"
          aria-expanded={open}
          onClick={() => setOpen((current) => !current)}
        >
          <span className={`chevron${open ? " chevron--open" : ""}`} aria-hidden="true" />
          {selected.label}
        </button>
        {open && (
          <div className="camera-menu__list" role="menu">
            {CAMERA_OPTIONS.map((option) => (
              <button
                type="button"
                role="menuitemradio"
                aria-checked={selectedCamera === option.id}
                className={selectedCamera === option.id ? "is-selected" : ""}
                key={option.id}
                onClick={() => {
                  onSelect(option.id);
                  setOpen(false);
                }}
              >
                {option.label}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function MovieCarousel({ selectedMovieId, onSelect }) {
  return (
    <div className="movie-carousel" aria-label="Choose a movie">
      {MOVIES.map((movie) => {
        const selected = movie.id === selectedMovieId;
        return (
          <button
            type="button"
            className={`movie-tile${selected ? " movie-tile--selected" : ""}`}
            key={movie.id}
            onClick={() => onSelect(movie)}
            aria-pressed={selected}
            data-qa={`movie-${movie.id}`}
          >
            <PosterArtwork movie={movie} small />
            <span className="movie-tile__copy">
              <strong>{movie.title.toUpperCase()}</strong>
              <small>{movie.genre}</small>
            </span>
          </button>
        );
      })}
    </div>
  );
}

function solveLinearSystem(rows, values) {
  const matrix = rows.map((row, index) => [...row, values[index]]);

  for (let column = 0; column < matrix.length; column += 1) {
    let pivot = column;
    for (let row = column + 1; row < matrix.length; row += 1) {
      if (Math.abs(matrix[row][column]) > Math.abs(matrix[pivot][column])) pivot = row;
    }
    [matrix[column], matrix[pivot]] = [matrix[pivot], matrix[column]];
    const divisor = matrix[column][column];
    if (Math.abs(divisor) < 1e-8) return null;
    for (let entry = column; entry <= matrix.length; entry += 1) matrix[column][entry] /= divisor;
    for (let row = 0; row < matrix.length; row += 1) {
      if (row === column) continue;
      const factor = matrix[row][column];
      for (let entry = column; entry <= matrix.length; entry += 1) {
        matrix[row][entry] -= factor * matrix[column][entry];
      }
    }
  }

  return matrix.map((row) => row[matrix.length]);
}

function getScreenTransform(points, width = 1260, height = 480) {
  if (!points || points.length !== 4) return null;
  const source = [[0, 0], [width, 0], [width, height], [0, height]];
  const rows = [];
  const values = [];

  source.forEach(([x, y], index) => {
    const { x: destinationX, y: destinationY } = points[index];
    rows.push([x, y, 1, 0, 0, 0, -destinationX * x, -destinationX * y]);
    values.push(destinationX);
    rows.push([0, 0, 0, x, y, 1, -destinationY * x, -destinationY * y]);
    values.push(destinationY);
  });

  const result = solveLinearSystem(rows, values);
  if (!result || result.some((value) => !Number.isFinite(value))) return null;
  const [a, b, c, d, e, f, g, h] = result;
  return `matrix3d(${a},${d},0,${g},${b},${e},0,${h},0,0,1,0,${c},${f},0,1)`;
}

function TrailerPlayer({ movie, projection }) {
  const trailerUrl = `https://www.youtube-nocookie.com/embed/${movie.trailerId}?autoplay=1&controls=0&rel=0&playsinline=1&modestbranding=1`;
  const transform = useMemo(() => getScreenTransform(projection?.points), [projection]);
  const isVisible = Boolean(projection?.visible && transform);

  return (
    <div
      className="trailer-screen"
      style={{
        transform: transform || "matrix3d(1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1)",
        visibility: isVisible ? "visible" : "hidden",
      }}
    >
      <iframe
        key={movie.trailerId}
        src={trailerUrl}
        title={`${movie.title} official trailer`}
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        referrerPolicy="strict-origin-when-cross-origin"
        allowFullScreen
      />
    </div>
  );
}

const MOVEMENT_BUTTONS = [
  { key: "ArrowUp", label: "Move forward", symbol: "↑", className: "movement-pad__up" },
  { key: "ArrowLeft", label: "Move left", symbol: "←", className: "movement-pad__left" },
  { key: "ArrowDown", label: "Move backward", symbol: "↓", className: "movement-pad__down" },
  { key: "ArrowRight", label: "Move right", symbol: "→", className: "movement-pad__right" },
];

function MovementGuide({ disabled = false }) {
  const activeKeys = useRef(new Set());

  const sendKey = useCallback((key, pressed) => {
    if (pressed) activeKeys.current.add(key);
    else activeKeys.current.delete(key);
    window.dispatchEvent(new KeyboardEvent(pressed ? "keydown" : "keyup", { key, bubbles: true }));
  }, []);

  useEffect(() => () => {
    activeKeys.current.forEach((key) => sendKey(key, false));
  }, [sendKey]);

  return (
    <div className="movement-controls" aria-label="Auditorium movement controls">
      <div className="movement-pad" aria-label="Move around the auditorium">
        {MOVEMENT_BUTTONS.map((button) => (
          <button
            type="button"
            className={button.className}
            key={button.key}
            disabled={disabled}
            aria-label={button.label}
            onContextMenu={(event) => event.preventDefault()}
            onPointerDown={(event) => {
              event.preventDefault();
              event.currentTarget.setPointerCapture?.(event.pointerId);
              sendKey(button.key, true);
            }}
            onPointerUp={() => sendKey(button.key, false)}
            onPointerCancel={() => sendKey(button.key, false)}
            onPointerLeave={() => {
              if (activeKeys.current.has(button.key)) sendKey(button.key, false);
            }}
          >
            {button.symbol}
          </button>
        ))}
      </div>
      <p className="navigation-hint">
        <span className="navigation-hint__desktop"><kbd>Arrow keys</kbd> to move · </span>
        Drag to look around · <span className="navigation-hint__desktop">Click</span><span className="navigation-hint__mobile">Tap</span> a seat to select
      </p>
    </div>
  );
}

function DatePicker({ dates, selectedDate, onChange }) {
  return (
    <div className="booking-field">
      <div className="booking-field__label">
        <span>Show date</span>
        <small>{dates[0].month} {dates[0].id.slice(0, 4)}</small>
      </div>
      <div className="date-options">
        {dates.map((date) => (
          <button
            type="button"
            key={date.id}
            className={selectedDate === date.id ? "is-selected" : ""}
            onClick={() => onChange(date.id)}
            aria-pressed={selectedDate === date.id}
            data-qa={`date-${date.offset}`}
          >
            <strong>{date.offset === 0 ? "Today" : date.weekday}</strong>
            <span>{date.month} {Number(date.day)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function ShowtimePicker({ movie, selectedShowtime, onChange }) {
  return (
    <div className="booking-field">
      <div className="booking-field__label">
        <span>Showtime</span>
      </div>
      <div className="showtime-options">
        {movie.showtimes.map((showtime) => (
          <button
            type="button"
            key={showtime}
            className={selectedShowtime === showtime ? "is-selected" : ""}
            onClick={() => onChange(showtime)}
            aria-pressed={selectedShowtime === showtime}
            data-qa={`showtime-${showtime.replace(":", "")}`}
          >
            {showtime.replace(":", ".")}
          </button>
        ))}
      </div>
    </div>
  );
}

function BookingSidebar({ movie, dates, selectedDate, selectedShowtime, selectedSeats, onDateChange, onShowtimeChange }) {
  const seatIds = [...selectedSeats].sort();
  const total = movie.price * seatIds.length;

  return (
    <aside className="booking-sidebar" aria-labelledby="booking-heading">
      <div className="booking-sidebar__scroll">
        <p className="booking-step">01 — Choose a showtime</p>
        <h1 id="booking-heading">Find your perfect seat</h1>

        <div className="selected-film">
          <PosterArtwork movie={movie} small />
          <div>
            <h2>{movie.title}</h2>
            <p>{movie.genre}</p>
            <span>{movie.duration}</span>
          </div>
        </div>

        <DatePicker dates={dates} selectedDate={selectedDate} onChange={onDateChange} />
        <ShowtimePicker movie={movie} selectedShowtime={selectedShowtime} onChange={onShowtimeChange} />

        <div className="selected-seat-summary">
          <div className="booking-field__label">
            <span>Selected seats</span>
          </div>
          {seatIds.length ? (
            <div className="selected-seat-list">
              {seatIds.map((seatId) => <b key={seatId}>{seatId}</b>)}
            </div>
          ) : (
            <p>No seats selected</p>
          )}
        </div>
      </div>

      <div className="booking-total">
        <div className="booking-total__row">
          <div>
            <span>Total</span>
            <small>{seatIds.length || 0} {seatIds.length === 1 ? "seat" : "seats"} × {formatLkr(movie.price)}</small>
          </div>
          <strong>{formatLkr(total)}</strong>
        </div>
        <button
          type="button"
          className="continue-button"
          disabled={!seatIds.length}
          aria-label={seatIds.length ? `Continue with ${seatIds.length} selected seats` : "Select seats to continue"}
          data-qa="continue-button"
        >
          <span>{seatIds.length ? `Continue · ${seatIds.length} ${seatIds.length === 1 ? "seat" : "seats"}` : "Select seats"}</span>
          <i aria-hidden="true">›</i>
        </button>
      </div>
    </aside>
  );
}

export default function CinemaExperience() {
  const dates = useMemo(() => getColomboDates(4), []);
  const [manifest, setManifest] = useState(null);
  const [manifestError, setManifestError] = useState("");
  const [webGlAvailable] = useState(supportsWebGL);
  const [selectedMovieId, setSelectedMovieId] = useState(MOVIES[0].id);
  const [selectedDate, setSelectedDate] = useState(dates[0].id);
  const [selectedShowtime, setSelectedShowtime] = useState(MOVIES[0].showtimes[0]);
  const [selectedSeats, setSelectedSeats] = useState(new Set());
  const [cameraMode, setCameraMode] = useState("overview");
  const [cameraAction, setCameraAction] = useState({ type: "overview", nonce: 0 });
  const [trailerOpen, setTrailerOpen] = useState(false);
  const [screenProjection, setScreenProjection] = useState(null);
  const [sceneReady, setSceneReady] = useState(false);

  const movie = MOVIES.find((candidate) => candidate.id === selectedMovieId) || MOVIES[0];
  const handleSceneReady = useCallback(() => setSceneReady(true), []);

  const bookedSeats = useMemo(() => {
    const dateOffset = dates.findIndex((date) => date.id === selectedDate);
    const matchingSeed = INITIAL_BOOKED_SEATS.find(
      (seed) => seed.movieId === movie.id && seed.dateOffset === dateOffset && seed.showtime === selectedShowtime,
    );
    return new Set(matchingSeed?.seatIds || []);
  }, [dates, movie.id, selectedDate, selectedShowtime]);

  useEffect(() => {
    fetch("/data/seat_manifest.json")
      .then((response) => {
        if (!response.ok) throw new Error(`Manifest request failed (${response.status})`);
        return response.json();
      })
      .then((data) => {
        if (data.seat_count !== 110 || data.seats?.length !== 110) {
          throw new Error("The seat layout data is incomplete or invalid.");
        }
        setManifest(data);
      })
      .catch((error) => setManifestError(error.message));
  }, []);

  const toggleSeat = useCallback((seatId) => {
    if (bookedSeats.has(seatId)) return;
    setSelectedSeats((current) => {
      const next = new Set(current);
      if (next.has(seatId)) next.delete(seatId);
      else next.add(seatId);
      return next;
    });
  }, [bookedSeats]);

  function selectMovie(nextMovie) {
    setSelectedMovieId(nextMovie.id);
    setSelectedShowtime(nextMovie.showtimes[0]);
    setSelectedSeats(new Set());
    setTrailerOpen(false);
  }

  function selectDate(nextDate) {
    setSelectedDate(nextDate);
    setSelectedSeats(new Set());
  }

  function selectShowtime(nextShowtime) {
    setSelectedShowtime(nextShowtime);
    setSelectedSeats(new Set());
  }

  function selectCamera(mode) {
    setCameraMode(mode);
    setCameraAction((current) => ({ type: mode, nonce: current.nonce + 1 }));
  }

  function toggleTrailer() {
    if (trailerOpen) {
      setTrailerOpen(false);
      return;
    }
    setScreenProjection(null);
    selectCamera("screen");
    setTrailerOpen(true);
  }

  const sceneLoading = !manifestError && webGlAvailable && (!manifest || !sceneReady);

  return (
    <main className="cinema-app">
      <section className="auditorium-stage" aria-label="Interactive 3D auditorium">
        <div className="auditorium-canvas" data-qa="auditorium-viewer">
          {manifestError ? (
            <SceneFallback error title="Seat data could not be loaded" detail={manifestError} />
          ) : !webGlAvailable ? (
            <SceneFallback error title="3D viewing is unavailable" detail="WebGL is disabled or unsupported on this device." />
          ) : manifest ? (
            <ViewerErrorBoundary>
              <AuditoriumScene
                manifest={manifest}
                selectedSeats={selectedSeats}
                bookedSeats={bookedSeats}
                onToggleSeat={toggleSeat}
                movie={movie}
                cameraAction={cameraAction}
                onScreenProjection={trailerOpen ? setScreenProjection : null}
                onReady={handleSceneReady}
              />
            </ViewerErrorBoundary>
          ) : (
            null
          )}
        </div>

        {sceneLoading && <SceneLoader />}

        <CameraMenu selectedCamera={cameraMode} onSelect={selectCamera} />
        <MovementGuide disabled={sceneLoading || Boolean(manifestError)} />
        {trailerOpen && <TrailerPlayer movie={movie} projection={screenProjection} />}
        <button
          type="button"
          className="trailer-play-button"
          onClick={toggleTrailer}
          aria-pressed={trailerOpen}
        >
          <span aria-hidden="true">{trailerOpen ? "■" : "▶"}</span>
          {trailerOpen ? "Stop trailer" : "Play trailer"}
        </button>
        <MovieCarousel selectedMovieId={selectedMovieId} onSelect={selectMovie} />
      </section>

      <BookingSidebar
        movie={movie}
        dates={dates}
        selectedDate={selectedDate}
        selectedShowtime={selectedShowtime}
        selectedSeats={selectedSeats}
        onDateChange={selectDate}
        onShowtimeChange={selectShowtime}
      />
    </main>
  );
}
