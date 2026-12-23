"""Sail print for the windsurfer (the E_Pace 2025 look, C20 colours), painted in the sail's (u, v) space:
u from the luff (0) to the leech (1), v from the foot (0) to the head (1). No logos or lettering.
Run with any Python that has numpy and Pillow: python sail_print.py  ->  ../textures/sail_print.png"""
import os, numpy as np
from PIL import Image, ImageDraw

BATTENS = (0.14, 0.33, 0.52, 0.70, 0.87)          # same heights as gear_windsurf.py

def curve(pts, n=40):
    """Catmull-Rom through the points: sail panels are cut in long curves, not in straight polygons."""
    p = np.array([pts[0], *pts, pts[-1]], float); out = []
    for i in range(1, len(p) - 2):
        for t in np.linspace(0, 1, n, endpoint=False):
            a, b, c, d = p[i - 1:i + 3]
            out.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return [tuple(q) for q in out] + [tuple(p[-2])]

def paint_sail(W=1024, H=2048, SS=2):
    """Turquoise film above, a clear x-ply window framed in lime below, a violet S-swoosh, violet lower leech and foot."""
    TURQ, VIOL, LIME, CLEAR = (14, 168, 208, 238), (66, 34, 176, 244), (206, 232, 26, 255), (222, 232, 238, 82)
    w, h = W * SS, H * SS
    P = lambda pts: [(u * w, (1 - v) * h) for u, v in pts]
    im = Image.new("RGBA", (w, h), TURQ); d = ImageDraw.Draw(im)
    top = curve([(.05, .40), (.24, .50), (.46, .575), (.66, .52), (.86, .40)])
    leech = curve([(.86, .40), (.875, .27), (.84, .15), (.76, .085)]); foot = curve([(.76, .085), (.5, .075), (.25, .06), (.05, .05)])
    d.polygon(P([(1.0, .60), *curve([(1, .60), (.90, .50), (.86, .40)]), *leech, *foot, (.0, .035), (0, 0), (1, 0)]), fill=VIOL)
    win = top + leech + foot
    d.polygon(P(win), fill=CLEAR)
    d.line(P(win + win[:2]), fill=LIME, width=22 * SS, joint="curve")
    # swoosh: from the luff under the head, an S across the body down to the lower leech, edged in lime
    mid = np.array(curve([(.06, .955), (.30, .84), (.50, .70), (.60, .56), (.76, .44), (1.02, .345)], 60))
    k = np.linspace(0, 1, len(mid)); half = .010 + .046 * np.sin(np.pi * k ** .8) ** .8
    t = np.gradient(mid, axis=0); nrm = np.stack([-t[:, 1], t[:, 0]], 1); nrm /= np.linalg.norm(nrm, axis=1, keepdims=True)
    band = lambda extra: [tuple(q) for q in mid + nrm * (half + extra)[:, None]] + [tuple(q) for q in (mid - nrm * (half + extra * .2)[:, None])[::-1]]
    d.polygon(P(band(.014)), fill=LIME); d.polygon(P(band(0.0)), fill=VIOL)
    # head patch, lime tape along the leech up high, reinforced clew and tack
    d.polygon(P([(0, 1), *curve([(0, .985), (.35, .955), (.70, .925), (1, .88)]), (1, 1)]), fill=VIOL)
    for r, c in ((.17, (24, 26, 34, 255)), (.12, LIME), (.095, (24, 26, 34, 255))):
        d.polygon(P([(1, 0), (1 - r * 1.5, 0), (1 - r * .9, r * .42), (1, r * .62)]), fill=c)
    d.polygon(P([(0, 0), (.16, 0), (.10, .035), (0, .06)]), fill=(24, 26, 34, 255))
    d.line(P([(.992, .16), (.992, .90)]), fill=LIME, width=12 * SS)
    im = im.resize((W, H), Image.LANCZOS)
    px = np.asarray(im).astype(np.float32); yy, xx = np.mgrid[0:H, 0:W]; u, v = xx / W, 1 - yy / H
    # x-ply scrim over the whole film (denser threads on the window, where they show the most)
    grid = np.minimum(np.abs((xx * 1.25 + yy) % 30 - 15), np.abs((xx * 1.25 - yy) % 30 - 15)) < .9
    clear = px[..., 3] < 150
    px[grid & ~clear, :3] = px[grid & ~clear, :3] * .9 + 22
    px[grid & clear] = (196, 208, 214, 150)
    # batten pockets and panel seams
    for b in BATTENS:
        e = np.abs(v - b) * H
        a = np.clip(1 - np.abs(e - 11) / 1.6, 0, 1)[..., None]
        px[..., :3] = px[..., :3] * (1 - .55 * a) + np.array([20, 22, 40]) * .55 * a
        px[..., 3] = np.maximum(px[..., 3], a[..., 0] * 220)
    for s in (.235, .425, .61, .79):
        a = np.clip(1 - np.abs(np.abs(v - s - .02 * np.sin(u * 3)) * H - 3) / 1.2, 0, 1)[..., None]
        px[..., :3] *= 1 - .25 * a; px[..., 3] = np.maximum(px[..., 3], a[..., 0] * 130)
    # soft creases of the film
    rng = np.random.default_rng(3)
    crease = np.asarray(Image.fromarray((rng.random((H // 48, W // 48)) * 255).astype(np.uint8)).resize((W, H), Image.BICUBIC)).astype(np.float32) / 255
    px[..., :3] *= (.93 + .10 * crease)[..., None]
    return Image.fromarray(np.clip(px, 0, 255).astype(np.uint8), "RGBA")

if __name__ == "__main__":
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "textures", "sail_print.png")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    paint_sail().save(out, optimize=True); print("wrote", out)
