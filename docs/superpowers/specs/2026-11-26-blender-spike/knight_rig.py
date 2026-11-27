"""Throwaway spike: a pixel-art knight cut into parts, put on a hand-keyed rig in Blender,
rendered two ways for comparison:
  A  = naive: the parts as drawn (with outlines), rendered straight at 1x.
  B  = Squarel-style: parts with the outer outline peeled off, rendered at 8x as color + part-ID
       passes; Node post-processing downsamples by majority and redraws a clean 1px outline.
Usage: blender -b --factory-startup -P knight_rig.py -- <outDir>
"""
import bpy, json, math, os, sys, time
from mathutils import Vector

OUT = sys.argv[sys.argv.index('--') + 1]
CANVAS, SCALE = 64, 8
GROUND_Z = -28  # feet rest on pixel row 60
HIP_Z = -13

HEX = dict(k='1a1c2c', v='29366f', w='f4f4f4', l='94b0c2', m='566c86', d='333c57',
           r='b13e53', R='5d275d', g='ffcd75', o='ef7d57', b='5d275d')
DARKER = dict(w='l', l='m', m='d', r='R', g='o')  # far-side limbs are one shade darker

ART = {
    'head': [
        "....rrr.....",
        "...rRRrr....",
        "...kkkkkk...",
        "..kllwwllk..",
        ".klllwlllk..",
        ".kllllllllk.",
        ".klllkkkkkk.",
        ".klllkvvvvk.",
        ".kmlllkkkkk.",
        ".kmmllllllk.",
        "..kmmmmmmk..",
        "...kkkkkk...",
    ],
    'torso': [
        "..kkkkkk..",
        ".kllwlllk.",
        "kllwllllmk",
        "klwlllllmk",
        "kllllllmmk",
        "kRrrrrrrRk",
        "kRrrgrrrRk",
        "kRrrrrrrRk",
        "kkkkkkkkkk",
        "kdddgddddk",
        "kRrrrrrrRk",
        ".kkkkkkkk.",
    ],
    'uarm': [
        ".kkk.",
        "kwllk",
        "kllmk",
        "kllmk",
        "kllmk",
        "kllmk",
        ".kkk.",
    ],
    'farm': [
        ".kkk.",
        "klllk",
        "kllmk",
        "kllmk",
        "kmmdk",
        "kkkkk",
        "kllmk",
        ".kkk.",
    ],
    'thigh': [
        ".kkkk.",
        "kllllk",
        "kwllmk",
        "kllllk",
        "kllmmk",
        "kllmmk",
        "kllmmk",
        ".kkkk.",
    ],
    'shin': [
        ".kkkk...",
        "kllllk..",
        "kllmmk..",
        "kllmmk..",
        "kwllmk..",
        "kllmmk..",
        "kllmmkk.",
        "klllllmk",
        "kddddddk",
        ".kkkkkk.",
    ],
    'sword': ["..kk.."] + [".kwlk."] * 11 + ["kggggk", ".kbbk.", ".kbbk.", ".kbbk.", ".kggk.", "..kk.."],
}

# joint, art, pivot (px, py) in image corner coords, parent joint, offset (x, z) from parent pivot,
# draw order (higher = nearer the camera), far side?
PARTS = [
    ('torso', 'torso', (5, 9), None, (0, 0), 7, False),
    ('head', 'head', (6, 12), 'torso', (1, 8), 8, False),
    ('fua', 'uarm', (2, 1), 'torso', (1, 6), 11, False),
    ('ffa', 'farm', (2, 1), 'fua', (0, -5), 10, False),
    ('sword', 'sword', (3, 15), 'ffa', (0, -5), 9, False),
    ('bua', 'uarm', (2, 1), 'torso', (-2, 6), 2, True),
    ('bfa', 'farm', (2, 1), 'bua', (0, -5), 1, True),
    ('fth', 'thigh', (3, 1), None, (1, 0), 6, False),
    ('fsh', 'shin', (3, 1), 'fth', (0, -6), 5, False),
    ('bth', 'thigh', (3, 1), None, (-1, 0), 4, True),
    ('bsh', 'shin', (3, 1), 'bth', (0, -6), 3, True),
]
ID_COLORS = [(255, 0, 0), (0, 255, 0), (0, 0, 255), (255, 255, 0), (255, 0, 255), (0, 255, 255),
             (255, 128, 0), (128, 0, 255), (0, 128, 255), (128, 255, 0), (255, 0, 128)]

