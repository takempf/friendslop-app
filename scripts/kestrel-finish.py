"""Re-finish the packed master charts. Run under Blender, see hadley-kestrel.md."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
PALETTE = ROOT / "src/assets/models/weapons/metals.ts"
MAPS = ["Kestrel-" + name + ".webp" for name in ("color", "orm", "normal")]


def bake(master, dest, finish):
    import numpy as np
    from PIL import Image

    params = json.loads(subprocess.check_output([
        "node", "--input-type=module", "-e",
        f'import * as p from "{PALETTE.as_uri()}"; console.log(JSON.stringify(p))'
    ]))
    f0, settings = params["metalF0"], params["kestrelSurfaces"]
    style = settings[finish]
    steel, film = (np.array(f0[style[k]]) for k in ("substrate", "film"))
    frame = steel + (film - steel) * style["coverage"]
    polish = settings["edgePolish"]

    # The original chart stores contact gradients, stamps, recesses and
    # rubber masks. Never feed a finished atlas back through the conversion.
    c, orm, normal = (np.array(Image.open(master / name)) for name in MAPS)
    y, x = np.indices(orm.shape[:2])
    metal = orm[:, :, 2] > 110
    old = c[:, :, 0].astype(float)
    r = orm[:, :, 1].astype(float) / 255
    ao = orm[:, :, 0]
    orm[:, :, 2] = metal * 255

    def surface(mask, reflectance, roughness):
        encoded = np.clip(1.055 * np.maximum(reflectance, 0)**(1/2.4) - .055, 0, 1)
        c[mask] = np.rint(255 * encoded)
        orm[:, :, 1][mask] = np.rint(255 * np.clip(roughness, .09, .95))

    # Convex edge wear and bare cuts. Retain coarse wear levels, discard
    # pigment grain. Put the original brushing in the roughness channel.
    wear = np.round(24 * np.clip((old[metal] - 62) / 68, 0, 1)) / 24
    gloss = style["roughness"]
    surface(metal, frame + (steel-frame) * (wear * polish)[:, None],
            np.maximum(.118, gloss + (r[metal] - .42) * .34 - wear * .048))
    # The relief below the hammer and the openings between parts retain AO.
    recessed = metal & (old < 49)
    ao[recessed] = np.minimum(ao[recessed], 35 + old[recessed]*4.4)
    # Satin stainless on the cylinder and extractor, preserving their
    # circumferential lathe marks. The flats have no albedo grain.
    grid = (y >= 880) & (x >= 512)
    cell = (x-512)//50 + 10*((y-880)//48)
    drum = ((x >= 512) & (y >= 352) & (y < 736) &
            ((x < 720) | (y < 535))) | (grid & (cell == 2))
    surface(drum, np.array(f0["stainless"]),
            settings["drum"]["roughness"] + .4*(r[drum] - .35))

    # The rear cylinder chart spans 4 pixels/mm. Keep the broad, turned
    # bands resolvable at a distance. Microscopic striations contribute
    # to the lobe width instead of breaking it into separate glints.
    face = (x >= 512) & (x < 720) & (y >= 535) & (y < 736)
    radius = np.hypot(x[face]+.5-616, y[face]+.5-632)
    finish_r = settings["drum"]["rearRoughness"] + .04*np.cos(radius*.16)
    patch = normal[1070:1472,1024:1440]
    # This broad lathe finish needs one slope per ORM texel. The finer
    # normal atlas still carries the engraving and edge work elsewhere.
    v,u = np.indices((201,208))
    radial = np.stack([u+.5-104, v+.5-97], axis=2)
    rr = np.linalg.norm(radial,axis=2)
    slope = .36 + .057*np.cos(rr*.16)
    n = np.ones((201,208,3))
    n[:,:,:2] = radial * (slope/np.maximum(rr,10))[:,:,None]
    encoded = np.rint(127.5 + 127.5*n/np.linalg.norm(n,axis=2)[:,:,None])
    patch[:] = encoded.repeat(2,0).repeat(2,1)

    # The inward-facing window and the sheltered side of the yoke share
    # the deep steel swatch. Broaden and attenuate reflected light here.
    inner = grid & (cell == 14)
    surface(inner, frame, .39)
    ao[inner] = 60
    # Narrow gaps in the primer pocket and star are sub-pixel in the
    # ready view. Give them a wider, softer penumbra on the adjacent flats.
    seam = grid & (cell == 1)
    surface(seam, frame*.63 + steel*.37, .42)
    ao[seam] = 156
    # Recesses around each of the six counterbores, on a 14.45 mm ring.
    dx, dy = x[face]+.5-616, y[face]+.5-632
    sector = (np.arctan2(dx,dy) + np.pi/6) % (np.pi/3) - np.pi/6
    bore = np.hypot(radius*np.sin(sector), radius*np.cos(sector)-14.45*4)
    contact = np.exp(-((bore-26)/4.6)**2)
    # Parting line follows the three segments on each half of a star arm.
    point = np.stack([radius*np.sin(abs(sector)), radius*np.cos(sector)],axis=1)
    path = 4*np.array([[0,6.81],[1.21,6.87],[2.65,7.29],[5.36,9.42]])
    distance = radius
    for a,b in zip(path,path[1:]):
        d = b-a
        t = np.clip((point-a)@d/(d@d),0,1)
        distance = np.minimum(distance,np.linalg.norm(point-a-t[:,None]*d,axis=1))
    line = np.exp(-(distance/2.15)**2)
    seat = np.exp(-((radius-5.82*4)/2.7)**2)
    # Broaden the direct panel reflection on the two recessed edges too.
    surface(face, np.array(f0["stainless"]), finish_r + .24*line + .15*seat)
    ao[face] = np.rint(ao[face]*(1-.33*contact)*(1-.82*line)*(1-.4*seat))
    # Narrow annular facets on the star and chamber mouths.
    surface(grid & (cell == 11), np.array(f0["iron"]), .37)
    # Shoulder serrations and thumb pad keep their baked groove normals.
    # Satin lockwork breaks up the mirror finish without painted highlights.
    spur = (x>=662) & (x<816) & (y>=736) & (y<880)
    pad = (x>=16) & (x<120) & (y>=83) & (y<200)
    lock = spur | pad | (grid & (cell==23))
    surface(lock, frame*.62 + steel*.38, .275 + .42*(r[lock]-.35))
    # Case alloy comes from the GLB colour ID, shared between fired and
    # unfired parts. Keep the actual die impressions in normals and AO.
    head = (x >= 894) & (x < 1014) & (y >= 535) & (y < 655)
    cup = head & (np.hypot(x+.5-954, y+.5-594) < 2.72*8.35)
    brass = grid & (cell == 3)
    white = np.ones(3)
    # The circumference wraps through just 14 swatch texels. Let the
    # radial mesh normals define this surface, without magnifying grain.
    surface(brass, white, settings["brass"]["roughness"])
    normal[1760:1856,1324:1424] = (128,128,255)
    # The die-burnished annulus gets a narrower lobe than the drawn walls.
    face_brass = head & ~cup
    surface(face_brass, white, settings["brass"]["headRoughness"] +
            .34*(r[face_brass]-.32))
    surface(cup | (grid & np.isin(cell, [12,13])), white, settings["nickel"]["roughness"])
    surface(grid & (cell == 7), white, settings["copper"]["roughness"])
    # The shared brass swatch has a separate run-out for the spent case.
    hot = brass & (y >= 917)
    heat = np.clip((y[hot] - 916) / 6, 0, 1)
    absorption = 1 - np.array(settings["brass"]["mouthTransmission"])
    surface(hot, white - absorption * heat[:, None],
            settings["brass"]["roughness"] + .24*heat)
    ao[hot] = np.rint(255 - 55*heat)
    # The spent primer pit also shares the dark pocket swatch on the body.
    surface(grid & (cell == 10), frame, .52)
    ao[grid & (cell == 10)] = 32
    # Very shallow rolled edges at the head and primer seat, tangent slopes
    # only. Preserve the stamped impressions.
    patch = normal[1070:1310,1788:2028]
    v,u = np.indices(patch.shape[:2])
    dx,dy = (u+.5-120)/16.7,(v+.5-120)/16.7
    radius = np.hypot(dx,dy)
    slope = np.interp(radius,[0,2,2.48,2.7,2.94,3.49,5.29,5.85,6.17,6.38],
                     [0,.06,.13,0,-.13,-.104,.096,.137,.19,.19])
    # Keep the narrow cup edge from switching between black and a hot
    # reflection as it moves across a pixel.
    mm = np.hypot(x[head]+.5-954, y[head]+.5-594)/8.35
    seam = .24*np.exp(-((mm-2.76)/.39)**2) + .17*np.exp(-((mm-6.21)/.42)**2)
    ao[head] = np.rint(ao[head]*(1-seam))
    n = patch.astype(float) - 127.5
    n[:,:,:2] += np.stack([dx,dy],axis=2) * (127*slope/radius)[:,:,None]
    patch[:] = np.rint(127.5 + 127.5*n/np.linalg.norm(n,axis=2)[:,:,None])

    # Bound unresolved specular energy before hardware mip generation.
    # Mean length of each 4x4 footprint in the 2x normal map gives a
    # slope variance term. Leave smooth steel and the rubber untouched.
    def down(a):
        return (a[::2,::2]+a[1::2,::2]+a[::2,1::2]+a[1::2,1::2])*.25

    unit = (normal.astype(np.float32)-127.5)/127.5
    unit /= np.linalg.norm(unit, axis=2)[:,:,None]
    mean = down(down(unit))
    variance = np.maximum(0, 1 - (mean*mean).sum(axis=2))
    variance = variance.repeat(2,0).repeat(2,1)
    textured = metal & (variance > .0005)
    gloss = orm[:,:,1][textured]/255
    orm[:,:,1][textured] = np.rint(255*np.minimum(.95,
        (gloss**4 + np.minimum(.02, .32*variance[textured]))**.25))

    # Extend the outermost valid samples into the case-head gutter.
    # Keep the rolled edge inside the padded chart through mip 3.
    for image, scale in ((c,1), (orm,1), (normal,2)):
        tile = image[535*scale:655*scale,894*scale:1014*scale]
        border = 7*scale
        tile[:] = np.pad(tile[border:-border,border:-border],
                         ((border,border),(border,border),(0,0)), mode="edge")

    dest.mkdir(exist_ok=True, parents=True)
    for pixels, name in zip((c, orm, normal), MAPS):
        Image.fromarray(pixels).save(dest/name, lossless=True, quality=100, method=6)
        print(name, (dest/name).stat().st_size)


def repack(finish):
    import bpy

    path = ROOT / "art/weapons/Kestrel.blend"
    bpy.ops.wm.open_mainfile(filepath=str(path))
    with tempfile.TemporaryDirectory() as tmp:
        src = Path(tmp)
        for name in MAPS:
            master = bpy.data.images["Master-" + name]
            master.filepath = "//" + master.name
            (src/name).write_bytes(master.packed_file.data)
        subprocess.run([os.getenv("PYTHON", "python3"), __file__, tmp, str(src/"out"), finish],
                       check=True)
        for name in MAPS:
            image = bpy.data.images[name]
            space = image.colorspace_settings.name
            image.unpack(method="REMOVE")
            image.filepath = str(src/"out"/name)
            image.reload()
            image.colorspace_settings.name = space
            image.pack()
            image.filepath = "//" + name
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(path), compress=True)


if __name__ == "__main__":
    if "--" in sys.argv:
        repack(sys.argv[sys.argv.index("--")+1])
    else:
        bake(Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3])
