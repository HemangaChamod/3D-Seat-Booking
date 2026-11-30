"use client";

import { Component, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls, useCursor, useGLTF, useTexture } from "@react-three/drei";
import {
  AgXToneMapping,
  CanvasTexture,
  Color,
  DoubleSide,
  LinearFilter,
  MeshBasicMaterial,
  Object3D,
  PCFShadowMap,
  SRGBColorSpace,
  TOUCH,
  Vector3,
} from "three";

const MODEL_URL = "/model/cinema_auditorium_v1.glb";
const SCREEN_WIDTH = 13.65;
const SCREEN_HEIGHT = 5.2;
const SCREEN_Z = 1.37;
const START_POSITION = new Vector3(0, 7.15, -24.8);
const START_TARGET = new Vector3(0, 3.2, 0.45);
const LOOK_DISTANCE = 0.12;
const WALK_SPEED = 5.2;
const WALK_BOUNDS = {
  minX: -8.35,
  maxX: 8.35,
  minZ: -24.9,
  maxZ: -2.15,
};
const CAMERA_PRESETS = {
  overview: { position: START_POSITION, target: START_TARGET },
  screen: {
    position: new Vector3(0, 3.5, -13.65),
    target: new Vector3(0, 4.1, 1.35),
  },
  seats: {
    position: new Vector3(0, 3.15, -2.9),
    target: new Vector3(0, 2.4, -18),
  },
  entrance: {
    position: new Vector3(0, 4.55, -23.8),
    target: new Vector3(0, 3.15, -3.5),
  },
};
const STATE_COLORS = {
  available: new Color("#971b2f"),
  selected: new Color("#d3a34f"),
  booked: new Color("#3c3437"),
};

function blenderToThree(vector) {
  return new Vector3(vector[0], vector[2], -vector[1]);
}

function CinemaScreen({ movie }) {
  const sourceTexture = useTexture(movie.screenImage);
  const texture = useMemo(() => {
    const nextTexture = sourceTexture.clone();
    nextTexture.colorSpace = SRGBColorSpace;
    nextTexture.minFilter = LinearFilter;
    nextTexture.needsUpdate = true;
    return nextTexture;
  }, [sourceTexture]);
  useEffect(() => () => texture.dispose(), [texture]);

  return (
    <mesh position={[0, 4.25, SCREEN_Z]} rotation={[0, Math.PI, 0]} renderOrder={3}>
      <planeGeometry args={[SCREEN_WIDTH, SCREEN_HEIGHT]} />
      <meshBasicMaterial map={texture} side={DoubleSide} toneMapped={false} />
    </mesh>
  );
}

function ScreenProjectionReporter({ onScreenProjection }) {
  const { camera, size } = useThree();
  const previous = useRef("");

  useFrame(() => {
    if (!onScreenProjection) return;

    const halfWidth = SCREEN_WIDTH / 2;
    const halfHeight = SCREEN_HEIGHT / 2;
    const worldCorners = [
      new Vector3(halfWidth, 4.25 + halfHeight, SCREEN_Z),
      new Vector3(-halfWidth, 4.25 + halfHeight, SCREEN_Z),
      new Vector3(-halfWidth, 4.25 - halfHeight, SCREEN_Z),
      new Vector3(halfWidth, 4.25 - halfHeight, SCREEN_Z),
    ];
    const center = new Vector3(0, 4.25, SCREEN_Z).project(camera);
    const visible = center.z >= -1 && center.z <= 1;
    const points = worldCorners.map((corner) => {
      const projected = corner.project(camera);
      return {
        x: ((projected.x + 1) / 2) * size.width,
        y: ((1 - projected.y) / 2) * size.height,
      };
    });
    const snapshot = JSON.stringify({
      visible,
      points: points.map((point) => ({ x: Math.round(point.x * 2) / 2, y: Math.round(point.y * 2) / 2 })),
    });

    if (snapshot !== previous.current) {
      previous.current = snapshot;
      onScreenProjection(JSON.parse(snapshot));
    }
  });

  return null;
}

