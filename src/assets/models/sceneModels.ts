import { loadModel } from "@/engine/rendering/loadModel";
import courierUrl from "./characters/Courier.glb?url";
import dummyUrl from "./characters/Dummy.glb?url";
import dragonUrl from "./weapons/Dragon.glb?url";
import falconUrl from "./weapons/Falcon.glb?url";

// Keep one async boundary in the lazy scene bundle. Separate top-level
// awaits in each feature can serialize the requests after bundling.
export const [courier, dummy, dragon, falcon] = await Promise.all([
  loadModel(courierUrl, "Shell", "Hardware"),
  loadModel(dummyUrl, "Head", "Torso", "Hip", "Arm", "Forearm", "Leg", "Shin"),
  loadModel(dragonUrl, "Body", "Distant"),
  loadModel(falconUrl, "Body", "Slide", "Hammer", "Distant"),
]);
