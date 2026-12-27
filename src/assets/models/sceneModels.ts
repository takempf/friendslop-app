import { loadModel } from "@/engine/rendering/loadModel";
import { applyKestrelAlloys } from "./weapons/metals";
import courierUrl from "./characters/Courier.glb?url";
import dummyUrl from "./characters/Dummy.glb?url";
import mountUrl from "./fixtures/ScreenMount.glb?url";
import kestrelUrl from "./weapons/Kestrel.glb?url";
import dragonUrl from "./weapons/Dragon.glb?url";
import ravenUrl from "./weapons/Raven.glb?url";
import drahovUrl from "./weapons/Drahov.glb?url";

// Keep one async boundary in the lazy scene bundle. Separate top-level
// awaits in each feature can serialize the requests after bundling.
export const [courier, dummy, dragon, raven, drahov, kestrel, screenMount] =
  await Promise.all([
    loadModel(courierUrl, "Shell", "Hardware"),
    loadModel(
      dummyUrl,
      "Head",
      "Torso",
      "Hip",
      "Arm",
      "Forearm",
      "Leg",
      "Shin",
    ),
    loadModel(dragonUrl, "Body", "Magazine", "Bolt", "Trigger", "Distant"),
    loadModel(ravenUrl, "Body", "Slide", "Hammer", "Distant"),
    loadModel(drahovUrl, "Body", "Bolt", "Trigger", "Clip", "Round", "Distant"),
    loadModel(
      kestrelUrl,
      "Body",
      "Hammer",
      "Trigger",
      "Crane",
      "Cylinder",
      "Extractor",
      "Round",
      "Case",
      "Loader",
      "Distant",
    ),
    loadModel(mountUrl, "Ring", "Fork", "Shaft", "Swivel", "RingProxy"),
  ]);

applyKestrelAlloys(kestrel);