function SeatLabel({ seatId, position }) {
  const texture = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 96;
    const context = canvas.getContext("2d");

    context.beginPath();
    context.roundRect(4, 4, 248, 88, 22);
    context.fillStyle = "rgba(20, 16, 12, 0.94)";
    context.fill();
    context.lineWidth = 5;
    context.strokeStyle = "#d9aa35";
    context.stroke();
    context.fillStyle = "#f8dfaa";
    context.font = "700 42px Arial";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(seatId, 128, 50);

    const labelTexture = new CanvasTexture(canvas);
    labelTexture.colorSpace = SRGBColorSpace;
    labelTexture.minFilter = LinearFilter;
    labelTexture.needsUpdate = true;
    return labelTexture;
  }, [seatId]);

  useEffect(() => () => texture.dispose(), [texture]);

  return (
    <sprite position={position} scale={[1.45, 0.54, 1]} renderOrder={100}>
      <spriteMaterial
        map={texture}
        transparent
        depthTest={false}
        depthWrite={false}
        toneMapped={false}
      />
    </sprite>
  );
}

function prepareSeatMaterials(scene, manifest) {
  const seatMeshes = new Map();

  for (const seat of manifest.seats) {
    const roots = [
      { object: scene.getObjectByName(seat.selectable_node), part: "selectable" },
      { object: scene.getObjectByName(seat.shell_node), part: "shell" },
    ];
    const meshes = [];

    for (const { object, part } of roots) {
      object?.traverse((child) => {
        if (!child.isMesh) return;
        child.userData.bookingSeatId = seat.id;
        child.userData.bookingSeatPart = part;
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        const clonedMaterials = materials.map((material) => {
          const clone = material.clone();
          clone.userData.bookingOriginalName = material.name;
          clone.userData.bookingOriginalColor = material.color?.getHex();
          clone.userData.bookingOriginalEmissive = material.emissive?.getHex();
          clone.userData.bookingOriginalRoughness = material.roughness;
          return clone;
        });
        child.material = Array.isArray(child.material) ? clonedMaterials : clonedMaterials[0];
        meshes.push(child);
      });
    }
    seatMeshes.set(seat.id, meshes);
  }

  return seatMeshes;
}

function AuditoriumModel({ manifest, selectedSeats, bookedSeats, onToggleSeat, movie, onReady }) {
  const { scene } = useGLTF(MODEL_URL);
  const [hoveredSeat, setHoveredSeat] = useState(null);
  useCursor(Boolean(hoveredSeat), "pointer", "auto");

  const prepared = useMemo(() => {
    const clonedScene = scene.clone(true);
    clonedScene.traverse((child) => {
      if (!child.isMesh) return;

      if (child.name.startsWith("Ceiling_Baffle_")) {
        child.visible = false;
        return;
      }

      if (child.name === "Ceiling_Main") {
        child.material = new MeshBasicMaterial({ color: "#000000", toneMapped: false });
        child.castShadow = false;
        child.receiveShadow = false;
        return;
      }

      const materials = Array.isArray(child.material) ? child.material : [child.material];
      const isLightSurface = materials.some((material) =>
        ["MAT_Warm_Light", "MAT_Screen_Neutral"].includes(material?.name),
      );
      child.castShadow = !isLightSurface;
      child.receiveShadow = true;
    });
    return { scene: clonedScene, seatMeshes: prepareSeatMaterials(clonedScene, manifest) };
  }, [scene, manifest]);

  useEffect(() => {
    let secondFrame;
    const firstFrame = requestAnimationFrame(() => {
      secondFrame = requestAnimationFrame(() => onReady?.());
    });
    return () => {
      cancelAnimationFrame(firstFrame);
      if (secondFrame) cancelAnimationFrame(secondFrame);
    };
  }, [onReady, prepared]);

  useEffect(() => {
    for (const seat of manifest.seats) {
      const state = bookedSeats.has(seat.id)
        ? "booked"
        : selectedSeats.has(seat.id)
          ? "selected"
          : "available";

      for (const mesh of prepared.seatMeshes.get(seat.id) || []) {
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const material of materials) {
          const isUpholstery = material.userData.bookingOriginalName === "MAT_Seat_Available";
          if (!isUpholstery) continue;

          material.color.copy(STATE_COLORS[state]);
          if (material.emissive) {
            material.emissive.copy(STATE_COLORS[state]);
            material.emissiveIntensity = state === "selected" ? 0.055 : 0;
          }
          material.roughness = state === "selected" ? 0.24 : 0.3;
          material.needsUpdate = true;
        }
      }
    }
  }, [bookedSeats, manifest.seats, prepared.seatMeshes, selectedSeats]);

  const seatFromEvent = (event) => event.object?.userData?.bookingSeatId;

  return (
    <>
      <primitive
        object={prepared.scene}
        onPointerDown={(event) => {
          const seatId = seatFromEvent(event);
          if (!seatId) return;
          event.stopPropagation();
          onToggleSeat(seatId);
        }}
        onPointerMove={(event) => {
          const seatId = seatFromEvent(event);
          setHoveredSeat(seatId && !bookedSeats.has(seatId) ? seatId : null);
        }}
        onPointerOut={() => setHoveredSeat(null)}
      />
      <CinemaScreen movie={movie} />
      {[...selectedSeats].map((seatId) => {
        const seat = manifest.seats.find((candidate) => candidate.id === seatId);
        if (!seat) return null;
        const position = blenderToThree(seat.position);
        position.y += 1.75;
        return <SeatLabel key={seatId} seatId={seatId} position={position} />;
      })}
    </>
  );
}

