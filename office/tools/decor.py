"""
Decor pipeline: Poly Haven CC0 photoscans -> web-ready GLBs for the offices.

    python3 office/tools/fetch_decor.py            # downloads the 2K glTF sources
    cd /tmp/blend && python3 office/tools/decor.py [names...]
    office/tools/pack_models.sh                    # meshopt-compresses raw/*.glb

Every prop keeps the scan's own PBR maps (base colour, roughness, OpenGL normal),
downsized to the screen size it is seen at and re-encoded as WebP inside the GLB.
Origins are placed at the footprint centre on the floor (z = 0) so placement code
can set them straight onto a shelf, table or floor. Scans that arrive without a pot
(money tree, calathea, fern) are planted into planters built with the same shared
materials as the existing bird of paradise, so they bind to the engine's UHD sets.

Source licence: CC0 (https://polyhaven.com/license).
"""
import glob
import math
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import model_props as P  # noqa: E402  (imports bpy)
import bpy  # noqa: E402
import bmesh  # noqa: E402
from mathutils import Vector  # noqa: E402

SRC = os.environ.get('DECOR_SRC', '/tmp/decor_src')
OUT = P.OUT

# name: Poly Haven id, texture edge in px, optional variant / pot / decimation.
# Texture size follows the screen footprint: shelf props 1K, furniture and plants 2K.
SPEC = {
    'vase_tall': dict(src='ceramic_vase_03', tex=1024),
    'vase_round': dict(src='ceramic_vase_02', tex=1024),
    'vase_jug': dict(src='ceramic_vase_04', tex=1024),
    'vase_wide': dict(src='ceramic_vase_01', tex=1024),
    'camera': dict(src='Camera_01', tex=1024),
    'shell': dict(src='lambis_shell', tex=1024),
    'elephant': dict(src='carved_wooden_elephant', tex=512),
    'frame_photo': dict(src='standing_picture_frame_01', tex=1024),
    'frame_art': dict(src='hanging_picture_frame_01', tex=2048),
    'clock': dict(src='wall_clock', tex=1024),
    'cassette': dict(src='cassette_player', tex=1024),
    'console': dict(src='gaming_console', tex=1024),
    'chess': dict(src='chess_set', tex=1024),
    'lounge_chair': dict(src='mid_century_lounge_chair', tex=2048),
    'armchair': dict(src='modern_arm_chair_01', tex=2048),
    'coffee_table': dict(src='modern_coffee_table_01', tex=2048),
    'side_table': dict(src='side_table_01', tex=1024),
    'credenza': dict(src='modern_wooden_cabinet', tex=2048),
    'succulent': dict(src='potted_plant_04', tex=1024),
    'plant_tall': dict(src='potted_plant_01', tex=2048, decimate=0.5),
    'plant_low': dict(src='potted_plant_02', tex=2048),
    'money_tree': dict(src='pachira_aquatica_01', variant='_d', tex=2048,
                       pot=dict(kind='planter', r=0.25, h=0.46)),
    'calathea': dict(src='calathea_orbifolia_01', variant='_b', tex=1024,
                     pot=dict(kind='ceramic', r=0.13, h=0.2)),
    'fern': dict(src='fern_02', variant='_a', tex=1024,
                 pot=dict(kind='ceramic', r=0.11, h=0.15)),
}

# Hand-picked from the 87-book scan set: muted spines with a few colour accents.
BOOKS = ['02h', '06h', '08h', '24h', '35h', '36h', '41h', '48h', '49h', '51h', '65h', '66h', '68h',
         '80h', '85h', '87h', '44h', '03h', '04s', '09s', '25s', '31s', '33s', '56s', '58s', '61s',
         '78s', '86s', '67s', '57s']


def meshes():
    return [o for o in bpy.data.objects if o.type == 'MESH']


def load(src):
    P.reset()
    path = glob.glob(os.path.join(SRC, src, '*.gltf'))[0]
    bpy.ops.import_scene.gltf(filepath=path)
    for o in bpy.data.objects:
        o.select_set(False)
    return meshes()


