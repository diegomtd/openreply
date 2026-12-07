export function hasPlatformAccess(
  userId: string | null | undefined,
  configured = process.env.ANZOL_PLATFORM_ADMIN_USER_IDS
) {
  return Boolean(userId && configured?.split(",").map((id) => id.trim()).includes(userId));
}
