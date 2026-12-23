"""Generate the application icon from code (requires Pillow)."""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
BUILD = ROOT / "build"
BUILD.mkdir(exist_ok=True)
S = 1024


def gradient(size, start, end):
    image = Image.new("RGB", (size, size))
    pixels = image.load()
    for y in range(size):
        for x in range(size):
            t = (x * 0.35 + y * 0.65) / size
            pixels[x, y] = tuple(
                round(a + (b - a) * t) for a, b in zip(start, end)
            )
    return image


def polygon(draw, points, fill):
    draw.polygon([(round(x), round(y)) for x, y in points], fill=fill)


icon = Image.new("RGBA", (S, S), (0, 0, 0, 0))
background = gradient(S, (24, 49, 59), (12, 26, 37)).convert("RGBA")
mask = Image.new("L", (S, S), 0)
ImageDraw.Draw(mask).rounded_rectangle((52, 52, S - 52, S - 52), 212, fill=255)
icon.paste(background, (0, 0), mask)

# Soft glow behind the isometric tile.
glow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
polygon(
    ImageDraw.Draw(glow),
    [(512, 185), (805, 362), (512, 546), (219, 362)],
    (80, 211, 183, 140),
)
glow = glow.filter(ImageFilter.GaussianBlur(54))
icon = Image.alpha_composite(icon, glow)

# Draw the grid on its own layer so its alpha actually blends with the card.
grid_layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
grid_draw = ImageDraw.Draw(grid_layer)
for offset in range(150, 920, 84):
    grid_draw.line([(126, offset), (898, offset)], fill=(143, 193, 195, 28), width=3)
    grid_draw.line([(offset, 126), (offset, 898)], fill=(143, 193, 195, 28), width=3)
icon = Image.alpha_composite(icon, grid_layer)

draw = ImageDraw.Draw(icon)
draw.rounded_rectangle((52, 52, S - 52, S - 52), 212, outline=(80, 125, 134, 250), width=10)

# Isometric game world: top, left face, right face.
top = [(512, 198), (778, 366), (512, 534), (246, 366)]
left = [(246, 366), (512, 534), (512, 851), (246, 683)]
right = [(512, 534), (778, 366), (778, 683), (512, 851)]
polygon(draw, left, "#2e9188")
polygon(draw, right, "#1b5c69")
polygon(draw, top, "#78e2c7")
draw.line([(512, 534), (512, 851)], fill="#143d48", width=8)
draw.line([(246, 366), (512, 534), (778, 366)], fill="#a5f7e2", width=8)

# A doorway on the left wall, plus a smaller inset doorway shadow.
polygon(draw, [(350, 582), (442, 638), (442, 790), (350, 734)], "#113844")
polygon(draw, [(350, 582), (442, 638), (442, 666), (350, 610)], "#f2b46f")
polygon(draw, [(383, 604), (443, 641), (443, 790), (383, 754)], "#174954")

# Surface highlights and small marker tiles.
draw.line([(280, 403), (470, 521)], fill=(161, 246, 227, 130), width=5)
draw.line([(544, 820), (750, 690)], fill=(85, 168, 169, 115), width=5)
polygon(draw, [(620, 470), (666, 441), (710, 469), (664, 498)], "#f3b66f")
polygon(draw, [(666, 441), (710, 469), (710, 486), (666, 458)], "#cc874c")

# Small pin above the tile.
draw.ellipse((692, 198, 766, 272), fill="#f4bd78")
draw.ellipse((714, 220, 744, 250), fill="#1b3039")

icon.save(BUILD / "icon.png")
icon.save(
    BUILD / "icon.ico",
    format="ICO",
    sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
)
print(f"Wrote {BUILD / 'icon.ico'} and {BUILD / 'icon.png'}")
