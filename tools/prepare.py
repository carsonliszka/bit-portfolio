"""Builds the web copies of the stills, depth maps and video.

Usage: python prepare.py <source_dir> <site_assets_dir>
Reads the originals from <source_dir> and never writes there.
Every output is re-encoded from raw pixels, so no metadata is carried over.
"""
import subprocess
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

SRC = Path(sys.argv[1])
OUT = Path(sys.argv[2])
IMG = OUT / "img"
VID = OUT / "video"

SIZES = (1280, 1920, 2560)
QUALITY = {1280: 88, 1920: 90, 2560: 92}

STILLS = ["p226-wide", "p226-plate", "p226-portrait", "p226-engraving", "ballerina-portrait"]

# Close-ups cut from the full-size portrait: name -> (left, top, right, bottom).
CROPS = {
    "ballerina-detail-1": ("ballerina-portrait", (90, 520, 1410, 1840)),
    "ballerina-detail-2": ("ballerina-portrait", (760, 1640, 1860, 2740)),
    "ballerina-detail-3": ("ballerina-portrait", (1160, 120, 2360, 1320)),
}

# Stills that share one depth map (same camera, same framing).
DEPTH_ALIAS = {"p226-plate": "p226-wide"}

# The reload clip has black bars baked in above and below the picture.
BARS = "crop=3840:1776:0:192"


def load(name):
    return Image.open(SRC / f"{name}.png").convert("RGB")


def save_sizes(img, name):
    long_side = max(img.size)
    for size in SIZES:
        if size > long_side and size != SIZES[0]:
            target = long_side
        else:
            target = min(size, long_side)
        scale = target / long_side
        w, h = round(img.width * scale), round(img.height * scale)
        out = img if scale == 1 else img.resize((w, h), Image.LANCZOS)
        out.save(IMG / f"{name}-{size}.webp", "WEBP", quality=QUALITY[size], method=6)


def depth_map(img, name):
    """Nearness from focus: sharp subject = white, blurred background = black."""
    work = 768
    scale = work / max(img.size)
    small = img.resize((round(img.width * scale), round(img.height * scale)), Image.LANCZOS)
    rgb = np.asarray(small)
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY).astype(np.float32)

    # Local detail at two scales.
    lap = np.abs(cv2.Laplacian(cv2.GaussianBlur(gray, (0, 0), 0.8), cv2.CV_32F, ksize=3))
    gx = cv2.Sobel(gray, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(gray, cv2.CV_32F, 0, 1, ksize=3)
    grad = np.sqrt(gx * gx + gy * gy)
    detail = cv2.GaussianBlur(lap, (0, 0), 3) + 0.25 * cv2.GaussianBlur(grad, (0, 0), 3)
    detail = detail / (np.percentile(detail, 99.5) + 1e-6)

    seed = (detail > 0.10).astype(np.uint8)
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (41, 41))
    closed = cv2.morphologyEx(seed, cv2.MORPH_CLOSE, k)

    # Fill enclosed holes, keep the large regions only.
    h, w = closed.shape
    flood = np.zeros((h + 2, w + 2), np.uint8)
    inv = (1 - closed).copy()
    padded = cv2.copyMakeBorder(inv, 1, 1, 1, 1, cv2.BORDER_CONSTANT, value=1)
    cv2.floodFill(padded, None, (0, 0), 0)
    holes = padded[1:-1, 1:-1]
    mask = np.clip(closed + holes, 0, 1).astype(np.uint8)

    count, labels, stats, _ = cv2.connectedComponentsWithStats(mask, 8)
    keep = np.zeros_like(mask)
    for i in range(1, count):
        if stats[i, cv2.CC_STAT_AREA] > 0.01 * h * w:
            keep[labels == i] = 1

    # Tighten to the real silhouette with GrabCut.
    gc = np.full((h, w), cv2.GC_PR_BGD, np.uint8)
    gc[keep == 1] = cv2.GC_PR_FGD
    sure_fg = cv2.erode(keep, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (31, 31)))
    sure_bg = 1 - cv2.dilate(keep, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (61, 61)))
    gc[sure_fg == 1] = cv2.GC_FGD
    gc[sure_bg == 1] = cv2.GC_BGD
    if 0 < sure_fg.sum() and 0 < sure_bg.sum():
        bgd = np.zeros((1, 65), np.float64)
        fgd = np.zeros((1, 65), np.float64)
        cv2.grabCut(cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR), gc, None, bgd, fgd, 4, cv2.GC_INIT_WITH_MASK)
        keep = np.isin(gc, (cv2.GC_FGD, cv2.GC_PR_FGD)).astype(np.uint8)

    soft = cv2.GaussianBlur(keep.astype(np.float32), (0, 0), 5)
    out = Image.fromarray((np.clip(soft, 0, 1) * 255).astype(np.uint8), "L")
    out = out.resize((round(out.width * 512 / work), round(out.height * 512 / work)), Image.LANCZOS)
    out.save(IMG / f"{name}-depth.webp", "WEBP", quality=90, method=6)


def video():
    src = str(SRC / "p226-reload.mp4")
    clean = ["-map_metadata", "-1", "-map_chapters", "-1", "-fflags", "+bitexact", "-flags:v", "+bitexact"]
    for height, crf in ((888, 19), (592, 21)):
        subprocess.run(
            ["ffmpeg", "-v", "error", "-y", "-i", src, "-map", "0:v:0", "-an",
             "-vf", f"{BARS},scale=-2:{height}:flags=lanczos", "-c:v", "libx264", "-preset", "slow",
             "-crf", str(crf), "-pix_fmt", "yuv420p", "-movflags", "+faststart", *clean,
             str(VID / f"p226-reload-{height}.mp4")],
            check=True,
        )
    frame = VID / "poster.png"
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-ss", "5.0", "-i", src, "-frames:v", "1",
         "-vf", f"{BARS},scale=1920:-2:flags=lanczos", *clean, str(frame)],
        check=True,
    )
    Image.open(frame).convert("RGB").save(VID / "p226-reload-poster.webp", "WEBP", quality=90, method=6)
    frame.unlink()


def main():
    IMG.mkdir(parents=True, exist_ok=True)
    VID.mkdir(parents=True, exist_ok=True)
    only = sys.argv[3] if len(sys.argv) > 3 else "all"
    if only in ("all", "stills"):
        for name in STILLS:
            img = load(name)
            save_sizes(img, name)
            if name not in DEPTH_ALIAS:
                depth_map(img, name)
            print(name, img.size)
        for name, (parent, box) in CROPS.items():
            img = load(parent).crop(box)
            save_sizes(img, name)
            depth_map(img, name)
            print(name, img.size)
    if only in ("all", "video"):
        video()
        print("video")


main()
