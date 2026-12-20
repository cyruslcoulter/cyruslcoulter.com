"""Blender (bpy) modelling script for the executive office props.

    python3 office/tools/model_props.py            # requires `pip install bpy`

Builds every furnishing procedurally with real dimensions (metres), bevelled edges,
weighted normals and world-scale UVs (1 UV unit = 1 m, so the web app can apply
texture sets at their true physical size). Each prop is exported to its own GLB in
office/assets/models/raw/; office/tools/pack_models.sh then meshopt-compresses them.

Blender is Z-up; the glTF exporter converts to the web's Y-up. Every prop is
modelled standing on the origin, facing -Y in Blender (+Z in three.js is "front"
after export, i.e. toward the viewer/user).
"""
import math
import os
import random

import bpy  # noqa: E402  (bpy must be imported before bmesh/mathutils)
import bmesh
from mathutils import Matrix, Vector

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'models', 'raw')
os.makedirs(OUT, exist_ok=True)
R = random.Random(7)


# ------------------------------------------------------------------ utilities
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _mats.clear()


_mats = {}


def mat(name, color=(0.5, 0.5, 0.5), rough=0.5, metal=0.0):
    """Named placeholder material. The web app swaps these by name for its tuned
    physically based materials; the factors here keep the GLB sensible on its own."""
    if name in _mats:
        return _mats[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = (*color, 1)
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    _mats[name] = m
    return m


def link(obj, parent=None):
    bpy.context.collection.objects.link(obj)
    if parent:
        obj.parent = parent
    return obj


def mesh_obj(name, bm, material=None, parent=None):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    if material:
        obj.data.materials.append(material)
    return link(obj, parent)


def empty(name, parent=None, loc=(0, 0, 0)):
    e = bpy.data.objects.new(name, None)
    e.location = loc
    return link(e, parent)


def box(name, size, loc=(0, 0, 0), material=None, parent=None, bevel=0.0, segs=2, grain=None):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    bmesh.ops.translate(bm, vec=Vector(loc), verts=bm.verts)
    o = mesh_obj(name, bm, material, parent)
    box_uv(o, grain)
    finish(o, bevel, segs)
    return o


def cyl(name, r, depth, loc=(0, 0, 0), material=None, parent=None, verts=32, bevel=0.0, segs=2,
        r2=None, rot=None, cap=True):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=cap, cap_tris=False, segments=verts, radius1=r,
                          radius2=r if r2 is None else r2, depth=depth)
    if rot:
        bmesh.ops.rotate(bm, verts=bm.verts, cent=Vector((0, 0, 0)),
                         matrix=Matrix.Rotation(rot[1], 3, rot[0]))
    bmesh.ops.translate(bm, vec=Vector(loc), verts=bm.verts)
    o = mesh_obj(name, bm, material, parent)
    cyl_uv(o)
    finish(o, bevel, segs)
    return o


def box_uv(obj, grain=None):
    """Tri-planar style box projection in object space, metres. If grain is an
    axis index (0=x,1=y,2=z) that axis maps to V so wood grain follows it."""
    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        others = [i for i in range(3) if i != ax]
        if grain in others:
            vi = grain
            ui = others[0] if others[1] == grain else others[1]
        else:
            ui, vi = others
        for lp in f.loops:
            co = lp.vert.co
            lp[uv].uv = (co[ui], co[vi])
    bm.to_mesh(me)
    bm.free()


def cyl_uv(obj):
    """Cylindrical projection around local Z (metres along circumference)."""
    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        cap = abs(f.normal.z) > 0.7
        for lp in f.loops:
            co = lp.vert.co
            if cap:
                lp[uv].uv = (co.x, co.y)
            else:
                ang = math.atan2(co.y, co.x)
                rad = math.hypot(co.x, co.y)
                lp[uv].uv = (ang * max(rad, 0.01), co.z)
    bm.to_mesh(me)
    bm.free()


def finish(obj, bevel=0.0, segs=2, angle=35):
    """Mark sharp edges by angle, smooth-shade, bevel and harden normals."""
    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    for e in bm.edges:
        if len(e.link_faces) == 2:
            e.smooth = e.calc_face_angle(0) < math.radians(angle)
        else:
            e.smooth = False
    for f in bm.faces:
        f.smooth = True
    bm.to_mesh(me)
    bm.free()
    if bevel > 0:
        b = obj.modifiers.new('bevel', 'BEVEL')
        b.width = bevel
        b.segments = segs
        b.limit_method = 'ANGLE'
        b.angle_limit = math.radians(angle)
        b.harden_normals = True
        b.miter_outer = 'MITER_ARC'
    w = obj.modifiers.new('wn', 'WEIGHTED_NORMAL')
    w.keep_sharp = True
    w.weight = 50


def spin(obj, ang):
    """Rotate an object about its own centre (box()/cyl() bake their location into
    the mesh, so a plain rotation_euler would swing them around the parent origin)."""
    me = obj.data
    c = sum((v.co for v in me.vertices), Vector()) / max(1, len(me.vertices))
    for v in me.vertices:
        v.co -= c
    obj.location = obj.location + c
    obj.rotation_euler = (0, 0, ang)
    return obj


def join(name, objs, parent=None):
    objs = [o for o in objs if o]
    for o in objs:
        apply_mods(o)
    ctx = bpy.context
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    ctx.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = ctx.view_layer.objects.active
    o.name = name
    if parent:
        # Pieces are authored in the parent's local space, so keep local coordinates.
        o.parent = parent
        o.matrix_parent_inverse.identity()
    return o


def apply_mods(o):
    bpy.context.view_layer.objects.active = o
    for m in list(o.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)


