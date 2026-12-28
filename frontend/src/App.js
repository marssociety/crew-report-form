import React, { useEffect, useState } from 'react';
import { Routes, Route, Link, Navigate, useLocation } from 'react-router-dom';
import ReportSelector from './components/ReportSelector';
import SolSummaryForm from './components/SolSummaryForm';
import OperationsForm from './components/OperationsForm';
import GreenHabReportForm from './components/GreenHabReport';
import EvaReportForm from './components/EvaReportForm';
import EvaRequestForm from './components/EvaRequestForm';
import JournalistForm from './components/JournalistForm';
import PhotosForm from './components/PhotosForm';
import AstronomyForm from './components/AstronomyForm';
import HsoChecklistForm from './components/HsoChecklistForm';
import CheckoutForm from './components/CheckoutForm';
import FoodInventoryForm from './components/FoodInventoryForm';
import ViewCrewReports from './components/ViewCrewReports';
import CrewReportView from './components/CrewReportView';
import { CrewsList, CrewRoster } from './components/CrewsView';
import RolesView from './components/RolesView';
import EquipmentView from './components/EquipmentView';
import ErrorBoundary from './components/ErrorBoundary';
import LoginForm from './components/LoginForm';
import { hasToken, setLoginNeededHandler } from './utils/api';
import MarsFlag from './Flag-Mars.svg';
import './App.css';

const FORM_ROUTES = [
  '/sol-summary', '/operations', '/greenhab', '/eva-report', '/eva-request',
  '/journalist', '/photos', '/astronomy', '/hso-checklist', '/checkout', '/food-inventory'
];

function App() {
  const [loggedIn, setLoggedIn] = useState(hasToken);
  const [loginNeeded, setLoginNeeded] = useState(false);
  const [loginCount, setLoginCount] = useState(0);
  const location = useLocation();

  useEffect(() => {
    setLoginNeededHandler(() => setLoginNeeded(true));
  }, []);

  const handleLogin = () => {
    setLoggedIn(true);
    setLoginNeeded(false);
    setLoginCount((n) => n + 1);
  };

  if (!loggedIn) {
    return (
      <div className="App">
        <LoginForm onLogin={handleLogin} message="Enter the station password to continue." />
      </div>
    );
  }

  const isFormView = FORM_ROUTES.includes(location.pathname);

  return (
    <div className="App">
      {/* Shown over the page, so a half-written report survives an ended session */}
      {loginNeeded && (
        <div className="login-overlay" role="dialog" aria-modal="true" aria-label="Log in again">
          <LoginForm
            onLogin={handleLogin}
            message="Your session has ended. Enter the password to carry on. Anything you have typed is still here."
          />
        </div>
      )}

      <header className="app-header">
        <div className="header-content">
          <img src={MarsFlag} alt="Mars Flag" className="mars-flag-logo" />
          <h1>Mars Society Crew Report System</h1>
          <nav className="form-navigation">
            <Link
              to="/"
              className={location.pathname === '/' ? 'nav-link active' : 'nav-link'}
            >
              New Report
            </Link>
            <span className="nav-separator">|</span>
            <Link
              to="/view-reports"
              className={location.pathname.startsWith('/view-reports') ? 'nav-link active' : 'nav-link'}
            >
              View Reports
            </Link>
          </nav>
        </div>
      </header>

      {/* Reload list pages after logging in again, but never a form */}
      <main className="app-main" key={isFormView ? 'form' : loginCount}>
        {/* If one page fails, the menu above still works */}
        <ErrorBoundary key={location.pathname}>
        <Routes>
          <Route path="/" element={<ReportSelector />} />
          <Route path="/sol-summary" element={<SolSummaryForm />} />
          <Route path="/operations" element={<OperationsForm />} />
          <Route path="/greenhab" element={<GreenHabReportForm />} />
          <Route path="/eva-report" element={<EvaReportForm />} />
          <Route path="/eva-request" element={<EvaRequestForm />} />
          <Route path="/journalist" element={<JournalistForm />} />
          <Route path="/photos" element={<PhotosForm />} />
          <Route path="/astronomy" element={<AstronomyForm />} />
          <Route path="/hso-checklist" element={<HsoChecklistForm />} />
          <Route path="/checkout" element={<CheckoutForm />} />
          <Route path="/food-inventory" element={<FoodInventoryForm />} />
          <Route path="/view-reports" element={<ViewCrewReports />} />
          <Route path="/view-reports/:id" element={<CrewReportView />} />
          <Route path="/crews" element={<CrewsList />} />
          <Route path="/crews/:id" element={<CrewRoster />} />
          <Route path="/roles" element={<RolesView />} />
          <Route path="/equipment" element={<EquipmentView />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </ErrorBoundary>
        {isFormView && (
          <div className="back-to-menu">
            <Link to="/" className="back-button">
              &larr; Back to Report Selector
            </Link>
          </div>
        )}
      </main>

      <footer className="app-footer">
        <p>
          Copyright &copy; 2026 The Mars Society &middot;{' '}
          <a href="https://mdrs.marssociety.org" target="_blank" rel="noopener noreferrer">
            MDRS
          </a>
          {' '}&middot;{' '}
          <a href="https://reports.marssociety.org" target="_blank" rel="noopener noreferrer">
            Reports
          </a>
        </p>
      </footer>
    </div>
  );
}

export default App;
