"""Propose construction surfaces in millimetres. Run on evaluated copies at export."""
from collections import Counter
from itertools import combinations

import numpy as np

AUTO, PLANE, CIRCLE, SWEEP, LOFT, TANGENT, TURNED = range(7)
NAMES = ("Auto", "Plane", "Cylinder", "Extrusion", "Loft / finish bevel", "Loft / flat tangent", "Revolution")


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-14)


def patches(p, normals, area, sides, opposite):
    """Compare all members to one seed to prevent drift around a crown."""
    labels = np.full(len(p), -1)
    for seed in np.argsort(-area):
        if labels[seed] >= 0:
            continue
        stack = [seed]
        labels[seed] = seed
        normal = normals[seed]
        faces, rim = [], []
        while stack:
            i = stack.pop()
            faces.append(i)
            for a, b in sides[i]:
                j = opposite.get((b, a), -3) // 3
                if j >= 0:
                    if (labels[j] < 0 and normal @ normals[j] > .9999998 and
                            np.max(abs((p[j] - p[seed, 0]) @ normal)) < .0006):
                        stack.append(j)
                        labels[j] = seed
                    if labels[j] == seed:
                        continue
                rim.append((a, b))
        yield faces, rim, normal, area[faces].sum()


def sections(points, panels):
    """Validate each straight sweep against both adjacent panels."""
    strips = {}
    for i, (_, rim, normal, _) in enumerate(panels):
        if not 4 <= len(rim) <= 10:
            continue
        for left, right in combinations(rim, 2):
            (a, b), (d, c) = left, right
            u, v = points[b] - points[a], points[d] - points[c]
            if u @ v <= 0 or min(u @ u, v @ v) < .04:
                continue
            axis, step = unit(u), points[c] - points[a]
            if np.linalg.norm(v - u) > .0005 or abs(step @ axis) > .0005:
                continue
            step -= (axis @ step) * axis
            length = np.linalg.norm(step)
            if length ** 2 >= .001:
                strips[a, b] = (c, d, i, step / length, length)
                strips[d, c] = (b, a, i, -step / length, length)

    result, ambiguous = {}, set()
    for (a, b), (c, d, i, direction, width) in strips.items():
        previous, following = strips.get((b, a)), strips.get((c, d))
        if not previous or not following:
            continue
        _, _, j, back, w0 = previous
        _, _, k, ahead, w2 = following
        axis = unit(points[b] - points[a])
        n = panels[i][2]
        bends = np.array([-back @ direction, ahead @ direction])
        if bends.min() < .49 or bends.max() > .9999999:
            continue
        circular = (abs(bends[0] - bends[1]) < .00025 and
                    max(abs(width - w0), abs(width - w2)) < .002 and
                    (back @ n) * (ahead @ n) > 0)
        if circular:
            # Perpendicular bisectors of two chords meet on the cylinder axis.
            radius = width * .5 * np.sqrt((1 + bends.mean()) / (1 - bends.mean()))
            sign = -np.sign(back @ n)
            origin = (points[a] + points[c]) * .5 - sign * radius * n
            for index in (j, i, k):
                other = result.get(index)
                if other and other[0] == CIRCLE and abs(axis @ other[1]) < .99999:
                    ambiguous.add(index)
                result[index] = (CIRCLE, axis, origin, sign)
        elif abs(width - w0) + abs(width - w2) > .002:
            result.setdefault(i, (SWEEP, axis, None, None))
    return result, ambiguous


