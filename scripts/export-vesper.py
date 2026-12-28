"""Run with blender --background --factory-startup --python-exit-code 1 --python scripts/export-vesper.py."""

import struct
import sys
from pathlib import Path

import bpy
from mathutils import Matrix
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parents[1]
sys.dont_write_bytecode = True
sys.path.insert(0, str(ROOT / "scripts"))
import weapon_surfaces

bpy.ops.wm.open_mainfile(filepath=str(ROOT / "art/vesper-32/Vesper-K32.blend"))
scene = bpy.context.scene
asset = bpy.data.collections["Vesper   /   K32"]
study = bpy.data.collections["Fit study   /   32 game round envelopes"]
pieces = [obj for obj in asset.all_objects if obj.type == "MESH"]


def check_purposes():
    """Include Blender-only details such as lettering in the art review."""
    missing = [
        obj.name for obj in asset.all_objects
        if obj.type in {"MESH", "FONT", "CURVE"} and not obj.get("purpose", "").strip()
    ]
    if missing:
        raise ValueError("Missing Blender purpose notes for " + ", ".join(missing))


def check_reload():
    """Check evaluated, world-space surfaces, including live well cutouts."""
    study.hide_viewport = False
    scene.frame_set(1)
    deps = bpy.context.evaluated_depsgraph_get()

    def tree(obj):
        evaluated = obj.evaluated_get(deps)
        mesh = evaluated.data
        return BVHTree.FromPolygons(
            [evaluated.matrix_world @ v.co for v in mesh.vertices],
            [p.vertices[:] for p in mesh.polygons],
        )

    fixed = [(o.name, tree(o)) for o in pieces if o["part"] != "magazine"]
    moving = [o for o in pieces if o["part"] == "magazine"]
    guides = [(o.name, tree(o)) for o in study.objects]
    assert len(guides) == 32
    seated = fixed + [(o.name, tree(o)) for o in moving]
    # Check containment too. A displaced guide could miss every surface.
    cavity = bpy.data.objects["Cassette   /   interior"]
    interior = tree(cavity)
    for guide in study.objects:
        pos = guide.matrix_world.translation
        hit, normal, _, _ = interior.find_nearest(pos)
        assert (pos - hit).dot(normal) < 0, guide.name
    for i, (name, volume) in enumerate(guides):
        for other, surface in seated + guides[:i]:
            assert not volume.overlap(surface), (name, other)
    for frame in range(52, 88):
        scene.frame_set(frame)
        for o in moving:
            part = tree(o)
            for name, surface in fixed:
                assert not part.overlap(surface), (frame, o.name, name)
    print("32 guides clear. Magazine clears the grip on all 36 withdrawal frames.")
    study.hide_viewport = True
    scene.frame_set(1)


def game_axes(vector):
    # Authoring profile is +X toward the butt, Z up. Three looks down -Z.
    return vector[1], vector[2], vector[0]


def batch(name, distant=False):
    vertices = {}
    indices = []
    graph = bpy.context.evaluated_depsgraph_get()
    for obj in pieces:
        # Detail levels are editable object properties in the source file.
        if obj["lod"] < (2 if distant else 1):
            continue
        if not distant and obj["part"] != name:
            continue
        mesh = weapon_surfaces.evaluated_mesh(obj, graph)
        weapon_surfaces.transfer(obj, mesh, Matrix.Identity(4))
        mesh.transform(obj.evaluated_get(graph).matrix_world)
        normals = weapon_surfaces.solve(mesh)
        for i, tri in enumerate(mesh.loop_triangles):
            corners = []
            for j, idx in enumerate(tri.vertices):
                pos = game_axes(mesh.vertices[idx].co)
                n = game_axes(normals[3*i+j].tolist())
                corners.append((
                    *(round(x * 100000) for x in pos),
                    *(round(x * 127) for x in n),
                    palette.index(mesh.materials[tri.material_index].original),
                ))
            if len({c[:3] for c in corners}) == 3:
                indices.extend(vertices.setdefault(c, len(vertices)) for c in corners)
        bpy.data.meshes.remove(mesh)
    print(name, len(vertices), "vertices,", len(indices) // 3, "triangles")
    # Indexed triangles, 10 bytes per vertex. One palette index supplies
    # linear colour, metalness and roughness without splitting the batch.
    result = bytearray(struct.pack("<II", len(vertices), len(indices)))
    for vertex in vertices:
        result.extend(struct.pack("<3h3bB", *vertex))
    result.extend(struct.pack(f"<{len(indices)}H", *indices))
    return result


path = ROOT / "art/vesper-32/Vesper-K32.blend" if "--surfaces" in sys.argv else None
weapon_surfaces.review(pieces, path)
check_purposes()
check_reload()
palette = sorted({m for o in pieces for m in o.data.materials}, key=lambda m: m.name)
data = bytearray(struct.pack("<I", len(palette)))
for material in palette:
    shader = material.node_tree.nodes["Principled BSDF"].inputs
    data.extend(struct.pack(
        "<3fBB", *shader["Base Color"].default_value[:3],
        round(shader["Roughness"].default_value * 255),
        round(shader["Metallic"].default_value * 255),
    ))

# Only change the in-memory export copy. Preserve the full bevels in the .blend.
for obj in pieces:
    for mod in obj.modifiers:
        if mod.type == "BEVEL":
            mod.segments = 1
for part in ("body", "magazine", "bolt", "trigger"):
    data.extend(batch(part))
for obj in pieces:
    for mod in obj.modifiers:
        if mod.type in ("BEVEL", "WEIGHTED_NORMAL"):
            mod.show_viewport = False
data.extend(batch("distant", distant=True))
(ROOT / "src/assets/models/weapons/vesper.bin").write_bytes(data)
