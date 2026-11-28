import { Route, Routes } from 'react-router-dom'
import { AppLayout } from '@/components/layout/AppLayout'
import { PublicLayout } from '@/components/layout/PublicLayout'
import { useRecoverPending } from '@/hooks/useRecoverPending'
import Analytics from '@/pages/Analytics'
import Assets from '@/pages/Assets'
import ConnectPage from '@/pages/ConnectPage'
import CreateLink from '@/pages/CreateLink'
import Dashboard from '@/pages/Dashboard'
import Help from '@/pages/Help'
import History from '@/pages/History'
import Landing from '@/pages/Landing'
import LinkDetail from '@/pages/LinkDetail'
import MyLinks from '@/pages/MyLinks'
import NotFound from '@/pages/NotFound'
import PayPage from '@/pages/PayPage'
import Receipt from '@/pages/Receipt'
import SettingsPage from '@/pages/Settings'

export default function App() {
  useRecoverPending()
  return (
    <Routes>
      <Route element={<PublicLayout />}>
        <Route index element={<Landing />} />
        <Route path="connect" element={<ConnectPage />} />
        <Route path="help" element={<Help />} />
        <Route path="pay/:id" element={<PayPage />} />
        <Route path="receipt/:txHash" element={<Receipt />} />
        <Route path="*" element={<NotFound />} />
      </Route>
      <Route path="app" element={<AppLayout />}>
        <Route index element={<Dashboard />} />
        <Route path="create" element={<CreateLink />} />
        <Route path="links" element={<MyLinks />} />
        <Route path="links/:id" element={<LinkDetail />} />
        <Route path="history" element={<History />} />
        <Route path="analytics" element={<Analytics />} />
        <Route path="assets" element={<Assets />} />
        <Route path="settings" element={<SettingsPage />} />
      </Route>
    </Routes>
  )
}
