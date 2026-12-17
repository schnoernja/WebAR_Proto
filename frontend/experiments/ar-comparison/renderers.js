import * as THREE from "three";

// tinyvio uses OpenCV camera axes in a Z-up world. Three.js looks down -Z in a Y-up world.
const worldRotation = new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2);
const cameraFlip = new THREE.Quaternion(1, 0, 0, 0);
const upAxis = new THREE.Vector3(0, 1, 0);

function toWorld([x, y, z]) {
  return new THREE.Vector3(x, z, -y);
}

export function projectTinyvioFrame({ pose, planes: surfaces }) {
  const planes = new Map();
  const hits = [];
  if (!pose) return { planes, hits };

  const origin = toWorld(pose.position);
  const rotation = new THREE.Quaternion().fromArray(pose.quaternion).premultiply(worldRotation).multiply(cameraFlip);
  const cameraPose = { position: origin.toArray(), quaternion: rotation.toArray() };
  // The reticle is centered. The preview and projection crop symmetrically around this ray.
  const direction = new THREE.Vector3(0, 0, -1).applyQuaternion(rotation);
  const point = new THREE.Vector3();
  for (const { id, center, normal, boundary } of surfaces) {
    const n = toWorld(normal).normalize();
    const denominator = direction.dot(n);
    if (denominator >= -1e-6 || boundary.length < 9) continue;
    const c = toWorld(center);
    const distance = point.subVectors(c, origin).dot(n) / denominator;
    if (distance <= 0) continue;
    const localRotation = new THREE.Quaternion().setFromUnitVectors(upAxis, n).invert();
    const polygon = [];
    for (let i = 0; i < boundary.length; i += 3) {
      point.set(boundary[i], boundary[i + 2], -boundary[i + 1]).sub(c).applyQuaternion(localRotation);
      polygon.push([point.x, point.z]);
    }
    const plane = { id, alignment: "HorizontalUpward", center: c.toArray(), normal: n.toArray(), polygon };
    planes.set(id, plane);
    const position = point.copy(origin).addScaledVector(direction, distance).toArray();
    hits.push({ kind: "plane", anchorId: id, normal: plane.normal, distance, position });
  }
  hits.sort((a, b) => a.distance - b.distance);
  return { cameraPose, planes, hits };
}

export function createPlacementMath() {
  const up = new THREE.Vector3(0, 1, 0);
  const local = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const forward = new THREE.Vector3();
  return {
    containsPoint(plane, position) {
      normal.fromArray(plane.normal);
      rotation.setFromUnitVectors(up, normal).invert();
      local.fromArray(position);
      local.x -= plane.center[0];
      local.y -= plane.center[1];
      local.z -= plane.center[2];
      local.applyQuaternion(rotation);
      let inside = false;
      for (let i = 0, j = plane.polygon.length - 1; i < plane.polygon.length; j = i++) {
        const [xi, zi] = plane.polygon[i];
        const [xj, zj] = plane.polygon[j];
        if ((zi > local.z) !== (zj > local.z) &&
            local.x < (xj - xi) * (local.z - zi) / (zj - zi) + xi) {
          inside = !inside;
        }
      }
      return inside;
    },
    cameraYaw(quaternion) {
      rotation.fromArray(quaternion);
      forward.set(0, 0, -1).applyQuaternion(rotation);
      return Math.atan2(-forward.x, -forward.z);
    }
  };
}

function createRingGeometry() {
  const ring = new THREE.RingGeometry(0.13, 0.16, 48);
  ring.rotateX(-Math.PI / 2);
  return ring;
}

