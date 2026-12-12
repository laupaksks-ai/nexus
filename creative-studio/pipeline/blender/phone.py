"""Procedural smartphone for Creative Studio (Blender 4.x, run headless).

    blender -b --factory-startup -P pipeline/blender/phone.py -- \
        --glb public/models/phone.glb \
        [--render out.png --width 1080 --height 1920 --samples 256 --device auto]
        [--accent "#ff1a2d"]

Builds the phone from code (no third-party model), exports it as glTF binary
for Remotion/Three.js and can render a photoreal "Realistic 3D" hero still
with Cycles. On an NVIDIA GTX 1660 Ti use --device cuda (OptiX also works on
Turing with recent drivers).

Units: 1 unit = 10 cm. Phone is 0.78 x 1.62 x 0.085 (78 x 162 x 8.5 mm).
"""
import argparse
import math
import sys

import bmesh
import bpy
from mathutils import Vector

W, H, D = 0.78, 1.62, 0.085
CORNER = 0.115
EDGE_BEVEL = 0.022


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--glb", default=None)
    ap.add_argument("--render", default=None)
    ap.add_argument("--width", type=int, default=1080)
    ap.add_argument("--height", type=int, default=1920)
    ap.add_argument("--samples", type=int, default=256)
    ap.add_argument("--device", default="auto", choices=["auto", "cpu", "cuda", "optix"])
    ap.add_argument("--accent", default="#ff1a2d")
    return ap.parse_args(argv)


def hex_rgb(h):
    h = h.lstrip("#")
    srgb = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb)


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def material(name, color, metallic=0.0, roughness=0.5, coat=0.0, emission=None, strength=0.0,
             transmission=0.0, ior=1.45):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = (*color, 1)
    p.inputs["Metallic"].default_value = metallic
    p.inputs["Roughness"].default_value = roughness
    p.inputs["IOR"].default_value = ior
    if "Coat Weight" in p.inputs:
        p.inputs["Coat Weight"].default_value = coat
        p.inputs["Coat Roughness"].default_value = 0.03
    if "Transmission Weight" in p.inputs:
        p.inputs["Transmission Weight"].default_value = transmission
    if emission is not None:
        p.inputs["Emission Color"].default_value = (*emission, 1)
        p.inputs["Emission Strength"].default_value = strength
    return m


def rounded_rect(w, h, r, seg=14):
    pts = []
    corners = [(w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90),
               (-w / 2 + r, -h / 2 + r, 180), (w / 2 - r, -h / 2 + r, 270)]
    for cx, cy, start in corners:
        for i in range(seg + 1):
            a = math.radians(start + 90 * i / seg)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def slab(name, w, h, r, depth, z0, bevel, seg=14, bevel_seg=6):
    """Rounded-rectangle slab from z0 to z0+depth with softened edges."""
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    verts = [bm.verts.new((x, y, z0)) for x, y in rounded_rect(w, h, r, seg)]
    face = bm.faces.new(verts)
    ext = bmesh.ops.extrude_face_region(bm, geom=[face])
    top = [v for v in ext["geom"] if isinstance(v, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, vec=Vector((0, 0, depth)), verts=top)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel > 0:
        edges = [e for e in bm.edges if all(abs(v.co.z - z0) < 1e-6 for v in e.verts)
                 or all(abs(v.co.z - (z0 + depth)) < 1e-6 for v in e.verts)]
        bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=bevel_seg, profile=0.5,
                        affect="EDGES", clamp_overlap=True)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    for p in me.polygons:
        p.use_smooth = True
    return ob


def assign_by_normal(ob, front, back, side):
    me = ob.data
    for m in (front, back, side):
        me.materials.append(m)
    for p in me.polygons:
        nz = p.normal.z
        p.material_index = 0 if nz > 0.95 else (1 if nz < -0.95 else 2)


