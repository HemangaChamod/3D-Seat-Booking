# 3D Cinema Seat Booking

An interactive web prototype for exploring a 3D cinema auditorium and selecting seats.

## Main features

- Interactive 3D auditorium built from a Blender GLB model
- Individually identifiable seats connected to a seat manifest
- Available, selected, and sample booked seat states
- Mouse, touch, and arrow-key navigation
- Cinema trailer playback on the modeled screen
- Loading animation and responsive mobile/tablet layout

## Technology

- Next.js and React
- Three.js
- React Three Fiber and Drei
- Blender and glTF/GLB

## Run locally

```bash
cd frontend
npm install
npm run dev
```

## Main project folders

- `frontend/` — Next.js application
- `blender/` — Blender generation source
- `model/` and `exports/` — 3D model files
- `data/` — seat manifest data

This is a frontend prototype. It does not yet include a production booking backend, payments, or live seat availability.