def bounds(objs):
    pts = [o.matrix_world @ Vector(c) for o in objs for c in o.bound_box]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return lo, hi


def apply_transforms(objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
        if o.parent:
            mw = o.matrix_world.copy()
            o.parent = None
            o.matrix_world = mw
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


def ground(objs, z=0.0):
    """Footprint centre to the origin, lowest point on z."""
    lo, hi = bounds(objs)
    shift = Vector((-(lo.x + hi.x) / 2, -(lo.y + hi.y) / 2, z - lo.z))
    for o in objs:
        o.location += shift
    apply_transforms(objs)


def shrink_images(size):
    for img in bpy.data.images:
        w, h = img.size
        if w > size or h > size:
            s = size / max(w, h)
            img.scale(max(1, round(w * s)), max(1, round(h * s)))


def prefix_materials(name):
    for m in bpy.data.materials:
        if not m.name.startswith(name + '_'):
            m.name = name + '_' + m.name


def pot(kind, r, h, at_z=0.0):
    """Planter with soil and a top-dressing, using the engine's shared materials."""
    P.materials()  # the scene was reset: rebuild the shared material slots
    M = P.M
    shell = M['planter'] if kind == 'planter' else M['ceramic']
    parts = []
    body = P.cyl('pot_body', r, h, (0, 0, h / 2), shell, verts=72)
    for v in body.data.vertices:
        if v.co.z < h / 2:  # gentle taper toward the foot
            v.co.x *= 0.86
            v.co.y *= 0.86
    parts.append(body)
    parts.append(P.cyl('pot_rim', r + 0.002, 0.018, (0, 0, h - 0.009), shell, verts=72, bevel=0.006, segs=4))
    parts.append(P.cyl('pot_inner', r - 0.012, 0.05, (0, 0, h - 0.025), shell, verts=72, cap=False))
    for p in parts:
        P.cyl_uv(p)
    planter = P.join('pot', parts)
    soil_z = h - 0.03
    soil = P.cyl('soil', r - 0.013, 0.008, (0, 0, soil_z), M['soil'], verts=64)
    P.cyl_uv(soil)
    return [planter, soil], soil_z + 0.004


def decimate(objs, ratio):
    for o in objs:
        mod = o.modifiers.new('dec', 'DECIMATE')
        mod.ratio = ratio
        mod.use_collapse_triangulate = True
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.modifier_apply(modifier=mod.name)


def export(name, objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    path = os.path.join(OUT, 'decor_' + name + '.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=True,
                              export_yup=True, export_texcoords=True, export_normals=True,
                              export_materials='EXPORT', export_image_format='WEBP', export_image_quality=92,
                              export_cameras=False, export_lights=False)
    tris = sum(len(p.vertices) - 2 for o in objs for p in o.data.polygons)
    print('exported', name, os.path.getsize(path) // 1024, 'KB', tris, 'tris')


def build(name):
    spec = SPEC[name]
    objs = load(spec['src'])
    if 'variant' in spec:
        keep = [o for o in objs if o.name.endswith(spec['variant'])]
        for o in objs:
            if o not in keep:
                bpy.data.objects.remove(o, do_unlink=True)
        objs = keep
    apply_transforms(objs)
    if spec.get('decimate'):
        decimate(objs, spec['decimate'])
    shrink_images(spec['tex'])
    prefix_materials(name)
    if 'pot' in spec:
        pot_objs, soil = pot(**spec['pot'])
        # Root crown sits a little into the soil.
        ground(objs, soil - 0.015)
        lo, hi = bounds(objs)
        objs += pot_objs
    else:
        ground(objs)
    export(name, objs)


# ------------------------------------------------------------------- books
def build_books():
    """Bake the chosen scanned books (layered cover + wear shader) into one atlas."""
    P.reset()
    blend = glob.glob(os.path.join(SRC, 'decorative_book_set_01', '*.blend'))[0]
    bpy.ops.wm.open_mainfile(filepath=blend)
    want = {}
    for o in meshes():
        m = re.search(r'(hard|soft)cover_01_cover(\d+)$', o.name)
        if m and (m.group(2) + m.group(1)[0]) in BOOKS:
            want[m.group(2) + m.group(1)[0]] = o
    for o in meshes():
        if o not in want.values():
            bpy.data.objects.remove(o, do_unlink=True)
    books = [want[k] for k in BOOKS if k in want]
    print('books', len(books))
    for k in BOOKS:
        if k in want:
            want[k].name = 'book_' + k

    # One packed atlas UV per book.
    for o in books:
        o.data.uv_layers.new(name='atlas')
        o.data.uv_layers.active = o.data.uv_layers['atlas']
    bpy.ops.object.select_all(action='DESELECT')
    for o in books:
        o.select_set(True)
    bpy.context.view_layer.objects.active = books[0]
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.002, scale_to_bounds=False)
    bpy.ops.uv.pack_islands(margin=0.003, rotate=True)
    bpy.ops.object.mode_set(mode='OBJECT')

    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 8
    sc.render.bake.margin = 8
    sc.render.bake.use_clear = True
    # Colour at 2048 x 4096: power-of-two at every mip (block-compressed formats need
    # that) and under the Basis encoder's ~12 Mpix slice cap.
    size = {'color': (2048, 4096), 'rough': (2048, 2048), 'normal': (2048, 2048)}
    imgs = {k: bpy.data.images.new('books_' + k, w, h, alpha=False, float_buffer=(k == 'normal'))
            for k, (w, h) in size.items()}
    for k in ('rough', 'normal'):
        imgs[k].colorspace_settings.name = 'Non-Color'

    def target(img):
        for o in books:
            for m in o.data.materials:
                nt = m.node_tree
                n = nt.nodes.get('bake_target') or nt.nodes.new('ShaderNodeTexImage')
                n.name = 'bake_target'
                n.image = img
                nt.nodes.active = n

    target(imgs['color'])
    sc.render.bake.use_pass_direct = False
    sc.render.bake.use_pass_indirect = False
    sc.render.bake.use_pass_color = True
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'COLOR'})
    target(imgs['rough'])
    bpy.ops.object.bake(type='ROUGHNESS')
    target(imgs['normal'])
    sc.render.bake.normal_space = 'TANGENT'
    bpy.ops.object.bake(type='NORMAL')

    # Replace the per-book shaders with one atlas material.
    mat = bpy.data.materials.new('books')
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes['Principled BSDF']
    uv = nt.nodes.new('ShaderNodeUVMap')
    uv.uv_map = 'atlas'
    tc = nt.nodes.new('ShaderNodeTexImage'); tc.image = imgs['color']
    tr = nt.nodes.new('ShaderNodeTexImage'); tr.image = imgs['rough']
    tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = imgs['normal']
    nm = nt.nodes.new('ShaderNodeNormalMap'); nm.uv_map = 'atlas'
    for t in (tc, tr, tn):
        nt.links.new(uv.outputs['UV'], t.inputs['Vector'])
    nt.links.new(tc.outputs['Color'], bsdf.inputs['Base Color'])
    nt.links.new(tr.outputs['Color'], bsdf.inputs['Roughness'])
    nt.links.new(tn.outputs['Color'], nm.inputs['Color'])
    nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    bsdf.inputs['Metallic'].default_value = 0.0
    apply_transforms(books)
    from mathutils import Matrix
    for o in books:
        o.data.materials.clear()
        o.data.materials.append(mat)
        for layer in [l for l in o.data.uv_layers if l.name != 'atlas']:
            o.data.uv_layers.remove(layer)
        # Each book stands on its own origin: footprint centre, base at z = 0.
        lo, hi = bounds([o])
        o.data.transform(Matrix.Translation(-Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z))))
    for img in imgs.values():
        img.pack()
    export('books', books)


if __name__ == '__main__':
    which = sys.argv[1:] or list(SPEC) + ['books']
    for n in which:
        if n == 'books':
            build_books()
        else:
            build(n)