function CameraRig({ cameraAction }) {
  const { camera } = useThree();
  const controls = useRef(null);
  const pressedKeys = useRef(new Set());
  const forward = useRef(new Vector3());
  const right = useRef(new Vector3());
  const movement = useRef(new Vector3());

  useEffect(() => {
    const movementKeys = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);
    const isTextEntry = (target) =>
      target?.isContentEditable || ["INPUT", "SELECT", "TEXTAREA"].includes(target?.tagName);

    const handleKeyDown = (event) => {
      if (!movementKeys.has(event.key) || isTextEntry(event.target)) return;
      event.preventDefault();
      pressedKeys.current.add(event.key);
    };
    const handleKeyUp = (event) => {
      if (!movementKeys.has(event.key)) return;
      pressedKeys.current.delete(event.key);
    };
    const clearKeys = () => pressedKeys.current.clear();

    window.addEventListener("keydown", handleKeyDown, { passive: false });
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", clearKeys);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", clearKeys);
    };
  }, []);

  useEffect(() => {
    if (!controls.current || !cameraAction) return;
    const preset = CAMERA_PRESETS[cameraAction.type] || CAMERA_PRESETS.overview;
    camera.position.copy(preset.position);
    const viewingDirection = preset.target.clone().sub(preset.position).normalize();
    controls.current.target.copy(preset.position.clone().add(viewingDirection.multiplyScalar(LOOK_DISTANCE)));
    camera.updateProjectionMatrix();
    controls.current.update();
  }, [camera, cameraAction]);

  useFrame((_, delta) => {
    if (!controls.current || pressedKeys.current.size === 0) return;

    const forwardVector = forward.current;
    const rightVector = right.current;
    const movementVector = movement.current;
    camera.getWorldDirection(forwardVector);
    forwardVector.y = 0;
    if (forwardVector.lengthSq() < 0.0001) return;
    forwardVector.normalize();
    rightVector.crossVectors(forwardVector, camera.up).normalize();
    movementVector.set(0, 0, 0);

    if (pressedKeys.current.has("ArrowUp")) movementVector.add(forwardVector);
    if (pressedKeys.current.has("ArrowDown")) movementVector.sub(forwardVector);
    if (pressedKeys.current.has("ArrowRight")) movementVector.add(rightVector);
    if (pressedKeys.current.has("ArrowLeft")) movementVector.sub(rightVector);
    if (movementVector.lengthSq() === 0) return;

    movementVector.normalize().multiplyScalar(WALK_SPEED * Math.min(delta, 0.05));
    const nextX = Math.min(WALK_BOUNDS.maxX, Math.max(WALK_BOUNDS.minX, camera.position.x + movementVector.x));
    const nextZ = Math.min(WALK_BOUNDS.maxZ, Math.max(WALK_BOUNDS.minZ, camera.position.z + movementVector.z));
    movementVector.set(nextX - camera.position.x, 0, nextZ - camera.position.z);
    camera.position.add(movementVector);
    controls.current.target.add(movementVector);
    controls.current.update();
  });

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      target={START_TARGET}
      enableDamping
      enablePan={false}
      enableZoom={false}
      dampingFactor={0.08}
      minDistance={LOOK_DISTANCE}
      maxDistance={LOOK_DISTANCE}
      minPolarAngle={0.5}
      maxPolarAngle={2.45}
      minAzimuthAngle={-Infinity}
      maxAzimuthAngle={Infinity}
      touches={{ ONE: TOUCH.ROTATE, TWO: TOUCH.DOLLY_PAN }}
    />
  );
}

