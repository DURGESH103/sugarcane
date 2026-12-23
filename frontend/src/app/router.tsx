import { lazy, Suspense } from 'react'
import { createBrowserRouter, Outlet } from 'react-router'
import { FarmerShell } from '@/components/layout/FarmerShell'
import { StaffShell } from '@/components/layout/StaffShell'
import { FullPageSpinner } from '@/components/ui'
import { GuestOnly, HomeRedirect, RequireAuth, RequirePermission, RequirePortal } from '@/features/auth/guards'
import { ChangePasswordPage } from '@/features/auth/pages/ChangePasswordPage'
import { ForgotPasswordPage } from '@/features/auth/pages/ForgotPasswordPage'
import { LoginPage } from '@/features/auth/pages/LoginPage'
import { ResetPasswordPage } from '@/features/auth/pages/ResetPasswordPage'
import { PERMISSIONS } from '@/features/auth/types'
import { NotFoundPage, UnauthorizedPage } from '@/pages/ErrorPages'
import { RouteErrorBoundary } from './RouteErrorBoundary'

// Feature pages are loaded on demand to keep the first download small on mobile networks.
const AuditLogPage = lazy(() => import('@/features/audit/pages/AuditLogPage').then((m) => ({ default: m.AuditLogPage })))
const AdminDashboard = lazy(() => import('@/features/dashboard/pages/AdminDashboard').then((m) => ({ default: m.AdminDashboard })))
const FarmerDashboard = lazy(() => import('@/features/dashboard/pages/FarmerDashboard').then((m) => ({ default: m.FarmerDashboard })))
const StaffDashboard = lazy(() => import('@/features/dashboard/pages/StaffDashboard').then((m) => ({ default: m.StaffDashboard })))
const NotificationsPage = lazy(() => import('@/features/notifications/pages/NotificationsPage').then((m) => ({ default: m.NotificationsPage })))
const ProfilePage = lazy(() => import('@/features/profile/pages/ProfilePage').then((m) => ({ default: m.ProfilePage })))
const RolesPage = lazy(() => import('@/features/roles/pages/RolesPage').then((m) => ({ default: m.RolesPage })))
const FarmersOverviewPage = lazy(() => import('@/features/farmers/pages/FarmersOverviewPage').then((m) => ({ default: m.FarmersOverviewPage })))
const FarmerListPage = lazy(() => import('@/features/farmers/pages/FarmerListPage').then((m) => ({ default: m.FarmerListPage })))
const FarmerDetailPage = lazy(() => import('@/features/farmers/pages/FarmerDetailPage').then((m) => ({ default: m.FarmerDetailPage })))
const NewFarmerPage = lazy(() => import('@/features/farmers/pages/FarmerFormPage').then((m) => ({ default: m.NewFarmerPage })))
const EditFarmerPage = lazy(() => import('@/features/farmers/pages/FarmerFormPage').then((m) => ({ default: m.EditFarmerPage })))
const PendingRegistrationsPage = lazy(() => import('@/features/farmers/pages/PendingRegistrationsPage').then((m) => ({ default: m.PendingRegistrationsPage })))
const DocumentQueuePage = lazy(() => import('@/features/farmers/pages/DocumentQueuePage').then((m) => ({ default: m.DocumentQueuePage })))
const ImportFarmersPage = lazy(() => import('@/features/farmers/pages/ImportFarmersPage').then((m) => ({ default: m.ImportFarmersPage })))
const LocationsPage = lazy(() => import('@/features/locations/pages/LocationsPage').then((m) => ({ default: m.LocationsPage })))
const MyFarmerRecordPage = lazy(() => import('@/features/farmers/pages/MyFarmerRecordPage').then((m) => ({ default: m.MyFarmerRecordPage })))
const RegisterPage = lazy(() => import('@/features/registration/pages/RegisterPage').then((m) => ({ default: m.RegisterPage })))
const RegistrationStatusPage = lazy(() => import('@/features/registration/pages/RegistrationStatusPage').then((m) => ({ default: m.RegistrationStatusPage })))
const SeasonsPage = lazy(() => import('@/features/seasons/pages/SeasonsPage').then((m) => ({ default: m.SeasonsPage })))
const LandDashboardPage = lazy(() => import('@/features/land/pages/LandDashboardPage').then((m) => ({ default: m.LandDashboardPage })))
const LandListPage = lazy(() => import('@/features/land/pages/LandListPage').then((m) => ({ default: m.LandListPage })))
const LandDetailPage = lazy(() => import('@/features/land/pages/LandDetailPage').then((m) => ({ default: m.LandDetailPage })))
const NewLandPage = lazy(() => import('@/features/land/pages/LandFormPage').then((m) => ({ default: m.NewLandPage })))
const EditLandPage = lazy(() => import('@/features/land/pages/LandFormPage').then((m) => ({ default: m.EditLandPage })))
const CropListPage = lazy(() => import('@/features/land/pages/CropListPage').then((m) => ({ default: m.CropListPage })))
const MastersPage = lazy(() => import('@/features/land/pages/MastersPage').then((m) => ({ default: m.MastersPage })))
const DeliveryDashboardPage = lazy(() => import('@/features/procurement/pages/DeliveryDashboardPage').then((m) => ({ default: m.DeliveryDashboardPage })))
const DeliveryListPage = lazy(() => import('@/features/procurement/pages/DeliveryListPage').then((m) => ({ default: m.DeliveryListPage })))
const NewDeliveryPage = lazy(() => import('@/features/procurement/pages/NewDeliveryPage').then((m) => ({ default: m.NewDeliveryPage })))
const DeliveryDetailPage = lazy(() => import('@/features/procurement/pages/DeliveryDetailPage').then((m) => ({ default: m.DeliveryDetailPage })))
const DeliveryReceiptPage = lazy(() => import('@/features/procurement/pages/DeliveryReceiptPage').then((m) => ({ default: m.DeliveryReceiptPage })))
const VehiclesPage = lazy(() => import('@/features/procurement/pages/VehiclesPage').then((m) => ({ default: m.VehiclesPage })))
const TransportersPage = lazy(() => import('@/features/procurement/pages/TransportersPage').then((m) => ({ default: m.TransportersPage })))
const DeliveryReportsPage = lazy(() => import('@/features/procurement/pages/DeliveryReportsPage').then((m) => ({ default: m.DeliveryReportsPage })))
const MyCanePage = lazy(() => import('@/features/procurement/pages/MyCanePage').then((m) => ({ default: m.MyCanePage })))
const WeighbridgeDashboardPage = lazy(() =>
  import('@/features/weighbridge/pages/WeighbridgeDashboardPage').then((m) => ({ default: m.WeighbridgeDashboardPage })),
)
const WeighDeskPage = lazy(() => import('@/features/weighbridge/pages/WeighDeskPage').then((m) => ({ default: m.WeighDeskPage })))
const WeighmentListPage = lazy(() => import('@/features/weighbridge/pages/WeighmentListPage').then((m) => ({ default: m.WeighmentListPage })))
const WeighmentDetailPage = lazy(() => import('@/features/weighbridge/pages/WeighmentDetailPage').then((m) => ({ default: m.WeighmentDetailPage })))
const WeighmentSlipPage = lazy(() => import('@/features/weighbridge/pages/WeighmentSlipPage').then((m) => ({ default: m.WeighmentSlipPage })))
const CorrectionsPage = lazy(() => import('@/features/weighbridge/pages/CorrectionsPage').then((m) => ({ default: m.CorrectionsPage })))
const DevicesPage = lazy(() => import('@/features/weighbridge/pages/DevicesPage').then((m) => ({ default: m.DevicesPage })))
const DeviceDetailPage = lazy(() => import('@/features/weighbridge/pages/DeviceDetailPage').then((m) => ({ default: m.DeviceDetailPage })))
const WeighbridgeReportsPage = lazy(() => import('@/features/weighbridge/pages/WeighbridgeReportsPage').then((m) => ({ default: m.WeighbridgeReportsPage })))
const FinanceDashboardPage = lazy(() => import('@/features/finance/pages/FinanceDashboardPage').then((m) => ({ default: m.FinanceDashboardPage })))
const RatesPage = lazy(() => import('@/features/finance/pages/RatesPage').then((m) => ({ default: m.RatesPage })))
const CalculationPage = lazy(() => import('@/features/finance/pages/CalculationPage').then((m) => ({ default: m.CalculationPage })))
const EntriesPage = lazy(() => import('@/features/finance/pages/EntriesPage').then((m) => ({ default: m.EntriesPage })))
const PaymentsPage = lazy(() => import('@/features/finance/pages/PaymentsPage').then((m) => ({ default: m.PaymentsPage })))
const PaymentDetailPage = lazy(() => import('@/features/finance/pages/PaymentDetailPage').then((m) => ({ default: m.PaymentDetailPage })))
const PaymentReceiptPage = lazy(() => import('@/features/finance/pages/PaymentReceiptPage').then((m) => ({ default: m.PaymentReceiptPage })))
const OwnReceiptPage = lazy(() => import('@/features/finance/pages/PaymentReceiptPage').then((m) => ({ default: m.OwnReceiptPage })))
const LedgerPage = lazy(() => import('@/features/finance/pages/LedgerPage').then((m) => ({ default: m.LedgerPage })))
const OutstandingPage = lazy(() => import('@/features/finance/pages/OutstandingPage').then((m) => ({ default: m.OutstandingPage })))
const ReconciliationPage = lazy(() => import('@/features/finance/pages/ReconciliationPage').then((m) => ({ default: m.ReconciliationPage })))
const MyPaymentsPage = lazy(() => import('@/features/finance/pages/MyPaymentsPage').then((m) => ({ default: m.MyPaymentsPage })))
const ChangeRequestsPage = lazy(() => import('@/features/farmers/pages/ChangeRequestsPage').then((m) => ({ default: m.ChangeRequestsPage })))
const MyDeliveryPage = lazy(() => import('@/features/procurement/pages/MyDeliveryPage').then((m) => ({ default: m.MyDeliveryPage })))
const FarmerMePage = lazy(() => import('@/features/profile/pages/FarmerMePage').then((m) => ({ default: m.FarmerMePage })))
const HelpPage = lazy(() => import('@/features/support/pages/HelpPage').then((m) => ({ default: m.HelpPage })))
const NewComplaintPage = lazy(() => import('@/features/support/pages/NewComplaintPage').then((m) => ({ default: m.NewComplaintPage })))
const MyComplaintPage = lazy(() => import('@/features/support/pages/MyComplaintPage').then((m) => ({ default: m.MyComplaintPage })))
const ComplaintsInboxPage = lazy(() => import('@/features/support/pages/ComplaintsInboxPage').then((m) => ({ default: m.ComplaintsInboxPage })))
const ComplaintDetailPage = lazy(() => import('@/features/support/pages/ComplaintDetailPage').then((m) => ({ default: m.ComplaintDetailPage })))
const PortalContentPage = lazy(() => import('@/features/support/pages/PortalContentPage').then((m) => ({ default: m.PortalContentPage })))
const ReportsPage = lazy(() => import('@/features/reports/pages/ReportsPage').then((m) => ({ default: m.ReportsPage })))
const ReportPage = lazy(() => import('@/features/reports/pages/ReportPage').then((m) => ({ default: m.ReportPage })))
const ReportPrintPage = lazy(() => import('@/features/reports/pages/ReportPrintPage').then((m) => ({ default: m.ReportPrintPage })))
const FactoryProfilePage = lazy(() => import('@/features/reports/pages/FactoryProfilePage').then((m) => ({ default: m.FactoryProfilePage })))
const NotificationSettingsPage = lazy(() =>
  import('@/features/notifications/pages/NotificationSettingsPage').then((m) => ({ default: m.NotificationSettingsPage })),
)
const MessageLogPage = lazy(() => import('@/features/notifications/pages/MessageLogPage').then((m) => ({ default: m.MessageLogPage })))
const UsersPage = lazy(() => import('@/features/users/pages/UsersPage').then((m) => ({ default: m.UsersPage })))

