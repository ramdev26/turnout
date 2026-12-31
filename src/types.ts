export type UserRole = 'organizer' | 'attendee' | 'super_admin';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  isBlocked?: boolean;
  status?: 'active' | 'suspended' | 'banned';
  forcePasswordReset?: boolean;
  emailVerified?: boolean;
  createdAt: string;
}

export type AdminSummary = {
  totalRevenue: number;
  totalPlatformFees: number;
  totalOrganizerEarnings: number;
  totalPaidOut: number;
  pendingPayoutAmount: number;
  pendingPayoutCount: number;
  transactionCount: number;
  todayRevenue?: number;
  failedPayments?: number;
  refundRequests?: number;
  totalUsers?: number;
  totalEvents?: number;
  activeEvents?: number;
  topEvents?: { id: string; title: string; revenue: number }[];
  topOrganizers?: { id: string; name: string; earnings: number }[];
  charts?: {
    days: number;
    revenueByDay: { date: string; revenue: number; transactions: number }[];
    signupsByDay: { date: string; signups: number }[];
    transactionsByStatus: { status: string; count: number; amount: number }[];
    usersByRole: { role: string; count: number }[];
  };
};

export type PlatformTransaction = {
  id: string;
  eventId: string;
  userId?: string | null;
  amount: number;
  platformFee: number;
  organizerAmount: number;
  paymentStatus: 'pending' | 'paid' | 'failed';
  payhereReference?: string | null;
  isFlagged?: boolean;
  adminNote?: string | null;
  refundRequested?: boolean;
  createdAt: string;
};

export type OrganizerPayout = {
  id: string;
  organizerId: string;
  totalAmount: number;
  status: 'pending' | 'processing' | 'completed';
  method: 'bank_transfer';
  reference?: string | null;
  notes?: string | null;
  organizerName?: string | null;
  createdAt: string;
  completedAt?: string | null;
};

export type OrganizerTeamRole = 'owner' | 'admin' | 'editor' | 'viewer';

export type BankTransferDetails = {
  accountHolderName: string;
  bankName: string;
  bankBranch: string;
  accountNumber: string;
  accountType?: string | null;
  bankAddress?: string | null;
  bankCode?: string | null;
  branchCode?: string | null;
  swiftCode?: string | null;
  /** Optional note for personal accounts collecting on behalf of an org. */
  accountNote?: string | null;
};

export type OrganizerProfile = {
  ownerUserId?: string;
  displayName: string;
  email: string;
  organizationName: string;
  logoUrl?: string | null;
  website?: string | null;
  phone?: string | null;
  businessAddress?: string | null;
  businessRegistrationNo?: string | null;
  businessRegistrationDocUrl?: string | null;
  businessRegistrationDocUploaded?: boolean;
  bankAccountHolderName?: string | null;
  bankName?: string | null;
  bankBranch?: string | null;
  bankAccountNumberLast4?: string | null;
  bankAccountConfigured?: boolean;
  bankAccountType?: string | null;
  bankAddress?: string | null;
  bankCode?: string | null;
  bankBranchCode?: string | null;
  bankSwiftCode?: string | null;
  /** Optional note shown with bank details (e.g. role on a personal account). */
  bankAccountNote?: string | null;
  bankStatementDocUrl?: string | null;
  bankStatementDocUploaded?: boolean;
  /** Organization Terms & Conditions (HTML). */
  termsHtml?: string | null;
  /** Meta (Facebook) Pixel ID applied to all public event pages. */
  metaPixelId?: string | null;
  /** Google Analytics 4 Measurement ID (G-XXXXXXXX) for all public event pages. */
  gaMeasurementId?: string | null;
  /** TikTok Pixel ID for all public event pages. */
  tiktokPixelId?: string | null;
  /** Google Ads tag ID (AW-XXXXXXXX). */
  googleAdsId?: string | null;
  /** Optional Google Ads purchase conversion label (used as AW-ID/label). */
  googleAdsConversionLabel?: string | null;
  /** Custom HTML/JS snippets injected into <head> on all public event pages. */
  customHeadHtml?: string | null;
};

