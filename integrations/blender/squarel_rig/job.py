# SPDX-License-Identifier: GPL-3.0-or-later
"""Entry point: blender -b --factory-startup [rig.blend] --python job.py -- job.json result.json

Squarel Art writes job.json, this script applies it to the open blend and writes result.json.
Python stays thin: no pixel post-processing and no motion maths here (see src/core/rig/).
"""
import json
import os
import sys
import time
import traceback

HERE = os.path.dirname(os.path.abspath(__file__))
if os.path.dirname(HERE) not in sys.path:
    sys.path.insert(0, os.path.dirname(HERE))


def run(job):
    import bpy
    from squarel_rig import actions, build, render

    t0 = time.time()
    canvas, scale = job['canvas'], job['scale']
    engine = build.setup_scene(canvas, scale)
    if job.get('parts') is not None:
        arm = build.sync_parts(job['parts'], job['root'], canvas, job.get('sockets'))
    else:
        arm = build.armature()
    for spec in job.get('setActions') or []:
        actions.set_action(arm, spec)
    for name in job.get('removeActions') or []:
        actions.remove_action(name)
    if job.get('blendOut'):
        os.makedirs(os.path.dirname(job['blendOut']), exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=job['blendOut'], copy=True)
    renders = None
    if job.get('render'):
        r = job['render']
        names = r.get('actions')
        if names is None:
            names = [a['name'] for a in actions.read_back(arm, canvas)[1]]
        sockets = job.get('sockets') or build.stored_sockets(arm)
        renders = render.render_actions(arm, sockets, r['outDir'], canvas, scale, names)
    if job.get('exportMotion'):
        e = job['exportMotion']
        with open(e['out'], 'w', encoding='utf-8') as fh:
            json.dump(actions.export_motion(arm, e['action']), fh, indent=2)
    joints, acts = actions.read_back(arm, canvas)
    out = {'schema': 1, 'blender': bpy.app.version_string, 'engine': engine,
           'seconds': round(time.time() - t0, 2), 'joints': joints, 'actions': acts}
    if renders is not None:
        out['renders'] = renders
    return out


def main(argv):
    args = argv[argv.index('--') + 1:]
    job_path, result_path = args[0], args[1]
    try:
        with open(job_path, encoding='utf-8') as fh:
            job = json.load(fh)
        result = run(job)
        code = 0
    except Exception:
        result = {'schema': 1, 'error': traceback.format_exc()}
        code = 1
    with open(result_path, 'w', encoding='utf-8') as fh:
        json.dump(result, fh)
    return code


if __name__ == '__main__':
    sys.exit(main(sys.argv))