export const routes = [
  {
    element: <Outlet />,
    errorElement: <RouteErrorBoundary />,
    children: [
      { path: '/', element: <HomeRedirect /> },

      // Public
      {
        path: '/login',
        element: (
          <GuestOnly>
            <LoginPage portal="staff" />
          </GuestOnly>
        ),
      },
      {
        path: '/admin/login',
        element: (
          <GuestOnly>
            <LoginPage portal="admin" />
          </GuestOnly>
        ),
      },
      {
        path: '/farmer/login',
        element: (
          <GuestOnly>
            <LoginPage portal="farmer" />
          </GuestOnly>
        ),
      },
      {
        path: '/forgot-password',
        element: (
          <GuestOnly>
            <ForgotPasswordPage />
          </GuestOnly>
        ),
      },
      {
        path: '/reset-password',
        element: (
          <GuestOnly>
            <ResetPasswordPage />
          </GuestOnly>
        ),
      },
      { path: '/unauthorized', element: <UnauthorizedPage /> },

      // Public grower registration (works signed in or not; it never uses the session)
      {
        path: '/register',
        element: (
          <Suspense fallback={<FullPageSpinner />}>
            <RegisterPage />
          </Suspense>
        ),
      },
      {
        path: '/register/status',
        element: (
          <Suspense fallback={<FullPageSpinner />}>
            <RegistrationStatusPage />
          </Suspense>
        ),
      },

      // Signed in, but allowed while a password change is pending
      {
        path: '/change-password',
        element: (
          <RequireAuth>
            <ChangePasswordPage />
          </RequireAuth>
        ),
      },

      // Staff (Administration + Staff portals)
      {
        element: <RequireAuth loginPortal="STAFF" />,
        children: [
          {
            element: <RequirePortal portals={['ADMIN', 'STAFF']} />,
            children: [
              {
                element: <StaffShell />,
                children: [
                  {
                    path: '/admin',
                    element: (
                      <RequirePortal portals={['ADMIN']}>
                        <AdminDashboard />
                      </RequirePortal>
                    ),
                  },
                  {
                    path: '/staff',
                    element: (
                      <RequirePortal portals={['STAFF']}>
                        <StaffDashboard />
                      </RequirePortal>
                    ),
                  },
                  {
                    path: '/admin/users',
                    element: (
                      <RequirePermission permission={PERMISSIONS.USERS_VIEW}>
                        <UsersPage />
                      </RequirePermission>
                    ),
                  },
                  {
                    path: '/admin/roles',
                    element: (
                      <RequirePermission permission={PERMISSIONS.ROLES_VIEW}>
                        <RolesPage />
                      </RequirePermission>
                    ),
                  },
                  {
                    path: '/admin/audit-logs',
                    element: (
                      <RequirePermission permission={PERMISSIONS.AUDIT_VIEW}>
                        <AuditLogPage />
                      </RequirePermission>
                    ),
                  },
                  {
                    path: '/farmers',
                    element: <RequirePermission permission={PERMISSIONS.FARMERS_VIEW} />,
                    children: [
                      { index: true, element: <FarmersOverviewPage /> },
                      { path: 'list', element: <FarmerListPage /> },
                      {
                        path: 'new',
                        element: (
                          <RequirePermission permission={PERMISSIONS.FARMERS_CREATE}>
                            <NewFarmerPage />
                          </RequirePermission>
                        ),
                      },
                      {
                        path: 'pending',
                        element: (
                          <RequirePermission permission={[PERMISSIONS.FARMERS_VERIFY, PERMISSIONS.FARMERS_APPROVE]}>
                            <PendingRegistrationsPage />
                          </RequirePermission>
                        ),
                      },
                      {
                        path: 'documents',
                        element: (
                          <RequirePermission permission={PERMISSIONS.FARMERS_VERIFY}>
                            <DocumentQueuePage />
                          </RequirePermission>
                        ),
                      },
                      {
                        path: 'import',
                        element: (
                          <RequirePermission permission={PERMISSIONS.FARMERS_IMPORT}>
                            <ImportFarmersPage />
                          </RequirePermission>
                        ),
                      },
                      { path: 'change-requests', element: <ChangeRequestsPage /> },
                      {
                        path: 'locations',
                        element: (
                          <RequirePermission permission={PERMISSIONS.LOCATIONS_MANAGE}>
                            <LocationsPage />
                          </RequirePermission>
                        ),
                      },
                      { path: ':id', element: <FarmerDetailPage /> },
                      {
                        path: ':id/edit',
                        element: (
                          <RequirePermission permission={PERMISSIONS.FARMERS_UPDATE}>
                            <EditFarmerPage />
                          </RequirePermission>
                        ),
                      },
                    ],
                  },
                  { path: '/admin/seasons', element: <SeasonsPage /> },
                  {
                    path: '/land',
                    element: <RequirePermission permission={PERMISSIONS.LAND_VIEW} />,
                    children: [
                      { index: true, element: <LandDashboardPage /> },
                      { path: 'list', element: <LandListPage /> },
                      { path: 'crops', element: <CropListPage /> },
                      { path: 'masters', element: <MastersPage /> },
                      {
                        path: 'new',
                        element: (
                          <RequirePermission permission={PERMISSIONS.LAND_MANAGE}>
                            <NewLandPage />
                          </RequirePermission>
                        ),
                      },
                      { path: ':id', element: <LandDetailPage /> },
                      {
                        path: ':id/edit',
                        element: (
                          <RequirePermission permission={PERMISSIONS.LAND_MANAGE}>
                            <EditLandPage />
                          </RequirePermission>
                        ),
                      },
                    ],
                  },
                  {
                    path: '/deliveries',
                    element: <RequirePermission permission={[PERMISSIONS.DELIVERIES_VIEW, PERMISSIONS.VEHICLES_MANAGE]} />,
                    children: [
                      { path: 'vehicles', element: <VehiclesPage /> },
                      { path: 'transporters', element: <TransportersPage /> },
                      {
                        element: <RequirePermission permission={PERMISSIONS.DELIVERIES_VIEW} />,
                        children: [
                          { index: true, element: <DeliveryDashboardPage /> },
                          { path: 'list', element: <DeliveryListPage /> },
                          { path: 'reports', element: <DeliveryReportsPage /> },
                          {
                            path: 'new',
                            element: (
                              <RequirePermission permission={PERMISSIONS.DELIVERIES_CREATE}>
                                <NewDeliveryPage />
                              </RequirePermission>
                            ),
                          },
                          { path: ':id', element: <DeliveryDetailPage /> },
                          { path: ':id/receipt', element: <DeliveryReceiptPage /> },
                        ],
                      },
                    ],
                  },
                  {
                    path: '/weighbridge',
                    element: <RequirePermission permission={PERMISSIONS.WEIGHBRIDGE_VIEW} />,
                    children: [
                      { index: true, element: <WeighbridgeDashboardPage /> },
                      {
                        path: 'desk',
                        element: (
                          <RequirePermission permission={PERMISSIONS.WEIGHBRIDGE_WEIGH}>
                            <WeighDeskPage />
                          </RequirePermission>
                        ),
                      },
                      { path: 'records', element: <WeighmentListPage /> },
                      { path: 'records/:id', element: <WeighmentDetailPage /> },
                      { path: 'records/:id/slip', element: <WeighmentSlipPage /> },
                      { path: 'corrections', element: <CorrectionsPage /> },
                      { path: 'devices', element: <DevicesPage /> },
                      { path: 'devices/:id', element: <DeviceDetailPage /> },
                      { path: 'reports', element: <WeighbridgeReportsPage /> },
                    ],
                  },
                  {
                    path: '/finance',
                    element: <RequirePermission permission={PERMISSIONS.FINANCE_VIEW} />,
                    children: [
                      { index: true, element: <FinanceDashboardPage /> },
                      { path: 'rates', element: <RatesPage /> },
                      { path: 'calculation', element: <CalculationPage /> },
                      { path: 'advances', element: <EntriesPage kind="advance" /> },
                      { path: 'deductions', element: <EntriesPage kind="deduction" /> },
                      { path: 'adjustments', element: <EntriesPage kind="adjustment" /> },
                      { path: 'payments', element: <PaymentsPage /> },
                      { path: 'payments/:id', element: <PaymentDetailPage /> },
                      { path: 'payments/:id/receipt', element: <PaymentReceiptPage /> },
                      { path: 'ledger', element: <LedgerPage /> },
                      { path: 'outstanding', element: <OutstandingPage /> },
                      { path: 'reconciliation', element: <ReconciliationPage /> },
                    ],
                  },
                  {
                    path: '/support',
                    element: <RequirePermission permission={PERMISSIONS.COMPLAINTS_VIEW} />,
                    children: [
                      { index: true, element: <ComplaintsInboxPage /> },
                      { path: 'content', element: <PortalContentPage /> },
                      { path: ':id', element: <ComplaintDetailPage /> },
                    ],
                  },
                  {
                    path: '/reports',
                    children: [
                      { index: true, element: <ReportsPage /> },
                      { path: ':key', element: <ReportPage /> },
                      { path: ':key/print', element: <ReportPrintPage /> },
                    ],
                  },
                  { path: '/admin/settings/factory', element: <FactoryProfilePage /> },
                  {
                    path: '/admin/settings/notifications',
                    element: <RequirePermission permission={PERMISSIONS.SETTINGS_MANAGE} />,
                    children: [
                      { index: true, element: <NotificationSettingsPage /> },
                      { path: 'log', element: <MessageLogPage /> },
                    ],
                  },
                  { path: '/profile', element: <ProfilePage /> },
                  { path: '/notifications', element: <NotificationsPage /> },
                ],
              },
            ],
          },
        ],
      },

      // Farmer portal
      {
        element: <RequireAuth loginPortal="FARMER" />,
        children: [
          {
            element: <RequirePortal portals={['FARMER']} />,
            children: [
              {
                element: <FarmerShell />,
                children: [
                  { path: '/farmer', element: <FarmerDashboard /> },
                  { path: '/farmer/record', element: <MyFarmerRecordPage /> },
                  { path: '/farmer/cane', element: <MyCanePage /> },
                  { path: '/farmer/cane/deliveries/:id', element: <MyDeliveryPage /> },
                  { path: '/farmer/help', element: <HelpPage /> },
                  { path: '/farmer/help/new', element: <NewComplaintPage /> },
                  { path: '/farmer/help/complaints/:id', element: <MyComplaintPage /> },
                  { path: '/farmer/me', element: <FarmerMePage /> },
                  { path: '/farmer/payments', element: <MyPaymentsPage /> },
                  { path: '/farmer/payments/:id/receipt', element: <OwnReceiptPage /> },
                  { path: '/farmer/profile', element: <ProfilePage /> },
                  { path: '/farmer/notifications', element: <NotificationsPage /> },
                ],
              },
            ],
          },
        ],
      },

      { path: '*', element: <NotFoundPage /> },
    ],
  },
]

export function createAppRouter() {
  return createBrowserRouter(routes)
}
