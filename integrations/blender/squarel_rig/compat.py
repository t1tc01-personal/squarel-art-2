# SPDX-License-Identifier: GPL-3.0-or-later
"""Small shims over Blender API differences between 4.2 and 5.x."""
import bpy


def set_engine_eevee(scene):
    for eng in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT'):
        try:
            scene.render.engine = eng
            return eng
        except TypeError:
            pass
    raise RuntimeError('EEVEE is not available in this Blender')


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def emission_material(name, image, id_rgb=None):
    """Unlit image texture (nearest pixel), transparent where the texture is. With id_rgb: a flat ID color."""
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_fake_user = True  # the ID material is only swapped in while rendering: keep it in the saved blend
    try:
        m.use_nodes = True  # deprecated in 5.x (always on), required on 4.x
    except Exception:
        pass
    nt = m.node_tree
    nt.nodes.clear()
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = image
    tex.interpolation = 'Closest'
    tex.extension = 'CLIP'
    em = nt.nodes.new('ShaderNodeEmission')
    if id_rgb is None:
        nt.links.new(tex.outputs['Color'], em.inputs['Color'])
    else:
        em.inputs['Color'].default_value = (*[srgb_to_linear(v / 255) for v in id_rgb], 1)
    tr = nt.nodes.new('ShaderNodeBsdfTransparent')
    mix = nt.nodes.new('ShaderNodeMixShader')
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    nt.links.new(tex.outputs['Alpha'], mix.inputs[0])
    nt.links.new(tr.outputs[0], mix.inputs[1])
    nt.links.new(em.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs['Surface'])
    if hasattr(m, 'surface_render_method'):
        m.surface_render_method = 'DITHERED'
    return m


def assign_action(obj, action):
    if obj.animation_data is None:
        obj.animation_data_create()
    obj.animation_data.action = action
    ad = obj.animation_data
    if action is not None and hasattr(ad, 'action_slot') and ad.action_slot is None and len(action.slots):
        ad.action_slot = action.slots[0]


def fcurves(action):
    """Every F-curve of an action: legacy `action.fcurves` (≤ 4.3) or layered channelbags (4.4+)."""
    if hasattr(action, 'layers'):
        out = []
        for layer in action.layers:
            for strip in layer.strips:
                for bag in strip.channelbags:
                    out.extend(bag.fcurves)
        if out or not hasattr(action, 'fcurves'):
            return out
    return list(action.fcurves)