function AimedSpotLight({ target, castShadow = false, ...props }) {
  const targetObject = useMemo(() => {
    const object = new Object3D();
    object.position.set(...target);
    return object;
  }, [target]);

  return (
    <>
      <primitive object={targetObject} />
      <spotLight
        {...props}
        target={targetObject}
        castShadow={castShadow}
        shadow-mapSize-width={castShadow ? 2048 : 512}
        shadow-mapSize-height={castShadow ? 2048 : 512}
        shadow-bias={-0.00012}
        shadow-normalBias={0.025}
      />
    </>
  );
}

function SceneLighting({ lowPower = false }) {
  const ceilingRows = lowPower ? [5.5, 12, 19.5] : [5.5, 10, 14.5, 19, 23];
  const wallRows = lowPower ? [6, 15, 21] : [4.6, 10, 15.4, 20.8];

  return (
    <>
      <ambientLight intensity={0.41} color="#ead7c5" />
      <hemisphereLight args={["#94acd0", "#5a2114", 0.68]} />

      <AimedSpotLight
        position={[0, 6.5, -2.2]}
        target={[0, 4.15, 1.2]}
        intensity={185}
        distance={12}
        decay={2}
        angle={0.84}
        penumbra={0.92}
        color="#b8d0f2"
      />

      {ceilingRows.map((row, index) => (
        <AimedSpotLight
          key={`ceiling-${row}`}
          position={[0, 7.25, -row]}
          target={[0, 1.15 + index * 0.14, -row]}
          intensity={index === 2 ? 58 : 46}
          distance={13}
          decay={2}
          angle={0.86}
          penumbra={0.82}
          color="#ffb26e"
          castShadow={!lowPower && index === 2}
        />
      ))}

      {[-8.95, 8.95].flatMap((x) =>
        wallRows.map((row) => (
          <pointLight
            key={`wall-${x}-${row}`}
            position={[x, 4.3, -row]}
            intensity={29}
            distance={7.2}
            decay={2}
            color="#ff9c55"
          />
        )),
      )}

      <directionalLight position={[0, 8, -9]} intensity={0.68} color="#ffd2aa" />
      <pointLight position={[0, 3.7, -23]} intensity={22.5} distance={17} decay={2} color="#ff8d4b" />
    </>
  );
}

export class SceneErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return this.props.fallback(this.state.error);
    }
    return this.props.children;
  }
}

function useCompactRendering() {
  const [compact, setCompact] = useState(() =>
    typeof window !== "undefined" && window.matchMedia("(max-width: 900px), (pointer: coarse)").matches,
  );

  useEffect(() => {
    const query = window.matchMedia("(max-width: 900px), (pointer: coarse)");
    const update = () => setCompact(query.matches);
    update();
    query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
  }, []);

  return compact;
}

export default function AuditoriumScene(props) {
  const compactRendering = useCompactRendering();

  return (
    <Canvas
      camera={{ position: START_POSITION.toArray(), fov: 52, near: 0.08, far: 80 }}
      dpr={compactRendering ? [1, 1.25] : [1, 1.75]}
      shadows={!compactRendering}
      gl={{ antialias: !compactRendering, powerPreference: "high-performance" }}
      onCreated={({ gl }) => {
        gl.outputColorSpace = SRGBColorSpace;
        gl.toneMapping = AgXToneMapping;
        gl.toneMappingExposure = 1.1;
        gl.shadowMap.enabled = !compactRendering;
        gl.shadowMap.type = PCFShadowMap;
      }}
    >
      <color attach="background" args={["#09090b"]} />
      <fog attach="fog" args={["#09090b", 38, 76]} />
      <SceneLighting lowPower={compactRendering} />
      <Suspense fallback={null}>
        <AuditoriumModel {...props} />
      </Suspense>
      <CameraRig cameraAction={props.cameraAction} />
      <ScreenProjectionReporter onScreenProjection={props.onScreenProjection} />
    </Canvas>
  );
}

useGLTF.preload(MODEL_URL);
