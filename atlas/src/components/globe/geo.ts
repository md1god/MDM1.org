import * as THREE from "three";

const DEG = Math.PI / 180;

/** Matches three.js SphereGeometry + equirectangular Earth (Greenwich at center). */
export function latLngToVector(
  lat: number,
  lng: number,
  radius: number,
  target: THREE.Vector3,
): THREE.Vector3 {
  const theta = (90 - lat) * DEG;
  const phi = (lng + 180) * DEG;
  const sinTheta = Math.sin(theta);
  return target.set(
    -sinTheta * Math.cos(phi) * radius,
    Math.cos(theta) * radius,
    sinTheta * Math.sin(phi) * radius,
  );
}

export const HOME_DISTANCE = 2.85;
export const FOCUS_DISTANCE = 1.78;

export const HOME_POSITION = latLngToVector(16, 38, HOME_DISTANCE, new THREE.Vector3());

export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}
