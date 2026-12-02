// Sitting in a car: bends the character's legs, hips and arms into a driving (or riding) pose on top of
// whatever animation is playing. It works on any rig: each bone is turned in world space so that it
// points where it should (thighs forward, shins down to the pedals, hands to the wheel), so it doesn't
// matter how a model's bones are oriented.
import * as THREE from 'three';

const key = n => String(n).replace(/^mixamorig:?/i, '');
const NAMES = ['Hips', 'Spine', 'Neck', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightArm', 'RightForeArm', 'RightHand'];
function bones(ch) {
  if (ch._seatBones?.model === ch.model) return ch._seatBones;
  const b = { model: ch.model };
  ch.model?.traverse(o => { if (o.isBone) { const k = key(o.name); if (NAMES.includes(k) && !b[k]) b[k] = o; } });
  return (ch._seatBones = b);
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _q = new THREE.Quaternion(), _p = new THREE.Quaternion(), _w = new THREE.Quaternion(), ID = new THREE.Quaternion();
// turn `bone` (towards `child`) so it points along `dir` (world), by weight w
function aim(bone, child, dir, w) {
  if (!bone || !child || w <= 0) return;
  bone.updateWorldMatrix(true, false); child.updateWorldMatrix(false, false);
  bone.getWorldPosition(_a); child.getWorldPosition(_b);
  const cur = _b.sub(_a); if (cur.lengthSq() < 1e-10) return;
  _q.setFromUnitVectors(cur.normalize(), dir.clone().normalize());
  if (w < 1) _q.slerpQuaternions(ID, _q, w);
  bone.getWorldQuaternion(_w); _w.premultiply(_q);
  bone.parent.getWorldQuaternion(_p);
  bone.quaternion.copy(_p.invert().multiply(_w));
  bone.updateWorldMatrix(false, true);
}

// ch: Character. yaw: the car's heading. w: 0 = standing … 1 = fully seated. driver: hands on the wheel.
// Returns the hips' offset from the character's root (world, after posing).
export function seatPose(ch, yaw, w, driver = true, tilt = null) {      // tilt: the vehicle's rotation (helicopters bank, boats lean)
  const B = bones(ch);
  if (!B.Hips) return new THREE.Vector3(0, 0.9, 0);
  const F = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)), L = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)), U = new THREE.Vector3(0, 1, 0);
  if (tilt) { F.set(0, 0, 1).applyQuaternion(tilt); L.set(1, 0, 0).applyQuaternion(tilt); U.set(0, 1, 0).applyQuaternion(tilt); }
  const v = (f, u, l = 0) => F.clone().multiplyScalar(f).addScaledVector(U, u).addScaledVector(L, l);
  ch.root.updateMatrixWorld(true);
  aim(B.Spine, B.Neck, v(-0.22, 1), w);                                  // leaning back into the seat
  for (const [s, side] of [['Left', 1], ['Right', -1]]) {
    aim(B[s + 'UpLeg'], B[s + 'Leg'], v(1, 0.12, side * 0.12), w);        // thighs forward along the seat
    aim(B[s + 'Leg'], B[s + 'Foot'], v(0.75, -0.65, side * 0.05), w);     // shins down to the pedals
    if (driver) {
      aim(B[s + 'Arm'], B[s + 'ForeArm'], v(0.55, -0.55, side * 0.18), w); // upper arms forward
      aim(B[s + 'ForeArm'], B[s + 'Hand'], v(0.9, 0.3, -side * 0.28), w);  // forearms up to the wheel
    } else {
      aim(B[s + 'Arm'], B[s + 'ForeArm'], v(0.25, -1, side * 0.12), w);    // arms resting
      aim(B[s + 'ForeArm'], B[s + 'Hand'], v(1, -0.25, -side * 0.15), w);  // hands on the lap
    }
  }
  B.Hips.updateWorldMatrix(true, false);
  return B.Hips.getWorldPosition(new THREE.Vector3()).sub(ch.root.getWorldPosition(new THREE.Vector3()));
}