export type OrganizerPaidEventRequirements = {
  needsBusinessDetails: boolean;
  needsBankDetails: boolean;
  /** Soft flag — bank needed before payout/disbursement, not before publish. */
  needsBankDetailsForPayout?: boolean;
  needsOwnPayhereCredentials: boolean;
  needsBillingCard: boolean;
  turnoutDocsOverride?: boolean;
};

export type OrganizerPaidEventReadiness = {
  isReady: boolean;
  /** True when bank details are on file (or admin override) for payouts. */
  payoutReady?: boolean;
  gatewayMode: OrganizerGatewayMode;
  requirements: OrganizerPaidEventRequirements;
  missing: string[];
  setupUrl: string;
  business: {
    businessAddress: string | null;
    businessRegistrationNo: string | null;
    businessRegistrationDocUrl: string | null;
    businessRegistrationDocUploaded: boolean;
  };
  bank: {
    bankAccountHolderName: string | null;
    bankName: string | null;
    bankBranch: string | null;
    bankAccountNumberLast4: string | null;
    bankAccountConfigured: boolean;
    bankAccountType: string | null;
    bankAddress: string | null;
    bankCode: string | null;
    bankBranchCode: string | null;
    bankSwiftCode: string | null;
    bankAccountNote: string | null;
    bankStatementDocUrl: string | null;
    bankStatementDocUploaded: boolean;
  };
};

export type OrganizerTeamMember = {
  id: string;
  memberUserId: string;
  displayName: string;
  email: string;
  role: OrganizerTeamRole;
  createdAt: string | null;
  isOwner?: boolean;
};

export type OrganizerTeamInvite = {
  id: string;
  email: string;
  role: OrganizerTeamRole;
  status: 'pending' | 'accepted' | 'revoked';
  expiresAt: string;
  createdAt: string;
};

export type OrganizerWorkspace = {
  ownerUserId: string;
  role: OrganizerTeamRole;
  isOwner: boolean;
  canManageTeam: boolean;
  canEditEvents: boolean;
};

export type OrganizerGatewayMode = 'turnout' | 'own_payhere';

export type OrganizerOwnGatewayId = 'payhere' | 'webx' | 'directpay';

export type OrganizerInstallmentMode = 'off' | 'turnout' | 'own';

export type OrganizerBillingStatus = 'none' | 'pending' | 'active' | 'failed';

export type OrganizerPaymentSettings = {
  gatewayMode: OrganizerGatewayMode;
  ownGateway: OrganizerOwnGatewayId | null;
  ownPayhereMerchantId: string;
  ownPayhereSecretConfigured: boolean;
  installmentMode: OrganizerInstallmentMode;
  ownKokoEnabled: boolean;
  ownMintpayEnabled: boolean;
  ownKokoMerchantId: string;
  ownKokoSecretConfigured: boolean;
  ownMintpayMerchantId: string;
  ownMintpaySecretConfigured: boolean;
  billing: {
    status: OrganizerBillingStatus;
    cardLast4: string | null;
    cardBrand: string | null;
    setupAt: string | null;
  };
  commissionPct: number;
  isReady: boolean;
  requirements: {
    needsBillingCard: boolean;
    needsOwnPayhereCredentials: boolean;
  };
};

export type OrganizerBillingPreapproveResponse = {
  setupOrderId: string;
  actionUrl: string;
  sandbox: boolean;
  hash: string;
  fields: Record<string, unknown>;
  sdkPayment: Record<string, unknown>;
};

export type AttendeeProfile = {
  displayName: string;
  email: string;
  avatarUrl?: string | null;
  phone?: string | null;
  bio?: string | null;
};

/** Active theme id. Stored JSON may still contain neo-green/midnight/sunset until migrated. */
export type EventThemeId = 'minimal' | 'neo-green' | 'midnight' | 'sunset';

/** Landing page display mode (Apple-style "Display" control) */
export type LandingDisplayMode = 'auto' | 'light' | 'dark';

/** Landing surface treatment (Apple-style "Style" control) */
export type LandingStyle = 'glass' | 'minimal' | 'bold';