def tube_path(name, points, radius, material, parent=None, sides=12, closed=False, rscale=None):
    """Sweep a circular section along a polyline (used for frames, petioles)."""
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth = radius
    cu.bevel_resolution = max(1, sides // 4)
    cu.use_fill_caps = True
    sp = cu.splines.new('POLY')
    sp.points.add(len(points) - 1)
    for i, p in enumerate(points):
        sp.points[i].co = (*p, 1)
        if rscale:
            sp.points[i].radius = rscale[i]
    sp.use_cyclic_u = closed
    obj = bpy.data.objects.new(name, cu)
    link(obj)
    obj.data.materials.append(material)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.ops.object.convert(target='MESH')
    obj = bpy.context.view_layer.objects.active
    if parent:
        obj.parent = parent
    finish(obj, 0, angle=60)
    return obj


def export(name, root):
    bpy.ops.object.select_all(action='DESELECT')

    def sel(o):
        o.select_set(True)
        for c in o.children:
            sel(c)
    sel(root)
    path = os.path.join(OUT, name + '.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True,
                              export_apply=True, export_yup=True, export_texcoords=True,
                              export_normals=True, export_materials='EXPORT',
                              export_cameras=False, export_lights=False)
    print('exported', name, os.path.getsize(path) // 1024, 'KB')


# ----------------------------------------------------------------- materials
M = None


def materials():
    global M
    M = dict(
        walnut=mat('walnut', (0.08, 0.045, 0.03), 0.45),
        steel=mat('steel_black', (0.02, 0.02, 0.02), 0.5),
        brushed=mat('brushed_metal', (0.75, 0.74, 0.72), 0.3, 1.0),
        chrome=mat('chrome', (0.9, 0.9, 0.9), 0.08, 1.0),
        alu=mat('aluminium_dark', (0.06, 0.06, 0.065), 0.38, 1.0),
        plastic=mat('plastic_black', (0.018, 0.018, 0.02), 0.45),
        rubber=mat('rubber', (0.02, 0.02, 0.02), 0.85),
        mesh=mat('chair_mesh', (0.02, 0.02, 0.02), 0.8),
        fabric=mat('chair_fabric', (0.02, 0.02, 0.022), 0.95),
        felt=mat('felt', (0.035, 0.035, 0.037), 0.98),
        keycap=mat('keycap', (0.035, 0.035, 0.038), 0.55),
        screen=mat('screen', (0.0, 0.0, 0.0), 0.05),
        ceramic=mat('ceramic', (0.78, 0.77, 0.74), 0.18),
        paper=mat('paper', (0.82, 0.80, 0.74), 0.9),
        cover=mat('notebook_cover', (0.03, 0.03, 0.032), 0.7),
        glass=mat('glass_dark', (0.01, 0.01, 0.01), 0.05),
        planter=mat('planter', (0.045, 0.045, 0.047), 0.75),
        soil=mat('mulch', (0.05, 0.035, 0.025), 0.95),
        pebble=mat('pebble', (0.05, 0.05, 0.052), 0.55),
        stem=mat('stem', (0.06, 0.12, 0.05), 0.5),
        sheath=mat('sheath', (0.12, 0.09, 0.05), 0.8),
        leaf=[mat('leaf_%d' % i, (0.05, 0.12, 0.05), 0.4) for i in range(3)],
        led=mat('status_led', (0.6, 0.6, 0.6), 0.4),
    )


# --------------------------------------------------------------------- desk
def build_desk():
    root = empty('Desk')
    L, D, T, H = 1.80, 0.85, 0.045, 0.74
    top = box('desktop', (L, D, T), (0, 0, H - T / 2), M['walnut'], root, bevel=0.003, segs=3, grain=0)
    # Matte black steel frame legs: closed rectangles of 60 x 15 mm flat bar.
    parts = []
    for sx in (-1, 1):
        x = sx * (L / 2 - 0.09)
        lh = H - T
        d = D - 0.10
        parts += [
            box('leg_f', (0.015, 0.06, lh), (x, -d / 2 + 0.03, lh / 2), M['steel'], bevel=0.0015),
            box('leg_b', (0.015, 0.06, lh), (x, d / 2 - 0.03, lh / 2), M['steel'], bevel=0.0015),
            box('leg_t', (0.015, d, 0.04), (x, 0, lh - 0.02), M['steel'], bevel=0.0015),
            box('leg_bot', (0.015, d, 0.03), (x, 0, 0.015), M['steel'], bevel=0.0015),
        ]
        # Adjustable glides.
        for y in (-d / 2 + 0.03, d / 2 - 0.03):
            parts.append(cyl('glide', 0.012, 0.006, (x, y, -0.003 + 0.003), M['rubber'], verts=16))
    # Stretcher rail and concealed cable tray toward the window (far) side.
    parts.append(box('rail', (L - 0.2, 0.03, 0.05), (0, D / 2 - 0.16, H - T - 0.025), M['steel'], bevel=0.0015))
    tray_y = D / 2 - 0.20
    parts.append(box('tray_base', (1.1, 0.14, 0.002), (0, tray_y, H - T - 0.11), M['steel']))
    parts.append(box('tray_back', (1.1, 0.002, 0.08), (0, tray_y + 0.07, H - T - 0.07), M['steel']))
    parts.append(box('tray_front', (1.1, 0.002, 0.05), (0, tray_y - 0.07, H - T - 0.085), M['steel']))
    # Power strip and bundled cables lying in the tray.
    parts.append(box('power_strip', (0.45, 0.05, 0.035), (-0.15, tray_y, H - T - 0.09), M['plastic'], bevel=0.003))
    for i in range(4):
        y = tray_y - 0.03 + i * 0.015
        pts = [(-0.55, y, H - T - 0.1), (0.0, y + 0.005, H - T - 0.1), (0.5, y, H - T - 0.1)]
        parts.append(tube_path('cable', pts, 0.0035, M['rubber']))
    # Cable spine dropping along the rear leg to the floor box.
    sx = -(L / 2 - 0.09) + 0.03
    parts.append(box('spine', (0.025, 0.025, H - T - 0.12), (sx, D / 2 - 0.08, (H - T - 0.12) / 2), M['steel'], bevel=0.003))
    frame = join('desk_frame', parts, root)
    return root


# ------------------------------------------------------------- monitors/arm
def build_monitor(name, parent, w=0.6132, h=0.3502):
    """27-inch class 16:9 panel: 597 x 336 mm active area, 6 mm bezels."""
    root = empty(name, parent)
    t_edge = 0.012
    body = box('body', (w, t_edge, h), (0, 0, 0), M['plastic'], bevel=0.0025, segs=3)
    # Rear chassis bulge housing electronics and VESA boss.
    back = box('back', (w * 0.62, 0.028, h * 0.62), (0, 0.018, -0.01), M['plastic'], bevel=0.008, segs=4)
    vesa = box('vesa', (0.11, 0.012, 0.11), (0, 0.036, -0.01), M['alu'], bevel=0.002)
    shell = join(name + '_shell', [body, back, vesa], root)
    # Screen surface: separate mesh so the app can drive it as a display.
    aw, ah = 0.5968, 0.3357
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=0.5)
    bmesh.ops.rotate(bm, verts=bm.verts, cent=Vector(), matrix=Matrix.Rotation(math.radians(90), 3, 'X'))
    bmesh.ops.scale(bm, vec=Vector((aw, 1, ah)), verts=bm.verts)
    bmesh.ops.translate(bm, vec=Vector((0, -t_edge / 2 - 0.0004, 0.0035)), verts=bm.verts)
    scr = mesh_obj(name + '_screen', bm, M['screen'], root)
    me = scr.data
    uvl = me.uv_layers.new()
    for poly in me.polygons:
        for li in poly.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            uvl.data[li].uv = (co.x / aw + 0.5, co.z / ah + 0.5 - 0.0035 / ah)
    # Thin chin with status LED.
    led = box('led', (0.003, 0.001, 0.0015), (w / 2 - 0.03, -t_edge / 2 - 0.0002, -h / 2 + 0.003), M['led'], root)
    return root


def build_monitor_arm(parent, desk_h, spread):
    """Dual monitor arm: desk clamp at the back edge, pole, two articulated arms."""
    root = empty('MonitorArm', parent)
    parts = []
    pole_h = 0.42
    # Clamp around the desktop rear edge.
    parts.append(box('clamp_top', (0.08, 0.11, 0.012), (0, 0.0, desk_h + 0.006), M['steel'], bevel=0.003))
    parts.append(box('clamp_back', (0.08, 0.012, 0.10), (0, 0.06, desk_h - 0.045), M['steel'], bevel=0.003))
    parts.append(box('clamp_bot', (0.08, 0.07, 0.012), (0, 0.03, desk_h - 0.09), M['steel'], bevel=0.003))
    parts.append(cyl('clamp_screw', 0.006, 0.05, (0, 0.03, desk_h - 0.115), M['brushed'], verts=16))
    parts.append(cyl('clamp_knob', 0.018, 0.012, (0, 0.03, desk_h - 0.14), M['plastic'], verts=24, bevel=0.002))
    parts.append(cyl('pole', 0.018, pole_h, (0, 0.0, desk_h + pole_h / 2), M['steel'], verts=32, bevel=0.001))
    parts.append(cyl('pole_cap', 0.019, 0.012, (0, 0.0, desk_h + pole_h + 0.006), M['plastic'], verts=32, bevel=0.003))
    collar_z = desk_h + 0.36
    parts.append(cyl('collar', 0.026, 0.04, (0, 0, collar_z), M['steel'], verts=32, bevel=0.003))
    for side in (-1, 1):
        # Two-segment arm reaching to each monitor's VESA hub.
        a0 = Vector((0, 0, collar_z))
        a1 = Vector((side * spread * 0.45, -0.05, collar_z))
        a2 = Vector((side * spread, -0.14, collar_z - 0.02))
        for p, q in ((a0, a1), (a1, a2)):
            mid = (p + q) / 2
            d = q - p
            ln = d.length
            seg = box('arm', (ln, 0.032, 0.026), (0, 0, 0), M['steel'], bevel=0.006, segs=3)
            ang = math.atan2(d.y, d.x)
            seg.matrix_world = Matrix.Translation(mid) @ Matrix.Rotation(ang, 4, 'Z') @ Matrix.Rotation(math.atan2(-d.z, math.hypot(d.x, d.y)), 4, 'Y')
            parts.append(seg)
            parts.append(cyl('joint', 0.022, 0.034, tuple(q), M['steel'], verts=32, bevel=0.003))
        parts.append(cyl('tilt', 0.012, 0.05, tuple(a2 + Vector((0, -0.02, 0))), M['alu'], verts=16,
                         rot=('X', math.radians(90))))
    join('monitor_arm', parts, root)
    return root


# ----------------------------------------------------------------- keyboard
def build_keyboard(parent):
    """Tenkeyless mechanical keyboard, ANSI layout, PBT caps, aluminium case."""
    root = empty('Keyboard', parent)
    u = 0.01905
    rows = [
        [1, None, 1, 1, 1, 1, None, 1, 1, 1, 1, None, 1, 1, 1, 1, None, 1, 1, 1],
        [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, None, 1, 1, 1],
        [1.5, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1.5, None, 1, 1, 1],
        [1.75, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2.25],
        [2.25, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2.75, None, None, 1],
        [1.25, 1.25, 1.25, 6.25, 1.25, 1.25, 1.25, 1.25, None, 1, 1, 1],
    ]
    gaps = {None: 0.25}
    case_w, case_d = 17.5 * u + 0.022 + 0.75 * u, 6.5 * u + 0.022
    case = box('case', (case_w, case_d, 0.022), (0, 0, 0.011), M['alu'], bevel=0.004, segs=4)
    plate = box('plate', (case_w - 0.016, case_d - 0.016, 0.004), (0, 0, 0.0215), M['plastic'])
    caps = []
    y0 = case_d / 2 - 0.011 - u / 2
    for ri, row in enumerate(rows):
        x = -case_w / 2 + 0.011
        y = y0 - ri * u - (0.25 * u if ri > 0 else 0)
        for k in row:
            if k is None:
                x += 0.5 * u if ri == 0 else u * (0.25 if ri < 4 else 1.0)
                continue
            w = k * u
            if ri == 4 and k == 1 and x > 0.12:  # arrow-up
                pass
            # Sculpted cap: tapered box, slightly dished top, row-dependent height.
            top_h = 0.0095 + (0.0012 if ri in (1, 5) else 0.0) - (0.0006 if ri == 3 else 0)
            bm = bmesh.new()
            bmesh.ops.create_cube(bm, size=1.0)
            for v in bm.verts:
                v.co.x *= w - 0.0012
                v.co.y *= u - 0.0012
                v.co.z = (v.co.z + 0.5) * top_h
                if v.co.z > top_h * 0.5:
                    v.co.x *= (w - 0.0045) / (w - 0.0012)
                    v.co.y *= (u - 0.0050) / (u - 0.0012)
            bmesh.ops.translate(bm, vec=Vector((x + w / 2, y, 0.0235)), verts=bm.verts)
            cap = mesh_obj('cap', bm, M['keycap'])
            box_uv(cap)
            finish(cap, 0.0011, 2, angle=30)
            caps.append(cap)
            x += w
        if ri == 3:
            pass
    keys = join('keycaps', caps, root)
    body = join('keyboard_case', [case, plate], root)
    # Braided cable leaving the back edge toward the tray grommet.
    tube_path('kb_cable', [(-0.12, case_d / 2, 0.01), (-0.12, case_d / 2 + 0.05, 0.004),
                           (-0.10, case_d / 2 + 0.25, 0.002), (-0.02, case_d / 2 + 0.40, 0.002)],
              0.002, M['fabric'], root)
    root.rotation_euler = (math.radians(4), 0, 0)
    return root


def build_mouse(parent):
    """Wireless ergonomic mouse, 125 x 64 x 39 mm, front toward +Y (the monitors).

    Lofted shell: plan and side profiles of a real right-handed mouse (palm hump
    toward the back, low nose), superelliptic cross-sections with near-vertical
    flanks, subdivided smooth. Split primary buttons with seams, a ridged rubber
    wheel in its slot, two thumb buttons on the left flank, glide feet underneath.
    """
    root = empty('Mouse', parent)
    L = 0.125

    def keys(t, pts):
        for (t0, v0), (t1, v1) in zip(pts, pts[1:]):
            if t <= t1:
                k = (t - t0) / (t1 - t0)
                k = k * k * (3 - 2 * k)
                return v0 + (v1 - v0) * k
        return pts[-1][1]

    # t = 0 at the back (palm, -Y), 1 at the nose (+Y).
    def width(t):
        return keys(t, [(0, 0.052), (0.28, 0.064), (0.58, 0.058), (0.82, 0.061), (1, 0.056)])

    def height(t):
        return keys(t, [(0, 0.024), (0.18, 0.034), (0.38, 0.039), (0.62, 0.034), (0.85, 0.026), (1, 0.019)])

    def plan(t):
        # Rounded ends: the outline closes as a superellipse at both ends.
        e = abs(2 * t - 1)
        return max(0.0, 1 - e ** 5) ** (1 / 5)

    def section(t, th):
        """Point on the shell at station t and angle th (0 = right flank, pi = left)."""
        k = plan(t)
        w = width(t) / 2 * k
        h = height(t) * (0.35 + 0.65 * k ** 0.5)
        c, s_ = math.cos(th), math.sin(th)
        x = w * math.copysign(abs(c) ** 0.55, c)
        z = 0.0025 + (h - 0.0025) * abs(s_) ** 0.75
        # Right-hand sculpt: thumb side (left, -X) slightly fuller and lower.
        if x < 0:
            x *= 1.04
            z -= 0.002 * abs(c)
        return Vector((x, -L / 2 + t * L, z))

    def top_z(x, t):
        """Shell height at lateral x and station t (for seams and the wheel)."""
        best, bz = 9, 0
        for i in range(181):
            th = math.pi * i / 180
            p = section(t, th)
            if abs(p.x - x) < best:
                best, bz = abs(p.x - x), p.z
        return bz

    bm = bmesh.new()
    nt, nth = 48, 36
    rings = []
    for j in range(nt + 1):
        t = 0.004 + 0.992 * j / nt
        ring = [bm.verts.new(section(t, math.pi * i / nth)) for i in range(nth + 1)]
        # Close the ring under the mouse along the flat base.
        ring_b = [bm.verts.new(Vector((ring[-1].co.x * (1 - f) + ring[0].co.x * f, ring[0].co.y, 0.0012)))
                  for f in (0.0, 1.0)]
        rings.append(ring + ring_b)
    n = len(rings[0])
    for a_, b_ in zip(rings, rings[1:]):
        for i in range(n):
            bm.faces.new((a_[i], a_[(i + 1) % n], b_[(i + 1) % n], b_[i]))
    for ring, rev in ((rings[0], True), (rings[-1], False)):
        bm.faces.new(list(reversed(ring)) if rev else ring)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    shell = mesh_obj('mouse_shell', bm, M['plastic'], root)
    sub = shell.modifiers.new('sub', 'SUBSURF')
    sub.levels = 2
    box_uv(shell)
    finish(shell, 0, angle=80)

    # Seams: centre split between the buttons, and the curved line where the
    # buttons meet the palm shell. Thin dark grooves sunk into the surface.
    t_wheel, t_seam = 0.74, 0.50
    split = [(0.0, -L / 2 + t * L, top_z(0.0, t) + 0.0001) for t in [t_seam + (0.985 - t_seam) * i / 10 for i in range(11)]]
    tube_path('mouse_split', split, 0.00045, M['rubber'], root, sides=4)
    seam = []
    for i in range(17):
        x = -0.026 + 0.052 * i / 16
        t = t_seam + 0.05 * (x / 0.026) ** 2
        seam.append((x, -L / 2 + t * L, top_z(x, t) + 0.0001))
    tube_path('mouse_seam', seam, 0.00045, M['rubber'], root, sides=4)

    # Scroll wheel: ridged rubber tyre on a hub, sitting in a dark slot.
    yw = -L / 2 + t_wheel * L
    zw = top_z(0.0, t_wheel) - 0.0062
    slot = box('wheel_slot', (0.0105, 0.026, 0.004), (0, yw, zw + 0.004), M['rubber'], root, bevel=0.0015, segs=2)
    bm = bmesh.new()
    seg = 64
    bmesh.ops.create_circle(bm, cap_ends=True, segments=seg, radius=1.0)
    ex = bmesh.ops.extrude_face_region(bm, geom=bm.faces[:])
    for v in [e for e in ex['geom'] if isinstance(e, bmesh.types.BMVert)]:
        v.co.z += 1.0
    for v in bm.verts:
        i = round(math.atan2(v.co.y, v.co.x) / (2 * math.pi) * seg)
        r = 0.0112 if i % 2 == 0 else 0.0104
        ln = math.hypot(v.co.x, v.co.y)
        if ln > 1e-6:
            v.co.x, v.co.y = v.co.x / ln * r, v.co.y / ln * r
        v.co.z = (v.co.z - 0.5) * 0.0068
    bmesh.ops.rotate(bm, verts=bm.verts, cent=Vector(), matrix=Matrix.Rotation(math.radians(90), 3, 'Y'))
    bmesh.ops.translate(bm, vec=Vector((0, yw, zw)), verts=bm.verts)
    wheel = mesh_obj('wheel', bm, M['rubber'], root)
    finish(wheel, 0.0006, 2, angle=40)

    # Thumb buttons on the left flank, slightly proud of the shell.
    for t0 in (0.46, 0.58):
        ys = -L / 2 + (t0 + 0.05) * L
        p = section(t0 + 0.05, math.pi * 0.83)
        btn = box('thumb_button', (0.004, 0.017, 0.007), (p.x - 0.0012, ys, p.z - 0.004), M['plastic'], root,
                  bevel=0.0018, segs=3)
    # Glide feet.
    for y in (-0.045, 0.045):
        box('mouse_foot', (0.03, 0.008, 0.0008), (0, y, 0.0004), M['rubber'], root, bevel=0.0003)
    return root


# -------------------------------------------------------------- accessories
def build_accessories(parent):
    root = empty('Accessories', parent)
    # Charcoal felt desk mat 900 x 400 x 3 mm.
    mat_o = box('desk_mat', (0.90, 0.40, 0.003), (0, 0, 0.0015), M['felt'], root, bevel=0.0012)
    # Hardcover notebook (A5) with elastic, closed, and a brushed pen.
    nb = empty('Notebook', root, (0.62, -0.02, 0))
    nb.rotation_euler = (0, 0, math.radians(-8))
    box('nb_pages', (0.142, 0.206, 0.015), (0.001, 0, 0.0095), M['paper'], nb, bevel=0.001)
    box('nb_cover_b', (0.148, 0.212, 0.002), (0, 0, 0.001), M['cover'], nb, bevel=0.0008)
    box('nb_cover_t', (0.148, 0.212, 0.002), (0, 0, 0.018), M['cover'], nb, bevel=0.0008)
    box('nb_spine', (0.004, 0.212, 0.019), (-0.073, 0, 0.0095), M['cover'], nb, bevel=0.0015)
    box('nb_band', (0.006, 0.2135, 0.0195), (0.055, 0, 0.0098), M['rubber'], nb)
    pen = cyl('pen', 0.0048, 0.142, (0.705, -0.02, 0.0048), M['brushed'], root, verts=24, bevel=0.0012,
              rot=('X', math.radians(90)))
    spin(pen, math.radians(-8))
    clip = box('pen_clip', (0.0025, 0.05, 0.002), (0.705, 0.02, 0.0098), M['chrome'], root)
    # Stoneware mug, lathe profile + handle.
    prof = [(0.0, 0.0), (0.036, 0.0), (0.040, 0.004), (0.041, 0.05), (0.042, 0.094), (0.0395, 0.095),
            (0.0375, 0.093), (0.0365, 0.05), (0.035, 0.009), (0.0, 0.008)]
    bm = bmesh.new()
    rings = []
    seg = 48
    for (r_, z) in prof:
        ring = []
        for i in range(seg):
            a = 2 * math.pi * i / seg
            ring.append(bm.verts.new((r_ * math.cos(a), r_ * math.sin(a), z)))
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        for i in range(seg):
            bm.faces.new((a[i], a[(i + 1) % seg], b[(i + 1) % seg], b[i]))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mug = mesh_obj('mug', bm, M['ceramic'], root)
    cyl_uv(mug)
    finish(mug, 0, angle=50)
    handle_pts = [(0.040 + 0.024 * math.sin(t), 0, 0.048 + 0.028 * math.cos(t))
                  for t in [i / 10 * math.pi for i in range(11)]]
    h = tube_path('mug_handle', handle_pts, 0.0055, M['ceramic'], root)
    mug_root = empty('Mug', root, (0.68, 0.17, 0))
    mug.parent = mug_root
    h.parent = mug_root
    mug_root.rotation_euler = (0, 0, math.radians(35))
    # Phone, face down.
    ph = box('phone', (0.0716, 0.147, 0.0078), (-0.66, 0.06, 0.0039), M['glass'], root, bevel=0.0035, segs=4)
    spin(ph, math.radians(12))
    cam = box('phone_cam', (0.03, 0.03, 0.0015), (-0.66 + 0.012, 0.06 + 0.048, 0.0085), M['alu'], root, bevel=0.004)
    return root


def build_desk_set():
    reset()
    materials()
    root = build_desk()
    H = 0.74
    # Monitors: 27-inch pair, angled toward the user. User sits on -Y side of the desk
    # in Blender (glTF +Z), facing +Y toward the window.
    mons = empty('Monitors', root, (0, 0, 0))
    spread = 0.31
    for side, name in ((-1, 'MonitorLeft'), (1, 'MonitorRight')):
        m = build_monitor(name, mons)
        m.location = (side * spread, 0.20 - 0.14 - 0.04, H + 0.20 + 0.175)
        m.rotation_euler = (math.radians(-3), 0, math.radians(side * -11))
    arm = build_monitor_arm(mons, H, spread)
    arm.location = (0, 0.20 + 0.02, 0)
    # Keyboard + mouse on the mat; user side is -Y.
    acc = build_accessories(root)
    acc.location = (0, -0.18, H)
    kb = build_keyboard(acc)
    kb.location = (-0.06, -0.02, 0.003)
    ms = build_mouse(acc)
    ms.location = (0.29, -0.03, 0.003)
    ms.rotation_euler = (0, 0, math.radians(-6))
    export('desk_set', root)


# -------------------------------------------------------------------- chair
def build_chair():
    reset()
    materials()
    root = empty('Chair')
    parts = []
    # Five-star aluminium base, 680 mm diameter, with twin-wheel casters.
    hub_z = 0.105
    parts.append(cyl('hub', 0.045, 0.06, (0, 0, hub_z), M['alu'], verts=40, bevel=0.006, segs=3))
    for i in range(5):
        a = 2 * math.pi * i / 5 + math.pi / 2
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        for v in bm.verts:
            t = v.co.x + 0.5  # 0 at hub -> 1 at tip
            w = 0.044 * (1 - t) + 0.028 * t
            hgt = 0.040 * (1 - t) + 0.022 * t
            v.co = Vector((0.04 + t * 0.29, v.co.y * w, hub_z - 0.005 + (v.co.z) * hgt - t * 0.045 + (0.008 if v.co.z > 0 else 0) * (1 - t)))
        bmesh.ops.rotate(bm, verts=bm.verts, cent=Vector(), matrix=Matrix.Rotation(a, 3, 'Z'))
        leg = mesh_obj('star', bm, M['alu'])
        box_uv(leg)
        finish(leg, 0.006, 3, angle=30)
        parts.append(leg)
        tip = Vector((math.cos(a), math.sin(a), 0)) * 0.325
        # Caster stem: hidden inside the leg tip (its top stays below the leg's top face).
        parts.append(cyl('stem', 0.006, 0.016, (tip.x, tip.y, 0.060), M['chrome'], verts=12))
        perp = Vector((-math.sin(a), math.cos(a), 0))
        housing = box('caster_h', (0.05, 0.024, 0.034), (tip.x, tip.y, 0.058), M['plastic'], bevel=0.008, segs=3)
        spin(housing, a + math.pi / 2)
        parts.append(housing)
        for s in (-1, 1):
            c = tip + perp * 0.0 + Vector((math.cos(a), math.sin(a), 0)) * 0.012
            wh = cyl('wheel', 0.025, 0.016, (0, 0, 0), M['rubber'], verts=28, bevel=0.004, segs=2,
                     rot=('Y', math.radians(90)))
            wh.matrix_world = Matrix.Translation((c.x + perp.x * s * 0.016, c.y + perp.y * s * 0.016, 0.025)) @ Matrix.Rotation(a + math.pi / 2, 4, 'Z')
            parts.append(wh)
    # Gas lift: black shroud + chrome piston.
    parts.append(cyl('shroud', 0.032, 0.17, (0, 0, 0.22), M['plastic'], verts=40, bevel=0.003, r2=0.027))
    parts.append(cyl('piston', 0.014, 0.1, (0, 0, 0.35), M['chrome'], verts=32))
    # Tilt mechanism.
    parts.append(box('mech', (0.22, 0.26, 0.06), (0, 0.01, 0.37), M['plastic'], bevel=0.01, segs=3))
    parts.append(cyl('paddle', 0.008, 0.10, (0.15, -0.06, 0.37), M['plastic'], verts=12, rot=('Y', math.radians(90))))
    base = join('chair_base', parts, root)

    # ---- Herman Miller Embody ------------------------------------------------
    # Thin seat on a black pan; a narrow, hourglass back of pixelated support under a
    # knit textile, carried by a central "backbone" of vertebrae with flexible ribs
    # branching sideways (the signature rear view); slim posts with small arm pads.
    # Dimensions follow the published Embody spec (seat 0.47 x 0.43, back ~0.6 tall).
    seat_top = 0.47

    def seat_outline(u, v):
        """Superellipse seat plan: u,v in [-1,1] -> (x, y). Slightly narrower at the back."""
        w = 0.235 * (1 - 0.06 * (v + 1) / 2)
        return w * u, 0.215 * v

    bm = bmesh.new()
    nu, nv = 18, 16
    grid = []
    for j in range(nv + 1):
        row = []
        for i in range(nu + 1):
            t = i / nu * 2 - 1
            q = j / nv * 2 - 1
            # Squircle mapping keeps the corners generously rounded.
            u = math.copysign(abs(t) ** 0.6, t) * (1 - 0.18 * abs(q) ** 6)
            v = math.copysign(abs(q) ** 0.6, q) * (1 - 0.18 * abs(t) ** 6)
            x, y = seat_outline(u, v)
            dish = 0.010 * (1 - min(1, u * u)) * (1 - min(1, v * v))
            fall = 0.03 * max(0.0, (-v - 0.55) / 0.45) ** 2       # waterfall front (-Y)
            row.append(bm.verts.new((x, y, seat_top - dish - fall)))
        grid.append(row)
    for j in range(nv):
        for i in range(nu):
            bm.faces.new((grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]))
    seat = mesh_obj('seat', bm, M['fabric'], root)
    sol = seat.modifiers.new('sol', 'SOLIDIFY')
    sol.thickness = 0.045
    sol.offset = -1
    sub = seat.modifiers.new('sub', 'SUBSURF')
    sub.levels = 2
    box_uv(seat)
    finish(seat, 0, angle=80)
    box('seat_pan', (0.43, 0.39, 0.022), (0, 0.005, seat_top - 0.058), M['plastic'], root, bevel=0.01, segs=3)

    # Back: front surface sampled on (x, v); hourglass width, lumbar curve, recline.
    back_h = 0.60
    widths = [(0.0, 0.13), (0.12, 0.16), (0.30, 0.17), (0.55, 0.205), (0.74, 0.218), (0.86, 0.205), (1.0, 0.13)]

    def half_w(v):
        for (v0, w0), (v1, w1) in zip(widths, widths[1:]):
            if v <= v1:
                t = (v - v0) / (v1 - v0)
                t = t * t * (3 - 2 * t)
                return w0 + (w1 - w0) * t
        return widths[-1][1]

    def outline_w(v):
        """Half width of the cushion outline, top corners rounded over the last 16 %."""
        hw = half_w(v)
        if v > 0.84:
            hw *= math.sqrt(max(0.05, 1 - ((v - 0.84) / 0.16) ** 2 * 0.5))
        return hw

    def back_point(x, v):
        """Front surface of the back at lateral x (m) and height fraction v."""
        z = seat_top + 0.035 + back_h * v
        y = 0.175 + 0.13 * max(0.0, v) ** 1.25              # ~13 degree recline
        y -= 0.022 * math.exp(-((v - 0.24) / 0.13) ** 2)   # lumbar
        y -= 0.012 * max(0.0, (v - 0.86) / 0.14) ** 2      # top edge rolls forward
        hw = half_w(v)
        y -= 0.055 * (x / 0.23) ** 2                        # wraps around the sitter
        return Vector((x, y, z))

    CUSHION = 0.028

    def rear_frame(x, v):
        """Point on the cushion's rear face and its outward (backward) normal.

        The solidify modifier offsets along the surface normal, so the rear face is
        front + n * thickness, with n tilting sideways where the back wraps."""
        e = 1e-3
        p = back_point(x, v)
        du = back_point(x + e, v) - back_point(x - e, v)
        dv = back_point(x, v + e) - back_point(x, v - e)
        n = dv.cross(du).normalized()
        if n.y < 0:
            n = -n
        return p + n * CUSHION, n

    bm = bmesh.new()
    nx_, nz_ = 20, 26
    rows = []
    for j in range(nz_ + 1):
        v = j / nz_
        hw = outline_w(v)
        row = []
        for i in range(nx_ + 1):
            u = i / nx_ * 2 - 1
            row.append(bm.verts.new(back_point(u * hw, v)))
        rows.append(row)
    for j in range(nz_):
        for i in range(nx_):
            bm.faces.new((rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]))
    back = mesh_obj('back_cushion', bm, M['fabric'])
    sol = back.modifiers.new('sol', 'SOLIDIFY')
    sol.thickness = 0.028
    # The faces are wound so their normals point forward (-Y, toward the sitter);
    # offset -1 grows the thickness against the normal, i.e. behind the sampled
    # front surface. (It was +1, which pushed the cushion 28 mm forward and left the
    # backbone and ribs floating that far behind it.)
    sol.offset = -1
    sub = back.modifiers.new('sub', 'SUBSURF')
    sub.levels = 1
    box_uv(back)
    finish(back, 0, angle=80)
    back_parts = [back]

    # Backbone: vertebrae pressed against the cushion's rear face on the centreline,
    # sweeping down and forward under the seat into the tilt mechanism.
    VERT_D = 0.026
    spine_pts = []
    for k in range(16):
        v = 0.86 - k * (0.92 / 15)
        if v >= 0:
            q, n = rear_frame(0, v)
            p = q + n * (VERT_D / 2)
        else:
            # Below the back: curve under the seat to the mechanism.
            t = -v / 0.06
            q, n = rear_frame(0, 0)
            p0 = q + n * (VERT_D / 2)
            p = p0.lerp(Vector((0, 0.16, seat_top - 0.09)), min(1.0, t))
        spine_pts.append(p)
    spine_pts += [Vector((0, 0.13, seat_top - 0.10)), Vector((0, 0.06, seat_top - 0.10))]
    back_parts.append(tube_path('spine_core', [tuple(p) for p in spine_pts], 0.011, M['plastic']))
    # Rounded head where the backbone ends at the top of the back.
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=12, radius=1.0)
    bmesh.ops.scale(bm, vec=Vector((0.026, VERT_D / 2, 0.022)), verts=bm.verts)
    bmesh.ops.translate(bm, vec=spine_pts[0] + Vector((0, 0, 0.006)), verts=bm.verts)
    head = mesh_obj('spine_head', bm, M['plastic'])
    finish(head, 0, angle=80)
    back_parts.append(head)
    for k in range(len(spine_pts) - 3):
        a_, b_ = spine_pts[k], spine_pts[k + 1]
        mid = (a_ + b_) / 2
        d = (b_ - a_).normalized()
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=Vector((0.05 - 0.0015 * k, VERT_D, (b_ - a_).length * 0.72)), verts=bm.verts)
        rot = Vector((0, 0, 1)).rotation_difference(d).to_matrix()
        bmesh.ops.rotate(bm, verts=bm.verts, cent=Vector(), matrix=rot)
        bmesh.ops.translate(bm, vec=mid, verts=bm.verts)
        vert = mesh_obj('vertebra', bm, M['plastic'])
        box_uv(vert)
        finish(vert, 0.008, 3, angle=30)
        back_parts.append(vert)

    # Ribs: flexible branches moulded onto the cushion's rear face. Each runs from the
    # backbone out toward the edge along the surface itself (following the lumbar
    # curve and the wrap), sweeping slightly upward, half sunk into the back so it
    # reads as one part with it from every angle. Tips stop inside the outline.
    RIB_R = 0.0048
    for k in range(12):
        v0 = 0.07 + k * (0.76 / 11)
        for s in (-1, 1):
            pts, radii = [], []
            for i in range(11):
                t = i / 10
                v = min(0.9, v0 + 0.035 * t * t)
                x = s * outline_w(v) * 0.85 * t
                q, n = rear_frame(x, v)
                # Start buried in the vertebra, end half sunk into the cushion.
                lift = (VERT_D * 0.45) * (1 - t) ** 2 + RIB_R * 0.35
                pts.append(tuple(q + n * lift))
                radii.append(1.0 - 0.45 * t)
            back_parts.append(tube_path('rib', pts, RIB_R, M['plastic'], sides=8, rscale=radii))
    join('chair_back', back_parts, root)

    # Arms: an L bracket runs out from the tilt mechanism under the seat, turns up
    # into a height-adjustable post (outer sleeve + inner stem) that carries the pad.
    arms = []
    for s in (-1, 1):
        x = s * 0.262
        yb = 0.055
        arms.append(box('arm_bracket', (0.30 * 0.5 + 0.02, 0.05, 0.016), (s * (0.11 + 0.075), yb, seat_top - 0.080),
                        M['plastic'], bevel=0.005, segs=3))
        arms.append(box('arm_elbow', (0.04, 0.05, 0.05), (x, yb, seat_top - 0.068), M['plastic'], bevel=0.012, segs=4))
        arms.append(box('arm_sleeve', (0.034, 0.048, 0.15), (x, yb - 0.004, seat_top + 0.0), M['plastic'], bevel=0.010, segs=4))
        arms.append(box('arm_stem', (0.026, 0.038, 0.10), (x, yb - 0.008, seat_top + 0.11), M['alu'], bevel=0.006, segs=3))
        arms.append(box('arm_button', (0.006, 0.016, 0.03), (x - s * 0.018, yb - 0.018, seat_top + 0.05), M['rubber'], bevel=0.002))
        arms.append(box('arm_cap', (0.05, 0.11, 0.012), (x, yb - 0.01, seat_top + 0.162), M['plastic'], bevel=0.004, segs=3))
        pad = box('arm_pad', (0.075, 0.23, 0.024), (x, 0.02, seat_top + 0.180), M['rubber'], bevel=0.011, segs=4)
        arms.append(pad)
    # Seat-depth and tilt knobs at the front corners of the mechanism.
    for s in (-1, 1):
        arms.append(cyl('knob', 0.02, 0.025, (s * 0.2, -0.13, seat_top - 0.085), M['plastic'], verts=24,
                        bevel=0.004, rot=('Y', math.radians(90))))
    join('chair_arms', arms, root)
    export('chair', root)


