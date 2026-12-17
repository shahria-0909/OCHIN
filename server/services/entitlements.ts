/**
 * Future Premium-Ready Entitlements Architecture
 *
 * Initial v1 release is 100% FREE with zero paywalls, zero subscription
 * requirements, and zero payment buttons.
 *
 * Keeping entitlement resolution completely decoupled from the matching engine
 * allows future plans (e.g., priority queues, extended filter preferences,
 * bKash payment verification, and subscription expiration checks) to plug in
 * cleanly without rewriting matching or WebRTC signaling.
 */

export type PlanTier = 'free' | 'premium';

export interface UserEntitlements {
  tier: PlanTier;
  priorityMatching: boolean;
  unlimitedVideo: boolean;
  advancedPreferencesEnabled: boolean;
  expiresAt: number | null;
}

export interface SubscriptionVerificationGateway {
  verifyPaymentReference(referenceId: string): Promise<{ valid: boolean; expiresAt: number | null }>;
}

export interface EntitlementProvider {
  getEntitlements(sessionToken?: string): Promise<UserEntitlements>;
}

export class FreeReleaseEntitlementProvider implements EntitlementProvider {
  async getEntitlements(): Promise<UserEntitlements> {
    return {
      tier: 'free',
      priorityMatching: false,
      unlimitedVideo: true,
      advancedPreferencesEnabled: false,
      expiresAt: null,
    };
  }
}

export const entitlementService: EntitlementProvider = new FreeReleaseEntitlementProvider();
