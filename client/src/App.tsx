import { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { CityProvider } from './context/CityContext';
import { CartProvider } from './context/CartContext';
import { CustomerLayout } from './components/layout/CustomerLayout';
import { RequireAuth, RequireRole, ScrollToTop } from './components/auth/RouteGuards';
import { RouteSeoManager } from './components/seo/RouteSeoManager';
import { HomePage } from './pages/customer/HomePage';

// Lazy-loaded Customer Screens (route-level code splitting)
const ExplorePage = lazy(() => import('./pages/customer/ExplorePage').then((m) => ({ default: m.ExplorePage })));
const CategoriesPage = lazy(() => import('./pages/customer/CategoriesPage').then((m) => ({ default: m.CategoriesPage })));
const SearchResultsPage = lazy(() => import('./pages/customer/SearchResultsPage').then((m) => ({ default: m.SearchResultsPage })));
const MapViewPage = lazy(() => import('./pages/customer/MapViewPage').then((m) => ({ default: m.MapViewPage })));
const EventDetailsPage = lazy(() => import('./pages/customer/EventDetailsPage').then((m) => ({ default: m.EventDetailsPage })));
const SeatSelectionPage = lazy(() => import('./pages/customer/SeatSelectionPage').then((m) => ({ default: m.SeatSelectionPage })));
const TicketSelectionPage = lazy(() => import('./pages/customer/TicketSelectionPage').then((m) => ({ default: m.TicketSelectionPage })));
const CartPage = lazy(() => import('./pages/customer/CartPage').then((m) => ({ default: m.CartPage })));
const CheckoutPage = lazy(() => import('./pages/customer/CheckoutPage').then((m) => ({ default: m.CheckoutPage })));
const PaymentPage = lazy(() => import('./pages/customer/PaymentPage').then((m) => ({ default: m.PaymentPage })));
const BookingConfirmationPage = lazy(() => import('./pages/customer/BookingConfirmationPage').then((m) => ({ default: m.BookingConfirmationPage })));
const DigitalTicketPage = lazy(() => import('./pages/customer/DigitalTicketPage').then((m) => ({ default: m.DigitalTicketPage })));
const LoginPage = lazy(() => import('./pages/customer/LoginPage').then((m) => ({ default: m.LoginPage })));
const RegisterOnboardingPage = lazy(() => import('./pages/customer/RegisterOnboardingPage').then((m) => ({ default: m.RegisterOnboardingPage })));
const MyBookingsPage = lazy(() => import('./pages/customer/MyBookingsPage').then((m) => ({ default: m.MyBookingsPage })));
const WishlistPage = lazy(() => import('./pages/customer/WishlistPage').then((m) => ({ default: m.WishlistPage })));
const UserProfilePage = lazy(() => import('./pages/customer/UserProfilePage').then((m) => ({ default: m.UserProfilePage })));
const NotificationsPage = lazy(() => import('./pages/customer/NotificationsPage').then((m) => ({ default: m.NotificationsPage })));
const ReviewsRatingsPage = lazy(() => import('./pages/customer/ReviewsRatingsPage').then((m) => ({ default: m.ReviewsRatingsPage })));
const OrganizerPublicPage = lazy(() => import('./pages/customer/OrganizerPublicPage').then((m) => ({ default: m.OrganizerPublicPage })));

// Lazy-loaded Organizer Portal Screens (21-27)
const OrganizerVerificationPage = lazy(() => import('./pages/organizer/OrganizerVerificationPage').then((m) => ({ default: m.OrganizerVerificationPage })));
const OrganizerDashboardPage = lazy(() => import('./pages/organizer/OrganizerDashboardPage').then((m) => ({ default: m.OrganizerDashboardPage })));
const CreateEventWizardPage = lazy(() => import('./pages/organizer/CreateEventWizardPage').then((m) => ({ default: m.CreateEventWizardPage })));
const TicketPricingPage = lazy(() => import('./pages/organizer/TicketPricingPage').then((m) => ({ default: m.TicketPricingPage })));
const BookingsAttendeesPage = lazy(() => import('./pages/organizer/BookingsAttendeesPage').then((m) => ({ default: m.BookingsAttendeesPage })));
const QrScannerPage = lazy(() => import('./pages/organizer/QrScannerPage').then((m) => ({ default: m.QrScannerPage })));
const RefundsPayoutsPage = lazy(() => import('./pages/organizer/RefundsPayoutsPage').then((m) => ({ default: m.RefundsPayoutsPage })));
const SellOutStudioPage = lazy(() => import('./pages/organizer/SellOutStudioPage').then((m) => ({ default: m.SellOutStudioPage })));
const AiContentStudioPage = lazy(() => import('./pages/organizer/AiContentStudioPage').then((m) => ({ default: m.AiContentStudioPage })));
const AiPricingAdvisorPage = lazy(() => import('./pages/organizer/AiPricingAdvisorPage').then((m) => ({ default: m.AiPricingAdvisorPage })));
const AiAudienceInsightsPage = lazy(() => import('./pages/organizer/AiAudienceInsightsPage').then((m) => ({ default: m.AiAudienceInsightsPage })));
const AiRevenuePredictorPage = lazy(() => import('./pages/organizer/AiRevenuePredictorPage').then((m) => ({ default: m.AiRevenuePredictorPage })));
const AiMarketingAssistantPage = lazy(() => import('./pages/organizer/AiMarketingAssistantPage').then((m) => ({ default: m.AiMarketingAssistantPage })));
const AiPerformanceAnalyzerPage = lazy(() => import('./pages/organizer/AiPerformanceAnalyzerPage').then((m) => ({ default: m.AiPerformanceAnalyzerPage })));
const AiCopilotPage = lazy(() => import('./pages/organizer/AiCopilotPage').then((m) => ({ default: m.AiCopilotPage })));
const ForOrganizersPage = lazy(() => import('./pages/organizer/ForOrganizersPage').then((m) => ({ default: m.ForOrganizersPage })));
const GroupListPage = lazy(() => import('./pages/customer/GroupListPage').then((m) => ({ default: m.GroupListPage })));
const GroupGhuruPage = lazy(() => import('./pages/customer/GroupGhuruPage').then((m) => ({ default: m.GroupGhuruPage })));
const PlanMyWeekendPage = lazy(() => import('./pages/customer/PlanMyWeekendPage').then((m) => ({ default: m.PlanMyWeekendPage })));

// Lazy-loaded Legal & Trust Pages
const AboutPage = lazy(() => import('./pages/legal/TrustPages').then((m) => ({ default: m.AboutPage })));
const ContactPage = lazy(() => import('./pages/legal/TrustPages').then((m) => ({ default: m.ContactPage })));
const HelpFaqPage = lazy(() => import('./pages/legal/TrustPages').then((m) => ({ default: m.HelpFaqPage })));
const PrivacyPage = lazy(() => import('./pages/legal/TrustPages').then((m) => ({ default: m.PrivacyPage })));
const RefundPolicyPage = lazy(() => import('./pages/legal/TrustPages').then((m) => ({ default: m.RefundPolicyPage })));
const TermsPage = lazy(() => import('./pages/legal/TrustPages').then((m) => ({ default: m.TermsPage })));

// Lazy-loaded Admin Portal Screens (28-37)
const AdminLoginPage = lazy(() => import('./pages/admin/AdminLoginPage').then((m) => ({ default: m.AdminLoginPage })));
const AdminDashboardPage = lazy(() => import('./pages/admin/AdminDashboardPage').then((m) => ({ default: m.AdminDashboardPage })));
const EventApprovalQueuePage = lazy(() => import('./pages/admin/EventApprovalQueuePage').then((m) => ({ default: m.EventApprovalQueuePage })));
const EventModerationPage = lazy(() => import('./pages/admin/EventModerationPage').then((m) => ({ default: m.EventModerationPage })));
const UserManagementPage = lazy(() => import('./pages/admin/UserManagementPage').then((m) => ({ default: m.UserManagementPage })));
const OrganizerManagementPage = lazy(() => import('./pages/admin/OrganizerManagementPage').then((m) => ({ default: m.OrganizerManagementPage })));
const PaymentsMonitoringPage = lazy(() => import('./pages/admin/PaymentsMonitoringPage').then((m) => ({ default: m.PaymentsMonitoringPage })));
const RefundManagementPage = lazy(() => import('./pages/admin/RefundManagementPage').then((m) => ({ default: m.RefundManagementPage })));
const ReportsAnalyticsPage = lazy(() => import('./pages/admin/ReportsAnalyticsPage').then((m) => ({ default: m.ReportsAnalyticsPage })));
const ReportsBuilderPage = lazy(() => import('./pages/admin/ReportsBuilderPage').then((m) => ({ default: m.ReportsBuilderPage })));
const PlatformSettingsPage = lazy(() => import('./pages/admin/PlatformSettingsPage').then((m) => ({ default: m.PlatformSettingsPage })));
const AdminSecurityAuditPage = lazy(() => import('./pages/admin/AdminSecurityAuditPage').then((m) => ({ default: m.AdminSecurityAuditPage })));
const PayoutsMonitoringPage = lazy(() => import('./pages/admin/PayoutsMonitoringPage').then((m) => ({ default: m.PayoutsMonitoringPage })));
const DesignSystemGalleryPage = lazy(() => import('./pages/internal/DesignSystemGalleryPage').then((m) => ({ default: m.DesignSystemGalleryPage })));

function RouteLoadingFallback() {
  return (
    <div className="max-w-container-max mx-auto px-sm md:px-md py-xl min-h-[60vh]">
      <div className="animate-pulse flex flex-col gap-md">
        <div className="h-8 w-56 rounded-md bg-border-line" />
        <div className="h-44 w-full rounded-lg bg-border-line/70" />
      </div>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ScrollToTop />
      <RouteSeoManager />
      <AuthProvider>
        <CityProvider>
          <CartProvider>
            <Suspense fallback={<RouteLoadingFallback />}>
              <Routes>
                {/* Customer Marketplace Shell (Screens 1-20) */}
                <Route path="/" element={<CustomerLayout><HomePage /></CustomerLayout>} />
                <Route path="/explore" element={<CustomerLayout><ExplorePage /></CustomerLayout>} />
                <Route path="/categories" element={<CustomerLayout><CategoriesPage /></CustomerLayout>} />
                <Route path="/search" element={<CustomerLayout><SearchResultsPage /></CustomerLayout>} />
                <Route path="/map" element={<CustomerLayout><MapViewPage /></CustomerLayout>} />
                <Route path="/events/:idOrSlug" element={<CustomerLayout><EventDetailsPage /></CustomerLayout>} />
                <Route path="/organizers/:organizerUserId" element={<CustomerLayout><OrganizerPublicPage /></CustomerLayout>} />
                <Route path="/events/:idOrSlug/seats" element={<CustomerLayout><SeatSelectionPage /></CustomerLayout>} />
                <Route path="/events/:idOrSlug/tickets" element={<CustomerLayout><TicketSelectionPage /></CustomerLayout>} />
                <Route path="/cart" element={<CustomerLayout><CartPage /></CustomerLayout>} />
                <Route path="/checkout" element={<CustomerLayout><CheckoutPage /></CustomerLayout>} />
                <Route path="/payment" element={<CustomerLayout><PaymentPage /></CustomerLayout>} />
                <Route path="/booking-confirmed/:bookingCode" element={<CustomerLayout><BookingConfirmationPage /></CustomerLayout>} />
                <Route path="/ticket/:bookingCode" element={<CustomerLayout><DigitalTicketPage /></CustomerLayout>} />
                <Route path="/login" element={<CustomerLayout><LoginPage /></CustomerLayout>} />
                <Route path="/register" element={<CustomerLayout><RegisterOnboardingPage /></CustomerLayout>} />
                <Route path="/my-bookings" element={<CustomerLayout><RequireAuth><MyBookingsPage /></RequireAuth></CustomerLayout>} />
                <Route path="/wishlist" element={<CustomerLayout><RequireAuth><WishlistPage /></RequireAuth></CustomerLayout>} />
                <Route path="/profile" element={<CustomerLayout><RequireAuth><UserProfilePage /></RequireAuth></CustomerLayout>} />
                <Route path="/notifications" element={<CustomerLayout><RequireAuth><NotificationsPage /></RequireAuth></CustomerLayout>} />
                <Route path="/reviews" element={<CustomerLayout><ReviewsRatingsPage /></CustomerLayout>} />
                <Route path="/groups" element={<CustomerLayout><GroupListPage /></CustomerLayout>} />
                <Route path="/groups/:code" element={<CustomerLayout><GroupGhuruPage /></CustomerLayout>} />
                <Route path="/plan" element={<CustomerLayout><PlanMyWeekendPage /></CustomerLayout>} />

                {/* Public Organizer Onboarding & Legal/Trust Pages */}
                <Route path="/for-organizers" element={<CustomerLayout><ForOrganizersPage /></CustomerLayout>} />
                <Route path="/about" element={<CustomerLayout><AboutPage /></CustomerLayout>} />
                <Route path="/contact" element={<CustomerLayout><ContactPage /></CustomerLayout>} />
                <Route path="/help" element={<CustomerLayout><HelpFaqPage /></CustomerLayout>} />
                <Route path="/terms" element={<CustomerLayout><TermsPage /></CustomerLayout>} />
                <Route path="/privacy" element={<CustomerLayout><PrivacyPage /></CustomerLayout>} />
                <Route path="/refund-policy" element={<CustomerLayout><RefundPolicyPage /></CustomerLayout>} />

                {/* Organizer Studio Shell (Protected by ORGANIZER / ADMIN role) */}
                <Route path="/organizer/kyc" element={<RequireRole roles={['ORGANIZER', 'ADMIN']} fallbackTo="/for-organizers?access=organizer-required"><OrganizerVerificationPage /></RequireRole>} />
                <Route path="/organizer/dashboard" element={<RequireRole roles={['ORGANIZER', 'ADMIN']} fallbackTo="/for-organizers?access=organizer-required"><OrganizerDashboardPage /></RequireRole>} />
                <Route path="/organizer/create-event" element={<RequireRole roles={['ORGANIZER', 'ADMIN']} fallbackTo="/for-organizers?access=organizer-required"><CreateEventWizardPage /></RequireRole>} />
                <Route path="/organizer/pricing" element={<RequireRole roles={['ORGANIZER', 'ADMIN']} fallbackTo="/for-organizers?access=organizer-required"><TicketPricingPage /></RequireRole>} />
                <Route path="/organizer/attendees" element={<RequireRole roles={['ORGANIZER', 'ADMIN']} fallbackTo="/for-organizers?access=organizer-required"><BookingsAttendeesPage /></RequireRole>} />
                <Route path="/organizer/scanner" element={<RequireRole roles={['ORGANIZER', 'ADMIN']} fallbackTo="/for-organizers?access=organizer-required"><QrScannerPage /></RequireRole>} />
                <Route path="/organizer/payouts" element={<RequireRole roles={['ORGANIZER', 'ADMIN']} fallbackTo="/for-organizers?access=organizer-required"><RefundsPayoutsPage /></RequireRole>} />
                <Route path="/organizer/sell-out" element={<RequireRole roles={['ORGANIZER', 'ADMIN']} fallbackTo="/for-organizers?access=organizer-required"><SellOutStudioPage /></RequireRole>} />
                <Route path="/organizer/content-studio" element={<RequireRole roles={['ORGANIZER', 'ADMIN']} fallbackTo="/for-organizers?access=organizer-required"><AiContentStudioPage /></RequireRole>} />
                <Route path="/organizer/pricing-advisor" element={<RequireRole roles={['ORGANIZER', 'ADMIN']} fallbackTo="/for-organizers?access=organizer-required"><AiPricingAdvisorPage /></RequireRole>} />
                <Route path="/organizer/insights" element={<RequireRole roles={['ORGANIZER', 'ADMIN']} fallbackTo="/for-organizers?access=organizer-required"><AiAudienceInsightsPage /></RequireRole>} />
                <Route path="/organizer/revenue-predictor" element={<RequireRole roles={['ORGANIZER', 'ADMIN']} fallbackTo="/for-organizers?access=organizer-required"><AiRevenuePredictorPage /></RequireRole>} />
                <Route path="/organizer/marketing-assistant" element={<RequireRole roles={['ORGANIZER', 'ADMIN']} fallbackTo="/for-organizers?access=organizer-required"><AiMarketingAssistantPage /></RequireRole>} />
                <Route path="/organizer/performance-analyzer" element={<RequireRole roles={['ORGANIZER', 'ADMIN']} fallbackTo="/for-organizers?access=organizer-required"><AiPerformanceAnalyzerPage /></RequireRole>} />
                <Route path="/organizer/copilot" element={<RequireRole roles={['ORGANIZER', 'ADMIN']} fallbackTo="/for-organizers?access=organizer-required"><AiCopilotPage /></RequireRole>} />

                {/* Admin Control Shell (Direct URL login; internals protected by ADMIN role) */}
                <Route path="/admin/login" element={<AdminLoginPage />} />
                <Route path="/admin/dashboard" element={<RequireRole roles={['ADMIN']} loginPath="/admin/login"><AdminDashboardPage /></RequireRole>} />
                <Route path="/admin/approvals" element={<RequireRole roles={['ADMIN']} loginPath="/admin/login"><EventApprovalQueuePage /></RequireRole>} />
                <Route path="/admin/moderation" element={<RequireRole roles={['ADMIN']} loginPath="/admin/login"><EventModerationPage /></RequireRole>} />
                <Route path="/admin/users" element={<RequireRole roles={['ADMIN']} loginPath="/admin/login"><UserManagementPage /></RequireRole>} />
                <Route path="/admin/organizers" element={<RequireRole roles={['ADMIN']} loginPath="/admin/login"><OrganizerManagementPage /></RequireRole>} />
                <Route path="/admin/payments" element={<RequireRole roles={['ADMIN']} loginPath="/admin/login"><PaymentsMonitoringPage /></RequireRole>} />
                <Route path="/admin/payouts" element={<RequireRole roles={['ADMIN']} loginPath="/admin/login"><PayoutsMonitoringPage /></RequireRole>} />
                <Route path="/admin/refunds" element={<RequireRole roles={['ADMIN']} loginPath="/admin/login"><RefundManagementPage /></RequireRole>} />
                <Route path="/admin/analytics" element={<RequireRole roles={['ADMIN']} loginPath="/admin/login"><ReportsAnalyticsPage /></RequireRole>} />
                <Route path="/admin/reports" element={<RequireRole roles={['ADMIN']} loginPath="/admin/login"><ReportsBuilderPage /></RequireRole>} />
                <Route path="/admin/settings" element={<RequireRole roles={['ADMIN']} loginPath="/admin/login"><PlatformSettingsPage /></RequireRole>} />
                <Route path="/admin/security" element={<RequireRole roles={['ADMIN']} loginPath="/admin/login"><AdminSecurityAuditPage /></RequireRole>} />

                {/* Internal Phase 2 Design System & Token Gallery */}
                <Route path="/design-system" element={<DesignSystemGalleryPage />} />

                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Suspense>
          </CartProvider>
        </CityProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