# ----------------------------------------------------------------------- tv
def build_tv():
    reset()
    materials()
    root = empty('Television')
    # 98-inch class: 2168 x 1219 mm active area, 5 mm bezel, 26 mm flush profile.
    aw, ah = 2.1675, 1.2192
    w, h, t = aw + 0.010, ah + 0.010, 0.026
    shell = box('tv_shell', (w, t, h), (0, 0, 0), M['plastic'], bevel=0.002, segs=3)
    rear = box('tv_rear', (w - 0.1, 0.02, h - 0.1), (0, 0.022, 0), M['alu'], bevel=0.01, segs=3)
    join('tv_body', [shell, rear], root)
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=0.5)
    bmesh.ops.rotate(bm, verts=bm.verts, cent=Vector(), matrix=Matrix.Rotation(math.radians(90), 3, 'X'))
    bmesh.ops.scale(bm, vec=Vector((aw, 1, ah)), verts=bm.verts)
    bmesh.ops.translate(bm, vec=Vector((0, -t / 2 - 0.0004, 0)), verts=bm.verts)
    scr = mesh_obj('tv_screen', bm, M['screen'], root)
    me = scr.data
    uvl = me.uv_layers.new()
    for poly in me.polygons:
        for li in poly.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            uvl.data[li].uv = (co.x / aw + 0.5, co.z / ah + 0.5)
    export('television', root)


