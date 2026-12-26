"""Export the rigid assemblies from the editable Blender files. See art/README.md."""

from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

import bpy
from mathutils import Matrix


ROOT = Path(__file__).resolve().parents[1]
MODELS = {
    "fixtures/ScreenMount": ("Ring", "Fork", "Shaft", "Swivel", "RingProxy"),
    "weapons/Kestrel": ("Body", "Hammer", "Trigger", "Crane", "Cylinder", "Extractor", "Round", "Case", "Loader", "Distant"),
    "weapons/Raven": ("Body", "Slide", "Hammer", "Distant"),
    "weapons/Drahov": ("Body", "Bolt", "Trigger", "Clip", "Round", "Distant"),
    "weapons/Dragon": ("Body", "Magazine", "Bolt", "Trigger"),
    "characters/Courier": ("Shell", "Hardware"),
    "characters/Dummy": ("Head", "Torso", "Hip", "Arm", "Forearm", "Leg", "Shin"),
}


def bake(objects, name, origin, distant=False):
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
        mesh = bpy.data.meshes.new_from_object(source.evaluated_get(graph))
        if not mesh.color_attributes or not mesh.uv_layers:
            raise ValueError(f"Missing colour or UV on {source.name}")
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
    return result


def export(model, names):
    bpy.ops.wm.open_mainfile(filepath=str(ROOT / "art" / (model + ".blend")))
    pivots = {obj["part"]: obj for obj in bpy.context.scene.objects if obj.get("part")}
    if set(pivots) != set(names):
        raise ValueError(f"Expected {names} in {model}, got {list(pivots)}")
    parts = [bake(pivots[n].children, n, pivots[n].matrix_world) for n in names]
    if model.startswith("weapons/") and "Distant" not in names:
        # The distant prop is shown at rest, including the hammer offset.
        surfaces = [obj for n in names for obj in pivots[n].children]
        parts.append(bake(surfaces, "Distant", Matrix.Identity(4), distant=True))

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
for asset in selection or MODELS:
    export(asset, MODELS[asset])
