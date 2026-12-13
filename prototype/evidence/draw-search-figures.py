"""Render three original print figures from compare-search.cjs output (Pillow)."""
import argparse
import json
import math
from functools import lru_cache
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
W = 1920
DPI = 315
INK = (24, 31, 39)
MUTED = (62, 70, 80)
GRID = (216, 222, 227)
AXIS = (80, 90, 100)
BLUE = (22, 72, 107)
ORANGE = (166, 75, 35)
GRAY = (71, 76, 80)
PAPER = "white"

def find_font(bold):
    names = ([
        "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
        "/usr/share/fonts/truetype/liberation2/LiberationSans-Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "C:/Windows/Fonts/arialbd.ttf",
    ] if bold else [
        "/System/Library/Fonts/Supplemental/Arial.ttf",
        "/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "C:/Windows/Fonts/arial.ttf",
    ])
    for name in names:
        if Path(name).is_file():
            return name
    raise FileNotFoundError("Install Arial, Liberation Sans or DejaVu Sans for Ukrainian labels.")

@lru_cache(maxsize=32)
def face(size, bold=False):
    return ImageFont.truetype(find_font(bold), size)

def label(draw, pos, s, size=38, color=INK, anchor="mm", bold=False, halo=0):
    draw.text(pos, s, font=face(size, bold), fill=color, anchor=anchor,
              stroke_width=halo, stroke_fill=PAPER)

def rotated_title(im, x, y, text, size=44):
    f = face(size)
    bounds = f.getbbox(text)
    canvas = Image.new("RGBA", (bounds[2]-bounds[0]+22, bounds[3]-bounds[1]+22))
    draw = ImageDraw.Draw(canvas)
    draw.text((11-bounds[0], 11-bounds[1]), text, font=f, fill=INK)
    canvas = canvas.rotate(90, expand=True)
    im.paste(canvas, (int(x-canvas.width/2), int(y-canvas.height/2)), canvas)

def line(draw, a, b, color, width=6, dash=None):
    if dash is None:
        draw.line([a, b], fill=color, width=width)
        return
    length = math.dist(a, b)
    if length <= 0:
        return
    step, gap = dash
    start = 0
    while start < length:
        stop = min(start + step, length)
        p = tuple(a[i] + (b[i]-a[i])*start/length for i in (0,1))
        q = tuple(a[i] + (b[i]-a[i])*stop/length for i in (0,1))
        draw.line([p, q], fill=color, width=width)
        start += step + gap

def marker(draw, xy, color, shape, r=10):
    x, y = xy
    rect = (x-r, y-r, x+r, y+r)
    if shape == "circle":
        draw.ellipse(rect, fill=PAPER, outline=color, width=5)
    elif shape == "square":
        draw.rectangle(rect, fill=PAPER, outline=color, width=5)

def legend(draw, y, items):
    dimensions = []
    for msg, color, dash, shape in items:
        dimensions.append(90+20+draw.textlength(msg, font=face(39)))
    space = 87
    x = (W - sum(dimensions) - space*(len(items)-1))/2
    for (msg, color, dash, shape), width in zip(items, dimensions):
        line(draw, (x, y), (x+90, y), color, 7, dash)
        if shape:
            marker(draw, (x+45, y), color, shape, 10)
        label(draw, (x+110, y), msg, 39, anchor="lm")
        x += width + space

def save_png(im, folder, name):
    im.save(folder/name, dpi=(DPI, DPI), optimize=True)

def trace_figure(data, folder):
    im = Image.new("RGB", (W, 805), PAPER)
    d = ImageDraw.Draw(im)
    legend(d, 40, [("Мітка d(D)", BLUE, None, "circle"),
                   ("Мітка d(E)", ORANGE, (24, 14), "square")])
    top, bottom = 168, 595
    y = lambda n: bottom - n / 11 * (bottom-top)
    panels = [
        ("3", (166, 934), "Клас 3 · фарба"),
        ("8", (1113, 1845), "Клас 8 · очищувач"),
    ]
    for hazard, (left, right), title in panels:
        steps = data["trace"][hazard]["steps"]
        plot_width = right-left
        px = lambda i: left + 36 + i * (plot_width-79)/(len(steps)-1)
        label(d, ((left+right)/2, 112), title, 44, bold=True)
        for t in (0, 2, 4, 6, 8, 10):
            line(d, (left, y(t)), (right, y(t)), GRID, 2)
            line(d, (left-10, y(t)), (left, y(t)), AXIS, 3)
            label(d, (left-18, y(t)), str(t), 35, anchor="rm")
        line(d, (left, top), (left, bottom), AXIS, 3)
        line(d, (left, bottom), (right, bottom), AXIS, 3)
        for i, step in enumerate(steps):
            line(d, (px(i), bottom), (px(i), bottom+10), AXIS, 3)
            label(d, (px(i), bottom+36), f'{i+1} · {step["vertex"]}', 35)
        for vertex, color, dash, shape in [("D", BLUE, None, "circle"),
                                          ("E", ORANGE, (22, 12), "square")]:
            points = [(i, s["labelsAfter"][vertex]) for i, s in enumerate(steps)
                      if s["labelsAfter"][vertex] is not None]
            for (prev_i, prev_v), (i, v) in zip(points, points[1:]):
                line(d, (px(prev_i), y(prev_v)), (px(i), y(prev_v)), color, 6, dash)
                line(d, (px(i), y(prev_v)), (px(i), y(v)), color, 6, dash)
            value_before = None
            for i, value in points:
                marker(d, (px(i), y(value)), color, shape, 11)
                if value != value_before:
                    dy = 27 if hazard == "8" and vertex == "E" else -25
                    label(d, (px(i)+19, y(value)+dy), str(value), 34, color,
                          anchor="lm", bold=True, halo=3)
                value_before = value
    rotated_title(im, 44, (top+bottom)/2, "Поточна мітка d(v)", 41)
    label(d, (W/2, 701), "Крок пошуку і вибрана вершина", 43)
    label(d, (W/2, 766), "До першого оновлення мітка дорівнює ∞.", 34, MUTED)
    save_png(im, folder, "01-trace.png")