/** Input control for an organizer-defined checkout question. */
export type CheckoutFieldType = 'text' | 'textarea' | 'number' | 'select' | 'radio' | 'yesno' | 'file';

export type CheckoutFieldOption = {
  id: string;
  label: string;
  /** Value stored on the attendee answer */
  value: string;
};

/** Organizer-defined fields collected per ticket holder at checkout (e.g. NIC). */
export type CheckoutFieldDefinition = {
  id: string;
  label: string;
  /** Stable key stored on each attendee, e.g. `nic` */
  key: string;
  required: boolean;
  /** Defaults to short text when omitted (back-compat). */
  type?: CheckoutFieldType;
  placeholder?: string;
  /** Choices for select / radio fields. */
  options?: CheckoutFieldOption[];
};

/** Button drop-shadow presets for landing CTAs. */
export type LandingButtonShadow = 'none' | 'soft' | 'medium' | 'strong';

export interface EventCustomization {
  themeId?: EventThemeId;
  /** Event category label (Music, Sports, etc.) — separate from design colours */
  eventCategory?: string;
  primaryColor: string;
  secondaryColor: string;
  fontFamily: string;
  /** Landing display mode: follow theme (auto), force light, or force dark */
  displayMode?: LandingDisplayMode;
  /** Landing surface style: frosted glass, clean minimal, or bold solid */
  landingStyle?: LandingStyle;
  /** When true, public landing/checkout requires a valid access code. */
  privateAccess?: boolean;
  /** Deep colour overrides — when set, win over derived theme surfaces */
  buttonColor?: string;
  headingColor?: string;
  bodyTextColor?: string;
  mutedTextColor?: string;
  pageBackgroundColor?: string;
  /** Section / chrome colours for full landing customization */
  surfaceColor?: string;
  surfaceMutedColor?: string;
  borderColor?: string;
  headerBgColor?: string;
  footerBgColor?: string;
  /** Event-level Meta Pixel override (empty = organization default). */
  metaPixelId?: string | null;
  /** Event-level GA4 Measurement ID override (empty = organization default). */
  gaMeasurementId?: string | null;
  /** Event-level TikTok Pixel override. */
  tiktokPixelId?: string | null;
  /** Event-level Google Ads ID override (AW-…). */
  googleAdsId?: string | null;
  /** Event-level Google Ads purchase conversion label override. */
  googleAdsConversionLabel?: string | null;
  /** Additional custom <head> HTML for this event only (additive to organization). */
  customHeadHtml?: string | null;
  /** Typography role colours (H1 = headingColor; P = bodyTextColor). */
  h2Color?: string;
  h3Color?: string;
  buttonTextColor?: string;
  iconColor?: string;
  linkColor?: string;
  /** Main image / event banner outline. */
  bannerOutlineColor?: string;
  bannerOutlineWidth?: number;
  /** Per-role font keys (fallback to page fontFamily). */
  h1FontFamily?: string;
  h2FontFamily?: string;
  h3FontFamily?: string;
  bodyFontFamily?: string;
  buttonFontFamily?: string;
  /** Deep type scale overrides (px). Existing h1/h2/body/small are DESKTOP sizes. */
  h1FontSize?: number;
  h2FontSize?: number;
  bodyFontSize?: number;
  smallFontSize?: number;
  h1FontSizeMobile?: number;
  h2FontSizeMobile?: number;
  h3FontSize?: number;
  h3FontSizeMobile?: number;
  bodyFontSizeMobile?: number;
  buttonFontSize?: number;
  buttonFontSizeMobile?: number;
  /** Per-element type emphasis (bold / italic / underline). */
  h1Bold?: boolean;
  h1Italic?: boolean;
  h1Underline?: boolean;
  h2Bold?: boolean;
  h2Italic?: boolean;
  h2Underline?: boolean;
  bodyBold?: boolean;
  bodyItalic?: boolean;
  bodyUnderline?: boolean;
  smallBold?: boolean;
  smallItalic?: boolean;
  smallUnderline?: boolean;
  h3Bold?: boolean;
  h3Italic?: boolean;
  h3Underline?: boolean;
  buttonTextBold?: boolean;
  buttonTextItalic?: boolean;
  buttonTextUnderline?: boolean;
  /** Button chrome */
  buttonRadius?: number;
  buttonOutlineWidth?: number;
  buttonOutlineColor?: string;
  buttonShadow?: LandingButtonShadow;
  /** Per-event ticket / attendance policy (HTML). Falls back to platform default when empty. */
  eventPolicyHtml?: string;
  /** When true, the event date/time is "to be announced" (no fixed schedule) */
  scheduleTba?: boolean;
  /** When true, the venue / meeting place is "to be announced" */
  locationTba?: boolean;
  /** Physical venue vs online meeting / stream */
  locationMode?: 'physical' | 'online';
  /** Platform when locationMode is online */
  onlinePlatform?: 'google_meet' | 'zoom' | 'youtube' | 'other';
  /** Meeting / stream URL when locationMode is online */
  onlineUrl?: string;
  heroText: string;
  heroSubtext: string;
  /** Pulse template — poster eyebrow (top-right). */
  pulseEyebrow?: string;
  /** Pulse template — top-right header link label (e.g. Access Club Ctrl). */
  pulseHeaderLinkLabel?: string;
  /** Pulse template — top-right header link URL (external or absolute). */
  pulseHeaderLink?: string;
  /** Literary Evening template — organizer's form for free student passes (https only). */
  studentFormUrl?: string;
  /** Pulse template — giant headline (e.g. TICKETS OPEN NOW.). */
  pulseHeadline?: string;
  /** Pulse template — line under headline. */
  pulseTagline?: string;
  /** Pulse template — venue note when TBA / private. */
  pulseVenueNote?: string;
  /** Pulse template — small city / venue footer line. */
  pulseCityLine?: string;
  /** Pulse template — optional schedule lines under the date. */
  pulseSchedule?: { label: string; time: string }[];
  /** Pulse template — room cards (max 2 used). */
  pulseRooms?: {
    kicker?: string;
    title?: string;
    body?: string;
    tags?: string;
    emphasis?: boolean;
  }[];
  /** Pulse template — footnote under the price table. */
  pulsePriceNote?: string;
  layout: 'standard' | 'centered' | 'split';
  customDomain?: string;
  /** Short path on a shared custom domain (e.g. tmb → tickets.example.com/tmb). */
  customDomainPath?: string;
  dnsProvider?: 'cloudflare' | 'godaddy' | 'namecheap' | 'other';
  dnsRecordType?: 'CNAME' | 'A';
  dnsRecordTarget?: string;
  dnsConfigured?: boolean;
  ticketPdfTemplateId?: 'classic' | 'midnight' | 'sunset';
  ticketPdfPrimaryColor?: string;
  ticketPdfAccentColor?: string;
  ticketPdfBadgeText?: string;
  ticketPdfFooterNote?: string;
  /** Extra questions asked for each ticket holder during checkout */
  checkoutFields?: CheckoutFieldDefinition[];
  /** Max tickets allowed in a single public checkout order (null/omit = no limit). */
  maxTicketsPerOrder?: number | null;
  /** Max tickets one customer (email/phone) may hold for this event (null/omit = no limit). */
  maxTicketsPerCustomer?: number | null;
  /** Extra carousel slides for Arena template (banner is always slide 1). */
  arenaGalleryImages?: string[];
  /** When true, attendees may pay via bank transfer (requires organizer bank details). */
  allowBankTransfer?: boolean;
  /** When false, PayHere/card checkout is disabled for this event. Defaults to true. */
  allowPayhere?: boolean;
  /** Explicit payment method toggles for this event. */
  paymentMethods?: {
    payhere?: boolean;
    bankTransfer?: boolean;
  };
  /**
   * Optional buyer-facing extra fee for this event (tax / service charge).
   * Applied after coupons on the payable subtotal.
   */
  extraFee?: EventExtraFee;
  canvas?: CanvasDesign; // legacy freeform
  sections?: SectionDesign;
}

