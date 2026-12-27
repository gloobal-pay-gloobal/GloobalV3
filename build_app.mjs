#!/usr/bin/env node
/**
 * build_app.mjs — Concatenates organized source files back into GloobalApp.jsx
 * 
 * The individual files under backend/ and frontend/ are the source of truth.
 * This script combines them (in the correct dependency order) into a single
 * file that Vite can consume, replicating the original bundled monolith's
 * shared-scope evaluation.
 * 
 * Import statements are collected from all modules, deduplicated, and placed
 * at the top. Export statements are stripped and a single default export is
 * appended at the bottom.
 * 
 * Run: node build_app.mjs [rootDir]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.argv[2] || ".";

const BACKEND_MODULES = [
  "domain/shared/ids.js",
  "domain/ledger/entities/LedgerRecord.js",
  "domain/ledger/LedgerStore.js",
  "domain/ledger/ledgerErrors.js",
  "domain/shared/ChainStore.js",
  "domain/ledger/entities/JournalEntry.js",
  "domain/shared/Money.js",
  "domain/events/DomainEvents.js",
  "domain/ledger/LedgerEngine.js",
  "domain/accounts/entities/LedgerAccount.js",
  "domain/accounts/entities/UserAccount.js",
  "domain/accounts/entities/ReserveAccount.js",
  "domain/accounts/AccountRegistry.js",
  // Gloobal Coin's ledger side. After the accounts it posts against, before
  // FinancialCore, which constructs it.
  "domain/liquidity/entities/LiquidityPool.js",
  "domain/liquidity/LiquidityService.js",
  "domain/essentials/EssentialsPoolService.js",
  "domain/essentials/entities/EssentialsWallet.js",
  "domain/ledger/entities/LedgerEntryLine.js",
  "domain/essentials/EssentialsService.js",
  "domain/creatorShare/entities/CreatorShareRecord.js",
  "domain/creatorShare/CreatorShareService.js",
  "domain/paylater/entities/PayLaterRecord.js",
  "domain/paylater/PayLaterService.js",
  "domain/risk/riskCodes.js",
  "domain/risk/RiskEngine.js",
  "domain/settlement/entities/SettlementState.js",
  "domain/settlement/entities/SettlementBatch.js",
  "domain/settlement/SettlementEngine.js",
  "domain/receipts/entities/Receipt.js",
  "utils/idGenerators.js",
  "data/countries.js",
  "domain/shared/financialConstants.js",
  "utils/currency.js",
  "data/currencies.js",
  "data/essentialsBaseline.js",
  "utils/format.js",
  "domain/receipts/ReceiptService.js",
  "domain/provenance/entities/LocationObservation.js",
  "domain/provenance/LocationResolver.js",
  "domain/provenance/ProvenanceStore.js",
  "domain/provenance/ProvenanceService.js",
  "domain/disputes/disputeCodes.js",
  "domain/disputes/DisputeStore.js",
  "domain/disputes/DisputeService.js",
  "domain/transactions/TransactionEventOutbox.js",
  "domain/transactions/TransactionOrchestrator.js",
  "domain/events/EventBus.js",
  "domain/diagnostics/Logger.js",
  "domain/FinancialCore.js",
  "domain/capabilities/CapabilityState.js",
  "utils/color.js",
  "data/mockData.js",
  "data/coverage.js",
  "data/ghScoreCategories.js",
  "data/banks.js",
  "utils/particles.js",
  // The static Gloobal QR pay link: build, strict parse, deep-link read.
  "utils/gloobalPayLink.js",
  "utils/creatorShare.js",
  "utils/date.js",
  "utils/demoGenerators.js",
  "utils/requestId.js",
  "services/share/clipboard.js",
  "services/share/webShare.js",
  "services/storage/coverageStorage.js",
  // The phone's saved copy of the account's own read-only views (IndexedDB).
  // Before httpClient, which saves to it and reads from it.
  "services/storage/localCopy.js",
  // Real backend (Express + MongoDB Atlas on Render). httpClient defines
  // the transport the rest build on, so it goes first.
  "services/api/httpClient.js",
  "services/api/rateLimiter.js",
  "services/api/sessionStore.js",
  "services/api/appVersion.js",
  "services/api/gloobalApi.js",
  "core/transaction/transactionSnapshot.js",
  "domain/diagnostics/HealthMonitor.js",
  "domain/diagnostics/DiagnosticsService.js",
  "domain/replay/LedgerReplay.js",
  "domain/resilience/IdempotencyGuard.js",
  "domain/resilience/OfflineQueue.js",
  "domain/resilience/FaultInjector.js",
  "domain/resilience/RetryPolicy.js",
  "domain/simulation/FinancialSimulator.js",
];

const FRONTEND_MODULES = [
  "constants/theme.js",
  // The biometric gate. Every guarded action calls into it, from the
  // registration screens through to Send Money, so it is defined before
  // any of them. It builds on the backend's session store and API client
  // (both already emitted above, from BACKEND_MODULES).
  "hooks/useBiometric.js",
  // The single source of truth for the current Gloobal ID. Every screen
  // that displays one reads it through this, so it is defined ahead of all
  // of them.
  "hooks/useCurrentSymbolId.js",
  // Early: it wraps the full-screen views, so it must be defined before
  // anything that renders one.
  "components/common/ScreenErrorBoundary.jsx",
  "adapters/ledger/LedgerProvider.jsx",
  "components/buttons/index.jsx",
  // The shared back / history navigation controls. Emitted right after the
  // other buttons and before every screen that renders one.
  "components/buttons/navButtons.jsx",
  "components/cards/flags.jsx",
  "components/common/backgrounds.jsx",
  "components/common/brand.jsx",
  "components/common/globeIcons.jsx",
  "components/common/coloredId.jsx",
  "components/common/icons.jsx",
  "components/common/balanceMask.jsx",
  "components/common/unlockMark.jsx",
  // Asking people to install the app. Reads gloobalSessionFingerprint out of
  // backend/services/api/sessionStore.js (emitted with the backend, well
  // ahead of here) so "dismissed" means dismissed for this sign-in, and is
  // rendered by both the Dashboard and Profile — hence ahead of every screen.
  "components/common/installPrompt.jsx",
  // "Offline · saved at 10:42" when a screen is showing the phone's saved copy.
  "components/common/savedCopyBanner.jsx",
  // The pull-to-refresh wrapper. Needs the theme (emitted first) and is
  // rendered by the Dashboard, so it sits ahead of every screen.
  "components/common/PullToRefresh.jsx",
  "components/dialogs/registerLogin.jsx",
  // The dial's synthesised mechanical feedback. Emitted before the dial that
  // calls it — the functions hoist, but DIAL_SOUND_VOICES and DIAL_DETENT_DEG
  // beside them are `var` initialisers that do not.
  "components/common/dialSound.js",
  // After dialSound.js on purpose: it reads dialAudio(), dialNoiseBuffer and
  // dialSoundEnabled() out of it, and in a concatenated bundle that means
  // "defined earlier in the file".
  "components/common/rewardFx.jsx",
  "components/inputs/dialPads.jsx",
  "components/inputs/pinPanel.jsx",
  "components/inputs/amountPad.jsx",
  "components/payments/PayOptionsSheet.jsx",
  "components/payments/PayPinModal.jsx",
  "components/inputs/codeInputs.jsx",
  "adapters/ledger/useLedgerProjections.js",
  "adapters/ledger/useTransactionActions.js",
  "adapters/ledger/useProvenanceAndDisputes.js",
  "hooks/useBackClose.js",
  // Location as a precondition of paying. Needs the provenance layer's
  // LocationObservation/captureBrowserGeo (already emitted from
  // BACKEND_MODULES) and is consulted by App.jsx's payment handlers.
  "hooks/usePaymentLocation.js",
  // The same check, read on the Send screen before Pay is pressed (0189).
  "hooks/usePaymentLocationStatus.js",
  // Payment notifications: the ask (after the first payment, never before),
  // the per-transaction dedupe, and the sending. Needs G_LOGO_DATA_URI from
  // data/mockData.js, already emitted above.
  "hooks/usePaymentNotifications.js",
  "features/creator/paymentChime.js",
  // Web Push: the same notifications, but to a device whose app is closed.
  // Directly after usePaymentNotifications because it reuses that file's
  // permission state (the once-only ask, `Notification.permission`) rather
  // than prompting a second time, and because both are called from the
  // same payment handlers in App.jsx.
  "hooks/useWebPush.js",
  "hooks/useAmbientFlags.js",
  // GEU as a display lens — the formatter and the stored preference.
  // Ahead of every card that reads a figure through it (misc.jsx's
  // spending chart, the toggle below) because its constants are `var`s,
  // and a var initialiser does not hoist its value the way a function
  // declaration does.
  "features/geuLens/geuLens.js",
  // The drawing half of the same rule: one figure, both its names, the
  // trailing one at 75%. Immediately after the module whose parts and
  // sizing functions it calls, and ahead of every screen that draws a
  // figure through it.
  "features/geuLens/GeuFigure.jsx",
  "components/cards/misc.jsx",
  // One tile everywhere: the icon in the box, the name under it.
  "components/common/iconTile.jsx",
  // The app logo in its five colours, and the two-hour turn between them.
  "components/common/appLogo.jsx",
  // Crop a photo before it uploads: one host, any picker can ask.
  "components/common/photoCropper.jsx",
  // A shop's creator name with its dot in colour (history, receipts).
  "components/common/creatorHandleText.jsx",
  "components/cards/geuLensToggle.jsx",
  "components/cards/notificationCard.jsx",
  // The same card, slid over the app when a payment arrives while it is
  // open. Listed after the card it renders — both are function
  // declarations so order is not load-bearing, but reading order is.
  "components/charts/ghRing.jsx",
  "components/common/flipIcons.jsx",
  // The round profile photo with its Gloobal-logo fallback, and the signed-in
  // cache of counterparties' photos read from the server. Ahead of the scan
  // card (App.jsx), the receipt and the receipt image, which all draw one.
  "components/common/profileAvatar.jsx",
  // The static receive QR card. Needs gloobalPayLink.js (backend) and
  // G_LOGO_DATA_URI; ahead of Dashboard, which will show it.
  // The animal pictures for the receive QR, and the layout rules that keep
  // each one scannable. Plain JS; ahead of the card, which draws them.
  // Shares a link so it arrives as a link — used by every Share button.
  "components/common/shareLink.js",
  "components/common/gloobalAnimalQr.js",
  // Pay nearby by sound: the signal, then its two buttons (Play on the QR
  // card, Listen on the Scan screen).
  "features/nearby/soundPay.js",
  "features/nearby/soundPayUi.jsx",
  "components/common/gloobalReceiveQrCard.jsx",
  // The four action tiles' own motion: send flies off, receive drops in,
  // scan sweeps, bank settles. Sits outside the flip rather than replacing
  // it, so the two compose.
  "components/common/actionTileMotion.jsx",
  "components/common/misc.jsx",
  // What a receipt says about currency — the payment's conversion and the
  // Creator Share's — read one way by the screen, the picture and the PDF.
  // Ahead of all three.
  "features/receipts/receiptCurrency.js",
  // The audit report: one transaction, as a PDF. Ahead of ReceiptModal,
  // which is the only thing that opens one.
  "features/receipts/auditReport.js",
  // A Gloobal Coin buy or sell, as a receipt. Ahead of ReceiptModal, which
  // renders it, and ahead of the Coin screen, which opens it.
  "features/receipts/coinReceipt.js",
  // The shareable receipt image (PNG), branding drawn inside it. Ahead of
  // ReceiptModal, which shares it.
  "features/receipts/receiptImage.js",
  "components/dialogs/ReceiptModal.jsx",
  // The screen between "verified" and the receipt. Renders the
  // transactionStatus SendMoney was already tracking and nothing drew.
  "components/dialogs/PaymentProcessing.jsx",
  // After a payment: one question, then scratch to see the Creator Share.
  // Ahead of SendMoney, which shows it before the receipt.
  "components/dialogs/PaymentUnlock.jsx",
  // The two explain-this-screen sheets opened from the registration
  // screens' top-right corner. Needs hooks/useBackClose.js (above) and is
  // rendered from App.jsx (below).
  "components/dialogs/helpSheets.jsx",
  // The blocking screen shown when a payment stops for want of a location.
  // The location note on the Send screen and the steps it shares with the modal.
  "components/dialogs/payLocation.jsx",
  // What Near me / My location says when there is no location: phone's
  // location off vs blocked for GLOOBAL. Needs HelpSheet (above).
  "components/common/locationHelp.jsx",
  "components/dialogs/LocationRequiredModal.jsx",
  // The in-app notification list, read from the server. Rendered from the
  // Dashboard (below).
  "components/dialogs/NotificationsSheet.jsx",
  "features/assets/AddedAssets.jsx",
  "features/assets/AssetsScreen.jsx",
  "features/essentials/EssentialsScreen.jsx",
  // People looked after by a helper: the list, adding someone, and their
  // account as the helper sees it (opened from My Essentials).
  "features/care/CarePeopleScreen.jsx",
  "features/care/CareHelperPanel.jsx",
  "features/bank/bankOpen.jsx",
  "features/bank/bankMoney.jsx",
  "features/history/TransactionRow.jsx",
  "features/history/historyUtils.js",
  // The one newest-first rule every transaction list sorts by. Function
  // declarations only, so its position is not load-order sensitive.
  "features/history/transactionOrder.js",
  // Which receipt a row opens — the one answer every transaction list uses.
  // Function declarations only, so its position is not load-order sensitive;
  // it is listed here, beside the lists that call it, rather than next to the
  // two builders it chooses between.
  "features/history/rowReceipt.js",
  "features/history/TransactionHistoryScreen.jsx",
  // My Choices. Catalogue first (pure data and derivations), then the
  // store that feeds every screen, then the sheets, then the two screens —
  // CategoryScreen before ChoicesScreen because the grid renders it.
  // Function declarations hoist across the bundle so the order is not load
  // -bearing for the components; it is here so the file reads in the
  // direction the dependencies run.
  "features/choices/choicesIcons.js",
  "features/choices/choicesCatalog.js",
  "features/choices/choicesStore.js",
  "features/choices/ChoiceSheets.jsx",
  "features/choices/ChoiceLinks.jsx",
  "features/choices/CategoryScreen.jsx",
  "features/choices/ChoicesScreen.jsx",
  "features/paylater/PayLaterLedger.jsx",
  "features/paylater/PayLaterLive.jsx",
  "features/paylater/PayLaterScreen.jsx",
  "screens/Banks/AddBankScreen.jsx",
  // The Gloobal Bank / Gloobal Coin / About Us screens, and the pieces
  // the first two share. All three used to be conditional blocks inside
  // DashboardScreen's return; they are still opened from there, so they
  // are emitted ahead of it.
  "components/cards/GloobalTaglineCard.jsx",
  "screens/Banks/GloobalBankScreen.jsx",
  "screens/About/AboutUsScreen.jsx",
  // Who built GLOOBAL so far: the card on the Accounts tab and its screen.
  "screens/About/ContributorsScreen.jsx",
  // The account's identity page, with the crossings pressed on it. Emitted
  // before the Dashboard, which hosts it. Reads ProfileAvatar,
  // ColoredGloobalId, GloobalWordmark and COUNTRY_BY_ISO — all emitted
  // earlier, all function declarations or module-level consts.
  "features/identity/PersonalDetailsScreen.jsx",
  // The live photo: camera only, spoken numbers, a head-move combo. Uses
  // fitProfilePhotoForUpload (PayPinModal.jsx) and GloobalApi.setLivePhoto.
  "features/identity/liveFaceCheck.jsx",
  "features/entry/entrySteps.jsx",
  "features/identity/passportStamps.jsx",
  "features/identity/passkeyRow.jsx",
  "features/complaints/complaints.jsx",
  // The Creator side's own name, mark and address. Emitted before the
  // Dashboard, which both hosts the setup screen and calls
  // creatorHandleLabel() to decide what to show for a creator who skipped
  // it. Reads ProfileToggle (components/cards/misc.jsx), NavBackButton and
  // fitProfilePhotoForUpload (components/payments/PayPinModal.jsx), all
  // emitted earlier.
  // Gloobal's own multi-script keyboard, for typing a creator name on a
  // phone whose keyboard cannot write that alphabet. Emitted BEFORE the
  // setup screen and everything else that takes a creator name, since all
  // three of those name boxes mount it.
  //
  // Its NAME_SCRIPT_TESTS is a `var` initialiser — an IIFE run at load —
  // so order is load-bearing here rather than merely tidy.
  "features/creator/nameKeyboard.jsx",
  // Opening hours: the shared Open/Closed logic, then its editor.
  "features/creator/openHours.js",
  "features/creator/openHoursEditor.jsx",
  // The first-flip splash the setup flow opens on (0199).
  "features/creator/shopSetupSplash.jsx",
  "features/creator/CreatorSetupScreen.jsx",
  "features/creator/creatorShops.jsx",
  "features/creator/nameMarket.jsx",
  "features/creator/nameClaims.jsx",
  // Help & Support: answers, and chats with the Support desk (0216).
  "features/support/askEngine.js",
  "features/support/askGloobal.jsx",
  "features/support/helpSupport.jsx",
  // Which businesses this account pinned. Plain functions and two `var`
  // initialisers — and PAY_PINS_VISIBLE is read by the strip in
  // businessMark.jsx below, so it has to come first. (Only at render
  // time, so the order is not strictly load-bearing today; it is written
  // this way so it never becomes load-bearing by accident.)
  "features/creator/payPins.js",
  // What a business looks like in a list: its own logo where it has one,
  // and a mark generated from its own name where it does not. Also the
  // pinned strip on Pay & Services, drawn from the same marks.
  // How one shop looks: a theme and the dials behind it, resolved into the
  // values CreatorPage draws with. Plain functions and `var` tables, ahead
  // of every screen that reads them.
  "features/creator/shopTheme.js",
  "features/creator/businessMark.jsx",
  // The screen behind a creator's name: their list, the basket, and the
  // owner's second tab. After businessMark.jsx, whose ink and initials it
  // uses to draw a creator who has uploaded no logo.
  // A creator's address in parts, with GPS detect and PIN lookup. Before
  // CreatorPage (Directions) and CreatorSetupScreen (the fields).
  "features/creator/creatorAddress.jsx",
  // A shop's public, anonymous reviews — opened from Feedback on the page.
  "features/creator/ShopReviews.jsx",
  // Full-screen item photos with swipe, zoom, Download and Share.
  "features/creator/shopPhotoViewer.jsx",
  // The A4 "Scan to pay" poster, PDF or image.
  "features/creator/shopPoster.jsx",
  // The owner's private "this week" sheet.
  "features/creator/ShopInsights.jsx",
  "features/creator/CreatorPage.jsx",
  "features/creator/CreatorShareOverview.jsx",
  "features/creator/shareSides.jsx",
  "features/rent/rentLink.jsx",
  "features/rent/rentProfile.jsx",
  "features/rent/RentScreen.jsx",
  "features/autopay/AutopayScreen.jsx",
  // Gloobal बाज़ार on Pay & Services: famous categories and Near me.
  "features/bazaar/gloobalMap.jsx",
  "features/bazaar/bazaarMap.jsx",
  // बाज़ार · Used: neighbours selling second-hand things; opened from
  // BazaarSection, so it must come before it only for reading order.
  "features/viewpass/viewPass.jsx",
  "features/tools/signInWithGloobal.jsx",
  "features/offline/offlinePay.jsx",
  "features/badges/badges.jsx",
  "features/used/used.jsx",
  "features/mydata/myData.jsx",
  // बाज़ार · Needed nearby: what people are asking for (the demand side);
  // uses Used's small pieces, so it comes after it.
  "features/needs/needs.jsx",
  "features/bazaar/bazaar.jsx",
  // Where an owner changes how their shop looks. After CreatorPage only
  // for reading order; both are function declarations.
  // One picker for the three pictures a shop has — cover, mark, product —
  // all of which go to routes that validate them identically. Before the
  // editor that uses it.
  "features/creator/shopPhotoPicker.jsx",
  // Finding a creator by their exact name, wherever that has to happen —
  // the supplier sheet today, and the Pay & Services search it was lifted
  // from. Replaced a window.prompt.
  // Sold and bought, on one screen. Reads GeuFigure (so a history figure
  // carries both of its names like every other), NavBackButton and
  // GloobalApi — all emitted earlier.
  // The colour behind a scanned code, derived from the code itself. Pure
  // functions over a `var` table, read by App.jsx at the very end of the
  // build — so anywhere before App.jsx is early enough.
  "features/scan/scanBackdrop.js",
  // The creator's message strip, in eight styles. Reads scanRibbonInk and
  // scanBackdropCss from the file above, so it comes after it.
  "features/scan/scanNoteStrip.jsx",
  "features/creator/CreatorLedger.jsx",
  "features/creator/CreatorFinder.jsx",
  "features/creator/ShopThemeEditor.jsx",
  // The dashboard's paste-anybody box, with the globe into Coverage.
  "features/payee/quickPayBar.jsx",
  "features/hooman/HoomanScoreFlow.jsx",
  "screens/Dashboard/Dashboard.jsx",
  "screens/SendMoney/SendMoney.jsx",
  // The people list behind Send's contacts icon (27 Dec 2026).
  "screens/SendMoney/peopleSheet.jsx",
  // Giving to a Hooman Project, and the list of who has. Emitted before the
  // Coverage screen, which renders all three of its exports. Nothing in it
  // moves money — see server/models/Contribution.js for why that matters.
  "features/projects/ProjectContributions.jsx",
  // What the money buys, line by line, each line one kind of cost; the
  // site pin; and GLOOBAL's choice of Bazaar seller on the reviewer desk
  // (server/lib/projectSuppliers.js).
  "features/projects/ProjectPlan.jsx",
  // Applying for GLOOBAL funding: status chips, the applicant's panel, the
  // reviewer desk (server/lib/projectReview.js).
  "features/projects/projectReview.jsx",
  // Talk it through with Hooman Intelligence, then apply
  // (server/lib/projectTalk.js); its analysis on the reviewer desk too.
  "features/projects/ProjectTalk.jsx",
  "features/coverage/worldDots.js",
  "features/coverage/coverageCharts.jsx",
  "features/coverage/CoverageDashboard.jsx",
  "features/coverage/OurNumbers.jsx",
  // GLOOBAL Coverage → Liquidity: the total GLOOBAL bank, who holds the
  // most, and where you stand (server/lib/liquidityBoard.js).
  "features/coverage/LiquidityBoard.jsx",
  "screens/Coverage/GloobalCoverageScreen.jsx",
  "adapters/diagnostics/useDiagnostics.js",
  "screens/DevTools/DiagnosticsScreen.jsx",
  "screens/DevTools/DisputeCasesSection.jsx",
  "components/common/qrScanner.jsx",
  // The scan screen GLOOBAL and Helloo both draw (Helloo is built on this
  // bundle). Uses QrCameraScanner above.
  "features/scan/GloobalScanScreen.jsx",
  "components/common/appMap.jsx",
  "components/common/themeSwitch.jsx",
  "App.jsx",
  "components/common/launchSplash.jsx",
  "__artifactEntry.jsx",
];

/**
 * Processes a module file's content:
 * - Extracts import lines (single and multi-line) into the imports set
 * - Strips import lines and export blocks from the body
 * - Returns the cleaned body
 */
