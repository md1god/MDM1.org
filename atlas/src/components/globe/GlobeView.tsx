import { Suspense, useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls, Stars, useTexture } from "@react-three/drei";
import * as THREE from "three";
import { findPlace, places } from "@/data/places";
import { useGlobe } from "@/lib/globe-store";
import { FOCUS_DISTANCE, HOME_POSITION, easeInOutCubic, latLngToVector } from "@/components/globe/geo";

const MARKER = "#e7c36a";
const MARKER_HOT = "#fff6d8";
const FLIGHT_SECONDS = 1.15;

const _camDir = new THREE.Vector3();
const _normal = new THREE.Vector3();
const _from = new THREE.Vector3();
const _to = new THREE.Vector3();
const _dirA = new THREE.Vector3();
const _dirB = new THREE.Vector3();

function makeRadialTexture(stops: Array<[number, string]>): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (!ctx) return new THREE.CanvasTexture(canvas);
  const grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [offset, color] of stops) grad.addColorStop(offset, color);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeRingTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (!ctx) return new THREE.CanvasTexture(canvas);
  ctx.clearRect(0, 0, 128, 128);
  ctx.strokeStyle = "rgba(94, 224, 197, 0.95)";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(64, 64, 48, 0, Math.PI * 2);
  ctx.stroke();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const atmosphereVertex = /* glsl */ `
  varying vec3 vNormal;
  void main() {
    vNormal = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const atmosphereFragment = /* glsl */ `
  varying vec3 vNormal;
  void main() {
    float rim = pow(0.68 - dot(vNormal, vec3(0.0, 0.0, 1.0)), 2.6);
    gl_FragColor = vec4(0.49, 0.74, 1.0, clamp(rim, 0.0, 1.0) * 0.85);
  }
