import * as THREE from "three";
import { TARGET_KINDS } from "./types";
import type {
  TargetCandidate,
  TargetProvider,
  TargetingContext,
  TargetingConfig,
  AimState,
  ScoredCandidate,
} from "./types";
import { pickTarget, type CandidateWithRadius } from "./ranking";
import { aimState } from "./aimState";
import type { OcclusionPredicate } from "./occlusion";

interface LockedTarget {
  id: string;
  kind: string;
}

const CENTER_DWELL_SECONDS = 0.075;

export class TargetingSystem {
  private providers: Set<TargetProvider> = new Set();
  private lockedTarget: LockedTarget | null = null;
  private pendingId: string | null = null;
  private pendingSeconds = 0;
  private transitionSpeed = 0;

  // Scratch buffers reused across frames so the steady-state loop stays allocation-free.
  private readonly centerRay = new THREE.Ray();
  private candidatesScratch: TargetCandidate[] = [];
  private itemsScratch: CandidateWithRadius[] = [];
  private scoredScratch: ScoredCandidate[] = [];
  private targetPointScratch: THREE.Vector3 = new THREE.Vector3();

  public registerProvider(provider: TargetProvider): () => void {
    this.providers.add(provider);
    return () => {
      this.unregisterProvider(provider);
    };
  }

  public unregisterProvider(provider: TargetProvider): void {
    this.providers.delete(provider);
    this.pendingId = null;
    if (this.lockedTarget?.kind === provider.kind) {
      this.clearLock();
    }
  }

  public getProviders(): ReadonlySet<TargetProvider> {
    return this.providers;
  }

  /** Drops the lock and every target field of `aimState`. */
  private clearLock(): void {
    this.lockedTarget = null;
    this.pendingId = null;
    this.transitionSpeed = 0;
    aimState.targetId = null;
    aimState.targetKind = null;
    aimState.targetIndex = -1;
    aimState.targetPoint = null;
  }

  public getLockedTargetId(): string | null {
    return this.lockedTarget?.id ?? null;
  }

  /** Scored candidates from the last update, occluded ones included. Debug HUD only. */
  public getScoredCandidates(): readonly ScoredCandidate[] {
    return this.scoredScratch;
  }

  /** Only a direct hit can outrank a still-visible lock. Count time between
   * consecutive hits on the same item, never the frame before it appeared. */
  private applyDwell(pick: ScoredCandidate | null, dt: number) {
    const current = this.lockedTarget;
    if (current && pick && pick.candidate.id !== current.id) {
      const incumbent = this.scoredScratch.find(
        (item) => item.candidate.id === current.id && !item.occluded,
      );
      if (incumbent) {
        if (this.pendingId !== pick.candidate.id) {
          this.pendingId = pick.candidate.id;
          this.pendingSeconds = 0;
        } else {
          this.pendingSeconds += dt;
        }
        if (this.pendingSeconds < CENTER_DWELL_SECONDS) return incumbent;
      }
    }
    this.pendingId = null;
    return pick;
  }

