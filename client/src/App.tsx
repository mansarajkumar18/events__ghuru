import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { CityProvider } from './context/CityContext';
import { CartProvider } from './context/CartContext';
import { CustomerLayout } from './components/layout/CustomerLayout';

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

// Organizer Portal Screens (21-27)
import { OrganizerVerificationPage } from './pages/organizer/OrganizerVerificationPage';
import { OrganizerDashboardPage } from './pages/organizer/OrganizerDashboardPage';
import { CreateEventWizardPage } from './pages/organizer/CreateEventWizardPage';
import { TicketPricingPage } from './pages/organizer/TicketPricingPage';
import { BookingsAttendeesPage } from './pages/organizer/BookingsAttendeesPage';
import { QrScannerPage } from './pages/organizer/QrScannerPage';
import { RefundsPayoutsPage } from './pages/organizer/RefundsPayoutsPage';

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
              <Route path="/events/:idOrSlug/seats" element={<CustomerLayout><SeatSelectionPage /></CustomerLayout>} />
              <Route path="/events/:idOrSlug/tickets" element={<CustomerLayout><TicketSelectionPage /></CustomerLayout>} />
              <Route path="/cart" element={<CustomerLayout><CartPage /></CustomerLayout>} />
              <Route path="/checkout" element={<CustomerLayout><CheckoutPage /></CustomerLayout>} />
              <Route path="/payment" element={<CustomerLayout><PaymentPage /></CustomerLayout>} />
              <Route path="/booking-confirmed/:bookingCode" element={<CustomerLayout><BookingConfirmationPage /></CustomerLayout>} />
              <Route path="/ticket/:bookingCode" element={<CustomerLayout><DigitalTicketPage /></CustomerLayout>} />
              <Route path="/login" element={<CustomerLayout><LoginPage /></CustomerLayout>} />
              <Route path="/register" element={<CustomerLayout><RegisterOnboardingPage /></CustomerLayout>} />
              <Route path="/my-bookings" element={<CustomerLayout><MyBookingsPage /></CustomerLayout>} />
              <Route path="/wishlist" element={<CustomerLayout><WishlistPage /></CustomerLayout>} />
              <Route path="/profile" element={<CustomerLayout><UserProfilePage /></CustomerLayout>} />
              <Route path="/notifications" element={<CustomerLayout><NotificationsPage /></CustomerLayout>} />
              <Route path="/reviews" element={<CustomerLayout><ReviewsRatingsPage /></CustomerLayout>} />

              {/* Organizer Studio Shell (Screens 21-27) */}
              <Route path="/organizer/kyc" element={<OrganizerVerificationPage />} />
              <Route path="/organizer/dashboard" element={<OrganizerDashboardPage />} />
              <Route path="/organizer/create-event" element={<CreateEventWizardPage />} />
              <Route path="/organizer/pricing" element={<TicketPricingPage />} />
              <Route path="/organizer/attendees" element={<BookingsAttendeesPage />} />
              <Route path="/organizer/scanner" element={<QrScannerPage />} />
              <Route path="/organizer/payouts" element={<RefundsPayoutsPage />} />

              {/* Admin Control Shell (Screens 28-37) */}
              <Route path="/admin/login" element={<AdminLoginPage />} />
              <Route path="/admin/dashboard" element={<AdminDashboardPage />} />
              <Route path="/admin/approvals" element={<EventApprovalQueuePage />} />
              <Route path="/admin/moderation" element={<EventModerationPage />} />
              <Route path="/admin/users" element={<UserManagementPage />} />
              <Route path="/admin/organizers" element={<OrganizerManagementPage />} />
              <Route path="/admin/payments" element={<PaymentsMonitoringPage />} />
              <Route path="/admin/payouts" element={<PayoutsMonitoringPage />} />
              <Route path="/admin/refunds" element={<RefundManagementPage />} />
              <Route path="/admin/analytics" element={<ReportsAnalyticsPage />} />
              <Route path="/admin/reports" element={<ReportsBuilderPage />} />
              <Route path="/admin/settings" element={<PlatformSettingsPage />} />
              <Route path="/admin/security" element={<AdminSecurityAuditPage />} />

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </CartProvider>
        </CityProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
