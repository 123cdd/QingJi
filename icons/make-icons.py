#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""icons/make-icons.py — 生成“轻记”的应用图标（DESIGN.md §3）

用法：python icons/make-icons.py
输出（与脚本同目录）：
  icon-512.png           512×512，圆角方块（半径 22%），圆角外透明
  icon-192.png           192×192，同上构图
  icon-maskable-512.png  512×512，背景铺满四角（不透明），图形缩进安全区（中心约 66%）

构图：--grad-primary 对角渐变的圆角方形底；中央一张白色圆角“账页”卡片，卡上有两行短横线和一个橙色小圆点；
      右下角叠一枚金色圆币，币面白色“¥”（用线段绘制，不依赖字体）。
实现：按 4 倍超采样绘制，再用 LANCZOS 缩小，得到抗锯齿边缘。依赖：Pillow。
"""
import os

from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
SS = 4  # 超采样倍数

# 颜色（与 css/app.css 的浅色令牌一致）
C1 = (79, 70, 229)      # --grad-primary 起点 #4f46e5
C2 = (124, 58, 237)     # --grad-primary 终点 #7c3aed
WHITE = (255, 255, 255)
LINE = (199, 210, 254)  # 卡片上的短横线 #c7d2fe
DOT = (251, 146, 60)    # 橙色小圆点 #fb923c
GOLD = (246, 196, 69)   # 金色 #f6c445
GOLD_DARK = (214, 158, 28)
GOLD_LIGHT = (255, 228, 140)


def lerp(a, b, t):
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


def gradient(size):
    """左上 → 右下的对角渐变（135°）。先在小图上逐像素计算，再放大，保证平滑且计算量小。"""
    small = 64
    img = Image.new("RGB", (small, small))
    px = img.load()
    for y in range(small):
        for x in range(small):
            px[x, y] = lerp(C1, C2, (x + y) / (2 * (small - 1)))
    return img.resize((size, size), Image.BICUBIC)


def line(draw, p0, p1, color, width):
    """带圆头的粗线：PIL 的 line 没有圆头，两端补两个圆"""
    r = width / 2
    draw.line([p0, p1], fill=color, width=int(width))
    for (x, y) in (p0, p1):
        draw.ellipse([x - r, y - r, x + r, y + r], fill=color)


def draw_yen(draw, cx, cy, h, color, width):
    """用线段画“¥”：两道斜线汇到竖线顶端，竖线向下，两道横线"""
    top = cy - h / 2
    neck = cy - h * 0.05
    bottom = cy + h / 2
    w = h * 0.42
    line(draw, (cx - w, top), (cx, neck), color, width)
    line(draw, (cx + w, top), (cx, neck), color, width)
    line(draw, (cx, neck), (cx, bottom), color, width)
    bar = h * 0.36
    line(draw, (cx - bar, cy + h * 0.08), (cx + bar, cy + h * 0.08), color, width)
    line(draw, (cx - bar, cy + h * 0.33), (cx + bar, cy + h * 0.33), color, width)


def compose(size, rounded=True, art_scale=1.0):
    """在 size×size 的画布上绘制图标。

    rounded=True：圆角方块底，圆角外透明（普通图标）；False：背景铺满（maskable）。
    art_scale：图形整体缩放，maskable 版本用它把图形收进安全区。
    """
    img = gradient(size).convert("RGBA")
    if rounded:
        mask = Image.new("L", (size, size), 0)
        ImageDraw.Draw(mask).rounded_rectangle(
            [0, 0, size - 1, size - 1], radius=int(size * 0.22), fill=255
        )
        img.putalpha(mask)

    layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    s = size * art_scale
    cx = cy = size / 2

    # 账页卡片：中心略偏左上，给右下角的硬币留位置
    cw, ch = s * 0.50, s * 0.60
    x0 = cx - cw / 2 - s * 0.04
    y0 = cy - ch / 2 - s * 0.05
    x1, y1 = x0 + cw, y0 + ch
    radius = int(s * 0.06)

    # 卡片投影：向下偏移的半透明黑块做高斯模糊
    shadow = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle(
        [x0, y0 + s * 0.018, x1, y1 + s * 0.018], radius=radius, fill=(20, 16, 80, 90)
    )
    shadow = shadow.filter(ImageFilter.GaussianBlur(s * 0.022))
    layer = Image.alpha_composite(layer, shadow)

    d = ImageDraw.Draw(layer)
    d.rounded_rectangle([x0, y0, x1, y1], radius=radius, fill=WHITE + (255,))

    # 卡片上的两行短横线 + 右侧一个橙色小圆点
    lx0 = x0 + cw * 0.16
    lw1, lw2 = cw * 0.46, cw * 0.32
    ly1, ly2 = y0 + ch * 0.32, y0 + ch * 0.52
    r = s * 0.022
    d.rounded_rectangle([lx0, ly1 - r, lx0 + lw1, ly1 + r], radius=r, fill=LINE + (255,))
    d.rounded_rectangle([lx0, ly2 - r, lx0 + lw2, ly2 + r], radius=r, fill=LINE + (255,))
    dr = s * 0.032
    dcx = x1 - cw * 0.14 - dr
    d.ellipse([dcx - dr, ly1 - dr, dcx + dr, ly1 + dr], fill=DOT + (255,))

    # 金色硬币：叠在卡片右下角；三层圆做出厚度与高光
    coin_r = s * 0.17
    ccx, ccy = x1 - s * 0.015, y1 - s * 0.015
    d.ellipse([ccx - coin_r, ccy - coin_r, ccx + coin_r, ccy + coin_r], fill=GOLD_DARK + (255,))
    k = 0.9
    lift = s * 0.008
    d.ellipse(
        [ccx - coin_r * k, ccy - coin_r * k - lift, ccx + coin_r * k, ccy + coin_r * k - lift],
        fill=GOLD + (255,),
    )
    # 内侧细环（币面）
    ring = s * 0.012
    d.ellipse(
        [ccx - coin_r * 0.72, ccy - coin_r * 0.72 - lift, ccx + coin_r * 0.72, ccy + coin_r * 0.72 - lift],
        outline=GOLD_LIGHT + (255,),
        width=int(ring),
    )
    draw_yen(d, ccx, ccy - lift, coin_r * 1.15, WHITE + (255,), s * 0.03)

    return Image.alpha_composite(img, layer)


def render(filename, size, **kwargs):
    img = compose(size * SS, **kwargs).resize((size, size), Image.LANCZOS)
    path = os.path.join(HERE, filename)
    img.save(path, "PNG", optimize=True)
    print(f"{filename}: {img.width}×{img.height} mode={img.mode} -> {path}")


if __name__ == "__main__":
    render("icon-512.png", 512)
    render("icon-192.png", 192)
    # maskable：背景铺满四角，图形缩进到中心约 66% 的安全区内
    render("icon-maskable-512.png", 512, rounded=False, art_scale=0.75)
