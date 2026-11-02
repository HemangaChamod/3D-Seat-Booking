import { access, copyFile, mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const frontendDirectory = path.resolve(scriptDirectory, "..");
const projectDirectory = path.resolve(frontendDirectory, "..");
const sourceManifest = path.join(projectDirectory, "data", "seat_manifest.json");
const sourceModel = path.join(projectDirectory, "exports", "cinema_auditorium_v1.glb");
const publicManifest = path.join(frontendDirectory, "public", "data", "seat_manifest.json");
const publicModel = path.join(frontendDirectory, "public", "model", "cinema_auditorium_v1.glb");

async function fileExists(filePath) {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

function parseGlbJson(buffer) {
  if (buffer.toString("utf8", 0, 4) !== "glTF") {
    throw new Error("The exported auditorium is not a valid binary glTF file.");
  }
  const jsonLength = buffer.readUInt32LE(12);
  return JSON.parse(buffer.toString("utf8", 20, 20 + jsonLength).trim());
}

const sourceAssetsAvailable =
  process.env.VERCEL !== "1" &&
  (await fileExists(sourceManifest)) &&
  (await fileExists(sourceModel));
const manifestInput = sourceAssetsAvailable ? sourceManifest : publicManifest;
const modelInput = sourceAssetsAvailable ? sourceModel : publicModel;
const [manifestText, modelBuffer] = await Promise.all([
  readFile(manifestInput, "utf8"),
  readFile(modelInput),
]);
const manifest = JSON.parse(manifestText);
const gltf = parseGlbJson(modelBuffer);
const selectableNodes = gltf.nodes.filter((node) => node.extras?.browser_role === "seat_selectable");
const selectableIds = new Set(selectableNodes.map((node) => node.extras.seat_id));
const missingIds = manifest.seats.map((seat) => seat.id).filter((id) => !selectableIds.has(id));

if (manifest.seats.length !== 110 || selectableNodes.length !== 110 || missingIds.length) {
  throw new Error(
    `Model mapping failed: manifest=${manifest.seats.length}, GLB=${selectableNodes.length}, missing=${missingIds.join(", ") || "none"}`,
  );
}

if (sourceAssetsAvailable) {
  await Promise.all([
    mkdir(path.dirname(publicManifest), { recursive: true }),
    mkdir(path.dirname(publicModel), { recursive: true }),
  ]);
  await Promise.all([
    copyFile(sourceManifest, publicManifest),
    copyFile(sourceModel, publicModel),
  ]);
}

console.log(
  `${sourceAssetsAvailable ? "Validated and copied" : "Validated bundled"} ${selectableNodes.length} mapped seats, ${modelBuffer.length} byte GLB.`,
);