def cylinder(name, radius, depth, loc, mat, verts=64):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc)
    ob = bpy.context.object
    ob.name = name
    ob.data.materials.append(mat)
    bpy.ops.object.shade_smooth()
    return ob


def build_phone(accent):
    acc = hex_rgb(accent)
    frame = material("Frame_Metal", (0.32, 0.32, 0.34), metallic=1.0, roughness=0.22)
    back = material("Back_Glass", (0.006, 0.006, 0.007), roughness=0.08, coat=1.0)
    bezel = material("Front_Glass", (0.0, 0.0, 0.0), roughness=0.05, coat=1.0)
    screen = material("Screen", (0.0, 0.0, 0.0), roughness=0.08, emission=(0.02, 0.02, 0.025), strength=1.0)
    island = material("Camera_Island", (0.02, 0.02, 0.022), roughness=0.12, coat=1.0)
    ring = material("Lens_Ring", (0.55, 0.55, 0.58), metallic=1.0, roughness=0.15)
    lens = material("Lens_Glass", (0.0, 0.0, 0.004), roughness=0.02, coat=1.0, ior=1.8)
    accent_m = material("Accent", acc, metallic=0.6, roughness=0.25, emission=acc, strength=2.0)
    flash = material("Flash", (0.9, 0.85, 0.7), roughness=0.3, emission=(1.0, 0.9, 0.75), strength=0.3)

    body = slab("Body", W, H, CORNER, D, -D / 2, EDGE_BEVEL)
    assign_by_normal(body, bezel, back, frame)

    bez = 0.022
    scr = slab("Screen", W - 2 * bez, H - 2 * bez, CORNER - bez, 0.0015, D / 2 - 0.0004, 0.0)
    scr.data.materials.append(screen)
    # UVs 0..1 across the screen so a texture maps 1:1 (planar projection).
    uv = scr.data.uv_layers.new(name="UVMap")
    sw, sh = W - 2 * bez, H - 2 * bez
    for loop in scr.data.loops:
        co = scr.data.vertices[loop.vertex_index].co
        uv.data[loop.index].uv = ((co.x + sw / 2) / sw, (co.y + sh / 2) / sh)

    # Camera island on the back (-Z), upper left when seen from the back.
    iw, ih = 0.34, 0.34
    ix, iy = W / 2 - 0.05 - iw / 2, H / 2 - 0.05 - ih / 2
    isl = slab("CameraIsland", iw, ih, 0.08, 0.028, -D / 2 - 0.026, 0.008)
    isl.location = (ix, iy, 0)
    isl.data.materials.append(island)
    lenses = [(-0.075, 0.075), (-0.075, -0.075), (0.075, 0.075)]
    for i, (dx, dy) in enumerate(lenses):
        z = -D / 2 - 0.03
        r = cylinder(f"LensRing{i}", 0.062, 0.022, (ix + dx, iy + dy, z), ring)
        g = cylinder(f"Lens{i}", 0.048, 0.024, (ix + dx, iy + dy, z - 0.002), lens)
        a = cylinder(f"LensAccent{i}", 0.05, 0.023, (ix + dx, iy + dy, z - 0.001), accent_m)
        a.scale = (1, 1, 1)
        bpy.ops.object.select_all(action="DESELECT")
        # thin accent ring: scale inward so it peeks around the glass
        a.scale = (1.0, 1.0, 0.98)
        del r, g
    cylinder("Flash", 0.022, 0.02, (ix + 0.075, iy - 0.075, -D / 2 - 0.028), flash)

    # Side buttons (+X side): power with accent, volume.
    for name, y, h, mat in [("Power", 0.28, 0.16, accent_m), ("VolUp", 0.02, 0.12, frame),
                            ("VolDown", -0.14, 0.12, frame)]:
        b = slab(name, 0.014, h, 0.006, 0.03, -0.015, 0.003, seg=4, bevel_seg=2)
        b.rotation_euler = (0, math.radians(90), 0)
        b.location = (W / 2 + 0.002, y, 0)
        b.data.materials.append(mat)

    root = bpy.data.objects.new("Phone", None)
    bpy.context.collection.objects.link(root)
    for ob in list(bpy.context.collection.objects):
        if ob is not root and ob.parent is None:
            ob.parent = root
    return root