export async function createViroView(sdk, canvas) {
  const renderer = await sdk.ViroWebRenderer.create({ canvas, maxPixelRatio: 1 });
  const sceneApi = renderer.scene;
  const root = sceneApi.getRootNode();
  const reticle = sceneApi.createNode();
  const anchor = sceneApi.createNode();
  const transform = sceneApi.createNode();
  const model = sceneApi.createNode();
  sceneApi.addChildNode(root, reticle);
  sceneApi.addChildNode(root, anchor);
  sceneApi.addChildNode(anchor, transform);
  sceneApi.addChildNode(transform, model);
  sceneApi.setNodeVisible(reticle, false);
  sceneApi.setNodeVisible(anchor, false);

  const ring = createRingGeometry();
  const geometry = sceneApi.createGeometry(
    ring.attributes.position.array, ring.attributes.normal.array, ring.attributes.uv.array,
    Uint32Array.from(ring.index.array)
  );
  ring.dispose();
  const material = sceneApi.createMaterial();
  sceneApi.setMaterialLightingModel(material, sdk.ViroLightingModel.Constant);
  sceneApi.setGeometryMaterial(geometry, material);
  sceneApi.setNodeGeometry(reticle, geometry);
  const ambient = sceneApi.createLight(sdk.ViroLightType.Ambient);
  sceneApi.setLightIntensity(ambient, 850);
  sceneApi.addLightToNode(root, ambient);
  const directional = sceneApi.createLight(sdk.ViroLightType.Directional);
  sceneApi.setLightDirection(directional, -0.5, -1, -0.3);
  sceneApi.setLightIntensity(directional, 650);
  sceneApi.addLightToNode(root, directional);
  let reticleVisible = false;
  let reticleReady;
  let anchorVisible = false;

  return {
    sceneApi,
    async load(scenario) {
      const { x, y, z } = scenario.position;
      const response = await fetch(scenario.asset);
      if (!response.ok || !await renderer.loadModel(
        model, new Uint8Array(await response.arrayBuffer()), sdk.ViroModelFormat.GLB
      )) {
        throw new Error("Das GLB-Modell konnte in Viro nicht geladen werden.");
      }
      const bounds = sceneApi.getNodeBoundingBox(model);
      if (!bounds) throw new Error("Viro konnte die Modellgrenzen nicht ermitteln.");
      sceneApi.setNodePosition(model, -(bounds.minX + bounds.maxX) / 2, -bounds.minY, -(bounds.minZ + bounds.maxZ) / 2);
      sceneApi.setNodePosition(transform, x, y, z);
      sceneApi.setNodeRotation(transform, 0, scenario.rotation, 0);
      sceneApi.setNodeScale(transform, scenario.scale, scenario.scale, scenario.scale);
    },
    showReticle(position, ready) {
      const visible = Boolean(position);
      if (reticleVisible !== visible) {
        sceneApi.setNodeVisible(reticle, visible);
        reticleVisible = visible;
      }
      if (position) {
        sceneApi.setNodePosition(reticle, position[0], position[1] + 0.006, position[2]);
        if (reticleReady !== ready) {
          sceneApi.setMaterialDiffuseColor(material, ...(ready ? [0.02, 0.8, 0.37, 1] : [1, 0.7, 0.12, 1]));
          reticleReady = ready;
        }
      }
    },
    setAnchor(position, yaw, visible) {
      if (anchorVisible !== visible) {
        sceneApi.setNodeVisible(anchor, visible);
        anchorVisible = visible;
      }
      if (position) {
        sceneApi.setNodePosition(anchor, ...position);
        sceneApi.setNodeRotation(anchor, 0, THREE.MathUtils.radToDeg(yaw), 0);
      }
    },
    render() {},
    dispose: () => renderer.dispose()
  };
}

export function createThreeView(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false });
  const camera = new THREE.PerspectiveCamera();
  const scene = new THREE.Scene();
  const ring = new THREE.Mesh(createRingGeometry(), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const anchor = new THREE.Group();
  const transform = new THREE.Group();
  const sun = new THREE.DirectionalLight(0xffffff, 1.5);
  sun.position.set(3, 5, 2);
  anchor.add(transform);
  scene.add(ring, anchor, sun, new THREE.HemisphereLight(0xffffff, 0xaaaaaa, 1.5));
  ring.visible = anchor.visible = false;
  let intrinsics;
  let size;
  let overlayDrawn = false;

  function resize() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!intrinsics || !width || !height || (size?.width === width && size.height === height)) return;
    size = { width, height };
    const { fx, fy, cx, cy, w, h } = intrinsics;
    const displayScale = Math.max(width / w, height / h);
    const cropX = (w * displayScale - width) / 2;
    const cropY = (h * displayScale - height) / 2;
    const left = (cx * displayScale - cropX) / (fx * displayScale);
    const top = (cy * displayScale - cropY) / (fy * displayScale);
    const near = 0.02;
    camera.projectionMatrix.makePerspective(-left * near, (width / (fx * displayScale) - left) * near,
      top * near, (top - height / (fy * displayScale)) * near, near, 250);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    renderer.setSize(width, height, false);
  }

  return {
    setIntrinsics(calibration) {
      intrinsics = calibration;
      size = undefined;
    },
    setCameraPose({ position, quaternion }) {
      camera.position.fromArray(position);
      camera.quaternion.fromArray(quaternion);
    },
    async load(scenario) {
      const { GLTFLoader } = await import("../../vendor/three/examples/jsm/loaders/GLTFLoader.js");
      const { scene: model } = await new GLTFLoader().loadAsync(scenario.asset);
      const bounds = new THREE.Box3().setFromObject(model, true);
      if (bounds.isEmpty()) throw new Error("Das GLB-Modell enthält keine Geometrie.");
      const center = bounds.getCenter(new THREE.Vector3());
      model.position.sub(new THREE.Vector3(center.x, bounds.min.y, center.z));
      transform.position.copy(scenario.position);
      transform.rotation.y = THREE.MathUtils.degToRad(scenario.rotation);
      transform.scale.setScalar(scenario.scale);
      transform.add(model);
    },
    showReticle(position, ready) {
      ring.visible = Boolean(position);
      if (position) {
        ring.position.set(position[0], position[1] + 0.006, position[2]);
        ring.material.color.setHex(ready ? 0x06cc5e : 0xffb31f);
      }
    },
    setAnchor(position, yaw, visible) {
      anchor.visible = visible;
      if (position) {
        anchor.position.fromArray(position);
        anchor.rotation.y = yaw;
      }
    },
    render() {
      const hasOverlay = ring.visible || anchor.visible;
      if (!hasOverlay && !overlayDrawn) return;
      resize();
      renderer.render(scene, camera);
      overlayDrawn = hasOverlay;
    },
    dispose() {
      ring.geometry.dispose();
      ring.material.dispose();
      renderer.dispose();
    }
  };
}
