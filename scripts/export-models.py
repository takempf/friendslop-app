"""Export the rigid assemblies from the editable Blender files. See art/README.md."""

import json
from pathlib import Path
import struct
import subprocess
import sys
from tempfile import TemporaryDirectory

import bpy
import numpy as np
from mathutils import Matrix


ROOT = Path(__file__).resolve().parents[1]
sys.dont_write_bytecode = True
sys.path.insert(0, str(ROOT / "scripts"))
import weapon_surfaces

MODELS = {
    "fixtures/ScreenMount": ("Ring", "Fork", "Shaft", "Swivel", "RingProxy"),
    "weapons/Kestrel": ("Body", "Hammer", "Trigger", "Crane", "Cylinder", "Extractor", "Round", "Case", "Loader", "Distant"),
    "weapons/Raven": ("Body", "Slide", "Hammer", "Distant"),
    "weapons/Drahov": ("Body", "Bolt", "Trigger", "Clip", "Round", "Distant"),
    "weapons/Dragon": ("Body", "Magazine", "Bolt", "Trigger", "Distant"),
    "characters/Courier": ("Shell", "Hardware"),
    "characters/Dummy": ("Head", "Torso", "Hip", "Arm", "Forearm", "Leg", "Shin"),
}


def solve_glb(obj):
    """Freeze Blender's exact loop triangulation on a disposable export copy."""
    mesh = obj.data
    normals = weapon_surfaces.solve(mesh)
    loops = np.array([t.loops[:] for t in mesh.loop_triangles]).ravel()
    result = bpy.data.meshes.new("Solved")
    result.from_pydata([v.co[:] for v in mesh.vertices], [], [t.vertices[:] for t in mesh.loop_triangles])
    result.polygons.foreach_set("use_smooth", np.ones(len(loops)//3, dtype=bool))
    uv = mesh.uv_layers.active
    coords = np.array([v.uv[:] for v in uv.data], "f")
    result.uv_layers.new(name=uv.name).data.foreach_set("uv", coords[loops].ravel())
    col = mesh.color_attributes.active_color
    colors = np.array([v.color[:] for v in col.data], "f")
    if col.domain == "CORNER":
        colors = colors[loops]
    result.color_attributes.new(name=col.name, type=col.data_type, domain=col.domain).data.foreach_set("color", colors.ravel())
    attr = result.attributes.new("custom_normal", "FLOAT_VECTOR", "CORNER")
    attr.data.foreach_set("vector", normals.ravel())
    result.update()
    obj.data = result
    if not mesh.users:
        bpy.data.meshes.remove(mesh)
    result.name = obj.name


def bake(objects, name, origin, *, weapon, distant=False):
    """Merge evaluated surfaces in pivot space without touching the saved file."""
    pieces = []
    for source in objects:
        # A nested hinge owns its own mesh and pivot space.
        if source.type == "EMPTY":
            continue
        if not source.get("purpose"):
            raise ValueError(f"Missing purpose on {source.name}")
        if distant:
            if not source.get("distant"):
                continue
            reduction = source.modifiers.new("Distance", "DECIMATE")
            reduction.ratio = source["distant"]
        graph = bpy.context.evaluated_depsgraph_get()
        mesh = (weapon_surfaces.evaluated_mesh(source, graph) if weapon else
                bpy.data.meshes.new_from_object(source.evaluated_get(graph)))
        if not mesh.color_attributes or not mesh.uv_layers:
            raise ValueError(f"Missing colour or UV on {source.name}")
        if weapon and not distant:
            weapon_surfaces.transfer(source, mesh, origin)
        mesh.transform(origin.inverted() @ source.matrix_world)
        piece = bpy.data.objects.new("Surface", mesh)
        bpy.context.collection.objects.link(piece)
        pieces.append(piece)
    if not pieces:
        raise ValueError(f"No geometry for {name}")
    bpy.ops.object.select_all(action="DESELECT")
    for piece in pieces:
        piece.select_set(True)
    result = pieces[0]
    bpy.context.view_layer.objects.active = result
    if len(pieces) > 1:
        bpy.ops.object.join()
    result.name = result.data.name = name
    result.data.calc_loop_triangles()
    print(f"{name}: {len(result.data.loop_triangles)} triangles")
    if weapon:
        solve_glb(result)
    return result


def pack_normals(raw):
    """Keep float attributes but discard noisy low bits before meshopt delta coding."""
    data = bytearray(raw.read_bytes())
    # Blender writes a 12-byte GLB header and two chunks (JSON, then BIN).
    # Each chunk has an 8-byte header and the length includes its padding.
    size = struct.unpack_from("<I", data, 12)[0]
    doc = json.loads(data[20:20 + size])
    binary = 20 + size + 8
    for mesh in doc["meshes"]:
        for primitive in mesh["primitives"]:
            attr = doc["accessors"][primitive["attributes"]["NORMAL"]]
            view = doc["bufferViews"][attr["bufferView"]]
            assert attr["componentType"] == 5126 and attr["type"] == "VEC3"
            start = binary + view.get("byteOffset", 0) + attr.get("byteOffset", 0)
            normals = np.ndarray((attr["count"], 3), "<f4", data, start,
                                 strides=(view.get("byteStride", 12), 4))
            normals[:] = np.rint(normals * 32768) / 32768
    raw.write_bytes(data)


def export(model, names):
    bpy.ops.wm.open_mainfile(filepath=str(ROOT / "art" / (model + ".blend")))
    pivots = {obj["part"]: obj for obj in bpy.context.scene.objects if obj.get("part")}
    if set(pivots) != set(names):
        raise ValueError(f"Expected {names} in {model}, got {list(pivots)}")
    weapon = model.startswith("weapons/")
    if weapon:
        path = ROOT / "art" / (model + ".blend") if "--surfaces" in sys.argv else None
        weapon_surfaces.review((o for pivot in pivots.values() for o in pivot.children), path)
    parts = [bake(pivots[n].children, n, pivots[n].matrix_world, weapon=weapon) for n in names]
    if weapon and "Distant" not in names:
        # The distant prop is shown at rest, including the hammer offset.
        surfaces = [obj for n in names for obj in pivots[n].children]
        parts.append(bake(surfaces, "Distant", Matrix.Identity(4), weapon=True, distant=True))

    bpy.ops.object.select_all(action="DESELECT")
    # Named sockets retain the authored orientation in the rigid root space.
    sockets = [obj for obj in bpy.context.scene.objects if obj.get("socket")]
    for obj in parts + sockets:
        obj.select_set(True)
    path = ROOT / "src/assets/models" / (model + ".glb")
    path.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory() as temp:
        raw = Path(temp) / path.name
        bpy.ops.export_scene.gltf(
            filepath=str(raw),
            use_selection=True,
            export_format="GLB",
            export_materials="NONE",
            export_vertex_color="ACTIVE",
            export_active_vertex_color_when_no_material=True,
            export_animations=False,
            export_yup=True,
        )
        if weapon:
            pack_normals(raw)
        # Retain the game UV atlas, rigid node names and exact pivot coordinates.
        subprocess.run(
            ["node", str(ROOT / "node_modules/gltfpack/cli.js"),
             "-i", str(raw), "-o", str(path), "-cc", "-kn", "-kv", "-noq"],
            check=True,
        )

    if model == "weapons/Kestrel":
        for channel in ("color", "normal", "orm"):
            name = f"Kestrel-{channel}.webp"
            path.with_name(name).write_bytes(bpy.data.images[name].packed_file.data)


selection = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
assets = [s for s in selection if s != "--surfaces"]
if not assets and "--surfaces" in selection:
    assets = [s for s in MODELS if s.startswith("weapons/")]
for asset in assets or MODELS:
    export(asset, MODELS[asset])