/** Organizer-configured per-event fee charged to the buyer at checkout. */
export type EventExtraFee = {
  enabled: boolean;
  /** Display label on checkout / emails (e.g. Tax, Service fee). */
  label: string;
  type: 'percent' | 'fixed';
  /** Percent 0–100, or fixed amount in LKR. */
  value: number;
};

export type CanvasElementType =
  | 'text'
  | 'button'
  | 'image'
  | 'badge'
  | 'divider'
  | 'countdown'
  | 'ticketsEmbed';

export type CanvasElement = {
  id: string;
  type: CanvasElementType;
  x: number;
  y: number;
  w: number;
  h: number;
  props: Record<string, any>;
};

export type CanvasDesign = {
  version: 1;
  canvas: { width: number; height: number; background?: string };
  elements: CanvasElement[];
};

export type SectionType =
  | 'hero'
  | 'richText'
  | 'image'
  | 'countdown'
  | 'tickets'
  | 'speakers'
  | 'agenda'
  | 'sponsors'
  | 'button'
  | 'divider';

export type SectionBlock = {
  id: string;
  type: SectionType;
  props: Record<string, any>;
};

export type SectionDesign = {
  version: 1;
  theme: {
    contentBackground: string;
    border: string;
  };
  blocks: SectionBlock[];
};

