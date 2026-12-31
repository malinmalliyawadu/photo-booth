/** The turntable: one model at a time, turned as a head turns, photographed on nothing. */
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { MODELS, headShape } from "./models.ts";
import type { PropId } from "../../packages/core/src/props";

export interface Pose {
  yaw: number;
  pitch: number;
}
/** What of the head's space is in the picture: `at` on the pin, the whole `width` face widths across. */
export interface Framing {
  at: { x: number; y: number; z: number };
  width: number;
  pin: { x: number; y: number };
}

/** How far the guests stand, in face widths: about two metres. */
const DISTANCE = 13;

let stage: { renderer: THREE.WebGLRenderer; scene: THREE.Scene; head: THREE.Group; shaded?: THREE.Object3D } | undefined;

function setStage(size: number) {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(size, size);
  renderer.setClearColor(0, 0);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.03).texture;
  scene.environmentIntensity = 0.95;
  // The booth's light is the iPad's own screen, in front and a little above.
  const key = new THREE.DirectionalLight("#fff6ea", 2.1);
  key.position.set(-1.2, 3.4, 5);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.radius = 10;
  key.shadow.normalBias = 0.015;
  Object.assign(key.shadow.camera, { left: -1.6, right: 1.6, top: 1.8, bottom: -1.6, near: 1, far: 12 });
  const rim = new THREE.DirectionalLight("#ffffff", 1.1);
  rim.position.set(2.5, 2.5, -3);
  scene.add(key, rim);
  return { renderer, scene, head: new THREE.Group() };
}

/** Puts a model on the stand-in head, which is not in the picture: it hides what is behind it, and the model's shadow falls on it. */
export function wear(id: Exclude<PropId, "none">, size: number) {
  stage ??= setStage(size);
  const { scene } = stage;
  scene.remove(stage.head);
  const head = new THREE.Group();
  const model = MODELS[id]();
  model.traverse((o) => {
    if (o instanceof THREE.Mesh && !(o.material as THREE.Material).transparent) o.castShadow = o.receiveShadow = true;
  });
  // A halo lights the hair under it.
  if (id === "halo") model.traverse((o) => void (o.castShadow = false));
  const hides = new THREE.Mesh(headShape(0.985), new THREE.MeshBasicMaterial({ colorWrite: false }));
  hides.renderOrder = -1;
  // A little narrower than the head, so on a slimmer one no shadow falls on the room behind.
  const shaded = new THREE.Mesh(headShape(0.99), new THREE.ShadowMaterial({ opacity: 0.27, transparent: false, blending: THREE.NoBlending, depthWrite: false }));
  shaded.scale.x = 0.92;
  shaded.receiveShadow = true;
  shaded.renderOrder = -2;
  head.add(model, hides, shaded);
  head.rotation.order = "YXZ";
  scene.add(head);
  stage.head = head;
  stage.shaded = shaded;
}

/** The model at one turn of the head, as a PNG, with its shadow on the face or without. */
export function shoot({ yaw, pitch }: Pose, framing: Framing, shadow = true): string {
  const { renderer, scene, head, shaded } = stage!;
  shaded!.visible = shadow;
  const rad = Math.PI / 180;
  head.rotation.set(pitch * rad, yaw * rad, 0);
  head.updateMatrixWorld(true);
  // The camera follows the pin, looking straight on, with the pin where the framing has it.
  const pin = new THREE.Vector3(framing.at.x, framing.at.y, framing.at.z).applyMatrix4(head.matrixWorld);
  const half = framing.width / 2 / DISTANCE;
  const near = 1;
  const [left, top] = [-2 * framing.pin.x * half, 2 * framing.pin.y * half];
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(pin.x, pin.y, pin.z + DISTANCE);
  camera.updateMatrixWorld(true);
  camera.projectionMatrix.makePerspective(left * near, (left + 2 * half) * near, top * near, (top - 2 * half) * near, near, 40);
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  renderer.render(scene, camera);
  return renderer.domElement.toDataURL("image/png");
}