def export_glb(path):
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", export_apply=True,
                              export_yup=True, use_selection=False)
    print("GLB_OK", path)


def area_light(name, loc, rot, size, color, energy, shape="RECTANGLE", size_y=None):
    bpy.ops.object.light_add(type="AREA", location=loc, rotation=rot)
    li = bpy.context.object
    li.name = name
    li.data.shape = shape
    li.data.size = size
    li.data.size_y = size_y or size
    li.data.color = color
    li.data.energy = energy
    return li


def setup_render(args, root):
    sc = bpy.context.scene
    acc = hex_rgb(args.accent)
    world = bpy.data.worlds.new("World")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0, 0, 0, 1)
    sc.world = world

    root.rotation_euler = (math.radians(-8), math.radians(212), math.radians(-10))
    root.location = (0, 0.32, 0)

    # Red key from the left, white strip from the right, red rim from behind.
    area_light("Key_Red", (-2.4, 0.8, 1.2), (math.radians(65), 0, math.radians(-60)), 2.2, acc, 650)
    area_light("Strip_White", (1.9, 0.2, 1.6), (math.radians(50), 0, math.radians(50)), 0.18,
               (1, 1, 1), 260, size_y=2.4)
    area_light("Rim_Red", (0.4, 1.8, -1.8), (math.radians(-130), 0, 0), 2.0, acc, 520)
    area_light("Top_White", (0, 2.2, 0.8), (math.radians(-70), 0, 0), 0.6, (1, 1, 1), 14)

    bpy.ops.object.camera_add(location=(0, 0, 4.1), rotation=(0, 0, 0))
    cam = bpy.context.object
    cam.data.lens = 52
    cam.data.dof.use_dof = True
    cam.data.dof.focus_distance = 4.1
    cam.data.dof.aperture_fstop = 4.0
    sc.camera = cam

    sc.render.engine = "CYCLES"
    sc.render.resolution_x, sc.render.resolution_y = args.width, args.height
    sc.render.film_transparent = False
    sc.cycles.samples = args.samples
    sc.cycles.use_adaptive_sampling = True
    sc.cycles.max_bounces = 8
    sc.view_settings.view_transform = "AgX" if "AgX" in [i.name for i in bpy.types.ColorManagedViewSettings.bl_rna.properties["view_transform"].enum_items] else "Filmic"
    sc.view_settings.look = "None"

    # Denoise only when this Blender build ships OpenImageDenoise (official builds do).
    try:
        sc.cycles.use_denoising = bpy.app.build_options.openimagedenoise
    except AttributeError:
        sc.cycles.use_denoising = False

    device = args.device
    prefs = bpy.context.preferences.addons["cycles"].preferences
    chosen = "CPU"
    for kind in (["OPTIX", "CUDA"] if device == "auto" else [device.upper()] if device != "cpu" else []):
        try:
            prefs.compute_device_type = kind
            prefs.get_devices()
            gpus = [d for d in prefs.devices if d.type == kind]
            if gpus:
                for d in prefs.devices:
                    d.use = d.type == kind
                chosen = kind
                break
        except TypeError:
            continue
    sc.cycles.device = "GPU" if chosen != "CPU" else "CPU"
    print("CYCLES_DEVICE", chosen, "denoise", sc.cycles.use_denoising)


def main():
    args = parse_args()
    reset_scene()
    root = build_phone(args.accent)
    if args.glb:
        export_glb(args.glb)
    if args.render:
        setup_render(args, root)
        bpy.context.scene.render.filepath = args.render
        bpy.ops.render.render(write_still=True)
        print("RENDER_OK", args.render)


main()