# Poses in degrees, clockwise on screen (character faces right): a hanging limb swings FORWARD with
# negative values, knees bend with positive values, the torso leans forward with positive values.
RUN = {
    0: dict(torso=10, head=-6, fth=-40, fsh=15, bth=35, bsh=70, fua=40, ffa=-50, bua=-45, bfa=-60, sword=110),
    2: dict(torso=12, head=-6, fth=-5, fsh=10, bth=15, bsh=95, fua=10, ffa=-60, bua=-10, bfa=-60, sword=110),
    4: dict(torso=10, head=-6, fth=35, fsh=70, bth=-40, bsh=15, fua=-45, ffa=-60, bua=40, bfa=-50, sword=110),
    6: dict(torso=12, head=-6, fth=15, fsh=95, bth=-5, bsh=10, fua=-10, ffa=-60, bua=10, bfa=-60, sword=110),
}
RUN[8] = RUN[0]
RUN_BOB = [0, -1, 0, 1, 0, -1, 0, 1, 0]  # whole pixels only: no half-pixel jitter
RUN_FRAMES = list(range(8))
RUN_MS = [80] * 8

A0 = 100
ATTACK = {
    # Overhead chop: raise the sword in front and over the head, hold, strike down in front.
    0: dict(torso=0, head=0, fth=-20, fsh=10, bth=20, bsh=10, fua=-20, ffa=-60, sword=125, bua=15, bfa=-40, bob=0),
    1: dict(torso=-4, head=2, fua=-100, ffa=-40, sword=140),
    2: dict(torso=-12, head=4, fua=-200, ffa=-30, sword=132, bua=-20, bfa=-50, fth=-15, bsh=20),
    3: dict(torso=-14, head=5, fua=-205, ffa=-35, sword=135),  # anticipation hold
    4: dict(torso=4, head=-2, fua=-150, ffa=-10, sword=180, bua=20),
    5: dict(torso=16, head=-6, fua=-70, ffa=0, sword=180, bua=50, bfa=-20, fth=-30, fsh=25, bob=-1),
    6: dict(torso=18, head=-6, fua=-30, ffa=5, sword=157, bua=55),
    8: dict(torso=8, head=-3, fua=-35, ffa=-30, sword=150, bua=30, bfa=-35, fth=-22, fsh=12, bob=0),
    9: dict(torso=0, head=0, fua=-20, ffa=-60, sword=125, bua=15, bfa=-40, fth=-20, fsh=10, bob=0),
}
ATTACK_FRAMES = list(range(A0, A0 + 10))
ATTACK_MS = [100, 70, 90, 140, 50, 50, 90, 80, 90, 140]


def rgb(h):
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def srgb_to_lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def grid(art, far):
    rows = ART[art]
    w = len(rows[0])
    assert all(len(r) == w for r in rows), art
    return [''.join(DARKER.get(c, c) for c in r) for r in rows] if far else rows


def peel(rows):
    """Drop outline pixels that touch the outside: Squarel redraws them after rendering."""
    h, w = len(rows), len(rows[0])

    def solid(x, y):
        return 0 <= x < w and 0 <= y < h and rows[y][x] != '.'

    return [''.join('.' if c == 'k' and not all(solid(x + dx, y + dy) for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)))
                    else c for x, c in enumerate(r)) for y, r in enumerate(rows)]


def make_image(name, rows):
    h, w = len(rows), len(rows[0])
    img = bpy.data.images.new(name, w, h, alpha=True)
    px = []
    for y in range(h - 1, -1, -1):  # Blender stores rows bottom-up
        for c in rows[y]:
            if c == '.':
                px += [0, 0, 0, 0]
            else:
                r, g, b = rgb(HEX[c])
                px += [r / 255, g / 255, b / 255, 1]
    img.pixels = px
    try:
        img.pack()
    except Exception:
        pass
    return img