  /**
   * Runs the targeting pipeline:
   * gather -> project -> filter -> rank -> smooth
   */
  public update(
    ctx: TargetingContext,
    config: TargetingConfig,
    dt: number,
    isOccluded?: OcclusionPredicate,
  ): AimState {
    aimState.isManualAiming = Boolean(ctx.isManualAiming);
    const smoothing = config.aimAssistSmoothing;

    // Manual aim overrides every candidate, so return before gathering rather
    // than after — the gather/rank pass would spend occlusion raycasts on a
    // winner this branch throws away.
    if (ctx.isManualAiming || ctx.overScreen) {
      this.clearLock();
      this.scoredScratch.length = 0;

      // Hand motion is simulated downstream. Keep the player's pointer immediate.
      aimState.screenX = ctx.manualAimX ?? 0;
      aimState.screenY = ctx.manualAimY ?? 0;
      aimState.lock = ctx.overScreen
        ? 0
        : THREE.MathUtils.damp(aimState.lock, 1, smoothing, dt);
      return aimState;
    }

    // 1. Gather candidates from active providers, stamping each with its provider's circle size.
    this.centerRay.origin.copy(ctx.cameraPosition);
    ctx.camera.getWorldDirection(this.centerRay.direction);
    let itemCount = 0;
    // Screen units are viewport heights. Keep the circle round and the same
    // share of a portrait screen by measuring it from the shorter side.
    const aimDiameter = config.aimAssistDiameter * Math.min(1, ctx.aspect);
    for (const provider of this.providers) {
      if (
        ctx.autoAim === false &&
        (provider.kind === TARGET_KINDS.hoop ||
          provider.kind === TARGET_KINDS.shootingTarget)
      )
        continue;
      if (!provider.isActive(ctx)) continue;

      const startIndex = this.candidatesScratch.length;
      provider.collect(ctx, this.candidatesScratch, this.centerRay);
      const diameter = provider.assistDiameter ?? aimDiameter;

      for (let i = startIndex; i < this.candidatesScratch.length; i++) {
        const item = (this.itemsScratch[itemCount] ??= {
          candidate: this.candidatesScratch[i],
          diameter,
        });
        item.candidate = this.candidatesScratch[i];
        item.diameter = diameter;
        itemCount++;
      }
    }
    this.itemsScratch.length = itemCount;
    this.candidatesScratch.length = 0;

    // 2-4. Project, filter, and rank.
    const prevLockedId = this.lockedTarget?.id ?? null;
    const pick = pickTarget(
      this.itemsScratch,
      ctx,
      config,
      prevLockedId,
      isOccluded,
      this.scoredScratch,
    );
    const winner = this.applyDwell(pick, dt);

    // 5. Smooth.
    if (winner) {
      const { id, kind, index, point } = winner.candidate;
      if (prevLockedId !== id) {
        // Cross the gap briskly after a switch while keeping initial acquisition soft.
        this.transitionSpeed = prevLockedId === null ? 1 : 2;
        this.lockedTarget = { id, kind };
      }

      aimState.targetId = id;
      aimState.targetKind = kind;
      aimState.targetIndex = index ?? -1;
      aimState.targetPoint = this.targetPointScratch.copy(point);

      if (this.transitionSpeed && !ctx.isHoldingEquipment) {
        // Damp toward the new screen position for a few frames during candidate switch
        aimState.screenX = THREE.MathUtils.damp(
          aimState.screenX,
          winner.screenX,
          smoothing * this.transitionSpeed,
          dt,
        );
        aimState.screenY = THREE.MathUtils.damp(
          aimState.screenY,
          winner.screenY,
          smoothing * this.transitionSpeed,
          dt,
        );

        const distSq =
          (aimState.screenX - winner.screenX) ** 2 +
          (aimState.screenY - winner.screenY) ** 2;
        if (distSq < 1e-4) {
          aimState.screenX = winner.screenX;
          aimState.screenY = winner.screenY;
          this.transitionSpeed = 0;
        }
      } else {
        // Held items approach this goal with their own inertia.
        this.transitionSpeed = 0;
        aimState.screenX = winner.screenX;
        aimState.screenY = winner.screenY;
      }

      aimState.lock = THREE.MathUtils.damp(aimState.lock, 1, smoothing, dt);
    } else {
      this.clearLock();

      // When no target is locked, smoothly ease reticle back to center
      aimState.screenX = THREE.MathUtils.damp(
        aimState.screenX,
        0,
        smoothing,
        dt,
      );
      aimState.screenY = THREE.MathUtils.damp(
        aimState.screenY,
        0,
        smoothing,
        dt,
      );
      aimState.lock = THREE.MathUtils.damp(aimState.lock, 0, smoothing, dt);
    }

    return aimState;
  }
}

export const targetingSystem = new TargetingSystem();