def turned_bands(points, panels, cylinders):
    """Follow parallel chords on successive stations, including conical walls."""
    rails = {}
    for i, (_, rim, _, _) in enumerate(panels):
        if len(rim) != 4:
            continue
        step = dict(rim)
        for a, b in rim:
            d = step[b]
            c = step[d]
            u, v = points[c] - points[a], points[d] - points[b]
            if min(u @ u, v @ v) < .001 or u @ v <= 0:
                continue
            if unit(u) @ unit(v) > .99999995 and abs((points[d]+points[b]-points[c]-points[a]) @ unit(u)) < .0006:
                rails[a, b] = (c, d, i)

    result = {}
    for (a, b), (c, d, i) in rails.items():
        if (b, a) not in rails or (c, d) not in rails:
            continue
        f, e, j = rails[b, a]
        g, h, k = rails[c, d]
        u, v, w = np.diff(points[[e, a, c, g]], axis=0)
        other = np.diff(points[[f, b, d, h]], axis=0)
        if abs(np.linalg.norm(v) - np.linalg.norm(other[1])) < .0006:
            continue
        if max(np.ptp(np.linalg.norm(t, axis=1)) for t in ((u,v,w), other)) > .0006:
            continue
        u, v, w = unit(np.array([u, v, w]))
        turn = u @ v
        if not .55 < turn < .99999 or np.linalg.norm(2*turn*v-u-w) > .001:
            continue
        # Both sectors share one meridian. Its profile is independent
        # of the number of sectors used around the circumference.
        for x,y,t,neighbours in ((a,b,u+v,(i,j)),(c,d,v+w,(i,k))):
            n = unit(np.cross(points[y]-points[x], t))
            if n @ panels[i][2] < 0:
                n = -n
            for h in neighbours:
                result.setdefault(h, {}).update({x:n, y:n})
    # Average neighbouring profile slopes. Carry an adjoining cylinder's
    # tangent through the rail of a complete shoulder. A partial arc can
    # also belong to an extrusion or a swept corner.
    stations = {}
    for band in result.values():
        for v, n in band.items():
            stations.setdefault(v, []).append(n)
    radial = {}
    for i, (axis, centre, sign) in cylinders.items():
        for v, _ in panels[i][1]:
            if v in stations:
                r = points[v] - centre
                radial[v] = sign * unit(r - axis*(r @ axis))
                stations[v].append(radial[v])
    closed = set()
    seen = set()
    for start in rails:
        at = start
        loop = []
        while at in rails and at not in seen:
            seen.add(at)
            a,b,i = rails[at]
            at = (a,b)
            loop.append(i)
        if at == start and all(i in result and sum(v in radial for v in result[i]) == 2 for i in loop):
            closed.update(loop)
    for i, band in result.items():
        for v, n in band.items():
            if v in radial and radial[v] @ n > (.91 if i in closed else .94):
                band[v] = radial[v]
            else:
                band[v] = unit(np.sum([p for p in stations[v] if p @ n > .876], axis=0))
    return result


def attribute(mesh, name):
    return mesh.attributes.get(name) or mesh.attributes.new(name, "INT", "FACE")


def root(ids, i):
    while ids[i] != i:
        i = ids[i]
    return i


def patch_ids(mesh, kinds):
    """Selection aid on the cage. UV cuts do not interrupt a construction patch."""
    roots = list(range(len(kinds)))
    seen = {}
    for face in mesh.polygons:
        i = face.index
        for loop in face.loop_indices:
            edge = mesh.loops[loop].edge_index
            j = seen.setdefault(edge, i)
            if i == j or kinds[i] != kinds[j] or mesh.edges[edge].use_edge_sharp:
                continue
            threshold = .9999998 if kinds[i] == PLANE else .45
            if face.normal.dot(mesh.polygons[j].normal) > threshold:
                roots[root(roots, i)] = root(roots, j)
    return np.array([root(roots, i) + 1 for i in range(len(kinds))], dtype=np.int32)