export interface Event {
  id: string;
  slug: string;
  organizerId: string;
  /** Organization or display name for public landing header/footer */
  organizerName?: string;
  /** Organizer logo URL when set in account settings */
  organizerLogoUrl?: string | null;
  /** Organizer Terms & Conditions HTML for checkout acceptance */
  organizerTermsHtml?: string | null;
  /** Effective Meta Pixel ID (event override, else organization default) */
  metaPixelId?: string | null;
  /** Effective Google Analytics 4 Measurement ID (event override, else organization default) */
  gaMeasurementId?: string | null;
  /** Effective TikTok Pixel ID */
  tiktokPixelId?: string | null;
  /** Effective Google Ads ID (AW-…) */
  googleAdsId?: string | null;
  /** Effective Google Ads purchase conversion label */
  googleAdsConversionLabel?: string | null;
  /** Combined organization + event custom <head> HTML */
  customHeadHtml?: string | null;
  /** Event-only Meta Pixel override (null/empty = use organization default) */
  eventMetaPixelId?: string | null;
  /** Event-only GA4 Measurement ID override (null/empty = use organization default) */
  eventGaMeasurementId?: string | null;
  eventTiktokPixelId?: string | null;
  eventGoogleAdsId?: string | null;
  eventGoogleAdsConversionLabel?: string | null;
  /** Event-only additional custom <head> HTML */
  eventCustomHeadHtml?: string | null;
  /** Organization default Meta Pixel ID */
  organizationMetaPixelId?: string | null;
  /** Organization default GA4 Measurement ID */
  organizationGaMeasurementId?: string | null;
  organizationTiktokPixelId?: string | null;
  organizationGoogleAdsId?: string | null;
  organizationGoogleAdsConversionLabel?: string | null;
  /** Organization default custom <head> HTML */
  organizationCustomHeadHtml?: string | null;
  /** True when this event accepts bank transfer and organizer bank details are complete */
  allowBankTransfer?: boolean;
  /** True when card/online PayHere checkout is enabled for this event */
  allowPayhere?: boolean;
  paymentMethods?: {
    payhere?: boolean;
    bankTransfer?: boolean;
  };
  /** Receiving bank account shown at checkout when bank transfer is enabled */
  bankTransfer?: BankTransferDetails | null;
  title: string;
  description: string;
  date: string;
  location: string;
  bannerUrl: string;
  templateId: string;
  customization: EventCustomization;
  customDomain?: string | null;
  status: 'draft' | 'published' | 'cancelled';
  createdAt: string;
  /** Present on private-access stub payloads until the viewer unlocks. */
  privateAccess?: boolean;
  accessRequired?: boolean;
}

export interface TicketEarlyBird {
  price: number;
  endAt: string | null;
  limit: number;
  sold: number;
  remaining: number;
  active: boolean;
}

export interface TicketBulkOffer {
  qty: number;
  price: number;
}

