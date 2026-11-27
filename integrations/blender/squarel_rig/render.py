# SPDX-License-Identifier: GPL-3.0-or-later
"""Two passes per frame at canvas × scale: color (-c.png) and part ID (-i.png)."""
import os

import bpy
from mathutils import Vector

from . import actions, build, compat


def _planes():
    return [o for o in bpy.data.objects if o.name.startswith('p_') and o.type == 'MESH']


def _use(slot):
    for o in _planes():
        o.data.materials[0] = bpy.data.materials[o[slot]]


def _socket(arm, canvas, s):
    pb = arm.pose.bones.get(s['part'])
    if pb is None:
        return None
    rest = build.canvas_to_world(canvas, *s['at'])
    v = arm.matrix_world @ pb.matrix @ pb.bone.matrix_local.inverted() @ Vector((*rest, 1.0)).to_3d()
    x, y = build.world_to_canvas(canvas, v)
    return [round(x, 1), round(y, 1)]


def render_actions(arm, sockets, out_dir, canvas, scale, names):
    sc = bpy.context.scene
    sc.render.resolution_x = sc.render.resolution_y = canvas * scale
    result = {}
    for name in names:
        act = bpy.data.actions.get(name)
        if act is None:
            raise RuntimeError(f'no action "{name}" in rig.blend')
        fps, _loop, length = actions._meta(act)
        compat.assign_action(arm, act)
        sc.render.fps = fps
        os.makedirs(os.path.join(out_dir, name), exist_ok=True)
        frames = []
        for f in range(length):
            sc.frame_set(f)
            pos = {s['name']: _socket(arm, canvas, s) for s in sockets}
            rel = f'{name}/{f:03d}'
            frames.append({'color': rel + '-c.png', 'id': rel + '-i.png',
                           'sockets': {k: v for k, v in pos.items() if v is not None}})
        for slot, suffix in (('squarel_mc', '-c.png'), ('squarel_mi', '-i.png')):
            _use(slot)
            for f in range(length):
                sc.frame_set(f)
                sc.render.filepath = os.path.join(out_dir, name, f'{f:03d}{suffix}')
                bpy.ops.render.render(write_still=True)
        _use('squarel_mc')
        result[name] = frames
    return result
