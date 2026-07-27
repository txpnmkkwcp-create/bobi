import { PLAN_NAMES, type PlanName } from "@workspace/db";

export type PlanConfig = {
  name: PlanName;
  label: string;
  maxLicenseKeys: number; // unlimited when -1
  maxFfaScripts: number; // unlimited when -1, 0 means not allowed
};

export const PLANS: Record<PlanName, PlanConfig> = {
  free: { name: "free", label: "Free", maxLicenseKeys: 75, maxFfaScripts: 0 },
  basic: { name: "basic", label: "Basic", maxLicenseKeys: 300, maxFfaScripts: -1 },
  pro: { name: "pro", label: "Pro", maxLicenseKeys: 700, maxFfaScripts: -1 },
  premium: { name: "premium", label: "Premium", maxLicenseKeys: 1250, maxFfaScripts: -1 },
  enterprise: { name: "enterprise", label: "Enterprise", maxLicenseKeys: -1, maxFfaScripts: -1 },
};

export function isValidPlan(plan: string): plan is PlanName {
  return PLAN_NAMES.includes(plan as PlanName);
}

export function getPlanConfig(plan: PlanName): PlanConfig {
  return PLANS[plan] ?? PLANS.free;
}

export function hasReachedLicenseKeyLimit(plan: PlanName, currentCount: number): boolean {
  const config = getPlanConfig(plan);
  return config.maxLicenseKeys >= 0 && currentCount >= config.maxLicenseKeys;
}