def material(name, img, id_rgb=None):
    m = bpy.data.materials.new(name)
    try:
        m.use_nodes = True
    except Exception:
        pass
    nt = m.node_tree
    nt.nodes.clear()
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image, tex.interpolation, tex.extension = img, 'Closest', 'CLIP'
    em = nt.nodes.new('ShaderNodeEmission')
    if id_rgb is None:
        nt.links.new(tex.outputs['Color'], em.inputs['Color'])
    else:
        em.inputs['Color'].default_value = (*[srgb_to_lin(v / 255) for v in id_rgb], 1)
    tr = nt.nodes.new('ShaderNodeBsdfTransparent')
    mix = nt.nodes.new('ShaderNodeMixShader')
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    nt.links.new(tex.outputs['Alpha'], mix.inputs[0])
    nt.links.new(tr.outputs[0], mix.inputs[1])
    nt.links.new(em.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs['Surface'])
    try:
        m.surface_render_method = 'DITHERED'
    except Exception:
        pass
    return m


def plane(name, w, h, px, py, mat):
    me = bpy.data.meshes.new(name)
    x0, x1, z0, z1 = -px, w - px, py - h, py
    me.from_pydata([(x0, 0, z0), (x1, 0, z0), (x1, 0, z1), (x0, 0, z1)], [], [(0, 1, 2, 3)])
    uv = me.uv_layers.new()
    for i, (u, v) in enumerate([(0, 0), (1, 0), (1, 1), (0, 1)]):
        uv.data[i].uv = (u, v)
    me.materials.append(mat)
    return bpy.data.objects.new(name, me)


# ---------- scene ----------
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
sc = bpy.context.scene
col = sc.collection

for eng in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT'):
    try:
        sc.render.engine = eng
        break
    except TypeError:
        pass
sc.eevee.taa_render_samples = 1
sc.render.filter_size = 0.0          # no anti-aliasing
sc.render.dither_intensity = 0.0     # no noise when writing 8-bit
sc.render.film_transparent = True
sc.view_settings.view_transform = 'Standard'
sc.view_settings.look = 'None'
sc.render.image_settings.file_format = 'PNG'
sc.render.image_settings.color_mode = 'RGBA'
sc.render.image_settings.color_depth = '8'
sc.render.resolution_percentage = 100

cam_data = bpy.data.cameras.new('cam')
cam_data.type, cam_data.ortho_scale, cam_data.clip_end = 'ORTHO', CANVAS, 500
cam = bpy.data.objects.new('cam', cam_data)
cam.location, cam.rotation_euler = (0, -100, 0), (math.radians(90), 0, 0)
col.objects.link(cam)
sc.camera = cam

root = bpy.data.objects.new('root', None)
root.location = (0, 0, HIP_Z)
col.objects.link(root)

joints, parts_meta, swaps = {}, [], []
for i, (name, art, (px, py), parent, (ox, oz), order, far) in enumerate(PARTS):
    j = bpy.data.objects.new('j_' + name, None)
    j.parent = joints[parent] if parent else root
    j.location = (ox, 0, oz)
    j.rotation_mode = 'XYZ'
    col.objects.link(j)
    joints[name] = j
    rows = grid(art, far)
    peeled = peel(rows)
    mat_a = material(name + '_A', make_image(name + '_A', rows))
    img_b = make_image(name + '_B', peeled)
    mat_bc = material(name + '_Bc', img_b)
    mat_bi = material(name + '_Bi', img_b, ID_COLORS[i])
    ob = plane('p_' + name, len(rows[0]), len(rows), px, py, mat_a)
    ob.parent = j
    ob.location = (0, -order * 0.5, 0)
    col.objects.link(ob)
    swaps.append((ob, mat_a, mat_bc, mat_bi))
    parts_meta.append({'name': name, 'order': order, 'id': ID_COLORS[i]})


