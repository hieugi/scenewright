# compose.py — stack the reference (cropped to the house) above our render. Runs in Blender's Python (numpy).
import bpy, sys, numpy as np
a = sys.argv[sys.argv.index("--") + 1:]
ref, ours, out = a[0], a[1], a[2]
crop = [int(v) for v in a[3].split(",")]            # x0,y0,x1,y1 (pixels, top-left origin) on the reference image
def load(p):
    im = bpy.data.images.load(p); w, h = im.size
    px = np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4)[::-1]   # to a top-left origin
    return px
def resize(px, W):
    h, w = px.shape[:2]; H = int(h * W / w)
    ys = (np.arange(H) * h / H).astype(int); xs = (np.arange(W) * w / W).astype(int)
    return px[ys][:, xs]
r = load(ref); x0, y0, x1, y1 = crop; r = r[y0:y1, x0:x1]
o = load(ours)
W = 1000; r, o = resize(r, W), resize(o, W)
gap = np.ones((12, W, 4), np.float32)
img = np.concatenate([r, gap, o], 0)[::-1]
H = img.shape[0]
outim = bpy.data.images.new("cmp", W, H, alpha=True); outim.pixels = img.ravel().tolist()
outim.filepath_raw = out; outim.file_format = "PNG"; outim.save()
print("saved", out, W, H)