def stations(points, panels, face, areas, opposite, soft):
    """Opposite rails of a curved run can enclose any number of triangles.
    Compare the depth of each neighbour across its rail to the station
    spacing. A thin edge break on a broad land is not another station.
    """
    rolling, links = set(), set()
    owner = np.empty(len(face), int)
    for i, (faces, *_) in enumerate(panels):
        owner[faces] = i
    for i, (faces, rim, normal, area) in enumerate(panels):
        if area < 19.999:
            continue
        moulded = soft[faces[0]]
        rails = []
        for a, b in rim:
            j = opposite.get((b, a), -3)//3
            if j < 0 or not (.82 if moulded else .938) < normal @ face[j] < .9999998:
                continue
            direction = points[b] - points[a]
            length = np.linalg.norm(direction)
            if length < .1:
                continue
            out = np.cross(direction/length, normal)
            rails.append(((a, b), out, face[j] @ out, 2*areas[j]/length, owner[j]))
        for (a, u, x, h, j), (b, v, y, d, k) in combinations(rails, 2):
            if u @ v >= -.81 or x*y <= 0:
                continue
            width = abs((points[a[0]] - points[b[0]]) @ u)
            # Allow narrower shoulder sections on a moulded roll. A
            # near-tangent join alone is insufficient evidence of a crown.
            ratio = .16 if moulded and min(abs(x), abs(y)) > .035 else .19
            if width <= 1.4 or min(h, d) < max(1.45, ratio*width):
                continue
            rolling.add(i)
            links.update((a, b, a[::-1], b[::-1]))
            # The smaller run-outs of a full station share its tangents.
            shoulders = moulded and abs(x-y) < .02 and abs(h-d) < .2
            if len(faces) >= 2 and width > 4 and (max(abs(x), abs(y)) < .348 or shoulders):
                rolling.update(t for t in (j, k) if panels[t][3] <= area)
    return rolling, links