export interface Ticket {
  id: string;
  eventId: string;
  name: string;
  price: number;
  effectivePrice?: number;
  quantity: number;
  sold: number;
  description?: string;
  earlyBird?: TicketEarlyBird | null;
  bulkOffers?: TicketBulkOffer[];
  /** Free tickets only: an organizer decides before a ticket is issued. */
  requiresApproval?: boolean;
  /** Free tickets only: asked at checkout on top of the event's own checkout fields. */
  checkoutQuestions?: CheckoutFieldDefinition[];
  /** False when the organizer has turned this tier off. Missing means on. */
  isActive?: boolean;
}

export type Speaker = {
  id: string;
  eventId?: string;
  name: string;
  title?: string | null;
  company?: string | null;
  bio?: string | null;
  avatarUrl?: string | null;
  createdAt?: string;
};

export type Session = {
  id: string;
  eventId?: string;
  title: string;
  description?: string | null;
  startsAt: string;
  endsAt: string;
  location?: string | null;
  speakerIds: string[];
  createdAt?: string;
};

/** A file a buyer attached to an answer, as organizers see it. */
export type AttachedFile = { id: string; name: string; size: number; mimeType: string };

export type Attendee = {
  id: string;
  eventId: string;
  ticketId: string;
  ticketName: string;
  fullName: string;
  email: string;
  phone?: string | null;
  customFields?: Record<string, string>;
  /** Files among the answers, by field key. */
  customFiles?: Record<string, AttachedFile>;
  qrToken: string;
  checkedInAt?: string | null;
  createdAt: string;
};

export type RunbookItem = {
  id: string;
  eventId: string;
  title: string;
  priority: 'low' | 'medium' | 'high';
  status: 'open' | 'done';
  dueAt?: string | null;
  createdAt: string;
};

export interface OrderItem {
  ticketId: string;
  name: string;
  quantity: number;
  price: number;
  /** Client-side cart line total when early bird splits apply. */
  lineTotal?: number;
}

export type RegistrationStatus = 'pending' | 'approved' | 'rejected';

export type Registration = {
  id: string;
  eventId: string;
  ticketId: string;
  ticketName: string;
  quantity: number;
  buyerName: string | null;
  buyerEmail: string;
  buyerPhone: string | null;
  approvalStatus: RegistrationStatus;
  attendees: {
    fullName: string;
    email: string;
    phone: string | null;
    answers: { key: string; label: string; answer: string | null; file?: AttachedFile }[];
  }[];
  createdAt: string | null;
  decidedAt: string | null;
  emailSent: boolean;
  smsSent: boolean;
};

export interface Order {
  id: string;
  eventId: string;
  eventTitle?: string | null;
  eventSlug?: string | null;
  buyerId?: string;
  buyerName?: string | null;
  buyerPhone?: string | null;
  buyerEmail: string;
  tickets: OrderItem[];
  ticketCount?: number;
  ticketSummary?: string | null;
  totalAmount: number;
  status: 'pending' | 'paid' | 'failed';
  /** Set on orders for a ticket that needs the organizer's approval. */
  approvalStatus?: RegistrationStatus | null;
  paymentMethod?: 'free' | 'payhere' | 'bank_transfer' | 'manual' | 'complimentary' | 'manual_cash' | 'manual_bank' | 'manual_card' | 'manual_other' | string;
  bankTransferSlipUrl?: string | null;
  bankTransferSlipUploadedAt?: string | null;
  bankTransferConfirmedAt?: string | null;
  bankTransfer?: BankTransferDetails | null;
  couponCode?: string | null;
  discountAmount?: number;
  extraFeeAmount?: number;
  extraFeeLabel?: string | null;
  stripeSessionId?: string;
  createdAt: string;
  /** `attendee` when opened via a ticket-holder email link (only their pass(es)). */
  viewScope?: 'order' | 'attendee';
  attendees?: {
    id: string;
    ticketId: string;
    ticketName?: string;
    fullName: string;
    email: string;
    phone?: string | null;
    customFields?: Record<string, string>;
    qrToken: string;
    checkedInAt?: string | null;
  }[];
  event?: {
    id: string;
    slug: string;
    title: string;
    date: string;
    location: string;
    bannerUrl: string;
    organizerEmail?: string;
    organizerName?: string;
  } | null;
}