# -------------------------------------------------------------------- plant
def leaf_mesh(name, length, width, fold, droop, twist, material, nu=26, nv=8):
    """Leaf blade on a grid: u along the blade, v across. Folded V section along the
    midrib, gravity droop along the length, slight twist and a wavy margin."""
    bm = bmesh.new()
    grid = []
    wav = R.uniform(0, 6.28)
    for i in range(nu + 1):
        u = i / nu
        row = []
        for j in range(nv + 1):
            v = j / nv * 2 - 1
            x = u * length
            y = v * width / 2
            z = -abs(v) * fold * width / 2 * (1 - 0.3 * u)
            z += -droop * (u ** 2) * length
            z += 0.004 * math.sin(u * 30 + wav + v * 2) * abs(v)  # margin ripple
            ang = twist * u
            yy = y * math.cos(ang) - z * math.sin(ang)
            zz = y * math.sin(ang) + z * math.cos(ang)
            vert = bm.verts.new((x, yy, zz))
            row.append(vert)
        grid.append(row)
    uvq = []
    for i in range(nu):
        for j in range(nv):
            f = bm.faces.new((grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]))
            uvq.append((f, i, j))
    uv = bm.loops.layers.uv.verify()
    for f, i, j in uvq:
        for lp, (di, dj) in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
            lp[uv].uv = ((i + di) / nu, (j + dj) / nv)
    o = mesh_obj(name, bm, material)
    finish(o, 0, angle=89)
    return o