def solve(mesh, *, record=False, scale=None):
    """Positive surface IDs are suggestions. Artist overrides are independent."""
    if not mesh.polygons:
        return
    mesh.calc_loop_triangles()
    points = np.array([v.co[:] for v in mesh.vertices]) * 1000
    if scale is not None:
        points = points @ scale.T
    triangles = np.array([t.vertices[:] for t in mesh.loop_triangles])
    owners = np.array([t.polygon_index for t in mesh.loop_triangles])
    q = points[triangles]
    cross = np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 1])
    areas = np.linalg.norm(cross, axis=1) * .5
    face = unit(cross)
    sides = [list(zip(t, t[1:] + t[:1])) for t in triangles.tolist()]
    opposite = {edge: 3*i + j for i, row in enumerate(sides) for j, edge in enumerate(row)}
    panels = list(patches(q, face, areas, sides, opposite))
    roll = mesh.attributes.get("surface_roll")
    soft = np.zeros(len(face), bool)
    if roll:
        soft = np.array([v.value >= 35 for v in roll.data])[owners]
    loft, links = stations(points, panels, face, areas, opposite, soft)
    profile, ambiguous = sections(points, panels)
    rings = turned_bands(points, panels, {i:row[1:] for i, row in profile.items() if row[0] == CIRCLE})
    lands = {}
    proposals = np.full(len(mesh.polygons), LOFT, dtype=np.int32)
    override = mesh.attributes.get("surface_override")
    forced = np.zeros(len(proposals), dtype=np.int32)
    if override:
        override.data.foreach_get("value", forced)
        if forced.min() < AUTO or forced.max() > LOFT:
            raise ValueError(f"{mesh.name} unknown surface_override. Use 0 to 4.")
    refs = np.zeros_like(proposals)
    if source := mesh.attributes.get("surface_ref"):
        source.data.foreach_get("value", refs)
    vertex = triangles.ravel()
    locks = np.zeros((len(vertex), 3))
    generators = []
    hub = np.arange(len(vertex)).reshape(-1, 3)
    for i, (faces, rim, normal, area) in enumerate(panels):
        kind, axis, centre, sign = profile.get(i, (LOFT, None, None, None))
        if area >= 19.999 and kind != CIRCLE and i not in loft:
            span = np.ptp(points[triangles[faces].ravel()], axis=0)
            # A broad flat can be the straight portion of a loft. A continuing
            # section on both rails is a station, not a tangent constraint.
            neighbours = [(a, b, j//3) for a, b in rim
                          if (j := opposite.get((b, a))) is not None ]
            continuous = any(normal @ face[j] > .985 for _, _, j in neighbours)
            rails = [unit(points[b] - points[a]) for a, b, j in neighbours
                     if normal @ face[j] > .82 and areas[j] > .18 * area]
            station = (len(faces) == 1 and bool(rails) or len(rim) == 4 and
                       any(x @ y < -.8 for x, y in combinations(rails, 2)))
            if not station and area >= 3.999 * max(span):
                kind = TANGENT if continuous else PLANE
        if i in loft and kind == SWEEP:
            kind = LOFT
        if i in rings and kind != CIRCLE:
            kind = TURNED
        ids = owners[faces]
        edits = set(forced[ids]) - {AUTO}
        if i in ambiguous and not edits.intersection({PLANE, LOFT}):
            raise ValueError(f"{mesh.name} competing cylinder axes at face {ids[0]}. "
                             "Split the patch or use a loft override.")
        if len(edits) > 1:
            raise ValueError(f"{mesh.name} conflicting overrides at face {ids[0]}")
        if edits:
            kind = edits.pop()
            if kind == PLANE and any(np.max(abs((points[list(mesh.polygons[j].vertices)] -
                                    points[triangles[faces[0], 0]]) @ normal)) > .0006 for j in ids):
                raise ValueError(f"{mesh.name} nonplanar override at face {ids[0]}")
            if kind not in (PLANE, LOFT) and (i not in profile or kind != profile[i][0]):
                raise ValueError(f"{mesh.name} incompatible profile at face {ids[0]}")
        proposals[ids] = kind
        if kind in (PLANE, TANGENT):
            lands.update(dict.fromkeys(rim, i))
        if kind == LOFT or record:
            continue
        idx = hub[faces].ravel()
        if kind in (PLANE, TANGENT):
            locks[idx] = normal
        elif kind == TURNED:
            for corner in idx:
                if vertex[corner] in rings[i]:
                    locks[corner] = rings[i][vertex[corner]]
        elif kind == SWEEP:
            generators.extend((a, b, axis) for a, b in rim
                              if abs(unit(points[a] - points[b]) @ axis) > .999999)
        elif kind == CIRCLE:
            v = points[vertex[idx]] - centre
            locks[idx] = sign * unit(v - (v @ axis)[:, None] * axis)

    # Two independent lands require a marked break. At an unmarked
    # shallow join the smaller one runs out of the larger. Release both
    # on a tie so triangle order cannot decide which side owns the rail.
    sharp = {pair for e in mesh.edges if e.use_edge_sharp
             for pair in (e.vertices[:], e.vertices[::-1])}
    for (a, b), i in lands.items():
        j = lands.get((b, a))
        if j is None or (a, b) in sharp:
            continue
        faces, _, n, area = panels[i]
        if area <= panels[j][3] and .93969 < n @ panels[j][2] < .9999998:
            proposals[owners[faces]] = LOFT
            locks[hub[faces].ravel()] = 0

    if record:
        proposals[refs != 0] = LOFT
        previous = np.zeros_like(proposals)
        saved = mesh.attributes.get("surface_kind")
        if saved:
            saved.data.foreach_get("value", previous)
        changed = np.flatnonzero(previous != proposals)
        if len(changed):
            counts = Counter(NAMES[i] for i in proposals[changed])
            print(f"{mesh.name} proposed {dict(counts)} at faces {changed[:6]}. "
                  "Check crowns in surface_override, then refresh with --surfaces.")
        attribute(mesh, "surface_kind").data.foreach_set("value", proposals)
        attribute(mesh, "surface_patch").data.foreach_set("value", patch_ids(mesh, proposals))
        attribute(mesh, "surface_override")
        return

    return rail_normals(mesh, points, vertex, q, face, areas, owners, opposite, locks, generators, links)


def lock_references(surface, mesh, locks, x, y, nxt, bend):
    """Use one vote per distinct reference gradient, regardless of triangulation."""
    dirs = np.array([v.vector[:] for v in surface.data])
    ref = dirs[np.array([t.loops[:] for t in mesh.loop_triangles]).ravel()]
    use = ref.any(1)
    fan = np.arange(len(locks))
    for j in np.flatnonzero(use[x] & use[y] & (bend > .94)):
        fan[root(fan, x[j])] = root(fan, nxt[y[j]])
    while (fan != fan[fan]).any():
        fan = fan[fan]
    distinct = np.unique(np.c_[fan[use], ref[use]], axis=0)
    shared = np.zeros_like(locks)
    np.add.at(shared, distinct[:, 0].astype(int), distinct[:, 1:])
    # Carry the tangent of a flat or straight wall onto both ends of the
    # border when the reference flows into it. Keep real creases separate.
    for j in np.flatnonzero(use[x] & ~use[y] & (bend >= .985)):
        a, b = x[j], y[j]
        for k, h in ((a, nxt[b]), (nxt[a], b)):
            if ref[k] @ locks[h] > .985:
                shared[fan[k]] = locks[h]
    locks[use] = unit(shared[fan[use]])


def sweep_normals(sweep, owners, face, angle, ids, fixed, normals, points, vertex, nxt):
    """Use the section of a straight sweep without pulling its end bevels into it."""
    if sweep.domain != "FACE" or sweep.data_type != "INT":
        raise ValueError("surface_sweep must be an integer face attribute")
    axes = np.array([v.value for v in sweep.data])[owners]
    if np.any((axes < 0) | (axes > 3)):
        raise ValueError("Choose 0 (automatic), 1 (X), 2 (Y) or 3 (Z) for surface_sweep")
    # Bevel modifiers copy face attributes onto new strips. Only take
    # faces within about 3.4 degrees of parallel to the sweep direction.
    for axis in np.unique(axes[axes > 0]) - 1:
        use = (axes == axis + 1) & (abs(face[:, axis]) < .06)
        rail = ids.reshape(-1, 3)[use].ravel()
        section = np.zeros_like(normals)
        np.add.at(section, rail, (face[use, None] * angle[use, :, None]).reshape(-1, 3))
        section[:, axis] = 0
        active = section.any(1) & ~fixed
        normals[active] = unit(section[active])
        # At a short run-out next to a wide station, interpolate
        # tangents in proportion to distance, rather than face count.
        a = np.flatnonzero(np.repeat(use, 3))
        b = nxt[a]
        delta = points[vertex[a]] - points[vertex[b]]
        d = np.linalg.norm(delta, axis=1)
        cross = (abs(delta[:, axis]) < .1 * d) & (d > .05)
        u, v, d = ids[a[cross]], ids[b[cross]], d[cross]
        u, v = np.r_[u, v], np.r_[v, u]
        weight = 1 / np.r_[d, d]
        average = np.zeros_like(normals)
        np.add.at(average, u, normals[v] * weight[:, None])
        count = np.bincount(u, minlength=len(ids))
        adjust = active & (count >= 2) & ((unit(average) * normals).sum(1) > .983)
        normals[adjust] = unit(average[adjust])


def rail_normals(mesh, points, vertex, q, face, areas, owners, opposite, locks, generators, links):
    """Link corners at each rail separately, including across texture seams."""
    ids = np.arange(len(vertex))
    nxt = np.roll(ids.reshape(-1, 3), -1, 1).ravel()
    pairs = np.array([(x, y) for (a, b), x in opposite.items()
                      if (y := opposite.get((b, a))) is not None], dtype=int).reshape(-1, 2)
    x, y = pairs.T
    bend = (face[x//3]*face[y//3]).sum(1)
    if surface := mesh.attributes.get("surface_tangent_normal"):
        lock_references(surface, mesh, locks, x, y, nxt, bend)
    fixed = locks.any(axis=1)
    threshold = np.full(len(x), .876)
    rolling = np.zeros(len(vertex), bool)
    if roll := mesh.attributes.get("surface_roll"):
        degrees = np.empty(len(mesh.polygons), dtype=np.int32)
        roll.data.foreach_get("value", degrees)
        rolling = np.repeat(degrees[owners] > 0, 3)
        cosine = np.cos(np.deg2rad(degrees[owners]))
        threshold = np.minimum(threshold, np.minimum(cosine[x//3], cosine[y//3]))
    priority = np.zeros(len(vertex), bool)
    priority[[opposite[e] for e in links]] = True
    for i in np.argsort(-bend-priority[x]):
        if bend[i] < threshold[i]:
            continue
        a, b = root(ids, x[i]), root(ids, nxt[y[i]])
        if a != b and (not fixed[a] or not fixed[b] or locks[a] @ locks[b] > .99999999):
            if fixed[b]:
                a, b = b, a
            ids[b] = a
    while (ids != ids[ids]).any():
        ids = ids[ids]
    # Angle integration is invariant to subdivision of a planar face.
    edges = unit(q - np.roll(q, 1, axis=1))
    angle = np.arccos(np.clip(-(edges * np.roll(edges, -1, 1)).sum(2), -1, 1))
    sums = np.zeros_like(locks)
    np.add.at(sums, ids, (face[:, None] * angle[:,:, None]).reshape(-1, 3))
    sums[fixed] = locks[fixed]

    normals = unit(sums)
    if radii := mesh.attributes.get("fair_radius"):
        # Weight by area in a physical neighbourhood to avoid density bias.
        radius = np.empty(len(mesh.polygons), dtype=np.int32)
        radii.data.foreach_get("value", radius)
        widths = np.repeat(radius[owners], 3)
        centres = q.mean(axis=1)
        for width in np.unique(widths[widths > 0]):
            use = radius[owners] == width
            rail = np.unique(ids[widths == width])
            for j in rail[~fixed[rail]]:
                delta = centres[use] - points[vertex[j]]
                weight = areas[use]*np.exp(-np.sum(delta*delta, 1)/(2*width**2))
                weight *= np.maximum(face[use]@normals[j], 0)**3
                avg = unit(weight @ face[use])
                if avg @ normals[j] > .966:
                    normals[j] = avg
    # Match the endpoints of each straight rail in its cross-section.
    for a, b, axis in generators:
        i = opposite[a, b]
        u, v = ids[i], ids[nxt[i]]
        if not fixed[u] and not fixed[v] and normals[u] @ normals[v] > .9:
            n = normals[u] + normals[v]
            normals[u] = normals[v] = unit(n - axis * (n @ axis))
    if sweep := mesh.attributes.get("surface_sweep"):
        sweep_normals(sweep, owners, face, angle, ids, fixed, normals, points, vertex, nxt)
    target = normals[ids].copy()

    # At mitres limit free tangents, except where rails span the turn.
    local = np.repeat(face, 3, axis=0)
    conflict = np.zeros(len(ids), bool)
    blocked = (bend > .9396) & (ids[x] != ids[nxt[y]])
    conflict[ids[x[blocked]]] = conflict[ids[nxt[y[blocked]]]] = True
    broad = areas > 3.98
    def strip_test(target, margin):
        dot = (target*local).sum(1)
        span = (target*target[nxt]).sum(1)
        mean = (unit(target+target[nxt])*local).sum(1)
        turning = ((span.reshape(-1, 3) < dot.reshape(-1, 3).min(1)[:, None] - margin)
                   & (mean.reshape(-1, 3) > .968)).any(1)
        return dot, turning

    for step in range(8):
        dot, turning = strip_test(target, .001)
        far = (dot < .968) & np.repeat(broad & ~turning, 3) | (dot < .82)
        far &= ~fixed
        if not far.any() and step:
            break
        # A mitre shares its correction with the rest of the rail.
        bad = conflict.copy()
        bad[ids[far | ((dot < .90) & np.repeat(broad, 3))]] = True
        use = bad[ids] & ~fixed & ~(rolling & np.repeat(turning, 3))
        cone = local[use] + .23*unit(target[use] - dot[use, None]*local[use])
        target[use] = np.where((dot[use] < .974)[:, None], unit(cone), target[use])

    # Two corners limited independently can put a line *across* a roll.
    # Relax only within the original fan at the same point. The end of
    # a reference net is a boundary condition, as is a locked tangent.
    a, b = x, nxt[y]
    free = ~fixed & (((target*local).sum(1) > .966) | rolling | priority)
    use = (ids[a] == ids[b]) & free[a] & ((bend > .966) |
          ((priority[a] | rolling[a]) & (bend > .939)))
    if surface:
        pinned = np.zeros(len(points), bool)
        refs = np.array([v.value for v in mesh.attributes["surface_ref"].data])
        pinned[vertex[np.repeat(refs[owners] > 0, 3)]] = True
        use &= ~pinned[vertex[a]] | rolling[a]
    u, v = a[use], b[use]
    trial = target.copy()
    weight = np.clip(bend[use], 0, 1)**32
    for _ in range(35):
        close = (trial[u]*trial[v]).sum(1) > .951
        i, j = u[close], v[close]
        shift = np.zeros_like(trial)
        np.add.at(shift, i, weight[close, None]*(trial[j] - trial[i]))
        trial = unit(trial + .42*shift)
        d = (trial*local).sum(1)
        outside = (d < .968) & np.repeat(broad, 3) & free & shift.any(1)
        norm = local[outside]
        trial[outside] = unit(norm + .259*unit(trial[outside] - d[outside, None]*norm))
    trial[~free] = target[~free]

    # Keep the bounded solution at a multi-way junction if relaxing it
    # would flatten a turning strip or split another rail.
    limit = np.cos(np.maximum(.104, 1.5*np.arccos(np.clip(bend, -1, 1)) + .05))
    for _ in range(8):
        dot, turning = strip_test(trial, .0001)
        bad = np.repeat(broad & (dot.reshape(-1, 3).min(1) < .968) & ~turning, 3)
        bad[a[(bend > .939) & ((trial[a]*trial[b]).sum(1) < limit)]] = True
        reject = np.zeros(len(points), bool)
        reject[vertex[bad]] = True
        mask = reject[vertex]
        if np.array_equal(trial[mask], target[mask]):
            break
        trial[mask] = target[mask]
    # An atlas cut can add a point inside a smooth edge. Preserve the
    # interpolant on that edge without storing a second set of normals.
    if split := mesh.attributes.get("surface_subdivision"):
        neighbours = {}
        for edge, marker in zip(mesh.edges, split.data):
            if marker.value:
                a, b = edge.vertices
                neighbours.setdefault(a, []).append(b)
                neighbours.setdefault(b, []).append(a)
        for i, ends in neighbours.items():
            if len(ends) == 1:
                continue
            if len(ends) != 2 or any(len(neighbours[j]) != 1 for j in ends):
                raise ValueError("Mark just the two halves of a smooth edge with surface_subdivision")
            u, v = points[ends] - points[i]
            if unit(u) @ unit(v) > -.999999:
                raise ValueError("Clear surface_subdivision before bending a split edge")
            corners = [opposite[j, i] for j in ends]
            if any(ids[c] != ids[nxt[opposite[i, j]]] for c, j in zip(corners, ends)):
                raise ValueError("Clear surface_subdivision before sharpening a split edge")
            left, right = trial[corners]
            trial[vertex == i] = unit(left * np.linalg.norm(v) + right * np.linalg.norm(u))
    return trial.astype('f')


def gradient(grid, yz):
    """Uniform cubic B-spline height field. The artist edits X on a Y,Z control net."""
    step = grid[1, 1, 1:] - grid[0, 0, 1:]
    if np.any(step <= 0) or not np.allclose(
            grid[:, :, 1:], grid[0, 0, 1:] + np.indices(grid.shape[:2]).transpose(1, 2, 0)*step,
            atol=1e-6):
        raise ValueError("Keep reference rows regular. Sculpt in local X.")
    uv = (yz - grid[0, 0, 1:])/step
    cell = np.floor(uv).astype(int)
    if (cell < 1).any() or (cell + 2 >= grid.shape[:2]).any():
        raise ValueError("Surface extends outside the reference. Extend its control net.")
    t = uv - cell
    b = np.stack([(1-t)**3, 4-6*t*t+3*t**3, 1+3*t+3*t*t-3*t**3, t**3], 2)/6
    d = np.stack([-(1-t)**2, 3*t*t-4*t, 1+2*t-3*t*t, t*t], 2)/2
    i, j = (cell[:, :, None] + np.arange(-1, 3)).transpose(1, 0, 2)
    h = grid[i[:, :, None], j[:, None, :], 0]
    return np.stack([np.einsum('ni,nij,nj->n', d[:, 0], h, b[:, 1]),
                     np.einsum('ni,nij,nj->n', b[:, 0], h, d[:, 1])], 1)/step


def transfer(obj, mesh, origin):
    """Sample before join. Keep each face's reference separate even at a shared vertex."""
    refs = mesh.attributes.get("surface_ref")
    if not refs:
        return
    ids = np.array([v.value for v in refs.data])
    result = np.zeros((len(mesh.loops), 3), 'f')
    for key in np.unique(ids[ids != 0]):
        ref = obj.get(f"reference_{key}")
        if not ref or ref.type != 'MESH' or ref.parent or ref.get("side") not in (-1, 1):
            raise ValueError(f"{obj.name}: reference_{key} needs an unparented mesh with side ±1")
        columns = ref.get("columns", 0)
        count = len(ref.data.vertices)
        if columns < 4 or count < 4 * columns or count % columns:
            raise ValueError(f"{ref.name}: check columns and supply at least a 4 × 4 grid")
        grid = np.array([v.co[:] for v in ref.data.vertices]).reshape(-1, columns, 3)
        basis = ref.matrix_basis.inverted() @ obj.matrix_world
        loops = [j for i in np.flatnonzero(ids == key) for j in mesh.polygons[i].loop_indices]
        coords = np.array([(basis @ mesh.vertices[mesh.loops[j].vertex_index].co)[:] for j in loops])
        slope = gradient(grid, coords[:, 1:])
        to_local = np.array((origin.inverted() @ ref.matrix_basis).to_3x3().inverted())
        result[loops] = ref["side"] * unit(np.c_[np.ones(len(loops)), -slope] @ to_local)
    mesh.attributes.new("surface_tangent_normal", "FLOAT_VECTOR", "CORNER").data.foreach_set(
        "vector", result.ravel())


def evaluated_mesh(obj, graph):
    """A bevel copies face attributes to its new strips. Keep plane overrides on their land."""
    import bpy
    mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(graph))
    if any(m.type == "BEVEL" for m in obj.modifiers):
        for name in ("surface_override", "surface_ref"):
            edits = mesh.attributes.get(name)
            if not edits:
                continue
            source = obj.data.attributes[name]
            lands = [p for p in obj.data.polygons if source.data[p.index].value]
            for edit, face in zip(edits.data, mesh.polygons):
                if not edit.value or name == "surface_override" and edit.value != PLANE:
                    continue
                if not any(source.data[p.index].value == edit.value and
                           face.normal.dot(p.normal) > .9999998 and
                           abs((face.center - p.center).dot(p.normal)) < 6e-7 for p in lands):
                    edit.value = AUTO
    return mesh


def review(objects, path=None):
    """Explicit authoring command. Ordinary exports never write to the master."""
    import bpy
    for mesh, obj in {o.data: o for o in objects if o.type == "MESH"}.items():
        solve(mesh, record=True, scale=np.array(obj.matrix_world.to_3x3()))
    if path:
        bpy.context.preferences.filepaths.save_version = 0
        bpy.ops.wm.save_as_mainfile(filepath=str(path), compress=True)
