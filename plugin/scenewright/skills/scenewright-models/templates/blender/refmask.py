# refmask.py — load an image and extract the silhouette (mask) for render_views.py and measure_ref.py. Runs in Blender's
# Python (bpy to read PNG/JPEG, Blender's bundled numpy). Written for scenewright-models, free to use.
#
# mask_of: image with alpha → alpha > 0.5; photo → flood fill from the border through pixels near the background color
# (threshold tol), plus enclosed background regions (inside handles, holes) that are large, very close to the background
# color and flat. Photos should have a single-color background that differs from the object.

import bpy
import numpy as np

def load_rgba(path):
    img = bpy.data.images.load(path, check_existing=False)
    w, h = img.size
    a = np.empty(w * h * 4, dtype=np.float32); img.pixels.foreach_get(a)
    bpy.data.images.remove(img)
    return a.reshape(h, w, 4)

def mask_of(rgba, tol=0.12):
    alpha = rgba[..., 3]
    if alpha.min() < 0.5 and alpha.max() > 0.5:          # real alpha channel
        return alpha > 0.5
    # photo: flood from the border; pixels close to the background color are background
    rgb = rgba[..., :3]
    border = np.concatenate([rgb[0], rgb[-1], rgb[:, 0], rgb[:, -1]])
    bg = np.median(border, axis=0)
    dist = np.linalg.norm(rgb - bg, axis=2)
    similar = dist < tol
    def flood(seed):
        reach = seed & similar
        for _ in range(4 * max(rgb.shape[:2])):
            grown = reach.copy()
            grown[1:] |= reach[:-1]; grown[:-1] |= reach[1:]; grown[:, 1:] |= reach[:, :-1]; grown[:, :-1] |= reach[:, 1:]
            grown &= similar
            if (grown == reach).all(): break
            reach = grown
        return reach
    edge = np.zeros_like(similar); edge[0] = edge[-1] = True; edge[:, 0] = edge[:, -1] = True
    bg_mask = flood(edge)
    # enclosed background (inside handles, between slats, holes): background-colored and large enough → background too;
    # small same-colored spots on the body (highlights, gray patches) stay object
    left = similar & ~bg_mask
    min_area = 0.002 * similar.size
    while left.any():
        y, x = np.argwhere(left)[0]
        seed = np.zeros_like(similar); seed[y, x] = True
        comp = flood(seed) & left
        if comp.sum() >= min_area:
            d = dist[comp]
            # real background: very close to the background color and flat; gray patches on the body deviate more and have shading
            if d.mean() < 0.4 * tol and d.std() < 0.25 * tol: bg_mask |= comp
        left &= ~comp
    return ~bg_mask

def norm_crop(m, n=256):
    ys, xs = np.nonzero(m)
    if len(xs) == 0: return np.zeros((n, n), bool), 0.0
    c = m[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    h, w = c.shape
    yi = (np.arange(n) * h / n).astype(int); xi = (np.arange(n) * w / n).astype(int)
    return c[yi][:, xi], h / w