def build_plant():
    reset()
    materials()
    root = empty('Plant')
    # Matte charcoal planter: 560 mm dia, 620 mm tall, slight taper, rolled rim.
    pr, ph = 0.28, 0.62
    planter = []
    planter.append(cyl('planter_body', pr, ph, (0, 0, ph / 2), M['planter'], verts=72, r2=pr, bevel=0.0))
    pb = planter[-1]
    pb.data  # outer shell taper: wider at top
    for v in pb.data.vertices:
        if v.co.z < 0:
            v.co.x *= 0.88
            v.co.y *= 0.88
    pb.location = (0, 0, 0)
    rim = cyl('planter_rim', pr + 0.003, 0.025, (0, 0, ph - 0.0125), M['planter'], verts=72, bevel=0.008, segs=4)
    planter.append(rim)
    foot = cyl('planter_foot', pr * 0.84, 0.012, (0, 0, 0.006), M['rubber'], verts=48)
    planter.append(foot)
    inner = cyl('planter_inner', pr - 0.015, 0.06, (0, 0, ph - 0.03), M['planter'], verts=72, cap=False)
    planter.append(inner)
    join('planter', planter, root)
    soil_z = ph - 0.045
    soil = cyl('soil', pr - 0.016, 0.01, (0, 0, soil_z), M['soil'], root, verts=64)
    # Black river pebble top-dressing.
    pebbles = []
    for i in range(140):
        a = R.uniform(0, 2 * math.pi)
        rr = math.sqrt(R.uniform(0, 1)) * (pr - 0.04)
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0)
        sx, sy, sz = R.uniform(0.012, 0.022), R.uniform(0.009, 0.016), R.uniform(0.006, 0.01)
        for v in bm.verts:
            v.co = Vector((v.co.x * sx, v.co.y * sy, v.co.z * sz))
        bmesh.ops.rotate(bm, verts=bm.verts, cent=Vector(), matrix=Matrix.Rotation(R.uniform(0, 6.3), 3, 'Z'))
        bmesh.ops.translate(bm, vec=Vector((rr * math.cos(a), rr * math.sin(a), soil_z + 0.006)), verts=bm.verts)
        p = mesh_obj('pebble', bm, M['pebble'])
        box_uv(p)
        finish(p, 0, angle=89)
        pebbles.append(p)
    join('pebbles', pebbles, root)

    # Strelitzia nicolai: clump of stems from 3 offsets; each stem carries a petiole
    # and a large banana-like blade. Heights 1.3 - 2.3 m above floor.
    stems, sheaths = [], []
    leaves = [[], [], []]
    clumps = [(0.0, 0.0), (0.07, 0.05), (-0.06, 0.06), (0.03, -0.08)]
    leaf_count = 19
    for k in range(leaf_count):
        cx, cy = clumps[k % len(clumps)]
        base = Vector((cx + R.uniform(-0.02, 0.02), cy + R.uniform(-0.02, 0.02), soil_z))
        az = 2 * math.pi * k / leaf_count * 2.618 + R.uniform(-0.3, 0.3)  # golden-angle-ish phyllotaxis
        lean = R.uniform(0.10, 0.42) * (1.0 if k > 2 else 0.4)
        stem_len = R.uniform(0.55, 1.2) * (1.15 if k < 5 else 1.0)
        dirv = Vector((math.cos(az) * math.sin(lean), math.sin(az) * math.sin(lean), math.cos(lean)))
        pts, rs = [], []
        for i in range(9):
            t = i / 8
            bend = Vector((math.cos(az), math.sin(az), 0)) * (t ** 2) * 0.08 * stem_len
            p = base + dirv * stem_len * t + bend
            pts.append(tuple(p))
            rs.append(1.0 - 0.55 * t)
        stems.append(tube_path('petiole', pts, 0.016, M['stem'], rscale=rs, sides=10))
        # Papery sheath at the base.
        sh_pts = [tuple(base + dirv * 0.18 * t) for t in (0, 0.5, 1)]
        sheaths.append(tube_path('sheath', sh_pts, 0.026, M['sheath'], rscale=[1.0, 0.85, 0.55], sides=10))
        tip = Vector(pts[-1])
        length = R.uniform(0.5, 0.82)
        width = length * R.uniform(0.33, 0.42)
        mi = k % 3
        lf = leaf_mesh('leaf', length, width, fold=R.uniform(0.25, 0.5), droop=R.uniform(0.05, 0.18),
                       twist=R.uniform(-0.5, 0.5), material=M['leaf'][mi])
        # Orient the blade continuing the petiole, pitched up then arching outward.
        pitch = math.radians(R.uniform(-70, -35)) if lean < 0.25 else math.radians(R.uniform(-45, -10))
        lf.matrix_world = (Matrix.Translation(tip) @ Matrix.Rotation(az, 4, 'Z') @
                           Matrix.Rotation(pitch, 4, 'Y') @ Matrix.Rotation(R.uniform(-0.4, 0.4), 4, 'X'))
        leaves[mi].append(lf)
    join('petioles', stems, root)
    join('sheaths', sheaths, root)
    for i, group in enumerate(leaves):
        if group:
            join('leaves_%d' % i, group, root)
    export('plant', root)