function processModule(content, allImportLines) {
  const lines = content.split("\n");
  const bodyLines = [];
  let i = 0;
  
  while (i < lines.length) {
    const line = lines[i];
    
    // Single-line import: import ... from "...";
    if (/^import\s+/.test(line) && line.includes("from") && line.trimEnd().endsWith(";")) {
      allImportLines.add(line);
      i++;
      continue;
    }
    
    // Multi-line import: import { ... starts on this line, } from "..." on a later line
    if (/^import\s+/.test(line) && !line.trimEnd().endsWith(";")) {
      let importBlock = line;
      i++;
      while (i < lines.length) {
        importBlock += "\n" + lines[i];
        if (lines[i].startsWith("} from ")) {
          i++;
          break;
        }
        i++;
      }
      allImportLines.add(importBlock);
      continue;
    }
    
    // Skip export blocks at end of module
    if (/^export\s*\{/.test(line)) {
      // Skip until closing };
      while (i < lines.length && !lines[i].includes("};")) {
        i++;
      }
      i++; // skip the closing line too
      continue;
    }
    
    bodyLines.push(line);
    i++;
  }
  
  return bodyLines.join("\n");
}

// ── Process all modules ──
const allImportLines = new Set();
let combinedBody = "";

// Backend modules
for (const mod of BACKEND_MODULES) {
  const filePath = join(ROOT, "backend", mod);
  try {
    const content = readFileSync(filePath, "utf8");
    const body = processModule(content, allImportLines);
    combinedBody += body + "\n\n";
  } catch (e) {
    console.error("Missing backend module:", filePath, e.message);
    process.exit(1);
  }
}

// Frontend modules
for (const mod of FRONTEND_MODULES) {
  const filePath = join(ROOT, "frontend", mod);
  try {
    const content = readFileSync(filePath, "utf8");
    const body = processModule(content, allImportLines);
    combinedBody += body + "\n\n";
  } catch (e) {
    console.error("Missing frontend module:", filePath, e.message);
    process.exit(1);
  }
}

// ── Assemble final output ──
let output = "// Auto-generated from organized sources by build_app.mjs\n";
output += "// Source of truth: backend/ and frontend/ directories\n\n";

// Add consolidated imports
for (const imp of allImportLines) {
  output += imp + "\n";
}
output += "\n";

// Add all module bodies
output += combinedBody;

// Add the final export
output += `
export {
  GloobalArtifactRoot as default
};
`;

writeFileSync(join(ROOT, "gloobal-essentials-preview", "src", "GloobalApp.jsx"), output);
console.log("Built gloobal-essentials-preview/src/GloobalApp.jsx from organized sources");
console.log(`  Consolidated ${allImportLines.size} unique import statements`);
