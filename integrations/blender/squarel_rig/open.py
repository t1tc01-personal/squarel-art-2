# SPDX-License-Identifier: GPL-3.0-or-later
"""Run by rig_open in the Blender window: blender rig.blend --python open.py -- [action].

Shows one action on the rig's armature, fits the timeline to it and looks through the render camera,
so the user starts from what Squarel renders.
"""
import os
import sys

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)
import compat  # noqa: E402  (same folder, for --python and for import)


def _wanted():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    return argv[0] if argv and argv[0] else None


def _armature():
    return next((o for o in bpy.data.objects if o.type == 'ARMATURE'), None)


def show(name):
    arm = _armature()
    action = bpy.data.actions.get(name) if name else None
    if arm is not None and action is not None:
        compat.assign_action(arm, action)  # also picks the action slot on Blender 4.4+
        start, end = action.frame_range
        scene = bpy.context.scene
        scene.render.fps = int(action.get('squarel_fps', scene.render.fps))
        scene.frame_start = int(start)
        scene.frame_end = int(end)
        scene.frame_set(int(start))
    for window in bpy.context.window_manager.windows:
        for area in window.screen.areas:
            if area.type != 'VIEW_3D':
                continue
            for space in area.spaces:
                if space.type == 'VIEW_3D':
                    space.region_3d.view_perspective = 'CAMERA'


def _later():
    show(_wanted())
    return None  # run once


# The UI is not ready while --python runs: apply on the first timer tick.
bpy.app.timers.register(_later, first_interval=0.5)
