// Scene layout constants (metres, Y up, mean sea level y = 0). See SCENE-BRIEF.md section 3.
export const CAM = {
  pos: [9, 2.6, 0],
  // Brief: look at (0, 1.6, -45). Nudged so the island centre sits at ~1/3 of the width and the horizon at ~42 % from the top,
  // still keeping the person on the front beach, with the camera seeing their back exactly (person faces along the camera → person ray).
  // Director 2026-11-21: vertical FOV 30° (person ~58 px at 1080p), KEEP the camera position (the shot angle of the person impostor
  // depends on it), only re-aim: island centre at ~38 % of the width, horizon ~42 % from the top.
  target: [5.2, 0.67, -45],
  fov: 30,
  near: 0.5,
  far: 9000,
};

export const ISLAND = { cx: 0, cz: -45, radius: 12.6, hmax: 2.2 };

// Person sits on a driftwood log on the front beach; faces along the camera → person ray.
export const PERSON = { x: -1.5, z: -33.2 };
// Campfire in front of the person (farther from the camera), shifted slightly left so their back does not hide it all.
export const FIRE = { x: -2.68, z: -34.93 }; // O + 2,0 m along the view direction + 0,6 m to the person's left (head turned left)

// Direction the wind blows TOWARD (horizontal): right to left across the frame, slightly toward the camera.
export const WIND_DIR = (() => { const x = -1, z = 0.32, l = Math.hypot(x, z); return [x / l, z / l]; })();

// Shore texture region (height + distance to shore), centred on the island centre.
export const SHORE_TEX = { size: 96, res: 256 };
