import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import RequireAuth from './components/auth/RequireAuth'
import { AuthProvider } from './context/AuthContext'
import { MarketProvider } from './context/MarketContext'
import { ThemeProvider } from './context/ThemeContext'
import { ToastProvider } from './context/ToastContext'
import AppLayout from './layout/AppLayout'
import AccountPage from './pages/AccountPage'
import JournalPage from './pages/JournalPage'
import BacktestPage from './pages/BacktestPage'
import BilanPage from './pages/BilanPage'
import LabPage from './pages/LabPage'
import LoginPage from './pages/LoginPage'
import PositionsPage from './pages/PositionsPage'
import SignalPage from './pages/SignalPage'
import TradePage from './pages/TradePage'

export default function App() {
  return (
    <BrowserRouter>
      <ThemeProvider>
        <AuthProvider>
          <ToastProvider>
            <MarketProvider>
              <Routes>
                <Route path="/login" element={<LoginPage />} />
                <Route
                  element={
                    <RequireAuth>
                      <AppLayout />
                    </RequireAuth>
                  }
                >
                  <Route path="signal" element={<SignalPage />} />
                  <Route path="positions" element={<PositionsPage />} />
                  <Route path="trade" element={<TradePage />} />
                  <Route path="journal" element={<JournalPage />} />
                  <Route path="labo" element={<LabPage />} />
                  <Route path="bilan" element={<BilanPage />} />
                  <Route path="backtest" element={<BacktestPage />} />
                  <Route path="compte" element={<AccountPage />} />
                </Route>
                <Route path="/" element={<Navigate to="/signal" replace />} />
                <Route path="*" element={<Navigate to="/signal" replace />} />
              </Routes>
            </MarketProvider>
          </ToastProvider>
        </AuthProvider>
      </ThemeProvider>
    </BrowserRouter>
  )
}
