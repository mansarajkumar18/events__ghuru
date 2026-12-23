import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { CityProvider } from './context/CityContext';
import { CartProvider } from './context/CartContext';
import { CustomerLayout } from './components/layout/CustomerLayout';
import { RequireAuth, RequireRole, ScrollToTop } from './components/auth/RouteGuards';

// Customer Screens (1-20 + 2b)
import { HomePage } from './pages/customer/HomePage';
import { ExplorePage } from './pages/customer/ExplorePage';
import { CategoriesPage } from './pages/customer/CategoriesPage';
import { SearchResultsPage } from './pages/customer/SearchResultsPage';
import { MapViewPage } from './pages/customer/MapViewPage';
import { EventDetailsPage } from './pages/customer/EventDetailsPage';
import { SeatSelectionPage } from './pages/customer/SeatSelectionPage';
import { TicketSelectionPage } from './pages/customer/TicketSelectionPage';
import { CartPage } from './pages/customer/CartPage';
import { CheckoutPage } from './pages/customer/CheckoutPage';
import { PaymentPage } from './pages/customer/PaymentPage';
import { BookingConfirmationPage } from './pages/customer/BookingConfirmationPage';
import { DigitalTicketPage } from './pages/customer/DigitalTicketPage';
import { LoginPage } from './pages/customer/LoginPage';
import { RegisterOnboardingPage } from './pages/customer/RegisterOnboardingPage';
import { MyBookingsPage } from './pages/customer/MyBookingsPage';
import { WishlistPage } from './pages/customer/WishlistPage';
import { UserProfilePage } from './pages/customer/UserProfilePage';
import { NotificationsPage } from './pages/customer/NotificationsPage';
import { ReviewsRatingsPage } from './pages/customer/ReviewsRatingsPage';
import { OrganizerPublicPage } from './pages/customer/OrganizerPublicPage';

// Organizer Portal Screens (21-27)
import { OrganizerVerificationPage } from './pages/organizer/OrganizerVerificationPage';
import { OrganizerDashboardPage } from './pages/organizer/OrganizerDashboardPage';
import { CreateEventWizardPage } from './pages/organizer/CreateEventWizardPage';
import { TicketPricingPage } from './pages/organizer/TicketPricingPage';
import { BookingsAttendeesPage } from './pages/organizer/BookingsAttendeesPage';
import { QrScannerPage } from './pages/organizer/QrScannerPage';
import { RefundsPayoutsPage } from './pages/organizer/RefundsPayoutsPage';
import { ForOrganizersPage } from './pages/organizer/ForOrganizersPage';

// Legal & Trust Pages
import {
  AboutPage,
  ContactPage,
  HelpFaqPage,
  PrivacyPage,
  RefundPolicyPage,
  TermsPage,
} from './pages/legal/TrustPages';

// Admin Portal Screens (28-37)
import { AdminLoginPage } from './pages/admin/AdminLoginPage';
import { AdminDashboardPage } from './pages/admin/AdminDashboardPage';
import { EventApprovalQueuePage } from './pages/admin/EventApprovalQueuePage';
import { EventModerationPage } from './pages/admin/EventModerationPage';
import { UserManagementPage } from './pages/admin/UserManagementPage';
import { OrganizerManagementPage } from './pages/admin/OrganizerManagementPage';
import { PaymentsMonitoringPage } from './pages/admin/PaymentsMonitoringPage';
import { RefundManagementPage } from './pages/admin/RefundManagementPage';
import { ReportsAnalyticsPage } from './pages/admin/ReportsAnalyticsPage';
import { ReportsBuilderPage } from './pages/admin/ReportsBuilderPage';
import { PlatformSettingsPage } from './pages/admin/PlatformSettingsPage';
import { AdminSecurityAuditPage } from './pages/admin/AdminSecurityAuditPage';
import { PayoutsMonitoringPage } from './pages/admin/PayoutsMonitoringPage';

export default function App() {
  return (
    <BrowserRouter>
      <ScrollToTop />
      <AuthProvider>
        <CityProvider>
          <CartProvider>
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

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </CartProvider>
        </CityProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