`;

function Earth() {
  const [colorMap, normalMap, specMap] = useTexture([
    "/earth/earth_atmos_2048.jpg",
    "/earth/earth_normal_2048.jpg",
    "/earth/earth_specular_2048.jpg",
  ]);
  const gl = useThree((state) => state.gl);
  const normalScale = useMemo(() => new THREE.Vector2(0.7, 0.7), []);
  const geometry = useMemo(() => {
    const geo = new THREE.SphereGeometry(1, 80, 64);
    geo.computeTangents();
    return geo;
  }, []);

  useEffect(() => () => geometry.dispose(), [geometry]);

  useEffect(() => {
    colorMap.colorSpace = THREE.SRGBColorSpace;
    colorMap.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
    normalMap.colorSpace = THREE.NoColorSpace;
    specMap.colorSpace = THREE.NoColorSpace;
    colorMap.needsUpdate = true;
    useGlobe.getState().setSceneReady(true);
  }, [colorMap, normalMap, specMap, gl]);

  return (
    <mesh geometry={geometry}>
      <meshPhongMaterial
        map={colorMap}
        normalMap={normalMap}
        normalScale={normalScale}
        specularMap={specMap}
        specular="#9eb6c8"
        shininess={14}
      />
    </mesh>
  );
}

function Clouds() {
  const clouds = useTexture("/earth/earth_clouds_1024.png");
  const ref = useRef<THREE.Mesh>(null);
  const reduced = useGlobe((state) => state.reducedMotion);

  useEffect(() => {
    clouds.colorSpace = THREE.NoColorSpace;
  }, [clouds]);

  useFrame((_, delta) => {
    const mesh = ref.current;
    if (!mesh || reduced) return;
    mesh.rotation.y += Math.min(delta, 0.05) * 0.012;
  });

  return (
    <mesh ref={ref} scale={1.01}>
      <sphereGeometry args={[1, 64, 48]} />
      <meshPhongMaterial
        alphaMap={clouds}
        transparent
        opacity={0.42}
        depthWrite={false}
        color="#f4f7fb"
        side={THREE.FrontSide}
      />
    </mesh>
  );
}

function Atmosphere() {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: atmosphereVertex,
        fragmentShader: atmosphereFragment,
        transparent: true,
        side: THREE.BackSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    [],
  );

  useEffect(() => () => material.dispose(), [material]);

  return (
    <mesh scale={1.13} material={material}>
      <sphereGeometry args={[1, 64, 48]} />
    </mesh>
  );
}

function Marker({
  lat,
  lng,
  id,
  name: _name,
  active,
  glow,
  ring,
}: {
  lat: number;
  lng: number;
  id: string;
  name: string;
  active: boolean;
  glow: THREE.Texture;
  ring: THREE.Texture;
}) {
  const root = useRef<THREE.Group>(null);
  const halo = useRef<THREE.Sprite>(null);
  const ringRef = useRef<THREE.Sprite>(null);
  const position = useMemo(() => latLngToVector(lat, lng, 1.012, new THREE.Vector3()), [lat, lng]);

  useFrame(({ camera, clock }) => {
    const group = root.current;
    if (!group) return;
    _normal.copy(position).normalize();
    _camDir.copy(camera.position).normalize();
    group.visible = _normal.dot(_camDir) > 0.08;
    const pulse = 1 + Math.sin(clock.elapsedTime * 2.1 + lat) * 0.08;
    if (halo.current) {
      const size = (active ? 0.16 : 0.075) * pulse;
      halo.current.scale.set(size, size, 1);
    }
    if (ringRef.current) {
      const size = 0.11 + Math.sin(clock.elapsedTime * 1.6) * 0.012;
      ringRef.current.scale.set(size, size, 1);
    }
  });

  return (
    <group ref={root} position={position}>
      <mesh
        onClick={(event) => {
          event.stopPropagation();
          useGlobe.getState().requestFocus(id);
        }}
        onPointerOver={(event) => {
          event.stopPropagation();
          document.body.style.cursor = "pointer";
        }}
        onPointerOut={() => {
          document.body.style.cursor = "";
        }}
      >
        <sphereGeometry args={[0.046, 12, 12]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      <sprite ref={halo}>
        <spriteMaterial
          map={glow}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          color={active ? MARKER_HOT : MARKER}
          toneMapped={false}
        />
      </sprite>
      <mesh>
        <sphereGeometry args={[active ? 0.012 : 0.007, 16, 16]} />
        <meshBasicMaterial color={active ? MARKER_HOT : MARKER} toneMapped={false} />
      </mesh>
      {active ? (
        <sprite ref={ringRef}>
          <spriteMaterial map={ring} transparent depthWrite={false} toneMapped={false} />
        </sprite>
      ) : null}
    </group>
  );
}

function Markers() {
  const activeId = useGlobe((state) => state.activeId);
  const glow = useMemo(
    () =>
      makeRadialTexture([
        [0, "rgba(255,255,255,1)"],
        [0.18, "rgba(255,236,190,0.95)"],
        [0.42, "rgba(231,195,106,0.28)"],
        [1, "rgba(231,195,106,0)"],
      ]),
    [],
  );
  const ring = useMemo(() => makeRingTexture(), []);

  useEffect(
    () => () => {
      glow.dispose();
      ring.dispose();
    },
    [glow, ring],
  );

  return (
    <group>
      {places.map((place) => (
        <Marker
          key={place.id}
          id={place.id}
          name={place.name}
          lat={place.lat}
          lng={place.lng}
          active={place.id === activeId}
          glow={glow}
          ring={ring}
        />
      ))}
    </group>
  );
}

function CameraDirector() {
  const camera = useThree((state) => state.camera);
  const controls = useThree((state) => state.controls) as {
    target: THREE.Vector3;
    update: () => void;
  } | null;
  const flightToken = useGlobe((state) => state.flightToken);
  const interactToken = useGlobe((state) => state.interactToken);
  const reduced = useGlobe((state) => state.reducedMotion);
  const flight = useRef<{ t: number; dur: number } | null>(null);

  useEffect(() => {
    flight.current = null;
  }, [interactToken]);

  useEffect(() => {
    if (flightToken === 0) return;
    const { flightKind, activeId } = useGlobe.getState();
    _from.copy(camera.position);
    if (flightKind === "place") {
      const place = findPlace(activeId);
      if (!place) return;
      latLngToVector(place.lat, place.lng, FOCUS_DISTANCE, _to);
    } else {
      _to.copy(HOME_POSITION);
    }
    flight.current = { t: 0, dur: reduced ? 0.01 : FLIGHT_SECONDS };
  }, [flightToken, camera, reduced]);

  useFrame((_, rawDelta) => {
    const current = flight.current;
    if (!current) return;
    const delta = Math.min(rawDelta, 0.05);
    current.t = Math.min(1, current.t + delta / current.dur);
    const eased = easeInOutCubic(current.t);
    const dist = THREE.MathUtils.lerp(_from.length(), _to.length(), eased);
    _dirA.copy(_from).normalize();
    _dirB.copy(_to).normalize();
    _dirA.lerp(_dirB, eased).normalize().multiplyScalar(dist);
    camera.position.copy(_dirA);
    camera.lookAt(0, 0, 0);
    if (current.t >= 1) {
      flight.current = null;
      if (controls) {
        controls.target.set(0, 0, 0);
        controls.update();
      }
    }
  });

  return null;
}

function Scene() {
  const autoRotate = useGlobe((state) => state.autoRotate);
  const reduced = useGlobe((state) => state.reducedMotion);

  return (
    <>
      <color attach="background" args={["#05070c"]} />
      <fog attach="fog" args={["#05070c", 12, 32]} />
      <ambientLight intensity={0.46} color="#d5e2f2" />
      <hemisphereLight args={["#c9dcff", "#2a241c", 0.42]} />
      <directionalLight position={[4.2, 1.8, 2.6]} intensity={1.05} color="#fff4e4" />
      <directionalLight position={[-3.4, -0.8, -2.2]} intensity={0.22} color="#8eb6e8" />
      <Stars
        radius={50}
        depth={24}
        count={reduced ? 700 : 1400}
        factor={2.4}
        saturation={0}
        fade
        speed={reduced ? 0 : 0.25}
      />
      <Earth />
      <Clouds />
      <Atmosphere />
      <Markers />
      <OrbitControls
        makeDefault
        enablePan={false}
        enableDamping
        dampingFactor={0.08}
        rotateSpeed={0.55}
        zoomSpeed={0.65}
        minDistance={1.45}
        maxDistance={5.4}
        minPolarAngle={0.18}
        maxPolarAngle={Math.PI - 0.18}
        autoRotate={autoRotate}
        autoRotateSpeed={0.38}
        onStart={() => useGlobe.getState().onUserInteract()}
      />
      <CameraDirector />
    </>
  );
}

export function GlobeView() {
  return (
    <Canvas
      dpr={[1, 1.75]}
      camera={{
        fov: 42,
        near: 0.1,
        far: 60,
        position: [HOME_POSITION.x, HOME_POSITION.y, HOME_POSITION.z],
      }}
      gl={{
        antialias: true,
        alpha: false,
        powerPreference: "high-performance",
        stencil: false,
      }}
      onCreated={({ gl, camera }) => {
        gl.setClearColor("#05070c");
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.12;
        camera.lookAt(0, 0, 0);
      }}
    >
      <Suspense fallback={null}>
        <Scene />
      </Suspense>
    </Canvas>
  );
}