# ---------------------------------------------------------------- hardware
def build_hardware():
    reset()
    materials()
    root = empty('Hardware')
    # Lever handle on round rose (brushed stainless), projecting toward -Y.
    lever = empty('DoorLever', root)
    rose = cyl('rose', 0.026, 0.008, (0, -0.004, 0), M['brushed'], lever, verts=48, bevel=0.002, rot=('X', math.radians(90)))
    neck = cyl('neck', 0.0095, 0.045, (0, -0.03, 0), M['brushed'], lever, verts=32, bevel=0.002, rot=('X', math.radians(90)))
    arm = tube_path('lever', [(0, -0.052, 0), (0.03, -0.058, 0), (0.13, -0.058, 0)], 0.0095, M['brushed'], lever)
    esc = cyl('escutcheon', 0.017, 0.006, (0, -0.003, -0.075), M['brushed'], lever, verts=40, bevel=0.0015,
              rot=('X', math.radians(90)))
    # Recessed downlight seen from below: flush 90 mm black trim ring, deep matte
    # baffle (read as a dark annulus) and the warm diffuser lens. Sits on the soffit.
    dl = empty('Downlight', root)
    cyl('trim', 0.046, 0.0015, (0, 0, -0.00075), M['plastic'], dl, verts=48, bevel=0.0006)
    cyl('baffle', 0.036, 0.0005, (0, 0, -0.0018), M['rubber'], dl, verts=40)
    cyl('lens', 0.017, 0.0004, (0, 0, -0.0024), M['led'], dl, verts=32)
    export('hardware', root)


if __name__ == '__main__':
    import sys
    which = sys.argv[1:] or ['desk', 'chair', 'tv', 'plant', 'hardware']
    if 'desk' in which:
        build_desk_set()
    if 'chair' in which:
        build_chair()
    if 'tv' in which:
        build_tv()
    if 'plant' in which:
        build_plant()
    if 'hardware' in which:
        build_hardware()
