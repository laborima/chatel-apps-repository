"""Prints of the windsurf board and of the rider's vest (numpy + Pillow). No logos or lettering: the model is mirrored on
starboard tack. Run: python board_print.py  ->  ../textures/{board_print,pad_print,vest_print,vest_normal}.png
board_print: left half = deck, right half = hull; u across the board (0.39 m each side of the centre line), v from tail to nose."""
import os, numpy as np
from PIL import Image, ImageDraw, ImageFilter

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "textures")
ORANGE, BLACK, TEAL, WHITE = (238, 74, 20), (17, 19, 22), (20, 150, 158), (240, 242, 240)

def board(W=1024, H=1536, SS=2):
    im = Image.new("RGB", (W * SS, H * SS), ORANGE); d = ImageDraw.Draw(im); h = W * SS // 2
    def poly(side, pts, col):
        """pts: (x in half widths -1..1, v 0 tail .. 1 nose), mirrored on both sides of the centre line."""
        for m in (1, -1):
            d.polygon([(side * h + h / 2 + m * x * h / 2, (1 - v) * H * SS) for x, v in pts], fill=col)
    # deck: orange, a black nose cut in a deep V, edged in white then teal; a dark tail under the pads
    poly(0, [(0, .660), (1, .800), (1, 1), (0, 1)], TEAL)
    poly(0, [(0, .690), (1, .830), (1, 1), (0, 1)], WHITE)
    poly(0, [(0, .702), (1, .842), (1, 1), (0, 1)], BLACK)
    poly(0, [(0, 0), (1, 0), (1, .055), (0, .085)], BLACK)
    # two long flashes along the rails, from the mast track back to the straps
    poly(0, [(.60, .33), (.68, .33), (.80, .70), (.74, .70)], WHITE)
    poly(0, [(.72, .28), (.90, .24), (.94, .74), (.86, .70)], BLACK)
    # hull: white, orange nose and tail wedges, a teal arrow
    d.rectangle([h, 0, 2 * h, H * SS], fill=WHITE)
    poly(1, [(0, .60), (1, .78), (1, 1), (0, 1)], ORANGE)
    poly(1, [(0, .55), (1, .73), (1, .755), (0, .575)], TEAL)
    poly(1, [(.45, 0), (1, 0), (1, .34), (.62, .22)], ORANGE)
    poly(1, [(.40, 0), (.45, 0), (.62, .22), (.58, .24)], BLACK)
    return im.resize((W, H), Image.LANCZOS)

def pad(N=512):
    """EVA pad: dark grey, diamond grooves, a teal line near the edge."""
    yy, xx = np.mgrid[0:N, 0:N]
    g = np.minimum(np.abs((xx + yy) % 36 - 18), np.abs((xx - yy) % 36 - 18)) / 18
    v = 26 + 20 * np.clip(g * 4, 0, 1)
    px = np.repeat(v[..., None], 3, 2) * np.array([1, 1.03, 1.08])
    e = np.minimum.reduce([xx, yy, N - 1 - xx, N - 1 - yy])
    px[(e > 14) & (e < 24)] = TEAL; px[e <= 14] = (22, 24, 27)
    return Image.fromarray(np.clip(px, 0, 255).astype(np.uint8))

def vest(W=1024, H=512):
    """Impact vest (after Matthieu's own): navy, vertical ribs on the chest, soft foam blocks below, a front zip.
    u: turn round the torso (0.5 = front), v: waist to shoulders. Returns the colours and the normal map."""
    yy, xx = np.mgrid[0:H, 0:W]; u = xx / W; v = 1 - yy / H
    hgt = np.where(v > .42, .5 + .5 * np.abs(np.sin(u * np.pi * 88)) ** .6, 0)
    blk = np.minimum(np.abs(((v - .02) * 7.5) % 1 - .5), .5)             # foam blocks: rounded pillows, a groove between
    hgt = np.where(v <= .42, 1 - np.clip((blk - .34) * 7, 0, 1) ** 2, hgt)
    for c in (.36, .64, .18, .82):                                       # princess seams
        hgt *= np.clip(np.abs(u - c) * W / 7, .25, 1)
    zipd = np.abs(u - .5) * W
    hgt = np.where(zipd < 9, .4 + .6 * ((yy // 4) % 2) * (zipd < 4), hgt)
    base = np.array([26, 33, 52], float); px = base * (.62 + .5 * hgt)[..., None]
    px[zipd < 4] = (92, 98, 108)
    px[(v > .945) | (v < .03)] = (12, 14, 19)
    for c in (.36, .64): px[np.abs(u - c) * W < 1.6] = (44, 54, 80)
    b = np.asarray(Image.fromarray((hgt * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.4))).astype(float) / 255
    gx, gy = np.gradient(b, axis=1) * 5, np.gradient(b, axis=0) * 5
    n = np.dstack([-gx, gy, np.ones_like(b)]); n /= np.linalg.norm(n, axis=2, keepdims=True)
    return Image.fromarray(np.clip(px, 0, 255).astype(np.uint8)), Image.fromarray(((n * .5 + .5) * 255).astype(np.uint8))

if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    board().save(f"{OUT}/board_print.png", optimize=True); pad().save(f"{OUT}/pad_print.png", optimize=True)
    c, n = vest(); c.save(f"{OUT}/vest_print.png", optimize=True); n.save(f"{OUT}/vest_normal.png", optimize=True)
    print("wrote", OUT)
