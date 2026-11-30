# SPDX-License-Identifier: GPL-3.0-or-later
"""Scene, camera, armature and part planes. 1 Blender unit = 1 canvas pixel; the camera looks along +Y."""
import json
import math

import bpy
from mathutils import Matrix, Vector

from . import compat

RIG = 'rig'
ROOT = 'root'


def canvas_to_world(canvas, x, y, depth=0.0):
    return Vector((x - canvas / 2, depth, canvas / 2 - y))


def world_to_canvas(canvas, v):
    return (v.x + canvas / 2, canvas / 2 - v.z)


def setup_scene(canvas, scale):
    sc = bpy.context.scene
    engine = compat.set_engine_eevee(sc)
    sc.eevee.taa_render_samples = 1
    sc.render.filter_size = 0.0
    sc.render.dither_intensity = 0.0
    sc.render.film_transparent = True
    sc.view_settings.view_transform = 'Standard'
    sc.view_settings.look = 'None'
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'
    sc.render.image_settings.color_depth = '8'
    sc.render.resolution_percentage = 100
    # No date/render-time text chunks: the same job must give byte-identical PNGs.
    for prop in dir(sc.render):
        if prop.startswith('use_stamp'):
            try:
                setattr(sc.render, prop, False)
            except (AttributeError, TypeError):
                pass
    sc.render.resolution_x = sc.render.resolution_y = canvas * scale
    cam = bpy.data.objects.get('cam')
    if cam is None:
        cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
        sc.collection.objects.link(cam)
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = canvas
    cam.data.clip_end = 500
    cam.location = (0, -100, 0)
    cam.rotation_euler = (math.radians(90), 0, 0)
    sc.camera = cam
    # Factory startup adds a cube, a light and a camera; drop everything that is not ours.
    for o in list(sc.collection.objects):
        if o.name not in (RIG, 'cam') and not o.name.startswith('p_'):
            bpy.data.objects.remove(o)
    return engine


def _armature(root, canvas):
    arm = bpy.data.objects.get(RIG)
    if arm is None:
        arm = bpy.data.objects.new(RIG, bpy.data.armatures.new(RIG))
        bpy.context.scene.collection.objects.link(arm)
    return arm


def _edit(arm):
    bpy.context.view_layer.objects.active = arm
    if bpy.context.object.mode != 'OBJECT':
        bpy.ops.object.mode_set(mode='OBJECT')
    bpy.ops.object.mode_set(mode='EDIT')


def _image(part):
    name = 'img_' + part['id']
    old = bpy.data.images.get(name)
    if old is not None:
        bpy.data.images.remove(old)
    img = bpy.data.images.load(part['png'], check_existing=False)
    img.name = name
    img.pack()
    return img


def _plane_mesh(name, w, h):
    me = bpy.data.meshes.new(name)
    me.from_pydata([(0, 0, 0), (w, 0, 0), (w, 0, -h), (0, 0, -h)], [], [(0, 1, 2, 3)])
    uv = me.uv_layers.new()
    for i, co in enumerate([(0, 1), (1, 1), (1, 0), (0, 0)]):
        uv.data[i].uv = co
    return me


def sync_parts(parts, root, canvas, sockets=None):
    """Create missing bones (existing bones keep their joints), rebuild every part plane."""
    arm = _armature(root, canvas)
    if sockets is not None:
        arm['squarel_sockets'] = json.dumps(sockets)
    _edit(arm)
    eb = arm.data.edit_bones
    if ROOT not in eb:
        b = eb.new(ROOT)
        b.head = canvas_to_world(canvas, *root)
        b.tail = b.head + Vector((0, 0, 2))
        b.align_roll(Vector((0, 1, 0)))
    ids = {p['id'] for p in parts}
    pending = [p for p in parts if p['id'] not in eb]
    # Parents first: a part whose parent is also new waits for it.
    while pending:
        ready = [p for p in pending if not p['parent'] or p['parent'] in eb or p['parent'] not in ids]
        if not ready:
            raise RuntimeError('part parents form a cycle: ' + ', '.join(p['id'] for p in pending))
        for p in ready:
            b = eb.new(p['id'])
            b.head = canvas_to_world(canvas, *p['joint'])
            up = p.get('up', p['id'] in ('torso', 'head'))
            b.tail = b.head + Vector((0, 0, 2 if up else -2))
            b.align_roll(Vector((0, 1, 0)))
            b.parent = eb.get(p['parent']) if p['parent'] and p['parent'] in eb else eb[ROOT]
            b.use_connect = False
            pending.remove(p)
    bpy.ops.object.mode_set(mode='OBJECT')
    for pb in arm.pose.bones:
        pb.rotation_mode = 'XYZ'
        pb.lock_rotation[0] = pb.lock_rotation[1] = True

    # Planes: removed parts lose their plane (their bone stays).
    for o in list(bpy.data.objects):
        if o.name.startswith('p_') and o.name[2:] not in ids:
            bpy.data.objects.remove(o)
    arm.data.pose_position = 'REST'
    bpy.context.view_layer.update()
    for p in parts:
        name = 'p_' + p['id']
        img = _image(p)
        mc = compat.emission_material('mc_' + p['id'], img)
        mi = compat.emission_material('mi_' + p['id'], img, p['idColor'])
        old = bpy.data.objects.get(name)
        if old is not None:
            bpy.data.objects.remove(old)
        ob = bpy.data.objects.new(name, _plane_mesh(name, p['w'], p['h']))
        ob.data.materials.append(mc)
        ob['squarel_mc'] = mc.name
        ob['squarel_mi'] = mi.name
        bpy.context.scene.collection.objects.link(ob)
        ob.parent = arm
        if p.get('static'):
            # A shadow: hangs from the armature object, so no bone turn and no root bob moves it.
            ob.parent_type = 'OBJECT'
        else:
            ob.parent_type = 'BONE'
            ob.parent_bone = p['id']
        bpy.context.view_layer.update()
        ob.matrix_world = Matrix.Translation(canvas_to_world(canvas, p['x'], p['y'], -p['order'] * 0.5))
    arm.data.pose_position = 'POSE'
    bpy.context.view_layer.update()
    return arm


def armature():
    arm = bpy.data.objects.get(RIG)
    if arm is None:
        raise RuntimeError('rig.blend has no armature named "rig"')
    return arm


def stored_sockets(arm):
    raw = arm.get('squarel_sockets')
    return json.loads(raw) if raw else []