def key_anim(keys, offset, bob_frames):
    cur = {p[0]: 0.0 for p in PARTS}
    bob = 0
    bobs = {}
    for f in sorted(keys):
        cur.update({k: v for k, v in keys[f].items() if k != 'bob'})
        bob = keys[f].get('bob', bob)
        bobs[f] = bob
        for name, j in joints.items():
            j.rotation_euler[1] = math.radians(cur[name])
            j.keyframe_insert('rotation_euler', index=1, frame=offset + f)
    if bob_frames is None:  # stepped bob: carry the last keyed value to every frame
        last = 0
        bob_frames = []
        for f in range(max(keys) + 1):
            last = bobs.get(f, last)
            bob_frames.append(last)
    for f, b in enumerate(bob_frames):
        root.location[2] = HIP_Z + b
        root.keyframe_insert('location', index=2, frame=offset + f)


key_anim(RUN, 0, RUN_BOB)
key_anim(ATTACK, A0, None)

frames = RUN_FRAMES + ATTACK_FRAMES
sockets = {}
sw = joints['sword']
for f in frames:
    sc.frame_set(f)
    g = sw.matrix_world @ Vector((0, 0, 0))
    t = sw.matrix_world @ Vector((0, 0, 15))
    sockets[f] = {'grip': [round(g.x + CANVAS / 2, 1), round(CANVAS / 2 - g.z, 1)],
                  'tip': [round(t.x + CANVAS / 2, 1), round(CANVAS / 2 - t.z, 1)]}


def render_pass(tag, res, slot):
    sc.render.resolution_x = sc.render.resolution_y = res
    for s in swaps:
        s[0].data.materials[0] = s[slot]
    for f in frames:
        sc.frame_set(f)
        sc.render.filepath = os.path.join(OUT, tag, f'f{f:03d}.png')
        bpy.ops.render.render(write_still=True)


t0 = time.time()
render_pass('A', CANVAS, 1)
render_pass('Bc', CANVAS * SCALE, 2)
render_pass('Bi', CANVAS * SCALE, 3)

with open(os.path.join(OUT, 'meta.json'), 'w') as fh:
    json.dump({
        'canvas': CANVAS, 'scale': SCALE, 'engine': sc.render.engine, 'blender': bpy.app.version_string,
        'palette': sorted(set(HEX.values())), 'outline': HEX['k'], 'parts': parts_meta,
        'pivot': [CANVAS // 2, CANVAS // 2 - GROUND_Z],
        'anims': {'run': {'frames': RUN_FRAMES, 'ms': RUN_MS},
                  'attack': {'frames': ATTACK_FRAMES, 'ms': ATTACK_MS}},
        'sockets': sockets, 'renderSeconds': round(time.time() - t0, 1),
    }, fh, indent=1)
# ---------- save a .blend to look at in the Blender UI ----------
LONG = dict(fua='front_upper_arm', ffa='front_forearm', bua='back_upper_arm', bfa='back_forearm',
            fth='front_thigh', fsh='front_shin', bth='back_thigh', bsh='back_shin')
for s in swaps:
    s[0].data.materials[0] = s[1]  # the art as drawn
sc.render.resolution_x = sc.render.resolution_y = CANVAS
sc.frame_start, sc.frame_end = 0, 7
sc.render.fps = 12
sc.timeline_markers.new('run', frame=0)
sc.timeline_markers.new('attack', frame=A0)
for name, j in joints.items():
    j.name = 'j_' + LONG.get(name, name)
    j.empty_display_type, j.empty_display_size = 'SPHERE', 1.0
    j.select_set(True)
for scr in bpy.data.screens:
    for area in scr.areas:
        for sp in area.spaces:
            if sp.type == 'VIEW_3D':
                if sp.region_3d:
                    sp.region_3d.view_perspective = 'CAMERA'
                sp.shading.type = 'RENDERED'
sc.frame_set(0)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'knight_rig.blend'))
print('SPIKE DONE', round(time.time() - t0, 1), 's')