def sensitivity_figure(data, folder):
    im = Image.new("RGB", (W, 815), PAPER)
    d = ImageDraw.Draw(im)
    styles = {"ACDE": (BLUE, None), "ABDE": (ORANGE, (31, 15)), "ACE": (GRAY, (7, 11))}
    legend(d, 50, [("–".join(s), *setting, None) for s, setting in styles.items()])
    left, right, top, bottom = 165, 1810, 133, 648
    x = lambda n: left + n * (right-left)
    y = lambda n: bottom - (n-3) * (bottom-top)/(16.6-3)
    for t in range(4,17,2):
        line(d, (left, y(t)), (right, y(t)), GRID, 2)
        line(d, (left-11, y(t)), (left, y(t)), AXIS, 3)
        label(d, (left-20, y(t)), str(t), 36, anchor="rm")
    line(d, (left, top), (left, bottom), AXIS, 3)
    line(d, (left, bottom), (right, bottom), AXIS, 3)
    for t, lab in [(0,"0"), (.25,"0,25"), (.5,"0,50"), (.75,"0,75"), (1,"1,00")]:
        line(d, (x(t), bottom), (x(t), bottom+11), AXIS, 3)
        label(d, (x(t), bottom+39), lab, 36)
    line(d, (x(.25), y(6.5)), (x(.25), bottom), AXIS, 3, (11,10))
    for row in data["sensitivity"]:
        color, dash = styles[row["name"]]
        line(d, (x(0), y(row["intercept"])), (x(1), y(row["intercept"]+row["slope"])),
             color, 8, dash)
    marker(d, (x(.25), y(6.5)), INK, "circle", 13)
    line(d, (x(.25)+12, y(6.5)+10), (x(.34), y(5.1)), AXIS, 3)
    label(d, (x(.34)+12, y(5.1)+1), "γ = 0,25,   W = 6,5", 38, anchor="lm", halo=4)
    rotated_title(im, 45, (top+bottom)/2, "Зважена оцінка шляху W", 41)
    label(d, (W/2, 769), "Коефіцієнт ризику γ", 44)
    save_png(im, folder, "02-sensitivity.png")

def counts_figure(data, folder):
    im = Image.new("RGB", (W, 835), PAPER)
    d = ImageDraw.Draw(im)
    legend(d, 49, [("Повний перегляд", BLUE, None, "circle"),
                   ("Списки суміжності й купа", ORANGE, (26, 15), "square")])
    left, right, top, bottom = 184, 1831, 142, 656
    x = lambda n: left + n/1670 * (right-left)
    y = lambda v: bottom - (math.log10(v)-1.48)/(7.12-1.48) * (bottom-top)
    for p in range(2,8):
        line(d, (left, y(10**p)), (right, y(10**p)), GRID, 2)
        line(d, (left-10, y(10**p)), (left, y(10**p)), AXIS, 3)
        label(d, (left-32, y(10**p)), "10", 36, anchor="rm")
        label(d, (left-31, y(10**p)-13), str(p), 25, anchor="lm")
    line(d, (left, top), (left, bottom), AXIS, 3)
    line(d, (left, bottom), (right, bottom), AXIS, 3)
    rows = data["grids"]
    for row in rows:
        loc = x(row["nodes"])
        line(d, (loc, bottom), (loc, bottom+10), AXIS, 3)
        label(d, (loc, bottom+40), f'{row["nodes"]:,}'.replace(","," "), 36)
    for mode, color, dash, shape in [("scan", BLUE, None, "circle"),
                                    ("heap", ORANGE, (26,15), "square")]:
        pts = [(x(r["nodes"]), y(r[mode]["edgeInspections"])) for r in rows]
        for a,b in zip(pts, pts[1:]):
            line(d, a, b, color, 8, dash)
        for pt in pts:
            marker(d, pt, color, shape, 12)
        for i in (0, -1):
            val = rows[i][mode]["edgeInspections"]
            xx, yy = pts[i]
            dx = 22 if i == 0 else -15
            dy = (-47 if i == 0 else -35) if mode=="scan" else 28
            label(d, (xx+dx, yy+dy), f'{val:,}'.replace(","," "), 37, color,
                  "lm" if i==0 else "rm", bold=True, halo=3)
    rotated_title(im, 43, (top+bottom)/2, "Огляди ребер (лог. шкала)", 40)
    label(d, (W/2, 773), "Кількість вершин у сітці", 44)
    save_png(im, folder, "03-edge-inspections.png")

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("data", type=Path, nargs="?", default=HERE/"search-results.json")
    parser.add_argument("--out", type=Path, default=HERE)
    args = parser.parse_args()
    args.out.mkdir(exist_ok=True, parents=True)
    data = json.loads(args.data.read_text(encoding="utf-8"))
    trace_figure(data, args.out)
    sensitivity_figure(data, args.out)
    counts_figure(data, args.out)

if __name__ == "__main__":
    main()
