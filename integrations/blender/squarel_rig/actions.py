# SPDX-License-Identifier: GPL-3.0-or-later
"""Actions: one per animation. Angles are degrees in the picture plane, clockwise positive."""
import hashlib
import math
import re

import bpy

from . import build, compat

ROT = re.compile(r'^pose\.bones\["(.+)"\]\.rotation_euler$')
ROOT_LOC = 'pose.bones["root"].location'


def _insert(pb, path, index, frame, interpolation):
    edit = bpy.context.preferences.edit
    before = edit.keyframe_new_interpolation_type
    edit.keyframe_new_interpolation_type = interpolation
    try:
        pb.keyframe_insert(path, index=index, frame=frame)
    finally:
        edit.keyframe_new_interpolation_type = before


def set_action(arm, spec):
    old = bpy.data.actions.get(spec['name'])
    if old is not None:
        bpy.data.actions.remove(old)
    act = bpy.data.actions.new(spec['name'])
    act.use_fake_user = True
    act['squarel_fps'] = spec['fps']
    act['squarel_loop'] = bool(spec['loop'])
    act['squarel_length'] = spec['length']
    compat.assign_action(arm, act)
    root = arm.pose.bones[build.ROOT]
    for key in spec['keys']:
        f = key['f']
        for part, deg in key.get('rot', {}).items():
            pb = arm.pose.bones.get(part)
            if pb is None:
                continue
            pb.rotation_euler = (0, 0, math.radians(deg))
            _insert(pb, 'rotation_euler', 2, f, 'BEZIER')
        if key.get('bob') is not None:
            root.location = (0, key['bob'], 0)
            _insert(root, 'location', 1, f, 'CONSTANT')
    # The action is still assigned with a slot; leave the rig on it until the next set/render.
    return key_hash(act)


def remove_action(name):
    act = bpy.data.actions.get(name)
    if act is not None:
        bpy.data.actions.remove(act)


def key_hash(action):
    rows = []
    for fc in compat.fcurves(action):
        for k in fc.keyframe_points:
            rows.append((fc.data_path, fc.array_index, round(k.co[0], 3), round(k.co[1], 5)))
    rows.sort()
    return hashlib.sha1(repr(rows).encode()).hexdigest()


def _meta(action):
    fps = action.get('squarel_fps', bpy.context.scene.render.fps)
    loop = bool(action.get('squarel_loop', False))
    length = action.get('squarel_length', int(action.frame_range[1]) + 1)
    return int(fps), loop, int(length)


def read_back(arm, canvas):
    joints = {}
    for b in arm.data.bones:
        if b.name == build.ROOT:
            continue
        x, y = build.world_to_canvas(canvas, b.head_local)
        joints[b.name] = [round(x), round(y)]
    acts = []
    for a in sorted(bpy.data.actions, key=lambda a: a.name):
        if a.name.startswith('_'):
            continue
        fps, loop, length = _meta(a)
        acts.append({'name': a.name, 'fps': fps, 'length': length, 'loop': loop, 'keyHash': key_hash(a)})
    return joints, acts


def export_motion(arm, name):
    act = bpy.data.actions.get(name)
    if act is None:
        raise RuntimeError(f'no action "{name}" in rig.blend')
    fps, loop, length = _meta(act)
    keys = {}
    for fc in compat.fcurves(act):
        m = ROT.match(fc.data_path)
        for k in fc.keyframe_points:
            f = int(round(k.co[0]))
            entry = keys.setdefault(f, {'f': f, 'rot': {}})
            if m and fc.array_index == 2:
                entry['rot'][m.group(1)] = round(math.degrees(k.co[1]), 2)
            elif fc.data_path == ROOT_LOC and fc.array_index == 1:
                entry['bob'] = int(round(k.co[1]))
    out = [keys[f] for f in sorted(keys) if not (loop and f >= length)]
    return {'fps': fps, 'length': length, 'loop': loop, 'keys': out}
