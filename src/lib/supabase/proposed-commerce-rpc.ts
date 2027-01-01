import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from './database.types';

/** RPC contracts supplied by local, unapplied Test-only commerce proposals. */
type ProposedCommerceRpcs = {
  vetit_return_release_workspace:{args:{p_variant_id:string};returns:unknown};
  vetit_return_release_command:{args:{p_command:import('../commerce/return-policy-release.js').ReleaseCommand};returns:unknown};
  vetit_return_policy_previews:{args:import('../commerce/return-policy-preview.js').ReturnPolicyPreviewArgs;returns:unknown};
  vetit_return_policy_workspace:{args:import('../commerce/product-return-policy.js').PolicyReadArgs;returns:unknown};
  vetit_save_return_policy_draft:{args:import('../commerce/product-return-policy.js').PolicySaveArgs;returns:unknown};
  vetit_review_return_policy:{args:import('../commerce/product-return-policy.js').PolicyReviewArgs;returns:unknown};
  vetit_seller_stock_health_search:{args:{p_view:'attention'|'all';p_after_id:string|null;p_sku:string};returns:unknown};
  vetit_seller_stock_health:{args:{p_view:'attention'|'all';p_after_id:string|null};returns:unknown};
  vetit_set_stock_threshold:{args:ReturnType<typeof import('../seller/stock-health.js').stockThresholdArgs>;returns:unknown};
  vetit_my_animal_reminders:{args:Record<string,never>;returns:unknown};
  vetit_animal_reminder_command:{args:{p_command:import("../buyer/animal-reminders.js").ReminderCommand};returns:unknown};
  vetit_my_animal_profiles:{args:Record<string,never>;returns:unknown};
  vetit_animal_profile_command:{args:{p_command:import("../buyer/animal-profiles.js").AnimalCommand};returns:unknown};
  vetit_verified_review_public:{args:{p_query:import("../buyer/verified-reviews.js").PublicReviewQuery};returns:unknown};
  vetit_verified_review_read:{args:{p_query:import("../buyer/verified-reviews.js").ReviewQuery};returns:unknown};
  vetit_verified_review_command:{args:{p_command:import("../buyer/verified-reviews.js").ReviewCommand};returns:unknown};
  vetit_my_favourites:{args:{p_query:import("../buyer/favourites.js").FavouriteQuery};returns:unknown};
  vetit_set_favourite:{args:{p_command:import("../buyer/favourites.js").FavouriteCommand};returns:unknown};
  vetit_buyer_return_intakes:{args:import('../buyer/return-intake.js').ReturnReadArgs;returns:unknown};
  vetit_request_item_return:{args:import('../buyer/return-intake.js').ReturnWriteArgs;returns:unknown};
  vetit_record_return_progress:{args:import('../buyer/return-intake.js').ReturnProgressArgs;returns:unknown};
  vetit_decide_item_return:{args:import('../buyer/return-intake.js').ReturnDecisionArgs;returns:unknown};
  vetit_review_item_return:{args:import('../buyer/return-intake.js').ReturnReviewArgs;returns:unknown};
  vetit_return_intake_queue_stage:{args:import('../buyer/return-intake.js').ReturnCursor&{p_stage:Exclude<import('../buyer/return-intake.js').ReturnQueueStage,'all'>};returns:unknown};
  vetit_my_return_history:{args:import('../buyer/return-history.js').ReturnHistoryCursor;returns:unknown};
  vetit_return_intake_workload:{args:Record<string,never>;returns:unknown};
  vetit_return_evidence:{args:import('../buyer/return-evidence.js').ReturnEvidenceReadArgs;returns:unknown};
  vetit_record_return_evidence:{args:import('../buyer/return-evidence.js').ReturnEvidenceWriteArgs;returns:unknown};
  vetit_return_intake_queue:{args:import('../buyer/return-intake.js').ReturnCursor;returns:unknown};
  vetit_community_read: {args:{p_query:import("../community/community.js").CommunityQuery};returns:unknown};
  vetit_community_command: {args:{p_command:import("../community/community.js").CommunityCommand};returns:unknown};
  vetit_admin_appointment_finance_queue: {args:import("../services/appointment-finance.js").AppointmentFinanceCursor;returns:unknown};
  vetit_admin_pricing_drafts: {args:{p_before_revision:number|null};returns:unknown};
  vetit_admin_pricing_draft: {args:{p_request_id:string};returns:unknown};
  vetit_admin_save_pricing_draft: {args:import('../finance/commercial-pricing-drafts.js').PricingDraftRpcArgs;returns:unknown};
  vetit_test_checkout_hold: {
    args: import('../commerce/checkout-hold.js').HoldRpcArgs;
    returns: unknown;
  };
  review_buyer_variant_availability: {
    args:{p_lines:{listing_id:string;variant_id:string;quantity:number}[]};
    returns:unknown;
  };
  save_my_address: {
    args: {
      p_address_id: string | null; p_label: string | null; p_recipient_name: string; p_phone: string | null;
      p_address_line1: string; p_address_line2: string | null; p_locality: string | null; p_city: string;
      p_state_region: string | null; p_postal_code: string | null; p_country_code: string;
      p_latitude: number | null; p_longitude: number | null; p_is_default: boolean;
    };
    returns: string;
  };
  set_my_cart_item: {
    args: { p_listing_id: string; p_product_variant_id: string | null; p_quantity: number; p_market_code: string };
    returns: string;
  };
  remove_my_cart_item: { args: { p_cart_item_id: string }; returns: string | null };
  set_seller_inventory: {
    args: { p_business_id: string; p_product_variant_id: string; p_quantity_on_hand: number; p_stock_location: string | null };
    returns: string;
  };
  initialize_seller_inventory: {
    args: {p_business_id:string;p_variant_id:string;p_quantity_on_hand:number};
    returns: import('../seller/inventory-actions.js').InventoryReceipt;
  };
  vetit_adjust_stock_batch: {args:{p_commands:import('../seller/inventory-actions.js').InventoryReview[]};returns:unknown};
  adjust_reviewed_seller_inventory: {
    args: import('../seller/inventory-actions.js').InventoryRpcArgs;
    returns: import('../seller/inventory-actions.js').InventoryReceipt;
  };
  vetit_my_payment_notifications: { args:{p_before_at:string|null;p_before_source:import('../buyer/payment-notifications.js').PaymentNotificationSource|null;p_before_order:string|null;p_before_id:string|null}; returns:unknown };
 vetit_my_payment_notification: { args:{p_source:import('../buyer/payment-notifications.js').PaymentNotificationSource;p_order_id:string;p_reference_id:string}; returns:unknown };
 vetit_mark_payment_notification_read: { args:{p_source:import('../buyer/payment-notifications.js').PaymentNotificationSource;p_order_id:string;p_reference_id:string}; returns:unknown };
 vetit_my_order_notifications: { args:{p_before_at:string|null;p_before_source:import('../buyer/order-notifications.js').OrderNotificationSource|null;p_before_id:string|null}; returns:unknown };
  vetit_my_order_notification: { args:{p_source:import('../buyer/order-notifications.js').OrderNotificationSource;p_reference_id:string}; returns:unknown };
  vetit_mark_order_notification_read: { args:{p_source:import('../buyer/order-notifications.js').OrderNotificationSource;p_reference_id:string}; returns:unknown };
  vetit_my_support_notifications: { args:{p_before_at:string|null;p_before_case_id:string|null;p_before_version:number|null}; returns:unknown };
  vetit_my_support_notification: { args:{p_case_id:string;p_version:number}; returns:unknown };
  vetit_mark_support_notification_read: { args:{p_case_id:string;p_version:number}; returns:unknown };
  vetit_my_support_case_page: { args:{p_before_at:string|null;p_before_id:string|null}; returns:unknown };
  vetit_my_support_case_thread: { args:{p_case_id:string;p_before_version:number|null}; returns:unknown };
  vetit_staff_support_parcel_context: { args:{p_case_id:string}; returns:unknown };
  vetit_admin_support_case_thread: { args:{p_case_id:string;p_before_version:number|null}; returns:unknown };
  vetit_my_support_cases: { args:Record<string,never>; returns:unknown };
  vetit_submit_support_case: { args:{p_client_request_id:string;p_topic:string;p_message:string}; returns:unknown };
  vetit_followup_support_case: { args:{p_case_id:string;p_expected_version:number;p_message:string}; returns:unknown };
  vetit_staff_assign_support_case: { args:import('../support/intake.js').SupportAssignmentArgs; returns:unknown };
  vetit_staff_update_support_case: { args:import('../support/intake.js').StaffSupportArgs; returns:unknown };
  vetit_admin_support_queue: { args:{p_after_at:string|null;p_after_id:string|null;p_view:import('../support/intake.js').SupportQueueView}; returns:unknown };
  vetit_my_deletion_request_status: { args:Record<string,never>; returns:unknown };
  vetit_request_account_deletion: { args:{p_confirmation:string;p_previous_request_id:string|null}; returns:unknown };
  vetit_withdraw_account_deletion: { args:{p_request_id:string;p_confirmation:string}; returns:unknown };
  vetit_admin_record_deletion_review: { args:import('../legal/account-deletion.js').DeletionReviewArgs; returns:unknown };
  vetit_admin_deletion_request_queue: { args:{p_after_at:string|null;p_after_id:string|null}; returns:unknown };
  vetit_buyer_cancellation_status: { args:{p_order_id:string}; returns:unknown };
  vetit_request_order_cancellation: { args:{p_order_id:string;p_reason:string}; returns:unknown };
  vetit_admin_cancellation_queue: { args:{p_after_at:string|null;p_after_id:string|null}; returns:unknown };
  vetit_admin_review_cancellation: { args:{p_order_id:string;p_request_id:string;p_disposition:'refer_for_validation'|'support_review'}; returns:unknown };
  vetit_seller_dispatch_address: { args: {p_fulfilment_id:string}; returns:unknown };
  advance_seller_fulfilment: {
    args: { p_fulfilment_id: string; p_next_status: string; p_carrier: string | null; p_tracking_reference: string | null };
    returns: string;
  };
  book_my_appointment: { args: { p_appointment_slot_id: string; p_market_code: string }; returns: string };
};

type RpcError = { code: string; message: string };
type RpcResult<Name extends keyof ProposedCommerceRpcs> = {
  data: ProposedCommerceRpcs[Name]['returns'] | null;
  error: RpcError | null;
};

/**
 * Keep the generated Database type aligned with the applied Test schema while
 * allowing APIs to compile against explicitly unapplied, versioned contracts.
 * Calling one before its migration exists returns Supabase's normal RPC error.
 */
export async function callProposedCommerceRpc<Name extends keyof ProposedCommerceRpcs>(
  client: SupabaseClient<Database>,
  name: Name,
  args: ProposedCommerceRpcs[Name]['args'],
): Promise<RpcResult<Name>> {
  const invoke = client.rpc.bind(client) as unknown as (
    functionName: Name,
    functionArgs: object,
  ) => PromiseLike<RpcResult<Name>>;
  return await invoke(name, args);
}
