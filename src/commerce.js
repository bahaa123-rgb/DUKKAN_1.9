// Dukkan commercial growth & operations facade.
// Re-exports shared helpers and composes split public/authenticated route handlers.
import { ensureCommerce } from './commerce-helpers.js';
import { createCommercePublicHandler } from './commerce-public.js';
import { createCommerceAuthedHandler } from './commerce-authed.js';

export {
  ensureCommerce,
  ensureSaleToken,
  ensureOrderToken,
  evaluateCoupon,
  buildSupplierComparison,
  getRatingStats,
  buildLoyaltyCard,
  resolveCampaignAudience,
  formatCampaignMessage,
} from './commerce-helpers.js';

export function createCommerceHandlers(ctx) {
  ensureCommerce(ctx.data);
  return {
    handlePublic: createCommercePublicHandler(ctx),
    handleAuthed: createCommerceAuthedHandler(ctx),
  };
}
